import { useRef, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { measureJump, type Marks } from '../measure/jump.ts';
import { trust } from '../measure/trust.ts';
import { jumpFiles, sendState, sentNow } from '../send/files.ts';
import { deleteJump, openJump, updateJump, type Jump } from '../store/jumps.ts';
import { Player } from './Player.tsx';
import { shareFiles } from './share.ts';
import { StepView, useSteps } from './steps.tsx';

type Draft = { [K in keyof Marks]: number | null };

export function Mark({ id, onBack, onNewJump }: { id: string; onBack: () => void; onNewJump: () => void }) {
  const answer = useRef<HTMLDivElement>(null);
  const [jump, setJump] = useState<Jump | null>(null);
  const [video, setVideo] = useState<Blob | null>(null);
  const [watching, setWatching] = useState(false);
  const [draft, setDraft] = useState<Draft>({ takeoff: null, landing: null });
  const [saved, setSaved] = useState<{ what: 'Marks' | 'Notes'; done: boolean } | null>(null);
  const [sending, setSending] = useState('');
  const saves = useRef<Promise<void>>(Promise.resolve());
  const saveCount = useRef(0);
  const steps = useSteps(async () => {
    const o = await openJump(id);
    setJump(o.jump);
    setVideo(o.video);
    if (o.jump.marks) setDraft(o.jump.marks);
    return { video: o.video, fingerprint: o.jump.fingerprint, start: o.jump.marks?.takeoff };
  });
  const { times, frame, go, ready, setProblem } = steps;

  function save(what: 'Marks' | 'Notes', change: Partial<Pick<Jump, 'marks' | 'notes'>>) {
    setJump((j) => j && { ...j, ...change });
    setSaved({ what, done: false });
    setSending('');
    // One after another, so a quick second change can never be overwritten by the first.
    const mine = ++saveCount.current;
    saves.current = saves.current.then(() => updateJump(id, change)).then(
      () => {
        if (saveCount.current === mine) setSaved({ what, done: true });
      },
      (e) => {
        setSaved(null);
        setProblem(`${what} not saved: ${explain(e)}`);
      },
    );
  }

  function mark(which: keyof Marks) {
    const next = { ...draft, [which]: frame };
    setDraft(next);
    setProblem('');
    if (next.takeoff !== null && next.landing !== null) {
      save('Marks', { marks: { takeoff: next.takeoff, landing: next.landing } });
      requestAnimationFrame(() => answer.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }));
    }
  }

  async function send() {
    const at = new Date();
    const sent = sentNow(jump!, at);
    try {
      const how = await shareFiles(jumpFiles(jump!, video!, at));
      if (how === 'unsupported') setSending('This browser cannot share files.');
      if (how === 'cancelled') setSending('Not sent.');
      if (how === 'shared') {
        await updateJump(id, { sent });
        setJump((j) => j && { ...j, sent });
        setSending('');
      }
    } catch (e) {
      setSending(`Not sent: ${explain(e)}`);
    }
  }

  const result = times && draft.takeoff !== null && draft.landing !== null ? measureJump(times, { takeoff: draft.takeoff, landing: draft.landing }) : null;
  const tag = (frame === draft.takeoff ? 'TAKE-OFF ' : '') + (frame === draft.landing ? 'LANDING' : '');
  const state = jump && sendState(jump);
  const saving = saved?.done === false;
  const savedLine = (what: 'Marks' | 'Notes') =>
    saved?.what === what && <p className={`center ${saved.done ? 'good' : 'dim'}`} role="status">{saved.done ? `${what} saved` : `Saving ${what.toLowerCase()}…`}</p>;

  return (
    <main className="marking">
      <div className="row film-go">
        <button disabled={saving} onClick={onBack}>Done</button>
        <button disabled={saving} onClick={onNewJump}>New jump</button>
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
        {savedLine('Marks')}
        {result && !result.ok && <section className="card alert" role="alert"><b className="bad">No height</b><p>{result.reason}</p></section>}
        {result?.ok && (
          <section className="card" aria-label="Result">
            <p className="height">{result.heightCm.toFixed(1)} <small>cm</small></p>
            <p>Time in the air: <b>{result.flightSeconds.toFixed(3)} s</b></p>
            <p>If one mark is one frame out: <b>{result.lowCm.toFixed(1)} to {result.highCm.toFixed(1)} cm</b></p>
            {result.warnings.map((w) => <p key={w} className="bad" role="alert">{w}</p>)}
            {jump && <p className="trust-tag">{trust(jump).text}</p>}
          </section>
        )}
      </div>
      <label className="typing">
        Notes
        <textarea rows={3} maxLength={1000} placeholder="Shoes, warm-up, how it felt…" disabled={!jump} value={jump?.notes ?? ''} onChange={(e) => save('Notes', { notes: e.currentTarget.value })} />
      </label>
      {savedLine('Notes')}
      <button className="go" disabled={!jump || !video || saving} onClick={() => void send()}>Send to PC</button>
      <p className="dim center" role="status">
        {sending || (state === 'never' ? 'Not sent yet.' : state === 'changed' ? 'Changed since you last sent it. Send it again.' : state === 'sent' ? `Shared ${new Date(jump!.sent!.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. Check it is on your PC.` : '')}
      </p>
      <button disabled={!video} onClick={() => setWatching(!watching)}>{watching ? 'Close the video' : 'Watch the video'}</button>
      {watching && video && <Player blob={video} />}
      <button className="danger" onClick={() => {
        const warning = state === 'never' ? ' It has NOT been sent to your PC, so it would be gone for good.' : '';
        if (confirm(`Are you sure? This deletes the jump and its video from this phone.${warning}`)) deleteJump(id).then(onBack, (e) => setProblem(explain(e)));
      }}>Delete this jump</button>
    </main>
  );
}
