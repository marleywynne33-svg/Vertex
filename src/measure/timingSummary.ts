/** What the frame times in a recorded file say. Every value comes from the file, none is assumed. */
export interface TimingSummary {
  frames: number;
  spanSeconds: number;
  averageFps: number;
  shortestGapMs: number;
  typicalGapMs: number;
  longestGapMs: number;
  /** Gaps more than 1.5 times the typical gap: places where a frame is probably missing. */
  bigGaps: number;
}

/** Returns null when there are too few frames, or the times are unusable, to say anything. */
export function summariseTiming(times: readonly number[]): TimingSummary | null {
  if (times.length < 3 || times.some((t) => !Number.isFinite(t))) return null;
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i]! - times[i - 1]!);
  if (gaps.some((g) => g <= 0)) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const typical = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const span = times.at(-1)! - times[0]!;
  return {
    frames: times.length,
    spanSeconds: span,
    averageFps: gaps.length / span,
    shortestGapMs: sorted[0]! * 1000,
    typicalGapMs: typical * 1000,
    longestGapMs: sorted.at(-1)! * 1000,
    bigGaps: gaps.filter((g) => g > typical * 1.5).length,
  };
}
