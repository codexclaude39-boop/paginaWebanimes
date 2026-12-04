import { Router } from 'express';
import { z } from 'zod';
import { DIFFICULTIES, GAME_MODES, QUESTION_CATEGORIES, rankFromMmr } from '@animearena/shared';
import { one, q } from '../../lib/db.js';
import { notFound } from '../../lib/errors.js';
import { requireAuth } from '../auth/session.js';
import { addDays, localDay, now } from '../../lib/time.js';

export const statsRouter = Router();
export const animesRouter = Router();

// ---------------- Animes (public, spoiler-free) ----------------
animesRouter.get('/', async (_req, res) => {
  const rows = await q(
    `SELECT a.id, a.slug, a.title, a.description, a.color, a.color2, a.emblem, a.cover_url, a.year_start, a.studio, a.genres,
            count(qn.id) FILTER (WHERE qn.status = 'approved')::int AS questions,
            count(qn.id) FILTER (WHERE qn.status = 'approved' AND qn.source = 'manga')::int AS manga_questions
       FROM animes a LEFT JOIN questions qn ON qn.anime_id = a.id
      WHERE a.active GROUP BY a.id ORDER BY a.title`,
  );
  res.json({ animes: rows });
});

// ---------------- Personal stats ----------------
async function userIdByName(username: string) {
  const u = await one('SELECT id FROM users WHERE username = $1', [username]);
  if (!u) throw notFound('Jugador no encontrado');
  return u.id as string;
}

statsRouter.get('/user/:username', async (req, res) => {
  const uid = await userIdByName(req.params.username);
  const dims = await q(
    `SELECT d.dimension, d.key, d.games, d.wins, d.answered, d.correct, d.points, d.best_score, a.title AS anime_title
       FROM user_dimension_stats d LEFT JOIN animes a ON d.dimension = 'anime' AND a.id::text = d.key
      WHERE d.user_id = $1`,
    [uid],
  );
  const mmr = await q(`SELECT mmr_after AS mmr, created_at FROM mmr_history WHERE user_id = $1 ORDER BY created_at ASC LIMIT 200`, [uid]);
  const scores = await q(
    `SELECT mp.score, mp.final_position, m.ended_at, m.mode FROM match_players mp JOIN matches m ON m.id = mp.match_id
      WHERE mp.user_id = $1 AND m.status = 'finished' ORDER BY m.ended_at DESC LIMIT 30`,
    [uid],
  );
  const pick = (dim: string) => dims.filter((d) => d.dimension === dim);
  res.json({
    byMode: GAME_MODES.map((m) => pick('mode').find((d) => d.key === m) ?? { key: m, games: 0, wins: 0, answered: 0, correct: 0, points: 0, best_score: 0 }),
    byDifficulty: DIFFICULTIES.map((m) => pick('difficulty').find((d) => d.key === m) ?? { key: m, games: 0, wins: 0, answered: 0, correct: 0, points: 0, best_score: 0 }),
    byAnime: pick('anime').sort((a, b) => b.answered - a.answered),
    byCategory: pick('category').map((d) => ({ ...d, label: QUESTION_CATEGORIES[d.key] ?? d.key })).sort((a, b) => b.answered - a.answered),
    mmrHistory: mmr.map((r) => ({ mmr: r.mmr, at: r.created_at, rank: rankFromMmr(r.mmr).label })),
    scoreHistory: scores.reverse(),
  });
});

statsRouter.get('/activity/:username', async (req, res) => {
  const u = await one('SELECT id, timezone FROM users WHERE username = $1', [req.params.username]);
  if (!u) throw notFound('Jugador no encontrado');
  const today = localDay(u.timezone, now());
  const from = addDays(today, -125);
  const rows = await q(`SELECT day, games FROM daily_activity WHERE user_id = $1 AND day >= $2 ORDER BY day`, [u.id, from]);
  res.json({ today, from, days: rows });
});

// ---------------- History ----------------
statsRouter.get('/history', requireAuth, async (req, res) => {
  const page = z.coerce.number().int().min(0).max(1000).default(0).parse(req.query.page ?? 0);
  const rows = await q(
    `SELECT m.id, m.mode, m.difficulty, m.ranked, m.include_manga, m.player_count, m.rounds, m.ended_at, m.config,
            mp.final_position, mp.score, mp.correct, mp.answered, mp.result, mp.mmr_before, mp.mmr_after, mp.xp_gained,
            (SELECT json_agg(json_build_object('username', u.username, 'avatarUrl', u.avatar_url, 'position', o.final_position, 'score', o.score) ORDER BY o.final_position)
               FROM match_players o JOIN users u ON u.id = o.user_id WHERE o.match_id = m.id) AS players
       FROM match_players mp JOIN matches m ON m.id = mp.match_id
      WHERE mp.user_id = $1 AND m.status = 'finished'
      ORDER BY m.ended_at DESC LIMIT 20 OFFSET $2`,
    [req.user!.id, page * 20],
  );
  const animeIds = [...new Set(rows.flatMap((r) => r.config.animeIds as string[]))];
  const titles = Object.fromEntries((await q('SELECT id, title FROM animes WHERE id = ANY($1::uuid[])', [animeIds])).map((a) => [a.id, a.title]));
  res.json({ matches: rows.map((r) => ({ ...r, animeTitles: (r.config.animeIds as string[]).map((id) => titles[id]).filter(Boolean), config: undefined })) });
});

/** Match detail: questions, my answers and the correct solution (only for participants, after the match). */
statsRouter.get('/match/:id', requireAuth, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const mine = await one('SELECT 1 FROM match_players WHERE match_id = $1 AND user_id = $2', [id, req.user!.id]);
  const match = await one(`SELECT id, mode, difficulty, ranked, include_manga, player_count, rounds, started_at, ended_at, status, config FROM matches WHERE id = $1`, [id]);
  if (!match || !mine || match.status !== 'finished') throw notFound('Partida no encontrada');
  const players = await q(
    `SELECT u.username, u.avatar_url, mp.final_position, mp.score, mp.correct, mp.answered, mp.avg_ms, mp.result, mp.abandoned, mp.mmr_before, mp.mmr_after, mp.xp_gained
       FROM match_players mp JOIN users u ON u.id = mp.user_id WHERE mp.match_id = $1 ORDER BY mp.final_position`,
    [id],
  );
  const rounds = await q(
    `SELECT r.round_no, r.shown, r.solution, a.answer, a.correct, a.partial, a.points, a.ms,
            (SELECT count(*) FILTER (WHERE x.correct)::int FROM match_answers x WHERE x.match_id = r.match_id AND x.round_no = r.round_no) AS correct_count,
            (SELECT count(*)::int FROM match_answers x WHERE x.match_id = r.match_id AND x.round_no = r.round_no) AS answer_count
       FROM match_rounds r LEFT JOIN match_answers a ON a.match_id = r.match_id AND a.round_no = r.round_no AND a.user_id = $2
      WHERE r.match_id = $1 AND r.round_no <= $3 ORDER BY r.round_no`,
    [id, req.user!.id, match.rounds],
  );
  res.json({ match, players, rounds });
});

// ---------------- Leaderboards ----------------
statsRouter.get('/leaderboard', async (req, res) => {
  const p = z
    .object({
      board: z.enum(['global', 'weekly', 'monthly', 'mode', 'anime', 'difficulty', 'wins', 'streak']).default('global'),
      key: z.string().max(60).optional(),
    })
    .parse(req.query);
  const limit = 50;
  let rows: any[] = [];
  const base = `u.id, u.username, u.avatar_url, u.frame_key, u.level, u.mmr`;
  switch (p.board) {
    case 'global':
      rows = await q(`SELECT ${base}, u.mmr AS value, u.wins, u.games_played FROM users u WHERE u.banned_at IS NULL AND u.ranked_games > 0 ORDER BY u.mmr DESC, u.wins DESC LIMIT ${limit}`);
      break;
    case 'wins':
      rows = await q(`SELECT ${base}, u.wins AS value, u.games_played FROM users u WHERE u.banned_at IS NULL AND u.wins > 0 ORDER BY u.wins DESC, u.mmr DESC LIMIT ${limit}`);
      break;
    case 'streak':
      rows = await q(`SELECT ${base}, u.best_streak AS value, u.current_streak FROM users u WHERE u.banned_at IS NULL AND u.best_streak > 0 ORDER BY u.best_streak DESC, u.current_streak DESC LIMIT ${limit}`);
      break;
    case 'weekly':
    case 'monthly': {
      const interval = p.board === 'weekly' ? `date_trunc('week', now())` : `date_trunc('month', now())`;
      rows = await q(
        `SELECT ${base}, sum(mp.score)::int AS value, count(*) FILTER (WHERE mp.result = 'win')::int AS wins, count(*)::int AS games_played
           FROM match_players mp JOIN matches m ON m.id = mp.match_id JOIN users u ON u.id = mp.user_id
          WHERE m.status = 'finished' AND m.ended_at >= ${interval} AND u.banned_at IS NULL AND NOT mp.abandoned
          GROUP BY u.id ORDER BY value DESC LIMIT ${limit}`,
      );
      break;
    }
    case 'mode':
    case 'anime':
    case 'difficulty': {
      const key = p.key ?? (p.board === 'mode' ? 'general' : p.board === 'difficulty' ? 'normal' : '');
      // Ranking metric: points accumulated in that dimension (wins and accuracy as tie-breakers)
      rows = await q(
        `SELECT ${base}, d.points AS value, d.wins, d.games AS games_played,
                CASE WHEN d.answered > 0 THEN d.correct::float / d.answered ELSE 0 END AS accuracy
           FROM user_dimension_stats d JOIN users u ON u.id = d.user_id
          WHERE d.dimension = $1 AND d.key = $2 AND d.games > 0 AND u.banned_at IS NULL
          ORDER BY d.points DESC, d.wins DESC LIMIT ${limit}`,
        [p.board, key],
      );
      break;
    }
  }
  res.json({
    board: p.board,
    key: p.key ?? null,
    rows: rows.map((r, i) => ({
      position: i + 1,
      id: r.id,
      username: r.username,
      avatarUrl: r.avatar_url,
      frame: r.frame_key,
      level: r.level,
      rank: rankFromMmr(r.mmr),
      value: Number(r.value),
      wins: r.wins ?? null,
      games: r.games_played ?? null,
      accuracy: r.accuracy ?? null,
      currentStreak: r.current_streak ?? null,
    })),
  });
});

statsRouter.get('/overview', async (_req, res) => {
  const r = await one(
    `SELECT (SELECT count(*) FROM users)::int AS users,
            (SELECT count(*) FROM matches WHERE status = 'finished')::int AS matches,
            (SELECT count(*) FROM questions WHERE status = 'approved')::int AS questions,
            (SELECT count(*) FROM animes WHERE active)::int AS animes`,
  );
  res.json(r);
});
