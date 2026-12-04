import { useEffect, useState } from 'react';
import { STREAK_MILESTONES } from '@animearena/shared';
import { get } from '../lib/api';
import { cx } from '../lib/format';

interface Activity {
  today: string;
  from: string;
  days: { day: string; games: number }[];
}

function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** GitHub-style activity calendar computed with the user's own timezone on the server. */
export function StreakCalendar({ username, current, best }: { username: string; current: number; best: number }) {
  const [data, setData] = useState<Activity | null>(null);
  useEffect(() => {
    get<Activity>(`/api/stats/activity/${encodeURIComponent(username)}`).then(setData).catch(() => setData(null));
  }, [username]);
  if (!data) return <div className="h-28 animate-pulse rounded-xl bg-white/5" />;
  const map = new Map(data.days.map((d) => [d.day, d.games]));
  // 18 weeks, columns start on Monday
  const start = new Date(`${data.from}T00:00:00Z`);
  const offset = (start.getUTCDay() + 6) % 7;
  const first = addDays(data.from, -offset);
  const cells: { day: string; games: number; future: boolean }[] = [];
  for (let i = 0; i < 18 * 7; i++) {
    const day = addDays(first, i);
    cells.push({ day, games: map.get(day) ?? 0, future: day > data.today });
  }
  const next = STREAK_MILESTONES.find((m) => m > current);
  return (
    <div>
      <div className="flex gap-[3px] overflow-x-auto pb-1" aria-label="Calendario de actividad">
        {Array.from({ length: 18 }, (_, w) => (
          <div key={w} className="flex flex-col gap-[3px]">
            {cells.slice(w * 7, w * 7 + 7).map((c) => (
              <div
                key={c.day}
                title={`${c.day}: ${c.games} partida${c.games === 1 ? '' : 's'}`}
                className={cx(
                  'h-3 w-3 rounded-[3px]',
                  c.future ? 'bg-transparent' : c.games === 0 ? 'bg-white/[.06]' : c.games < 2 ? 'bg-orange-500/50' : c.games < 5 ? 'bg-orange-500/80' : 'bg-orange-400',
                  c.day === data.today && 'ring-1 ring-white/70',
                )}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <span>Mejor racha: <b className="text-slate-200">{best} días</b></span>
        <span className="text-slate-600">·</span>
        {next ? (
          <span>
            Próximo hito: <b className="text-flame-400">{next} días</b> (faltan {next - current})
          </span>
        ) : (
          <span className="text-flame-400">¡Todos los hitos conseguidos!</span>
        )}
      </div>
      <div className="mt-2 flex gap-1.5">
        {STREAK_MILESTONES.map((m) => (
          <span key={m} className={cx('rounded-md px-1.5 py-0.5 text-[10px] font-bold', best >= m ? 'bg-flame-500/20 text-flame-400' : 'bg-white/5 text-slate-600')}>
            {m}d
          </span>
        ))}
      </div>
    </div>
  );
}
