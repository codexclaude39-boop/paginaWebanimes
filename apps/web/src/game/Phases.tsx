import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { MODE_INFO, type FinalPlayerResult, type RoundResultRow } from '@animearena/shared';
import { Button, Card, Pill, ProgressBar } from '../components/ui';
import { Avatar, PlayerLink, RankBadge, RankEmblem, StreakFlame } from '../components/identity';
import { emitAck } from '../lib/socket';
import { cx, num, pct, RESULT_COLOR, RESULT_LABEL, secs } from '../lib/format';
import { useCountdown, type RoomState } from './useRoom';

export function Countdown({ endsAt }: { endsAt: number | null }) {
  const left = useCountdown(endsAt);
  const n = Math.max(1, Math.ceil(left / 1000));
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <div className="text-center">
        <p className="mb-4 text-sm font-bold uppercase tracking-[.3em] text-slate-400">La partida empieza en</p>
        <AnimatePresence mode="popLayout">
          <motion.div key={n} initial={{ scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} className="font-display text-9xl font-black text-gradient">
            {n}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

export function RevealBanner({ state, me }: { state: RoomState; me: string }) {
  const r = state.reveal!;
  const mine = r.answers.find((a) => a.userId === me);
  const correctCount = r.answers.filter((a) => a.correct).length;
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
      {mine && (
        <div className={cx('flex items-center justify-between rounded-2xl border p-4', mine.correct ? 'border-emerald-500/40 bg-emerald-500/10' : mine.partial > 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-rose-500/40 bg-rose-500/10')} data-testid="reveal-result">
          <div className="text-lg font-black">{mine.correct ? '¡Correcto!' : mine.partial > 0 ? `Parcial (${Math.round(mine.partial * 100)} %)` : mine.choice ? 'Incorrecto' : 'Sin respuesta'}</div>
          <div className="text-2xl font-black tabular-nums">+{num(mine.points)}</div>
        </div>
      )}
      <Card>
        <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">Explicación</div>
        <p className="whitespace-pre-line text-sm text-slate-200" data-testid="explanation">{r.explanation}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <Pill color={r.source === 'manga' ? '#f472b6' : '#38bdf8'}>Fuente: {r.source === 'manga' ? 'manga' : 'anime'}</Pill>
          {r.reference && <Pill>{r.reference}</Pill>}
          <Pill color="#4ade80">{correctCount}/{r.answers.length} acertaron</Pill>
        </div>
      </Card>
    </motion.div>
  );
}

const MEDALS = ['🥇', '🥈', '🥉'];

export function RoundLeaderboard({ state, me }: { state: RoomState; me: string }) {
  const rows = state.leaderboard ?? [];
  const left = useCountdown(state.phaseEndsAt);
  const isHost = state.hostId === me;
  const mode = state.config.mode;
  const [stage, setStage] = useState<'prev' | 'now'>('prev');
  // first render the previous order, then animate to the new one (position-change animation)
  useEffect(() => {
    setStage('prev');
    const t = setTimeout(() => setStage('now'), 450);
    return () => clearTimeout(t);
  }, [state.leaderboard]);
  const ordered = useMemo(() => (stage === 'prev' ? [...rows].sort((a, b) => a.previousPosition - b.previousPosition) : rows), [rows, stage]);

  return (
    <div className="space-y-4" data-testid="round-leaderboard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">Clasificación tras la pregunta {state.roundNo}/{state.totalRounds}</div>
          <h2 className="font-display text-2xl font-black">{state.isLastRound ? 'Clasificación final de la ronda' : 'Ranking de la ronda'}</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm tabular-nums text-slate-400">{state.isLastRound ? 'Resultados' : 'Siguiente'} en {Math.ceil(left / 1000)} s</span>
          {isHost && (
            <Button variant="ghost" onClick={() => emitAck('game:next', { roundNo: state.roundNo }).catch(() => {})}>
              {state.isLastRound ? 'Ver resultados' : 'Siguiente →'}
            </Button>
          )}
        </div>
      </div>
      <LayoutGroup>
        <ul className="space-y-2">
          {ordered.map((r) => (
            <LeaderRow key={r.userId} r={r} me={me} mode={mode} showMove={stage === 'now'} />
          ))}
        </ul>
      </LayoutGroup>
    </div>
  );
}

function LeaderRow({ r, me, mode, showMove }: { r: RoundResultRow; me: string; mode: string; showMove: boolean }) {
  const delta = r.previousPosition - r.position;
  const top = r.position <= 3 && !r.abandoned;
  return (
    <motion.li
      layout
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      data-testid="leaderboard-row"
      className={cx(
        'flex items-center gap-3 rounded-2xl border p-3',
        r.userId === me ? 'border-violet-400/60 bg-violet-500/10' : 'border-white/10 bg-ink-850',
        top && r.position === 1 && 'border-amber-400/60 bg-gradient-to-r from-amber-500/15 to-transparent',
        top && r.position === 2 && 'border-slate-300/40 bg-gradient-to-r from-slate-300/10 to-transparent',
        top && r.position === 3 && 'border-orange-500/40 bg-gradient-to-r from-orange-600/10 to-transparent',
        (r.abandoned || r.eliminated) && 'opacity-60',
      )}
    >
      <span className="w-8 text-center text-xl font-black">{top ? MEDALS[r.position - 1] : `${r.position}º`}</span>
      <span className="w-7 text-center text-xs font-black">
        {showMove && delta > 0 && <span className="text-emerald-400">▲{delta}</span>}
        {showMove && delta < 0 && <span className="text-rose-400">▼{-delta}</span>}
        {showMove && delta === 0 && <span className="text-slate-600">–</span>}
      </span>
      <Avatar url={r.avatarUrl} frame={r.frame} size="sm" name={r.username} dim={!r.connected} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-bold">{r.username}</span>
          <RankEmblem rank={r.rank} size={16} />
          {r.abandoned && <span className="text-[10px] font-bold text-slate-400">ABANDONÓ</span>}
          {r.eliminated && !r.abandoned && <span className="text-[10px] font-bold text-rose-400">ELIMINADO</span>}
          {!r.connected && !r.abandoned && <span className="text-[10px] font-bold text-amber-400">desconectado</span>}
        </div>
        <div className="flex flex-wrap gap-x-3 text-xs text-slate-400">
          <span className={r.correct ? 'text-emerald-400' : r.partial > 0 ? 'text-amber-300' : r.answered ? 'text-rose-400' : 'text-slate-500'}>
            {r.correct ? '✓ Correcta' : r.partial > 0 ? `◐ ${Math.round(r.partial * 100)} %` : r.answered ? '✗ Incorrecta' : '— Sin respuesta'}
          </span>
          <span>⏱ {secs(r.ms)}</span>
          {r.streak > 1 && <span className="text-flame-400">🔥 x{r.streak}</span>}
          {mode === 'survival' && r.lives != null && <span>{'❤️'.repeat(r.lives)}{'🖤'.repeat(Math.max(0, 3 - r.lives))}</span>}
          {mode === 'tower' && r.floor != null && <span>🗼 Piso {r.floor}</span>}
          {mode === 'battle' && r.hp != null && (
            <span className="flex items-center gap-1">
              ❤ <span className="inline-block h-1.5 w-16 overflow-hidden rounded bg-white/10"><span className="block h-full bg-rose-500" style={{ width: `${r.hp}%` }} /></span> {r.hp}
              {!!r.damageTaken && <span className="text-rose-400">-{r.damageTaken}</span>}
            </span>
          )}
        </div>
      </div>
      <div className="text-right">
        <div className={cx('text-sm font-black tabular-nums', r.points > 0 ? 'text-emerald-400' : 'text-slate-500')}>+{num(r.points)}</div>
        <div className="text-lg font-black tabular-nums" data-testid="row-total">{num(r.total)}</div>
      </div>
    </motion.li>
  );
}

export function FinalResults({ state, me, onLeave }: { state: RoomState; me: string; onLeave: () => void }) {
  const results = state.final ?? [];
  const mine = results.find((r) => r.userId === me);
  const isHost = state.hostId === me;
  const podium = results.filter((r) => !r.abandoned).slice(0, 3);
  const order = [podium[1], podium[0], podium[2]].filter(Boolean) as FinalPlayerResult[];
  return (
    <div className="space-y-6" data-testid="final-results">
      <div className="text-center">
        <div className="text-xs font-bold uppercase tracking-[.3em] text-slate-400">{MODE_INFO[state.config.mode].name} · Resultados</div>
        <h1 className="font-display text-4xl font-black">{mine ? (mine.result === 'win' ? '¡Victoria!' : mine.result === 'draw' ? 'Empate' : mine.result === 'solo' ? 'Partida completada' : mine.result === 'abandon' ? 'Abandonaste' : `${mine.position}º puesto`) : 'Fin de la partida'}</h1>
      </div>

      {/* podium */}
      <div className="flex items-end justify-center gap-3">
        {order.map((p) => {
          const h = p.position === 1 ? 'h-40' : p.position === 2 ? 'h-28' : 'h-20';
          return (
            <motion.div key={p.userId} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: p.position === 1 ? 0.5 : p.position === 2 ? 0.25 : 0 }} className="flex w-28 flex-col items-center sm:w-36">
              <Avatar url={p.avatarUrl} frame={p.frame} size={p.position === 1 ? 'lg' : 'md'} name={p.username} />
              <PlayerLink username={p.username} className="mt-1 max-w-full truncate text-sm font-bold" />
              <div className="text-xs tabular-nums text-slate-400">{num(p.total)} pts</div>
              <div className={cx('mt-2 grid w-full place-items-start justify-center rounded-t-xl pt-2 text-3xl', h, p.position === 1 ? 'bg-gradient-to-b from-amber-400/40 to-amber-500/5' : p.position === 2 ? 'bg-gradient-to-b from-slate-300/30 to-slate-400/5' : 'bg-gradient-to-b from-orange-600/30 to-orange-700/5')}>
                {MEDALS[p.position - 1]}
              </div>
            </motion.div>
          );
        })}
      </div>

      {mine && <MyRewards r={mine} />}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">#</th>
              <th className="px-2 py-3">Jugador</th>
              <th className="px-2 py-3 text-right">Puntos</th>
              <th className="px-2 py-3 text-right">Aciertos</th>
              <th className="px-2 py-3 text-right">Precisión</th>
              <th className="px-2 py-3 text-right">T. medio</th>
              <th className="px-2 py-3 text-right">MMR</th>
              <th className="px-4 py-3 text-right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.userId} className={cx('border-t border-white/5', r.userId === me && 'bg-violet-500/10')} data-testid="final-row">
                <td className="px-4 py-2.5 font-black">{r.position}</td>
                <td className="px-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <Avatar url={r.avatarUrl} frame={r.frame} size="xs" name={r.username} />
                    <PlayerLink username={r.username} className="font-bold" />
                  </div>
                </td>
                <td className="px-2 py-2.5 text-right font-black tabular-nums">{num(r.total)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{r.correctCount}/{r.answeredCount}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{pct(r.accuracy)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{secs(r.avgMs)}</td>
                <td className={cx('px-2 py-2.5 text-right font-bold tabular-nums', r.mmrAfter > r.mmrBefore ? 'text-emerald-400' : r.mmrAfter < r.mmrBefore ? 'text-rose-400' : 'text-slate-500')}>
                  {r.mmrAfter === r.mmrBefore ? '—' : `${r.mmrAfter > r.mmrBefore ? '+' : ''}${r.mmrAfter - r.mmrBefore}`}
                </td>
                <td className={cx('px-4 py-2.5 text-right font-bold', RESULT_COLOR[r.result])}>{RESULT_LABEL[r.result]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="flex flex-wrap justify-center gap-3">
        {isHost ? (
          <Button onClick={() => emitAck('room:again').catch(() => {})} data-testid="play-again">🔁 Otra partida con la misma sala</Button>
        ) : (
          <span className="self-center text-sm text-slate-400">El anfitrión puede preparar otra partida.</span>
        )}
        {state.matchId && <Link to={`/historial/${state.matchId}`} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-bold hover:bg-white/5">Revisar preguntas</Link>}
        <Button variant="outline" onClick={onLeave}>Salir de la sala</Button>
      </div>
    </div>
  );
}

function MyRewards({ r }: { r: FinalPlayerResult }) {
  const leveled = r.levelAfter > r.levelBefore;
  const rankChanged = r.rankAfter.label !== r.rankBefore.label;
  const mmrDelta = r.mmrAfter - r.mmrBefore;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Card className="text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Experiencia</div>
        <div className="text-3xl font-black text-violet-300">+{r.xpGained} XP</div>
        <div className="text-sm text-slate-400">{leveled ? <span className="font-bold text-amber-300">¡Subes al nivel {r.levelAfter}!</span> : `Nivel ${r.levelAfter}`}</div>
      </Card>
      <Card className="text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Rango</div>
        <div className="mt-1 flex items-center justify-center gap-2">
          <RankBadge rank={r.rankAfter} />
        </div>
        <div className={cx('text-sm font-bold', mmrDelta > 0 ? 'text-emerald-400' : mmrDelta < 0 ? 'text-rose-400' : 'text-slate-500')}>
          {mmrDelta === 0 ? 'Partida no clasificatoria' : `${mmrDelta > 0 ? '+' : ''}${mmrDelta} MMR`}
          {rankChanged && <span className="ml-1 text-amber-300">({r.rankBefore.label} → {r.rankAfter.label})</span>}
        </div>
        <ProgressBar value={r.rankAfter.progress} color={r.rankAfter.color} className="mt-2" />
      </Card>
      <Card className="text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Racha diaria</div>
        <div className="mt-1 flex justify-center"><StreakFlame days={r.streakDays} size="md" /></div>
        <div className="text-sm text-slate-400">{r.streakExtended ? '¡Objetivo de hoy cumplido!' : r.result === 'abandon' ? 'Los abandonos no cuentan' : 'Ya contaba para hoy'}</div>
      </Card>
      {(r.achievements.length > 0 || r.unlocked.length > 0) && (
        <Card className="sm:col-span-3">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-300">Desbloqueado</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {r.achievements.map((a) => <Pill key={a.key} color="#facc15">🏅 {a.name}</Pill>)}
            {r.unlocked.map((u) => <Pill key={u.name} color="#a78bfa">✨ {u.name} ({u.kind})</Pill>)}
          </div>
        </Card>
      )}
    </div>
  );
}

export function PlayersStrip({ state, me }: { state: RoomState; me: string }) {
  const mode = state.config.mode;
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  return (
    <ul className="space-y-1.5">
      {sorted.map((p) => (
        <li key={p.id} className={cx('flex items-center gap-2 rounded-xl px-2 py-1.5', p.id === me ? 'bg-violet-500/10' : 'bg-white/[.03]', (p.abandoned || p.eliminated) && 'opacity-50')}>
          <Avatar url={p.avatarUrl} frame={p.frame} size="xs" name={p.username} dim={!p.connected} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.username}</span>
          {mode === 'survival' && p.lives != null && <span className="text-xs">{'❤️'.repeat(p.lives)}</span>}
          {mode === 'battle' && p.hp != null && <span className="text-xs text-rose-300">{p.hp}♥</span>}
          {mode === 'tower' && p.floor != null && <span className="text-xs text-sky-300">P{p.floor}</span>}
          <span className="text-xs tabular-nums text-slate-400">{num(p.score)}</span>
          {state.phase === 'question' && <span className={cx('h-2 w-2 rounded-full', p.answered ? 'bg-emerald-400' : 'bg-white/20')} title={p.answered ? 'Ha respondido' : 'Pensando…'} />}
        </li>
      ))}
    </ul>
  );
}
