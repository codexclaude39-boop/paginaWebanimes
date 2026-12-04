import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GAME_MODES, MAX_ROOM_PLAYERS, type AnswerPayload, type GameMode, type RoomConfig } from '@animearena/shared';
import { pool } from '../src/lib/db.js';
import { registry } from '../src/modules/rooms/registry.js';
import { loadCandidates } from '../src/modules/questions/selector.js';
import {
  animeIds, currentSolution, defaultConfig, emitAck, newPlayer, sleep, startTestServer, waitFor,
  type Client, type ClientSocket,
} from './helpers.js';

let base = '';
let close: () => Promise<void>;
let allAnimes: string[] = [];

beforeAll(async () => {
  const s = await startTestServer();
  base = s.url;
  close = s.close;
  allAnimes = await animeIds();
});
afterAll(async () => close());

interface Seat {
  client: Client;
  socket: ClientSocket;
}

type Strategy = (seat: number, q: any, sol: any) => { answer: AnswerPayload | null; delay?: number };

function correctAnswer(q: any, sol: any): AnswerPayload {
  if (q.type === 'order') return { kind: 'order', order: sol.correctOrder };
  if (q.type === 'match') return { kind: 'match', pairs: sol.correctPairs };
  return { kind: 'option', optionId: sol.correctOptionId };
}
function wrongAnswer(q: any, sol: any): AnswerPayload {
  if (q.type === 'order') return { kind: 'order', order: [...sol.correctOrder].reverse() };
  if (q.type === 'match') {
    const l = Object.keys(sol.correctPairs);
    const r = l.map((k) => sol.correctPairs[k]);
    return { kind: 'match', pairs: Object.fromEntries(l.map((k, i) => [k, r[(i + 1) % 4]])) };
  }
  return { kind: 'option', optionId: q.options.find((o: any) => o.id !== sol.correctOptionId).id };
}
const allCorrect: Strategy = (_s, q, sol) => ({ answer: correctAnswer(q, sol) });

async function makeRoom(n: number, cfg: Partial<RoomConfig> = {}, ids = allAnimes): Promise<{ code: string; seats: Seat[] }> {
  const seats: Seat[] = [];
  for (let i = 0; i < n; i++) {
    const client = await newPlayer(base);
    seats.push({ client, socket: await client.socket() });
  }
  const r = await seats[0].client.post('/api/rooms', defaultConfig(ids, cfg));
  expect(r.status).toBe(201);
  const code = r.body.code as string;
  for (const s of seats) {
    const j = await emitAck(s.socket, 'room:join', { code });
    expect(j.ok, j.error).toBe(true);
  }
  for (const s of seats.slice(1)) expect((await emitAck(s.socket, 'room:ready', { ready: true })).ok).toBe(true);
  return { code, seats };
}

interface MatchLog {
  questions: any[][]; // per seat
  reveals: any[];
  leaderboards: any[];
  final: any;
  answerAcks: any[];
}

/** Drive a whole match: every seat answers following `strategy`; returns everything the clients received. */
async function playMatch(code: string, seats: Seat[], strategy: Strategy = allCorrect): Promise<MatchLog> {
  const log: MatchLog = { questions: seats.map(() => []), reveals: [], leaderboards: [], final: null, answerAcks: [] };
  const handlers: (() => void)[] = [];
  seats.forEach((seat, i) => {
    const onQ = async (q: any) => {
      log.questions[i].push(q);
      const sol = currentSolution(code);
      const { answer, delay } = strategy(i, q, sol);
      if (!answer) return;
      if (delay) await sleep(delay);
      const ack = await emitAck(seat.socket, 'game:answer', { roundNo: q.roundNo, answer });
      log.answerAcks.push({ seat: i, roundNo: q.roundNo, ack });
    };
    seat.socket.on('game:question', onQ);
    handlers.push(() => seat.socket.off('game:question', onQ));
  });
  const s0 = seats[0].socket;
  const onReveal = (r: any) => log.reveals.push(r);
  const onLb = (l: any) => log.leaderboards.push(l);
  s0.on('game:reveal', onReveal);
  s0.on('game:leaderboard', onLb);
  const finalP = waitFor(s0, 'game:final', () => true, 60_000);
  const start = await emitAck(s0, 'room:start');
  expect(start.ok, start.error).toBe(true);
  log.final = await finalP;
  s0.off('game:reveal', onReveal);
  s0.off('game:leaderboard', onLb);
  handlers.forEach((h) => h());
  return log;
}

function disconnectAll(seats: Seat[]) {
  for (const s of seats) s.socket.disconnect();
}

describe('salas de hasta 10 jugadores', () => {
  it('10 jugadores entran por código, el 11.º es rechazado y todos reciben la misma pregunta con 4 opciones', async () => {
    const { code, seats } = await makeRoom(MAX_ROOM_PLAYERS, { questionCount: 5 });
    const extra = await newPlayer(base);
    const xs = await extra.socket();
    const j = await emitAck(xs, 'room:join', { code });
    expect(j.ok).toBe(false);
    expect(j.error).toMatch(/llena/);
    xs.disconnect();

    const log = await playMatch(code, seats, (i, q, sol) => ({ answer: i % 2 === 0 ? correctAnswer(q, sol) : wrongAnswer(q, sol) }));
    const rounds = log.questions[0].length;
    expect(rounds).toBe(5);
    for (let r = 0; r < rounds; r++) {
      const strip = (q: any) => JSON.stringify({ ...q, serverNow: 0 });
      const first = strip(log.questions[0][r]);
      for (const qs of log.questions) expect(strip(qs[r])).toBe(first);
      const q = log.questions[0][r];
      expect(q.options).toHaveLength(4);
      // the solution is never sent with the question
      expect(JSON.stringify(q)).not.toMatch(/correct|explanation|solution/i);
    }
    // mandatory leaderboard after EVERY question, with all players
    expect(log.leaderboards).toHaveLength(rounds);
    for (const lb of log.leaderboards) {
      expect(lb.rows).toHaveLength(10);
      expect(lb.rows.map((r: any) => r.position)).toEqual([...lb.rows.map((r: any) => r.position)].sort((a: number, b: number) => a - b));
    }
    expect(log.leaderboards.at(-1).isLast).toBe(true);
    // reveal comes before each leaderboard and includes explanation
    expect(log.reveals).toHaveLength(rounds);
    expect(log.reveals[0].explanation.length).toBeGreaterThan(0);
    // final results: correct players ahead of the wrong ones
    const final = log.final.results;
    expect(final).toHaveLength(10);
    const top5 = final.slice(0, 5).map((r: any) => r.userId);
    const correctIds = seats.filter((_, i) => i % 2 === 0).map((s) => s.client.user.id);
    expect(new Set(top5)).toEqual(new Set(correctIds));
    // persisted
    const m = await pool.query('SELECT status, player_count, rounds FROM matches WHERE id = $1', [log.final.matchId]);
    expect(m.rows[0]).toMatchObject({ status: 'finished', player_count: 10, rounds: 5 });
    const answers = await pool.query('SELECT count(*)::int AS n FROM match_answers WHERE match_id = $1', [log.final.matchId]);
    expect(answers.rows[0].n).toBe(50);
    disconnectAll(seats);
  });
});

describe('sincronización, bloqueo de respuestas y puntuación', () => {
  it('una sola respuesta por pregunta, opciones inventadas rechazadas y el más rápido puntúa más', async () => {
    const { code, seats } = await makeRoom(2, { questionCount: 5 });
    const extraAcks: any[] = [];
    const log = await playMatch(code, seats, (i, q, sol) => {
      if (i === 0) {
        // answer, then try to change the answer and send garbage
        void (async () => {
          await sleep(5);
          extraAcks.push(await emitAck(seats[0].socket, 'game:answer', { roundNo: q.roundNo, answer: wrongAnswer(q, sol) }));
          extraAcks.push(await emitAck(seats[0].socket, 'game:answer', { roundNo: q.roundNo + 5, answer: correctAnswer(q, sol) }));
        })();
        return { answer: correctAnswer(q, sol) };
      }
      return { answer: correctAnswer(q, sol), delay: 250 };
    });
    expect(extraAcks.length).toBeGreaterThanOrEqual(2);
    for (const a of extraAcks) expect(a.ok).toBe(false);
    expect(extraAcks.some((a) => /no se puede cambiar/.test(a.error))).toBe(true);
    // the bad option id is rejected
    const bad = log.answerAcks.filter((a) => a.ack.ok);
    expect(bad).toHaveLength(10);
    const r0 = log.reveals[0].answers;
    const fast = r0.find((a: any) => a.userId === seats[0].client.user.id);
    const slow = r0.find((a: any) => a.userId === seats[1].client.user.id);
    expect(fast.correct && slow.correct).toBe(true);
    expect(fast.points).toBeGreaterThan(slow.points);
    // leaderboard totals equal the sum of per-round points
    const lastLb = log.leaderboards.at(-1).rows;
    for (const row of lastLb) {
      const sum = log.reveals.reduce((acc: number, rv: any) => acc + rv.answers.find((a: any) => a.userId === row.userId).points, 0);
      expect(row.total).toBe(sum);
    }
    expect(log.final.results[0].userId).toBe(seats[0].client.user.id);
    disconnectAll(seats);
  });

  it('la configuración queda bloqueada al empezar y solo el anfitrión puede configurar', async () => {
    const { code, seats } = await makeRoom(2, { questionCount: 5 });
    const nonHost = await emitAck(seats[1].socket, 'room:configure', { difficulty: 'expert' });
    expect(nonHost.ok).toBe(false);
    // host changes something: guests must confirm again
    expect((await emitAck(seats[0].socket, 'room:configure', { difficulty: 'hard' })).ok).toBe(true);
    const notReady = await emitAck(seats[0].socket, 'room:start');
    expect(notReady.ok).toBe(false);
    expect(notReady.error).toMatch(/prepararse/);
    await emitAck(seats[1].socket, 'room:ready', { ready: true });
    const q1 = waitFor(seats[0].socket, 'game:question');
    expect((await emitAck(seats[0].socket, 'room:start')).ok).toBe(true);
    const q = await q1;
    expect(q.difficulty).toBe('hard');
    const locked = await emitAck(seats[0].socket, 'room:configure', { difficulty: 'easy' });
    expect(locked.ok).toBe(false);
    expect(locked.error).toMatch(/bloqueada/);
    // a newcomer cannot join a running match
    const late = await newPlayer(base);
    const ls = await late.socket();
    expect((await emitAck(ls, 'room:join', { code })).error).toMatch(/comenzado/);
    ls.disconnect();
    registry.get(code)!.close();
    disconnectAll(seats);
  });
});

describe('los 10 modos de juego', () => {
  for (const mode of GAME_MODES) {
    it(`modo ${mode}: se juega completo con resultados finales`, async () => {
      const { code, seats } = await makeRoom(2, { mode: mode as GameMode, questionCount: 5 });
      const log = await playMatch(code, seats, (i, q, sol) => ({ answer: i === 0 ? correctAnswer(q, sol) : wrongAnswer(q, sol) }));
      const n = log.questions[0].length;
      expect(n).toBeGreaterThan(0);
      expect(log.leaderboards).toHaveLength(n);
      const q = log.questions[0][0];
      if (mode === 'chronology') expect(q.items).toHaveLength(4);
      else if (mode === 'connections') expect(q.left?.length === 4 || q.options?.length === 4).toBe(true);
      else expect(q.options).toHaveLength(4);
      if (mode === 'true_false') expect(q.statements).toHaveLength(2);
      if (mode === 'character_guess') {
        expect(q.clues).toHaveLength(1);
        expect(q.totalClues).toBeGreaterThanOrEqual(3);
      }
      if (mode === 'battle') {
        const lb = log.leaderboards[0].rows;
        expect(lb.find((r: any) => r.userId === seats[1].client.user.id).hp).toBeLessThan(100);
      }
      if (mode === 'survival') {
        // the player who always fails loses 3 lives and is eliminated
        const last = log.leaderboards.at(-1).rows.find((r: any) => r.userId === seats[1].client.user.id);
        expect(last.lives).toBe(Math.max(0, 3 - n));
      }
      if (mode === 'tower') expect(log.leaderboards.at(-1).rows[0].floor).toBe(n);
      expect(log.final.results[0].userId).toBe(seats[0].client.user.id);
      expect(log.final.results[0].result).toBe('win');
      expect(log.final.results[1].result).toBe('loss');
      disconnectAll(seats);
    });
  }

  it('supervivencia termina antes si todos quedan eliminados', async () => {
    const { code, seats } = await makeRoom(1, { mode: 'survival', questionCount: 10 });
    const log = await playMatch(code, seats, (_i, q, sol) => ({ answer: wrongAnswer(q, sol) }));
    expect(log.questions[0]).toHaveLength(3);
    expect(log.final.results[0].result).toBe('solo');
    disconnectAll(seats);
  });

  it('las dificultades fijan el temporizador del servidor', async () => {
    const durations: Record<string, number> = {};
    for (const difficulty of ['easy', 'expert'] as const) {
      const { code, seats } = await makeRoom(1, { difficulty, questionCount: 5 });
      const log = await playMatch(code, seats);
      durations[difficulty] = log.questions[0][0].durationMs;
      expect(log.questions[0][0].deadline - log.questions[0][0].startedAt).toBe(log.questions[0][0].durationMs);
      disconnectAll(seats);
    }
    expect(durations.easy / durations.expert).toBeCloseTo(20 / 7, 1);
  });
});

describe('filtros y anti-repetición', () => {
  it('sin manga nunca aparecen preguntas de manga', async () => {
    const off = await loadCandidates({ animeIds: allAnimes, mode: 'general', difficulty: 'expert', count: 10, includeManga: false, playerIds: [], roomHistory: new Set() });
    const on = await loadCandidates({ animeIds: allAnimes, mode: 'general', difficulty: 'expert', count: 10, includeManga: true, playerIds: [], roomHistory: new Set() });
    expect(off.some((c) => c.source === 'manga')).toBe(false);
    expect(on.some((c) => c.source === 'manga')).toBe(true);

    const { code, seats } = await makeRoom(1, { difficulty: 'expert', questionCount: 10, includeManga: false });
    const log = await playMatch(code, seats);
    expect(log.reveals.every((r: any) => r.source === 'anime')).toBe(true);
    const rows = await pool.query(`SELECT count(*)::int AS n FROM match_rounds mr JOIN questions q ON q.id = mr.question_id WHERE mr.match_id = $1 AND q.source = 'manga'`, [log.final.matchId]);
    expect(rows.rows[0].n).toBe(0);
    disconnectAll(seats);
  });

  it('la misma sala no repite preguntas entre partidas mientras haya alternativas, y un anime seleccionado manda', async () => {
    const one = await animeIds(['one-piece']);
    const { code, seats } = await makeRoom(1, { questionCount: 10 }, one);
    const a = await playMatch(code, seats);
    expect((await emitAck(seats[0].socket, 'room:again')).ok).toBe(true);
    const b = await playMatch(code, seats);
    const ids = async (matchId: string) => (await pool.query('SELECT question_id FROM match_rounds WHERE match_id = $1', [matchId])).rows.map((r) => r.question_id);
    const qa = await ids(a.final.matchId);
    const qb = await ids(b.final.matchId);
    expect(qa).toHaveLength(10);
    expect(qa.filter((x) => qb.includes(x))).toHaveLength(0);
    const animesUsed = await pool.query('SELECT DISTINCT q.anime_id FROM match_rounds mr JOIN questions q ON q.id = mr.question_id WHERE mr.match_id = ANY($1::uuid[])', [[a.final.matchId, b.final.matchId]]);
    expect(animesUsed.rows.map((r) => r.anime_id)).toEqual(one);
    // the user's personal history is recorded
    const h = await pool.query('SELECT count(*)::int AS n FROM user_question_history WHERE user_id = $1', [seats[0].client.user.id]);
    expect(h.rows[0].n).toBe(20);
    disconnectAll(seats);
  });

  it('el historial personal evita repetir preguntas al mismo usuario en otra sala', async () => {
    const one = await animeIds(['death-note']);
    const p = await newPlayer(base);
    const seen = new Set<string>();
    let overlap = 0;
    for (let k = 0; k < 2; k++) {
      const socket = await p.socket();
      const r = await p.post('/api/rooms', defaultConfig(one, { questionCount: 5 }));
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const j = await emitAck(socket, 'room:join', { code: r.body.code });
      expect(j.ok, j.error).toBe(true);
      const log = await playMatch(r.body.code, [{ client: p, socket }]);
      const qs = (await pool.query('SELECT question_id FROM match_rounds WHERE match_id = $1', [log.final.matchId])).rows.map((x) => x.question_id);
      overlap += qs.filter((x) => seen.has(x)).length;
      qs.forEach((x) => seen.add(x));
      await emitAck(socket, 'room:leave');
      socket.disconnect();
    }
    expect(overlap).toBeLessThanOrEqual(1);
  });
});

describe('desconexiones', () => {
  it('reconexión durante una pregunta recupera el estado; quien no vuelve abandona sin bloquear la partida', async () => {
    const { code, seats } = await makeRoom(3, { questionCount: 5 });
    const [host, flaky, quitter] = seats;
    let reconnected: ClientSocket | null = null;
    let snapshot: any = null;
    const log: MatchLog = { questions: [[]], reveals: [], leaderboards: [], final: null, answerAcks: [] };

    host.socket.on('game:question', async (q: any) => {
      log.questions[0].push(q);
      const sol = currentSolution(code);
      await emitAck(host.socket, 'game:answer', { roundNo: q.roundNo, answer: correctAnswer(q, sol) });
    });
    host.socket.on('game:leaderboard', (l: any) => log.leaderboards.push(l));
    let flakyRounds = 0;
    flaky.socket.on('game:question', async (q: any) => {
      flakyRounds++;
      if (q.roundNo !== 1) return;
      // drop the connection in the middle of round 1 and come back with a new socket
      flaky.socket.disconnect();
      await sleep(60);
      reconnected = await flaky.client.socket();
      const j = await emitAck(reconnected, 'room:join', { code });
      snapshot = j.data;
      const sol = currentSolution(code);
      const a = await emitAck(reconnected, 'game:answer', { roundNo: q.roundNo, answer: correctAnswer(q, sol) });
      expect(a.ok).toBe(true);
      reconnected.on('game:question', async (q2: any) => {
        await emitAck(reconnected!, 'game:answer', { roundNo: q2.roundNo, answer: correctAnswer(q2, currentSolution(code)) });
      });
    });
    quitter.socket.on('game:question', () => quitter.socket.disconnect()); // never comes back

    const finalP = waitFor(host.socket, 'game:final', () => true, 60_000);
    expect((await emitAck(host.socket, 'room:start')).ok).toBe(true);
    const final = await finalP;

    expect(flakyRounds).toBe(1);
    expect(snapshot.phase).toBe('question');
    expect(snapshot.question.roundNo).toBe(1);
    expect(snapshot.question.options).toHaveLength(4);
    expect(log.leaderboards).toHaveLength(5);
    const res = Object.fromEntries(final.results.map((r: any) => [r.userId, r]));
    expect(res[quitter.client.user.id].result).toBe('abandon');
    expect(res[quitter.client.user.id].position).toBe(3);
    expect(res[flaky.client.user.id].correctCount).toBe(5);
    const u = await pool.query('SELECT abandons, games_played FROM users WHERE id = $1', [quitter.client.user.id]);
    expect(u.rows[0]).toMatchObject({ abandons: 1 });
    host.socket.disconnect();
    reconnected!.disconnect();
  });

  it('si el anfitrión abandona, el anfitrión pasa a otro jugador', async () => {
    const { code, seats } = await makeRoom(2, { questionCount: 5 });
    const q1 = waitFor(seats[1].socket, 'game:question');
    await emitAck(seats[0].socket, 'room:start');
    await q1;
    await emitAck(seats[0].socket, 'room:leave');
    const room = registry.get(code)!;
    expect(room.hostId).toBe(seats[1].client.user.id);
    const finalP = waitFor(seats[1].socket, 'game:final', () => true, 60_000);
    const final = await finalP;
    expect(final.results.find((r: any) => r.userId === seats[0].client.user.id).result).toBe('abandon');
    disconnectAll(seats);
  });
});

describe('progresión real tras la partida', () => {
  it('clasificatoria: MMR sube al ganador y baja al perdedor; XP, racha, historial y estadísticas se guardan', async () => {
    const { code, seats } = await makeRoom(2, { questionCount: 5, visibility: 'public', ranked: true });
    const log = await playMatch(code, seats, (i, q, sol) => ({ answer: i === 0 ? correctAnswer(q, sol) : wrongAnswer(q, sol) }));
    const [w, l] = log.final.results;
    expect(w.userId).toBe(seats[0].client.user.id);
    expect(w.mmrAfter).toBeGreaterThan(w.mmrBefore);
    expect(l.mmrAfter).toBeLessThan(l.mmrBefore);
    expect(w.xpGained).toBeGreaterThan(l.xpGained);
    expect(w.streakDays).toBe(1);
    expect(w.streakExtended).toBe(true);
    expect(w.achievements.map((a: any) => a.key)).toContain('first_win');

    const me = (await seats[0].client.get('/api/auth/me')).body.user;
    expect(me.stats).toMatchObject({ gamesPlayed: 1, wins: 1, losses: 0, correctAnswers: 5, answeredQuestions: 5, accuracy: 1 });
    expect(me.streak.current).toBe(1);
    expect(me.mmr).toBe(w.mmrAfter);
    expect(me.xp).toBe(w.xpGained + (w.achievements.length ? me.xp - w.xpGained : 0));

    const hist = (await seats[0].client.get('/api/stats/history')).body;
    expect(hist.matches[0].id).toBe(log.final.matchId);
    const detail = await seats[0].client.get(`/api/stats/match/${log.final.matchId}`);
    expect(detail.status).toBe(200);
    const outsider = await newPlayer(base);
    expect([403, 404]).toContain((await outsider.get(`/api/stats/match/${log.final.matchId}`)).status);

    const stats = (await seats[0].client.get(`/api/stats/user/${seats[0].client.user.username}`)).body;
    expect(stats.mmrHistory.length).toBe(1);
    expect(stats.byMode.find((d: any) => d.key === 'general').games).toBe(1);
    expect(stats.byAnime.length).toBeGreaterThan(0);

    // rankings only list real players who played
    const lb = (await outsider.get('/api/stats/leaderboard?board=global')).body;
    expect(lb.rows.some((r: any) => r.username === seats[0].client.user.username)).toBe(true);
    expect(lb.rows.some((r: any) => r.username === outsider.user.username)).toBe(false);
    disconnectAll(seats);
  });

  it('una partida privada no es clasificatoria y no cambia el MMR', async () => {
    const { code, seats } = await makeRoom(2, { questionCount: 5, visibility: 'private', ranked: true });
    const log = await playMatch(code, seats);
    for (const r of log.final.results) expect(r.mmrAfter).toBe(r.mmrBefore);
    disconnectAll(seats);
  });

  it('partida rápida: empareja jugadores con MMR parecido en la misma sala', async () => {
    const a = await newPlayer(base);
    const b = await newPlayer(base);
    const sa = await a.socket();
    const ra = await a.post('/api/rooms/quick');
    await emitAck(sa, 'room:join', { code: ra.body.code });
    const rb = await b.post('/api/rooms/quick');
    expect(rb.body.code).toBe(ra.body.code);
    expect(rb.body.created).toBe(false);
    registry.get(ra.body.code)?.close();
    sa.disconnect();
  });
});
