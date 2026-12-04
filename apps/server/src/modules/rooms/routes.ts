import { Router } from 'express';
import { z } from 'zod';
import { GAME_MODES, type RoomConfig } from '@animearena/shared';
import { one, q } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { presence } from '../../lib/presence.js';
import { requireAuth } from '../auth/session.js';
import { availableCount } from '../questions/selector.js';
import { registry, RoomConfigSchema } from './registry.js';

export const roomsRouter = Router();

function ensureNotPlaying(userId: string) {
  const code = presence.roomOf(userId);
  const room = code ? registry.get(code) : null;
  const m = room?.members.get(userId);
  if (room && room.match && room.phase !== 'finished' && m && !m.abandoned) throw conflict(`Ya estás jugando en la sala ${code}`);
}

roomsRouter.post('/', requireAuth, async (req, res) => {
  const cfg = RoomConfigSchema.parse(req.body);
  ensureNotPlaying(req.user!.id);
  try {
    const room = await registry.create(req.user!.id, cfg);
    res.status(201).json({ code: room.code });
  } catch (e: any) {
    if (/anime/.test(e.message)) throw badRequest(e.message);
    throw e;
  }
});

roomsRouter.get('/public', requireAuth, (_req, res) => {
  res.json({ rooms: registry.listPublic() });
});

roomsRouter.get('/:code', requireAuth, (req, res) => {
  const room = registry.get(String(req.params.code));
  if (!room || room.isClosed) throw notFound('La sala no existe o ya se ha cerrado');
  res.json({ code: room.code, phase: room.phase, players: room.members.size, config: room.config, joinable: room.phase === 'lobby' && !room.isFull });
});

/** Quick play (matchmaking): join a ranked public lobby with similar MMR or open a new one. */
roomsRouter.post('/quick', requireAuth, async (req, res) => {
  ensureNotPlaying(req.user!.id);
  const u = await one('SELECT mmr, favorite_anime_id FROM users WHERE id = $1', [req.user!.id]);
  const found = registry.findMatch(u.mmr);
  if (found) return res.json({ code: found.code, created: false });
  // Default config: the three animes with most approved general questions (+ the favourite one)
  const top = await q(
    `SELECT anime_id FROM questions WHERE status = 'approved' AND 'general' = ANY(modes) AND source = 'anime'
      GROUP BY anime_id ORDER BY count(*) DESC LIMIT 3`,
  );
  const animeIds = [...new Set([...(u.favorite_anime_id ? [u.favorite_anime_id] : []), ...top.map((r) => r.anime_id)])].slice(0, 3);
  if (!animeIds.length) throw badRequest('Todavía no hay preguntas en el catálogo');
  const cfg: RoomConfig = { animeIds, mode: 'general', difficulty: 'normal', questionCount: 10, includeManga: false, visibility: 'public', ranked: true };
  const room = await registry.create(req.user!.id, cfg);
  res.status(201).json({ code: room.code, created: true });
});

/** Inventory check used by the lobby so the host knows if there are enough questions. */
roomsRouter.get('/availability/check', requireAuth, async (req, res) => {
  const ids = z.string().max(2000).parse(req.query.animeIds ?? '').split(',').filter(Boolean);
  z.array(z.string().uuid()).parse(ids);
  const includeManga = req.query.includeManga === 'true';
  const out: Record<string, number> = {};
  for (const m of GAME_MODES) out[m] = await availableCount(ids, m, includeManga);
  res.json({ available: out });
});
