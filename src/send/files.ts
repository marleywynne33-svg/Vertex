import { measureJump } from '../measure/jump.ts';
import { summariseTiming } from '../measure/timingSummary.ts';
import { trust } from '../measure/trust.ts';
import type { Jump } from '../store/jumps.ts';

/** never: not shared yet. changed: shared, but the marks or notes are different now. */
export type SendState = 'never' | 'changed' | 'sent';

const contents = (j: Jump) => ({ marks: j.marks, notes: j.notes ?? '' });

export function sendState(j: Jump): SendState {
  if (!j.sent) return 'never';
  const now = contents(j);
  const same = now.notes === j.sent.notes && now.marks?.takeoff === j.sent.marks?.takeoff && now.marks?.landing === j.sent.marks?.landing;
  return same ? 'sent' : 'changed';
}

/** What to remember once these files have been shared. */
export const sentNow = (j: Jump, at: Date): NonNullable<Jump['sent']> => ({ at: at.toISOString(), ...contents(j) });

/** Named by when it was filmed, in the phone's own time. It must never hint at the result. */
export function jumpName(j: Jump): string {
  const d = new Date(j.filmedAt), two = (n: number) => String(n).padStart(2, '0');
  return `vertex-jump-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
}

/** Goes with the video. Read BEFORE the independent analysis, so it must hold no marks, height or notes. */
export const timingFile = (j: Jump) => ({
  about: 'VERTEX frame times. Holds no marks, height or notes.',
  video: jumpName(j),
  filmedAt: j.filmedAt,
  camera: j.camera ?? 'not recorded',
  averageFps: summariseTiming(j.times)?.averageFps ?? null,
  videoSha256: j.fingerprint,
  frameTimesSeconds: j.times,
});

/** The app's own answer. Only to be opened AFTER the independent analysis. */
export function resultsFile(j: Jump, at: Date) {
  const r = j.marks && measureJump(j.times, j.marks);
  return {
    about: 'VERTEX results from the app. Do not open before the independent analysis is finished.',
    video: jumpName(j),
    videoSha256: j.fingerprint,
    savedAt: at.toISOString(),
    frameNumbers: 'The first frame is number 1.',
    takeoffFrame: j.marks ? j.marks.takeoff + 1 : null,
    landingFrame: j.marks ? j.marks.landing + 1 : null,
    result: !r
      ? 'Not marked yet'
      : r.ok
        ? { flightSeconds: r.flightSeconds, heightCm: r.heightCm, oneFrameOutCm: [r.lowCm, r.highCm], warnings: r.warnings }
        : `No height: ${r.reason}`,
    trust: trust(j).text,
    notes: j.notes ?? '',
  };
}

/** The files for one jump. Without the video, only the results file: for when just the marks or notes changed. */
export function jumpFiles(j: Jump, video: Blob | null, at: Date): File[] {
  const name = jumpName(j);
  const text = (content: unknown, end: string) => new File([JSON.stringify(content, null, 1)], `${name}.${end}.txt`, { type: 'text/plain' });
  const results = text(resultsFile(j, at), 'results');
  if (!video) return [results];
  const type = video.type.split(';')[0] || 'video/mp4';
  return [new File([video], `${name}.${type.includes('webm') ? 'webm' : 'mp4'}`, { type }), text(timingFile(j), 'timing'), results];
}
