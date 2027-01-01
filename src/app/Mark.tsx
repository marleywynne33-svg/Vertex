import { useRef, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { measureJump, type Marks } from '../measure/jump.ts';
import { deleteJump, openJump, saveMarks } from '../store/jumps.ts';
import { StepView, useSteps } from './steps.tsx';

type Draft = { [K in keyof Marks]: number | null };

export function Mark({ id, onBack, onNewJump }: { id: string; onBack: () => void; onNewJump: () => void }) {
  const answer = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft>({ takeoff: null, landing: null });
  const [saved, setSaved] = useState<'' | 'saving' | 'saved'>('');
  const saves = useRef<Promise<void>>(Promise.resolve());
  const saveCount = useRef(0);
  const steps = useSteps(async () => {
    const { jump, video } = await openJump(id);
    if (jump.marks) setDraft(jump.marks);
    return { video, fingerprint: jump.fingerprint, start: jump.marks?.takeoff };
  });
  const { times, frame, go, ready, setProblem } = steps;

  function mark(which: keyof Marks) {
    const next = { ...draft, [which]: frame };
    setDraft(next);
    setProblem('');
    if (next.takeoff !== null && next.landing !== null) {
      const marks = { takeoff: next.takeoff, landing: next.landing };
      setSaved('saving');
      requestAnimationFrame(() => answer.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }));
      // One after another, so a quick second tap can never be overwritten by the first.
      const mine = ++saveCount.current;
      saves.current = saves.current.then(() => saveMarks(id, marks)).then(
        () => {
          if (saveCount.current === mine) setSaved('saved');
        },
        (e) => {
          setSaved('');
          setProblem(`The marks were not saved: ${explain(e)}`);
        },
      );
    }
  }

  const result = times && draft.takeoff !== null && draft.landing !== null ? measureJump(times, { takeoff: draft.takeoff, landing: draft.landing }) : null;
  const tag = (frame === draft.takeoff ? 'TAKE-OFF ' : '') + (frame === draft.landing ? 'LANDING' : '');

  return (
    <main className="marking">
      <div className="row film-go">
        <button onClick={onBack}>Done</button>
        <button onClick={onNewJump}>New jump</button>
      </div>
      <StepView steps={steps} tag={tag} zoomHint="Tap your feet in the picture to zoom in." />
      <div className="row">
        <button className="go" disabled={!ready} onClick={() => mark('takeoff')}>Take-off<small>first frame with both feet off</small></button>
        <button className="go" disabled={!ready} onClick={() => mark('landing')}>Landing<small>first frame a foot touches</small></button>
      </div>
      {(draft.takeoff !== null || draft.landing !== null) && (
        <div className="row">
          <button className="quiet" disabled={draft.takeoff === null} onClick={() => go(draft.takeoff!)}>{draft.takeoff === null ? 'Take-off not set' : `Go to take-off: ${draft.takeoff + 1}`}</button>
          <button className="quiet" disabled={draft.landing === null} onClick={() => go(draft.landing!)}>{draft.landing === null ? 'Landing not set' : `Go to landing: ${draft.landing + 1}`}</button>
        </div>
      )}
      <div ref={answer} className="answer">
        {saved && <p className={`center ${saved === 'saved' ? 'good' : 'dim'}`} role="status">{saved === 'saved' ? 'Marks saved' : 'Saving marks…'}</p>}
        {result && !result.ok && <section className="card alert" role="alert"><b className="bad">No height</b><p>{result.reason}</p></section>}
        {result?.ok && (
          <section className="card" aria-label="Result">
            <p className="height">{result.heightCm.toFixed(1)} <small>cm</small></p>
            <p>Time in the air: <b>{result.flightSeconds.toFixed(3)} s</b></p>
            <p>If one mark is one frame out: <b>{result.lowCm.toFixed(1)} to {result.highCm.toFixed(1)} cm</b></p>
            {result.warnings.map((w) => <p key={w} className="bad" role="alert">{w}</p>)}
            <p className="trust-tag">NOT TRUSTED YET: the stopwatch test has not been passed.</p>
          </section>
        )}
      </div>
      <button className="danger" onClick={() => {
        if (confirm('Are you sure? This deletes the jump and its video from this phone.')) deleteJump(id).then(onBack, (e) => setProblem(explain(e)));
      }}>Delete this jump</button>
    </main>
  );
}
