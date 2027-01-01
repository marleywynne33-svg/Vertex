// Compares one real recording with ffprobe and with the frame times the phone exported.
// node scripts/check-file.ts <video.mp4> [<video>.timing.txt]
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { summariseTiming } from '../src/measure/timingSummary.ts';
import { VideoFrames } from '../src/measure/videoFrames.ts';

const [video, timing] = process.argv.slice(2);
if (!video) throw new Error('Give the path of a video file.');
const v = await VideoFrames.open(new Blob([await readFile(video)]));
const here = [...v.times];
v.close();
const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', video], { encoding: 'utf8' })
  .split(/\s+/).map((l) => parseFloat(l)).filter(Number.isFinite);
const lists: [string, number[]][] = [['ffprobe', probe]];
if (timing) lists.push(['phone', JSON.parse(await readFile(timing, 'utf8')).frameTimesSeconds]);
let ok = true;
for (const [name, other] of lists) {
  const worst = other.length === here.length ? Math.max(...here.map((t, i) => Math.abs(t - here[0]! - (other[i]! - other[0]!)))) * 1000 : Infinity;
  const pass = worst < 0.02;
  ok &&= pass;
  console.log(`${pass ? 'PASS' : 'FAIL'} VERTEX code ${here.length} frames, ${name} ${other.length} frames, worst difference ${worst.toFixed(4)} ms`);
}
console.log(summariseTiming(here));
if (!ok) process.exit(1);
