import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import type { ClientToServerEvents, ServerToClientEvents } from '@animearena/shared';
import { config } from '../../config.js';
import { logError } from '../../lib/errors.js';
import { presence } from '../../lib/presence.js';
import { userFromToken } from '../auth/session.js';
import { GameError } from '../game/room.js';
import { publicUsers } from '../users/service.js';
import { registry, RoomConfigPatchSchema } from './registry.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type S = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { userId: string; code: string | null }>;

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

const AnswerSchema = z.object({
  roundNo: z.number().int().min(1).max(100),
  answer: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('option'), optionId: z.string().max(20) }),
    z.object({ kind: z.literal('order'), order: z.array(z.string().max(20)).length(4) }),
    z.object({ kind: z.literal('match'), pairs: z.record(z.string().max(20), z.string().max(20)) }),
  ]),
});

/** Simple token bucket against event flooding. */
function rateLimiter(capacity = 20, refillPerSec = 8) {
  let tokens = capacity;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(capacity, tokens + ((now - last) / 1000) * refillPerSec);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

function errMessage(e: unknown): string {
  if (e instanceof GameError) return e.message;
  if (e instanceof z.ZodError) return 'Datos no válidos';
  if (e instanceof Error && /anime/.test(e.message)) return e.message;
  void logError('socket', e);
  return 'Error del servidor';
}

export function attachSockets(io: IO) {
  registry.attach(io);

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const u = await userFromToken(cookies[config.cookieName]);
      if (!u) return next(new Error('unauthorized'));
      (socket as S).data.userId = u.id;
      (socket as S).data.code = null;
      next();
    } catch (e) {
      next(e as Error);
    }
  });

  io.on('connection', (raw) => {
    const socket = raw as S;
    const userId = socket.data.userId;
    presence.connect(userId);
    socket.join(`user:${userId}`);
    const allow = rateLimiter();

    const currentRoom = () => (socket.data.code ? registry.get(socket.data.code) : undefined);

    const guard =
      <P, A extends (...args: any[]) => void>(handler: (p: P, ack?: A) => Promise<void> | void) =>
      async (p: P, ack?: A) => {
        if (!allow()) {
          (ack as any)?.({ ok: false, error: 'Demasiadas acciones, más despacio' });
          return;
        }
        try {
          await handler(p ?? ({} as P), ack);
        } catch (e) {
          (ack as any)?.({ ok: false, error: errMessage(e) });
        }
      };

    socket.on('time:sync', (p, ack) => {
      if (typeof ack === 'function') ack({ t0: Number(p?.t0) || 0, serverNow: Date.now() });
    });

    socket.on(
      'room:join',
      guard(async (p: { code: string }, ack) => {
        const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, 'Código no válido').parse(p.code);
        const room = registry.get(code);
        if (!room || room.isClosed) throw new GameError('La sala no existe o ya se ha cerrado');
        // leave any other room first
        const prev = currentRoom();
        if (prev && prev.code !== code) {
          prev.socketGone(userId, socket.id);
          socket.leave(prev.channel);
        }
        const other = presence.roomOf(userId);
        if (other && other !== code) {
          const otherRoom = registry.get(other);
          if (otherRoom?.match && otherRoom.phase !== 'finished' && otherRoom.members.get(userId) && !otherRoom.members.get(userId)!.abandoned) {
            throw new GameError(`Estás jugando una partida en la sala ${other}`);
          }
          otherRoom?.leave(userId);
        }
        const pub = (await publicUsers([userId])).get(userId)!;
        const snap = room.join(pub, socket.id);
        socket.data.code = code;
        socket.join(room.channel);
        ack?.({ ok: true, data: snap });
      }),
    );

    socket.on(
      'room:leave',
      guard(async (_p, ack) => {
        const room = currentRoom();
        if (room) {
          room.leave(userId);
          socket.leave(room.channel);
        }
        socket.data.code = null;
        ack?.({ ok: true });
      }),
    );

    socket.on(
      'room:ready',
      guard(async (p: { ready: boolean }, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        room.setReady(userId, !!p.ready);
        ack?.({ ok: true });
      }),
    );

    socket.on(
      'room:configure',
      guard(async (p, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        const patch = RoomConfigPatchSchema.parse(p);
        if (patch.animeIds) await registry.validateAnimes(patch.animeIds);
        await room.configure(userId, patch);
        ack?.({ ok: true });
      }),
    );

    socket.on(
      'room:kick',
      guard(async (p: { userId: string }, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        room.kick(userId, z.string().uuid().parse(p.userId));
        ack?.({ ok: true });
      }),
    );

    socket.on(
      'room:start',
      guard(async (_p, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        await room.start(userId);
        ack?.({ ok: true });
      }),
    );

    socket.on(
      'room:again',
      guard(async (_p, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        room.again(userId);
        ack?.({ ok: true });
      }),
    );

    socket.on(
      'game:answer',
      guard(async (p, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        const body = AnswerSchema.parse(p);
        const r = room.answer(userId, body.roundNo, body.answer);
        ack?.({ ok: true, data: { accepted: true, ms: r.ms } });
      }),
    );

    socket.on(
      'game:next',
      guard(async (p: { roundNo: number }, ack) => {
        const room = currentRoom();
        if (!room) throw new GameError('No estás en ninguna sala');
        room.next(userId, Number(p.roundNo));
        ack?.({ ok: true });
      }),
    );

    socket.on('disconnect', () => {
      presence.disconnect(userId);
      const room = currentRoom();
      room?.socketGone(userId, socket.id);
    });
  });
}
