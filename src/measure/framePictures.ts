import type { VideoFrames } from './videoFrames.ts';

const BEFORE = 10;
const AFTER = 4;
const KEEP = 26; // about 100 MB of 720p pictures

/**
 * Hands out the picture for each frame and keeps its neighbours ready.
 * iPhone videos hold a complete picture only every 2 seconds, so stepping back without this would be slow.
 */
export class FramePictures {
  private readonly frames: VideoFrames;
  private readonly ready = new Map<number, ImageBitmap>();
  private queue: Promise<unknown> = Promise.resolve();
  private wanted = -1;
  private closed = false;

  constructor(frames: VideoFrames) {
    this.frames = frames;
  }

  /** Draws one frame. Returns false if a newer request replaced this one before it was drawn. */
  show(index: number, canvas: HTMLCanvasElement | OffscreenCanvas): Promise<boolean> {
    this.wanted = index;
    const job = this.queue.then(async () => {
      if (this.closed || this.wanted !== index) return false;
      if (!this.ready.has(index)) await this.load(index);
      if (this.closed || this.wanted !== index) return false;
      const picture = this.ready.get(index);
      if (!picture) throw new Error(`Frame ${index + 1} could not be read.`);
      if (canvas.width !== picture.width || canvas.height !== picture.height) {
        canvas.width = picture.width;
        canvas.height = picture.height;
      }
      (canvas.getContext('2d') as CanvasRenderingContext2D).drawImage(picture, 0, 0);
      return true;
    });
    this.queue = job.catch(() => {});
    return job;
  }

  private async load(index: number): Promise<void> {
    const { width, height } = this.frames;
    const copy = new OffscreenCanvas(width, height); // one is reused, to go easy on the iPhone's memory
    const pen = copy.getContext('2d')!;
    for await (const { index: i, sample } of this.frames.range(index - BEFORE, index + AFTER)) {
      try {
        if (this.closed || this.ready.has(i)) continue;
        sample.draw(pen, 0, 0, width, height);
        this.ready.set(i, copy.transferToImageBitmap());
      } finally {
        sample.close();
      }
    }
    const far = [...this.ready.keys()].sort((a, b) => Math.abs(b - index) - Math.abs(a - index));
    for (const i of far.slice(0, Math.max(0, far.length - KEEP))) {
      this.ready.get(i)!.close();
      this.ready.delete(i);
    }
  }

  close(): void {
    this.closed = true;
    void this.queue.then(() => {
      this.ready.forEach((p) => p.close());
      this.ready.clear();
    });
  }
}
