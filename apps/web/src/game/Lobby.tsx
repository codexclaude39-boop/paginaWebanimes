import { useEffect, useState } from 'react';
import { DIFFICULTIES, DIFFICULTY_INFO, GAME_MODES, MAX_ROOM_PLAYERS, MODE_INFO, QUESTION_COUNTS, type RoomConfig } from '@animearena/shared';
import { Button, Card, Modal, Pill, useToast } from '../components/ui';
import { Avatar, LevelChip, PlayerLink, RankBadge } from '../components/identity';
import { emitAck } from '../lib/socket';
import { get } from '../lib/api';
import { cx } from '../lib/format';
import { Toggle, type AnimeRow } from '../pages/Play';
import type { RoomState } from './useRoom';

export function Lobby({ state, me, onLeave }: { state: RoomState; me: string; onLeave: () => void }) {
  const toast = useToast();
  const isHost = state.hostId === me;
  const self = state.players.find((p) => p.id === me);
  const [busy, setBusy] = useState(false);
  const [animeModal, setAnimeModal] = useState(false);
  const [available, setAvailable] = useState<number | null>(null);
  const cfg = state.config;
  const link = `${location.origin}/sala/${state.code}`;
  const connected = state.players.filter((p) => p.connected);
  const notReady = connected.filter((p) => !p.ready);

  useEffect(() => {
    if (!cfg.animeIds.length) return setAvailable(0);
    get<{ available: Record<string, number> }>(`/api/rooms/availability/check?animeIds=${cfg.animeIds.join(',')}&includeManga=${cfg.includeManga}`)
      .then((r) => setAvailable(r.available[cfg.mode]))
      .catch(() => setAvailable(null));
  }, [cfg.animeIds, cfg.includeManga, cfg.mode]);

  const configure = async (patch: Partial<RoomConfig>) => {
    try {
      await emitAck('room:configure', patch);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const act = async (event: 'room:ready' | 'room:start', payload: unknown = {}) => {
    setBusy(true);
    try {
      await emitAck(event, payload);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copiado`, 'success');
    } catch {
      toast(text);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card className="relative overflow-hidden">
          <div className="speedlines pointer-events-none absolute inset-0 opacity-40" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-slate-400">Código de sala</div>
              <button onClick={() => copy(state.code, 'Código')} className="font-mono text-4xl font-black tracking-[.25em] text-white hover:text-sakura-400" data-testid="room-code" title="Copiar código">
                {state.code}
              </button>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => copy(link, 'Enlace de invitación')}>🔗 Invitar</Button>
              <Button variant="outline" onClick={onLeave}>Salir</Button>
            </div>
          </div>
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-black">Jugadores</h2>
            <span className="text-sm tabular-nums text-slate-400" data-testid="player-count">
              {state.players.length}/{MAX_ROOM_PLAYERS}
            </span>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {state.players.map((p) => (
              <li key={p.id} className={cx('flex items-center gap-3 rounded-xl border p-2.5', p.ready ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-white/10 bg-white/[.02]')} data-testid="lobby-player">
                <div className="relative">
                  <Avatar url={p.avatarUrl} frame={p.frame} size="md" name={p.username} dim={!p.connected} />
                  <span className={cx('absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-ink-850', p.connected ? 'bg-emerald-400' : 'bg-slate-500')} title={p.connected ? 'Conectado' : 'Desconectado'} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {p.isHost && <span title="Anfitrión">👑</span>}
                    <PlayerLink username={p.username} className="truncate font-bold" />
                    <LevelChip level={p.level} />
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <RankBadge rank={p.rank} compact />
                    <span style={{ color: p.rank.color }}>{p.rank.label}</span>
                    {p.title && <span className="truncate text-slate-500">· {p.title}</span>}
                  </div>
                </div>
                <span className={cx('rounded-lg px-2 py-1 text-xs font-bold', p.ready ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-slate-400')}>{p.isHost ? 'Anfitrión' : p.ready ? 'Listo' : 'Esperando'}</span>
                {isHost && !p.isHost && (
                  <button onClick={() => emitAck('room:kick', { userId: p.id }).catch((e) => toast(e.message, 'error'))} className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300" title="Expulsar" aria-label={`Expulsar a ${p.username}`}>
                    ✕
                  </button>
                )}
              </li>
            ))}
            {Array.from({ length: MAX_ROOM_PLAYERS - state.players.length }, (_, i) => (
              <li key={`e${i}`} className="hidden items-center justify-center rounded-xl border border-dashed border-white/10 p-2.5 text-xs text-slate-600 sm:flex">
                Plaza libre
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-black">Reglas de la partida</h2>
            {!isHost && <Pill>Solo el anfitrión edita</Pill>}
          </div>
          <div>
            <Label>Modo</Label>
            {isHost ? (
              <select value={cfg.mode} onChange={(e) => configure({ mode: e.target.value as RoomConfig['mode'] })} className="w-full rounded-xl border border-white/10 bg-ink-900 px-3 py-2" aria-label="Modo de juego">
                {GAME_MODES.map((m) => <option key={m} value={m}>{MODE_INFO[m].icon} {MODE_INFO[m].name}</option>)}
              </select>
            ) : (
              <div className="font-bold" style={{ color: MODE_INFO[cfg.mode].accent }}>{MODE_INFO[cfg.mode].icon} {MODE_INFO[cfg.mode].name}</div>
            )}
            <p className="mt-1 text-xs text-slate-400">{MODE_INFO[cfg.mode].description}</p>
          </div>
          <div>
            <Label>Animes</Label>
            <div className="flex flex-wrap gap-1">
              {cfg.animeIds.map((id) => <Pill key={id}>{state.animeTitles[id] ?? '…'}</Pill>)}
            </div>
            {isHost && <button onClick={() => setAnimeModal(true)} className="mt-2 text-xs font-bold text-violet-300">Cambiar animes</button>}
          </div>
          <div>
            <Label>Dificultad</Label>
            <div className="grid grid-cols-4 gap-1">
              {DIFFICULTIES.map((d) => (
                <button key={d} disabled={!isHost} onClick={() => configure({ difficulty: d })} className={cx('rounded-lg border px-1 py-1.5 text-xs font-bold', cfg.difficulty === d ? 'bg-white/10' : 'border-white/10', !isHost && 'cursor-default')} style={{ color: DIFFICULTY_INFO[d].color, borderColor: cfg.difficulty === d ? DIFFICULTY_INFO[d].color : undefined }}>
                  {DIFFICULTY_INFO[d].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label>Preguntas</Label>
            <div className="flex flex-wrap gap-1">
              {QUESTION_COUNTS.map((n) => (
                <button key={n} disabled={!isHost} onClick={() => configure({ questionCount: n })} className={cx('rounded-lg border px-3 py-1 text-sm font-bold', cfg.questionCount === n ? 'border-violet-500 bg-violet-500/20' : 'border-white/10', !isHost && 'cursor-default')}>
                  {n}
                </button>
              ))}
            </div>
            {available != null && available < cfg.questionCount && <p className="mt-1 text-xs text-amber-300">Hay {available} rondas disponibles con estos filtros.</p>}
          </div>
          <div className="space-y-2">
            <Toggle label="Contenido del manga" checked={cfg.includeManga} disabled={!isHost} onChange={(v) => configure({ includeManga: v })} />
            <Toggle label="Sala pública" checked={cfg.visibility === 'public'} disabled={!isHost} onChange={(v) => configure({ visibility: v ? 'public' : 'private' })} />
            <Toggle label="Clasificatoria" desc="Requiere sala pública" checked={cfg.ranked} disabled={!isHost || cfg.visibility !== 'public'} onChange={(v) => configure({ ranked: v })} />
          </div>
        </Card>

        <Card className="space-y-2">
          {isHost ? (
            <>
              <Button className="w-full py-3 text-base" loading={busy} disabled={notReady.length > 0 || !cfg.animeIds.length || available === 0} onClick={() => act('room:start')} data-testid="start-button">
                ▶ Empezar partida
              </Button>
              <p className="text-center text-xs text-slate-400">
                {notReady.length ? `Esperando a: ${notReady.map((p) => p.username).join(', ')}` : cfg.ranked && connected.length < 2 ? 'Las clasificatorias necesitan 2 jugadores' : 'Todos listos'}
              </p>
            </>
          ) : (
            <Button className="w-full py-3 text-base" variant={self?.ready ? 'ghost' : 'success'} loading={busy} onClick={() => act('room:ready', { ready: !self?.ready })} data-testid="ready-button">
              {self?.ready ? 'No estoy listo' : '✔ Estoy listo'}
            </Button>
          )}
          <p className="text-center text-[11px] text-slate-500">Al empezar, las reglas quedan bloqueadas hasta el final de la partida.</p>
        </Card>
      </div>

      {isHost && <AnimePicker open={animeModal} onClose={() => setAnimeModal(false)} selected={cfg.animeIds} onSave={(ids) => configure({ animeIds: ids })} />}
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">{children}</div>;
}

function AnimePicker({ open, onClose, selected, onSave }: { open: boolean; onClose: () => void; selected: string[]; onSave: (ids: string[]) => void }) {
  const [animes, setAnimes] = useState<AnimeRow[]>([]);
  const [sel, setSel] = useState<string[]>(selected);
  useEffect(() => {
    if (open) {
      setSel(selected);
      get<{ animes: AnimeRow[] }>('/api/animes').then((r) => setAnimes(r.animes)).catch(() => {});
    }
  }, [open, selected]);
  return (
    <Modal open={open} onClose={onClose} title="Animes de la partida" wide>
      <div className="grid gap-2 sm:grid-cols-2">
        {animes.map((a) => {
          const on = sel.includes(a.id);
          return (
            <button key={a.id} onClick={() => setSel((s) => (on ? s.filter((x) => x !== a.id) : [...s, a.id]))} className={cx('flex items-center gap-3 rounded-xl border p-2 text-left', on ? 'border-sakura-500 bg-sakura-500/10' : 'border-white/10')} aria-pressed={on}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg font-jp text-lg font-black" style={{ background: `linear-gradient(135deg, ${a.color}, ${a.color2})` }}>{a.emblem}</span>
              <span className="flex-1 text-sm font-bold">{a.title}</span>
              <span>{on ? '✓' : ''}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button disabled={!sel.length} onClick={() => { onSave(sel); onClose(); }}>Guardar</Button>
      </div>
    </Modal>
  );
}
