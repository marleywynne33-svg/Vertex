// Filming, measuring, history with sending, and the stopwatch test. Parts that do not depend on each other:
// node scripts/check-jump.ts film | measure | history | timing
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { checkArrived } from './arrived.ts';
import { probeSaved, SHOTS, withApp } from './harness.ts';

const part = process.argv[2];
assert.ok(part === 'film' || part === 'measure' || part === 'history' || part === 'timing', 'say which part: film, measure, history or timing');

await withApp(part, { film: 5184, measure: 5185, timing: 5188, history: 5189 }[part], async (app) => {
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

  if (part === 'history') {
    // One filmed jump, copied in the browser's storage to make six older ones. Some are as the first version saved them.
    await page.evaluate(async () => {
      const w = window as any;
      const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('vertex'); r.onsuccess = () => ok(r.result); });
      const all = (s: string) => new Promise<any[]>((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); });
      const [jump] = await all('jumps'), [video] = await all('videos');
      const t = db.transaction(['jumps', 'videos'], 'readwrite');
      const landings = [88, 91, 90, 94, 93, null];
      landings.forEach((landing, i) => {
        const { camera, ...old } = jump;
        const copy = { ...(i < 3 ? old : jump), id: `old-${i}`, filmedAt: new Date(Date.UTC(2026, 11, 20 + i, 3, 4, 5)).toISOString(), marks: landing && { takeoff: 60, landing } };
        t.objectStore('jumps').put(copy);
        t.objectStore('videos').put(video, copy.id);
      });
      await new Promise((ok) => (t.oncomplete = ok));
      db.close();
      w.camera = jump.camera;
    });
    assert.equal(await page.evaluate(() => (window as any).camera), 'back');
    const pretendShare = () => page.evaluate(() => {
      const w = window as any;
      w.shares = []; w.cancel = false;
      navigator.canShare = () => true;
      navigator.share = async (d) => {
        if (!navigator.userActivation.isActive) throw new Error('not straight from a tap');
        if (w.cancel) throw new DOMException('', 'AbortError');
        w.shares.push(d!.files);
      };
    });
    const folder = '.local/arrived';
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    const receive = async () => {
      const files = await page.evaluate(async () => Promise.all((window as any).shares.splice(0).flat().map(async (f: File) => [f.name, await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]!); r.readAsDataURL(f); })] as const)));
      for (const [name, b64] of files) await writeFile(`${folder}/${name}`, Buffer.from(b64, 'base64'));
      return files.map(([name]) => name);
    };

    await pretendShare();
    await page.getByPlaceholder(/^Shoes/).fill('SECRET note, new shoes and a very long line that must not push the height off the screen');
    await page.getByText('Notes saved').waitFor();
    await button('Watch the video').click();
    await page.waitForFunction(() => { const v = document.querySelector('video'); return !!v && v.currentTime > 0.3; });
    await button('Close the video').click();
    console.log('PASS notes are saved and the jump can be watched again');
    await button('Done').click();

    await page.getByText('7 jumps not sent to your PC yet.').waitFor();
    assert.equal(await page.locator('button.jump').count(), 7);
    const listed = await page.locator('button.jump b').allInnerTexts();
    const cms = listed.filter((t) => t.endsWith(' cm')).map(parseFloat);
    assert.equal(cms.length, 5, 'two jumps are not marked, so they show no height');
    assert.equal(parseFloat(await page.locator('.height').innerText()), Math.max(...cms), 'the best is the highest in the list');
    assert.equal(await page.locator('.chart circle').count(), 5);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than the phone');
    await page.getByLabel('Best').getByText('TIMING CHECKED, HEIGHT NOT YET').or(page.getByLabel('Best').getByText('NOT TRUSTED YET')).waitFor();
    const box = (await page.locator('.chart svg').boundingBox())!;
    await page.mouse.click(box.x + 45, box.y + 60);
    await page.locator('.chart').getByText(`${cms.at(-1)!.toFixed(1)} cm`).waitFor(); // the list is newest first, the chart oldest first
    await page.screenshot({ path: `${SHOTS}/history.png`, fullPage: true });
    console.log('PASS list, best and chart agree, and jumps saved by the older version still open');

    const sendAll = button(/^Send all new/).and(page.locator(':enabled'));
    await page.evaluate(() => void ((window as any).cancel = true));
    await sendAll.click();
    await page.getByText('Nothing was marked as sent.').waitFor();
    await page.getByText('7 jumps not sent to your PC yet.').waitFor();
    await page.evaluate(() => void ((window as any).cancel = false));
    await sendAll.click();
    await page.getByText('2 jumps not sent to your PC yet.').waitFor();
    assert.equal((await receive()).length, 15);
    await sendAll.click();
    await page.getByText('Every jump has been shared.').waitFor();
    assert.equal((await receive()).length, 6);
    console.log('PASS Send all new: cancelling marks nothing, then 5 jumps and then 2');

    const arrived = await checkArrived(folder);
    assert.deepEqual(arrived.map((a) => a.problem), Array(7).fill(''));
    for (const f of await readdir(folder)) if (f.includes('.timing')) assert.doesNotMatch(await readFile(`${folder}/${f}`, 'utf8'), /SECRET|heightCm|landing|takeoff/i);
    const first = arrived[0]!.name;
    const whole = await readFile(`${folder}/${first}.mp4`);
    await writeFile(`${folder}/${first}.mp4`, whole.subarray(0, whole.length - 5000));
    assert.notEqual((await checkArrived(folder))[0]!.problem, '', 'a cut-off video is noticed');
    await rename(`${folder}/${first}.timing.txt`, `${folder}/gone.txt`);
    assert.equal((await checkArrived(folder))[0]!.problem, 'the timing file is missing');
    console.log('PASS every jump arrives undamaged, nothing leaks, and a cut-off video is noticed');

    // A change after sending: only the small results file goes again.
    await page.locator('button.jump').first().click();
    await page.getByText(/^Shared .*Check it is on your PC/).waitFor();
    await page.getByPlaceholder(/^Shoes/).fill('changed my mind');
    await page.getByText('Changed since you last sent it. Send it again.').waitFor();
    await page.screenshot({ path: `${SHOTS}/jump-page.png`, fullPage: true });
    await button('Done').and(page.locator(':enabled')).click();
    await page.getByText('1 jump changed since you last sent it.').waitFor();
    await sendAll.click();
    await page.getByText('Every jump has been shared.').waitFor();
    const again = await receive();
    assert.equal(again.length, 1);
    assert.equal(JSON.parse(await readFile(`${folder}/${again[0]}`, 'utf8')).notes, 'changed my mind');
    console.log('PASS a change after sending sends just the new results file');

    await app.reopenWithNoServer();
    page = app.page;
    await page.getByText('Every jump has been shared.').waitFor();
    await pretendShare();
    await page.getByText('changed my mind').click();
    await button('Send to PC').and(page.locator(':enabled')).click();
    await page.waitForFunction(() => (window as any).shares.length === 1);
    assert.equal((await receive()).length, 3, 'Send to PC always sends all three files');
    console.log('PASS with no server, notes and sent marks are still there, and one jump can be sent again');
    return;
  }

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
