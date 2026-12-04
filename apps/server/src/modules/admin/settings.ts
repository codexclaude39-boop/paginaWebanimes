import { DIFFICULTY_INFO, type Difficulty } from '@animearena/shared';
import { q, pool } from '../../lib/db.js';

export interface GameSettings {
  timers: Record<Difficulty, number>; // seconds
  revealSeconds: number;
  leaderboardSeconds: number;
}

const DEFAULTS: GameSettings = {
  timers: { easy: DIFFICULTY_INFO.easy.seconds, normal: DIFFICULTY_INFO.normal.seconds, hard: DIFFICULTY_INFO.hard.seconds, expert: DIFFICULTY_INFO.expert.seconds },
  revealSeconds: 4.5,
  leaderboardSeconds: 9,
};

let cache: GameSettings | null = null;

export async function getSettings(): Promise<GameSettings> {
  if (cache) return cache;
  const rows = await q("SELECT value FROM settings WHERE key = 'game'");
  cache = rows[0] ? { ...DEFAULTS, ...rows[0].value, timers: { ...DEFAULTS.timers, ...(rows[0].value.timers ?? {}) } } : DEFAULTS;
  return cache!;
}

export async function saveSettings(s: GameSettings) {
  await pool.query(
    `INSERT INTO settings(key, value, updated_at) VALUES ('game', $1, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(s)],
  );
  cache = null;
  return getSettings();
}

export function invalidateSettings() {
  cache = null;
}
