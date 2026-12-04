import { RANK_TIERS } from '@animearena/shared';
import { pool, q, type Queryable } from '../../lib/db.js';
import { ACHIEVEMENTS, COSMETICS } from './catalog.js';

/** Upsert catalog definitions into the database (idempotent; run at startup and seed). */
export async function syncCatalog(db: Queryable = pool) {
  for (const c of COSMETICS) {
    await db.query(
      `INSERT INTO cosmetics(kind, key, name, description, asset_url, style, unlock_rule, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (key) DO UPDATE SET kind = EXCLUDED.kind, name = EXCLUDED.name, description = EXCLUDED.description,
         asset_url = EXCLUDED.asset_url, style = EXCLUDED.style, unlock_rule = EXCLUDED.unlock_rule, sort = EXCLUDED.sort`,
      [c.kind, c.key, c.name, c.description, (c.style?.url as string) ?? null, JSON.stringify(c.style ?? {}), c.unlock, c.sort],
    );
  }
  for (const a of ACHIEVEMENTS) {
    await db.query(
      `INSERT INTO achievements(key, name, description, icon, xp) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, icon = EXCLUDED.icon, xp = EXCLUDED.xp`,
      [a.key, a.name, a.description, a.icon, a.xp],
    );
  }
}

export async function grantDefaultCosmetics(userId: string, db: Queryable = pool) {
  await db.query(
    `INSERT INTO user_cosmetics(user_id, cosmetic_id)
     SELECT $1, id FROM cosmetics WHERE unlock_rule = 'default' ON CONFLICT DO NOTHING`,
    [userId],
  );
  await db.query(
    `UPDATE users SET avatar_url = COALESCE(avatar_url, '/api/assets/avatars/av_flame.svg'),
       frame_key = COALESCE(frame_key, 'fr_basic'), title_key = COALESCE(title_key, 'ti_rookie'),
       cover_url = COALESCE(cover_url, 'cosmetic:co_night') WHERE id = $1`,
    [userId],
  );
}

/** Evaluate unlock rules against the user's persistent stats. Returns newly unlocked cosmetics. */
export async function evaluateUnlocks(userId: string, db: Queryable = pool): Promise<{ kind: string; name: string; key: string }[]> {
  const [u] = await q('SELECT level, best_streak, wins, peak_mmr FROM users WHERE id = $1', [userId], db);
  if (!u) return [];
  const ach = new Set((await q('SELECT achievement_key FROM user_achievements WHERE user_id = $1', [userId], db)).map((r) => r.achievement_key));
  const owned = new Set((await q('SELECT cosmetic_id FROM user_cosmetics WHERE user_id = $1', [userId], db)).map((r) => r.cosmetic_id));
  const all = await q('SELECT id, kind, key, name, unlock_rule FROM cosmetics', [], db);
  const peakTierIdx = RANK_TIERS.reduce((acc, t, i) => (u.peak_mmr >= t.min ? i : acc), 0);
  const unlocked: { kind: string; name: string; key: string }[] = [];
  for (const c of all) {
    if (owned.has(c.id)) continue;
    const [k, v] = String(c.unlock_rule).split(':');
    let ok = false;
    if (k === 'default') ok = true;
    else if (k === 'level') ok = u.level >= Number(v);
    else if (k === 'streak') ok = u.best_streak >= Number(v);
    else if (k === 'wins') ok = u.wins >= Number(v);
    else if (k === 'achievement') ok = ach.has(v);
    else if (k === 'rank') ok = peakTierIdx >= RANK_TIERS.findIndex((t) => t.id === v);
    if (ok) {
      await db.query('INSERT INTO user_cosmetics(user_id, cosmetic_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId, c.id]);
      unlocked.push({ kind: c.kind, name: c.name, key: c.key });
    }
  }
  return unlocked;
}

export async function ownsCosmetic(userId: string, key: string, kind: string): Promise<boolean> {
  const rows = await q(
    'SELECT 1 FROM user_cosmetics uc JOIN cosmetics c ON c.id = uc.cosmetic_id WHERE uc.user_id = $1 AND c.key = $2 AND c.kind = $3',
    [userId, key, kind],
  );
  return rows.length > 0;
}
