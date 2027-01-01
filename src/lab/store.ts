import { openDB, type DBSchema } from 'idb';
import { fingerprint } from '../store/jumps.ts';

export interface SavedClip {
  id: 'test-clip';
  savedAt: string;
  blob: Blob;
  fingerprint: string;
}

interface LabDB extends DBSchema {
  clips: { key: string; value: SavedClip };
}

const db = () =>
  openDB<LabDB>('vertex-camera-test', 1, {
    upgrade: (d) => void d.createObjectStore('clips', { keyPath: 'id' }),
  });

export async function saveClip(blob: Blob): Promise<SavedClip> {
  const clip: SavedClip = { id: 'test-clip', savedAt: new Date().toISOString(), blob, fingerprint: await fingerprint(blob) };
  await (await db()).put('clips', clip);
  return clip;
}

/** Reads the clip back from the phone's storage and checks that every byte is still the same. */
export async function loadClip(): Promise<{ clip: SavedClip; intact: boolean } | null> {
  const clip = await (await db()).get('clips', 'test-clip');
  return clip ? { clip, intact: (await fingerprint(clip.blob)) === clip.fingerprint } : null;
}

export async function deleteClip(): Promise<void> {
  await (await db()).delete('clips', 'test-clip');
}
