import { expect, it } from 'vitest';
import { trust } from '../measure/trust.ts';
import type { Jump } from '../store/jumps.ts';
import { best, measured, rows, scale } from './history.ts';

const at = (fps: number) => Array.from({ length: fps * 4 }, (_, i) => i / fps);
const jump = (day: number, landing: number | null, times = at(60)): Jump => ({ id: String(day), filmedAt: `2027-01-0${day}T00:00:00Z`, times, marks: landing === null ? null : { takeoff: 60, landing }, fingerprint: '' });

it('finds the best and never counts a jump without a height', () => {
  const all = rows([jump(4, null), jump(3, 40), jump(2, 96), jump(1, 90)]);
  const m = measured(all);
  expect(m.map((r) => r.jump.id)).toEqual(['1', '2']);
  expect(best(m)!.jump.id).toBe('2');
  expect(best([])).toBeNull();
  expect(all[0]!.fps).toBeCloseTo(60, 3);
});
it('uses round numbers that hold every height', () => {
  for (const [lo, hi] of [[30.1, 44.9], [40, 40], [3, 130], [37.2, 38.1]] as const) {
    const s = scale(lo, hi);
    expect(s.min <= lo && s.max >= hi && s.ticks.length <= 5 && s.ticks.length >= 2, `${lo}-${hi}`).toBe(true);
  }
});
it('only calls the timing checked for what the stopwatch test covered', () => {
  expect(trust({ camera: 'back', times: at(60) }).timingChecked).toBe(true);
  expect(trust({ camera: 'back', times: at(30) }).timingChecked).toBe(false);
  expect(trust({ camera: 'front', times: at(60) }).timingChecked).toBe(false);
  expect(trust({ times: at(60) }).timingChecked).toBe(false);
});
