import { useEffect, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { jumpFiles, sendState, sentNow } from '../send/files.ts';
import { openJump, updateJump, type Jump } from '../store/jumps.ts';
import { shareFiles } from './share.ts';

const AT_ONCE = 5;
const many = (n: number) => `${n} jump${n === 1 ? '' : 's'}`;

/** Sends every jump that has not been shared yet, or has changed since, a few at a time. */
export function SendAll({ jumps, onSent }: { jumps: readonly Jump[]; onSent: () => Promise<void> }) {
  const [videos, setVideos] = useState<ReadonlyMap<string, Blob>>(new Map());
  const [lost, setLost] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const waiting = jumps.filter((j) => sendState(j) !== 'sent').sort((a, b) => a.filmedAt.localeCompare(b.filmedAt));
  const never = waiting.filter((j) => sendState(j) === 'never').length;
  const batch = waiting.filter((j) => !lost.includes(j.id)).slice(0, AT_ONCE);
  const need = batch.filter((j) => sendState(j) === 'never').map((j) => j.id);
  const wanted = need.join();
  const ready = need.every((id) => videos.has(id));

  // The iPhone only opens its share sheet straight from a tap, so the videos are fetched before the tap.
  useEffect(() => {
    let left = false;
    void Promise.allSettled(need.map(async (id) => [id, (await openJump(id)).video] as const)).then((all) => {
      if (left) return;
      setVideos(new Map(all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))));
      const missing = need.filter((_, i) => all[i]!.status === 'rejected');
      if (missing.length) setLost((l) => [...l, ...missing]);
    });
    return () => void (left = true);
  }, [wanted]);

  async function send() {
    const at = new Date();
    const files = batch.flatMap((j) => jumpFiles(j, sendState(j) === 'never' ? videos.get(j.id)! : null, at));
    setBusy(true);
    setMessage('');
    try {
      const how = await shareFiles(files);
      if (how === 'unsupported') setMessage('This browser cannot share files.');
      if (how === 'cancelled') setMessage('Nothing was marked as sent.');
      if (how === 'shared') {
        for (const j of batch) await updateJump(j.id, { sent: sentNow(j, at) });
        await onSent();
      }
    } catch (e) {
      setMessage(`Not sent: ${explain(e)}`);
    } finally {
      setBusy(false);
    }
  }

  if (!jumps.length) return null;
  return (
    <section className="card" aria-label="Send to PC">
      {never > 0 && <p><b>{many(never)} not sent to your PC yet.</b> The iPhone can clear VERTEX’s storage, and then they would be gone.</p>}
      {waiting.length > never && <p>{many(waiting.length - never)} changed since you last sent {waiting.length - never === 1 ? 'it' : 'them'}.</p>}
      {!waiting.length && <p>Every jump has been shared. Check they are on your PC before you delete any here.</p>}
      {lost.length > 0 && <p className="bad" role="alert">{many(lost.length)} could not be opened, so {lost.length === 1 ? 'it' : 'they'} cannot be sent.</p>}
      {batch.length > 0 && (
        <button className="go" disabled={!ready || busy} onClick={() => void send()}>
          {ready ? `Send all new (${waiting.length - lost.length})` : 'Getting videos ready…'}
          {waiting.length - lost.length > AT_ONCE && <small>{AT_ONCE} at a time, so tap again after each lot</small>}
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
