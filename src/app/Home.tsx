import { useEffect, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { TIMING_PASSED, trust } from '../measure/trust.ts';
import { sendState } from '../send/files.ts';
import { listJumps, type Jump } from '../store/jumps.ts';
import { Chart } from './Chart.tsx';
import { best, measured, rows, type Row } from './history.ts';
import { SendAll } from './SendAll.tsx';

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const heightText = ({ result }: Row) => (!result ? 'Not marked yet' : result.ok ? `${result.heightCm.toFixed(1)} cm` : 'Check marks');
const SENT = { never: 'not sent', changed: 'changed since sent', sent: 'shared' };

interface Props {
  onNewJump: () => void;
  onOpen: (id: string) => void;
  onChecks: () => void;
  onTiming: () => void;
  onUpdate: (() => void) | null;
}

export function Home({ onNewJump, onOpen, onChecks, onTiming, onUpdate }: Props) {
  const [jumps, setJumps] = useState<Jump[] | null>(null);
  const [problem, setProblem] = useState('');
  const load = () => listJumps().then(setJumps, (e) => setProblem(`Your saved jumps could not be opened: ${explain(e)}`));
  useEffect(() => {
    void load();
  }, []);

  const all = rows(jumps ?? []);
  const heights = measured(all);
  const top = best(heights);
  return (
    <main>
      <h1>VERTEX</h1>
      {onUpdate && <button onClick={onUpdate}>New version ready. Tap to update</button>}
      <button className="go huge" onClick={onNewJump}>New jump</button>
      {problem && <section className="card alert" role="alert"><p>{problem}</p></section>}
      {jumps && <SendAll jumps={jumps} onSent={load} />}
      {top && (
        <section className="card" aria-label="Best">
          <h2>Best so far</h2>
          <p className="height">{top.result.heightCm.toFixed(1)} <small>cm</small></p>
          <p className="dim">{when(top.jump.filmedAt)}. Could be {top.result.lowCm.toFixed(1)} to {top.result.highCm.toFixed(1)} cm if one mark is one frame out.</p>
          <p className="trust-tag">{trust(top.jump).text}</p>
          {top.result.warnings.map((w) => <p key={w} className="bad">{w}</p>)}
          {heights.length > 1 && <Chart jumps={heights} />}
        </section>
      )}
      <section className="card">
        <h2>Kept jumps</h2>
        {jumps?.length === 0 && <p className="dim">None yet.</p>}
        {all.map((r) => (
          <button key={r.jump.id} className="jump" onClick={() => onOpen(r.jump.id)}>
            <span>
              {when(r.jump.filmedAt)}
              <small>{r.fps ? `${r.fps.toFixed(0)} fps, ` : ''}{SENT[sendState(r.jump)]}</small>
              {r.jump.notes && <small className="note">{r.jump.notes}</small>}
            </span>
            <b>{heightText(r)}</b>
          </button>
        ))}
      </section>
      <section className="card trust">
        <b>Heights are not fully checked yet</b>
        <p>The back camera’s timing passed the stopwatch test on {TIMING_PASSED}. Heights still have to be compared with another way of measuring.</p>
      </section>
      <div className="row">
        <button className="quiet" onClick={onTiming}>Timing test</button>
        <button className="quiet" onClick={onChecks}>Phone checks</button>
      </div>
    </main>
  );
}
