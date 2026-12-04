import { levelFromXp, rankFromMmr, type FinalPlayerResult, type GameMode, type RoomConfig, GAME_MODES } from '@animearena/shared';
import { q, tx, type Queryable } from '../../lib/db.js';
import { localDay, now } from '../../lib/time.js';
import { ACHIEVEMENTS } from '../progression/catalog.js';
import { evaluateUnlocks } from '../progression/cosmetics.js';
import { applyDailyActivity, computeMmrChanges, computeXp } from '../progression/formulas.js';
import type { PlayerState } from './modes.js';

export interface RoundLogEntry {
  roundNo: number;
  animeIds: string[];
  category: string;
  results: Map<string, { correct: boolean; answered: boolean }>;
}

export interface FinalizeInput {
  matchId: string;
  config: RoomConfig;
  roundsPlayed: number;
  players: { userId: string; state: PlayerState; abandoned: boolean; position: number }[];
  roundLog: RoundLogEntry[];
  /** base data for the results payload */
  publicInfo: Map<string, { username: string; avatarUrl: string | null; frame: string | null }>;
}

function isValidParticipation(p: FinalizeInput['players'][number], rounds: number) {
  if (p.abandoned) return false;
  return p.state.eliminated || p.state.responses >= Math.max(1, Math.ceil(rounds / 2));
}

async function upsertDim(db: Queryable, userId: string, dimension: string, key: string, d: { games?: number; wins?: number; answered?: number; correct?: number; points?: number; score?: number }) {
  await db.query(
    `INSERT INTO user_dimension_stats(user_id, dimension, key, games, wins, answered, correct, points, best_score)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (user_id, dimension, key) DO UPDATE SET
       games = user_dimension_stats.games + EXCLUDED.games,
       wins = user_dimension_stats.wins + EXCLUDED.wins,
       answered = user_dimension_stats.answered + EXCLUDED.answered,
       correct = user_dimension_stats.correct + EXCLUDED.correct,
       points = user_dimension_stats.points + EXCLUDED.points,
       best_score = GREATEST(user_dimension_stats.best_score, EXCLUDED.best_score)`,
    [userId, dimension, key, d.games ?? 0, d.wins ?? 0, d.answered ?? 0, d.correct ?? 0, d.points ?? 0, d.score ?? 0],
  );
}

/**
 * Persist the end of a match in one transaction: results, stats, XP/level, MMR, daily streak,
 * achievements and unlocks. Returns the per-player results shown on the final screen.
 */
export async function finalizeMatch(input: FinalizeInput): Promise<FinalPlayerResult[]> {
  const { config, players, roundsPlayed } = input;
  const humans = players.length;
  const multiplayer = humans > 1;
  const ranked = config.ranked && multiplayer;

  return tx(async (db) => {
    const users = new Map(
      (await q('SELECT * FROM users WHERE id = ANY($1::uuid[]) FOR UPDATE', [players.map((p) => p.userId)], db)).map((u) => [u.id, u]),
    );

    // ---- MMR ----
    let mmrDelta: Record<string, number> = {};
    if (ranked) {
      mmrDelta = computeMmrChanges(
        players.map((p) => {
          const u = users.get(p.userId);
          return { id: p.userId, mmr: u.mmr, rankedGames: u.ranked_games, position: p.position };
        }),
      );
    }

    const topPosition = Math.min(...players.filter((p) => !p.abandoned).map((p) => p.position), Infinity);
    const topCount = players.filter((p) => !p.abandoned && p.position === topPosition).length;

    const results: FinalPlayerResult[] = [];
    const modeKeysPlayed = new Map<string, Set<string>>();
    for (const p of players) {
      modeKeysPlayed.set(
        p.userId,
        new Set((await q(`SELECT key FROM user_dimension_stats WHERE user_id = $1 AND dimension = 'mode' AND games > 0`, [p.userId], db)).map((r) => r.key)),
      );
    }

    for (const p of players) {
      const u = users.get(p.userId);
      const s = p.state;
      const valid = isValidParticipation(p, roundsPlayed);
      let result: FinalPlayerResult['result'];
      if (p.abandoned) result = 'abandon';
      else if (!multiplayer) result = 'loss'; // placeholder, stored as 'solo'
      else if (p.position === topPosition) result = topCount > 1 ? 'draw' : 'win';
      else result = 'loss';
      const dbResult = !multiplayer && !p.abandoned ? 'solo' : result;
      const won = result === 'win' && multiplayer;

      // ---- streak (timezone of the account, server clock) ----
      const today = localDay(u.timezone, now());
      const streakBefore = { lastActiveDay: u.last_active_day, current: u.current_streak, best: u.best_streak };
      const streak = valid ? applyDailyActivity(streakBefore, today) : { ...streakBefore, extended: false, reset: false };

      // ---- XP ----
      let xp = computeXp({
        difficulty: config.difficulty,
        correct: s.correctCount,
        answered: s.responses,
        rounds: roundsPlayed,
        position: p.position,
        players: humans,
        won,
        valid,
      });

      // ---- achievements ----
      const owned = new Set((await q('SELECT achievement_key FROM user_achievements WHERE user_id = $1', [p.userId], db)).map((r) => r.achievement_key));
      const newWins = u.wins + (won ? 1 : 0);
      const earned: string[] = [];
      const check = (key: string, cond: boolean) => {
        if (cond && !owned.has(key)) earned.push(key);
      };
      if (valid) {
        const modes = modeKeysPlayed.get(p.userId)!;
        modes.add(config.mode);
        check('first_game', true);
        check('first_win', won);
        check('wins_10', newWins >= 10);
        check('wins_50', newWins >= 50);
        check('perfect_game', roundsPlayed >= 5 && s.correctCount === roundsPlayed);
        check('answer_streak_10', s.bestStreak >= 10);
        check('streak_7', streak.best >= 7);
        check('streak_30', streak.best >= 30);
        check('all_modes', GAME_MODES.every((m) => modes.has(m)));
        check('expert_win', won && config.difficulty === 'expert');
        check('full_room', humans >= 10);
        check('survivor', config.mode === 'survival' && s.lives === 3 && roundsPlayed >= 5);
        check('tower_10', config.mode === 'tower' && s.maxFloor >= 10);
        check('battle_last', config.mode === 'battle' && won && !s.eliminated);
        check('speedster', s.fastestCorrectMs != null && s.fastestCorrectMs < 1500);
      }
      for (const key of earned) {
        await db.query('INSERT INTO user_achievements(user_id, achievement_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [p.userId, key]);
        xp += ACHIEVEMENTS.find((a) => a.key === key)?.xp ?? 0;
      }

      const levelBefore = levelFromXp(u.xp).level;
      const newXp = u.xp + xp;
      const levelAfterV = levelFromXp(newXp).level;
      const mmrBefore = u.mmr;
      const mmrAfter = ranked ? Math.max(0, u.mmr + (mmrDelta[p.userId] ?? 0)) : u.mmr;

      const avgMs = s.responses ? Math.round(s.totalMs / s.responses) : null;
      await db.query(
        `UPDATE users SET
           xp = $2, level = $3, mmr = $4, peak_mmr = GREATEST(peak_mmr, $4), ranked_games = ranked_games + $5,
           games_played = games_played + 1,
           wins = wins + $6, losses = losses + $7, draws = draws + $8, abandons = abandons + $9,
           total_score = total_score + $10, best_score = GREATEST(best_score, $10),
           best_position = CASE WHEN $11::int IS NULL THEN best_position ELSE LEAST(COALESCE(best_position, $11::int), $11::int) END,
           correct_answers = correct_answers + $12, answered_questions = answered_questions + $13, responses = responses + $14,
           total_answer_ms = total_answer_ms + $15, best_answer_streak = GREATEST(best_answer_streak, $16),
           current_streak = $17, best_streak = $18, last_active_day = $19, updated_at = now()
         WHERE id = $1`,
        [
          p.userId, newXp, levelAfterV, mmrAfter, ranked ? 1 : 0,
          won ? 1 : 0, result === 'loss' && multiplayer ? 1 : p.abandoned ? 1 : 0, result === 'draw' ? 1 : 0, p.abandoned ? 1 : 0,
          s.score, multiplayer && !p.abandoned ? p.position : null,
          s.correctCount, s.roundsPlayed, s.responses, s.totalMs, s.bestStreak,
          streak.current, streak.best, streak.lastActiveDay,
        ],
      );
      if (valid) {
        await db.query(
          `INSERT INTO daily_activity(user_id, day, games) VALUES ($1,$2,1) ON CONFLICT (user_id, day) DO UPDATE SET games = daily_activity.games + 1`,
          [p.userId, today],
        );
      }
      if (ranked) {
        await db.query('INSERT INTO mmr_history(user_id, match_id, mmr_before, mmr_after) VALUES ($1,$2,$3,$4)', [p.userId, input.matchId, mmrBefore, mmrAfter]);
      }
      await db.query(
        `UPDATE match_players SET final_position = $3, score = $4, correct = $5, answered = $6, avg_ms = $7, best_streak = $8,
           abandoned = $9, result = $10, mmr_before = $11, mmr_after = $12, xp_gained = $13, valid = $14
         WHERE match_id = $1 AND user_id = $2`,
        [input.matchId, p.userId, p.position, s.score, s.correctCount, s.responses, avgMs, s.bestStreak, p.abandoned, dbResult, mmrBefore, mmrAfter, xp, valid],
      );

      // ---- per-dimension stats ----
      const winInc = won ? 1 : 0;
      await upsertDim(db, p.userId, 'mode', config.mode, { games: 1, wins: winInc, answered: s.roundsPlayed, correct: s.correctCount, points: s.score, score: s.score });
      await upsertDim(db, p.userId, 'difficulty', config.difficulty, { games: 1, wins: winInc, answered: s.roundsPlayed, correct: s.correctCount, points: s.score, score: s.score });
      const perAnime = new Map<string, { answered: number; correct: number }>();
      const perCat = new Map<string, { answered: number; correct: number }>();
      for (const r of input.roundLog) {
        const res = r.results.get(p.userId);
        if (!res) continue;
        for (const a of r.animeIds) {
          const x = perAnime.get(a) ?? { answered: 0, correct: 0 };
          x.answered++;
          if (res.correct) x.correct++;
          perAnime.set(a, x);
        }
        const c = perCat.get(r.category) ?? { answered: 0, correct: 0 };
        c.answered++;
        if (res.correct) c.correct++;
        perCat.set(r.category, c);
      }
      for (const animeId of config.animeIds) {
        const x = perAnime.get(animeId) ?? { answered: 0, correct: 0 };
        await upsertDim(db, p.userId, 'anime', animeId, { games: 1, wins: winInc, answered: x.answered, correct: x.correct, points: Math.round(s.score / config.animeIds.length) });
      }
      for (const [cat, x] of perCat) await upsertDim(db, p.userId, 'category', cat, { answered: x.answered, correct: x.correct });

      const unlocked = await evaluateUnlocks(p.userId, db);
      const info = input.publicInfo.get(p.userId)!;
      results.push({
        userId: p.userId,
        username: info.username,
        avatarUrl: info.avatarUrl,
        frame: info.frame,
        rank: rankFromMmr(mmrAfter),
        position: p.position,
        previousPosition: p.position,
        points: s.last.points,
        total: s.score,
        correct: s.last.correct,
        partial: s.last.partial,
        answered: s.last.answered,
        ms: s.last.ms,
        streak: s.streak,
        lives: config.mode === 'survival' ? s.lives : undefined,
        hp: config.mode === 'battle' ? s.hp : undefined,
        floor: config.mode === 'tower' ? s.floor : undefined,
        eliminated: s.eliminated,
        connected: true,
        abandoned: p.abandoned,
        accuracy: s.roundsPlayed ? s.correctCount / s.roundsPlayed : 0,
        correctCount: s.correctCount,
        answeredCount: s.responses,
        avgMs,
        result: dbResult as FinalPlayerResult['result'],
        xpGained: xp,
        levelBefore,
        levelAfter: levelAfterV,
        mmrBefore,
        mmrAfter,
        rankBefore: rankFromMmr(mmrBefore),
        rankAfter: rankFromMmr(mmrAfter),
        streakDays: streak.current,
        streakExtended: streak.extended,
        achievements: earned.map((k) => ({ key: k, name: ACHIEVEMENTS.find((a) => a.key === k)!.name })),
        unlocked: unlocked.map((u) => ({ kind: u.kind, name: u.name })),
      });
    }

    await db.query(`UPDATE matches SET status = 'finished', ended_at = now(), rounds = $2 WHERE id = $1`, [input.matchId, roundsPlayed]);
    return results.sort((a, b) => a.position - b.position);
  });
}

export type { GameMode };
