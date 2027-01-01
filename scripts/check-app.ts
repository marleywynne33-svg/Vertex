// The Phone checks screen. Two halves that do not depend on each other: node scripts/check-app.ts cameras | clip
import assert from 'node:assert/strict';
import { probeSaved, SHOTS, withApp } from './harness.ts';

const part = process.argv[2];
assert.ok(part === 'cameras' || part === 'clip', 'say which half: cameras or clip');

await withApp(part, part === 'cameras' ? 5182 : 5183, async (app) => {
  let { page } = app;
  await page.getByRole('button', { name: 'Phone checks' }).click();
  await page.getByText('Ready to work offline').locator('..').getByText('Yes').waitFor();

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
    assert.ok((await page.getByText(/^Recorded [\d.]+ fps$/).count()) >= 4, 'camera modes measured');
    assert.equal(await page.getByText('The recording did not start.').count(), 1, 'stuck mode is reported');
    assert.ok(await page.getByRole('button', { name: 'Share report' }).isEnabled(), 'report can still be shared');
    console.log('PASS one stuck camera mode does not freeze the test');
    await page.screenshot({ path: `${SHOTS}/checks.png`, fullPage: true });
    return;
  }

  await page.getByRole('button', { name: 'Film a 5 second test' }).click();
  await page.locator('canvas[data-frame="0"]').waitFor({ timeout: 20000 });
  assert.deepEqual(await page.locator('canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height]), [1280, 720], 'films in the 60 fps size by default');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('canvas[data-frame="1"]').waitFor();
  await page.getByRole('button', { name: '◀ Back' }).click();
  await page.locator('canvas[data-frame="0"]').waitFor();
  await page.getByRole('button', { name: 'Check every frame' }).click();
  await page.getByText(/^All \d+ frames opened/).waitFor({ timeout: 20000 });

  const pts = await probeSaved(page, 'vertex-camera-test', 'clips', '.local/clip.mp4');
  const probeFps = (pts.length - 1) / (pts.at(-1)! - pts[0]!);
  const appFps = parseFloat(await page.getByText('Recorded speed').locator('..').locator('b').innerText());
  const appFrames = Number(/of (\d+)/.exec(await page.getByText(/^Frame 1 of/).innerText())![1]);
  console.log(`App says ${appFrames} frames, ${appFps} fps. ffprobe says ${pts.length} frames, ${probeFps.toFixed(2)} fps`);
  assert.equal(appFrames, pts.length);
  assert.ok(Math.abs(appFps - probeFps) < 0.1, 'app and ffprobe agree on speed');

  await app.reopenWithNoServer();
  page = app.page;
  await page.getByRole('button', { name: 'Phone checks' }).click();
  await page.getByText('Undamaged').waitFor();
  console.log('PASS reopened with no server, saved video still there and undamaged');
  app.answer(false);
  await page.getByRole('button', { name: 'Delete test video' }).click();
  assert.equal(await page.getByText('Undamaged').count(), 1, 'saying no keeps the video');
  app.answer(true);
  await page.getByRole('button', { name: 'Delete test video' }).click();
  await page.getByText('Undamaged').waitFor({ state: 'detached' });
  console.log('PASS delete asks first');
});
