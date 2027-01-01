/**
 * The stopwatch test: does a length of time in a VERTEX video match a real clock?
 * These pass marks were fixed on 1 January 2027, before any test was filmed. Do not change them to suit a result.
 * For scale: on a 44 cm jump, 0.005 s is about 0.7 cm and 0.020 s is about 3 cm.
 */
export const PASS = {
  runsPerCamera: 3,
  /** The average difference for each camera with plus and minus signs kept, so it shows a lean one way. Errors can cancel out in it. */
  averageSeconds: 0.005,
  /** Every single run. */
  eachSeconds: 0.02,
} as const;

export type Camera = 'front' | 'back';
export interface Reading {
  frame: number;
  /** What the stopwatch showed in that frame, in seconds. It starts again at 0 after 59.999. */
  clock: number;
}
export interface Run {
  camera: Camera;
  times: readonly number[];
  first: Reading | null;
  second: Reading | null;
}

export type RunResult = { ok: true; vertexSeconds: number; clockSeconds: number; difference: number } | { ok: false; reason: string };

/** Reads a typed stopwatch number such as 12.345. Gives null unless all three decimals are there. */
export function readClock(text: string): number | null {
  const t = text.trim().replace(',', '.');
  return /^\d{1,2}\.\d{3}$/.test(t) && Number(t) < 60 ? Number(t) : null;
}

export function compareRun({ times, first, second }: Run): RunResult {
  if (!first || !second) return { ok: false, reason: 'Needs two readings.' };
  const a = times[first.frame];
  const b = times[second.frame];
  if (a === undefined || b === undefined) return { ok: false, reason: 'A reading is not on a frame in this video.' };
  const vertexSeconds = b - a;
  if (vertexSeconds < 0.35 || vertexSeconds > 0.75) return { ok: false, reason: 'The two frames must be about half a second apart.' };
  const clockSeconds = (second.clock - first.clock + 60) % 60;
  return { ok: true, vertexSeconds, clockSeconds, difference: vertexSeconds - clockSeconds };
}

export interface CameraVerdict {
  camera: Camera;
  runs: number;
  /** Plus and minus signs kept. This is the one the 0.005 s pass mark applies to. */
  average: number | null;
  /** Signs ignored, so nothing cancels out. Reported only: it has no pass mark. */
  averageSize: number | null;
  worst: number | null;
  verdict: 'not finished' | 'pass' | 'fail';
}

/** Every finished run counts. None are left out, however bad. */
export function judge(camera: Camera, runs: readonly Run[]): CameraVerdict {
  const d = runs.filter((r) => r.camera === camera).map(compareRun).flatMap((r) => (r.ok ? [r.difference] : []));
  if (!d.length) return { camera, runs: 0, average: null, averageSize: null, worst: null, verdict: 'not finished' };
  const average = d.reduce((a, b) => a + b, 0) / d.length;
  const averageSize = d.reduce((a, b) => a + Math.abs(b), 0) / d.length;
  const worst = d.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
  const tiny = 1e-9;
  const verdict =
    d.length < PASS.runsPerCamera ? 'not finished' : Math.abs(average) <= PASS.averageSeconds + tiny && Math.abs(worst) <= PASS.eachSeconds + tiny ? 'pass' : 'fail';
  return { camera, runs: d.length, average, averageSize, worst, verdict };
}
