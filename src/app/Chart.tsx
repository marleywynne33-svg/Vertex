import { useState } from 'react';
import { scale, type Measured } from './history.ts';

const W = 376, H = 190, LEFT = 34, RIGHT = 12, TOP = 12, BOTTOM = 30, MOST = 30;
const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

/** Heights in the order they were filmed. The thin line through each dot shows one mark being one frame out. */
export function Chart({ jumps }: { jumps: readonly Measured[] }) {
  const shown = jumps.slice(-MOST);
  const [picked, setPicked] = useState<number | null>(null);
  const { min, max, ticks } = scale(Math.min(...shown.map((r) => r.result.lowCm)), Math.max(...shown.map((r) => r.result.highCm)));
  const x = (i: number) => LEFT + 10 + (i * (W - LEFT - RIGHT - 20)) / (shown.length - 1);
  const y = (cm: number) => TOP + ((max - cm) / (max - min)) * (H - TOP - BOTTOM);
  const at = Math.min(picked ?? shown.length - 1, shown.length - 1);
  const now = shown[at]!;
  return (
    <figure className="chart">
      <figcaption>Height in cm{jumps.length > MOST && `, last ${MOST} jumps`}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Chart of ${shown.length} jump heights. The same numbers are in the list below.`}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setPicked(shown.reduce((near, _, i) => (Math.abs(x(i) - px) < Math.abs(x(near) - px) ? i : near), 0));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(t)} y2={y(t)} />
            <text x={LEFT - 8} y={y(t) + 5} textAnchor="end">{t}</text>
          </g>
        ))}
        {shown.map((r, i) => <line key={r.jump.id} className="range" x1={x(i)} x2={x(i)} y1={y(r.result.lowCm)} y2={y(r.result.highCm)} />)}
        <polyline points={shown.map((r, i) => `${x(i)},${y(r.result.heightCm)}`).join(' ')} />
        {shown.map((r, i) => <circle key={r.jump.id} cx={x(i)} cy={y(r.result.heightCm)} r={i === at ? 8 : 5} />)}
        <text x={x(0)} y={H - 6}>{day(shown[0]!.jump.filmedAt)}</text>
        <text x={x(shown.length - 1)} y={H - 6} textAnchor="end">{day(shown.at(-1)!.jump.filmedAt)}</text>
      </svg>
      <p className="center">
        {day(now.jump.filmedAt)}: <b>{now.result.heightCm.toFixed(1)} cm</b> <span className="dim">({now.result.lowCm.toFixed(1)} to {now.result.highCm.toFixed(1)})</span>
      </p>
      <p className="dim center">Tap a dot to see that jump. The thin lines show one mark being one frame out.</p>
    </figure>
  );
}
