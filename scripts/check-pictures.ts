// Opens every frame in a real browser and reads the number drawn in the picture.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { DIR, FIXTURES, trueFrames } from './fixtures.ts';

const server = await createServer({ server: { port: 5181, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge' });
let failed = false;
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5181/');
  for (const f of FIXTURES) {
    const data = (await readFile(`${DIR}/${f.name}.mp4`)).toString('base64');
    const seen = await page.evaluate(async (b64) => {
      const path = '/src/measure/videoFrames.ts';
      const { VideoFrames } = await import(path);
      const other = '/src/measure/framePictures.ts';
      const { FramePictures } = await import(other);
      const v = await VideoFrames.open(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
      const ctx = new OffscreenCanvas(v.width, v.height).getContext('2d', { willReadFrequently: true })!;
      const number = (ctx: OffscreenCanvasRenderingContext2D) => {
        let n = 0;
        for (let bar = 1; bar < 11; bar++) {
          const x = Math.floor(((bar + 0.5) * v.width) / 12);
          if (ctx.getImageData(x, v.height >> 1, 1, 1).data[0]! > 127) n |= 1 << (bar - 1);
        }
        return n;
      };
      const read = async (i: number) => {
        const s = await v.frame(i);
        s.draw(ctx, 0, 0, v.width, v.height);
        s.close();
        return number(ctx);
      };
      const n = v.times.length;
      const forwards: number[] = [], backwards: number[] = [];
      for (let i = 0; i < n; i++) forwards.push(await read(i));
      for (let i = n - 1; i >= 0; i--) backwards.unshift(await read(i));
      // What the marking screen uses: steps, jumps and a fast swipe where only the last request counts.
      const pictures = new FramePictures(v);
      const screen = new OffscreenCanvas(1, 1);
      const look = () => number(screen.getContext('2d', { willReadFrequently: true })!);
      const jumbled: [number, number][] = [];
      for (let k = 0, i = 0; k < 120; k++, i = (k % 3 ? i + 1 : i * 7 + 31) % n) {
        await pictures.show(i, screen);
        jumbled.push([i, look()]);
      }
      const swipe = await Promise.all(Array.from({ length: 40 }, (_, k) => pictures.show(k * 3, screen)));
      const swiped: [number, number] = [39 * 3, look()];
      pictures.close();
      v.close();
      return { forwards, backwards, jumbled, swiped, drawn: swipe.at(-1) };
    }, data);
    const list = trueFrames(f);
    const truth = list.join();
    const pass = seen.forwards.join() === truth && seen.backwards.join() === truth &&
      seen.drawn === true && [...seen.jumbled, seen.swiped].every(([i, number]) => list[i] === number);
    failed ||= !pass;
    console.log(`${pass ? 'PASS' : 'FAIL'} ${f.name}: ${seen.forwards.length} pictures: forwards, backwards, jumbled and swiped`);
    if (!pass) console.log(JSON.stringify(seen));
  }
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
