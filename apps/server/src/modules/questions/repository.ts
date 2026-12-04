import { one, pool, q, type Queryable } from '../../lib/db.js';
import { normalizeText, questionFingerprint } from '../../lib/text.js';
import { compatibleModes, QuestionInputSchema, type QuestionInput } from './model.js';

export const SIMILARITY_THRESHOLD = 0.55;

function answerSet(i: QuestionInput): string[] {
  switch (i.type) {
    case 'mcq': return [i.answer!, ...i.distractors!];
    case 'tf': return [String(i.isTrue)];
    case 'order': return i.items!;
    case 'match': return i.pairs!.map((p) => `${p.left}=${p.right}`);
  }
}

export function toDbFields(i: QuestionInput) {
  const fp = questionFingerprint(i.type, i.prompt, answerSet(i));
  let options: { id: string; text: string }[] | null = null;
  let correct: string | null = null;
  let payload: Record<string, unknown> = {};
  if (i.type === 'mcq') {
    options = [i.answer!, ...i.distractors!].map((t, idx) => ({ id: String.fromCharCode(97 + idx), text: t }));
    correct = 'a';
    if (i.clues) payload = { clues: i.clues };
  } else if (i.type === 'tf') payload = { is_true: i.isTrue };
  else if (i.type === 'order') payload = { items: i.items };
  else payload = { pairs: i.pairs };
  const modes = i.modes?.length ? i.modes : compatibleModes(i.type, i.category);
  return { fp, options, correct, payload, modes };
}

/** Near-duplicates (trigram similarity on the normalized prompt) inside the same anime and type. */
export async function findSimilar(animeId: string, type: string, prompt: string, excludeId?: string, db: Queryable = pool) {
  return q(
    `SELECT id, prompt, status, similarity(normalized_text, $1) AS score
       FROM questions
      WHERE anime_id = $2 AND type = $3 AND status <> 'rejected' AND ($4::uuid IS NULL OR id <> $4)
        AND similarity(normalized_text, $1) > $5
      ORDER BY score DESC LIMIT 5`,
    [normalizeText(prompt), animeId, type, excludeId ?? null, SIMILARITY_THRESHOLD],
    db,
  );
}

export type InsertOutcome =
  | { status: 'inserted'; id: string; similar: { id: string; prompt: string; score: number }[] }
  | { status: 'duplicate'; id: string }
  | { status: 'invalid'; error: string };

export async function insertQuestion(
  raw: unknown,
  opts: { animeId: string; origin: 'seed' | 'ai' | 'admin'; status: 'pending' | 'approved'; createdBy?: string | null; aiVerification?: unknown; rejectSimilar?: boolean },
  db: Queryable = pool,
): Promise<InsertOutcome> {
  const parsed = QuestionInputSchema.safeParse(raw);
  if (!parsed.success) return { status: 'invalid', error: parsed.error.issues.map((i) => i.message).join('; ') };
  const i = parsed.data;
  const { fp, options, correct, payload, modes } = toDbFields(i);
  const dup = await one('SELECT id FROM questions WHERE normalized_hash = $1', [fp.hash], db);
  if (dup) return { status: 'duplicate', id: dup.id };
  const similar = await findSimilar(opts.animeId, i.type, i.prompt, undefined, db);
  if (opts.rejectSimilar && similar.length) return { status: 'duplicate', id: similar[0].id };
  const row = await one(
    `INSERT INTO questions(type, prompt, options, correct_option_id, payload, explanation, anime_id, category, difficulty, modes,
       source, arc, season, episode, chapter, verification_source, fact_key, normalized_hash, normalized_text, status, origin,
       ai_verification, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     ON CONFLICT (normalized_hash) DO NOTHING RETURNING id`,
    [
      i.type, i.prompt, options ? JSON.stringify(options) : null, correct, JSON.stringify(payload), i.explanation, opts.animeId,
      i.category, i.difficulty, modes, i.source, i.arc ?? null, i.season ?? null, i.episode ?? null, i.chapter ?? null,
      i.verificationSource, i.factKey ?? null, fp.hash, fp.text, opts.status, opts.origin,
      opts.aiVerification ? JSON.stringify(opts.aiVerification) : null, opts.createdBy ?? null,
    ],
    db,
  );
  if (!row) return { status: 'duplicate', id: (await one('SELECT id FROM questions WHERE normalized_hash = $1', [fp.hash], db))!.id };
  if (i.characters?.length) {
    await db.query(
      `INSERT INTO question_characters(question_id, character_id)
       SELECT $1, id FROM characters WHERE anime_id = $2 AND name = ANY($3::text[]) ON CONFLICT DO NOTHING`,
      [row.id, opts.animeId, i.characters],
    );
  }
  return { status: 'inserted', id: row.id, similar };
}

/** Rebuild a QuestionInput from a stored row (used by the admin editor). */
export function rowToInput(r: any): QuestionInput {
  const base = {
    type: r.type, prompt: r.prompt, explanation: r.explanation, category: r.category, difficulty: r.difficulty, source: r.source,
    arc: r.arc, season: r.season, episode: r.episode, chapter: r.chapter, verificationSource: r.verification_source, factKey: r.fact_key,
    modes: r.modes,
  };
  if (r.type === 'mcq') {
    const correct = r.options.find((o: any) => o.id === r.correct_option_id);
    return { ...base, answer: correct.text, distractors: r.options.filter((o: any) => o.id !== r.correct_option_id).map((o: any) => o.text), clues: r.payload?.clues } as QuestionInput;
  }
  if (r.type === 'tf') return { ...base, isTrue: r.payload.is_true } as QuestionInput;
  if (r.type === 'order') return { ...base, items: r.payload.items } as QuestionInput;
  return { ...base, pairs: r.payload.pairs } as QuestionInput;
}
