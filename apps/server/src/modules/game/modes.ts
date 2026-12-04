import type { Difficulty, GameMode } from '@animearena/shared';
import { computePoints } from '../progression/formulas.js';

export interface PlayerState {
  userId: string;
  score: number;
  streak: number;
  bestStreak: number;
  roundsPlayed: number;
  responses: number;
  correctCount: number;
  totalMs: number;
  fastestCorrectMs: number | null;
  lives: number;
  hp: number;
  floor: number;
  maxFloor: number;
  eliminated: boolean;
  kos: number;
  damageDealt: number;
  damageTaken: number;
  /** last round, for the leaderboard */
  last: { points: number; correct: boolean; partial: number; answered: boolean; ms: number | null; damageTaken: number; damageDealt: number };
}

export function initialState(userId: string, mode: GameMode): PlayerState {
  return {
    userId,
    score: 0,
    streak: 0,
    bestStreak: 0,
    roundsPlayed: 0,
    responses: 0,
    correctCount: 0,
    totalMs: 0,
    fastestCorrectMs: null,
    lives: mode === 'survival' ? 3 : 0,
    hp: mode === 'battle' ? 100 : 0,
    floor: 0,
    maxFloor: 0,
    eliminated: false,
    kos: 0,
    damageDealt: 0,
    damageTaken: 0,
    last: { points: 0, correct: false, partial: 0, answered: false, ms: null, damageTaken: 0, damageDealt: 0 },
  };
}

export interface RoundAnswer {
  userId: string;
  answered: boolean;
  correct: boolean;
  partial: number;
  ms: number | null;
  /** character_guess: clues visible when the player answered */
  cluesSeen: number;
}

export interface RoundContext {
  mode: GameMode;
  difficulty: Difficulty;
  durationMs: number;
  totalClues: number;
}

const CLUE_FACTORS = [1, 0.8, 0.6, 0.45, 0.35];

/**
 * Apply a resolved round to every active player's state. Pure function over the given states.
 * `active` = players who were expected to answer this round (not abandoned, not eliminated).
 */
export function applyRound(states: Map<string, PlayerState>, answers: RoundAnswer[], ctx: RoundContext): void {
  for (const s of states.values()) s.last = { points: 0, correct: false, partial: 0, answered: false, ms: null, damageTaken: 0, damageDealt: 0 };

  const attackDamage = new Map<string, number>();

  for (const a of answers) {
    const s = states.get(a.userId);
    if (!s) continue;
    s.roundsPlayed++;
    if (a.answered) {
      s.responses++;
      s.totalMs += a.ms ?? 0;
    }
    const remaining = a.ms == null ? 0 : Math.max(0, ctx.durationMs - a.ms);
    let modeFactor = 1;
    let streakStep = 0.08;
    let streakCap = 0.4;
    if (ctx.mode === 'character_guess') modeFactor = CLUE_FACTORS[Math.max(0, Math.min(CLUE_FACTORS.length - 1, a.cluesSeen - 1))];
    if (ctx.mode === 'tower') modeFactor = 1 + 0.15 * s.floor;
    if (ctx.mode === 'survival') {
      streakStep = 0.12;
      streakCap = 0.6;
    }
    const points = computePoints({
      correct: a.correct,
      partial: a.partial,
      remainingMs: remaining,
      durationMs: ctx.durationMs,
      difficulty: ctx.difficulty,
      streak: s.streak,
      streakStep,
      streakCap,
      modeFactor,
    });
    s.score += points;
    s.last = { points, correct: a.correct, partial: a.partial, answered: a.answered, ms: a.ms, damageTaken: 0, damageDealt: 0 };
    if (a.correct) {
      s.correctCount++;
      s.streak++;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      if (a.ms != null && (s.fastestCorrectMs == null || a.ms < s.fastestCorrectMs)) s.fastestCorrectMs = a.ms;
    } else {
      s.streak = 0;
    }

    // ---- mode side effects ----
    if (ctx.mode === 'tower') {
      if (a.correct) {
        s.floor++;
        s.maxFloor = Math.max(s.maxFloor, s.floor);
      } else {
        // fall back to the last safe landing (floors 0, 3, 6…); on a landing you keep your floor
        s.floor -= s.floor % 3;
      }
    }
    if (ctx.mode === 'survival' && !a.correct) {
      s.lives = Math.max(0, s.lives - 1);
      if (s.lives === 0) s.eliminated = true;
    }
    if (ctx.mode === 'battle' && a.correct) {
      const speed = ctx.durationMs ? remaining / ctx.durationMs : 0;
      const special = s.streak > 0 && s.streak % 3 === 0;
      attackDamage.set(s.userId, Math.round((10 + 15 * speed) * (special ? 2 : 1)));
    }
  }

  if (ctx.mode === 'battle') resolveBattle(states, answers, attackDamage);
}

function resolveBattle(states: Map<string, PlayerState>, answers: RoundAnswer[], attackDamage: Map<string, number>) {
  const targets = answers.filter((a) => !a.correct).map((a) => states.get(a.userId)!).filter(Boolean);
  const attackers = [...attackDamage.keys()];
  if (!targets.length) return;
  let dmg: number;
  if (!attackers.length) dmg = 10; // nobody hit: fatigue damage keeps the battle moving
  else {
    const avg = [...attackDamage.values()].reduce((x, y) => x + y, 0) / attackers.length;
    dmg = Math.min(50, Math.round(avg * (1 + 0.25 * (attackers.length - 1))));
  }
  let kos = 0;
  for (const t of targets) {
    const before = t.hp;
    t.hp = Math.max(0, t.hp - dmg);
    t.damageTaken += before - t.hp;
    t.last.damageTaken = before - t.hp;
    if (t.hp === 0 && before > 0) {
      t.eliminated = true;
      kos++;
    }
  }
  if (attackers.length) {
    const share = Math.round((dmg * targets.length) / attackers.length);
    const koBonus = kos ? Math.round((300 * kos) / attackers.length) : 0;
    for (const id of attackers) {
      const s = states.get(id)!;
      s.damageDealt += share;
      s.last.damageDealt = share;
      if (koBonus) {
        s.kos += kos / attackers.length;
        s.score += koBonus;
        s.last.points += koBonus;
      }
    }
  }
}

/** Whether the match should end before the last question. */
export function shouldEndEarly(mode: GameMode, states: PlayerState[], startedWith: number): boolean {
  const alive = states.filter((s) => !s.eliminated);
  if (mode === 'survival') return alive.length === 0;
  if (mode === 'battle') return startedWith > 1 ? alive.length <= 1 : alive.length === 0;
  return false;
}

/** End-of-match bonuses (applied once). */
export function applyFinalBonuses(mode: GameMode, states: PlayerState[]): void {
  for (const s of states) {
    if (mode === 'survival' && !s.eliminated) s.score += 500;
    if (mode === 'battle' && !s.eliminated) s.score += 20 * s.hp;
  }
}

/** Ranking: score desc, then correct answers desc, then total answer time asc. Ties share position only on equal score. */
export function rankStates<T extends { score: number; correctCount: number; totalMs: number; userId: string }>(states: T[]): (T & { position: number })[] {
  const sorted = states.slice().sort((a, b) => b.score - a.score || b.correctCount - a.correctCount || a.totalMs - b.totalMs || a.userId.localeCompare(b.userId));
  const out: (T & { position: number })[] = [];
  sorted.forEach((s, i) => {
    const prev = out[i - 1];
    const position = prev && prev.score === s.score && prev.correctCount === s.correctCount ? prev.position : i + 1;
    out.push({ ...s, position });
  });
  return out;
}
