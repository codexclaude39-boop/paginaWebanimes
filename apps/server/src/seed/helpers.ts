import type { Difficulty } from '@animearena/shared';

export interface SeedOpts {
  c?: string; // category
  arc?: string;
  src?: 'anime' | 'manga';
  ch?: string; // chapter
  ep?: string;
  fk?: string; // fact key (same fact never twice in one match)
  chars?: string[];
}

export type SeedQuestion = Record<string, unknown>;

const base = (d: Difficulty, o: SeedOpts = {}) => ({
  difficulty: d,
  source: o.src ?? 'anime',
  arc: o.arc ?? null,
  chapter: o.ch ?? null,
  episode: o.ep ?? null,
  factKey: o.fk ?? null,
  characters: o.chars,
});

export const mcq = (prompt: string, answer: string, distractors: [string, string, string], explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'mcq', prompt, answer, distractors, explanation, category: o.c ?? 'trivia', ...base(d, o),
});

export const clue = (answer: string, distractors: [string, string, string], clues: string[], explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'mcq', prompt: '¿Quién es este personaje?', answer, distractors, clues, explanation, category: 'character_clues', ...base(d, { chars: [answer], ...o }),
});

export const quote = (prompt: string, answer: string, distractors: [string, string, string], explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'mcq', prompt, answer, distractors, explanation, category: 'quote', ...base(d, { chars: [answer], ...o }),
});

export const which = (prompt: string, answer: string, distractors: [string, string, string], explanation: string, d: Difficulty): SeedQuestion => ({
  type: 'mcq', prompt, answer, distractors, explanation, category: 'which_anime', ...base(d),
});

export const conn = (prompt: string, answer: string, distractors: [string, string, string], explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'mcq', prompt, answer, distractors, explanation, category: 'connection', ...base(d, o),
});

export const tf = (statement: string, isTrue: boolean, explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'tf', prompt: statement, isTrue, explanation, category: 'true_false', ...base(d, o),
});

export const ord = (prompt: string, items: [string, string, string, string], explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'order', prompt, items, explanation, category: 'chronology', ...base(d, o),
});

export const match = (prompt: string, pairs: [string, string][], explanation: string, d: Difficulty, o: SeedOpts = {}): SeedQuestion => ({
  type: 'match', prompt, pairs: pairs.map(([left, right]) => ({ left, right })), explanation, category: 'connection', ...base(d, o),
});

export interface SeedAnime {
  slug: string;
  title: string;
  description: string;
  color: string;
  color2: string;
  emblem: string;
  year: number;
  studio: string;
  genres: string[];
  characters: string[];
  questions: SeedQuestion[];
}
