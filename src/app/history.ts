import { measureJump, type JumpResult } from '../measure/jump.ts';
import { summariseTiming } from '../measure/timingSummary.ts';
import type { Jump } from '../store/jumps.ts';

export interface Row {
  jump: Jump;
  fps: number | null;
  result: JumpResult | null;
}
export type Measured = Row & { result: Extract<JumpResult, { ok: true }> };

export const rows = (jumps: readonly Jump[]): Row[] =>
  jumps.map((jump) => ({ jump, fps: summariseTiming(jump.times)?.averageFps ?? null, result: jump.marks && measureJump(jump.times, jump.marks) }));

/** Only jumps that really have a height, oldest first. */
export const measured = (all: readonly Row[]): Measured[] =>
  all.filter((r): r is Measured => r.result?.ok === true).sort((a, b) => a.jump.filmedAt.localeCompare(b.jump.filmedAt));

export const best = (m: readonly Measured[]): Measured | null => m.reduce<Measured | null>((top, r) => (!top || r.result.heightCm > top.result.heightCm ? r : top), null);

/** Round numbers for the side of the chart. */
export function scale(low: number, high: number): { min: number; max: number; ticks: number[] } {
  const step = [1, 2, 5, 10, 20, 50].find((s) => (high - low) / s <= 3) ?? 50;
  const min = Math.floor(low / step) * step, max = Math.max(min + step, Math.ceil(high / step) * step);
  return { min, max, ticks: Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step) };
}
