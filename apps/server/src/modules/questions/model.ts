import { z } from 'zod';
import { DIFFICULTIES, GAME_MODES, MODE_INFO, type GameMode, type QuestionType } from '@animearena/shared';
import { normalizeText } from '../../lib/text.js';

export interface QuestionRow {
  id: string;
  type: QuestionType;
  prompt: string;
  options: { id: string; text: string }[] | null;
  correct_option_id: string | null;
  payload: any;
  explanation: string;
  anime_id: string;
  category: string;
  difficulty: (typeof DIFFICULTIES)[number];
  modes: string[];
  source: 'anime' | 'manga';
  arc: string | null;
  season: string | null;
  episode: string | null;
  chapter: string | null;
  verification_source: string;
  fact_key: string | null;
  times_used: number;
  last_used_at: Date | null;
}

const text = (max: number) => z.string().trim().min(1).max(max);

/** Input format shared by seed files, the admin panel and the AI generator. */
export const QuestionInputSchema = z
  .object({
    type: z.enum(['mcq', 'tf', 'order', 'match']),
    prompt: text(400),
    /** mcq: the correct answer */
    answer: text(120).optional(),
    /** mcq: exactly three distractors */
    distractors: z.array(text(120)).length(3).optional(),
    clues: z.array(text(200)).min(2).max(5).optional(),
    /** tf */
    isTrue: z.boolean().optional(),
    /** order: four items in the correct order */
    items: z.array(text(160)).length(4).optional(),
    /** match: four pairs */
    pairs: z.array(z.object({ left: text(80), right: text(80) })).length(4).optional(),
    explanation: text(500),
    category: text(40),
    difficulty: z.enum(DIFFICULTIES),
    source: z.enum(['anime', 'manga']).default('anime'),
    arc: z.string().trim().max(120).optional().nullable(),
    season: z.string().trim().max(40).optional().nullable(),
    episode: z.string().trim().max(40).optional().nullable(),
    chapter: z.string().trim().max(40).optional().nullable(),
    verificationSource: z.string().trim().max(300).default(''),
    factKey: z.string().trim().max(120).optional().nullable(),
    characters: z.array(z.string().max(80)).max(6).optional(),
    modes: z.array(z.enum(GAME_MODES)).optional(),
  })
  .superRefine((q, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (q.type === 'mcq') {
      if (!q.answer || !q.distractors) return issue('mcq necesita answer y 3 distractors');
      const all = [q.answer, ...q.distractors].map(normalizeText);
      if (new Set(all).size !== 4) issue('Las cuatro opciones deben ser distintas');
      if (all.some((x) => !x)) issue('Opción vacía');
      if (q.category === 'character_clues' && (!q.clues || q.clues.length < 3)) issue('character_clues necesita al menos 3 pistas');
    }
    if (q.type === 'tf' && typeof q.isTrue !== 'boolean') issue('tf necesita isTrue');
    if (q.type === 'order') {
      if (!q.items) return issue('order necesita 4 items');
      if (new Set(q.items.map(normalizeText)).size !== 4) issue('Los elementos a ordenar deben ser distintos');
    }
    if (q.type === 'match') {
      if (!q.pairs) return issue('match necesita 4 parejas');
      if (new Set(q.pairs.map((p) => normalizeText(p.left))).size !== 4) issue('Elementos izquierdos repetidos');
      if (new Set(q.pairs.map((p) => normalizeText(p.right))).size !== 4) issue('Elementos derechos repetidos');
    }
  });
export type QuestionInput = z.infer<typeof QuestionInputSchema>;

const CLUELESS_EXCLUDED = new Set(['which_anime', 'character_clues']);

/** Which modes can use a question (stored in questions.modes). */
export function compatibleModes(type: QuestionType, category: string): GameMode[] {
  const out: GameMode[] = [];
  for (const m of GAME_MODES) {
    const info = MODE_INFO[m];
    if (!info.types.includes(type)) continue;
    if (type === 'mcq') {
      if (info.categories.length) {
        if (!info.categories.includes(category)) continue;
      } else if (CLUELESS_EXCLUDED.has(category)) continue;
    }
    out.push(m);
  }
  return out;
}
