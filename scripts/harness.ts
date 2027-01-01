// Opens the finished app in an iPhone-sized window with a pretend camera, for the check-*.ts scripts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { Server } from 'node:http';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { preview } from 'vite';

export const SHOTS = '.local/shots';

export interface App {
  page: Page;
  url: string;
  /** Switches the web server off, closes the browser, and opens VERTEX again. */
  reopenWithNoServer(): Promise<void>;
  /** Answers the next "Are you sure?" question. */
  answer(yes: boolean): void;
}

export async function withApp(name: string, port: number, job: (app: App) => Promise<void>, flags: string[] = []): Promise<void> {
  await mkdir(SHOTS, { recursive: true });
  const profile = join(tmpdir(), `vertex-${name}`); // short path: browser storage fails on Windows when the full path is too long
  await rm(profile, { recursive: true, force: true });
  const server = await preview({ preview: { port, strictPort: true }, logLevel: 'error' });
  const url = `http://localhost:${port}/`;
  const outside: string[] = [], errors: string[] = [];
  let ctx: BrowserContext;
  let crash: (e: Error) => void;
  const crashed = new Promise<never>((_, no) => (crash = no));
  crashed.catch(() => {});
  const start = async () => {
    ctx = await chromium.launchPersistentContext(profile, {
      channel: 'msedge', viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, hasTouch: true,
      // --disable-gpu: on this PC the pretend camera crashes inside the graphics driver without it
      args: ['--disable-gpu', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=fps=60', ...flags],
    });
    ctx.on('request', (r) => { if (![url, 'blob:', 'data:'].some((ok) => r.url().startsWith(ok))) outside.push(r.url()); });
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    page.on('pageerror', (e) => { errors.push(e.message); crash(new Error(`The app crashed: ${e.message}`)); });
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(url);
    return page;
  };
  const app: App = {
    url,
    page: await start(),
    async reopenWithNoServer() {
      await ctx.close();
      await new Promise<void>((r) => { server.httpServer.close(() => r()); (server.httpServer as Server).closeAllConnections?.(); });
      await assert.rejects(fetch(url), 'server should be off');
      app.page = await start();
    },
    answer: (yes) => void app.page.once('dialog', (d) => void (yes ? d.accept() : d.dismiss())),
  };
  let failed = false;
  try {
    await Promise.race([job(app), crashed]);
    assert.deepEqual(outside, [], 'no contact with other websites');
    assert.deepEqual(errors.filter((e) => !/ERR_CONNECTION_REFUSED|Failed to update a ServiceWorker/.test(e)), [], 'no errors in the browser');
    console.log(`PASS ${name}: no contact with any other website, no errors`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}:`, e instanceof Error ? e.message : e);
    console.log('SCREEN SAID:', await app.page.locator('#root').innerText({ timeout: 2000 }).catch(() => 'nothing'), errors);
    await app.page.screenshot({ path: `${SHOTS}/fail-${name}.png` }).catch(() => {});
  } finally {
    await ctx!.close().catch(() => {});
    server.httpServer.close();
  }
  process.exit(failed ? 1 : 0);
}

/** Copies a saved video out of the browser and lists its frame times using ffprobe, a separate program. */
export async function probeSaved(page: Page, database: string, store: string, file: string): Promise<number[]> {
  const b64 = await page.evaluate(async ([database, store]) => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(database!); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const all = await new Promise<(Blob | { blob: Blob })[]>((ok) => { const r = db.transaction(store!).objectStore(store!).getAll(); r.onsuccess = () => ok(r.result); });
    db.close();
    const blob = all[0] instanceof Blob ? all[0] : all[0]!.blob;
    return new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]!); f.readAsDataURL(blob); });
  }, [database, store]);
  await writeFile(file, Buffer.from(b64, 'base64'));
  return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', file], { encoding: 'utf8' })
    .split(/\s+/).map((l) => parseFloat(l)).filter(Number.isFinite);
}
