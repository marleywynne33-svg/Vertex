import { summariseTiming } from './timingSummary.ts';

export const GRAVITY = 9.81;

/** Height in centimetres from time in the air: 9.81 x time x time / 8. */
export const heightCm = (flightSeconds: number) => ((GRAVITY * flightSeconds * flightSeconds) / 8) * 100;

export interface Marks {
  /** First frame where both feet are off the ground. */
  takeoff: number;
  /** First frame where either foot touches the ground. */
  landing: number;
}

export type JumpResult =
  | { ok: true; flightSeconds: number; heightCm: number; lowCm: number; highCm: number; warnings: string[] }
  | { ok: false; reason: string };

// Outside these times it is far more likely that a mark is wrong than that it was a real standing jump (3 cm to 135 cm).
const SHORTEST = 0.15;
const LONGEST = 1.05;
const SLOW_FPS = 50;

/** Measures a jump from the frame times stored in the file. Gives a reason instead of a height when it cannot. */
export function measureJump(times: readonly number[], { takeoff, landing }: Marks): JumpResult {
  const timing = summariseTiming(times);
  const off = times[takeoff];
  const on = times[landing];
  if (!timing) return { ok: false, reason: 'The frame times in this video cannot be used.' };
  if (off === undefined || on === undefined) return { ok: false, reason: 'A mark is not on a frame in this video.' };
  if (landing <= takeoff) return { ok: false, reason: 'Landing must come after take-off. Check your two marks.' };
  if (takeoff === 0) return { ok: false, reason: 'The video starts with your feet already off the ground, so take-off cannot be seen.' };
  const flight = on - off;
  if (flight < SHORTEST) return { ok: false, reason: 'The marks are too close together to be a jump. Check them.' };
  if (flight > LONGEST) return { ok: false, reason: 'The marks are too far apart to be one jump. Check them.' };

  const oneOut = [
    [takeoff - 1, landing],
    [takeoff + 1, landing],
    [takeoff, landing - 1],
    [takeoff, landing + 1],
  ].flatMap(([a, b]) => (times[a!] === undefined || times[b!] === undefined ? [] : [heightCm(times[b!]! - times[a!]!)]));

  const warnings: string[] = [];
  if (timing.averageFps < SLOW_FPS) {
    warnings.push(`This video is only ${timing.averageFps.toFixed(0)} frames per second, so the height is less exact.`);
  }
  const typical = timing.typicalGapMs / 1000;
  const uneven = [takeoff, landing].some((m) =>
    [m, m + 1].some((i) => {
      const gap = i > 0 && times[i] !== undefined ? times[i]! - times[i - 1]! : typical;
      return gap > typical * 1.5 || gap < typical * 0.5;
    }),
  );
  if (uneven) warnings.push('The phone’s frame times are uneven right next to one of your marks, so the true height could be outside the range shown.');

  return { ok: true, flightSeconds: flight, heightCm: heightCm(flight), lowCm: Math.min(...oneOut), highCm: Math.max(...oneOut), warnings };
}
