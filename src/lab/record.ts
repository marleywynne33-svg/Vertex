import { closeCamera, openCamera, showPreview, startRecording, wait, type CameraAsk } from '../camera/camera.ts';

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

export async function rearCameras(): Promise<{ id: string; name: string }[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === 'videoinput' && d.deviceId && !/front/i.test(d.label))
    .map((d) => ({ id: d.deviceId, name: d.label || 'Camera' }));
}

/** Opens a camera, records for the given time, then always switches the camera off. */
export async function record(ask: CameraAsk, seconds: number, preview: HTMLVideoElement): Promise<Recording> {
  const stream = await openCamera(ask);
  try {
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('The camera gave no picture.');
    await showPreview(stream, preview);
    await wait(600); // let the brightness settle
    const recording = await startRecording(stream);
    const startedAt = performance.now();
    await Promise.race([wait(seconds * 1000), recording.interrupted]);
    const clockSeconds = (performance.now() - startedAt) / 1000;
    const blob = await recording.finish();
    const settings = track.getSettings();
    return {
      blob,
      mime: blob.type,
      claimedFps: settings.frameRate ?? null,
      claimedWidth: settings.width ?? null,
      claimedHeight: settings.height ?? null,
      maxFps: track.getCapabilities?.().frameRate?.max ?? null,
      cameraName: track.label || 'Camera',
      clockSeconds,
    };
  } finally {
    closeCamera(stream);
    preview.srcObject = null;
    await wait(250); // iPhones need a moment before the camera can be opened again
  }
}
