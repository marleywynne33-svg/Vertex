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

/** On the iPhone 16 Pro Max, 720p really records 60 fps while 1080p drops to 30 on every camera. */
export const FILMING: CameraAsk = { label: 'Back camera, 720p, asked for 60', width: 1280, height: 720, fps: 60 };

export const FILMING_FRONT: CameraAsk = { ...FILMING, label: 'Front camera, 720p, asked for 60', facing: 'user' };

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Gives up on a step that never finishes, so a stuck camera cannot freeze the app. */
export function withLimit<T>(job: Promise<T>, ms: number, problem: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(problem)), ms)));
  return Promise.race([job, limit]).finally(() => clearTimeout(timer));
}

/** Plain words for the problems a phone can report. */
export function explain(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === 'NotAllowedError') return 'The phone did not allow this. If it was the camera, close VERTEX, open it again and tap Allow.';
    if (e.name === 'OverconstrainedError') return 'This camera cannot do that size and speed together.';
    if (e.name === 'QuotaExceededError') return 'The phone has no room left to save this video. Delete some old jumps or free up space, then tap Keep again.';
    return e.message || e.name;
  }
  return String(e);
}

/** Opens the camera with no sound. */
export function openCamera(ask: CameraAsk): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: ask.width, ...(ask.insist && { min: ask.width }) },
      height: { ideal: ask.height, ...(ask.insist && { min: ask.height }) },
      frameRate: { ideal: ask.fps, ...(ask.insist && { min: ask.fps - 10 }) },
      ...(ask.deviceId ? { deviceId: { exact: ask.deviceId } } : { facingMode: { ideal: ask.facing ?? 'environment' } }),
    },
  });
}

export const closeCamera = (stream: MediaStream | null) => stream?.getTracks().forEach((t) => t.stop());

export async function showPreview(stream: MediaStream, video: HTMLVideoElement): Promise<void> {
  video.srcObject = stream;
  await withLimit(video.play(), 5000, 'The camera opened but showed no picture.');
}

function pickMime(): string {
  // H.264 first: every iPhone and PC tool can read it
  const wanted = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm'];
  return wanted.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export interface ActiveRecording {
  /** Ends the recording and gives back the video. */
  finish(): Promise<Blob>;
  /** Settles early, with an error, if the phone stops the recording by itself. */
  interrupted: Promise<never>;
}

/** Starts recording and returns once the phone says it has really started. */
export async function startRecording(stream: MediaStream): Promise<ActiveRecording> {
  const mime = pickMime();
  const recorder = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), videoBitsPerSecond: 16_000_000 });
  const parts: Blob[] = [];
  let asked = false;
  let interrupt: (e: Error) => void;
  const interrupted = new Promise<never>((_, reject) => (interrupt = reject));
  interrupted.catch(() => {});
  const stopped = new Promise<void>((r) => {
    recorder.onstop = () => {
      if (!asked) interrupt(new Error('The phone stopped the recording early.'));
      r();
    };
  });
  recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
  recorder.onerror = () => interrupt(new Error('The phone stopped the recording.'));
  const started = new Promise<void>((r) => (recorder.onstart = () => r()));
  recorder.start();
  await withLimit(Promise.race([started, interrupted]), 5000, 'The recording did not start.');
  return {
    interrupted,
    async finish() {
      asked = true;
      if (recorder.state !== 'inactive') recorder.stop();
      await withLimit(stopped, 5000, 'The recording did not finish, so it was stopped.');
      if (!parts.length) throw new Error('The phone made an empty recording.');
      return new Blob(parts, { type: recorder.mimeType || mime });
    },
  };
}
