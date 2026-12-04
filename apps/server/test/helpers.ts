import type { AddressInfo } from 'node:net';
import { io as ioc, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents, RoomConfig } from '@animearena/shared';
import { pool } from '../src/lib/db.js';
import { migrate } from '../src/scripts/migrate.js';
import { seedContent } from '../src/scripts/seed.js';
import { syncCatalog } from '../src/modules/progression/cosmetics.js';
import { createServer } from '../src/app.js';
import { registry } from '../src/modules/rooms/registry.js';

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let started: { url: string; close: () => Promise<void> } | null = null;

/** Fresh test database (schema dropped and recreated), seeded, plus a live HTTP + Socket.IO server. */
export async function startTestServer() {
  if (started) return started;
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(false);
  await syncCatalog();
  await seedContent();
  const { server, io } = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  started = {
    url,
    close: async () => {
      registry.closeAll();
      io.close();
      await new Promise((r) => server.close(() => r(null)));
      await pool.end();
      started = null;
    },
  };
  return started;
}

let seq = 0;
export const uniq = (p = 'u') => `${p}${Date.now().toString(36).slice(-5)}${(seq++).toString(36)}${Math.floor(Math.random() * 1000)}`;

/** Minimal HTTP client that keeps the session cookie like a browser would. */
export class Client {
  cookie = '';
  user: any = null;
  constructor(public base: string) {}

  async req(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const headers: Record<string, string> = { 'x-requested-with': 'animearena', ...extraHeaders };
    if (body !== undefined && !(body instanceof FormData)) headers['content-type'] = 'application/json';
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(this.base + path, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [kv] = c.split(';');
      if (kv.startsWith('aa_session=')) this.cookie = /aa_session=;|Max-Age=0|Expires=Thu, 01 Jan 1970/.test(c) ? '' : kv;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b: unknown = {}) => this.req('POST', p, b);
  patch = (p: string, b: unknown = {}) => this.req('PATCH', p, b);
  put = (p: string, b: unknown = {}) => this.req('PUT', p, b);
  del = (p: string) => this.req('DELETE', p);

  async register(opts: { email?: string; username?: string; password?: string; timezone?: string } = {}) {
    const username = opts.username ?? uniq('p');
    const r = await this.post('/api/auth/register', {
      email: opts.email ?? `${username}@test.local`,
      username,
      password: opts.password ?? 'clave1234',
      timezone: opts.timezone ?? 'Europe/Madrid',
    });
    if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
    this.user = r.body.user;
    return this;
  }

  socket(): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
      const s: ClientSocket = ioc(this.base, { transports: ['websocket'], extraHeaders: { cookie: this.cookie }, reconnection: false, forceNew: true });
      s.once('connect', () => resolve(s));
      s.once('connect_error', (e) => reject(e));
    });
  }
}

export async function newPlayer(base: string) {
  const c = new Client(base);
  await c.register();
  return c;
}

export function emitAck<T = any>(s: ClientSocket, event: keyof ClientToServerEvents, payload: unknown = {}): Promise<{ ok: boolean; data?: T; error?: string }> {
  return new Promise((resolve) => (s.emit as any)(event, payload, (r: any) => resolve(r)));
}

export function waitFor<T = any>(s: ClientSocket, event: keyof ServerToClientEvents, pred: (p: any) => boolean = () => true, timeout = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      s.off(event as any, h);
      reject(new Error(`timeout waiting for ${String(event)}`));
    }, timeout);
    const h = (p: any) => {
      if (!pred(p)) return;
      clearTimeout(t);
      s.off(event as any, h);
      resolve(p);
    };
    s.on(event as any, h);
  });
}

export async function animeIds(slugs?: string[]): Promise<string[]> {
  const r = await pool.query('SELECT id, slug FROM animes ORDER BY slug');
  return r.rows.filter((x) => !slugs || slugs.includes(x.slug)).map((x) => x.id);
}

export function defaultConfig(ids: string[], over: Partial<RoomConfig> = {}): RoomConfig {
  return { animeIds: ids, mode: 'general', difficulty: 'normal', questionCount: 5, includeManga: false, visibility: 'private', ranked: false, ...over };
}

/** Peek at the server-side solution of the current round (tests run in the same process as the server). */
export function currentSolution(code: string) {
  const room = registry.get(code)!;
  return room.match?.current?.built.solution ?? null;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
