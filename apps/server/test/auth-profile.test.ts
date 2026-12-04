import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { outbox } from '../src/lib/mailer.js';
import { pool } from '../src/lib/db.js';
import { Client, newPlayer, startTestServer, uniq } from './helpers.js';

let base = '';
let close: () => Promise<void>;

beforeAll(async () => {
  const s = await startTestServer();
  base = s.url;
  close = s.close;
});
afterAll(async () => close());

const tokenFrom = (link?: string) => new URL(link!).searchParams.get('token')!;

describe('registro, sesión y recuperación', () => {
  it('registra, mantiene la sesión, cierra sesión e inicia con email o usuario', async () => {
    const c = new Client(base);
    const username = uniq('reg');
    await c.register({ username, email: `${username}@test.local` });
    expect(c.cookie).toMatch(/^aa_session=/);
    expect(c.user).toMatchObject({ username, emailVerified: false, level: 1, rank: { tier: 'bronze' } });
    expect(c.user.avatarUrl).toMatch(/^\/api\/assets\/avatars\//);

    // session persists across requests (new client with same cookie = page reload)
    const reload = new Client(base);
    reload.cookie = c.cookie;
    expect((await reload.get('/api/auth/me')).body.user.username).toBe(username);

    // password never leaks
    expect(JSON.stringify((await c.get('/api/auth/me')).body)).not.toMatch(/password|hash/i);

    await c.post('/api/auth/logout');
    expect((await reload.get('/api/auth/me')).body.user).toBeNull();

    const byEmail = new Client(base);
    expect((await byEmail.post('/api/auth/login', { login: `${username}@test.local`, password: 'clave1234' })).status).toBe(200);
    const byName = new Client(base);
    expect((await byName.post('/api/auth/login', { login: username, password: 'clave1234' })).status).toBe(200);
    expect((await byName.post('/api/auth/login', { login: username, password: 'mala12345' })).status).toBe(401);
  });

  it('rechaza duplicados, contraseñas débiles y peticiones sin cabecera CSRF', async () => {
    const c = await newPlayer(base);
    const dup = await new Client(base).post('/api/auth/register', { email: c.user.email, username: uniq('x'), password: 'clave1234' });
    expect(dup.status).toBe(409);
    const weak = await new Client(base).post('/api/auth/register', { email: `${uniq()}@t.local`, username: uniq('w'), password: 'corta' });
    expect(weak.status).toBe(400);
    const noCsrf = await new Client(base).req('POST', '/api/auth/login', { login: 'a', password: 'b' }, { 'x-requested-with': 'otro' });
    expect(noCsrf.status).toBe(403);
  });

  it('verifica el email con el enlace enviado', async () => {
    const c = await newPlayer(base);
    const mail = outbox.filter((m) => m.to === c.user.email).at(-1)!;
    expect(mail.link).toContain('/verificar?token=');
    expect((await c.post('/api/auth/verify-email', { token: tokenFrom(mail.link) })).status).toBe(200);
    expect((await c.get('/api/auth/me')).body.user.emailVerified).toBe(true);
    // token is single-use
    expect((await c.post('/api/auth/verify-email', { token: tokenFrom(mail.link) })).status).toBe(400);
  });

  it('recupera la contraseña, invalida sesiones anteriores y no revela si el email existe', async () => {
    const c = await newPlayer(base);
    expect((await new Client(base).post('/api/auth/forgot-password', { email: 'nadie@test.local' })).status).toBe(200);
    expect((await new Client(base).post('/api/auth/forgot-password', { email: c.user.email })).status).toBe(200);
    const mail = outbox.filter((m) => m.to === c.user.email && m.link?.includes('restablecer')).at(-1)!;
    const r = await new Client(base).post('/api/auth/reset-password', { token: tokenFrom(mail.link), password: 'nueva12345' });
    expect(r.status).toBe(200);
    expect((await c.get('/api/auth/me')).body.user).toBeNull(); // old session revoked
    expect((await new Client(base).post('/api/auth/login', { login: c.user.email, password: 'clave1234' })).status).toBe(401);
    expect((await new Client(base).post('/api/auth/login', { login: c.user.email, password: 'nueva12345' })).status).toBe(200);
  });
});

describe('perfil y personalización', () => {
  it('guarda bio, anime favorito y avatar; persiste tras recargar', async () => {
    const c = await newPlayer(base);
    const anime = (await c.get('/api/animes')).body.animes[0];
    const custom = (await c.get('/api/users/me/customization')).body;
    const ownedAvatars = custom.cosmetics.filter((x: any) => x.kind === 'avatar' && x.owned);
    const locked = custom.cosmetics.find((x: any) => x.kind === 'frame' && !x.owned);
    expect(ownedAvatars.length).toBeGreaterThan(1);
    const avatarUrl = `/api/assets/avatars/${ownedAvatars[1].key}.svg`;
    const r = await c.patch('/api/users/me', { bio: 'Fan del shōnen', favoriteAnimeId: anime.id, favoriteCharacter: 'Levi', avatarUrl });
    expect(r.status).toBe(200);
    const me = (await c.get('/api/auth/me')).body.user;
    expect(me).toMatchObject({ bio: 'Fan del shōnen', favoriteAnimeId: anime.id, favoriteCharacter: 'Levi', avatarUrl });
    // locked cosmetics and arbitrary URLs are refused
    expect((await c.patch('/api/users/me', { frame: locked.key })).status).toBe(400);
    expect((await c.patch('/api/users/me', { avatarUrl: 'https://evil.example/x.png' })).status).toBe(400);
    // the avatar SVG is really served
    const svg = await fetch(base + avatarUrl);
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    // public profile
    const prof = await new Client(base).get(`/api/users/profile/${c.user.username}`);
    expect(prof.status).toBe(200);
    expect(prof.body.profile.avatarUrl).toBe(avatarUrl);
    expect(JSON.stringify(prof.body)).not.toContain(c.user.email);
  });

  it('sube un avatar propio, lo re-codifica a WebP y rechaza archivos que no son imágenes', async () => {
    const c = await newPlayer(base);
    const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#ff0066' } }).png().toBuffer();
    const fd = new FormData();
    fd.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'yo.png');
    const r = await c.req('POST', '/api/users/me/upload/avatar', fd);
    expect(r.status).toBe(201);
    expect(r.body.url).toMatch(/\.webp$/);
    const img = await fetch(base + r.body.url);
    expect(img.status).toBe(200);
    const meta = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
    expect((await c.get('/api/auth/me')).body.user.avatarUrl).toBe(r.body.url);
    // another user cannot use my upload
    const other = await newPlayer(base);
    expect((await other.patch('/api/users/me', { avatarUrl: r.body.url })).status).toBe(400);

    const bad = new FormData();
    bad.append('image', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');
    expect((await c.req('POST', '/api/users/me/upload/avatar', bad)).status).toBe(400);
  });

  it('la zona horaria solo se puede cambiar una vez cada 30 días', async () => {
    const c = await newPlayer(base);
    expect((await c.patch('/api/users/me', { timezone: 'America/Mexico_City' })).status).toBe(200);
    expect((await c.patch('/api/users/me', { timezone: 'Asia/Tokyo' })).status).toBe(409);
    const u = await pool.query('SELECT timezone FROM users WHERE id = $1', [c.user.id]);
    expect(u.rows[0].timezone).toBe('America/Mexico_City');
  });

  it('amigos: solicitud y aceptación', async () => {
    const a = await newPlayer(base);
    const b = await newPlayer(base);
    expect((await a.post('/api/users/friends/request', { username: b.user.username })).status).toBe(200);
    expect((await b.post('/api/users/friends/accept', { userId: a.user.id })).status).toBe(200);
    const list = (await a.get('/api/users/friends')).body;
    expect(JSON.stringify(list)).toContain(b.user.username);
  });

  it('rutas de administración protegidas', async () => {
    const c = await newPlayer(base);
    expect((await c.get('/api/admin/overview')).status).toBe(403);
    expect((await new Client(base).get('/api/admin/overview')).status).toBe(401);
  });
});
