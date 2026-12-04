import { levelFromXp, rankFromMmr, type PublicUser } from '@animearena/shared';
import { one, q, type Queryable, pool } from '../../lib/db.js';
import { localDay } from '../../lib/time.js';
import { now } from '../../lib/time.js';
import { displayedStreak } from '../progression/formulas.js';

const COSMETIC_JOIN = `
  LEFT JOIN cosmetics fr ON fr.key = u.frame_key
  LEFT JOIN cosmetics ti ON ti.key = u.title_key`;

export async function publicUsers(ids: string[], db: Queryable = pool): Promise<Map<string, PublicUser>> {
  if (!ids.length) return new Map();
  const rows = await q(
    `SELECT u.id, u.username, u.avatar_url, u.level, u.mmr, u.frame_key, ti.name AS title_name
       FROM users u ${COSMETIC_JOIN} WHERE u.id = ANY($1::uuid[])`,
    [ids],
    db,
  );
  return new Map(
    rows.map((r) => [
      r.id,
      { id: r.id, username: r.username, avatarUrl: r.avatar_url, frame: r.frame_key, title: r.title_name, level: r.level, rank: rankFromMmr(r.mmr) },
    ]),
  );
}

function streakFor(r: any) {
  const today = localDay(r.timezone, now());
  return { today, ...displayedStreak({ lastActiveDay: r.last_active_day, current: r.current_streak, best: r.best_streak }, today) };
}

function statsBlock(r: any) {
  const played = r.games_played;
  const decided = r.wins + r.losses + r.draws;
  return {
    gamesPlayed: played,
    wins: r.wins,
    losses: r.losses,
    draws: r.draws,
    abandons: r.abandons,
    winRate: decided ? r.wins / decided : 0,
    avgScore: played ? Math.round(r.total_score / played) : 0,
    bestScore: r.best_score,
    bestPosition: r.best_position,
    bestAnswerStreak: r.best_answer_streak,
    accuracy: r.answered_questions ? r.correct_answers / r.answered_questions : 0,
    correctAnswers: r.correct_answers,
    answeredQuestions: r.answered_questions,
    avgAnswerMs: r.responses ? Math.round(r.total_answer_ms / r.responses) : null,
  };
}

export async function getMe(userId: string) {
  const r = await one(
    `SELECT u.*, fr.style AS frame_style, ti.name AS title_name, a.title AS favorite_anime_title
       FROM users u ${COSMETIC_JOIN} LEFT JOIN animes a ON a.id = u.favorite_anime_id WHERE u.id = $1`,
    [userId],
  );
  if (!r) return null;
  const lvl = levelFromXp(r.xp);
  const streak = streakFor(r);
  return {
    id: r.id,
    email: r.email,
    username: r.username,
    role: r.role,
    emailVerified: !!r.email_verified_at,
    timezone: r.timezone,
    timezoneChangedAt: r.timezone_changed_at,
    avatarUrl: r.avatar_url,
    coverUrl: r.cover_url,
    bio: r.bio,
    favoriteAnimeId: r.favorite_anime_id,
    favoriteAnimeTitle: r.favorite_anime_title,
    favoriteCharacter: r.favorite_character,
    frame: r.frame_key,
    frameStyle: r.frame_style,
    title: r.title_name,
    titleKey: r.title_key,
    badges: r.badge_keys,
    xp: r.xp,
    level: lvl.level,
    xpIntoLevel: lvl.intoLevel,
    xpForNext: lvl.needed,
    mmr: r.mmr,
    rank: rankFromMmr(r.mmr),
    peakRank: rankFromMmr(r.peak_mmr),
    rankedGames: r.ranked_games,
    streak: { current: streak.current, best: r.best_streak, doneToday: streak.doneToday, atRisk: streak.atRisk, today: streak.today },
    stats: statsBlock(r),
    createdAt: r.created_at,
  };
}

export async function getProfile(username: string) {
  const r = await one(
    `SELECT u.*, fr.style AS frame_style, ti.name AS title_name, a.title AS favorite_anime_title, a.slug AS favorite_anime_slug
       FROM users u ${COSMETIC_JOIN} LEFT JOIN animes a ON a.id = u.favorite_anime_id
      WHERE u.username = $1 AND u.banned_at IS NULL`,
    [username],
  );
  if (!r) return null;
  const lvl = levelFromXp(r.xp);
  const streak = streakFor(r);
  const badges = await q(
    `SELECT c.key, c.name, c.description, c.style FROM cosmetics c
      WHERE c.kind = 'badge' AND c.key = ANY($1::text[]) ORDER BY c.sort`,
    [r.badge_keys],
  );
  const achievements = await q(
    `SELECT a.key, a.name, a.description, a.icon, ua.unlocked_at FROM user_achievements ua
       JOIN achievements a ON a.key = ua.achievement_key WHERE ua.user_id = $1 ORDER BY ua.unlocked_at DESC`,
    [r.id],
  );
  const favModes = await q(
    `SELECT key, games, wins, correct, answered FROM user_dimension_stats
      WHERE user_id = $1 AND dimension = 'mode' ORDER BY games DESC, wins DESC LIMIT 3`,
    [r.id],
  );
  return {
    id: r.id,
    username: r.username,
    avatarUrl: r.avatar_url,
    coverUrl: r.cover_url,
    bio: r.bio,
    favoriteAnimeTitle: r.favorite_anime_title,
    favoriteAnimeSlug: r.favorite_anime_slug,
    favoriteCharacter: r.favorite_character,
    frame: r.frame_key,
    frameStyle: r.frame_style,
    title: r.title_name,
    badges,
    achievements,
    favoriteModes: favModes,
    level: lvl.level,
    xp: r.xp,
    xpIntoLevel: lvl.intoLevel,
    xpForNext: lvl.needed,
    mmr: r.mmr,
    rank: rankFromMmr(r.mmr),
    peakRank: rankFromMmr(r.peak_mmr),
    rankedGames: r.ranked_games,
    streak: { current: streak.current, best: r.best_streak, doneToday: streak.doneToday },
    stats: statsBlock(r),
    createdAt: r.created_at,
  };
}
