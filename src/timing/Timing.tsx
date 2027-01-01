import { useEffect, useState } from 'react';
import { Film } from '../app/Film.tsx';
import type { Take } from '../app/Review.tsx';
import { shareFiles } from '../app/share.ts';
import { StepView, useSteps } from '../app/steps.tsx';
import { explain } from '../camera/camera.ts';
import { VideoFrames } from '../measure/videoFrames.ts';
import { TIMING_PASSED } from '../measure/trust.ts';
import { addRun, deleteRun, listRuns, openRun, saveRun, type SavedRun } from './store.ts';
import { compareRun, judge, PASS, readClock, type Camera, type CameraVerdict, type Reading } from './timingTest.ts';

const signed = (s: number) => `${s >= 0 ? '+' : '−'}${Math.abs(s).toFixed(3)} s`;
const fileName = (r: SavedRun) => `vertex-timing-${r.camera}-${r.filmedAt.slice(0, 19).replace(/[:T]/g, '-')}`;

type View = { name: 'list' } | { name: 'film' } | { name: 'read'; id: string };

export function Timing({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<View>({ name: 'list' });
  const [problem, setProblem] = useState('');

  async function filmed(take: Take) {
    setProblem('');
    try {
      const frames = await VideoFrames.open(take.blob);
      const { times } = frames;
      frames.close();
      setView({ name: 'read', id: await addRun({ camera: take.camera, times }, take.filmedAt, take.blob) });
    } catch (e) {
      setProblem(`That film could not be used: ${explain(e)}`);
      setView({ name: 'list' });
    }
  }

  if (view.name === 'film') return <Film stopwatch onBack={() => setView({ name: 'list' })} onFilmed={(t) => void filmed(t)} />;
  if (view.name === 'read') return <ReadRun key={view.id} id={view.id} onBack={() => setView({ name: 'list' })} />;
  return <RunList problem={problem} onFilm={() => setView({ name: 'film' })} onOpen={(id) => setView({ name: 'read', id })} onBack={onBack} />;
}

function Verdict({ v }: { v: CameraVerdict }) {
  const name = v.camera === 'back' ? 'Back camera' : 'Front camera';
  return (
    <div className="result">
      <p><b>{name}: </b><b className={v.verdict === 'pass' ? 'good' : v.verdict === 'fail' ? 'bad' : 'dim'}>
        {v.verdict === 'not finished' ? `${v.runs} of ${PASS.runsPerCamera} runs done` : v.verdict === 'pass' ? 'PASS' : 'FAIL'}
      </b></p>
      {v.average !== null && (
        <>
          <p>Average with signs kept: <b>{signed(v.average)}</b></p>
          <p>Average size of the errors: <b>{v.averageSize!.toFixed(3)} s</b></p>
          <p>Worst run: <b>{signed(v.worst!)}</b></p>
        </>
      )}
    </div>
  );
}

function RunList({ problem, onFilm, onOpen, onBack }: { problem: string; onFilm: () => void; onOpen: (id: string) => void; onBack: () => void }) {
  const [runs, setRuns] = useState<SavedRun[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    listRuns().then(setRuns, (e) => setError(explain(e)));
  }, []);
  const verdicts = (['back', 'front'] as Camera[]).map((c) => judge(c, runs));

  async function shareResults() {
    const text = JSON.stringify(
      {
        about: 'VERTEX stopwatch test results',
        passMarks: PASS,
        verdicts,
        runs: runs.map((r) => ({ video: fileName(r), camera: r.camera, first: r.first, second: r.second, result: compareRun(r) })),
      },
      null,
      1,
    );
    try {
      if ((await shareFiles([new File([text], 'vertex-timing-results.txt', { type: 'text/plain' })])) === 'unsupported') setError('Sharing is not available in this browser.');
    } catch (e) {
      setError(explain(e));
    }
  }

  return (
    <main>
      <h1>Timing test</h1>
      <p className="good">The back camera passed on {TIMING_PASSED}. The PC read three films, so films without typed numbers still say “Not finished” below.</p>
      <p>Checks that VERTEX’s time matches a real clock. Do {PASS.runsPerCamera} runs with each camera.</p>
      {(problem || error) && <section className="card alert" role="alert"><p>{problem || error}</p></section>}
      <button className="go huge" onClick={onFilm}>Film the stopwatch</button>
      <section className="card">
        <h2>Result</h2>
        {verdicts.map((v) => <Verdict key={v.camera} v={v} />)}
        <p className="dim">
          To pass: the average with signs kept within {PASS.averageSeconds.toFixed(3)} s, and every run within {PASS.eachSeconds.toFixed(3)} s. Set before any filming.
        </p>
      </section>
      <section className="card">
        <h2>Runs</h2>
        {!runs.length && <p className="dim">None yet.</p>}
        {runs.map((r, i) => {
          const c = compareRun(r);
          return (
            <button key={r.id} className="jump" onClick={() => onOpen(r.id)}>
              <span>Run {i + 1}, {r.camera}</span>
              <b>{c.ok ? signed(c.difference) : 'Not finished'}</b>
            </button>
          );
        })}
      </section>
      <button disabled={!runs.length} onClick={() => void shareResults()}>Share results</button>
      <button onClick={onBack}>Back to jumps</button>
    </main>
  );
}

function ReadRun({ id, onBack }: { id: string; onBack: () => void }) {
  const [run, setRun] = useState<SavedRun | null>(null);
  const [video, setVideo] = useState<Blob | null>(null);
  const [typed, setTyped] = useState('');
  const [saved, setSaved] = useState(false);
  const steps = useSteps(async () => {
    const o = await openRun(id);
    setRun(o.run);
    setVideo(o.video);
    return { video: o.video, fingerprint: o.run.fingerprint, start: o.run.first?.frame ?? Math.min(60, o.run.times.length - 1) };
  });
  const { frame, go, last, ready, setProblem } = steps;
  const clock = readClock(typed);

  function set(which: 'first' | 'second') {
    const reading: Reading = { frame, clock: clock! };
    const next: SavedRun = { ...run!, [which]: reading };
    setRun(next);
    setTyped('');
    setSaved(false);
    setProblem('');
    saveRun(next).then(() => setSaved(true), (e) => setProblem(`Not saved: ${explain(e)}`));
    if (which === 'first' && !next.second) {
      const half = next.times.findIndex((t) => t >= next.times[frame]! + 0.5);
      go(half < 0 ? last : half);
    }
  }

  const result = run?.first && run.second ? compareRun(run) : null;
  const label = (r: Reading | null, name: string) => (r ? `${name}: ${r.clock.toFixed(3)}` : `${name}: not set`);
  return (
    <main className="marking">
      <button onClick={onBack}>Done</button>
      <StepView
        steps={steps}
        tag={frame === run?.first?.frame ? 'FIRST' : frame === run?.second?.frame ? 'SECOND' : ''}
        zoomHint="Tap the picture to zoom in on the numbers."
      />
      <label className="typing">
        Type the <b>biggest number you can read clearly</b>
        <input inputMode="decimal" autoComplete="off" placeholder="12.345" value={typed} onChange={(e) => setTyped(e.currentTarget.value)} />
      </label>
      <div className="row">
        <button className="go" disabled={!ready || clock === null} onClick={() => set('first')}>Use as first</button>
        <button className="go" disabled={!ready || clock === null} onClick={() => set('second')}>Use as second<small>half a second later</small></button>
      </div>
      <div className="row">
        <button className="quiet" disabled={!run?.first} onClick={() => go(run!.first!.frame)}>{label(run?.first ?? null, 'First')}</button>
        <button className="quiet" disabled={!run?.second} onClick={() => go(run!.second!.frame)}>{label(run?.second ?? null, 'Second')}</button>
      </div>
      {result && !result.ok && <section className="card alert" role="alert"><p>{result.reason}</p></section>}
      {result?.ok && (
        <section className="card" aria-label="Result">
          <p>VERTEX says <b>{result.vertexSeconds.toFixed(3)} s</b></p>
          <p>Stopwatch says <b>{result.clockSeconds.toFixed(3)} s</b></p>
          <p className="big">Difference {signed(result.difference)}</p>
          {Math.abs(result.difference) > 0.05 && <p className="bad" role="alert">That is a big difference. Check you typed both numbers correctly.</p>}
          {saved && <p className="good" role="status">Run saved</p>}
        </section>
      )}
      <button disabled={!run || !video} onClick={() => {
        const name = fileName(run!);
        const info = { about: 'VERTEX frame times', video: name, camera: run!.camera, frameTimesSeconds: run!.times };
        shareFiles([
          new File([video!], `${name}.${video!.type.includes('webm') ? 'webm' : 'mp4'}`, { type: video!.type.split(';')[0] }),
          new File([JSON.stringify(info, null, 1)], `${name}.timing.txt`, { type: 'text/plain' }),
        ]).then((r) => r === 'unsupported' && setProblem('Sharing is not available in this browser.'), (e) => setProblem(explain(e)));
      }}>Share this video</button>
      <button className="danger" onClick={() => {
        if (confirm('Are you sure? This deletes this run. Only delete a run if the film was bad, not because of its result.')) deleteRun(id).then(onBack, (e) => setProblem(explain(e)));
      }}>Delete this run</button>
    </main>
  );
}
