// The whole stopwatch test for one camera, with the PC reading the numbers instead of a person typing them.
// Rule fixed on 1 January 2027, before runs 2 and 3 were filmed. Pass marks are unchanged, and every film counts:
//  - the PC always uses frame 61 and the first frame at least half a second later, so no good pair can be picked;
//  - if either number cannot be read, the answer is CANNOT TELL, never another pair;
//  - the films together must pass the app's own three-run marks, and every film must also pass the every-frame check;
//  - numbers a person typed are judged too: any typed run outside the limit fails the test.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { VideoFrames } from '../src/measure/videoFrames.ts';
import { judge, PASS, type Camera, type Run } from '../src/timing/timingTest.ts';
import { checkStopwatch } from './stopwatch.ts';

const FIRST = 60; // frame 61, counting from 1
const ms = (s: number) => `${s < 0 ? '-' : '+'}${Math.abs(s).toFixed(4)} s`;

export async function judgeFilms(camera: Camera, files: string[], typed: number[] = []) {
  const films = await Promise.all(files.map(async (file) => {
    const check = await checkStopwatch(file);
    const v = await VideoFrames.open(new Blob([await readFile(file)]));
    const times = [...v.times];
    v.close();
    const second = times.findIndex((t) => t >= times[FIRST]! + 0.5);
    const a = check.clock[FIRST], b = check.clock[second];
    const run: Run | null = a == null || b == null ? null : { camera, times, first: { frame: FIRST, clock: a / 1000 }, second: { frame: second, clock: b / 1000 } };
    return { file, check, run };
  }));
  const runs = films.flatMap((f) => (f.run ? [f.run] : []));
  const marks = judge(camera, runs);
  const typedBad = typed.some((d) => Math.abs(d) > PASS.eachSeconds + 1e-9);
  const verdict = films.some((f) => f.check.verdict === 'FAIL') || marks.verdict === 'fail' || typedBad ? 'FAIL'
    : films.some((f) => !f.run || f.check.verdict !== 'PASS') ? 'CANNOT TELL'
    : marks.verdict === 'pass' ? 'PASS' : 'NOT FINISHED';
  return { films, marks, verdict };
}

if (import.meta.main) {
  const [camera, folder] = process.argv.slice(2) as [Camera, string];
  if (!folder || (camera !== 'back' && camera !== 'front')) throw new Error('Say which camera and folder: back C:/folder');
  const names = (await readdir(folder)).sort();
  const files = names.filter((n) => n.startsWith(`vertex-timing-${camera}-`) && n.endsWith('.mp4')).map((n) => join(folder, n));
  const results = names.filter((n) => /^vertex-timing-results.*\.txt$/.test(n));
  const typed: number[] = [];
  for (const n of results.slice(-1)) for (const r of JSON.parse(await readFile(join(folder, n), 'utf8')).runs) if (r.camera === camera && r.result.ok) typed.push(r.result.difference);
  const j = await judgeFilms(camera, files, typed);
  for (const f of j.films) {
    const d = f.run && judge(camera, [f.run]).average;
    console.log(`${f.file.split(/[\\/]/).at(-1)}: run ${d == null ? 'could not be read' : ms(d)}; every-frame check ${f.check.verdict} (${(f.check.within10ms * 100).toFixed(1)}% within 10 ms, ${(f.check.within20ms * 100).toFixed(1)}% within 20 ms, clock rate ${(f.check.clockRate * 100).toFixed(2)}%)`);
  }
  console.log(`typed by a person: ${typed.length ? typed.map(ms).join(', ') : 'no results file yet'}`);
  if (j.marks.average !== null) console.log(`average with signs kept ${ms(j.marks.average)}, average size ${j.marks.averageSize!.toFixed(4)} s, worst ${ms(j.marks.worst!)}`);
  console.log(`${camera.toUpperCase()} CAMERA: ${j.verdict} (${j.marks.runs} of ${PASS.runsPerCamera} films)`);
}
