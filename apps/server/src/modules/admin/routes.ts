import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { DIFFICULTIES, GAME_MODES } from '@animearena/shared';
import { config } from '../../config.js';
import { one, pool, q } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { presence } from '../../lib/presence.js';
import { MAX_UPLOAD_BYTES, storage, storeImage } from '../../lib/storage.js';
import { questionFingerprint } from '../../lib/text.js';
import { requireAdmin } from '../auth/session.js';
import { GENERATION_SPECS, queueJob, runGenerationJob } from '../ai/generator.js';
import { QuestionInputSchema } from '../questions/model.js';
import { findSimilar, insertQuestion, rowToInput, SIMILARITY_THRESHOLD, toDbFields } from '../questions/repository.js';
import { registry } from '../rooms/registry.js';
import { getSettings, saveSettings } from './settings.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

adminRouter.get('/overview', async (_req, res) => {
  const counts = await one(
    `SELECT (SELECT count(*) FROM users)::int AS users,
            (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days')::int AS new_users,
            (SELECT count(*) FROM matches WHERE status = 'finished')::int AS matches,
            (SELECT count(*) FROM matches WHERE status = 'finished' AND ended_at > now() - interval '1 day')::int AS matches_today,
            (SELECT count(*) FROM questions WHERE status = 'approved')::int AS approved,
            (SELECT count(*) FROM questions WHERE status = 'pending')::int AS pending,
            (SELECT count(*) FROM questions WHERE status = 'rejected')::int AS rejected,
            (SELECT count(*) FROM error_logs WHERE created_at > now() - interval '1 day')::int AS errors_today`,
  );
  const perDay = await q(
    `SELECT to_char(date_trunc('day', ended_at), 'YYYY-MM-DD') AS day, count(*)::int AS matches, sum(player_count)::int AS players
       FROM matches WHERE status = 'finished' AND ended_at > now() - interval '14 days' GROUP BY 1 ORDER BY 1`,
  );
  const byMode = await q(`SELECT mode, count(*)::int AS n FROM matches WHERE status = 'finished' GROUP BY mode ORDER BY n DESC`);
  const inventory = await q(
    `SELECT a.title, qn.type, qn.difficulty, count(*)::int AS n FROM questions qn JOIN animes a ON a.id = qn.anime_id
      WHERE qn.status = 'approved' GROUP BY 1,2,3 ORDER BY 1,2,3`,
  );
  const hardest = await q(
    `SELECT id, prompt, times_answered, times_correct FROM questions WHERE times_answered >= 5
      ORDER BY times_correct::float / times_answered ASC LIMIT 5`,
  );
  res.json({
    counts,
    perDay,
    byMode,
    inventory,
    hardest,
    online: presence.onlineCount(),
    activeRooms: registry.all().length,
    playingRooms: registry.all().filter((r) => r.match && r.phase !== 'finished').length,
    ai: { enabled: config.ai.enabled, model: config.ai.model, autoApprove: config.ai.autoApprove },
  });
});

// ---------------- Animes & characters ----------------
const AnimeSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]+$/).max(60),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(600).default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#7c3aed'),
  color2: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0ea5e9'),
  emblem: z.string().max(4).default(''),
  yearStart: z.number().int().min(1950).max(2100).nullable().optional(),
  studio: z.string().max(80).nullable().optional(),
  genres: z.array(z.string().max(30)).max(8).default([]),
  active: z.boolean().default(true),
});

adminRouter.get('/animes', async (_req, res) => {
  res.json({
    animes: await q(
      `SELECT a.*, (SELECT count(*) FROM questions WHERE anime_id = a.id)::int AS questions,
              (SELECT count(*) FROM characters WHERE anime_id = a.id)::int AS characters FROM animes a ORDER BY a.title`,
    ),
  });
});

adminRouter.post('/animes', async (req, res) => {
  const a = AnimeSchema.parse(req.body);
  const row = await one(
    `INSERT INTO animes(slug, title, description, color, color2, emblem, year_start, studio, genres, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [a.slug, a.title, a.description, a.color, a.color2, a.emblem, a.yearStart ?? null, a.studio ?? null, a.genres, a.active],
  ).catch((e) => {
    if (e.code === '23505') throw conflict('Ya existe un anime con ese identificador');
    throw e;
  });
  res.status(201).json({ anime: row });
});

adminRouter.patch('/animes/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const a = AnimeSchema.partial().parse(req.body);
  const map: Record<string, unknown> = {
    slug: a.slug, title: a.title, description: a.description, color: a.color, color2: a.color2, emblem: a.emblem,
    year_start: a.yearStart, studio: a.studio, genres: a.genres, active: a.active,
  };
  const entries = Object.entries(map).filter(([, v]) => v !== undefined);
  if (!entries.length) throw badRequest('Nada que actualizar');
  const row = await one(
    `UPDATE animes SET ${entries.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...entries.map(([, v]) => v)],
  );
  if (!row) throw notFound();
  res.json({ anime: row });
});

adminRouter.get('/animes/:id/characters', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  res.json({
    characters: await q(
      `SELECT c.*, (SELECT count(*) FROM question_characters qc WHERE qc.character_id = c.id)::int AS questions
         FROM characters c WHERE anime_id = $1 ORDER BY name`,
      [id],
    ),
  });
});

const CharacterSchema = z.object({
  name: z.string().trim().min(1).max(80),
  aliases: z.array(z.string().trim().max(80)).max(10).default([]),
  description: z.string().trim().max(400).default(''),
});

adminRouter.post('/animes/:id/characters', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const c = CharacterSchema.parse(req.body);
  const row = await one('INSERT INTO characters(anime_id, name, aliases, description) VALUES ($1,$2,$3,$4) RETURNING *', [id, c.name, c.aliases, c.description]).catch((e) => {
    if (e.code === '23505') throw conflict('Ese personaje ya existe');
    throw e;
  });
  res.status(201).json({ character: row });
});

adminRouter.patch('/characters/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const c = CharacterSchema.partial().parse(req.body);
  const row = await one(
    `UPDATE characters SET name = COALESCE($2, name), aliases = COALESCE($3, aliases), description = COALESCE($4, description) WHERE id = $1 RETURNING *`,
    [id, c.name ?? null, c.aliases ?? null, c.description ?? null],
  );
  if (!row) throw notFound();
  res.json({ character: row });
});

adminRouter.delete('/characters/:id', async (req, res) => {
  await pool.query('DELETE FROM characters WHERE id = $1', [z.string().uuid().parse(req.params.id)]);
  res.json({ ok: true });
});

// ---------------- Questions ----------------
adminRouter.get('/questions', async (req, res) => {
  const f = z
    .object({
      status: z.enum(['pending', 'approved', 'rejected']).optional(),
      animeId: z.string().uuid().optional(),
      type: z.enum(['mcq', 'tf', 'order', 'match']).optional(),
      difficulty: z.enum(DIFFICULTIES).optional(),
      origin: z.enum(['seed', 'ai', 'admin']).optional(),
      source: z.enum(['anime', 'manga']).optional(),
      mode: z.enum(GAME_MODES).optional(),
      search: z.string().max(100).optional(),
      page: z.coerce.number().int().min(0).default(0),
    })
    .parse(req.query);
  const where: string[] = [];
  const vals: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    vals.push(v);
    where.push(sql.replace('?', `$${vals.length}`));
  };
  if (f.status) add('qn.status = ?', f.status);
  if (f.animeId) add('qn.anime_id = ?', f.animeId);
  if (f.type) add('qn.type = ?', f.type);
  if (f.difficulty) add('qn.difficulty = ?', f.difficulty);
  if (f.origin) add('qn.origin = ?', f.origin);
  if (f.source) add('qn.source = ?', f.source);
  if (f.mode) add('? = ANY(qn.modes)', f.mode);
  if (f.search) add('qn.prompt ILIKE ?', `%${f.search.replace(/[%_\\]/g, (c) => '\\' + c)}%`);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await one(`SELECT count(*)::int AS n FROM questions qn ${w}`, vals);
  const rows = await q(
    `SELECT qn.*, a.title AS anime_title FROM questions qn JOIN animes a ON a.id = qn.anime_id ${w}
      ORDER BY qn.created_at DESC LIMIT 30 OFFSET ${f.page * 30}`,
    vals,
  );
  res.json({ total: total.n, questions: rows });
});

adminRouter.get('/questions/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const row = await one('SELECT qn.*, a.title AS anime_title FROM questions qn JOIN animes a ON a.id = qn.anime_id WHERE qn.id = $1', [id]);
  if (!row) throw notFound();
  const similar = await findSimilar(row.anime_id, row.type, row.prompt, row.id);
  const characters = await q('SELECT c.name FROM question_characters qc JOIN characters c ON c.id = qc.character_id WHERE qc.question_id = $1', [id]);
  res.json({ question: row, input: rowToInput(row), similar, characters: characters.map((c) => c.name) });
});

adminRouter.post('/questions', async (req, res) => {
  const body = z.object({ animeId: z.string().uuid(), question: z.unknown() }).parse(req.body);
  const r = await insertQuestion(body.question, { animeId: body.animeId, origin: 'admin', status: 'approved', createdBy: req.user!.id });
  if (r.status === 'invalid') throw badRequest(r.error);
  if (r.status === 'duplicate') throw conflict('Ya existe una pregunta idéntica');
  res.status(201).json(r);
});

adminRouter.put('/questions/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ animeId: z.string().uuid(), question: QuestionInputSchema }).parse(req.body);
  const i = body.question;
  const { fp, options, correct, payload, modes } = toDbFields(i);
  const clash = await one('SELECT id FROM questions WHERE normalized_hash = $1 AND id <> $2', [fp.hash, id]);
  if (clash) throw conflict('Ya existe otra pregunta idéntica');
  const row = await one(
    `UPDATE questions SET type = $2, prompt = $3, options = $4, correct_option_id = $5, payload = $6, explanation = $7, anime_id = $8,
       category = $9, difficulty = $10, modes = $11, source = $12, arc = $13, season = $14, episode = $15, chapter = $16,
       verification_source = $17, fact_key = $18, normalized_hash = $19, normalized_text = $20, updated_at = now()
     WHERE id = $1 RETURNING id`,
    [
      id, i.type, i.prompt, options ? JSON.stringify(options) : null, correct, JSON.stringify(payload), i.explanation, body.animeId,
      i.category, i.difficulty, modes, i.source, i.arc ?? null, i.season ?? null, i.episode ?? null, i.chapter ?? null,
      i.verificationSource, i.factKey ?? null, fp.hash, fp.text,
    ],
  );
  if (!row) throw notFound();
  res.json({ ok: true });
});

adminRouter.post('/questions/:id/status', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const b = z.object({ status: z.enum(['approved', 'rejected', 'pending']), note: z.string().max(500).optional() }).parse(req.body);
  const row = await one('UPDATE questions SET status = $2, review_note = $3, reviewed_by = $4, updated_at = now() WHERE id = $1 RETURNING id', [id, b.status, b.note ?? null, req.user!.id]);
  if (!row) throw notFound();
  res.json({ ok: true });
});

adminRouter.post('/questions/bulk-status', async (req, res) => {
  const b = z.object({ ids: z.array(z.string().uuid()).min(1).max(100), status: z.enum(['approved', 'rejected']) }).parse(req.body);
  const r = await pool.query('UPDATE questions SET status = $2, reviewed_by = $3, updated_at = now() WHERE id = ANY($1::uuid[])', [b.ids, b.status, req.user!.id]);
  res.json({ updated: r.rowCount });
});

adminRouter.delete('/questions/:id', async (req, res) => {
  await pool.query('DELETE FROM questions WHERE id = $1', [z.string().uuid().parse(req.params.id)]);
  res.json({ ok: true });
});

adminRouter.get('/duplicates', async (_req, res) => {
  const rows = await q(
    `SELECT a.id AS a_id, a.prompt AS a_prompt, a.status AS a_status, b.id AS b_id, b.prompt AS b_prompt, b.status AS b_status,
            an.title AS anime_title, similarity(a.normalized_text, b.normalized_text) AS score
       FROM questions a JOIN questions b ON a.anime_id = b.anime_id AND a.type = b.type AND a.id < b.id
       JOIN animes an ON an.id = a.anime_id
      WHERE a.status <> 'rejected' AND b.status <> 'rejected' AND a.normalized_text % b.normalized_text
        AND similarity(a.normalized_text, b.normalized_text) > $1
      ORDER BY score DESC LIMIT 60`,
    [SIMILARITY_THRESHOLD],
  );
  res.json({ pairs: rows });
});

adminRouter.get('/sources', async (_req, res) => {
  res.json({
    sources: await q(
      `SELECT verification_source AS source, count(*)::int AS questions, count(*) FILTER (WHERE status = 'approved')::int AS approved
         FROM questions GROUP BY verification_source ORDER BY questions DESC LIMIT 200`,
    ),
    missing: (await one(`SELECT count(*)::int AS n FROM questions WHERE verification_source = ''`)).n,
  });
});

adminRouter.post('/sources/rename', async (req, res) => {
  const b = z.object({ from: z.string().max(300), to: z.string().trim().min(1).max(300) }).parse(req.body);
  const r = await pool.query('UPDATE questions SET verification_source = $2, updated_at = now() WHERE verification_source = $1', [b.from, b.to]);
  res.json({ updated: r.rowCount });
});

// ---------------- Settings (timers) ----------------
adminRouter.get('/settings', async (_req, res) => res.json({ settings: await getSettings() }));
adminRouter.put('/settings', async (req, res) => {
  const s = z
    .object({
      timers: z.object(Object.fromEntries(DIFFICULTIES.map((d) => [d, z.number().min(3).max(120)])) as Record<(typeof DIFFICULTIES)[number], z.ZodNumber>),
      revealSeconds: z.number().min(1).max(30),
      leaderboardSeconds: z.number().min(2).max(60),
    })
    .parse(req.body);
  res.json({ settings: await saveSettings(s as any) });
});

// ---------------- AI ----------------
adminRouter.get('/ai/jobs', async (_req, res) => {
  res.json({
    enabled: config.ai.enabled,
    specs: GENERATION_SPECS,
    jobs: await q(`SELECT j.*, a.title AS anime_title FROM ai_generation_jobs j LEFT JOIN animes a ON a.id = j.anime_id ORDER BY j.created_at DESC LIMIT 50`),
  });
});

adminRouter.post('/ai/jobs', async (req, res) => {
  if (!config.ai.enabled) throw badRequest('La IA no está configurada (ANTHROPIC_API_KEY)');
  const b = z
    .object({
      animeId: z.string().uuid(),
      spec: z.number().int().min(0).max(GENERATION_SPECS.length - 1),
      difficulty: z.enum(DIFFICULTIES),
      includeManga: z.boolean().default(false),
      count: z.number().int().min(1).max(15).default(6),
    })
    .parse(req.body);
  const spec = GENERATION_SPECS[b.spec];
  const id = await queueJob({ animeId: b.animeId, type: spec.type, category: spec.category, difficulty: b.difficulty, includeManga: b.includeManga, count: b.count, triggeredBy: req.user!.username });
  void runGenerationJob(id);
  res.status(202).json({ id });
});

// ---------------- Users ----------------
adminRouter.get('/users', async (req, res) => {
  const search = z.string().max(60).optional().parse(req.query.search);
  const rows = await q(
    `SELECT id, email, username, role, email_verified_at, banned_at, level, mmr, games_played, wins, created_at FROM users
      ${search ? 'WHERE username ILIKE $1 OR email ILIKE $1' : ''} ORDER BY created_at DESC LIMIT 100`,
    search ? [`%${search.replace(/[%_\\]/g, (c) => '\\' + c)}%`] : [],
  );
  res.json({ users: rows.map((r) => ({ ...r, online: presence.isOnline(r.id) })) });
});

adminRouter.patch('/users/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const b = z.object({ role: z.enum(['user', 'admin']).optional(), banned: z.boolean().optional() }).parse(req.body);
  if (id === req.user!.id && (b.role === 'user' || b.banned)) throw badRequest('No puedes quitarte permisos ni suspenderte a ti mismo');
  if (b.role) await pool.query('UPDATE users SET role = $2 WHERE id = $1', [id, b.role]);
  if (b.banned !== undefined) {
    await pool.query(`UPDATE users SET banned_at = ${b.banned ? 'now()' : 'NULL'} WHERE id = $1`, [id]);
    if (b.banned) await pool.query('DELETE FROM sessions WHERE user_id = $1', [id]);
  }
  res.json({ ok: true });
});

// ---------------- Authorized image gallery ----------------
adminRouter.get('/gallery', async (_req, res) => {
  res.json({ images: await q('SELECT g.*, a.title AS anime_title FROM gallery_images g LEFT JOIN animes a ON a.id = g.anime_id ORDER BY g.created_at DESC') });
});

adminRouter.post('/gallery', upload.single('image'), async (req, res) => {
  const b = z
    .object({
      kind: z.enum(['avatar', 'cover']),
      name: z.string().trim().max(80).default(''),
      license: z.string().trim().min(2, 'Indica la licencia o autorización').max(200),
      attribution: z.string().trim().max(200).default(''),
      animeId: z.string().uuid().optional().or(z.literal('')),
    })
    .parse(req.body);
  if (!req.file) throw badRequest('Falta la imagen');
  const { url } = await storeImage(req.file.buffer, b.kind, 'gallery');
  const row = await one(
    'INSERT INTO gallery_images(kind, url, name, license, attribution, anime_id, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [b.kind, url, b.name, b.license, b.attribution, b.animeId || null, req.user!.id],
  );
  res.status(201).json({ image: row });
});

adminRouter.patch('/gallery/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const b = z.object({ approved: z.boolean() }).parse(req.body);
  await pool.query('UPDATE gallery_images SET approved = $2 WHERE id = $1', [id, b.approved]);
  res.json({ ok: true });
});

adminRouter.delete('/gallery/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const row = await one('DELETE FROM gallery_images WHERE id = $1 RETURNING url', [id]);
  if (row) await storage.remove(row.url);
  res.json({ ok: true });
});

// ---------------- Errors ----------------
adminRouter.get('/errors', async (_req, res) => {
  res.json({ errors: await q('SELECT * FROM error_logs ORDER BY created_at DESC LIMIT 100') });
});
adminRouter.delete('/errors', async (_req, res) => {
  await pool.query('DELETE FROM error_logs');
  res.json({ ok: true });
});

export { questionFingerprint };
