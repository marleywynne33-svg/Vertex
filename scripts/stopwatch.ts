// Reads the stopwatch (tools/stopwatch.html) in every frame of a video and compares it with the video's own frame times.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { VideoFrames } from '../src/measure/videoFrames.ts';

/** Fixed on 1 January 2027, before any test was filmed. Do not change these to suit a result. */
export const AUTO_PASS = { within10ms: 0.95, within20ms: 0.99, clockRate: 0.005, readable: 0.8 };

type Point = [number, number];

/** Finds the four pink corners, in the order top left, top right, bottom left, bottom right. */
function corners(px: Buffer, w: number, h: number): Point[] | null {
  const W = w >> 1, H = h >> 1;
  const pink = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * 2 * w + x * 2) * 3;
    if (Math.min(px[i]!, px[i + 2]!) - px[i + 1]! > 50) pink[y * W + x] = 1;
  }
  const blobs: { n: number; x: number; y: number }[] = [];
  const stack: number[] = [];
  for (let s = 0; s < pink.length; s++) {
    if (!pink[s]) continue;
    let n = 0, sx = 0, sy = 0;
    stack.push(s);
    pink[s] = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % W, y = (p / W) | 0;
      n++; sx += x; sy += y;
      for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < W - 1], [p - W, y > 0], [p + W, y < H - 1]] as const) if (ok && pink[q]) { pink[q] = 0; stack.push(q); }
    }
    if (n > 60) blobs.push({ n, x: (sx / n) * 2 + 0.5, y: (sy / n) * 2 + 0.5 });
  }
  const four = blobs.sort((a, b) => b.n - a.n).slice(0, 4);
  if (four.length < 4 || four[3]!.n < four[0]!.n / 4) return null;
  const pick = (f: (b: Point) => number) => four.map((b): Point => [b.x, b.y]).sort((a, b) => f(a) - f(b))[0]!;
  return [pick(([x, y]) => x + y), pick(([x, y]) => y - x), pick(([x, y]) => x - y), pick(([x, y]) => -x - y)];
}

/** Works out where any point of the stopwatch page lands in the picture. */
function mapping(to: Point[]): (x: number, y: number) => Point {
  const from: Point[] = [[50, 50], [950, 50], [50, 950], [950, 950]];
  const m = from.flatMap(([x, y], i) => {
    const [u, v] = to[i]!;
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
  });
  for (let c = 0; c < 8; c++) {
    const best = m.slice(c).reduce((a, r, i) => (Math.abs(r[c]!) > Math.abs(m[a]![c]!) ? i + c : a), c);
    [m[c], m[best]] = [m[best]!, m[c]!];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k < 9; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  const s = m.map((r, i) => r[8]! / r[i]!);
  return (x, y) => {
    const d = s[6]! * x + s[7]! * y + 1;
    return [(s[0]! * x + s[1]! * y + s[2]!) / d, (s[3]! * x + s[4]! * y + s[5]!) / d];
  };
}

const check = (v: number) => ((v & 15) * 3 + ((v >> 4) & 15) * 5 + ((v >> 8) & 15) * 7 + ((v >> 12) & 15) * 11 + 6) & 15;

/** The newest sharp time in a picture, in milliseconds, or null if it cannot be read for certain. */
export function readPicture(px: Buffer, w: number, h: number): number | null {
  const found = corners(px, w, h);
  if (!found) return null;
  const at = mapping(found);
  const light = (x: number, y: number) => {
    const [u, v] = at(x, y).map(Math.round) as Point;
    if (u < 0 || v < 0 || u >= w || v >= h) return NaN;
    const i = (v * w + u) * 3;
    return (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
  };
  const patch = (x: number, y: number, dx: number, dy: number) => {
    let sum = 0;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) sum += light(x + a * dx, y + b * dy);
    return sum / 9;
  };
  const values: number[] = [];
  for (let slot = 0; slot < 8; slot++) {
    const x = 20 + (slot % 2) * 490, y = 100 + (slot >> 1) * 200;
    const cells = Array.from({ length: 20 }, (_, i) => patch(x + 5 + (i % 10) * 46 + 23, y + 110 + (i > 9 ? 38 : 0) + 19, 9, 7));
    const white = patch(x + 235, y + 102, 60, 2), black = Math.min(...cells);
    if (!(white - black > 40)) continue;
    let bits = 0, sharp = true;
    for (const c of cells) {
      const ink = (white - c) / (white - black);
      if (!(ink < 0.3 || ink > 0.7)) sharp = false; // half-changed: not certain, so not used
      bits = (bits << 1) | (ink > 0.5 ? 1 : 0);
    }
    const ms = bits >> 4;
    if (sharp && ms < 60000 && check(ms) === (bits & 15)) values.push(ms);
  }
  // At least three boxes must agree that it is about the same time.
  for (const v of values.sort((a, b) => b - a)) {
    const near = values.filter((o) => (v - o + 60000) % 60000 <= 200);
    const newer = values.some((o) => o !== v && (o - v + 60000) % 60000 <= 200);
    if (near.length >= 3 && !newer) return v;
  }
  return null;
}

async function* pictures(file: string, w: number, h: number): AsyncGenerator<Buffer> {
  const ff = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'settb=1/1000,setpts=N', '-fps_mode', 'passthrough', '-enc_time_base', '1:1000', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const size = w * h * 3;
  let parts: Buffer[] = [], have = 0;
  for await (const chunk of ff.stdout as AsyncIterable<Buffer>) {
    parts.push(chunk);
    have += chunk.length;
    while (have >= size) {
      const all = Buffer.concat(parts);
      yield all.subarray(0, size);
      parts = [all.subarray(size)];
      have -= size;
    }
  }
}

export interface Verdict {
  frames: number;
  read: number;
  gaps: number;
  /** Plus and minus signs kept, so errors can cancel out. */
  averageMs: number;
  /** Signs ignored. Reported only. */
  averageSizeMs: number;
  typicalMs: number;
  worstMs: number;
  within10ms: number;
  within20ms: number;
  clockRate: number;
  /** The same typical error if frames are treated as evenly spaced instead. For finding the cause of a failure only. */
  typicalIfEvenMs: number;
  verdict: 'PASS' | 'FAIL' | 'CANNOT TELL';
  clock: (number | null)[];
}

export async function checkStopwatch(file: string): Promise<Verdict> {
  const v = await VideoFrames.open(new Blob([await readFile(file)]));
  const { width, height } = v;
  const times = [...v.times];
  v.close();
  const clock: (number | null)[] = [];
  for await (const px of pictures(file, width, height)) clock.push(readPicture(px, width, height));
  if (clock.length !== times.length) throw new Error(`ffmpeg gave ${clock.length} pictures but the file has ${times.length} frames.`);

  const even = (i: number) => (i * (times.at(-1)! - times[0]!)) / (times.length - 1);
  const errors: number[] = [], evenErrors: number[] = [];
  for (let i = 0; i < times.length; i++) for (const step of [24, 30, 36, 42]) {
    const a = clock[i], b = clock[i + step];
    if (a == null || b == null) continue;
    const real = (b - a + 60000) % 60000;
    errors.push((times[i + step]! - times[i]!) * 1000 - real);
    evenErrors.push((even(i + step) - even(i)) * 1000 - real);
  }
  const rms = (e: number[]) => Math.sqrt(e.reduce((s, x) => s + x * x, 0) / e.length);
  const within = (ms: number) => errors.filter((e) => Math.abs(e) <= ms + 1e-6).length / errors.length;
  const seen = clock.flatMap((c, i) => (c === null ? [] : [i]));
  const a = seen[0] ?? 0, b = seen.at(-1) ?? 0;
  const clockRate = b > a ? ((times[b]! - times[a]!) * 1000) / ((clock[b]! - clock[a]! + 60000) % 60000) - 1 : NaN;
  const result = {
    frames: times.length, read: seen.length, gaps: errors.length,
    averageMs: errors.reduce((s, x) => s + x, 0) / errors.length, averageSizeMs: errors.reduce((s, x) => s + Math.abs(x), 0) / errors.length, typicalMs: rms(errors), worstMs: Math.max(0, ...errors.map(Math.abs)),
    within10ms: within(10), within20ms: within(20), clockRate, typicalIfEvenMs: rms(evenErrors), clock,
  };
  const enough = result.read >= result.frames * AUTO_PASS.readable && errors.length > 100;
  const pass = result.within10ms >= AUTO_PASS.within10ms && result.within20ms >= AUTO_PASS.within20ms && Math.abs(clockRate) <= AUTO_PASS.clockRate;
  return { ...result, verdict: !enough ? 'CANNOT TELL' : pass ? 'PASS' : 'FAIL' };
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  await Promise.all(files.map(async (f) => {
    const r = await checkStopwatch(f);
    console.log([
      `${r.verdict}  ${f.split(/[\\/]/).at(-1)}`,
      `  stopwatch read in ${r.read} of ${r.frames} frames, ${r.gaps} gaps of 0.4 to 0.7 s checked`,
      `  average with signs kept ${r.averageMs.toFixed(1)} ms, average size ${r.averageSizeMs.toFixed(1)} ms, root mean square ${r.typicalMs.toFixed(1)} ms, worst ${r.worstMs.toFixed(1)} ms`,
      `  within 10 ms: ${(r.within10ms * 100).toFixed(1)}% (needs 95), within 20 ms: ${(r.within20ms * 100).toFixed(1)}% (needs 99), clock rate ${(r.clockRate * 100).toFixed(2)}% (needs 0.5 or less)`,
      `  for finding causes: typical error if frames were evenly spaced would be ${r.typicalIfEvenMs.toFixed(1)} ms`,
    ].join('\n'));
  }));
}
