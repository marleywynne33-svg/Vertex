import { useCallback, useEffect, useRef, useState } from 'react';
import { Beeps } from '../camera/beeps.ts';
import { closeCamera, explain, FILMING, FILMING_FRONT, openCamera, showPreview, startRecording, wait } from '../camera/camera.ts';
import type { Take } from './Review.tsx';

export const FILM_SECONDS = 6;
type Phase = 'opening' | 'ready' | 'countdown' | 'filming' | 'finishing' | 'problem';

interface Run {
  cancelled: boolean;
  stop: () => void;
  stopped: Promise<void>;
}

interface Props {
  /** Filming the stopwatch: same camera and recording, but no body guide, and a countdown only for the front camera. */
  stopwatch?: boolean;
  onBack: () => void;
  onFilmed: (take: Take) => void;
}

export function Film({ stopwatch = false, onBack, onFilmed }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const beeps = useRef(new Beeps());
  const run = useRef<Run | null>(null);
  const opened = useRef(false);
  const [phase, setPhase] = useState<Phase>('opening');
  const [problem, setProblem] = useState('');
  const [delay, setDelay] = useState<5 | 10>(() => (localStorage.getItem('countdown') === '5' ? 5 : 10));
  const [front, setFront] = useState(() => localStorage.getItem('camera') === 'front');
  const [count, setCount] = useState(0);
  const [shape, setShape] = useState({ w: 9, h: 16 });
  const [attempt, setAttempt] = useState(0);

  const fail = useCallback((text: string) => {
    if (run.current) run.current.cancelled = true;
    run.current = null;
    closeCamera(stream.current);
    stream.current = null;
    setProblem(text);
    setPhase('problem');
  }, []);

  useEffect(() => {
    let left = false;
    setPhase('opening');
    setProblem('');
    wait(opened.current ? 300 : 0) // iPhones need a moment between closing one camera and opening the next
      .then(() => (left ? null : openCamera(front ? FILMING_FRONT : FILMING)))
      .then(async (s) => {
        if (!s) return;
        opened.current = true;
        if (left) return closeCamera(s);
        stream.current = s;
        s.getVideoTracks()[0]!.onended = () => !left && fail('The phone switched the camera off.');
        await showPreview(s, video.current!);
        if (!left) setPhase('ready');
      })
      .catch((e) => !left && fail(explain(e)));
    // Keep the screen awake while the phone is propped up. Not every phone allows it, so failing is fine.
    let lock: WakeLockSentinel | undefined;
    navigator.wakeLock?.request('screen').then((l) => (left ? void l.release() : (lock = l)), () => {});
    const hidden = () => document.hidden && fail('VERTEX was interrupted, so nothing was filmed.');
    document.addEventListener('visibilitychange', hidden);
    return () => {
      left = true;
      if (run.current) run.current.cancelled = true;
      document.removeEventListener('visibilitychange', hidden);
      closeCamera(stream.current);
      stream.current = null;
      void lock?.release();
    };
  }, [attempt, front, fail]);
  useEffect(() => {
    const b = beeps.current;
    return () => void setTimeout(() => b.close(), 1000); // let the last beep finish
  }, []);

  async function start() {
    const s = stream.current;
    if (!s) return;
    beeps.current.unlock();
    let stop = () => {};
    const stopped = new Promise<void>((r) => (stop = r));
    const me: Run = { cancelled: false, stop, stopped };
    run.current = me;
    try {
      setPhase('countdown');
      const t0 = performance.now();
      // With the front camera the phone faces the stopwatch, so there must be time to let go and aim.
      const seconds: number = stopwatch ? (front ? 5 : 0) : delay;
      for (let n = seconds; n > 0; n--) {
        setCount(n);
        beeps.current.count(n <= 3);
        await wait(t0 + (seconds - n + 1) * 1000 - performance.now());
        if (me.cancelled) return;
      }
      const filmedAt = new Date().toISOString();
      const recording = await startRecording(s);
      if (me.cancelled) return void recording.finish().catch(() => {});
      beeps.current.go(); // only after the phone says it is really recording
      setPhase('filming');
      const began = performance.now();
      const ticker = setInterval(() => setCount(Math.max(0, Math.ceil(FILM_SECONDS - (performance.now() - began) / 1000))), 200);
      setCount(FILM_SECONDS);
      try {
        await Promise.race([wait(FILM_SECONDS * 1000), stopped, recording.interrupted]);
      } finally {
        clearInterval(ticker);
      }
      if (me.cancelled) return;
      setPhase('finishing');
      const blob = await recording.finish();
      if (me.cancelled) return;
      beeps.current.finished();
      onFilmed({ blob, filmedAt, camera: front ? 'front' : 'back' });
    } catch (e) {
      if (!me.cancelled) fail(explain(e));
    }
  }

  function stopNow() {
    if (phase === 'countdown') {
      run.current!.cancelled = true;
      run.current = null;
      setPhase('ready');
    } else run.current?.stop();
  }

  const choose = (d: 5 | 10) => {
    setDelay(d);
    localStorage.setItem('countdown', String(d));
  };
  const live = phase === 'countdown' || phase === 'filming' || phase === 'finishing';
  return (
    <div className={`film ${phase}`}>
      <div className="frame" style={{ '--w': shape.w, '--h': shape.h } as React.CSSProperties}>
        <video
          ref={video}
          muted
          playsInline
          onResize={(e) => e.currentTarget.videoWidth && setShape({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
        />
        {phase !== 'problem' && !stopwatch && (
          <>
            <div className="line head"><span>HEAD below this line</span></div>
            <svg className="body" viewBox="0 0 100 300" aria-hidden="true">
              <circle cx="50" cy="22" r="20" />
              <path d="M50 42V160M50 62 18 138M50 62 82 138M50 160 30 298M50 160 70 298" />
            </svg>
            <div className="line feet"><span>FEET on this line</span></div>
          </>
        )}
        {(phase === 'countdown' || (phase === 'filming' && !stopwatch)) && <div className="count" aria-live="assertive">{count}</div>}
        {phase === 'filming' && <div className="filming-now">{stopwatch ? 'FILMING' : 'FILMING. JUMP!'}</div>}
      </div>

      <div className="controls">
        {phase === 'problem' && (
          <>
            <p role="alert" className="bad">{problem}</p>
            <button className="go" onClick={() => setAttempt((a) => a + 1)}>Try the camera again</button>
            <button onClick={onBack}>Back</button>
          </>
        )}
        {live && <button className="danger huge" disabled={phase === 'finishing'} onClick={stopNow}>{phase === 'finishing' ? 'Finishing…' : 'Stop'}</button>}
        {(phase === 'opening' || phase === 'ready') && (
          <>
            {!stopwatch && shape.w > shape.h && <p className="bad">Turn the phone upright so your whole body fits.</p>}
            {stopwatch ? <p>{front ? 'Prop the phone upright, facing the monitor. Look from beside the monitor and fit in all four pink corners, as big as you can. You get 5 seconds after Start.' : 'Hold the phone upright and still. Fit in all four pink corners, as big as you can.'}</p> : <details>
              <summary>How to set up</summary>
              <ol>
                <li>Prop the phone upright at about knee height, leaning back slightly, roughly 3 metres from where you will jump.</li>
                <li>Mark the spot where you will jump by laying a ruler or strip of tape on the floor. Tilt the phone until that mark lines up with the FEET line on screen.</li>
                <li>Move the phone nearer or further until your head is just under the HEAD line. That leaves room for the jump.</li>
                <li>{front ? 'Check yourself on the screen from your spot.' : 'You can’t see the screen from your spot. Do one practice jump, check the playback, then adjust.'}</li>
                <li>Use bright light and keep the floor clear, so both feet are easy to see.</li>
                <li>Jump after the long beep. Land with your legs as straight as at take-off, then bend.</li>
              </ol>
            </details>}
            <div className="row">
              {[false, true].map((f) => (
                <button key={String(f)} aria-pressed={front === f} className={front === f ? 'picked' : ''} onClick={() => {
                  setFront(f);
                  localStorage.setItem('camera', f ? 'front' : 'back');
                }}>{f ? 'Front camera' : 'Back camera'}</button>
              ))}
            </div>
            {!stopwatch && <div className="row three">
              {([5, 10] as const).map((d) => (
                <button key={d} aria-pressed={delay === d} className={delay === d ? 'picked' : ''} onClick={() => choose(d)}>{d} sec</button>
              ))}
              <button onClick={() => { beeps.current.unlock(); beeps.current.go(); }}>Test beep</button>
            </div>}
            <div className="row film-go">
              <button onClick={onBack}>Back</button>
              <button className="go" disabled={phase !== 'ready'} onClick={() => void start()}>{phase === 'ready' ? 'Start' : 'Opening camera…'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
