import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config.js';
import { one, pool, tx } from '../../lib/db.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../../lib/crypto.js';
import { badRequest, conflict, HttpError, unauthorized } from '../../lib/errors.js';
import { sendMail } from '../../lib/mailer.js';
import { isValidTimezone } from '../../lib/time.js';
import { createSession, requireAuth } from './session.js';
import { grantDefaultCosmetics } from '../progression/cosmetics.js';
import { getMe } from '../users/service.js';

export const authRouter = Router();

const strictLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.isTest ? 10_000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Inténtalo más tarde.' },
});

const username = z
  .string()
  .trim()
  .min(3, 'mínimo 3 caracteres')
  .max(20, 'máximo 20 caracteres')
  .regex(/^[a-zA-Z0-9_]+$/, 'solo letras, números y _');
const password = z.string().min(8, 'mínimo 8 caracteres').max(128).refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), 'debe incluir letras y números');
const email = z.string().trim().toLowerCase().email('email no válido').max(200);

async function issueEmailToken(userId: string, kind: 'verify' | 'reset') {
  const token = randomToken(32);
  const ttl = kind === 'verify' ? '48 hours' : '1 hour';
  await pool.query('UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND kind = $2 AND used_at IS NULL', [userId, kind]);
  await pool.query(`INSERT INTO email_tokens(token_hash, user_id, kind, expires_at) VALUES ($1,$2,$3, now() + interval '${ttl}')`, [sha256(token), userId, kind]);
  return token;
}

async function sendVerification(userId: string, to: string) {
  const token = await issueEmailToken(userId, 'verify');
  const link = `${config.appOrigin}/verificar?token=${token}`;
  await sendMail(to, 'Verifica tu cuenta de AnimeArena', `Confirma tu correo abriendo este enlace (caduca en 48 h):\n${link}`, link);
}

authRouter.post('/register', strictLimiter, async (req, res) => {
  const body = z
    .object({ email, username, password, timezone: z.string().max(64).optional() })
    .parse(req.body);
  const tz = body.timezone && isValidTimezone(body.timezone) ? body.timezone : 'Europe/Madrid';
  const exists = await one('SELECT email = $1 AS same_email FROM users WHERE email = $1 OR username = $2 LIMIT 1', [body.email, body.username]);
  if (exists) throw conflict(exists.same_email ? 'Ese email ya está registrado' : 'Ese nombre de usuario ya existe');
  const hash = await hashPassword(body.password);
  const role = config.adminEmails.includes(body.email) ? 'admin' : 'user';
  const user = await tx(async (c) => {
    const u = await one('INSERT INTO users(email, username, password_hash, timezone, role) VALUES ($1,$2,$3,$4,$5) RETURNING id', [body.email, body.username, hash, tz, role], c);
    await grantDefaultCosmetics(u.id, c);
    return u;
  }).catch((e) => {
    if (e.code === '23505') throw conflict('Email o usuario ya registrado');
    throw e;
  });
  await sendVerification(user.id, body.email);
  await createSession(user.id, req, res);
  res.status(201).json({ user: await getMe(user.id) });
});

authRouter.post('/login', strictLimiter, async (req, res) => {
  const body = z.object({ login: z.string().trim().min(1).max(200), password: z.string().min(1).max(128) }).parse(req.body);
  const u = await one('SELECT id, password_hash, banned_at FROM users WHERE email = $1 OR username = $1', [body.login.toLowerCase()]);
  // Always run a hash comparison to keep timing similar for unknown users
  const ok = await verifyPassword(body.password, u?.password_hash ?? 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
  if (!u || !ok) throw unauthorized('Usuario o contraseña incorrectos');
  if (u.banned_at) throw new HttpError(403, 'Esta cuenta está suspendida');
  await createSession(u.id, req, res);
  res.json({ user: await getMe(u.id) });
});

authRouter.post('/logout', async (req, res) => {
  if (req.sessionTokenHash) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [req.sessionTokenHash]);
  res.clearCookie(config.cookieName, { path: '/' });
  res.json({ ok: true });
});

authRouter.post('/logout-all', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE user_id = $1', [req.user!.id]);
  res.clearCookie(config.cookieName, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({ user: await getMe(req.user.id) });
});

authRouter.post('/verify-email', strictLimiter, async (req, res) => {
  const { token } = z.object({ token: z.string().min(10).max(200) }).parse(req.body);
  const row = await one(
    `UPDATE email_tokens SET used_at = now()
      WHERE token_hash = $1 AND kind = 'verify' AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [sha256(token)],
  );
  if (!row) throw badRequest('El enlace no es válido o ha caducado');
  await pool.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [row.user_id]);
  res.json({ ok: true });
});

authRouter.post('/resend-verification', requireAuth, strictLimiter, async (req, res) => {
  if (req.user!.emailVerified) return res.json({ ok: true });
  await sendVerification(req.user!.id, req.user!.email);
  res.json({ ok: true });
});

authRouter.post('/forgot-password', strictLimiter, async (req, res) => {
  const body = z.object({ email }).parse(req.body);
  const u = await one('SELECT id, email FROM users WHERE email = $1 AND banned_at IS NULL', [body.email]);
  if (u) {
    const token = await issueEmailToken(u.id, 'reset');
    const link = `${config.appOrigin}/restablecer?token=${token}`;
    await sendMail(u.email, 'Restablece tu contraseña de AnimeArena', `Para elegir una contraseña nueva abre este enlace (caduca en 1 hora):\n${link}\n\nSi no lo has pedido, ignora este mensaje.`, link);
  }
  // Same answer whether or not the email exists
  res.json({ ok: true });
});

authRouter.post('/reset-password', strictLimiter, async (req, res) => {
  const body = z.object({ token: z.string().min(10).max(200), password }).parse(req.body);
  const row = await one(
    `UPDATE email_tokens SET used_at = now()
      WHERE token_hash = $1 AND kind = 'reset' AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [sha256(body.token)],
  );
  if (!row) throw badRequest('El enlace no es válido o ha caducado');
  const hash = await hashPassword(body.password);
  await pool.query('UPDATE users SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $2', [hash, row.user_id]);
  // Invalidate every existing session
  await pool.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
  res.json({ ok: true });
});

authRouter.post('/change-password', requireAuth, strictLimiter, async (req, res) => {
  const body = z.object({ current: z.string().min(1).max(128), password }).parse(req.body);
  const u = await one('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
  if (!(await verifyPassword(body.current, u.password_hash))) throw badRequest('La contraseña actual no es correcta');
  await pool.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [await hashPassword(body.password), req.user!.id]);
  await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user!.id, req.sessionTokenHash]);
  res.json({ ok: true });
});
