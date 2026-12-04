import { DIFFICULTIES, type Difficulty, type GameMode, type QuestionType } from '@animearena/shared';
import { q } from '../../lib/db.js';
import { randFloat } from '../../lib/crypto.js';
import { jaccard } from '../../lib/text.js';
import type { QuestionRow } from './model.js';

export interface SelectParams {
  animeIds: string[];
  mode: GameMode;
  difficulty: Difficulty;
  count: number;
  includeManga: boolean;
  playerIds: string[];
  /** questions already used in this room (all previous matches) */
  roomHistory: Set<string>;
}

export interface Slot {
  difficulty: Difficulty;
  type: QuestionType;
}

export interface Candidate extends QuestionRow {
  seen_by: number; // how many players in the room have ever seen it
  seen_recent: number; // how many saw it in the cooldown window
}

export const COOLDOWN_DAYS = 14;

/** Difficulty plan: tower and survival escalate every 25 % of the match; other modes keep the chosen level. */
export function difficultyPlan(mode: GameMode, base: Difficulty, count: number): Difficulty[] {
  const b = DIFFICULTIES.indexOf(base);
  if (mode !== 'tower' && mode !== 'survival') return Array.from({ length: count }, () => base);
  const chunk = Math.max(1, Math.ceil(count / 4));
  return Array.from({ length: count }, (_, i) => DIFFICULTIES[Math.min(3, b + Math.floor(i / chunk))]);
}

/** Connections alternates match rounds and mcq selection rounds; T/F needs two statements per round. */
export function slotPlan(mode: GameMode, base: Difficulty, count: number): Slot[] {
  const diffs = difficultyPlan(mode, base, count);
  return diffs.map((d, i) => {
    let type: QuestionType = 'mcq';
    if (mode === 'chronology') type = 'order';
    else if (mode === 'true_false') type = 'tf';
    else if (mode === 'connections') type = i % 2 === 0 ? 'match' : 'mcq';
    return { difficulty: d, type };
  });
}

export async function loadCandidates(p: SelectParams): Promise<Candidate[]> {
  return q<Candidate>(
    `SELECT qn.*,
            COALESCE(h.seen_by, 0)::int AS seen_by,
            COALESCE(h.seen_recent, 0)::int AS seen_recent
       FROM questions qn
       LEFT JOIN (
         SELECT question_id, count(*) AS seen_by,
                count(*) FILTER (WHERE last_seen_at > now() - interval '${COOLDOWN_DAYS} days') AS seen_recent
           FROM user_question_history WHERE user_id = ANY($4::uuid[]) GROUP BY question_id
       ) h ON h.question_id = qn.id
      WHERE qn.status = 'approved'
        AND qn.anime_id = ANY($1::uuid[])
        AND $2 = ANY(qn.modes)
        AND ($3::boolean OR qn.source = 'anime')`,
    [p.animeIds, p.mode, p.includeManga, p.playerIds],
  );
}

const DIFF_DISTANCE_WEIGHT = [1, 0.05, 0.004, 0.001];

export function candidateWeight(c: Candidate, slot: Slot, ctx: { players: number; roomHistory: Set<string>; animeCounts: Map<string, number>; chosen: Candidate[] }) {
  if (c.type !== slot.type) return 0;
  let w = DIFF_DISTANCE_WEIGHT[Math.abs(DIFFICULTIES.indexOf(c.difficulty) - DIFFICULTIES.indexOf(slot.difficulty))];
  // 1. room history: strongly avoided (only used when the pool is exhausted)
  if (ctx.roomHistory.has(c.id)) w *= 0.0005;
  // 2 + 6. per-user history with cooldown
  if (c.seen_recent > 0) w *= 0.05 ** Math.min(2, c.seen_recent);
  else if (c.seen_by > 0) w *= 0.4;
  // 8. prefer questions nobody in the room has seen
  if (c.seen_by === 0) w *= 3;
  // 3. global usage: less used first
  w *= 1 / (1 + c.times_used / 20);
  if (c.last_used_at && Date.now() - new Date(c.last_used_at).getTime() < 3_600_000) w *= 0.5;
  // balance animes
  w *= 1 / (1 + (ctx.animeCounts.get(c.anime_id) ?? 0));
  // 5. avoid the same fact or very similar wording within one match
  for (const o of ctx.chosen) {
    if (c.fact_key && o.fact_key === c.fact_key) return 0;
    if (jaccard(c.prompt, o.prompt) > 0.6) w *= 0.05;
  }
  return w;
}

/** 7. Weighted random choice (roulette wheel with a cryptographic RNG). */
export function weightedPick<T>(items: T[], weights: number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return -1;
  let r = randFloat() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0 && weights[i] > 0) return i;
  }
  return weights.findLastIndex((w) => w > 0);
}

export interface PickedRound {
  slot: Slot;
  question: Candidate;
  extra?: Candidate; // second statement in T/F
}

export function pickRounds(candidates: Candidate[], slots: Slot[], p: Pick<SelectParams, 'playerIds' | 'roomHistory'>): PickedRound[] {
  const remaining = candidates.slice();
  const chosen: Candidate[] = [];
  const animeCounts = new Map<string, number>();
  const rounds: PickedRound[] = [];
  const take = (slot: Slot): Candidate | null => {
    const weights = remaining.map((c) => candidateWeight(c, slot, { players: p.playerIds.length, roomHistory: p.roomHistory, animeCounts, chosen }));
    const idx = weightedPick(remaining, weights);
    if (idx < 0) return null;
    const [c] = remaining.splice(idx, 1);
    chosen.push(c);
    animeCounts.set(c.anime_id, (animeCounts.get(c.anime_id) ?? 0) + 1);
    return c;
  };
  for (const slot of slots) {
    let question = take(slot);
    // connections: fall back to the other type if one pool is exhausted
    if (!question && slot.type === 'match') question = take({ ...slot, type: 'mcq' });
    else if (!question && slot.type === 'mcq' && remaining.some((c) => c.type === 'match')) question = take({ ...slot, type: 'match' });
    if (!question) break;
    const round: PickedRound = { slot: { ...slot, type: question.type }, question };
    if (slot.type === 'tf') {
      const extra = take(slot);
      if (!extra) break;
      round.extra = extra;
    }
    rounds.push(round);
  }
  return rounds;
}

export async function selectRounds(p: SelectParams): Promise<PickedRound[]> {
  const candidates = await loadCandidates(p);
  return pickRounds(candidates, slotPlan(p.mode, p.difficulty, p.count), p);
}

/** How many approved questions exist for a configuration (used by the lobby to warn the host). */
export async function availableCount(animeIds: string[], mode: GameMode, includeManga: boolean): Promise<number> {
  if (!animeIds.length) return 0;
  const [r] = await q(
    `SELECT count(*)::int AS n FROM questions WHERE status = 'approved' AND anime_id = ANY($1::uuid[]) AND $2 = ANY(modes) AND ($3::boolean OR source = 'anime')`,
    [animeIds, mode, includeManga],
  );
  return mode === 'true_false' ? Math.floor(r.n / 2) : r.n;
}
