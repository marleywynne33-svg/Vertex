// Filming, measuring and the stopwatch test. Three parts that do not depend on each other: node scripts/check-jump.ts film | measure | timing
import assert from 'node:assert/strict';
import { probeSaved, SHOTS, withApp } from './harness.ts';

const part = process.argv[2];
assert.ok(part === 'film' || part === 'measure' || part === 'timing', 'say which part: film, measure or timing');

await withApp(part, { film: 5184, measure: 5185, timing: 5188 }[part], async (app) => {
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

  if (part === 'timing') {
    await page.evaluate(() => {
      const shared: string[] = ((window as any).shared = []);
      navigator.canShare = () => true;
      navigator.share = async (d) => { for (const f of d!.files!) shared.push(f.name.endsWith('results.txt') ? await f.text() : f.name); };
    });
    await button('Timing test').click();
    await page.getByText('0 of 3 runs done').first().waitFor();
    // What the stopwatch will seem to be out by. The last run uses the front camera and must not count for the back one.
    const differences = [0.012, -0.009, 0.004, 0.018];
    for (const [n, want] of differences.entries()) {
      const front = n === 3;
      await button('Film the stopwatch').click();
      if (front) await button('Front camera').click();
      await button('Start').and(page.locator(':enabled')).click();
      const pressed = Date.now();
      await page.getByText('FILMING', { exact: true }).waitFor();
      assert.equal(Date.now() - pressed > 4800, front, 'only the front camera gets a 5 second countdown');
      await page.waitForTimeout(2500);
      await button('Stop').click();
      await page.locator('canvas[data-frame="60"]').waitFor();
      const shownAt = async () => parseFloat(/at ([\d.]+) s/.exec(await page.getByText(/^Frame \d+ of/).innerText())![1]!);
      const type = (s: number) => page.getByPlaceholder('12.345').fill((s % 60).toFixed(3).padStart(6, '0'));
      const a = await shownAt();
      await page.getByPlaceholder('12.345').fill('12.34');
      assert.ok(await button('Use as first').isDisabled(), 'a half-typed number is refused');
      await type(59.7);
      await button('Use as first').click();
      await page.getByText('SECOND').or(page.locator('canvas:not([data-frame="60"])')).first().waitFor();
      const b = await shownAt();
      assert.ok(b - a >= 0.5 && b - a < 0.6, 'moves on by half a second');
      await type(59.7 + (b - a) - want);
      await button(/^Use as second/).click();
      await page.getByText('Run saved').waitFor();
      const got = parseFloat((await page.getByText(/^Difference/).innerText()).replace('−', '-').replace(/[^\d.-]/g, ''));
      assert.ok(Math.abs(got - want) <= 0.0015, `difference ${got}, expected ${want}`);
      if (n === 0) {
        await page.screenshot({ path: `${SHOTS}/timing-read.png`, fullPage: true });
        await button('Share this video').click();
      }
      await button('Done').click();
    }
    await page.getByText('PASS', { exact: true }).waitFor();
    await page.getByText('1 of 3 runs done').waitFor();
    await page.getByText('Average with signs kept: +0.002 s').waitFor();
    await page.getByText('Average size of the errors: 0.008 s').waitFor();
    await button('Share results').click();
    await page.waitForFunction(() => (window as any).shared.length === 3);
    const [video, list, results] = await page.evaluate(() => (window as any).shared as string[]);
    assert.match(video!, /^vertex-timing-back-[\d-]+\.mp4$/);
    assert.match(list!, /\.timing\.txt$/);
    assert.equal(JSON.parse(results!).runs.map((r: { camera: string }) => r.camera).join(), 'back,back,back,front');
    await page.screenshot({ path: `${SHOTS}/timing-list.png`, fullPage: true });
    console.log('PASS four stopwatch runs (both cameras) compared, judged and shared');
    await app.reopenWithNoServer();
    page = app.page;
    await page.getByText('None yet.').waitFor(); // stopwatch films never appear as jumps
    await button('Timing test').click();
    await page.getByText('PASS', { exact: true }).waitFor();
    console.log('PASS with no server the runs are still there, and kept apart from jumps');
    return;
  }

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
