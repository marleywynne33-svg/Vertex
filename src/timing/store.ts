import { openDB, type DBSchema } from 'idb';
import { fingerprint } from '../store/jumps.ts';
import type { Run } from './timingTest.ts';

export interface SavedRun extends Run {
  id: string;
  filmedAt: string;
  fingerprint: string;
}
interface TimingDB extends DBSchema {
  runs: { key: string; value: SavedRun };
  videos: { key: string; value: Blob };
}
// Kept apart from real jumps, so a stopwatch film can never appear in the jump history.
const db = () =>
  openDB<TimingDB>('vertex-timing', 1, {
    upgrade(d) {
      d.createObjectStore('runs', { keyPath: 'id' });
      d.createObjectStore('videos');
    },
  });

export async function addRun(run: Omit<Run, 'first' | 'second'>, filmedAt: string, video: Blob): Promise<string> {
  const saved: SavedRun = { ...run, times: [...run.times], first: null, second: null, id: crypto.randomUUID(), filmedAt, fingerprint: await fingerprint(video) };
  const t = (await db()).transaction(['runs', 'videos'], 'readwrite');
  await Promise.all([t.objectStore('runs').put(saved), t.objectStore('videos').put(video, saved.id), t.done]);
  return saved.id;
}
export async function listRuns(): Promise<SavedRun[]> {
  return (await (await db()).getAll('runs')).sort((a, b) => a.filmedAt.localeCompare(b.filmedAt));
}
export async function openRun(id: string): Promise<{ run: SavedRun; video: Blob }> {
  const d = await db();
  const [run, video] = await Promise.all([d.get('runs', id), d.get('videos', id)]);
  if (!run || !video) throw new Error('This run is no longer on the phone.');
  return { run, video };
}
export async function saveRun(run: SavedRun): Promise<void> {
  await (await db()).put('runs', run);
}
export async function deleteRun(id: string): Promise<void> {
  const t = (await db()).transaction(['runs', 'videos'], 'readwrite');
  await Promise.all([t.objectStore('runs').delete(id), t.objectStore('videos').delete(id), t.done]);
}
