import { describe, expect, it } from 'vitest';
import { summariseTiming } from './timingSummary.ts';

const even = (fps: number, n: number) => Array.from({ length: n }, (_, i) => i / fps);

describe('summariseTiming', () => {
  it('reads an even 60 fps recording', () => {
    const s = summariseTiming(even(60, 121))!;
    expect(s.averageFps).toBeCloseTo(60, 6);
    expect(s.spanSeconds).toBeCloseTo(2, 9);
    expect(s.bigGaps).toBe(0);
  });
  it('reports a lower real rate, and the gap, when frames are missing', () => {
    const s = summariseTiming(even(60, 121).filter((_, i) => i !== 50 && i !== 51))!;
    expect(s.frames).toBe(119);
    expect(s.averageFps).toBeCloseTo(59, 6);
    expect(s.bigGaps).toBe(1);
    expect(s.longestGapMs).toBeCloseTo(50, 6);
  });
  it('does not depend on the first frame being at zero', () => {
    expect(summariseTiming(even(30, 31).map((t) => t + 7))!.averageFps).toBeCloseTo(30, 6);
  });
  it('gives no answer instead of a made-up one when times are unusable', () => {
    expect(summariseTiming([])).toBeNull();
    expect(summariseTiming([0, 0.1])).toBeNull();
    expect(summariseTiming([0, 0.1, 0.1, 0.2])).toBeNull();
    expect(summariseTiming([0, NaN, 0.2])).toBeNull();
  });
});
