import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { DIFFICULTIES, DIFFICULTY_INFO, type Difficulty } from '@animearena/shared';
import { config } from '../../config.js';
import { one, pool, q } from '../../lib/db.js';
import { logError } from '../../lib/errors.js';
import { insertQuestion } from '../questions/repository.js';
import { QuestionInputSchema } from '../questions/model.js';

/**
 * Background question generation. The AI is never on the critical path of a match: matches always
 * draw from the approved catalog. Generated questions go through
 *   1) schema validation (exactly 4 distinct options, etc.),
 *   2) an independent verification pass by the model,
 *   3) exact / near-duplicate detection,
 *   4) human review in the admin panel (unless AI_AUTO_APPROVE=true).
 */

export interface GenerationSpec {
  type: 'mcq' | 'tf' | 'order' | 'match';
  category: string;
  label: string;
}

export const GENERATION_SPECS: GenerationSpec[] = [
  { type: 'mcq', category: 'character', label: 'preguntas sobre personajes' },
  { type: 'mcq', category: 'plot', label: 'preguntas sobre el argumento' },
  { type: 'mcq', category: 'ability', label: 'preguntas sobre habilidades y poderes' },
  { type: 'mcq', category: 'organization', label: 'preguntas sobre organizaciones y grupos' },
  { type: 'mcq', category: 'place', label: 'preguntas sobre lugares' },
  { type: 'mcq', category: 'relationship', label: 'preguntas sobre relaciones entre personajes' },
  { type: 'mcq', category: 'character_clues', label: 'adivinanzas de personaje con 4 pistas progresivas (de la más difícil a la más fácil)' },
  { type: 'mcq', category: 'quote', label: '"¿Quién dijo eso?": una frase muy breve (máx. 12 palabras) o una paráfrasis, con su contexto; nunca diálogos largos' },
  { type: 'mcq', category: 'connection', label: 'preguntas de conexión (personaje ↔ poder, arma, organización, maestro o familiar)' },
  { type: 'tf', category: 'true_false', label: 'afirmaciones de verdadero/falso (aproximadamente la mitad falsas, con falsedades verosímiles)' },
  { type: 'order', category: 'chronology', label: 'ordenar 4 acontecimientos en orden cronológico de la historia' },
  { type: 'match', category: 'connection', label: 'relacionar 4 parejas (p. ej. personaje ↔ arma)' },
];

const GeneratedItem = z.object({
  prompt: z.string(),
  answer: z.string().nullable(),
  distractors: z.array(z.string()).nullable(),
  clues: z.array(z.string()).nullable(),
  is_true: z.boolean().nullable(),
  items: z.array(z.string()).nullable(),
  pairs: z.array(z.object({ left: z.string(), right: z.string() })).nullable(),
  explanation: z.string(),
  source: z.enum(['anime', 'manga']),
  arc: z.string().nullable(),
  episode: z.string().nullable(),
  chapter: z.string().nullable(),
  verification_source: z.string(),
  characters: z.array(z.string()),
  confidence: z.number(),
});
const GenerationOutput = z.object({ questions: z.array(GeneratedItem) });

const Verdict = z.object({
  verdicts: z.array(
    z.object({
      index: z.number(),
      factually_correct: z.boolean(),
      single_correct_answer: z.boolean(),
      distractors_plausible: z.boolean(),
      source_label_correct: z.boolean(),
      difficulty_matches: z.boolean(),
      confidence: z.number(),
      issues: z.string(),
    }),
  ),
});

let client: Anthropic | null = null;
function anthropic() {
  if (!client) client = new Anthropic();
  return client;
}

const SYSTEM = `Eres un editor experto en anime y manga que redacta preguntas de trivial en español para un juego competitivo.
Reglas innegociables:
- Usa solo hechos canónicos que conozcas con total seguridad y que se puedan verificar en un episodio o capítulo concreto. Si dudas, no incluyas la pregunta: es mejor devolver menos preguntas que una sola incorrecta.
- No inventes personajes, acontecimientos, relaciones, habilidades ni citas.
- Cada pregunta de opción múltiple tiene exactamente una respuesta correcta y tres distractores creíbles del mismo universo y del mismo tipo (personaje con personajes, lugar con lugares...). Nunca dos opciones equivalentes ni repetidas.
- Respeta el nivel de dificultad pedido tanto en el enunciado como en los distractores.
- Etiqueta "source" como "manga" si el hecho no ha sido adaptado al anime; si no, "anime".
- No reproduzcas diálogos extensos protegidos por derechos de autor: como mucho frases muy breves o paráfrasis.
- Las explicaciones son breves (1-2 frases) y señalan dónde se comprueba el hecho.`;

function difficultyGuide(d: Difficulty) {
  return {
    easy: 'Fácil: protagonistas, personajes y hechos muy populares; distractores fáciles de distinguir.',
    normal: 'Normal: personajes secundarios y acontecimientos menos evidentes; distractores parecidos.',
    hard: 'Difícil: detalles específicos, personajes secundarios y terciarios; distractores muy plausibles.',
    expert: 'Experto: detalles extremadamente específicos y poco conocidos; opciones difíciles de distinguir.',
  }[d];
}

function formatInstructions(spec: GenerationSpec) {
  switch (spec.type) {
    case 'mcq':
      return spec.category === 'character_clues'
        ? 'Rellena "prompt" con "¿Quién es este personaje?", "clues" con exactamente 4 pistas (de la más vaga a la más reveladora, sin decir el nombre), "answer" con el personaje y "distractors" con 3 personajes. Deja is_true, items y pairs a null.'
        : 'Rellena "prompt", "answer" y "distractors" (exactamente 3). Deja clues, is_true, items y pairs a null.';
    case 'tf':
      return 'Rellena "prompt" con una afirmación y "is_true". Deja answer, distractors, clues, items y pairs a null. Si es falsa, explica cuál es el dato correcto.';
    case 'order':
      return 'Rellena "prompt" con la instrucción (p. ej. "Ordena estos acontecimientos de ... del primero al último") e "items" con exactamente 4 elementos en el orden correcto. Deja el resto a null.';
    case 'match':
      return 'Rellena "prompt" con la instrucción (p. ej. "Relaciona cada personaje con su arma") y "pairs" con exactamente 4 parejas correctas. Deja el resto a null.';
  }
}

function toInput(item: z.infer<typeof GeneratedItem>, spec: GenerationSpec, difficulty: Difficulty) {
  return {
    type: spec.type,
    prompt: item.prompt,
    answer: item.answer ?? undefined,
    distractors: item.distractors ?? undefined,
    clues: item.clues ?? undefined,
    isTrue: item.is_true ?? undefined,
    items: item.items ?? undefined,
    pairs: item.pairs ?? undefined,
    explanation: item.explanation,
    category: spec.category,
    difficulty,
    source: item.source,
    arc: item.arc,
    episode: item.episode,
    chapter: item.chapter,
    verificationSource: item.verification_source,
    characters: item.characters,
  };
}

async function callParse<T extends z.ZodType>(schema: T, system: string, user: string, effort: 'medium' | 'high') {
  const res = await anthropic().beta.messages.parse({
    model: config.ai.model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort, format: betaZodOutputFormat(schema) },
    system,
    messages: [{ role: 'user', content: user }],
  } as any);
  if (res.stop_reason === 'refusal') throw new Error('El modelo rechazó la petición');
  if (res.stop_reason === 'max_tokens') throw new Error('Respuesta truncada (max_tokens)');
  const parsed = (res as any).parsed_output as z.infer<T> | null;
  if (!parsed) throw new Error('Salida estructurada no válida');
  return { parsed, usage: res.usage };
}

export async function runGenerationJob(jobId: string) {
  const job = await one(`UPDATE ai_generation_jobs SET status = 'running' WHERE id = $1 AND status = 'queued' RETURNING *`, [jobId]);
  if (!job) return;
  const anime = await one('SELECT id, title FROM animes WHERE id = $1', [job.anime_id]);
  const spec = GENERATION_SPECS.find((s) => s.type === job.qtype && s.category === job.category) ?? GENERATION_SPECS[0];
  const difficulty = job.difficulty as Difficulty;
  let inTok = 0;
  let outTok = 0;
  try {
    const characters = await q('SELECT name FROM characters WHERE anime_id = $1 ORDER BY name LIMIT 80', [anime.id]);
    const existing = await q(
      `SELECT prompt FROM questions WHERE anime_id = $1 AND type = $2 AND status <> 'rejected' ORDER BY created_at DESC LIMIT 60`,
      [anime.id, spec.type],
    );
    const user = `Anime: ${anime.title}
Tipo: ${spec.label}
Dificultad: ${DIFFICULTY_INFO[difficulty].label}. ${difficultyGuide(difficulty)}
Contenido exclusivo del manga: ${job.include_manga ? 'permitido (márcalo con source="manga")' : 'NO permitido: solo lo que ha aparecido en el anime'}.
Personajes conocidos en el catálogo (puedes usar otros si son canónicos): ${characters.map((c) => c.name).join(', ') || '—'}
Preguntas que YA existen (no repitas ni reformules estos hechos):
${existing.map((e) => `- ${e.prompt}`).join('\n') || '—'}

Genera hasta ${job.requested} elementos nuevos. ${formatInstructions(spec)}
En "verification_source" indica episodio/capítulo/arco donde se comprueba. En "confidence" tu seguridad de 0 a 1.`;

    const gen = await callParse(GenerationOutput, SYSTEM, user, 'high');
    inTok += gen.usage.input_tokens;
    outTok += gen.usage.output_tokens;
    const kept = gen.parsed.questions
      .filter((c) => c.confidence >= 0.8)
      .filter((c) => job.include_manga || c.source === 'anime')
      .map((c) => ({ input: toInput(c, spec, difficulty), confidence: c.confidence }))
      .filter((c) => QuestionInputSchema.safeParse(c.input).success);
    const candidates = kept.map((k) => k.input);

    let accepted = 0;
    let rejected = gen.parsed.questions.length - candidates.length;
    if (candidates.length) {
      // Independent verification pass
      const verifyPrompt = `Revisa con rigor estas preguntas de trivial sobre "${anime.title}" (dificultad ${DIFFICULTY_INFO[difficulty].label}).
Para cada una comprueba: que el hecho es canónico y correcto, que hay exactamente una respuesta correcta, que los distractores son verosímiles y no equivalentes a la respuesta, que la etiqueta anime/manga es correcta y que la dificultad encaja. Si no puedes confirmar un hecho con seguridad, márcalo como incorrecto.
${JSON.stringify(candidates.map((c, index) => ({ index, ...c })), null, 1)}`;
      const ver = await callParse(Verdict, 'Eres un verificador de datos de anime y manga, escéptico y preciso. Responde en español.', verifyPrompt, 'high');
      inTok += ver.usage.input_tokens;
      outTok += ver.usage.output_tokens;
      for (let i = 0; i < candidates.length; i++) {
        const v = ver.parsed.verdicts.find((x) => x.index === i);
        const pass = !!v && v.factually_correct && v.single_correct_answer && v.distractors_plausible && v.source_label_correct && v.confidence >= 0.85;
        if (!pass) {
          rejected++;
          continue;
        }
        const r = await insertQuestion(candidates[i], {
          animeId: anime.id,
          origin: 'ai',
          status: config.ai.autoApprove ? 'approved' : 'pending',
          aiVerification: { ...v, model: config.ai.model, generationConfidence: kept[i].confidence },
          rejectSimilar: true,
        });
        if (r.status === 'inserted') accepted++;
        else rejected++;
      }
    }
    await pool.query(
      `UPDATE ai_generation_jobs SET status = 'done', generated = $2, accepted = $3, rejected = $4, input_tokens = $5, output_tokens = $6, finished_at = now() WHERE id = $1`,
      [jobId, gen.parsed.questions.length, accepted, rejected, inTok, outTok],
    );
  } catch (e) {
    let message = e instanceof Error ? e.message : String(e);
    if (e instanceof Anthropic.RateLimitError) message = 'Límite de peticiones del proveedor de IA';
    else if (e instanceof Anthropic.AuthenticationError) message = 'Credenciales de IA no válidas';
    else if (e instanceof Anthropic.APIError) message = `Error de la API de IA (${e.status}): ${e.message}`;
    await pool.query(`UPDATE ai_generation_jobs SET status = 'failed', error = $2, input_tokens = $3, output_tokens = $4, finished_at = now() WHERE id = $1`, [jobId, message.slice(0, 1000), inTok, outTok]);
    await logError('ai-generator', e, { jobId });
  }
}

export async function queueJob(p: { animeId: string; type: string; category: string; difficulty: Difficulty; includeManga: boolean; count: number; triggeredBy: string }) {
  const row = await one(
    `INSERT INTO ai_generation_jobs(anime_id, qtype, category, difficulty, include_manga, requested, triggered_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [p.animeId, p.type, p.category, p.difficulty, p.includeManga, p.count, p.triggeredBy],
  );
  return row.id as string;
}

/** Find the thinnest (anime, spec, difficulty) inventory cell and queue a job for it. */
export async function replenishInventory(): Promise<string | null> {
  const running = await one(`SELECT count(*)::int AS n FROM ai_generation_jobs WHERE status IN ('queued','running')`);
  if (running.n > 0) return null;
  const animes = await q('SELECT id FROM animes WHERE active');
  const counts = await q(
    `SELECT anime_id, type, category, difficulty, count(*)::int AS n FROM questions WHERE status IN ('approved','pending') GROUP BY 1,2,3,4`,
  );
  const key = (a: string, t: string, c: string, d: string) => `${a}|${t}|${c}|${d}`;
  const map = new Map(counts.map((r) => [key(r.anime_id, r.type, r.category, r.difficulty), r.n]));
  let best: { anime: string; spec: GenerationSpec; d: Difficulty; n: number } | null = null;
  const perCell = Math.max(2, Math.round(config.ai.targetInventory / 6));
  for (const a of animes)
    for (const spec of GENERATION_SPECS)
      for (const d of DIFFICULTIES) {
        const n = map.get(key(a.id, spec.type, spec.category, d)) ?? 0;
        if (n < perCell && (!best || n < best.n)) best = { anime: a.id, spec, d, n };
      }
  if (!best) return null;
  return queueJob({ animeId: best.anime, type: best.spec.type, category: best.spec.category, difficulty: best.d, includeManga: false, count: config.ai.batchSize, triggeredBy: 'auto' });
}

let timer: NodeJS.Timeout | null = null;
export function startAiWorker() {
  if (!config.ai.enabled) {
    console.log('ℹ️  Generación con IA desactivada (falta ANTHROPIC_API_KEY o AI_ENABLED=false). Se usará solo el catálogo verificado.');
    return;
  }
  const tick = async () => {
    try {
      const queued = await q(`SELECT id FROM ai_generation_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1`);
      const id = queued[0]?.id ?? (await replenishInventory());
      if (id) await runGenerationJob(id);
    } catch (e) {
      await logError('ai-worker', e);
    }
  };
  timer = setInterval(tick, config.ai.intervalMinutes * 60_000);
  setTimeout(tick, 15_000);
  console.log(`🤖 Worker de IA activo (cada ${config.ai.intervalMinutes} min, modelo ${config.ai.model})`);
}
export function stopAiWorker() {
  if (timer) clearInterval(timer);
}
