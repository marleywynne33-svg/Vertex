// Uses the finished app like a person would, in an iPhone-sized window with a pretend camera.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Two halves that do not depend on each other: node scripts/check-app.ts cameras | clip
const part = process.argv[2];
assert.ok(part === 'cameras' || part === 'clip', 'say which half: cameras or clip');
const port = part === 'cameras' ? 5182 : 5183;
const shots = '.local/shots', // short path: browser storage fails on Windows when the full path is too long
  profile = join(tmpdir(), `vertex-${part}`);
await mkdir(shots, { recursive: true });
await rm(profile, { recursive: true, force: true });
const server = await preview({ preview: { port, strictPort: true }, logLevel: 'error' });
const url = `http://localhost:${port}/`;
const open = () => chromium.launchPersistentContext(profile, {
  channel: 'msedge', viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, hasTouch: true,
  // --disable-gpu: on this PC the pretend camera crashes inside the graphics driver without it
  args: ['--disable-gpu', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=fps=60'],
});
let ctx = await open();
let page = await ctx.newPage();
const outside: string[] = [], errors: string[] = [];
const watch = (c: typeof ctx) => {
  c.on('request', (r) => { if (![url, 'blob:', 'data:'].some((ok) => r.url().startsWith(ok))) outside.push(r.url()); });
  c.on('page', (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); });
};
try {
  watch(ctx);
  await page.close();
  page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(url);
  await page.getByText('Ready to work offline').locator('..').getByText('Yes').waitFor({ timeout: 15000 });
  const text = await page.getByRole('button', { name: 'Test the cameras' }).evaluate((b) => parseFloat(getComputedStyle(b).fontSize));
  assert.ok(text >= 20, `button text is large (${text}px)`);
  if (part === 'cameras') {
  // Make the fourth recording hang on purpose: the app must report it and carry on.
  await page.evaluate(() => {
    const start = MediaRecorder.prototype.start;
    let n = 0;
    MediaRecorder.prototype.start = function (...a) { if (++n !== 4) start.apply(this, a); };
  });
  await page.getByRole('button', { name: 'Test the cameras' }).click();
  await page.getByText(/Front camera, 1080p/).waitFor({ timeout: 45000 });
  await page.getByRole('button', { name: 'Test the cameras' }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
  console.log((await page.locator('.result').allInnerTexts()).join('\n'));
  assert.ok((await page.getByText(/^Recorded [\d.]+ fps$/).count()) >= 4, 'camera modes measured');
  assert.equal(await page.getByText('The recording did not finish, so it was stopped.').count(), 1, 'stuck mode is reported');
  assert.ok(await page.getByRole('button', { name: 'Share report' }).isEnabled(), 'report can still be shared');
  console.log('PASS one stuck camera mode does not freeze the test');
  await page.screenshot({ path: `${shots}/1-cameras.png`, fullPage: true });

  } else {
  await page.getByRole('button', { name: 'Film a 5 second test' }).click();
  await page.locator('canvas[data-frame="0"]').waitFor({ timeout: 20000 });
  assert.ok(await page.getByText(/at 0\.0000 s/).isVisible());
  assert.deepEqual(await page.locator('canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height]), [1280, 720], 'films in the 60 fps size by default');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('canvas[data-frame="1"]').waitFor();
  await page.getByRole('button', { name: 'Back', exact: false }).last().click();
  await page.locator('canvas[data-frame="0"]').waitFor();
  await page.getByRole('button', { name: 'Check every frame' }).click();
  console.log(await page.getByText(/^All \d+ frames opened/).innerText({ timeout: 20000 }));
  await page.screenshot({ path: `${shots}/2-clip.png`, fullPage: true });

  // Take the saved video out and measure it again with ffprobe, a separate program.
  const b64 = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('vertex-camera-test'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const clip = await new Promise<{ blob: Blob }>((ok) => { const r = db.transaction('clips').objectStore('clips').get('test-clip'); r.onsuccess = () => ok(r.result); });
    db.close();
    return new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]!); f.readAsDataURL(clip.blob); });
  });
  await writeFile('.local/recorded.mp4', Buffer.from(b64, 'base64'));
  const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', '.local/recorded.mp4'], { encoding: 'utf8' })
    .split(/\s+/).map((l) => parseFloat(l)).filter(Number.isFinite);
  const probeFps = (pts.length - 1) / (pts.at(-1)! - pts[0]!);
  const appFps = parseFloat(await page.getByText('Recorded speed').locator('..').locator('b').innerText());
  const appFrames = Number(/of (\d+)/.exec(await page.getByText(/^Frame 1 of/).innerText())![1]);
  console.log(`App says ${appFrames} frames, ${appFps} fps. ffprobe says ${pts.length} frames, ${probeFps.toFixed(2)} fps`);
  assert.equal(appFrames, pts.length);
  assert.ok(Math.abs(appFps - probeFps) < 0.1, 'app and ffprobe agree on speed');
  await ctx.close();

  // Switch the web server off completely and close the browser, then open VERTEX again.
  await new Promise<void>((r) => { server.httpServer.close(() => r()); (server.httpServer as import('node:http').Server).closeAllConnections?.(); });
  await assert.rejects(fetch(url), 'server should be off');
  ctx = await open();
  watch(ctx);
  page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(url);
  await page.getByText('Undamaged').waitFor({ timeout: 15000 });
  await page.locator('canvas[data-frame="0"]').waitFor();
  console.log('PASS reopened with no server, saved video still there and undamaged');
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: 'Delete test video' }).click();
  assert.equal(await page.getByText('Undamaged').count(), 1, 'saying no keeps the video');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Delete test video' }).click();
  await page.getByText('Undamaged').waitFor({ state: 'detached' });
  console.log('PASS delete asks first');
  }
  assert.deepEqual(outside, [], 'no contact with other websites');
  const real = errors.filter((e) => !/ERR_CONNECTION_REFUSED|Failed to update a ServiceWorker/.test(e));
  assert.deepEqual(real, [], 'no errors in the browser');
  console.log('PASS no contact with any other website, no errors');
} catch (e) {
  console.log('SCREEN SAID:', await page.locator('main').innerText({ timeout: 2000 }).catch(() => 'nothing'), errors);
  await page.screenshot({ path: `${shots}/fail-${part}.png`, fullPage: true }).catch(() => {});
  throw e;
} finally {
  await ctx.close().catch(() => {});
  server.httpServer.close();
}
process.exit(0);
