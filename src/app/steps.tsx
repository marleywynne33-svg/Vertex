import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { explain } from '../camera/camera.ts';
import { FramePictures } from '../measure/framePictures.ts';
import { VideoFrames } from '../measure/videoFrames.ts';
import { fingerprint } from '../store/jumps.ts';

export interface Steps {
  times: readonly number[] | null;
  frame: number;
  last: number;
  go: (to: number) => void;
  /** True only when the picture on screen really is the chosen frame. Nothing may be marked before that. */
  ready: boolean;
  shown: number;
  canvas: RefObject<HTMLCanvasElement | null>;
  problem: string;
  setProblem: (text: string) => void;
}

/** Opens a saved video for stepping, one frame at a time. `load` runs once; it may return the frame to start on. */
export function useSteps(load: () => Promise<{ video: Blob; fingerprint: string; start?: number }>): Steps {
  const canvas = useRef<HTMLCanvasElement>(null);
  const first = useRef(load);
  const [opened, setOpened] = useState<{ frames: VideoFrames; pictures: FramePictures } | null>(null);
  const [frame, setFrame] = useState(0);
  const [shown, setShown] = useState(-1);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let left = false;
    let close = () => {};
    (async () => {
      const saved = await first.current();
      if ((await fingerprint(saved.video)) !== saved.fingerprint) throw new Error('The saved video is damaged, so it cannot be measured.');
      const frames = await VideoFrames.open(saved.video);
      if (left) return frames.close();
      const pictures = new FramePictures(frames);
      close = () => {
        pictures.close();
        frames.close();
      };
      if (!frames.canDecode) throw new Error('This phone cannot open the video frame by frame.');
      setFrame(saved.start ?? 0);
      setOpened({ frames, pictures });
    })().catch((e) => !left && setProblem(explain(e)));
    return () => {
      left = true;
      close();
    };
  }, []);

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
  return {
    times: opened?.frames.times ?? null,
    frame,
    last,
    go: (to) => setFrame(Math.max(0, Math.min(last, to))),
    ready: !!opened && shown === frame,
    shown,
    canvas,
    problem,
    setProblem,
  };
}

/** The picture, slider and step buttons. */
export function StepView({ steps, tag, zoomHint }: { steps: Steps; tag?: ReactNode; zoomHint: string }) {
  const { times, frame, last, go, shown, canvas, problem } = steps;
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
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
      <p className="dim center">{zoom ? 'Tap the picture to zoom out.' : zoomHint}</p>
      <input type="range" aria-label="Move through the video" min={0} max={last} value={frame} disabled={!times} onChange={(e) => go(e.currentTarget.valueAsNumber)} />
      <p className="center">{times ? <>Frame {frame + 1} of {last + 1}, at {(times[frame]! - times[0]!).toFixed(3)} s</> : problem ? '' : 'Opening…'}</p>
      <div className="row steps">
        <button aria-label="Back 10 frames" disabled={!times || frame === 0} onClick={() => go(frame - 10)}>−10</button>
        <button aria-label="Back 1 frame" disabled={!times || frame === 0} onClick={() => go(frame - 1)}>◀ 1</button>
        <button aria-label="Forward 1 frame" disabled={!times || frame === last} onClick={() => go(frame + 1)}>1 ▶</button>
        <button aria-label="Forward 10 frames" disabled={!times || frame === last} onClick={() => go(frame + 10)}>+10</button>
      </div>
    </>
  );
}
