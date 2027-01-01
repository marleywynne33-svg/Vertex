import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { summariseTiming, type TimingSummary } from '../measure/timingSummary.ts';
import { VideoFrames } from '../measure/videoFrames.ts';
import { record, rearCameras, type CameraAsk, type Recording } from './camera.ts';
import { shareFiles } from './share.ts';
import { deleteClip, loadClip, saveClip } from './store.ts';

interface ModeResult {
  ask: CameraAsk;
  recording?: Omit<Recording, 'blob'>;
  timing?: TimingSummary | null;
  frameTimesSeconds?: readonly number[];
  size?: string;
  codec?: string;
  error?: string;
}
interface OpenClip {
  savedAt: string;
  intact: boolean;
  frames: VideoFrames;
  timing: TimingSummary | null;
  files: File[];
}

const TEST_SECONDS = 2;
const CLIP_SECONDS = 5;
const MAIN_MODES: CameraAsk[] = [
  // First is the default: on the iPhone 16 Pro Max, 720p really records 60 fps while 1080p drops to 30.
  { label: 'Back camera, 720p, asked for 60', width: 1280, height: 720, fps: 60 },
  { label: 'Back camera, 1080p, asked for 60', width: 1920, height: 1080, fps: 60 },
  { label: 'Back camera, 1080p, insisted on 60', width: 1920, height: 1080, fps: 60, insist: true },
  { label: 'Back camera, 1080p, asked for 120', width: 1920, height: 1080, fps: 120 },
  { label: 'Back camera, 720p, asked for 240', width: 1280, height: 720, fps: 240 },
  { label: 'Front camera, 1080p, asked for 60', width: 1920, height: 1080, fps: 60, facing: 'user' },
];

const message = (e: unknown) => (e instanceof Error ? e.message || e.name : String(e));
const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** Fastest back camera mode. Within 1 fps counts as a tie, and the earlier one wins (main camera, 720p first). */
const best = (results: ModeResult[]) => {
  const back = results.filter((r) => r.timing && r.ask.facing !== 'user');
  const top = Math.max(...back.map((r) => r.timing!.averageFps));
  return back.find((r) => r.timing!.averageFps >= top - 1);
};

function Check({ name, ok, text }: { name: string; ok: boolean | null; text: string }) {
  return (
    <div className="check">
      <span>{name}</span>
      <b className={ok === null ? '' : ok ? 'good' : 'bad'}>{text}</b>
    </div>
  );
}

export function App() {
  const preview = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const openFrames = useRef<VideoFrames | null>(null);
  const update = useRef<((reload?: boolean) => Promise<void>) | null>(null);
  const [standalone] = useState(isStandalone);
  const [offlineReady, setOfflineReady] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [newVersion, setNewVersion] = useState(false);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [results, setResults] = useState<ModeResult[]>([]);
  const [clip, setClip] = useState<OpenClip | null>(null);
  const [frame, setFrame] = useState(0);
  const [stepCheck, setStepCheck] = useState('');

  const openSaved = useCallback(async () => {
    openFrames.current?.close();
    openFrames.current = null;
    setClip(null);
    setStepCheck('');
    const saved = await loadClip();
    if (!saved) return;
    const { blob, savedAt } = saved.clip;
    const frames = await VideoFrames.open(blob);
    openFrames.current = frames;
    const name = `vertex-test-${savedAt.slice(0, 19).replace(/[:T]/g, '-')}`;
    const info = { about: 'VERTEX frame times', video: name, codec: frames.codec, width: frames.width, height: frames.height, frameTimesSeconds: frames.times };
    setFrame(0);
    setClip({
      savedAt,
      intact: saved.intact,
      frames,
      timing: summariseTiming(frames.times),
      files: [
        new File([blob], `${name}.${blob.type.includes('webm') ? 'webm' : 'mp4'}`, { type: blob.type.split(';')[0] }),
        new File([JSON.stringify(info, null, 1)], `${name}.timing.txt`, { type: 'text/plain' }),
      ],
    });
  }, []);

  useEffect(() => {
    update.current = registerSW({ onNeedRefresh: () => setNewVersion(true) });
    void navigator.serviceWorker?.ready.then(() => setOfflineReady(true));
    void navigator.storage?.persisted?.().then(setPersisted);
    const net = () => setOnline(navigator.onLine);
    addEventListener('online', net);
    addEventListener('offline', net);
    openSaved().catch((e) => setProblem(`The saved video could not be opened: ${message(e)}`));
    return () => {
      removeEventListener('online', net);
      removeEventListener('offline', net);
    };
  }, [openSaved]);

  useEffect(() => {
    if (!clip?.frames.canDecode) return;
    let stale = false;
    clip.frames
      .frame(frame)
      .then((sample) => {
        const c = canvas.current;
        if (!stale && c) {
          c.width = clip.frames.width;
          c.height = clip.frames.height;
          sample.draw(c.getContext('2d')!, 0, 0, c.width, c.height);
          c.dataset.frame = String(frame);
        }
        sample.close();
      })
      .catch((e) => !stale && setProblem(message(e)));
    return () => void (stale = true);
  }, [clip, frame]);

  async function run(label: string, job: () => Promise<void>) {
    setBusy(label);
    setProblem('');
    setNote('');
    try {
      await job();
    } catch (e) {
      const denied = e instanceof DOMException && e.name === 'NotAllowedError';
      setProblem(denied ? 'The phone did not allow this. If it was the camera, close VERTEX, open it again and tap Allow.' : message(e));
    } finally {
      setBusy('');
    }
  }

  const testCameras = () =>
    run('Starting the camera…', async () => {
      const found: ModeResult[] = [];
      const tryOne = async (ask: CameraAsk, n: number, total: number) => {
        setBusy(`Camera test ${n} of ${total}. Keep VERTEX open.`);
        try {
          const { blob, ...recording } = await record(ask, TEST_SECONDS, preview.current!);
          const frames = await VideoFrames.open(blob);
          found.push({ ask, recording, timing: summariseTiming(frames.times), frameTimesSeconds: frames.times, size: `${frames.width} × ${frames.height}`, codec: frames.codec });
          frames.close();
        } catch (e) {
          if (e instanceof DOMException && e.name === 'NotAllowedError') throw e;
          const refused = e instanceof Error && e.name === 'OverconstrainedError';
          found.push({ ask, error: refused ? 'This camera cannot do that size and speed together.' : message(e) });
        }
        setResults([...found]);
      };
      await tryOne(MAIN_MODES[0]!, 1, MAIN_MODES.length);
      const others: CameraAsk[] = (await rearCameras())
        .filter((c) => c.name !== found[0]?.recording?.cameraName)
        .map((c) => ({ label: `${c.name}, 1080p, asked for 60`, width: 1920, height: 1080, fps: 60, deviceId: c.id }));
      const rest = [...MAIN_MODES.slice(1), ...others];
      for (const [i, ask] of rest.entries()) await tryOne(ask, i + 2, rest.length + 1);
    });

  const filmClip = () =>
    run('Filming for 5 seconds…', async () => {
      setPersisted((await navigator.storage?.persist?.()) ?? null);
      const { blob } = await record(best(results)?.ask ?? MAIN_MODES[0]!, CLIP_SECONDS, preview.current!);
      setBusy('Saving…');
      await saveClip(blob);
      await openSaved();
      setNote('Saved on this phone.');
    });

  const checkEveryFrame = () =>
    run('Checking every frame…', async () => {
      const frames = clip!.frames;
      for (let i = 0; i < frames.times.length; i++) (await frames.frame(i)).close();
      setStepCheck(`All ${frames.times.length} frames opened in order`);
    });

  const report = () =>
    JSON.stringify(
      {
        about: 'VERTEX camera test report',
        device: navigator.userAgent,
        openedFromHomeScreen: standalone,
        offlineReady,
        online: navigator.onLine,
        storageProtected: persisted,
        results: results.map(({ ask: { deviceId: _private, ...ask }, ...r }) => ({ ask, ...r })),
        savedVideo: clip && { savedAt: clip.savedAt, intact: clip.intact, codec: clip.frames.codec, canDecode: clip.frames.canDecode, size: `${clip.frames.width}x${clip.frames.height}`, timing: clip.timing, stepCheck },
      },
      null,
      1,
    );

  const share = (files: File[]) =>
    run('Opening the share sheet…', async () => {
      const outcome = await shareFiles(files);
      if (outcome === 'unsupported') throw new Error('Sharing these files is not available in this browser.');
      setNote(outcome === 'shared' ? 'The share sheet says it was sent.' : 'Sharing was cancelled.');
    });

  const top = best(results);
  return (
    <main>
      <header>
        <h1>VERTEX</h1>
        <p className="dim">Step 1: camera test. This version does not measure jumps.</p>
      </header>

      {newVersion && (
        <button className="go" disabled={!!busy} onClick={() => void update.current?.(true)}>New version ready. Tap to update</button>
      )}
      {problem && <section className="card alert" role="alert"><b className="bad">Problem</b><p>{problem}</p></section>}
      {(busy || note) && <section className="card" role="status"><p>{busy || note}</p></section>}
      <video ref={preview} hidden={!busy.match(/^(Camera|Filming|Starting)/)} muted playsInline />

      <section className="card">
        <h2>Phone checks</h2>
        <Check name="Opened from Home Screen" ok={standalone} text={standalone ? 'Yes' : 'No'} />
        <Check name="Ready to work offline" ok={offlineReady} text={offlineReady ? 'Yes' : 'Not yet'} />
        <Check name="Internet right now" ok={null} text={online ? 'On' : 'Off'} />
        <Check name="Storage protection" ok={persisted} text={persisted === null ? 'Not known' : persisted ? 'Granted' : 'Not granted'} />
      </section>

      <section className="card">
        <h2>1. Camera speed</h2>
        <p className="dim">Use bright light. Point the phone at something moving. Takes under a minute and films with no sound.</p>
        <button className="go" disabled={!!busy} onClick={() => void testCameras()}>Test the cameras</button>
        {top?.timing && <p>Best back camera result: <span className="big">{top.timing.averageFps.toFixed(1)} fps</span></p>}
        {results.map((r) => (
          <div className="result" key={r.ask.label}>
            <p>{r.ask.label}</p>
            {r.timing ? (
              <>
                <p><b>Recorded {r.timing.averageFps.toFixed(1)} fps</b> at {r.size}</p>
                <p className="dim">
                  Camera said {r.recording?.claimedFps?.toFixed(0) ?? 'nothing'}. Longest gap {r.timing.longestGapMs.toFixed(0)} ms, missing-frame gaps {r.timing.bigGaps}.
                </p>
              </>
            ) : (
              <p className="bad">{r.error ?? 'The frame times could not be read.'}</p>
            )}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>2. Save and step</h2>
        <button className="go" disabled={!!busy} onClick={() => void filmClip()}>{clip ? 'Film a new 5 second test' : 'Film a 5 second test'}</button>
        {clip && (
          <>
            <Check name={`Saved ${new Date(clip.savedAt).toLocaleString()}`} ok={clip.intact} text={clip.intact ? 'Undamaged' : 'Damaged'} />
            <Check name="Recorded speed" ok={null} text={clip.timing ? `${clip.timing.averageFps.toFixed(1)} fps` : 'Cannot tell'} />
            {clip.timing && clip.timing.averageFps < 50 && (
              <p className="bad" role="alert">This video is slower than 50 fps, so a jump height from it would be less exact. Try again in brighter light.</p>
            )}
            {clip.frames.canDecode ? (
              <>
                <canvas ref={canvas} />
                <p>Frame {frame + 1} of {clip.frames.times.length}, at {(clip.frames.times[frame]! - clip.frames.times[0]!).toFixed(4)} s</p>
                <div className="row">
                  <button disabled={!!busy || frame === 0} onClick={() => setFrame((f) => f - 1)}>◀ Back</button>
                  <button disabled={!!busy || frame >= clip.frames.times.length - 1} onClick={() => setFrame((f) => f + 1)}>Next ▶</button>
                </div>
                <button disabled={!!busy} onClick={() => void checkEveryFrame()}>Check every frame</button>
                {stepCheck && <p className="good">{stepCheck}</p>}
              </>
            ) : (
              <p className="bad">This phone could not open the video frame by frame.</p>
            )}
            <button className="danger" disabled={!!busy} onClick={() => {
              if (confirm('Are you sure? This deletes the test video from this phone.')) void run('Deleting…', async () => { await deleteClip(); await openSaved(); });
            }}>Delete test video</button>
          </>
        )}
      </section>

      <section className="card">
        <h2>3. Share</h2>
        <button disabled={!!busy || !clip} onClick={() => void share(clip!.files)}>Share test video</button>
        <button disabled={!!busy || !(results.length || clip)} onClick={() => void share([new File([report()], 'vertex-camera-report.txt', { type: 'text/plain' })])}>Share report</button>
        <p className="dim">The report has camera results only, no video. Nothing leaves this phone unless you share it.</p>
      </section>
    </main>
  );
}
