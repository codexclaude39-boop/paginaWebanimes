import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DIFFICULTY_INFO, MODE_INFO, type RankInfo } from '@animearena/shared';
import { Alert, Button, Card, EmptyState, Pill, ProgressBar, Spinner, Tabs, useToast } from '../components/ui';
import { Avatar, LevelChip, RankBadge, RankEmblem, StreakFlame } from '../components/identity';
import { StreakCalendar } from '../components/StreakCalendar';
import { BarList, LineChart } from '../components/charts';
import { errorText, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { coverStyle, useCatalog } from '../lib/catalog';
import { dateOnly, num, pct, secs } from '../lib/format';

interface Profile {
  id: string;
  username: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  bio: string;
  favoriteAnimeTitle: string | null;
  favoriteCharacter: string;
  frame: string | null;
  title: string | null;
  badges: { key: string; name: string; description: string; style: { icon: string; color: string } }[];
  achievements: { key: string; name: string; description: string; icon: string; unlocked_at: string }[];
  favoriteModes: { key: string; games: number; wins: number }[];
  level: number;
  xp: number;
  xpIntoLevel: number;
  xpForNext: number;
  mmr: number;
  rank: RankInfo;
  peakRank: RankInfo;
  rankedGames: number;
  streak: { current: number; best: number; doneToday: boolean };
  stats: Record<string, any>;
  createdAt: string;
}

type Dim = { key: string; games: number; wins: number; answered: number; correct: number; points: number; best_score: number; anime_title?: string; label?: string };

export function ProfilePage() {
  const { username = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const catalog = useCatalog();
  const [p, setP] = useState<Profile | null>(null);
  const [stats, setStats] = useState<{ byMode: Dim[]; byDifficulty: Dim[]; byAnime: Dim[]; byCategory: Dim[]; mmrHistory: { mmr: number; at: string; rank: string }[]; scoreHistory: { score: number; ended_at: string; mode: string }[] } | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'mode' | 'anime' | 'difficulty' | 'category'>('mode');

  useEffect(() => {
    setP(null);
    setError('');
    get<{ profile: Profile }>(`/api/users/profile/${encodeURIComponent(username)}`).then((r) => setP(r.profile)).catch((e) => setError(errorText(e)));
    get(`/api/stats/user/${encodeURIComponent(username)}`).then(setStats).catch(() => {});
  }, [username]);

  if (error) return <Alert>{error}</Alert>;
  if (!p) return <div className="grid place-items-center py-24"><Spinner /></div>;
  const isMe = user?.id === p.id;
  const s = p.stats;
  const acc = (d: Dim) => (d.answered ? d.correct / d.answered : 0);
  const dims: Dim[] = stats ? { mode: stats.byMode, anime: stats.byAnime, difficulty: stats.byDifficulty, category: stats.byCategory }[tab] : [];
  const dimLabel = (d: Dim) => (tab === 'mode' ? MODE_INFO[d.key as keyof typeof MODE_INFO]?.name ?? d.key : tab === 'difficulty' ? DIFFICULTY_INFO[d.key as keyof typeof DIFFICULTY_INFO]?.label ?? d.key : tab === 'anime' ? d.anime_title ?? d.key : d.label ?? d.key);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-3xl border border-white/10 bg-ink-850">
        <div className="h-36 sm:h-48" style={coverStyle(p.coverUrl, catalog)} />
        <div className="relative px-5 pb-5">
          <div className="-mt-14 flex flex-wrap items-end gap-4">
            <Avatar url={p.avatarUrl} frame={p.frame} size="xl" name={p.username} />
            <div className="min-w-0 basis-full pb-1 sm:basis-0 sm:flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-3xl font-black">{p.username}</h1>
                <LevelChip level={p.level} />
                {p.title && <Pill color="#a78bfa">{p.title}</Pill>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-400">
                <RankBadge rank={p.rank} showMmr />
                <StreakFlame days={p.streak.current} size="sm" />
                <span>Desde {dateOnly(p.createdAt)}</span>
              </div>
            </div>
            <div className="flex gap-2">
              {isMe ? (
                <Link to="/perfil/editar" className="rounded-xl border border-white/15 px-4 py-2 text-sm font-bold hover:bg-white/5">Personalizar</Link>
              ) : user ? (
                <Button variant="ghost" onClick={() => post('/api/users/friends/request', { username: p.username }).then((r) => toast(r.status === 'accepted' ? 'Ahora sois amigos' : 'Solicitud enviada', 'success')).catch((e) => toast(errorText(e), 'error'))}>
                  ➕ Añadir amigo
                </Button>
              ) : null}
            </div>
          </div>
          {p.bio && <p className="mt-4 max-w-2xl text-slate-300">{p.bio}</p>}
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {p.favoriteAnimeTitle && <Pill>❤ {p.favoriteAnimeTitle}</Pill>}
            {p.favoriteCharacter && <Pill>⭐ {p.favoriteCharacter}</Pill>}
            {p.badges.map((b) => <Pill key={b.key} color={b.style?.color}><span title={b.description}>{b.style?.icon} {b.name}</span></Pill>)}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="mb-3 font-bold">Rango</h2>
          <div className="flex items-center gap-3">
            <RankEmblem rank={p.rank} size={60} />
            <div className="flex-1">
              <div className="text-xl font-black" style={{ color: p.rank.color }}>{p.rank.label}</div>
              <div className="text-xs text-slate-400">{p.mmr} MMR · máximo: {p.peakRank.label}</div>
              <ProgressBar value={p.rank.progress} color={p.rank.color} className="mt-2" />
            </div>
          </div>
          <div className="mt-4 text-xs text-slate-400">Nivel de cuenta {p.level} · {p.xpIntoLevel}/{p.xpForNext} XP</div>
          <ProgressBar value={p.xpIntoLevel / p.xpForNext} className="mt-1" />
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="mb-3 font-bold">Estadísticas generales</h2>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {[
              ['Partidas', s.gamesPlayed],
              ['Victorias', s.wins],
              ['Derrotas', s.losses],
              ['Empates', s.draws],
              ['% victorias', pct(s.winRate)],
              ['Precisión', pct(s.accuracy)],
              ['Puntuación media', num(s.avgScore)],
              ['Récord', num(s.bestScore)],
              ['Mejor posición', s.bestPosition ? `${s.bestPosition}º` : '—'],
              ['Mejor racha de aciertos', s.bestAnswerStreak],
              ['Tiempo medio', secs(s.avgAnswerMs)],
              ['Abandonos', s.abandons],
            ].map(([l, v]) => (
              <div key={l as string} className="rounded-xl bg-white/5 px-2 py-2">
                <div className="text-lg font-black tabular-nums">{v}</div>
                <div className="text-[11px] text-slate-400">{l}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-bold">Evolución del MMR</h2>
          <LineChart label="Evolución del MMR por partida clasificatoria" points={(stats?.mmrHistory ?? []).map((m) => ({ x: dateOnly(m.at), y: m.mmr, tip: `${m.rank} · ${dateOnly(m.at)}` }))} />
        </Card>
        <Card>
          <h2 className="mb-2 font-bold">Puntuación en las últimas partidas</h2>
          <LineChart label="Puntuación por partida" color="#f472b6" format={num} points={(stats?.scoreHistory ?? []).map((m) => ({ x: dateOnly(m.ended_at), y: m.score, tip: `${MODE_INFO[m.mode as keyof typeof MODE_INFO]?.name} · ${dateOnly(m.ended_at)}` }))} />
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">Rendimiento por categoría</h2>
          <Tabs value={tab} onChange={setTab} items={[{ id: 'mode', label: 'Modo' }, { id: 'anime', label: 'Anime' }, { id: 'difficulty', label: 'Dificultad' }, { id: 'category', label: 'Tipo de pregunta' }]} />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Precisión</div>
            <BarList rows={dims.filter((d) => d.answered > 0).map((d) => ({ label: dimLabel(d), value: acc(d), sub: `${d.correct}/${d.answered}` }))} format={(v) => pct(v)} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr><th className="py-1">{tab === 'mode' ? 'Modo' : tab === 'anime' ? 'Anime' : tab === 'difficulty' ? 'Dificultad' : 'Tipo'}</th><th className="text-right">Partidas</th><th className="text-right">Victorias</th><th className="text-right">Récord</th></tr>
              </thead>
              <tbody>
                {dims.filter((d) => d.games > 0 || d.answered > 0).map((d) => (
                  <tr key={d.key} className="border-t border-white/5"><td className="py-1.5">{dimLabel(d)}</td><td className="text-right tabular-nums">{d.games}</td><td className="text-right tabular-nums">{d.wins}</td><td className="text-right tabular-nums">{num(d.best_score)}</td></tr>
                ))}
              </tbody>
            </table>
            {!dims.some((d) => d.games > 0 || d.answered > 0) && <p className="py-6 text-center text-sm text-slate-500">Sin partidas en esta categoría</p>}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-bold">Racha diaria</h2>
          <StreakCalendar username={p.username} current={p.streak.current} best={p.streak.best} />
        </Card>
        <Card>
          <h2 className="mb-3 font-bold">Logros ({p.achievements.length}/{catalog?.achievements.length ?? '…'})</h2>
          {catalog ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {catalog.achievements.map((a) => {
                const got = p.achievements.find((x) => x.key === a.key);
                return (
                  <div key={a.key} className={got ? 'rounded-xl border border-amber-500/30 bg-amber-500/10 p-2' : 'rounded-xl border border-white/5 p-2 opacity-40 grayscale'} title={a.description}>
                    <div className="text-xl">{a.icon}</div>
                    <div className="text-xs font-bold">{a.name}</div>
                    <div className="text-[10px] text-slate-400">{got ? dateOnly(got.unlocked_at) : a.description}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState icon="🏅" title="Cargando logros" />
          )}
        </Card>
      </div>
    </div>
  );
}
