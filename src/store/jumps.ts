import { openDB, type DBSchema } from 'idb';
import type { Marks } from '../measure/jump.ts';

export interface Jump {
  id: string;
  filmedAt: string;
  /** When each frame is shown, copied from the video file. */
  times: number[];
  marks: Marks | null;
  /** Not known for jumps kept before this was recorded. */
  camera?: 'front' | 'back';
  fingerprint: string;
  /** Missing on jumps kept before notes existed. */
  notes?: string;
  /** What was in the files when they were last shared, so a later change can be noticed. */
  sent?: { at: string; marks: Marks | null; notes: string };
}

interface VertexDB extends DBSchema {
  jumps: { key: string; value: Jump };
  videos: { key: string; value: Blob };
}

const db = () =>
  openDB<VertexDB>('vertex', 1, {
    upgrade(d) {
      d.createObjectStore('jumps', { keyPath: 'id' });
      d.createObjectStore('videos');
    },
  });

export async function fingerprint(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Saves the video, then reads it back to be sure it was really stored. */
export async function keepJump(video: Blob, times: readonly number[], filmedAt: string, camera: 'front' | 'back'): Promise<Jump> {
  const jump: Jump = { id: crypto.randomUUID(), filmedAt, times: [...times], marks: null, camera, fingerprint: await fingerprint(video) };
  const d = await db();
  const t = d.transaction(['jumps', 'videos'], 'readwrite');
  await Promise.all([t.objectStore('jumps').put(jump), t.objectStore('videos').put(video, jump.id), t.done]);
  const back = await d.get('videos', jump.id);
  if (!back || (await fingerprint(back)) !== jump.fingerprint) {
    await deleteJump(jump.id);
    throw new Error('The phone did not save the video properly. Tap Keep to try again.');
  }
  return jump;
}

/** All kept jumps, newest first, without loading the videos. */
export async function listJumps(): Promise<Jump[]> {
  return (await (await db()).getAll('jumps')).sort((a, b) => b.filmedAt.localeCompare(a.filmedAt));
}

export async function openJump(id: string): Promise<{ jump: Jump; video: Blob }> {
  const d = await db();
  const [jump, video] = await Promise.all([d.get('jumps', id), d.get('videos', id)]);
  if (!jump || !video) throw new Error('This jump is no longer on the phone.');
  return { jump, video };
}

/** Changes only what is given, in one step, so marks, notes and sending can never overwrite each other. */
export async function updateJump(id: string, change: Partial<Pick<Jump, 'marks' | 'notes' | 'sent'>>): Promise<void> {
  const d = await db();
  const t = d.transaction('jumps', 'readwrite');
  const jump = await t.store.get(id);
  if (!jump) throw new Error('This jump is no longer on the phone.');
  await t.store.put({ ...jump, ...change });
  await t.done;
}

export async function deleteJump(id: string): Promise<void> {
  const t = (await db()).transaction(['jumps', 'videos'], 'readwrite');
  await Promise.all([t.objectStore('jumps').delete(id), t.objectStore('videos').delete(id), t.done]);
}
