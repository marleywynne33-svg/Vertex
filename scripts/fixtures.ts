// Makes short test videos on this PC where every picture carries its own number, so a wrong frame cannot hide.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';

export const DIR = '.local/fixtures';
const W = 320, H = 240, BARS = 12, N = 150;

interface Fixture { name: string; fps: number; jitter: number; drop: boolean; args: string[] }
const X264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '12'];
export const FIXTURES: Fixture[] = [
  { name: 'even60', fps: 60, jitter: 0, drop: false, args: [...X264, '-bf', '0'] },
  { name: 'even30', fps: 30, jitter: 0, drop: false, args: [...X264, '-bf', '0'] },
  { name: 'uneven60-reordered', fps: 60, jitter: 0.003, drop: true, args: [...X264, '-bf', '3', '-g', '45'] },
  { name: 'uneven60-fragmented', fps: 60, jitter: 0.003, drop: true, args: [...X264, '-bf', '0', '-g', '30', '-movflags', 'frag_keyframe+empty_moov+default_base_moof'] },
];
export const dropped = (i: number) => i % 17 === 5 || i % 41 === 7 || i === 80 || i === 81;
export const trueTime = (f: Fixture, i: number) => i / f.fps + f.jitter * Math.sin(i * 1.7);
export const trueFrames = (f: Fixture) => Array.from({ length: N }, (_, i) => i).filter((i) => !f.drop || !dropped(i));

function picture(i: number): Buffer {
  const b = Buffer.alloc(W * H);
  // first bar white, last bar black, the ten between hold the frame number in binary
  for (let x = 0; x < W; x++) {
    const bar = Math.floor((x * BARS) / W);
    const on = bar === 0 || (bar < BARS - 1 && ((i >> (bar - 1)) & 1) === 1);
    for (let y = 0; y < H; y++) b[y * W + x] = on ? 235 : 16;
  }
  return b;
}

export async function makeFixtures(): Promise<void> {
  await mkdir(DIR, { recursive: true });
  await Promise.all(FIXTURES.map(async (f) => {
    const drop = f.drop ? ",select='not(eq(mod(n,17),5)+eq(mod(n,41),7)+eq(n,80)+eq(n,81))'" : '';
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-r', String(f.fps), '-i', '-',
      '-vf', `settb=1/90000,setpts='(N/${f.fps}+${f.jitter}*sin(N*1.7))/TB'${drop}`, '-fps_mode', 'passthrough', '-enc_time_base', '1:90000',
      '-video_track_timescale', '90000', '-threads', '2', ...f.args, `${DIR}/${f.name}.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let i = 0; i < N; i++) if (!ff.stdin.write(picture(i))) await once(ff.stdin, 'drain');
    ff.stdin.end();
    const [code] = await once(ff, 'close');
    if (code !== 0) throw new Error(`ffmpeg failed on ${f.name}`);
  }));
}
if (import.meta.main) await makeFixtures();
