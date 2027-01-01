// Compares the app's frame times with ffprobe (a separate program) and with the known truth.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { VideoFrames } from '../src/measure/videoFrames.ts';
import { DIR, FIXTURES, trueFrames, trueTime } from './fixtures.ts';

const run = promisify(execFile);
const fromFirst = (t: readonly number[]) => t.map((x) => x - t[0]!);
const worst = (a: number[], b: number[]) => (a.length === b.length ? Math.max(...a.map((x, i) => Math.abs(x - b[i]!))) : Infinity);

const ok = await Promise.all(FIXTURES.map(async (f) => {
  const path = `${DIR}/${f.name}.mp4`;
  const v = await VideoFrames.open(new Blob([await readFile(path)]));
  const app = fromFirst(v.times);
  v.close();
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', path]);
  const probe = fromFirst(stdout.split(/\s+/).map((l) => parseFloat(l)).filter(Number.isFinite));
  const truth = fromFirst(trueFrames(f).map((i) => trueTime(f, i)));
  const p = worst(app, probe) * 1000, t = worst(app, truth) * 1000;
  const pass = p < 0.02 && t < 0.02;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${f.name}: ${app.length} frames (ffprobe ${probe.length}, truth ${truth.length}), worst difference ${p.toFixed(4)} ms from ffprobe, ${t.toFixed(4)} ms from truth`);
  return pass;
}));
if (ok.includes(false)) process.exit(1);
