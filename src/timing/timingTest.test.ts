import { describe, expect, it } from 'vitest';
import { compareRun, judge, PASS, readClock, type Camera, type Run } from './timingTest.ts';

const times = Array.from({ length: 300 }, (_, i) => i / 60);
/** A run where the stopwatch moved on by half a second, less the given difference. */
const run = (difference: number, camera: Camera = 'back', start = 10): Run => ({
  camera, times, first: { frame: 60, clock: start }, second: { frame: 90, clock: (start + 0.5 - difference) % 60 },
});

describe('readClock', () => {
  it.each([['12.345', 12.345], [' 02.100 ', 2.1], ['7,250', 7.25], ['59.999', 59.999]])('reads %s', (t, v) => expect(readClock(t)).toBe(v));
  it.each(['', '12', '12.3', '12.34', '60.000', '12.3456', 'abc', '-1.000'])('refuses "%s"', (t) => expect(readClock(t)).toBeNull());
});

describe('compareRun', () => {
  it('gives VERTEX time minus stopwatch time', () => {
    const r = compareRun(run(0.012));
    expect(r.ok && r.vertexSeconds).toBeCloseTo(0.5, 9);
    expect(r.ok && r.difference).toBeCloseTo(0.012, 9);
  });
  it('copes with the stopwatch passing 60', () => {
    const r = compareRun(run(0.003, 'back', 59.8));
    expect(r.ok && r.difference).toBeCloseTo(0.003, 9);
  });
  it('refuses frames that are not about half a second apart, or in the wrong order', () => {
    expect(compareRun({ ...run(0), second: { frame: 70, clock: 10.2 } }).ok).toBe(false);
    expect(compareRun({ ...run(0), second: { frame: 30, clock: 9.5 } }).ok).toBe(false);
    expect(compareRun({ ...run(0), second: null }).ok).toBe(false);
  });
});

describe('judge', () => {
  const verdict = (...d: number[]) => judge('back', d.map((x) => run(x))).verdict;
  it('needs three runs', () => expect(verdict(0, 0)).toBe('not finished'));
  it('passes small, balanced differences', () => expect(verdict(0.015, -0.012, 0.004)).toBe('pass'));
  it('fails one run over 0.020 s, and never leaves it out', () => expect(verdict(0.021, 0, -0.01, 0, 0, 0)).toBe('fail'));
  it('fails when the average leans more than 0.005 s one way', () => {
    expect(verdict(0.006, 0.007, 0.006)).toBe('fail');
    expect(verdict(-0.006, -0.007, -0.006)).toBe('fail');
  });
  it('reports the average with signs kept and with signs ignored', () => {
    const v = judge('back', [run(0.018), run(-0.018), run(0.003)]);
    expect(v.average).toBeCloseTo(0.001, 9);
    expect(v.averageSize).toBeCloseTo(0.013, 9);
  });
  it('keeps the pass marks that were fixed before filming', () => expect(PASS).toEqual({ runsPerCamera: 3, averageSeconds: 0.005, eachSeconds: 0.02 }));
  it('judges each camera by itself', () => {
    const runs = [run(0), run(0), run(0), run(0.1, 'front')];
    expect(judge('back', runs).verdict).toBe('pass');
    expect(judge('front', runs).verdict).toBe('not finished');
  });
});
