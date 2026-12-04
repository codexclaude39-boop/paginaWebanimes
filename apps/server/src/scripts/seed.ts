import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, one, type Queryable } from '../lib/db.js';
import { migrate } from './migrate.js';
import { syncCatalog } from '../modules/progression/cosmetics.js';
import { insertQuestion } from '../modules/questions/repository.js';
import { aot, deathNote, dragonBall, naruto, onePiece } from '../seed/animes-a.js';
import { demonSlayer, fmab, hxh, jjk, mha } from '../seed/animes-b.js';
import type { SeedAnime } from '../seed/helpers.js';

export const SEED_ANIMES: SeedAnime[] = [onePiece, naruto, dragonBall, aot, deathNote, fmab, demonSlayer, jjk, mha, hxh];

export interface SeedReport {
  animes: number;
  inserted: number;
  existing: number;
  invalid: { anime: string; prompt: string; error: string }[];
}

/**
 * Idempotent: animes are upserted by slug, characters by (anime, name) and questions are deduplicated by their
 * normalized fingerprint, so running it twice changes nothing. Seed questions are curated by hand and therefore
 * stored as approved; their verification source is the work (and arc) the fact comes from.
 */
export async function seedContent(db: Queryable = pool, log = false): Promise<SeedReport> {
  const report: SeedReport = { animes: 0, inserted: 0, existing: 0, invalid: [] };
  for (const a of SEED_ANIMES) {
    const row = await one<{ id: string }>(
      `INSERT INTO animes(slug, title, description, color, color2, emblem, year_start, studio, genres)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, color = EXCLUDED.color,
         color2 = EXCLUDED.color2, emblem = EXCLUDED.emblem, year_start = EXCLUDED.year_start, studio = EXCLUDED.studio, genres = EXCLUDED.genres
       RETURNING id`,
      [a.slug, a.title, a.description, a.color, a.color2, a.emblem, a.year, a.studio, a.genres],
      db,
    );
    const animeId = row!.id;
    report.animes++;
    for (const name of a.characters) {
      await db.query('INSERT INTO characters(anime_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING', [animeId, name]);
    }
    for (const q of a.questions) {
      const src = q.source === 'manga' ? 'manga' : 'anime';
      const verificationSource = `${a.title} (${src})${q.arc ? `, arco ${q.arc}` : ''}${q.chapter ? `, cap. ${q.chapter}` : ''}`;
      const res = await insertQuestion({ ...q, verificationSource }, { animeId, origin: 'seed', status: 'approved' }, db);
      if (res.status === 'inserted') report.inserted++;
      else if (res.status === 'duplicate') report.existing++;
      else report.invalid.push({ anime: a.slug, prompt: String(q.prompt), error: res.error });
    }
    if (log) console.log(`✔ ${a.title}`);
  }
  return report;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  (async () => {
    await migrate();
    await syncCatalog();
    const r = await seedContent(pool, true);
    console.log(`Animes: ${r.animes} · preguntas nuevas: ${r.inserted} · ya existentes: ${r.existing} · inválidas: ${r.invalid.length}`);
    for (const i of r.invalid) console.warn(`  ✖ [${i.anime}] ${i.prompt}: ${i.error}`);
    await pool.end();
    if (r.invalid.length) process.exit(1);
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
