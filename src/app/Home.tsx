import { useEffect, useState } from 'react';
import { explain } from '../camera/camera.ts';
import { measureJump } from '../measure/jump.ts';
import { listJumps, type Jump } from '../store/jumps.ts';

function heightText(jump: Jump): string {
  if (!jump.marks) return 'Not marked yet';
  const r = measureJump(jump.times, jump.marks);
  return r.ok ? `${r.heightCm.toFixed(1)} cm` : 'Check marks';
}

interface Props {
  onNewJump: () => void;
  onOpen: (id: string) => void;
  onChecks: () => void;
  onTiming: () => void;
  onUpdate: (() => void) | null;
}

export function Home({ onNewJump, onOpen, onChecks, onTiming, onUpdate }: Props) {
  const [jumps, setJumps] = useState<Jump[] | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    listJumps().then(setJumps, (e) => setProblem(`Your saved jumps could not be opened: ${explain(e)}`));
  }, []);

  return (
    <main>
      <h1>VERTEX</h1>
      {onUpdate && <button onClick={onUpdate}>New version ready. Tap to update</button>}
      <button className="go huge" onClick={onNewJump}>New jump</button>
      <section className="card trust">
        <b>Heights are not trusted yet</b>
        <p>The stopwatch timing test has not been passed. Until it is, treat every height as a trial.</p>
        <button onClick={onTiming}>Timing test</button>
      </section>
      {problem && <section className="card alert" role="alert"><p>{problem}</p></section>}
      <section className="card">
        <h2>Kept jumps</h2>
        {jumps?.length === 0 && <p className="dim">None yet.</p>}
        {jumps?.map((j) => (
          <button key={j.id} className="jump" onClick={() => onOpen(j.id)}>
            <span>{new Date(j.filmedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
            <b>{heightText(j)}</b>
          </button>
        ))}
      </section>
      <button className="quiet" onClick={onChecks}>Phone checks</button>
    </main>
  );
}
