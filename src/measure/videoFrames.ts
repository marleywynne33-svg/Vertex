import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink, type VideoSample } from 'mediabunny';

/** A recorded video opened for frame-by-frame work, using the times stored in the file itself. */
export class VideoFrames {
  /** When each frame is shown, in seconds, in viewing order. */
  readonly times: readonly number[];
  readonly codec: string;
  readonly width: number;
  readonly height: number;
  readonly canDecode: boolean;
  private readonly input: Input;
  private readonly sink: VideoSampleSink;

  private constructor(input: Input, sink: VideoSampleSink, info: Pick<VideoFrames, 'times' | 'codec' | 'width' | 'height' | 'canDecode'>) {
    this.input = input;
    this.sink = sink;
    this.times = info.times;
    this.codec = info.codec;
    this.width = info.width;
    this.height = info.height;
    this.canDecode = info.canDecode;
  }

  static async open(file: Blob): Promise<VideoFrames> {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('No video was found in the file.');
      const times: number[] = [];
      for await (const p of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
        times.push(p.timestamp);
      }
      times.sort((a, b) => a - b); // files can store frames out of viewing order
      return new VideoFrames(input, new VideoSampleSink(track), {
        times,
        codec: (await track.getCodecParameterString()) ?? 'unknown',
        width: await track.getDisplayWidth(),
        height: await track.getDisplayHeight(),
        canDecode: typeof VideoDecoder !== 'undefined' && (await track.canDecode()),
      });
    } catch (e) {
      input.dispose();
      throw e;
    }
  }

  /** Gets one frame. Throws if the phone hands back a different frame from the one asked for. The caller closes it. */
  async frame(index: number): Promise<VideoSample> {
    const time = this.times[index];
    if (time === undefined) throw new Error(`There is no frame ${index + 1}.`);
    const sample = await this.sink.getSample(time + 1e-6);
    if (!sample) throw new Error(`Frame ${index + 1} could not be read.`);
    if (Math.abs(sample.timestamp - time) > 1e-4) {
      sample.close();
      throw new Error(`Asked for the frame at ${time.toFixed(4)} s but got the one at ${sample.timestamp.toFixed(4)} s.`);
    }
    return sample;
  }

  /** Goes through neighbouring frames in one pass, which is much quicker than asking for them one by one. */
  async *range(from: number, to: number): AsyncGenerator<{ index: number; sample: VideoSample }> {
    const a = Math.max(0, from);
    const b = Math.min(this.times.length - 1, to);
    let index = a;
    for await (const sample of this.sink.samples(this.times[a]! + 1e-6, this.times[b]! + 1e-6)) {
      while (index <= b && this.times[index]! < sample.timestamp - 1e-4) index++;
      if (index > b || Math.abs(this.times[index]! - sample.timestamp) > 1e-4) {
        sample.close();
        throw new Error(`The phone gave back a frame at ${sample.timestamp.toFixed(4)} s that is not in the file.`);
      }
      yield { index, sample };
    }
  }

  close(): void {
    this.input.dispose();
  }
}
