import { DIFFICULTY_INFO, levelFromXp, type Difficulty } from '@animearena/shared';
import { dayDiff } from '../../lib/time.js';

// ---------------- Daily streak ----------------
export interface StreakState {
  lastActiveDay: string | null;
  current: number;
  best: number;
}
export interface StreakResult extends StreakState {
  extended: boolean; // true when today's goal was completed by this game
  reset: boolean;
}

/**
 * Apply a valid game played on `today` (local date in the user's timezone, computed from the server clock).
 * - same day: nothing changes
 * - yesterday: +1
 * - older / never: restart at 1
 * Dates in the past relative to lastActiveDay (clock skew) never decrease or increase the streak.
 */
export function applyDailyActivity(s: StreakState, today: string): StreakResult {
  if (s.lastActiveDay) {
    const diff = dayDiff(s.lastActiveDay, today);
    if (diff <= 0) return { ...s, extended: false, reset: false };
    if (diff === 1) {
      const current = s.current + 1;
      return { lastActiveDay: today, current, best: Math.max(s.best, current), extended: true, reset: false };
    }
    return { lastActiveDay: today, current: 1, best: Math.max(s.best, 1), extended: true, reset: true };
  }
  return { lastActiveDay: today, current: 1, best: Math.max(s.best, 1), extended: true, reset: false };
}

/** Streak shown to the user right now: 0 if a full day was missed. */
export function displayedStreak(s: StreakState, today: string): { current: number; doneToday: boolean; atRisk: boolean } {
  if (!s.lastActiveDay) return { current: 0, doneToday: false, atRisk: false };
  const diff = dayDiff(s.lastActiveDay, today);
  if (diff <= 0) return { current: s.current, doneToday: true, atRisk: false };
  if (diff === 1) return { current: s.current, doneToday: false, atRisk: true };
  return { current: 0, doneToday: false, atRisk: false };
}

// ---------------- MMR (multiplayer Elo) ----------------
export interface EloPlayer {
  id: string;
  mmr: number;
  rankedGames: number;
  /** 1-based final position; ties share the same position */
  position: number;
}

/**
 * Pairwise Elo: each pair of players is a duel decided by final position.
 * ΔR_i = K_i/(N-1) · Σ_j (S_ij − E_ij). Sum of expectations means volume alone never raises MMR.
 */
export function computeMmrChanges(players: EloPlayer[]): Record<string, number> {
  const n = players.length;
  const out: Record<string, number> = {};
  if (n < 2) {
    for (const p of players) out[p.id] = 0;
    return out;
  }
  for (const p of players) {
    const K = p.rankedGames < 10 ? 48 : 32;
    let sum = 0;
    for (const o of players) {
      if (o.id === p.id) continue;
      const expected = 1 / (1 + 10 ** ((o.mmr - p.mmr) / 400));
      const actual = p.position < o.position ? 1 : p.position === o.position ? 0.5 : 0;
      sum += actual - expected;
    }
    out[p.id] = Math.round((K / (n - 1)) * sum);
  }
  return out;
}

// ---------------- XP ----------------
export interface XpInput {
  difficulty: Difficulty;
  correct: number;
  answered: number;
  rounds: number;
  position: number;
  players: number;
  won: boolean;
  valid: boolean;
}
export function computeXp(i: XpInput): number {
  if (!i.valid) return 0;
  const mult = DIFFICULTY_INFO[i.difficulty].mult;
  const participation = 40;
  const knowledge = Math.round(12 * i.correct * mult);
  // Placement bonus only makes sense with opponents
  const placement = i.players > 1 ? Math.round(40 * ((i.players - i.position) / (i.players - 1))) : 0;
  const win = i.won && i.players > 1 ? 60 : 0;
  return participation + knowledge + placement + win;
}

export function levelAfter(xp: number) {
  return levelFromXp(xp).level;
}

// ---------------- Points per answer ----------------
export interface PointsInput {
  correct: boolean;
  /** fraction 0..1 for partial modes (order/match). 1 for a full correct answer. */
  partial?: number;
  remainingMs: number;
  durationMs: number;
  difficulty: Difficulty;
  /** consecutive correct answers BEFORE this one */
  streak: number;
  streakStep?: number;
  streakCap?: number;
  modeFactor?: number;
  speedBonus?: boolean;
}

export const BASE_POINTS = 600;
export const SPEED_POINTS = 200;

/**
 * points = (base + speed) × (1 + streakBonus) × modeFactor
 * The speed component is capped at 25 % of a perfect answer so knowledge always matters more than reflexes.
 */
export function computePoints(i: PointsInput): number {
  const partial = i.partial ?? (i.correct ? 1 : 0);
  if (partial <= 0) return 0;
  const mult = DIFFICULTY_INFO[i.difficulty].mult;
  const frac = Math.max(0, Math.min(1, i.remainingMs / i.durationMs));
  const base = BASE_POINTS * mult * partial;
  const speed = i.correct && i.speedBonus !== false ? SPEED_POINTS * mult * frac ** 1.5 : 0;
  const streakBonus = i.correct ? Math.min(i.streakCap ?? 0.4, i.streak * (i.streakStep ?? 0.08)) : 0;
  return Math.round((base + speed) * (1 + streakBonus) * (i.modeFactor ?? 1));
}
