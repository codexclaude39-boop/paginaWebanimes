import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { one, pool, q } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { presence } from '../../lib/presence.js';
import { MAX_UPLOAD_BYTES, storage, storeImage } from '../../lib/storage.js';
import { isValidTimezone } from '../../lib/time.js';
import { requireAuth } from '../auth/session.js';
import { evaluateUnlocks, ownsCosmetic } from '../progression/cosmetics.js';
import { getMe, getProfile } from './service.js';
import { ACHIEVEMENTS, COSMETICS, avatarSvg, describeRule } from '../progression/catalog.js';
import { rankFromMmr } from '@animearena/shared';

export const usersRouter = Router();
export const assetsRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

// Public cosmetic catalogue (frames, covers, badges…): lets the client render any player's look
assetsRouter.get('/catalog', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json({
    cosmetics: COSMETICS.map((c) => ({ kind: c.kind, key: c.key, name: c.name, description: c.description, style: c.style ?? null, unlock: describeRule(c.unlock) })),
    achievements: ACHIEVEMENTS,
  });
});

// Generated avatar assets (original artwork, safe to distribute)
assetsRouter.get('/avatars/:file', (req, res) => {
  const key = req.params.file.replace(/\.svg$/, '');
  const svg = avatarSvg(key);
  if (!svg) return res.status(404).end();
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.send(svg);
});

usersRouter.get('/profile/:username', async (req, res) => {
  const p = await getProfile(req.params.username);
  if (!p) throw notFound('Jugador no encontrado');
  res.json({ profile: { ...p, online: presence.isOnline(p.id) } });
});

usersRouter.get('/search', async (req, res) => {
  const term = z.string().trim().min(2).max(20).parse(req.query.q);
  const rows = await q(
    `SELECT id, username, avatar_url, level, mmr FROM users WHERE username ILIKE $1 AND banned_at IS NULL ORDER BY username LIMIT 10`,
    [`%${term.replace(/[%_\\]/g, (c) => '\\' + c)}%`],
  );
  res.json({ users: rows.map((r) => ({ id: r.id, username: r.username, avatarUrl: r.avatar_url, level: r.level, rank: rankFromMmr(r.mmr) })) });
});

/** Everything the profile editor needs: owned cosmetics + licensed gallery + own uploads. */
usersRouter.get('/me/customization', requireAuth, async (req, res) => {
  const uid = req.user!.id;
  await evaluateUnlocks(uid);
  const cosmetics = await q(
    `SELECT c.kind, c.key, c.name, c.description, c.style, c.unlock_rule, (uc.user_id IS NOT NULL) AS owned
       FROM cosmetics c LEFT JOIN user_cosmetics uc ON uc.cosmetic_id = c.id AND uc.user_id = $1
      ORDER BY c.kind, c.sort`,
    [uid],
  );
  const gallery = await q(
    `SELECT g.id, g.kind, g.url, g.name, g.license, g.attribution, a.title AS anime_title
       FROM gallery_images g LEFT JOIN animes a ON a.id = g.anime_id WHERE g.approved ORDER BY g.created_at DESC`,
  );
  const uploads = await q('SELECT id, kind, url, created_at FROM user_uploads WHERE user_id = $1 ORDER BY created_at DESC LIMIT 12', [uid]);
  res.json({ cosmetics, gallery, uploads });
});

async function validImageChoice(uid: string, url: string, kind: 'avatar' | 'cover'): Promise<boolean> {
  if (kind === 'avatar') {
    const m = url.match(/^\/api\/assets\/avatars\/([a-z_]+)\.svg$/);
    if (m) return ownsCosmetic(uid, m[1], 'avatar');
  } else {
    const m = url.match(/^cosmetic:([a-z_]+)$/);
    if (m) return ownsCosmetic(uid, m[1], 'cover');
  }
  const g = await one('SELECT 1 FROM gallery_images WHERE url = $1 AND kind = $2 AND approved', [url, kind]);
  if (g) return true;
  const u = await one('SELECT 1 FROM user_uploads WHERE url = $1 AND user_id = $2 AND kind = $3', [url, uid, kind]);
  return !!u;
}

usersRouter.patch('/me', requireAuth, async (req, res) => {
  const uid = req.user!.id;
  const body = z
    .object({
      bio: z.string().trim().max(280).optional(),
      favoriteAnimeId: z.string().uuid().nullable().optional(),
      favoriteCharacter: z.string().trim().max(60).optional(),
      avatarUrl: z.string().max(300).optional(),
      coverUrl: z.string().max(300).optional(),
      frame: z.string().max(40).optional(),
      titleKey: z.string().max(40).optional(),
      badges: z.array(z.string().max(40)).max(3).optional(),
      timezone: z.string().max(64).optional(),
    })
    .strict()
    .parse(req.body);

  const sets: string[] = [];
  const vals: unknown[] = [];
  const set = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  };
  if (body.bio !== undefined) set('bio', body.bio);
  if (body.favoriteCharacter !== undefined) set('favorite_character', body.favoriteCharacter);
  if (body.favoriteAnimeId !== undefined) {
    if (body.favoriteAnimeId && !(await one('SELECT 1 FROM animes WHERE id = $1', [body.favoriteAnimeId]))) throw badRequest('Anime no válido');
    set('favorite_anime_id', body.favoriteAnimeId);
  }
  if (body.avatarUrl !== undefined) {
    if (!(await validImageChoice(uid, body.avatarUrl, 'avatar'))) throw badRequest('Ese avatar no está disponible para ti');
    set('avatar_url', body.avatarUrl);
  }
  if (body.coverUrl !== undefined) {
    if (!(await validImageChoice(uid, body.coverUrl, 'cover'))) throw badRequest('Esa portada no está disponible para ti');
    set('cover_url', body.coverUrl);
  }
  if (body.frame !== undefined) {
    if (!(await ownsCosmetic(uid, body.frame, 'frame'))) throw badRequest('Marco bloqueado');
    set('frame_key', body.frame);
  }
  if (body.titleKey !== undefined) {
    if (!(await ownsCosmetic(uid, body.titleKey, 'title'))) throw badRequest('Título bloqueado');
    set('title_key', body.titleKey);
  }
  if (body.badges !== undefined) {
    const uniq = [...new Set(body.badges)];
    for (const b of uniq) if (!(await ownsCosmetic(uid, b, 'badge'))) throw badRequest('Insignia bloqueada');
    set('badge_keys', uniq);
  }
  if (body.timezone !== undefined) {
    if (!isValidTimezone(body.timezone)) throw badRequest('Zona horaria no válida');
    const u = await one('SELECT timezone, timezone_changed_at FROM users WHERE id = $1', [uid]);
    if (u.timezone !== body.timezone) {
      // Anti-manipulation: the streak day depends on the timezone, so it can only change once every 30 days
      if (u.timezone_changed_at && Date.now() - new Date(u.timezone_changed_at).getTime() < 30 * 86_400_000) {
        throw conflict('Solo puedes cambiar la zona horaria una vez cada 30 días');
      }
      set('timezone', body.timezone);
      sets.push('timezone_changed_at = now()');
    }
  }
  if (sets.length) {
    vals.push(uid);
    await pool.query(`UPDATE users SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}`, vals);
  }
  res.json({ user: await getMe(uid) });
});

usersRouter.post('/me/upload/:kind', requireAuth, upload.single('image'), async (req, res) => {
  const kind = z.enum(['avatar', 'cover']).parse(req.params.kind);
  if (!req.file) throw badRequest('Falta la imagen');
  const uid = req.user!.id;
  const recent = await one(`SELECT count(*)::int AS n FROM user_uploads WHERE user_id = $1 AND created_at > now() - interval '1 hour'`, [uid]);
  if (recent.n >= 10) throw badRequest('Has subido demasiadas imágenes. Espera un poco.');
  const { url, bytes } = await storeImage(req.file.buffer, kind, `users/${uid}`);
  await pool.query('INSERT INTO user_uploads(user_id, kind, url, bytes) VALUES ($1,$2,$3,$4)', [uid, kind, url, bytes]);
  // keep at most 12 uploads per user
  const old = await q('SELECT id, url FROM user_uploads WHERE user_id = $1 ORDER BY created_at DESC OFFSET 12', [uid]);
  for (const o of old) {
    await storage.remove(o.url);
    await pool.query('DELETE FROM user_uploads WHERE id = $1', [o.id]);
  }
  await pool.query(`UPDATE users SET ${kind === 'avatar' ? 'avatar_url' : 'cover_url'} = $1 WHERE id = $2`, [url, uid]);
  res.status(201).json({ url, user: await getMe(uid) });
});

// ---------------- Friends ----------------
usersRouter.get('/friends', requireAuth, async (req, res) => {
  const uid = req.user!.id;
  const rows = await q(
    `SELECT f.status, f.requester_id = $1 AS outgoing, u.id, u.username, u.avatar_url, u.level, u.mmr
       FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
      WHERE f.requester_id = $1 OR f.addressee_id = $1 ORDER BY u.username`,
    [uid],
  );
  res.json({
    friends: rows.map((r) => ({
      id: r.id,
      username: r.username,
      avatarUrl: r.avatar_url,
      level: r.level,
      rank: rankFromMmr(r.mmr),
      status: r.status,
      outgoing: r.outgoing,
      online: presence.isOnline(r.id),
      roomCode: r.status === 'accepted' ? presence.roomOf(r.id) : null,
    })),
  });
});

usersRouter.post('/friends/request', requireAuth, async (req, res) => {
  const { username } = z.object({ username: z.string().trim().min(3).max(20) }).parse(req.body);
  const uid = req.user!.id;
  const target = await one('SELECT id FROM users WHERE username = $1 AND banned_at IS NULL', [username]);
  if (!target) throw notFound('Jugador no encontrado');
  if (target.id === uid) throw badRequest('No puedes añadirte a ti mismo');
  const reverse = await one('SELECT status FROM friendships WHERE requester_id = $1 AND addressee_id = $2', [target.id, uid]);
  if (reverse) {
    await pool.query(`UPDATE friendships SET status = 'accepted' WHERE requester_id = $1 AND addressee_id = $2`, [target.id, uid]);
    return res.json({ status: 'accepted' });
  }
  await pool.query(`INSERT INTO friendships(requester_id, addressee_id, status) VALUES ($1,$2,'pending') ON CONFLICT DO NOTHING`, [uid, target.id]);
  res.json({ status: 'pending' });
});

usersRouter.post('/friends/accept', requireAuth, async (req, res) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.body);
  const r = await pool.query(`UPDATE friendships SET status = 'accepted' WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending'`, [userId, req.user!.id]);
  if (!r.rowCount) throw notFound('Solicitud no encontrada');
  res.json({ ok: true });
});

usersRouter.delete('/friends/:userId', requireAuth, async (req, res) => {
  const userId = z.string().uuid().parse(req.params.userId);
  await pool.query(
    'DELETE FROM friendships WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)',
    [req.user!.id, userId],
  );
  res.json({ ok: true });
});
