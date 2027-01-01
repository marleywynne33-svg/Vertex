import { summariseTiming } from './timingSummary.ts';

/** The back camera's stopwatch films passed on this day, on the phone VERTEX was made for. It covers timing, not height. */
export const TIMING_PASSED = '1 January 2027';

export function trust(jump: { camera?: 'front' | 'back'; times: readonly number[] }): { timingChecked: boolean; text: string } {
  const timingChecked = jump.camera === 'back' && (summariseTiming(jump.times)?.averageFps ?? 0) >= 50;
  return {
    timingChecked,
    text: timingChecked
      ? 'TIMING CHECKED, HEIGHT NOT YET. Heights still have to be compared with another way of measuring.'
      : 'NOT TRUSTED YET. Only back camera films at about 60 frames a second have passed the stopwatch test.',
  };
}
