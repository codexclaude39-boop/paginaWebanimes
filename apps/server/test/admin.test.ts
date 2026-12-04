import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { pool } from '../src/lib/db.js';
import { animeIds, newPlayer, startTestServer, type Client } from './helpers.js';

let base = '';
let close: () => Promise<void>;
let admin: Client;
let animeId: string;

beforeAll(async () => {
  const s = await startTestServer();
  base = s.url;
  close = s.close;
  admin = await newPlayer(base);
  await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin.user.id]);
  [animeId] = await animeIds(['naruto']);
});
afterAll(async () => close());

const question = (prompt: string, over: Record<string, unknown> = {}) => ({
  type: 'mcq', prompt, answer: 'Respuesta', distractors: ['Otra 1', 'Otra 2', 'Otra 3'], explanation: 'Porque sí, según la obra.',
  category: 'trivia', difficulty: 'normal', verificationSource: 'Naruto, arco de prueba', ...over,
});

describe('panel de administración', () => {
  it('resumen con datos reales', async () => {
    const r = await admin.get('/api/admin/overview');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).toMatch(/\d/);
  });

  it('crea, edita, rechaza y aprueba preguntas; detecta duplicados y valida 4 opciones', async () => {
    const created = await admin.post('/api/admin/questions', { animeId, question: question('¿Pregunta de prueba del panel número uno?') });
    expect(created.status).toBe(201);
    const id = created.body.id;
    // identical question is rejected
    expect((await admin.post('/api/admin/questions', { animeId, question: question('¿Pregunta de prueba del panel número uno?') })).status).toBe(409);
    // fewer than 4 options / repeated options are rejected
    expect((await admin.post('/api/admin/questions', { animeId, question: question('¿Otra?', { distractors: ['a', 'b'] }) })).status).toBe(400);
    expect((await admin.post('/api/admin/questions', { animeId, question: question('¿Otra más?', { distractors: ['Respuesta', 'b', 'c'] }) })).status).toBe(400);
    // a near-duplicate is flagged
    const near = await admin.post('/api/admin/questions', { animeId, question: question('¿Pregunta de prueba del panel número dos?') });
    expect(near.status).toBe(201);
    expect(near.body.similar.length).toBeGreaterThan(0);
    const dups = await admin.get('/api/admin/duplicates');
    expect(dups.body.pairs ?? dups.body.duplicates ?? dups.body.rows).toBeDefined();

    const detail = await admin.get(`/api/admin/questions/${id}`);
    expect(detail.body.input.answer).toBe('Respuesta');
    const edited = await admin.put(`/api/admin/questions/${id}`, { animeId, question: { ...detail.body.input, explanation: 'Explicación corregida.' } });
    expect(edited.status).toBe(200);
    expect((await admin.post(`/api/admin/questions/${id}/status`, { status: 'rejected', note: 'dato dudoso' })).status).toBe(200);
    const pend = await admin.get('/api/admin/questions?status=rejected');
    expect(pend.body.questions.some((q: any) => q.id === id && q.explanation === 'Explicación corregida.')).toBe(true);
    expect((await admin.post('/api/admin/questions/bulk-status', { ids: [id], status: 'approved' })).body.updated).toBe(1);
  });

  it('ajusta temporizadores por dificultad', async () => {
    const cur = (await admin.get('/api/admin/settings')).body.settings;
    const r = await admin.put('/api/admin/settings', { ...cur, timers: { ...cur.timers, easy: 25 } });
    expect(r.status).toBe(200);
    expect((await admin.get('/api/admin/settings')).body.settings.timers.easy).toBe(25);
    expect((await admin.put('/api/admin/settings', { ...cur, timers: { ...cur.timers, easy: 1 } })).status).toBe(400);
  });

  it('galería de imágenes autorizadas: exige licencia y solo las aprobadas son elegibles', async () => {
    const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#2244ff' } }).png().toBuffer();
    const noLicense = new FormData();
    noLicense.append('kind', 'avatar');
    noLicense.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'a.png');
    expect((await admin.req('POST', '/api/admin/gallery', noLicense)).status).toBe(400);

    const fd = new FormData();
    fd.append('kind', 'avatar');
    fd.append('name', 'Avatar oficial de prueba');
    fd.append('license', 'CC BY 4.0');
    fd.append('attribution', 'Autor de prueba');
    fd.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'a.png');
    const up = await admin.req('POST', '/api/admin/gallery', fd);
    expect(up.status).toBe(201);
    const player = await newPlayer(base);
    const url = up.body.image.url;
    const approvedNow = up.body.image.approved;
    if (approvedNow) await admin.patch(`/api/admin/gallery/${up.body.image.id}`, { approved: false });
    expect((await player.patch('/api/users/me', { avatarUrl: url })).status).toBe(400);
    await admin.patch(`/api/admin/gallery/${up.body.image.id}`, { approved: true });
    expect((await player.patch('/api/users/me', { avatarUrl: url })).status).toBe(200);
  });

  it('gestión de usuarios: suspender cierra sus sesiones', async () => {
    const p = await newPlayer(base);
    expect((await admin.patch(`/api/admin/users/${p.user.id}`, { banned: true })).status).toBe(200);
    expect((await p.get('/api/auth/me')).body.user).toBeNull();
    const login = await p.post('/api/auth/login', { login: p.user.username, password: 'clave1234' });
    expect(login.status).toBe(403);
  });

  it('IA desactivada sin clave: el panel lo indica y no simula preguntas', async () => {
    const jobs = await admin.get('/api/admin/ai/jobs');
    expect(jobs.body.enabled).toBe(false);
    const r = await admin.post('/api/admin/ai/jobs', { animeId, spec: 0, difficulty: 'normal' });
    expect(r.status).toBe(400);
  });
});
