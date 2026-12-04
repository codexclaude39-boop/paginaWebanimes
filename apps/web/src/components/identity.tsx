import { Link } from 'react-router-dom';
import type { RankInfo } from '@animearena/shared';
import { useCatalog } from '../lib/catalog';
import { cx } from '../lib/format';

const SIZES = { xs: 28, sm: 36, md: 48, lg: 72, xl: 112 } as const;

/** Avatar with the player's frame (frame styles come from the public cosmetic catalogue). */
export function Avatar({ url, frame, size = 'md', name, className, dim }: { url: string | null | undefined; frame?: string | null; size?: keyof typeof SIZES; name?: string; className?: string; dim?: boolean }) {
  const catalog = useCatalog();
  const st = frame ? catalog?.byKey.get(frame)?.style : null;
  const px = SIZES[size];
  const ring = Math.max(2, Math.round(px / 18));
  return (
    <span className={cx('relative inline-flex shrink-0 items-center justify-center rounded-full', dim && 'opacity-40 grayscale', className)} style={{ width: px, height: px }}>
      <span
        className={cx('absolute inset-0 rounded-full', st?.spin && 'animate-spinslow')}
        style={{ background: st?.ring ?? 'linear-gradient(135deg,#334155,#1e293b)', boxShadow: st?.glow ? `0 0 ${px / 4}px -2px ${st.glow}` : undefined }}
      />
      <img
        src={url || '/api/assets/avatars/av_flame.svg'}
        alt={name ? `Avatar de ${name}` : 'Avatar'}
        className="relative rounded-full bg-ink-900 object-cover"
        style={{ width: px - ring * 2, height: px - ring * 2 }}
        loading="lazy"
      />
    </span>
  );
}

/** Original rank emblem (SVG) per tier. */
export function RankEmblem({ rank, size = 28 }: { rank: RankInfo; size?: number }) {
  const sides = { bronze: 3, silver: 4, gold: 5, platinum: 6, diamond: 4, master: 7, legend: 8 }[rank.tier] ?? 5;
  const pts = Array.from({ length: sides }, (_, i) => {
    const a = (Math.PI * 2 * i) / sides - Math.PI / 2 + (rank.tier === 'diamond' ? 0 : 0);
    return `${50 + 42 * Math.cos(a)},${50 + 42 * Math.sin(a)}`;
  }).join(' ');
  const div = rank.division ? { III: 1, II: 2, I: 3 }[rank.division] ?? 0 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="shrink-0 drop-shadow">
      <defs>
        <linearGradient id={`rk-${rank.tier}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".9" />
          <stop offset=".35" stopColor={rank.color} />
          <stop offset="1" stopColor="#000" stopOpacity=".6" />
        </linearGradient>
      </defs>
      <polygon points={pts} fill={`url(#rk-${rank.tier})`} stroke={rank.color} strokeWidth="4" />
      {rank.tier === 'legend' ? (
        <text x="50" y="62" textAnchor="middle" fontSize="34" fontWeight="900" fill="#fff">★</text>
      ) : (
        Array.from({ length: div }, (_, i) => <rect key={i} x={30 + i * 15} y="46" width="9" height="16" rx="2" fill="#fff" opacity=".95" />)
      )}
    </svg>
  );
}

export function RankBadge({ rank, compact, showMmr }: { rank: RankInfo; compact?: boolean; showMmr?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={`${rank.label} · ${rank.mmr} MMR`}>
      <RankEmblem rank={rank} size={compact ? 18 : 24} />
      {!compact && <span className="text-sm font-bold" style={{ color: rank.color }}>{rank.label}</span>}
      {showMmr && <span className="text-xs text-slate-500">{rank.mmr}</span>}
    </span>
  );
}

export function LevelChip({ level }: { level: number }) {
  return <span className="rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[11px] font-black text-violet-300">Nv {level}</span>;
}

export function StreakFlame({ days, active = true, size = 'md', atRisk }: { days: number; active?: boolean; size?: 'sm' | 'md' | 'lg'; atRisk?: boolean }) {
  const s = { sm: 'text-base', md: 'text-2xl', lg: 'text-5xl' }[size];
  return (
    <span className="inline-flex items-center gap-1" title={atRisk ? 'Juega hoy para no perder la racha' : `Racha de ${days} días`}>
      <span className={cx(s, active && days > 0 ? 'animate-flicker' : 'opacity-30 grayscale')} aria-hidden>
        🔥
      </span>
      <span className={cx('font-black tabular-nums', days > 0 ? 'text-flame-400' : 'text-slate-500', size === 'lg' ? 'text-4xl' : 'text-base')}>{days}</span>
      {atRisk && <span className="ml-1 rounded bg-amber-500/20 px-1 text-[10px] font-bold text-amber-300">¡juega hoy!</span>}
    </span>
  );
}

export function PlayerLink({ username, children, className }: { username: string; children?: React.ReactNode; className?: string }) {
  return (
    <Link to={`/perfil/${encodeURIComponent(username)}`} className={cx('hover:underline', className)}>
      {children ?? username}
    </Link>
  );
}
