// Filming and measuring. Two halves that do not depend on each other: node scripts/check-jump.ts film | measure
import assert from 'node:assert/strict';
import { probeSaved, SHOTS, withApp } from './harness.ts';

const part = process.argv[2];
assert.ok(part === 'film' || part === 'measure', 'say which half: film or measure');

await withApp(part, part === 'film' ? 5184 : 5185, async (app) => {
  let { page } = app;
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Listen in on every beep: its pitch and when it starts.
  await page.evaluate(() => {
    const log: [number, number][] = ((window as any).beeps = []);
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (at = 0) {
      log.push([this.frequency.value, performance.now() + (at - this.context.currentTime) * 1000]);
      start.call(this, at);
    };
  });
  const beeps = () => page.evaluate(() => (window as any).beeps.splice(0) as [number, number][]);
  const videosKept = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('vertex'); r.onsuccess = () => ok(r.result); });
    const n = await new Promise<number>((ok) => { const r = db.transaction('videos').objectStore('videos').count(); r.onsuccess = () => ok(r.result); });
    db.close();
    return n;
  });

  await button('New jump').click();
  await button('5 sec').click();
  await button('Start').and(page.locator(':enabled')).waitFor();

  if (part === 'film') {
    // Switch to the front camera and back. The camera asked for must really change, and only one may be on.
    await page.evaluate(() => {
      const m = navigator.mediaDevices, g = m.getUserMedia.bind(m), w = window as any;
      w.asked = []; w.streams = [];
      m.getUserMedia = async (c) => { w.asked.push((c!.video as any).facingMode.ideal); const s = await g(c); w.streams.push(s); return s; };
    });
    for (const name of ['Front camera', 'Back camera']) {
      await button(name).click();
      await button('Opening camera…').waitFor();
      await button('Start').and(page.locator(':enabled')).waitFor();
    }
    const cameras = await page.evaluate(() => [(window as any).asked, (window as any).streams.map((s: MediaStream) => s.active)]);
    assert.deepEqual(cameras, [['user', 'environment'], [false, true]]);
    console.log('PASS Front and Back camera can be switched');
    await page.screenshot({ path: `${SHOTS}/film-ready.png` });
    await button('Start').click();
    await button('Stop').click();
    await button('Start').waitFor();
    await page.waitForTimeout(1200);
    assert.ok((await beeps()).length <= 1, 'Stop in the countdown stops the beeps');
    console.log('PASS Stop cancels the countdown');

    await button('Start').click();
    await page.waitForTimeout(2300);
    await page.screenshot({ path: `${SHOTS}/film-countdown.png` });
    await page.getByText('FILMING. JUMP!').waitFor();
    await page.screenshot({ path: `${SHOTS}/film-filming.png` });
    await button('Keep').and(page.locator(':enabled')).waitFor();
    const b = await beeps();
    assert.deepEqual(b.map(([f]) => f), [880, 880, 1320, 1320, 1320, 1760, 880, 880], 'five counts, one long start beep, two end beeps');
    for (let i = 1; i < 5; i++) assert.ok(Math.abs(b[i]![1] - b[i - 1]![1] - 1000) < 120, 'counts are one second apart');
    const filmed = (b[6]![1] - b[5]![1]) / 1000;
    assert.ok(filmed > 5.9 && filmed < 7, `stops by itself after 6 seconds (${filmed.toFixed(2)})`);
    console.log(`PASS 5 second countdown, beeps, and it stopped by itself after ${filmed.toFixed(1)} s`);
    await page.screenshot({ path: `${SHOTS}/review.png` });
    assert.equal(await videosKept(), 0, 'nothing is saved before Keep');

    await button('Redo').click();
    await button('Start').and(page.locator(':enabled')).waitFor();
    console.log('PASS Redo goes back to filming');

    // The phone rings, or VERTEX is put in the background, while filming.
    await button('Start').click();
    await page.getByText('FILMING. JUMP!').waitFor();
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete (document as any).hidden; });
    await page.getByText('VERTEX was interrupted').waitFor();
    await button('Try the camera again').click();
    await button('Start').and(page.locator(':enabled')).waitFor();
    console.log('PASS an interruption is reported and the camera can be restarted');

    await button('Start').click();
    await page.getByText('FILMING. JUMP!').waitFor();
    await page.waitForTimeout(1000);
    await button('Stop').click();
    await button('Keep').and(page.locator(':enabled')).waitFor();
    console.log('PASS Stop ends filming early');
    app.answer(false);
    await button('Delete').click();
    assert.ok(await button('Keep').isVisible(), 'saying no keeps the video');
    app.answer(true);
    await button('Delete').click();
    await button('New jump').waitFor();
    assert.equal(await videosKept(), 0);
    console.log('PASS Delete asks first and saves nothing');
    return;
  }

  await button('Start').click();
  await page.getByText('FILMING. JUMP!').waitFor();
  await page.waitForTimeout(3500);
  await button('Stop').click();
  await button('Keep').click();
  await page.locator('canvas[data-frame="0"]').waitFor();
  assert.equal(await videosKept(), 1);
  const pts = await probeSaved(page, 'vertex', 'videos', '.local/jump.mp4');
  const go = async (n: number) => { await page.getByLabel('Move through the video').fill(String(n)); await page.locator(`canvas[data-frame="${n}"]`).waitFor(); };
  const expected = (a: number, b: number) => ((9.81 * (pts[b]! - pts[a]!) ** 2) / 8 * 100).toFixed(1);
  const shown = async () => parseFloat(await page.locator('.height').innerText());

  await go(60);
  await button('Forward 1 frame').click();
  await page.locator('canvas[data-frame="61"]').waitFor();
  await button('Back 1 frame').click();
  await page.locator('canvas[data-frame="60"]').waitFor();
  await button(/^Take-off first/).click();
  for (let i = 0; i < 3; i++) await button('Forward 10 frames').click();
  await page.locator('canvas[data-frame="90"]').waitFor();
  await button(/^Landing first/).click();
  assert.equal((await shown()).toFixed(1), expected(60, 90));
  console.log(`PASS height ${await shown()} cm matches the same sum done from ffprobe's frame times`);
  const range = (await page.getByText('If one mark is one frame out').innerText()).match(/[\d.]+/g)!;
  const four = [[59, 90], [61, 90], [60, 89], [60, 91]].map(([a, b]) => parseFloat(expected(a!, b!)));
  assert.deepEqual(range.map(Number), [Math.min(...four), Math.max(...four)]);
  console.log(`PASS one-frame-out range ${range.join(' to ')} cm`);
  await page.waitForTimeout(600);
  const bottom = await page.locator('[aria-label="Result"]').evaluate((e) => e.getBoundingClientRect().bottom);
  assert.ok(bottom <= 956, 'the height scrolls into view by itself');
  await page.screenshot({ path: `${SHOTS}/mark.png` });
  await page.locator('.picture').click({ position: { x: 200, y: 200 } });
  await page.getByText('Tap the picture to zoom out.').waitFor();

  await go(40);
  await button(/^Landing first/).click();
  await page.getByText('Landing must come after take-off').waitFor();
  assert.equal(await page.locator('.height').count(), 0, 'no height for impossible marks');
  await go(95);
  await button(/^Landing first/).click();
  assert.equal((await shown()).toFixed(1), expected(60, 95));
  console.log('PASS impossible marks give a reason and no height; re-marking works');

  await page.getByText('Marks saved').waitFor();
  await app.reopenWithNoServer();
  page = app.page;
  await page.screenshot({ path: `${SHOTS}/home.png` });
  await button(new RegExp(`${expected(60, 95)} cm`)).click();
  await page.locator('canvas[data-frame="60"]').waitFor();
  assert.equal((await shown()).toFixed(1), expected(60, 95));
  console.log('PASS with no server, the jump, its marks and its height are still there');
  app.answer(false);
  await button('Delete this jump').click();
  assert.ok(await button('Delete this jump').isVisible());
  app.answer(true);
  await button('Delete this jump').click();
  await page.getByText('None yet.').waitFor();
  assert.equal(await videosKept(), 0, 'the video is really gone');
  console.log('PASS deleting a jump asks first and removes its video');
});
