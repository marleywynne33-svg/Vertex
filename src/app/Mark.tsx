import { useEffect, useRef, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { FramePictures } from '../measure/framePictures.ts';
import { measureJump, type Marks } from '../measure/jump.ts';
import { VideoFrames } from '../measure/videoFrames.ts';
import { deleteJump, fingerprint, openJump, saveMarks, type Jump } from '../store/jumps.ts';

type Draft = { [K in keyof Marks]: number | null };
interface Opened {
  jump: Jump;
  frames: VideoFrames;
  pictures: FramePictures;
}

export function Mark({ id, onBack, onNewJump }: { id: string; onBack: () => void; onNewJump: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [frame, setFrame] = useState(0);
  const [shown, setShown] = useState(-1);
  const [draft, setDraft] = useState<Draft>({ takeoff: null, landing: null });
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState<'' | 'saving' | 'saved'>('');
  const saves = useRef<Promise<void>>(Promise.resolve());
  const saveCount = useRef(0);

  useEffect(() => {
    let left = false;
    let toClose: Opened | undefined;
    (async () => {
      const { jump, video } = await openJump(id);
      if ((await fingerprint(video)) !== jump.fingerprint) throw new Error('The saved video is damaged, so it cannot be measured.');
      const frames = await VideoFrames.open(video);
      const o = { jump, frames, pictures: new FramePictures(frames) };
      if (left) return frames.close();
      toClose = o;
      if (!frames.canDecode) throw new Error('This phone cannot open the video frame by frame.');
      setOpened(o);
      if (jump.marks) {
        setDraft(jump.marks);
        setFrame(jump.marks.takeoff);
      }
    })().catch((e) => !left && setProblem(explain(e)));
    return () => {
      left = true;
      toClose?.pictures.close();
      toClose?.frames.close();
    };
  }, [id]);

  useEffect(() => {
    if (!opened) return;
    let stale = false;
    opened.pictures.show(frame, canvas.current!).then(
      (drawn) => drawn && !stale && setShown(frame),
      (e) => !stale && setProblem(explain(e)),
    );
    return () => void (stale = true);
  }, [opened, frame]);

  const last = (opened?.frames.times.length ?? 1) - 1;
  const go = (to: number) => setFrame(Math.max(0, Math.min(last, to)));
  // A mark can only be set once the picture on screen really is the frame being marked.
  const ready = !!opened && shown === frame;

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

  const times = opened?.frames.times;
  const at = (i: number) => (times ? (times[i]! - times[0]!).toFixed(3) : '');
  const result = times && draft.takeoff !== null && draft.landing !== null ? measureJump(times, { takeoff: draft.takeoff, landing: draft.landing }) : null;
  const tag = (frame === draft.takeoff ? 'TAKE-OFF ' : '') + (frame === draft.landing ? 'LANDING' : '');

  return (
    <main className="marking">
      <div className="row film-go">
        <button onClick={onBack}>Done</button>
        <button onClick={onNewJump}>New jump</button>
      </div>
      {problem && <section className="card alert" role="alert"><p>{problem}</p></section>}
      <div
        className="picture"
        onClick={(e) => {
          const r = canvas.current!.getBoundingClientRect();
          setZoom(zoom ? null : { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
        }}
      >
        <canvas ref={canvas} data-frame={shown} style={zoom ? { transform: 'scale(3)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} />
        {tag && <b className="tag">{tag}</b>}
      </div>
      <p className="dim center">{zoom ? 'Tap the picture to zoom out.' : 'Tap your feet in the picture to zoom in.'}</p>
      <input type="range" aria-label="Move through the video" min={0} max={last} value={frame} disabled={!opened} onChange={(e) => go(e.currentTarget.valueAsNumber)} />
      <p className="center">{opened ? <>Frame {frame + 1} of {last + 1}, at {at(frame)} s</> : problem ? '' : 'Opening…'}</p>
      <div className="row steps">
        <button aria-label="Back 10 frames" disabled={!opened || frame === 0} onClick={() => go(frame - 10)}>−10</button>
        <button aria-label="Back 1 frame" disabled={!opened || frame === 0} onClick={() => go(frame - 1)}>◀ 1</button>
        <button aria-label="Forward 1 frame" disabled={!opened || frame === last} onClick={() => go(frame + 1)}>1 ▶</button>
        <button aria-label="Forward 10 frames" disabled={!opened || frame === last} onClick={() => go(frame + 10)}>+10</button>
      </div>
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
          <p className="trust-tag">NOT TRUSTED YET: the stopwatch test has not been done.</p>
        </section>
      )}
      </div>
      <button className="danger" onClick={() => {
        if (confirm('Are you sure? This deletes the jump and its video from this phone.')) deleteJump(id).then(onBack, (e) => setProblem(explain(e)));
      }}>Delete this jump</button>
    </main>
  );
}
