import { describe, expect, it } from 'vitest';
import { heightCm, measureJump, type JumpResult } from './jump.ts';

const even = (fps: number, n: number) => Array.from({ length: n }, (_, i) => i / fps);
const good = (r: JumpResult) => {
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('heightCm', () => {
  it.each([
    [0.6, 44.1],
    [0.5, 30.7],
    [0.4, 19.6],
    [0.7, 60.1],
    [0, 0],
  ])('%f seconds in the air is %f cm', (t, cm) => expect(heightCm(t).toFixed(1)).toBe(cm.toFixed(1)));
  it('undoes the physics: airtime for a 50 cm jump gives back 50 cm', () => {
    expect(heightCm(Math.sqrt((8 * 0.5) / 9.81))).toBeCloseTo(50, 9);
  });
});

describe('measureJump', () => {
  it('measures 36 frames at 60 fps as 0.600 s and 44.1 cm', () => {
    const r = good(measureJump(even(60, 300), { takeoff: 100, landing: 136 }));
    expect(r.flightSeconds).toBeCloseTo(0.6, 9);
    expect(r.heightCm).toBeCloseTo(44.145, 6);
    expect(r.warnings).toEqual([]);
  });
  it('shows the height if either mark is one frame out', () => {
    const r = good(measureJump(even(60, 300), { takeoff: 100, landing: 136 }));
    expect(r.lowCm).toBeCloseTo(heightCm(35 / 60), 9);
    expect(r.highCm).toBeCloseTo(heightCm(37 / 60), 9);
  });
  it('uses the real frame times, not the frame count', () => {
    const times = even(60, 300).map((t, i) => (i >= 120 ? t + 0.05 : t)); // three frames lost in mid-air
    expect(good(measureJump(times, { takeoff: 100, landing: 136 })).flightSeconds).toBeCloseTo(0.65, 9);
  });
  it('works when the last frame is the landing', () => {
    const r = good(measureJump(even(60, 137), { takeoff: 100, landing: 136 }));
    expect(r.highCm).toBeCloseTo(heightCm(37 / 60), 9);
  });
  it('warns about a slow video', () => {
    expect(good(measureJump(even(30, 150), { takeoff: 50, landing: 68 })).warnings[0]).toMatch(/only 30 frames/);
  });
  it('warns when frame times next to a mark are uneven, like the real iPhone hiccup of 31.7 then 3.3 ms', () => {
    const times = even(60, 300).map((t, i) => (i === 100 ? t + 0.014 : t));
    expect(good(measureJump(times, { takeoff: 100, landing: 136 })).warnings[0]).toMatch(/uneven/);
    expect(good(measureJump(times, { takeoff: 60, landing: 90 })).warnings).toEqual([]);
  });
  it.each([
    ['landing before take-off', { takeoff: 136, landing: 100 }, /after take-off/],
    ['both marks on one frame', { takeoff: 100, landing: 100 }, /after take-off/],
    ['already in the air at the start', { takeoff: 0, landing: 36 }, /already off the ground/],
    ['marks too close', { takeoff: 100, landing: 104 }, /too close/],
    ['marks too far apart', { takeoff: 100, landing: 200 }, /too far apart/],
    ['a mark outside the video', { takeoff: 100, landing: 999 }, /not on a frame/],
  ])('gives a reason, not a height: %s', (_, marks, reason) => {
    const r = measureJump(even(60, 300), marks);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(reason);
  });
  it('gives no height when the frame times are unusable', () => {
    expect(measureJump([0, 0, 0, 0], { takeoff: 1, landing: 3 }).ok).toBe(false);
  });
});
