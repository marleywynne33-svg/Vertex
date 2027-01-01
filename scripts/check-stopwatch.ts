// Proves the stopwatch checker on made-up videos where the truth is known, including ones it must fail.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { judgeFilms } from './judge-timing.ts';
import { checkStopwatch, type Verdict } from './stopwatch.ts';

const N = 170, START = 58.6; // passes 60 on the way, where the stopwatch starts again
const wobble = (i: number) => 0.003 * Math.sin(i * 2.3) + (i % 47 === 20 ? 0.01 : 0); // never enough to make time run backwards
interface Case { name: string; taken: (i: number) => number; label: (i: number) => number; want: Verdict['verdict']; blur?: number }
const even = (i: number) => i / 60;
const CASES: Case[] = [
  { name: 'steady', taken: even, label: even, want: 'PASS' },
  { name: 'really-uneven-and-honest', taken: (i) => even(i) + wobble(i), label: (i) => even(i) + wobble(i), want: 'PASS' },
  { name: 'late-labels', taken: even, label: (i) => even(i) + 0.006 * Math.sin(i * 2.3) + (i % 23 === 11 ? 0.014 : 0), want: 'FAIL' },
  { name: 'clock-2-percent-fast', taken: even, label: (i) => even(i) * 1.02, want: 'FAIL' },
  { name: 'too-blurry', taken: even, label: even, want: 'CANNOT TELL', blur: 24 },
];
await mkdir('.local/stopwatch', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
const ok = await Promise.all(CASES.map(async (c) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
  await page.goto(`${pathToFileURL(resolve('tools/stopwatch.html')).href}#test`);
  await page.evaluate(() => {
    const w = window as any, src = document.querySelector('canvas')!;
    const out = (w.out = new OffscreenCanvas(720, 1280)), g = out.getContext('2d')!;
    w.next = 0;
    // One photo: the shutter is open for 6 ms, so two moments are mixed, as in a real camera.
    w.photo = async (ms: number, blur: number) => {
      const paint = (alpha: number) => {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = alpha;
        g.fillStyle = '#777';
        g.fillRect(0, 0, 720, 1280);
        g.setTransform(0.98, 0.05, -0.04, 0.97, 55, 300);
        g.filter = `blur(${blur}px) brightness(0.85)`;
        g.drawImage(src, 0, 0, 640, 640);
        g.filter = 'none';
      };
      const until = (t: number) => { w.next = Math.max(w.next, Math.floor((t / 1000) * 240) - 16); for (; w.next / 0.24 <= t; w.next++) w.show(w.next % 8, Math.round(w.next / 0.24) % 60000); };
      until(ms - 6); paint(1);
      until(ms); paint(0.5);
      const b = await out.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
      return new Promise<string>((done) => { const f = new FileReader(); f.onload = () => done(String(f.result).split(',')[1]!); f.readAsDataURL(b); });
    };
  });
  const labels = Array.from({ length: N }, (_, i) => c.label(i));
  // Give every frame its own label by writing a list of times, then copying them onto the encoded video.
  const file = `.local/stopwatch/${c.name}.mp4`;
  const split = (lo: number, hi: number): string => (hi - lo === 1 ? labels[lo]!.toFixed(6) : `if(lt(N,${(lo + hi) >> 1}),${split(lo, (lo + hi) >> 1)},${split((lo + hi) >> 1, hi)})`);
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', '60', '-i', '-', '-vf', `settb=1/90000,setpts='(${split(0, N)})/TB',format=yuv420p`,
    '-fps_mode', 'passthrough', '-enc_time_base', '1:90000', '-video_track_timescale', '90000', '-threads', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-bf', '0', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = 0; i < N; i++) {
    const jpeg = Buffer.from(await page.evaluate(([ms, blur]) => (window as any).photo(ms, blur), [(START + c.taken(i)) * 1000, c.blur ?? 0.8] as const) as string, 'base64');
    if (!ff.stdin.write(jpeg)) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  await once(ff, 'close');
  await page.close();
  const r = await checkStopwatch(file);
  // Every time it does read must be right: the newest sharp number is at most 25 ms old and never from the future.
  const wrong = r.clock.filter((v, i) => { if (v === null) return false; const lag = ((START + c.taken(i)) * 1000 - v + 60000) % 60000; return lag > 25 && lag < 59999; }).length;
  const pass = r.verdict === c.want && wrong === 0;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${c.name}: said ${r.verdict} (should be ${c.want}), read ${r.read}/${r.frames}, misread ${wrong}, typical ${r.typicalMs.toFixed(1)} ms, within 10 ms ${(r.within10ms * 100).toFixed(0)}%, rate ${(r.clockRate * 100).toFixed(2)}%`);
  return pass;
}));
await browser.close();
// The full three-film judgement, including the ones it must not pass.
const film = (name: string) => `.local/stopwatch/${name}.mp4`;
const good = [film('steady'), film('really-uneven-and-honest'), film('steady')];
const whole: [string, string[], number[], string][] = [
  ['three good films', good, [0.004], 'PASS'],
  ['only two films', good.slice(1), [], 'NOT FINISHED'],
  ['one fast clock among good films', [...good.slice(1), film('clock-2-percent-fast')], [], 'FAIL'],
  ['one unreadable film', [...good, film('too-blurry')], [], 'CANNOT TELL'],
  ['a bad typed run', good, [0.021], 'FAIL'],
];
await Promise.all(whole.map(async ([name, files, typed, want]) => {
  const { verdict } = await judgeFilms('back', files, typed);
  ok.push(verdict === want);
  console.log(`${verdict === want ? 'PASS' : 'FAIL'} ${name}: said ${verdict} (should be ${want})`);
}));
if (ok.includes(false)) process.exit(1);
