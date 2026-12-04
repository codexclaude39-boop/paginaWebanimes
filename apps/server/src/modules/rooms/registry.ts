import type { Server } from 'socket.io';
import { DIFFICULTIES, GAME_MODES, MAX_ROOM_PLAYERS, QUESTION_COUNTS, type ClientToServerEvents, type RoomConfig, type ServerToClientEvents } from '@animearena/shared';
import { z } from 'zod';
import { one, q } from '../../lib/db.js';
import { randInt } from '../../lib/crypto.js';
import { Room } from '../game/room.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

export const RoomConfigSchema = z.object({
  animeIds: z.array(z.string().uuid()).min(1, 'Selecciona al menos un anime').max(20),
  mode: z.enum(GAME_MODES),
  difficulty: z.enum(DIFFICULTIES),
  questionCount: z.number().int().refine((n) => (QUESTION_COUNTS as readonly number[]).includes(n), 'Número de preguntas no válido'),
  includeManga: z.boolean(),
  visibility: z.enum(['public', 'private']),
  ranked: z.boolean(),
});
export const RoomConfigPatchSchema = RoomConfigSchema.partial();

class Registry {
  private rooms = new Map<string, Room>();
  private io: IO | null = null;

  attach(io: IO) {
    this.io = io;
  }

  get(code: string) {
    return this.rooms.get(code.toUpperCase());
  }

  all() {
    return [...this.rooms.values()];
  }

  private async newCode(): Promise<string> {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randInt(CODE_ALPHABET.length)];
      if (this.rooms.has(code)) continue;
      const taken = await one(`SELECT 1 FROM rooms WHERE code = $1 AND status <> 'closed'`, [code]);
      if (!taken) return code;
    }
    throw new Error('No se pudo generar un código de sala');
  }

  async validateAnimes(ids: string[]) {
    const rows = await q('SELECT id FROM animes WHERE id = ANY($1::uuid[]) AND active', [ids]);
    if (rows.length !== new Set(ids).size) throw new Error('Algún anime seleccionado no existe');
  }

  async create(hostId: string, cfg: RoomConfig): Promise<Room> {
    if (!this.io) throw new Error('Socket server not attached');
    const config = { ...cfg, ranked: cfg.visibility === 'public' ? cfg.ranked : false };
    await this.validateAnimes(config.animeIds);
    const code = await this.newCode();
    const row = await one('INSERT INTO rooms(code, host_id, config) VALUES ($1,$2,$3) RETURNING id', [code, hostId, JSON.stringify(config)]);
    const room = new Room(row.id, code, hostId, config, {
      io: this.io,
      animeTitles: animeTitles,
      onEmpty: (r) => this.rooms.delete(r.code),
    });
    await room.refreshTitles();
    this.rooms.set(code, room);
    return room;
  }

  listPublic() {
    return this.all()
      .filter((r) => r.config.visibility === 'public' && r.phase === 'lobby' && !r.isFull && !r.isClosed)
      .map((r) => ({
        code: r.code,
        players: r.members.size,
        maxPlayers: MAX_ROOM_PLAYERS,
        host: r.members.get(r.hostId)?.user.username ?? '—',
        config: r.config,
        animeTitles: r.animeTitleMap,
        avgMmr: Math.round(r.avgMmr),
      }));
  }

  /** Quick play: join an open ranked public lobby with similar MMR, or report none. */
  findMatch(mmr: number): Room | null {
    const open = this.all()
      .filter((r) => r.config.visibility === 'public' && r.config.ranked && r.phase === 'lobby' && !r.isFull && !r.isClosed && r.members.size > 0)
      .map((r) => ({ r, diff: Math.abs(r.avgMmr - mmr) }))
      .filter((x) => x.diff <= 300)
      .sort((a, b) => b.r.members.size - a.r.members.size || a.diff - b.diff);
    return open[0]?.r ?? null;
  }

  /** Close everything (tests / shutdown). */
  closeAll() {
    for (const r of this.all()) r.close();
    this.rooms.clear();
  }
}

export async function animeTitles(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const rows = await q('SELECT id, title FROM animes WHERE id = ANY($1::uuid[])', [ids]);
  return Object.fromEntries(rows.map((r) => [r.id, r.title]));
}

export const registry = new Registry();
