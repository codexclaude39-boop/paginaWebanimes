import { useEffect, useState } from 'react';
import { DIFFICULTIES, DIFFICULTY_INFO, GAME_MODES, MODE_INFO, type RankInfo } from '@animearena/shared';
import { Card, EmptyState, PageTitle, Spinner, Tabs } from '../components/ui';
import { Avatar, LevelChip, PlayerLink, RankBadge } from '../components/identity';
import { get } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cx, num, pct } from '../lib/format';
import type { AnimeRow } from './Play';

type Board = 'global' | 'weekly' | 'monthly' | 'mode' | 'anime' | 'difficulty' | 'wins' | 'streak';
interface Row {
  position: number;
  id: string;
  username: string;
  avatarUrl: string | null;
  frame: string | null;
  level: number;
  rank: RankInfo;
  value: number;
  wins: number | null;
  games: number | null;
  accuracy: number | null;
  currentStreak: number | null;
}

const BOARDS: { id: Board; label: string; metric: string }[] = [
  { id: 'global', label: 'Global', metric: 'MMR' },
  { id: 'weekly', label: 'Semanal', metric: 'Puntos esta semana' },
  { id: 'monthly', label: 'Mensual', metric: 'Puntos este mes' },
  { id: 'mode', label: 'Por modo', metric: 'Puntos en el modo' },
  { id: 'anime', label: 'Por anime', metric: 'Puntos en el anime' },
  { id: 'difficulty', label: 'Por dificultad', metric: 'Puntos en la dificultad' },
  { id: 'wins', label: 'Victorias', metric: 'Victorias' },
  { id: 'streak', label: 'Rachas', metric: 'Mejor racha (días)' },
];

export function RankingsPage() {
  const { user } = useAuth();
  const [board, setBoard] = useState<Board>('global');
  const [key, setKey] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [animes, setAnimes] = useState<AnimeRow[]>([]);

  useEffect(() => {
    get<{ animes: AnimeRow[] }>('/api/animes').then((r) => setAnimes(r.animes)).catch(() => {});
  }, []);
  useEffect(() => {
    if (board === 'mode') setKey('general');
    else if (board === 'difficulty') setKey('normal');
    else if (board === 'anime') setKey((k) => (animes.some((a) => a.id === k) ? k : animes[0]?.id ?? ''));
    else setKey('');
  }, [board, animes]);
  useEffect(() => {
    if ((board === 'anime' || board === 'mode' || board === 'difficulty') && !key) return;
    setRows(null);
    const qs = new URLSearchParams({ board, ...(key ? { key } : {}) });
    get<{ rows: Row[] }>(`/api/stats/leaderboard?${qs}`).then((r) => setRows(r.rows)).catch(() => setRows([]));
  }, [board, key]);

  const meta = BOARDS.find((b) => b.id === board)!;
  return (
    <div>
      <PageTitle title="Rankings" subtitle="Solo jugadores reales con partidas completadas. Toca un nombre para ver su perfil." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={board} onChange={setBoard} items={BOARDS.map((b) => ({ id: b.id, label: b.label }))} />
        {board === 'mode' && (
          <select value={key} onChange={(e) => setKey(e.target.value)} className="rounded-xl border border-white/10 bg-ink-900 px-3 py-2 text-sm" aria-label="Modo">
            {GAME_MODES.map((m) => <option key={m} value={m}>{MODE_INFO[m].name}</option>)}
          </select>
        )}
        {board === 'difficulty' && (
          <select value={key} onChange={(e) => setKey(e.target.value)} className="rounded-xl border border-white/10 bg-ink-900 px-3 py-2 text-sm" aria-label="Dificultad">
            {DIFFICULTIES.map((d) => <option key={d} value={d}>{DIFFICULTY_INFO[d].label}</option>)}
          </select>
        )}
        {board === 'anime' && (
          <select value={key} onChange={(e) => setKey(e.target.value)} className="rounded-xl border border-white/10 bg-ink-900 px-3 py-2 text-sm" aria-label="Anime">
            {animes.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        )}
      </div>
      <Card className="overflow-x-auto p-0">
        {rows === null ? (
          <div className="grid place-items-center py-16"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState icon="🏆" title="Todavía no hay nadie en este ranking">
            <p className="text-sm">{board === 'global' ? 'Juega una partida clasificatoria para aparecer.' : 'Completa partidas para aparecer aquí.'}</p>
          </EmptyState>
        ) : (
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-2 py-3">Jugador</th>
                <th className="px-2 py-3">Rango</th>
                <th className="px-2 py-3 text-right">{meta.metric}</th>
                <th className="px-4 py-3 text-right">{board === 'streak' ? 'Racha actual' : board === 'mode' || board === 'anime' || board === 'difficulty' ? 'Precisión' : 'Victorias / partidas'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cx('border-t border-white/5', r.id === user?.id && 'bg-violet-500/10')}>
                  <td className="px-4 py-2.5 text-lg font-black">{r.position <= 3 ? ['🥇', '🥈', '🥉'][r.position - 1] : r.position}</td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <Avatar url={r.avatarUrl} frame={r.frame} size="sm" name={r.username} />
                      <PlayerLink username={r.username} className="font-bold" />
                      <LevelChip level={r.level} />
                    </div>
                  </td>
                  <td className="px-2 py-2.5"><RankBadge rank={r.rank} /></td>
                  <td className="px-2 py-2.5 text-right font-black tabular-nums">{num(r.value)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">
                    {board === 'streak' ? `${r.currentStreak ?? 0} días` : r.accuracy != null ? pct(r.accuracy) : `${r.wins ?? 0} / ${r.games ?? 0}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
