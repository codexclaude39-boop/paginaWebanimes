import type { Server } from 'socket.io';
import {
  MAX_ROOM_PLAYERS,
  MODE_INFO,
  type AnswerPayload,
  type ClientQuestion,
  type ClientToServerEvents,
  type FinalPlayerResult,
  type PublicUser,
  type RevealPayload,
  type RoomConfig,
  type RoomPhase,
  type RoomPlayer,
  type RoomStateSnapshot,
  type RoundResultRow,
  type ServerToClientEvents,
} from '@animearena/shared';
import { config as appConfig } from '../../config.js';
import { pool, tx } from '../../lib/db.js';
import { logError } from '../../lib/errors.js';
import { presence } from '../../lib/presence.js';
import { getSettings } from '../admin/settings.js';
import { buildRound, grade, validateAnswer, type BuiltRound } from '../questions/rounds.js';
import { selectRounds } from '../questions/selector.js';
import { finalizeMatch, type RoundLogEntry } from './finalize.js';
import { applyFinalBonuses, applyRound, initialState, rankStates, shouldEndEarly, type PlayerState, type RoundAnswer } from './modes.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

export class GameError extends Error {}

interface Member {
  user: PublicUser;
  ready: boolean;
  connected: boolean;
  abandoned: boolean;
  sockets: Set<string>;
  disconnectTimer: NodeJS.Timeout | null;
  joinedAt: number;
}

interface CurrentRound {
  roundNo: number; // 1-based
  built: BuiltRound;
  startedAt: number;
  deadline: number;
  durationMs: number;
  answers: Map<string, { answer: AnswerPayload; ms: number; cluesSeen: number }>;
  cluesRevealed: number;
  expected: Set<string>;
  closed: boolean;
}

interface MatchState {
  id: string;
  config: RoomConfig; // frozen copy: conditions locked for the whole match
  rounds: BuiltRound[];
  startedWith: number;
  states: Map<string, PlayerState>;
  current: CurrentRound | null;
  prevPositions: Map<string, number>;
  leaderboard: RoundResultRow[] | null;
  reveal: RevealPayload | null;
  roundLog: RoundLogEntry[];
  final: FinalPlayerResult[] | null;
  finishing: boolean;
}

export interface RoomDeps {
  io: IO;
  animeTitles: (ids: string[]) => Promise<Record<string, string>>;
  onEmpty: (room: Room) => void;
}

export class Room {
  phase: RoomPhase = 'lobby';
  members = new Map<string, Member>();
  history = new Set<string>();
  match: MatchState | null = null;
  phaseEndsAt: number | null = null;
  animeTitleMap: Record<string, string> = {};
  /** phase timers (cleared when the phase machine moves on) */
  private timers = new Set<NodeJS.Timeout>();
  /** per-member disconnect timers (only cleared on reconnect or close) */
  private memberTimers = new Set<NodeJS.Timeout>();
  private closed = false;
  /** true while start() is selecting questions (prevents a double start between awaits) */
  private starting = false;

  constructor(
    public id: string,
    public code: string,
    public hostId: string,
    public config: RoomConfig,
    private deps: RoomDeps,
  ) {}

  get channel() {
    return `room:${this.code}`;
  }
  get isFull() {
    return this.members.size >= MAX_ROOM_PLAYERS;
  }
  get avgMmr() {
    const ms = [...this.members.values()];
    return ms.length ? ms.reduce((a, m) => a + m.user.rank.mmr, 0) / ms.length : 0;
  }

  private emit<E extends keyof ServerToClientEvents>(event: E, ...args: Parameters<ServerToClientEvents[E]>) {
    (this.deps.io.to(this.channel).emit as any)(event, ...args);
  }

  private later(ms: number, fn: () => void | Promise<void>, set: Set<NodeJS.Timeout> = this.timers) {
    const t = setTimeout(() => {
      set.delete(t);
      if (this.closed) return;
      Promise.resolve(fn()).catch((e) => logError('room', e, { code: this.code }));
    }, ms);
    set.add(t);
    return t;
  }

  private clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  async refreshTitles() {
    this.animeTitleMap = await this.deps.animeTitles(this.config.animeIds);
  }

  // ---------------- membership ----------------

  /** Join or rejoin. Returns the snapshot for the user. */
  join(user: PublicUser, socketId: string): RoomStateSnapshot {
    let m = this.members.get(user.id);
    if (!m) {
      if ((this.phase !== 'lobby' && this.phase !== 'finished') || this.starting) throw new GameError('La partida ya ha comenzado');
      if (this.isFull) throw new GameError('La sala está llena (máximo 10 jugadores)');
      m = { user, ready: false, connected: true, abandoned: false, sockets: new Set(), disconnectTimer: null, joinedAt: Date.now() };
      this.members.set(user.id, m);
    } else {
      if (m.abandoned && this.match) throw new GameError('Abandonaste esta partida y no puedes volver a ella');
      m.user = user;
    }
    m.sockets.add(socketId);
    m.connected = true;
    if (m.disconnectTimer) {
      clearTimeout(m.disconnectTimer);
      this.memberTimers.delete(m.disconnectTimer);
      m.disconnectTimer = null;
    }
    presence.setRoom(user.id, this.code);
    this.broadcastPlayers();
    return this.snapshot(user.id);
  }

  socketGone(userId: string, socketId: string) {
    const m = this.members.get(userId);
    if (!m) return;
    m.sockets.delete(socketId);
    if (m.sockets.size > 0) return;
    m.connected = false;
    const inMatch = !!this.match && this.phase !== 'finished';
    const wait = inMatch ? appConfig.game.abandonAfterMs : appConfig.isTest ? 200 : 20_000;
    m.disconnectTimer = this.later(wait, () => {
      m.disconnectTimer = null;
      if (m.connected) return;
      if (this.match && this.phase !== 'finished') this.markAbandoned(userId);
      else this.removeMember(userId);
    }, this.memberTimers);
    this.broadcastPlayers();
    // a disconnected player never blocks the round
    if (this.phase === 'question') this.checkAllAnswered();
  }

  leave(userId: string) {
    const m = this.members.get(userId);
    if (!m) return;
    if (this.match && this.phase !== 'finished' && this.phase !== 'lobby') this.markAbandoned(userId);
    else this.removeMember(userId);
  }

  kick(byUserId: string, target: string) {
    if (byUserId !== this.hostId) throw new GameError('Solo el anfitrión puede expulsar');
    if (this.phase !== 'lobby') throw new GameError('Solo se puede expulsar en el lobby');
    if (target === this.hostId) throw new GameError('No puedes expulsarte');
    const m = this.members.get(target);
    if (!m) return;
    for (const sid of m.sockets) {
      const s = this.deps.io.sockets.sockets.get(sid);
      s?.emit('room:kicked', { reason: 'El anfitrión te ha expulsado de la sala' });
      s?.leave(this.channel);
    }
    this.removeMember(target);
  }

  private markAbandoned(userId: string) {
    const m = this.members.get(userId);
    if (!m || m.abandoned) return;
    m.abandoned = true;
    m.connected = false;
    presence.setRoom(userId, null);
    this.transferHostIfNeeded(userId);
    this.broadcastPlayers();
    const active = [...this.members.values()].filter((x) => !x.abandoned);
    if (!active.length) {
      void this.abortMatch();
      return;
    }
    if (this.phase === 'question') this.checkAllAnswered();
  }

  private removeMember(userId: string) {
    const m = this.members.get(userId);
    if (!m) return;
    if (m.disconnectTimer) clearTimeout(m.disconnectTimer);
    this.members.delete(userId);
    if (presence.roomOf(userId) === this.code) presence.setRoom(userId, null);
    for (const sid of m.sockets) this.deps.io.sockets.sockets.get(sid)?.leave(this.channel);
    if (!this.members.size) {
      this.close();
      return;
    }
    this.transferHostIfNeeded(userId);
    this.broadcastPlayers();
  }

  private transferHostIfNeeded(leftId: string) {
    if (this.hostId !== leftId) return;
    const next = [...this.members.values()]
      .filter((m) => !m.abandoned && m.user.id !== leftId)
      .sort((a, b) => Number(b.connected) - Number(a.connected) || a.joinedAt - b.joinedAt)[0];
    if (next) {
      this.hostId = next.user.id;
      void pool.query('UPDATE rooms SET host_id = $1 WHERE id = $2', [this.hostId, this.id]).catch(() => {});
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    for (const t of this.memberTimers) clearTimeout(t);
    this.memberTimers.clear();
    this.emit('room:closed');
    for (const m of this.members.values()) if (presence.roomOf(m.user.id) === this.code) presence.setRoom(m.user.id, null);
    void pool.query(`UPDATE rooms SET status = 'closed', closed_at = now() WHERE id = $1`, [this.id]).catch(() => {});
    if (this.match && !this.match.final) void pool.query(`UPDATE matches SET status = 'aborted', ended_at = now() WHERE id = $1 AND status = 'playing'`, [this.match.id]).catch(() => {});
    this.deps.onEmpty(this);
  }

  get isClosed() {
    return this.closed;
  }

  // ---------------- lobby ----------------

  setReady(userId: string, ready: boolean) {
    if (this.phase !== 'lobby') throw new GameError('La partida ya ha comenzado');
    const m = this.members.get(userId);
    if (!m) throw new GameError('No estás en esta sala');
    m.ready = ready;
    this.broadcastPlayers();
  }

  async configure(userId: string, patch: Partial<RoomConfig>) {
    if (userId !== this.hostId) throw new GameError('Solo el anfitrión puede configurar la partida');
    if (this.phase !== 'lobby') throw new GameError('La configuración está bloqueada durante la partida');
    const next = { ...this.config, ...patch };
    if (next.visibility === 'private') next.ranked = false;
    this.config = next;
    // conditions changed: everyone must confirm again
    for (const m of this.members.values()) if (m.user.id !== this.hostId) m.ready = false;
    await this.refreshTitles();
    await pool.query('UPDATE rooms SET config = $1 WHERE id = $2', [JSON.stringify(this.config), this.id]);
    this.emit('room:config', { config: this.config, animeTitles: this.animeTitleMap });
    this.broadcastPlayers();
  }

  async start(userId: string) {
    if (userId !== this.hostId) throw new GameError('Solo el anfitrión puede empezar la partida');
    if (this.phase !== 'lobby' || this.starting) throw new GameError('La partida ya ha comenzado');
    this.starting = true;
    try {
      await this.doStart();
    } finally {
      this.starting = false;
    }
  }

  private async doStart() {
    const players = [...this.members.values()].filter((m) => m.connected);
    const notReady = players.filter((m) => m.user.id !== this.hostId && !m.ready);
    if (notReady.length) throw new GameError(`Faltan jugadores por prepararse: ${notReady.map((m) => m.user.username).join(', ')}`);
    if (!this.config.animeIds.length) throw new GameError('Selecciona al menos un anime');
    if (this.config.ranked && players.length < 2) throw new GameError('Las partidas clasificatorias necesitan al menos 2 jugadores');
    // drop disconnected lobby members so they cannot block the match
    for (const m of [...this.members.values()]) if (!m.connected) this.removeMember(m.user.id);

    const cfg: RoomConfig = structuredClone(this.config);
    const playerIds = players.map((m) => m.user.id);
    const picked = await selectRounds({
      animeIds: cfg.animeIds,
      mode: cfg.mode,
      difficulty: cfg.difficulty,
      count: cfg.questionCount,
      includeManga: cfg.includeManga,
      playerIds,
      roomHistory: this.history,
    });
    if (!picked.length) throw new GameError('No hay preguntas disponibles para esta combinación de animes, modo y filtro de manga');
    const rounds = picked.map(buildRound);

    this.phase = 'countdown'; // lock immediately (prevents double start)
    const matchId = await tx(async (db) => {
      const { rows } = await db.query(
        `INSERT INTO matches(room_id, config, mode, difficulty, ranked, include_manga, player_count, rounds)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [this.id, JSON.stringify(cfg), cfg.mode, cfg.difficulty, cfg.ranked && players.length > 1, cfg.includeManga, players.length, rounds.length],
      );
      const id = rows[0].id;
      for (const pid of playerIds) await db.query('INSERT INTO match_players(match_id, user_id) VALUES ($1,$2)', [id, pid]);
      for (let i = 0; i < rounds.length; i++) {
        const r = rounds[i];
        await db.query('INSERT INTO match_rounds(match_id, round_no, question_id, extra_question_id, shown, solution) VALUES ($1,$2,$3,$4,$5,$6)', [
          id, i + 1, r.questionId, r.extraQuestionId, JSON.stringify(r.shown), JSON.stringify(r.solution),
        ]);
      }
      const qids = rounds.flatMap((r) => [r.questionId, r.extraQuestionId].filter(Boolean));
      await db.query('UPDATE questions SET times_used = times_used + 1, last_used_at = now() WHERE id = ANY($1::uuid[])', [qids]);
      await db.query(`UPDATE rooms SET status = 'playing' WHERE id = $1`, [this.id]);
      return id as string;
    }).catch((e) => {
      this.phase = 'lobby';
      throw e;
    });
    for (const r of rounds) {
      this.history.add(r.questionId);
      if (r.extraQuestionId) this.history.add(r.extraQuestionId);
    }

    this.match = {
      id: matchId,
      config: cfg,
      rounds,
      startedWith: players.length,
      states: new Map(playerIds.map((id) => [id, initialState(id, cfg.mode)])),
      current: null,
      prevPositions: new Map(playerIds.map((id, i) => [id, i + 1])),
      leaderboard: null,
      reveal: null,
      roundLog: [],
      final: null,
      finishing: false,
    };
    this.phaseEndsAt = Date.now() + appConfig.game.countdownMs;
    this.emit('game:countdown', { endsAt: this.phaseEndsAt, serverNow: Date.now(), matchId, totalRounds: rounds.length });
    this.broadcastPlayers();
    this.later(appConfig.game.countdownMs, () => this.startRound(0));
  }

  // ---------------- rounds ----------------

  private activeIds(): string[] {
    const m = this.match!;
    return [...this.members.values()].filter((x) => !x.abandoned && m.states.has(x.user.id) && !m.states.get(x.user.id)!.eliminated).map((x) => x.user.id);
  }

  private async startRound(index: number) {
    const m = this.match!;
    const built = m.rounds[index];
    const settings = await getSettings();
    const info = MODE_INFO[m.config.mode];
    const durationMs = Math.round(settings.timers[built.shown.difficulty] * 1000 * info.timeFactor * appConfig.game.timeScale);
    const startedAt = Date.now();
    const totalClues = built.shown.clues?.length ?? 0;
    const active = this.activeIds();
    m.current = {
      roundNo: index + 1,
      built,
      startedAt,
      deadline: startedAt + durationMs,
      durationMs,
      answers: new Map(),
      cluesRevealed: m.config.mode === 'character_guess' && totalClues ? 1 : totalClues,
      expected: new Set(active),
      closed: false,
    };
    this.phase = 'question';
    this.phaseEndsAt = m.current.deadline;
    m.reveal = null;
    this.emit('game:question', { ...this.clientQuestion()!, serverNow: Date.now() });

    if (m.config.mode === 'character_guess' && totalClues > 1) {
      for (let i = 1; i < totalClues; i++) {
        this.later(Math.round((durationMs * i) / totalClues), () => {
          const cur = this.match?.current;
          if (!cur || cur.closed || cur.roundNo !== index + 1) return;
          cur.cluesRevealed = i + 1;
          this.emit('game:clue', { roundNo: cur.roundNo, clues: cur.built.shown.clues!.slice(0, cur.cluesRevealed), serverNow: Date.now() });
        });
      }
    }
    this.later(durationMs + appConfig.game.graceMs, () => this.closeRound(index + 1));

    // every player who receives the question has "seen" it (anti-repetition history)
    const qids = [built.questionId, built.extraQuestionId].filter(Boolean);
    void pool
      .query(
        `INSERT INTO user_question_history(user_id, question_id)
         SELECT u, qid FROM unnest($1::uuid[]) u CROSS JOIN unnest($2::uuid[]) qid
         ON CONFLICT (user_id, question_id) DO UPDATE SET last_seen_at = now(), times_seen = user_question_history.times_seen + 1`,
        [active, qids],
      )
      .catch((e) => logError('history', e));
    await pool.query('UPDATE match_rounds SET started_at = now() WHERE match_id = $1 AND round_no = $2', [m.id, index + 1]).catch(() => {});
  }

  clientQuestion(): ClientQuestion | null {
    const m = this.match;
    const cur = m?.current;
    if (!m || !cur) return null;
    const s = cur.built.shown;
    return {
      roundNo: cur.roundNo,
      total: m.rounds.length,
      type: s.type,
      prompt: s.prompt,
      animeTitle: this.animeTitleMap[s.animeId] ?? null,
      category: s.category,
      difficulty: s.difficulty,
      options: s.options,
      clues: s.clues ? s.clues.slice(0, cur.cluesRevealed) : undefined,
      totalClues: s.clues?.length,
      statements: s.statements,
      items: s.items,
      left: s.left,
      right: s.right,
      startedAt: cur.startedAt,
      deadline: cur.deadline,
      durationMs: cur.durationMs,
    };
  }

  /** Register an answer. Idempotency + one answer per round + server-side timing. */
  answer(userId: string, roundNo: number, answer: AnswerPayload): { ms: number } {
    const m = this.match;
    const cur = m?.current;
    if (!m || !cur || this.phase !== 'question' || cur.closed) throw new GameError('No hay ninguna pregunta abierta');
    if (cur.roundNo !== roundNo) throw new GameError('Esa pregunta ya está cerrada');
    const member = this.members.get(userId);
    const st = m.states.get(userId);
    if (!member || !st || member.abandoned) throw new GameError('No participas en esta partida');
    if (st.eliminated) throw new GameError('Estás eliminado: ahora eres espectador');
    if (cur.answers.has(userId)) throw new GameError('Ya has respondido: la respuesta no se puede cambiar');
    const now = Date.now();
    if (now > cur.deadline + appConfig.game.graceMs) throw new GameError('Tiempo agotado');
    if (!validateAnswer(cur.built.shown, answer)) throw new GameError('Respuesta no válida');
    const ms = Math.min(cur.durationMs, Math.max(0, now - cur.startedAt));
    cur.answers.set(userId, { answer, ms, cluesSeen: cur.cluesRevealed || 1 });
    cur.expected.add(userId);
    const expected = this.expectedNow();
    this.emit('game:answered', { userId, count: [...cur.answers.keys()].filter((id) => expected.has(id)).length, expected: expected.size });
    this.checkAllAnswered();
    return { ms };
  }

  /**
   * Players the round is still waiting for: not abandoned, not eliminated. A player who has just lost the connection
   * is still expected (they may come back within the grace period); the round then ends at the server deadline or
   * as soon as they are declared abandoned.
   */
  private expectedNow(): Set<string> {
    const m = this.match!;
    return new Set(
      [...this.members.values()]
        .filter((x) => !x.abandoned && m.states.has(x.user.id) && !m.states.get(x.user.id)!.eliminated)
        .map((x) => x.user.id),
    );
  }

  private checkAllAnswered() {
    const cur = this.match?.current;
    if (!cur || cur.closed || this.phase !== 'question') return;
    const expected = this.expectedNow();
    const pending = [...expected].filter((id) => !cur.answers.has(id));
    if (pending.length === 0) {
      // close on next tick so the last ACK is delivered before the reveal
      this.later(0, () => this.closeRound(cur.roundNo));
    }
  }

  private async closeRound(roundNo: number) {
    const m = this.match;
    const cur = m?.current;
    if (!m || !cur || cur.closed || cur.roundNo !== roundNo) return;
    cur.closed = true;
    const { shown, solution } = cur.built;

    // Everyone who was in play at the start of the round (and has not abandoned) is graded
    const participants = [...cur.expected].filter((id) => !this.members.get(id)?.abandoned && m.states.has(id));
    const answers: RoundAnswer[] = participants.map((id) => {
      const a = cur.answers.get(id);
      const g = grade(shown, solution, a?.answer ?? null);
      return { userId: id, answered: !!a, correct: g.correct, partial: g.partial, ms: a?.ms ?? null, cluesSeen: a?.cluesSeen ?? 0 };
    });
    applyRound(m.states, answers, { mode: m.config.mode, difficulty: shown.difficulty, durationMs: cur.durationMs, totalClues: shown.clues?.length ?? 0 });

    m.roundLog.push({
      roundNo,
      animeIds: [shown.animeId],
      category: shown.category,
      results: new Map(answers.map((a) => [a.userId, { correct: a.correct, answered: a.answered }])),
    });

    const optionCounts: Record<string, number> = {};
    if (shown.options) {
      for (const o of shown.options) optionCounts[o.id] = 0;
      for (const a of cur.answers.values()) if (a.answer.kind === 'option') optionCounts[a.answer.optionId] = (optionCounts[a.answer.optionId] ?? 0) + 1;
    }
    const reveal: RevealPayload = {
      roundNo,
      correctOptionId: solution.correctOptionId,
      correctOrder: solution.correctOrder,
      correctPairs: solution.correctPairs,
      explanation: solution.explanation,
      source: solution.source,
      reference: solution.reference,
      answers: answers.map((a) => ({
        userId: a.userId,
        correct: a.correct,
        partial: a.partial,
        points: m.states.get(a.userId)!.last.points,
        choice: cur.answers.get(a.userId)?.answer ?? null,
      })),
      optionCounts: shown.options ? optionCounts : undefined,
    };
    m.reveal = reveal;
    const settings = await getSettings();
    const revealMs = appConfig.isTest ? appConfig.game.revealMs : settings.revealSeconds * 1000;
    this.phase = 'reveal';
    this.phaseEndsAt = Date.now() + revealMs;
    this.emit('game:reveal', { ...reveal, serverNow: Date.now(), phaseEndsAt: this.phaseEndsAt });

    // persist answers + question statistics
    void this.persistRound(roundNo, answers, cur).catch((e) => logError('persist-round', e, { match: m.id }));

    this.later(revealMs, () => this.showLeaderboard(roundNo));
  }

  private async persistRound(roundNo: number, answers: RoundAnswer[], cur: CurrentRound) {
    const m = this.match!;
    for (const a of answers) {
      const st = m.states.get(a.userId)!;
      await pool.query(
        `INSERT INTO match_answers(match_id, round_no, user_id, answer, correct, partial, points, ms) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT DO NOTHING`,
        [m.id, roundNo, a.userId, JSON.stringify(cur.answers.get(a.userId)?.answer ?? null), a.correct, a.partial, st.last.points, a.ms],
      );
      await pool.query(
        `UPDATE user_question_history SET last_correct = $3 WHERE user_id = $1 AND question_id = $2`,
        [a.userId, cur.built.questionId, a.correct],
      );
    }
    const correct = answers.filter((a) => a.correct).length;
    const ids = [cur.built.questionId, cur.built.extraQuestionId].filter(Boolean);
    await pool.query('UPDATE questions SET times_answered = times_answered + $2, times_correct = times_correct + $3 WHERE id = ANY($1::uuid[])', [ids, answers.length, correct]);
  }

  private leaderboardRows(): RoundResultRow[] {
    const m = this.match!;
    const rows = [...m.states.values()].map((s) => {
      const mem = this.members.get(s.userId);
      return { s, mem, abandoned: !!mem?.abandoned || !mem };
    });
    const ranked = rankStates(rows.filter((r) => !r.abandoned).map((r) => ({ ...r.s })));
    const abandonedRows = rows.filter((r) => r.abandoned).map((r) => r.s);
    const ordered = [...ranked, ...abandonedRows.map((s, i) => ({ ...s, position: ranked.length + i + 1 }))];
    return ordered.map((s) => {
      const mem = this.members.get(s.userId);
      const u = mem?.user;
      return {
        userId: s.userId,
        username: u?.username ?? '—',
        avatarUrl: u?.avatarUrl ?? null,
        frame: u?.frame ?? null,
        rank: u?.rank ?? { tier: 'bronze', name: 'Bronce', division: 'III', label: 'Bronce III', color: '#cd7f32', mmr: 0, progress: 0 },
        position: s.position,
        previousPosition: m.prevPositions.get(s.userId) ?? s.position,
        points: s.last.points,
        total: s.score,
        correct: s.last.correct,
        partial: s.last.partial,
        answered: s.last.answered,
        ms: s.last.ms,
        streak: s.streak,
        lives: m.config.mode === 'survival' ? s.lives : undefined,
        hp: m.config.mode === 'battle' ? s.hp : undefined,
        floor: m.config.mode === 'tower' ? s.floor : undefined,
        eliminated: s.eliminated,
        connected: !!mem?.connected,
        abandoned: !mem || mem.abandoned,
        damageTaken: m.config.mode === 'battle' ? s.last.damageTaken : undefined,
        damageDealt: m.config.mode === 'battle' ? s.last.damageDealt : undefined,
      };
    });
  }

  private async showLeaderboard(roundNo: number) {
    const m = this.match;
    if (!m || m.current?.roundNo !== roundNo || this.phase !== 'reveal') return;
    const rows = this.leaderboardRows();
    m.leaderboard = rows;
    const isLast = roundNo >= m.rounds.length || shouldEndEarly(m.config.mode, [...m.states.values()].filter((s) => !this.members.get(s.userId)?.abandoned), m.startedWith);
    const settings = await getSettings();
    const lbMs = appConfig.isTest ? appConfig.game.leaderboardMs : settings.leaderboardSeconds * 1000;
    this.phase = 'leaderboard';
    this.phaseEndsAt = Date.now() + lbMs;
    this.emit('game:leaderboard', { rows, roundNo, totalRounds: m.rounds.length, phaseEndsAt: this.phaseEndsAt, serverNow: Date.now(), isLast });
    for (const r of rows) m.prevPositions.set(r.userId, r.position);
    this.later(lbMs, () => this.advance(roundNo));
  }

  /** Host may skip the leaderboard wait. */
  next(userId: string, roundNo: number) {
    if (userId !== this.hostId) throw new GameError('Solo el anfitrión puede avanzar');
    if (this.phase !== 'leaderboard' || this.match?.current?.roundNo !== roundNo) throw new GameError('Ahora no se puede avanzar');
    void this.advance(roundNo);
  }

  private async advance(roundNo: number) {
    const m = this.match;
    if (!m || this.phase !== 'leaderboard' || m.current?.roundNo !== roundNo) return;
    const alive = [...m.states.values()].filter((s) => !this.members.get(s.userId)?.abandoned);
    if (roundNo >= m.rounds.length || shouldEndEarly(m.config.mode, alive, m.startedWith)) {
      await this.finish();
    } else {
      await this.startRound(roundNo);
    }
  }

  private async finish() {
    const m = this.match!;
    if (m.finishing) return;
    m.finishing = true;
    this.clearTimers();
    const roundsPlayed = m.current?.roundNo ?? 0;
    const states = [...m.states.values()];
    applyFinalBonuses(m.config.mode, states.filter((s) => !this.members.get(s.userId)?.abandoned));
    const notAbandoned = states.filter((s) => this.members.has(s.userId) && !this.members.get(s.userId)!.abandoned);
    const ranked = rankStates(notAbandoned);
    const abandoned = states.filter((s) => !notAbandoned.includes(s));
    const players = [
      ...ranked.map((r) => ({ userId: r.userId, state: m.states.get(r.userId)!, abandoned: false, position: r.position })),
      ...abandoned.map((s, i) => ({ userId: s.userId, state: s, abandoned: true, position: ranked.length + i + 1 })),
    ];
    const publicInfo = new Map(
      players.map((p) => {
        const u = this.members.get(p.userId)?.user;
        return [p.userId, { username: u?.username ?? '—', avatarUrl: u?.avatarUrl ?? null, frame: u?.frame ?? null }];
      }),
    );
    try {
      const results = await finalizeMatch({ matchId: m.id, config: m.config, roundsPlayed, players, roundLog: m.roundLog, publicInfo });
      for (const r of results) r.connected = !!this.members.get(r.userId)?.connected;
      m.final = results;
    } catch (e) {
      await logError('finalize', e, { match: m.id });
      m.final = [];
      this.emit('room:error', { message: 'No se pudieron guardar los resultados. El equipo ha sido notificado.' });
    }
    this.phase = 'finished';
    this.phaseEndsAt = null;
    this.emit('game:final', { results: m.final!, matchId: m.id, serverNow: Date.now() });
    void pool.query(`UPDATE rooms SET status = 'open' WHERE id = $1`, [this.id]).catch(() => {});
    // abandoned players are no longer members once the match is over
    for (const mem of [...this.members.values()]) if (mem.abandoned) this.members.delete(mem.user.id);
    if (!this.members.size) this.close();
    else this.broadcastPlayers();
  }

  private async abortMatch() {
    const m = this.match;
    this.clearTimers();
    if (m) await pool.query(`UPDATE matches SET status = 'aborted', ended_at = now() WHERE id = $1`, [m.id]).catch(() => {});
    this.close();
  }

  /** Back to the lobby with the same players after a finished match. */
  again(userId: string) {
    if (this.phase !== 'finished') throw new GameError('La partida no ha terminado');
    if (userId !== this.hostId) throw new GameError('Solo el anfitrión puede preparar otra partida');
    this.match = null;
    this.phase = 'lobby';
    this.phaseEndsAt = null;
    for (const mem of [...this.members.values()]) {
      mem.ready = false;
      if (!mem.connected) this.removeMember(mem.user.id);
    }
    if (this.closed) return;
    this.emit('room:state', this.snapshot(null));
  }

  // ---------------- snapshots ----------------

  players(): RoomPlayer[] {
    const m = this.match;
    const active = this.phase === 'question' ? m?.current : null;
    return [...this.members.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((mem) => {
        const st = m?.states.get(mem.user.id);
        return {
          ...mem.user,
          ready: mem.ready || mem.user.id === this.hostId,
          connected: mem.connected,
          isHost: mem.user.id === this.hostId,
          abandoned: mem.abandoned,
          score: st?.score ?? 0,
          lives: m?.config.mode === 'survival' ? st?.lives : undefined,
          hp: m?.config.mode === 'battle' ? st?.hp : undefined,
          floor: m?.config.mode === 'tower' ? st?.floor : undefined,
          eliminated: st?.eliminated,
          answered: active ? active.answers.has(mem.user.id) : undefined,
        };
      });
  }

  broadcastPlayers() {
    if (this.closed) return;
    this.emit('room:players', { players: this.players(), hostId: this.hostId, serverNow: Date.now() });
  }

  snapshot(forUser: string | null): RoomStateSnapshot {
    const m = this.match;
    const mine = forUser && m?.current && this.phase === 'question' ? m.current.answers.get(forUser)?.answer ?? null : null;
    return {
      code: this.code,
      hostId: this.hostId,
      config: this.config,
      phase: this.phase,
      players: this.players(),
      roundNo: m?.current?.roundNo ?? 0,
      totalRounds: m?.rounds.length ?? this.config.questionCount,
      question: this.phase === 'question' || this.phase === 'reveal' || this.phase === 'leaderboard' ? this.clientQuestion() : null,
      myAnswer: mine,
      reveal: this.phase === 'reveal' || this.phase === 'leaderboard' ? m?.reveal ?? null : null,
      leaderboard: this.phase === 'leaderboard' ? m?.leaderboard ?? null : null,
      final: this.phase === 'finished' ? m?.final ?? null : null,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      matchId: m?.id ?? null,
      animeTitles: this.animeTitleMap,
    };
  }
}
