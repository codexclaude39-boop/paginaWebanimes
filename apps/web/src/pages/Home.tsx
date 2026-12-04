import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { DIFFICULTY_INFO, GAME_MODES, MODE_INFO, type RoomConfig } from '@animearena/shared';
import { Alert, Button, Card, EmptyState, Pill, ProgressBar, useToast } from '../components/ui';
import { Avatar, LevelChip, RankEmblem, StreakFlame } from '../components/identity';
import { StreakCalendar } from '../components/StreakCalendar';
import { errorText, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { pct, num } from '../lib/format';

interface Overview {
  users: number;
  matches: number;
  questions: number;
  animes: number;
}

export function HomePage() {
  const { user } = useAuth();
  return user ? <Dashboard /> : <Landing />;
}

function Landing() {
  const [ov, setOv] = useState<Overview | null>(null);
  useEffect(() => {
    get<Overview>('/api/stats/overview').then(setOv).catch(() => {});
  }, []);
  return (
    <div className="space-y-14">
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-ink-900 px-6 py-14 sm:px-12">
        <div className="speedlines pointer-events-none absolute inset-0 opacity-60" />
        <div className="absolute -right-10 -top-10 font-jp text-[220px] font-black leading-none text-white/[.04]">闘</div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="relative max-w-2xl">
          <Pill color="#f472b6">Multijugador en tiempo real · hasta 10 jugadores</Pill>
          <h1 className="mt-4 font-display text-4xl font-black leading-tight sm:text-6xl">
            Demuestra quién sabe <span className="text-gradient">más de anime</span>
          </h1>
          <p className="mt-4 text-lg text-slate-300">10 modos de juego, preguntas verificadas, rangos competitivos de Bronce a Leyenda y una racha diaria que no querrás romper.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/registro" className="rounded-xl bg-gradient-to-r from-violet-600 to-sakura-500 px-6 py-3 font-bold shadow-glow">
              Empezar a jugar gratis
            </Link>
            <Link to="/rankings" className="rounded-xl border border-white/15 px-6 py-3 font-bold hover:bg-white/5">
              Ver rankings
            </Link>
          </div>
        </motion.div>
        {ov && (
          <div className="relative mt-10 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Animes', ov.animes],
              ['Preguntas verificadas', ov.questions],
              ['Jugadores', ov.users],
              ['Partidas jugadas', ov.matches],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-white/5 px-3 py-2">
                <div className="text-2xl font-black">{num(v as number)}</div>
                <div className="text-xs text-slate-400">{l}</div>
              </div>
            ))}
          </div>
        )}
      </section>
      <ModesShowcase />
    </div>
  );
}

function ModesShowcase() {
  return (
    <section>
      <h2 className="mb-4 font-display text-2xl font-black">10 formas de competir</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {GAME_MODES.map((m, i) => {
          const info = MODE_INFO[m];
          return (
            <motion.div key={m} initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.03 }} className="rounded-2xl border border-white/10 bg-ink-850 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-2xl">{info.icon}</span>
                <span className="text-xs font-black text-slate-600">#{info.number}</span>
              </div>
              <div className="font-bold" style={{ color: info.accent }}>
                {info.name}
              </div>
              <p className="mt-1 text-xs text-slate-400">{info.tagline}</p>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}

interface PublicRoom {
  code: string;
  players: number;
  maxPlayers: number;
  host: string;
  config: RoomConfig;
  animeTitles: Record<string, string>;
  avgRank?: any;
}

function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [rooms, setRooms] = useState<PublicRoom[] | null>(null);
  const [recent, setRecent] = useState<any[] | null>(null);
  const [friends, setFriends] = useState<any[]>([]);
  const u = user!;

  useEffect(() => {
    const load = () => get<{ rooms: PublicRoom[] }>('/api/rooms/public').then((r) => setRooms(r.rooms)).catch(() => setRooms([]));
    load();
    const t = setInterval(load, 8000);
    get('/api/stats/history').then((r) => setRecent(r.matches.slice(0, 5))).catch(() => setRecent([]));
    get('/api/users/friends').then((r) => setFriends(r.friends.filter((f: any) => f.status === 'accepted' && f.online))).catch(() => {});
    return () => clearInterval(t);
  }, []);

  const join = async (e: FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(c)) return setJoinError('El código tiene 6 caracteres');
    try {
      const r = await get(`/api/rooms/${c}`);
      if (!r.joinable) return setJoinError(r.phase === 'lobby' ? 'La sala está llena' : 'La partida ya ha comenzado');
      nav(`/sala/${c}`);
    } catch (err) {
      setJoinError(errorText(err));
    }
  };

  const quick = async () => {
    setQuickBusy(true);
    try {
      const r = await post<{ code: string }>('/api/rooms/quick');
      nav(`/sala/${r.code}`);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setQuickBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar url={u.avatarUrl} frame={u.frame} size="lg" name={u.username} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-2xl font-black">Hola, {u.username}</h1>
                {u.title && <Pill color="#a78bfa">{u.title}</Pill>}
              </div>
              <div className="mt-2 flex items-center gap-3">
                <LevelChip level={u.level} />
                <ProgressBar value={u.xpIntoLevel / u.xpForNext} className="flex-1" />
                <span className="text-xs tabular-nums text-slate-400">
                  {u.xpIntoLevel}/{u.xpForNext} XP
                </span>
              </div>
            </div>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Button onClick={quick} loading={quickBusy} className="py-4 text-base">
              ⚡ Partida rápida clasificatoria
            </Button>
            <Button variant="outline" onClick={() => nav('/jugar')} className="py-4 text-base">
              ⚙️ Crear sala personalizada
            </Button>
          </div>
          <form onSubmit={join} className="mt-3 flex gap-2">
            <input
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setJoinError('');
              }}
              maxLength={6}
              placeholder="Código de sala (p. ej. K7QX2M)"
              aria-label="Código de sala"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 font-mono uppercase tracking-[.3em] outline-none focus:border-violet-500"
            />
            <Button type="submit" variant="ghost">
              Unirse
            </Button>
          </form>
          {joinError && <p className="mt-2 text-sm text-rose-400">{joinError}</p>}
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Racha diaria</h2>
            <StreakFlame days={u.streak.current} size="md" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {u.streak.doneToday ? '✅ Objetivo de hoy completado.' : u.streak.atRisk ? '⚠️ Completa una partida hoy para mantenerla.' : 'Completa una partida válida para encender tu racha.'}
          </p>
          <div className="mt-3">
            <StreakCalendar username={u.username} current={u.streak.current} best={u.streak.best} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="mb-3 font-bold">Rango competitivo</h2>
          <div className="flex items-center gap-3">
            <RankEmblem rank={u.rank} size={56} />
            <div className="flex-1">
              <div className="text-xl font-black" style={{ color: u.rank.color }}>
                {u.rank.label}
              </div>
              <div className="text-xs text-slate-400">{u.mmr} MMR · {u.rankedGames} clasificatorias</div>
              <ProgressBar value={u.rank.progress} color={u.rank.color} className="mt-2" />
            </div>
          </div>
          {u.rankedGames < 10 && <p className="mt-3 text-xs text-slate-500">Calibración: tus primeras 10 clasificatorias mueven más tu MMR.</p>}
        </Card>
        <Card>
          <h2 className="mb-3 font-bold">Tus números</h2>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Partidas', u.stats.gamesPlayed],
              ['Victorias', u.stats.wins],
              ['% victoria', pct(u.stats.winRate)],
              ['Precisión', pct(u.stats.accuracy)],
              ['Récord', num(u.stats.bestScore)],
              ['Mejor racha', u.stats.bestAnswerStreak],
            ].map(([l, v]) => (
              <div key={l as string} className="rounded-xl bg-white/5 py-2">
                <div className="text-lg font-black">{v}</div>
                <div className="text-[11px] text-slate-400">{l}</div>
              </div>
            ))}
          </div>
          <Link to={`/perfil/${u.username}`} className="mt-3 block text-center text-sm font-semibold text-violet-300">
            Ver estadísticas completas →
          </Link>
        </Card>
        <Card>
          <h2 className="mb-3 font-bold">Amigos conectados</h2>
          {friends.length === 0 ? (
            <p className="text-sm text-slate-500">
              Ningún amigo conectado. <Link to="/amigos" className="text-violet-300">Añadir amigos</Link>
            </p>
          ) : (
            <ul className="space-y-2">
              {friends.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  <Avatar url={f.avatarUrl} size="xs" name={f.username} />
                  <Link to={`/perfil/${f.username}`} className="flex-1 truncate text-sm font-semibold">
                    {f.username}
                  </Link>
                  {f.roomCode ? (
                    <Link to={`/sala/${f.roomCode}`} className="text-xs font-bold text-emerald-400">
                      Unirse a {f.roomCode}
                    </Link>
                  ) : (
                    <span className="text-xs text-emerald-400">● en línea</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Salas públicas abiertas</h2>
            <span className="text-xs text-slate-500">se actualiza sola</span>
          </div>
          {rooms === null ? (
            <div className="h-24 animate-pulse rounded-xl bg-white/5" />
          ) : rooms.length === 0 ? (
            <EmptyState icon="🏯" title="No hay salas públicas ahora mismo">
              <p className="text-sm">Crea una o usa la partida rápida: otros jugadores podrán unirse.</p>
            </EmptyState>
          ) : (
            <ul className="divide-y divide-white/5">
              {rooms.map((r) => (
                <li key={r.code} className="flex items-center gap-3 py-2.5">
                  <span className="text-xl">{MODE_INFO[r.config.mode].icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold">
                      {MODE_INFO[r.config.mode].name} · <span style={{ color: DIFFICULTY_INFO[r.config.difficulty].color }}>{DIFFICULTY_INFO[r.config.difficulty].label}</span>
                      {r.config.ranked && <span className="ml-1 text-amber-300">· Clasificatoria</span>}
                    </div>
                    <div className="truncate text-xs text-slate-400">{Object.values(r.animeTitles).join(', ')}</div>
                  </div>
                  <span className="text-xs tabular-nums text-slate-400">
                    {r.players}/{r.maxPlayers}
                  </span>
                  <Button variant="ghost" onClick={() => nav(`/sala/${r.code}`)} className="px-3 py-1.5">
                    Entrar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Últimas partidas</h2>
            <Link to="/historial" className="text-xs font-semibold text-violet-300">
              Historial completo
            </Link>
          </div>
          {recent === null ? (
            <div className="h-24 animate-pulse rounded-xl bg-white/5" />
          ) : recent.length === 0 ? (
            <EmptyState icon="🎴" title="Aún no has jugado">
              <p className="text-sm">Tu historial aparecerá aquí.</p>
            </EmptyState>
          ) : (
            <ul className="divide-y divide-white/5">
              {recent.map((m) => (
                <li key={m.id}>
                  <Link to={`/historial/${m.id}`} className="flex items-center gap-3 py-2.5 hover:bg-white/[.02]">
                    <span className="w-8 text-center text-lg font-black">{m.final_position}º</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{MODE_INFO[m.mode as keyof typeof MODE_INFO]?.name}</div>
                      <div className="truncate text-xs text-slate-500">{m.animeTitles.join(', ')}</div>
                    </div>
                    <span className="text-sm font-bold tabular-nums">{num(m.score)}</span>
                    {m.ranked && m.mmr_after != null && (
                      <span className={m.mmr_after >= m.mmr_before ? 'text-xs font-bold text-emerald-400' : 'text-xs font-bold text-rose-400'}>
                        {m.mmr_after >= m.mmr_before ? '+' : ''}
                        {m.mmr_after - m.mmr_before}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {!u.emailVerified && <Alert kind="warn">Tu email no está verificado. Revisa tu bandeja de entrada o reenvía el enlace desde Ajustes de cuenta.</Alert>}
    </div>
  );
}
