import { useMemo, useRef, useState } from 'react';

/**
 * Single-series line chart with a crosshair + tooltip. One hue (no legend: the card title names the series),
 * 2px line, recessive grid, one y-axis.
 */
export function LineChart({ points, height = 180, color = '#a78bfa', format = (v: number) => String(v), label }: { points: { x: string; y: number; tip?: string }[]; height?: number; color?: string; format?: (v: number) => string; label: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = height;
  const pad = { l: 44, r: 12, t: 12, b: 22 };
  const { min, max, ticks } = useMemo(() => {
    const ys = points.map((p) => p.y);
    let lo = Math.min(...ys);
    let hi = Math.max(...ys);
    if (lo === hi) {
      lo -= 10;
      hi += 10;
    }
    const step = niceStep((hi - lo) / 3);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    const t: number[] = [];
    for (let v = lo; v <= hi + 1e-9; v += step) t.push(v);
    return { min: lo, max: hi, ticks: t };
  }, [points]);
  if (points.length === 0) return <p className="py-8 text-center text-sm text-slate-500">Sin datos todavía</p>;
  const x = (i: number) => pad.l + (points.length === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (points.length - 1));
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHover(best);
  };
  const hp = hover != null ? points[hover] : null;
  return (
    <div className="relative">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none" role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="rgba(255,255,255,.07)" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">{format(t)}</text>
          </g>
        ))}
        <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hp && hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="rgba(255,255,255,.25)" />
            <circle cx={x(hover)} cy={y(hp.y)} r="5" fill={color} stroke="#121024" strokeWidth="2" />
          </g>
        )}
        {points.length > 0 && <text x={pad.l} y={H - 4} fontSize="11" fill="#64748b">{points[0].x}</text>}
        {points.length > 1 && <text x={W - pad.r} y={H - 4} fontSize="11" fill="#64748b" textAnchor="end">{points[points.length - 1].x}</text>}
      </svg>
      {hp && hover != null && (
        <div className="pointer-events-none absolute top-0 rounded-lg border border-white/10 bg-ink-900/95 px-2.5 py-1.5 text-xs shadow-xl" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > points.length / 2 ? '-105%' : '5%'})` }}>
          <div className="font-bold text-slate-100">{format(hp.y)}</div>
          <div className="text-slate-400">{hp.tip ?? hp.x}</div>
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Horizontal bars with labels and values in text ink (also readable as a table). */
export function BarList({ rows, color = '#a78bfa', format = (v: number) => String(v), empty = 'Sin datos todavía' }: { rows: { label: string; value: number; sub?: string }[]; color?: string; format?: (v: number) => string; empty?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  if (!rows.length || max === 0) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="group" title={`${r.label}: ${format(r.value)}${r.sub ? ` · ${r.sub}` : ''}`}>
          <div className="mb-0.5 flex justify-between gap-2 text-xs">
            <span className="truncate text-slate-300">{r.label}</span>
            <span className="tabular-nums text-slate-200">
              {format(r.value)}
              {r.sub && <span className="ml-1 text-slate-500">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-white/5">
            <div className="h-full rounded-r-[4px] group-hover:brightness-125" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
