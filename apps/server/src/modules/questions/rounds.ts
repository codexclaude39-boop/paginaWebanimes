import { QUESTION_CATEGORIES, TF_OPTIONS, type AnswerPayload, type Difficulty, type QuestionType } from '@animearena/shared';
import { randomToken, shuffle } from '../../lib/crypto.js';
import type { PickedRound } from './selector.js';

/** What every player sees (identical for all), minus timing fields. Never contains the solution. */
export interface ShownRound {
  type: QuestionType;
  prompt: string;
  animeId: string;
  category: string;
  difficulty: Difficulty;
  options?: { id: string; text: string }[];
  clues?: string[];
  statements?: string[];
  items?: { id: string; text: string }[];
  left?: { id: string; text: string }[];
  right?: { id: string; text: string }[];
}

export interface Solution {
  correctOptionId?: string;
  correctOrder?: string[];
  correctPairs?: Record<string, string>;
  explanation: string;
  source: 'anime' | 'manga';
  reference: string | null;
}

export interface BuiltRound {
  questionId: string;
  extraQuestionId: string | null;
  shown: ShownRound;
  solution: Solution;
}

const rid = () => randomToken(6);

function reference(q: { arc: string | null; season: string | null; episode: string | null; chapter: string | null }): string | null {
  const parts = [q.arc && `Arco: ${q.arc}`, q.season && `Temporada ${q.season}`, q.episode && `Episodio ${q.episode}`, q.chapter && `Capítulo ${q.chapter}`].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/**
 * Turn a picked question into a round. Option ids are random per round, so neither the id nor the
 * position leaks which option was the correct one in the catalog.
 */
export function buildRound(p: PickedRound): BuiltRound {
  const q = p.question;
  // The round plays at the slot difficulty (the room's choice, or the escalated step in tower/survival):
  // timer and points depend on it, even if the closest available question was catalogued one level away.
  const base = { type: q.type, prompt: q.prompt, animeId: q.anime_id, category: q.category, difficulty: p.slot.difficulty };
  const solBase = { explanation: q.explanation, source: q.source, reference: reference(q) };

  if (q.type === 'mcq') {
    const opts = shuffle(q.options!).map((o) => ({ ...o, newId: rid() }));
    const correct = opts.find((o) => o.id === q.correct_option_id)!;
    return {
      questionId: q.id,
      extraQuestionId: null,
      shown: { ...base, options: opts.map((o) => ({ id: o.newId, text: o.text })), clues: q.payload?.clues ? [...q.payload.clues] : undefined },
      solution: { ...solBase, correctOptionId: correct.newId },
    };
  }

  if (q.type === 'tf') {
    const e = p.extra!;
    const t1 = !!q.payload.is_true;
    const t2 = !!e.payload.is_true;
    const correct = t1 && t2 ? 'both' : t1 ? 'only1' : t2 ? 'only2' : 'none';
    return {
      questionId: q.id,
      extraQuestionId: e.id,
      shown: { ...base, prompt: '¿Cuáles de estas afirmaciones son verdaderas?', category: 'true_false', statements: [q.prompt, e.prompt], options: TF_OPTIONS.map((o) => ({ ...o })) },
      solution: {
        ...solBase,
        correctOptionId: correct,
        explanation: `1) ${t1 ? 'Verdadera' : 'Falsa'}: ${q.explanation}\n2) ${t2 ? 'Verdadera' : 'Falsa'}: ${e.explanation}`,
        source: q.source === 'manga' || e.source === 'manga' ? 'manga' : 'anime',
        reference: [reference(q), reference(e)].filter(Boolean).join(' | ') || null,
      },
    };
  }

  if (q.type === 'order') {
    const items = (q.payload.items as string[]).map((text) => ({ id: rid(), text }));
    let shuffled = shuffle(items);
    for (let i = 0; i < 5 && shuffled.every((s, idx) => s.id === items[idx].id); i++) shuffled = shuffle(items);
    return {
      questionId: q.id,
      extraQuestionId: null,
      shown: { ...base, items: shuffled },
      solution: { ...solBase, correctOrder: items.map((i) => i.id) },
    };
  }

  // match
  const pairs = (q.payload.pairs as { left: string; right: string }[]).map((pr) => ({ l: { id: rid(), text: pr.left }, r: { id: rid(), text: pr.right } }));
  const correctPairs: Record<string, string> = {};
  for (const pr of pairs) correctPairs[pr.l.id] = pr.r.id;
  return {
    questionId: q.id,
    extraQuestionId: null,
    shown: { ...base, left: shuffle(pairs.map((x) => x.l)), right: shuffle(pairs.map((x) => x.r)) },
    solution: { ...solBase, correctPairs },
  };
}

export interface Grade {
  correct: boolean;
  partial: number;
}

/** Validate an answer against the round's shape. Returns null if the payload is malformed. */
export function validateAnswer(shown: ShownRound, a: AnswerPayload): boolean {
  if (shown.type === 'mcq' || shown.type === 'tf') {
    return a.kind === 'option' && !!shown.options?.some((o) => o.id === a.optionId);
  }
  if (shown.type === 'order') {
    if (a.kind !== 'order' || !Array.isArray(a.order) || a.order.length !== 4) return false;
    const ids = new Set(shown.items!.map((i) => i.id));
    return new Set(a.order).size === 4 && a.order.every((id) => ids.has(id));
  }
  if (a.kind !== 'match' || typeof a.pairs !== 'object' || !a.pairs) return false;
  const L = new Set(shown.left!.map((i) => i.id));
  const R = new Set(shown.right!.map((i) => i.id));
  const entries = Object.entries(a.pairs);
  return entries.length === 4 && entries.every(([l, r]) => L.has(l) && R.has(r)) && new Set(entries.map((e) => e[1])).size === 4;
}

export function grade(shown: ShownRound, sol: Solution, a: AnswerPayload | null): Grade {
  if (!a) return { correct: false, partial: 0 };
  if (shown.type === 'mcq' || shown.type === 'tf') {
    const ok = a.kind === 'option' && a.optionId === sol.correctOptionId;
    return { correct: ok, partial: ok ? 1 : 0 };
  }
  if (shown.type === 'order' && a.kind === 'order') {
    const hits = sol.correctOrder!.filter((id, i) => a.order[i] === id).length;
    return { correct: hits === 4, partial: hits / 4 };
  }
  if (shown.type === 'match' && a.kind === 'match') {
    const hits = Object.entries(sol.correctPairs!).filter(([l, r]) => a.pairs[l] === r).length;
    return { correct: hits === 4, partial: hits / 4 };
  }
  return { correct: false, partial: 0 };
}

export const categoryLabel = (c: string) => QUESTION_CATEGORIES[c] ?? c;
