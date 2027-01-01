export interface CameraAsk {
  label: string;
  width: number;
  height: number;
  fps: number;
  facing?: 'environment' | 'user';
  deviceId?: string;
  /** Refuse anything smaller or slower, instead of letting the phone quietly pick a slower speed. */
  insist?: boolean;
}

export interface Recording {
  blob: Blob;
  mime: string;
  /** What the camera claims it is doing. Shown for comparison only, never used for measuring. */
  claimedFps: number | null;
  claimedWidth: number | null;
  claimedHeight: number | null;
  maxFps: number | null;
  cameraName: string;
  /** Rough length by the phone's own clock, as a sanity check on the file's times. */
  clockSeconds: number;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Gives up on a step that never finishes, so one stuck camera mode cannot freeze the app. */
function withLimit<T>(job: Promise<T>, ms: number, problem: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(problem)), ms)));
  return Promise.race([job, limit]).finally(() => clearTimeout(timer));
}

function pickMime(): string {
  // H.264 first: every iPhone and PC tool can read it
  const wanted = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm'];
  return wanted.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export async function rearCameras(): Promise<{ id: string; name: string }[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === 'videoinput' && d.deviceId && !/front/i.test(d.label))
    .map((d) => ({ id: d.deviceId, name: d.label || 'Camera' }));
}

/** Opens the camera, records for the given time with no sound, then always switches the camera off. */
export async function record(ask: CameraAsk, seconds: number, preview: HTMLVideoElement): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: ask.width, ...(ask.insist && { min: ask.width }) },
      height: { ideal: ask.height, ...(ask.insist && { min: ask.height }) },
      frameRate: { ideal: ask.fps, ...(ask.insist && { min: ask.fps - 10 }) },
      ...(ask.deviceId ? { deviceId: { exact: ask.deviceId } } : { facingMode: { ideal: ask.facing ?? 'environment' } }),
    },
  });
  try {
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('The camera gave no picture.');
    preview.srcObject = stream;
    await withLimit(preview.play(), 5000, 'The camera opened but showed no picture.');
    await wait(600); // let the brightness settle

    const mime = pickMime();
    const recorder = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), videoBitsPerSecond: 16_000_000 });
    const parts: Blob[] = [];
    let startedAt = 0;
    let stoppedAt = 0;
    const finished = new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const fail = (message: string) => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      recorder.onstart = () => {
        startedAt = performance.now();
        timer = setTimeout(() => {
          stoppedAt = performance.now();
          recorder.stop();
        }, seconds * 1000);
      };
      recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
      recorder.onstop = () => (stoppedAt ? resolve() : fail('The recording was cut short.'));
      recorder.onerror = () => fail('The phone stopped the recording.');
      recorder.start();
    });
    await withLimit(finished, (seconds + 5) * 1000, 'The recording did not finish, so it was stopped.');
    if (!parts.length) throw new Error('The phone made an empty recording.');
    const settings = track.getSettings();
    return {
      blob: new Blob(parts, { type: recorder.mimeType || mime }),
      mime: recorder.mimeType || mime,
      claimedFps: settings.frameRate ?? null,
      claimedWidth: settings.width ?? null,
      claimedHeight: settings.height ?? null,
      maxFps: track.getCapabilities?.().frameRate?.max ?? null,
      cameraName: track.label || 'Camera',
      clockSeconds: (stoppedAt - startedAt) / 1000,
    };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    preview.srcObject = null;
    await wait(250); // iPhones need a moment before the camera can be opened again
  }
}
