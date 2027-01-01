// Checks that jumps sent from the phone really reached this PC, complete and undamaged.
// It never opens a results file, so the independent analysis stays independent.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { VideoFrames } from '../src/measure/videoFrames.ts';

export interface Arrival { name: string; problem: string; frames: number; results: number }

export async function checkArrived(folder: string): Promise<Arrival[]> {
  const files = await readdir(folder);
  const names = [...new Set(files.flatMap((f) => /^(vertex-jump-[\d-]{19})[ .]/.exec(f)?.[1] ?? []))].sort();
  return Promise.all(names.map(async (name) => {
    const mine = files.filter((f) => f.startsWith(name));
    const video = mine.find((f) => /\.(mp4|webm)$/.test(f)), timing = mine.find((f) => f.includes('.timing'));
    const out: Arrival = { name, problem: '', frames: 0, results: mine.filter((f) => f.includes('.results')).length };
    try {
      if (!video) out.problem = 'the video is missing';
      else if (!timing) out.problem = 'the timing file is missing';
      else {
        const [bytes, text] = await Promise.all([readFile(join(folder, video)), readFile(join(folder, timing), 'utf8')]);
        const t = JSON.parse(text) as { videoSha256: string; frameTimesSeconds: number[] };
        const v = await VideoFrames.open(new Blob([bytes]));
        out.frames = v.times.length;
        const same = v.times.length === t.frameTimesSeconds.length && v.times.every((x, i) => Math.abs(x - t.frameTimesSeconds[i]!) < 1e-6);
        v.close();
        if (createHash('sha256').update(bytes).digest('hex') !== t.videoSha256) out.problem = 'the video is not the same as on the phone';
        else if (!same) out.problem = 'the frame times do not match the video';
        else if (!out.results) out.problem = 'the results file is missing';
      }
    } catch (e) {
      out.problem = `could not be read: ${e instanceof Error ? e.message : e}`;
    }
    return out;
  }));
}

if (import.meta.main) {
  const folder = process.argv[2];
  if (!folder) throw new Error('Say which folder to look in.');
  const all = await checkArrived(folder);
  for (const a of all) console.log(`${a.problem ? 'PROBLEM' : 'OK'}  ${a.name}: ${a.problem || `${a.frames} frames, undamaged, ${a.results} results file${a.results > 1 ? 's' : ''} (not opened)`}`);
  console.log(`${all.filter((a) => !a.problem).length} of ${all.length} jumps arrived complete`);
  if (all.some((a) => a.problem)) process.exit(1);
}
