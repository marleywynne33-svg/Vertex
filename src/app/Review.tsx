import { useEffect, useRef, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { summariseTiming, type TimingSummary } from '../measure/timingSummary.ts';
import { VideoFrames } from '../measure/videoFrames.ts';
import { keepJump } from '../store/jumps.ts';

export interface Take {
  blob: Blob;
  filmedAt: string;
  camera: 'front' | 'back';
}
interface Checked {
  times: readonly number[];
  timing: TimingSummary | null;
  problem: string;
}

interface Props {
  take: Take;
  onKept: (id: string) => void;
  onRedo: () => void;
  onDelete: () => void;
}

export function Review({ take, onKept, onRedo, onDelete }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    const url = URL.createObjectURL(take.blob);
    const v = video.current!;
    v.src = url;
    v.play().catch(() => {}); // the play button still works if the phone wants a tap first
    let left = false;
    VideoFrames.open(take.blob)
      .then((f) => {
        const timing = summariseTiming(f.times);
        const bad = !timing ? 'The frame times in this video cannot be used, so it cannot give a height.' : !f.canDecode ? 'This phone cannot open the video frame by frame, so it cannot give a height.' : '';
        if (!left) setChecked({ times: f.times, timing, problem: bad });
        f.close();
      })
      .catch((e) => !left && setChecked({ times: [], timing: null, problem: `This video cannot be measured: ${explain(e)}` }));
    return () => {
      left = true;
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
    };
  }, [take]);

  async function keep() {
    setSaving(true);
    setProblem('');
    try {
      await navigator.storage?.persist?.().catch(() => false);
      onKept((await keepJump(take.blob, checked!.times, take.filmedAt, take.camera)).id);
    } catch (e) {
      setProblem(explain(e));
      setSaving(false);
    }
  }

  return (
    <main>
      <h1>Your jump</h1>
      <video ref={video} className="tall" muted playsInline loop controls />
      {problem && <section className="card alert" role="alert"><p>{problem}</p></section>}
      {checked?.problem && <p className="bad" role="alert">{checked.problem}</p>}
      {checked?.timing && (
        <p className={checked.timing.averageFps < 50 ? 'bad' : 'dim'}>
          Recorded at {checked.timing.averageFps.toFixed(1)} fps.
          {checked.timing.averageFps < 50 && ' That is slow, so the height would be less exact. Try brighter light.'}
        </p>
      )}
      <p>Can you see both feet the whole time, and your whole body at the top?</p>
      <button className="go huge" disabled={saving || !checked} onClick={() => void keep()}>{saving ? 'Saving…' : 'Keep'}</button>
      <button className="huge" disabled={saving} onClick={onRedo}>Redo</button>
      <button className="danger huge" disabled={saving} onClick={() => confirm('Are you sure? This deletes the video.') && onDelete()}>Delete</button>
    </main>
  );
}
