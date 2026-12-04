import type { NextFunction, Request, Response } from 'express';
import { config } from '../../config.js';
import { one, pool } from '../../lib/db.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { forbidden, unauthorized } from '../../lib/errors.js';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  timezone: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionTokenHash?: string;
    }
  }
}

export async function createSession(userId: string, req: Request, res: Response) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.sessionDays * 86_400_000);
  await pool.query('INSERT INTO sessions(token_hash, user_id, expires_at, user_agent, ip) VALUES ($1,$2,$3,$4,$5)', [
    sha256(token),
    userId,
    expires,
    (req.headers['user-agent'] ?? '').slice(0, 300),
    req.ip ?? null,
  ]);
  setSessionCookie(res, token, expires);
  return token;
}

export function setSessionCookie(res: Response, token: string, expires: Date) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    expires,
    path: '/',
  });
}

export async function userFromToken(token: string | undefined): Promise<(AuthUser & { tokenHash: string }) | null> {
  if (!token || token.length > 200) return null;
  const tokenHash = sha256(token);
  const row = await one(
    `SELECT u.id, u.email, u.username, u.role, u.email_verified_at, u.timezone, u.banned_at, s.expires_at, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1`,
    [tokenHash],
  );
  if (!row || new Date(row.expires_at) < new Date() || row.banned_at) return null;
  // sliding expiration, at most one write per hour
  if (Date.now() - new Date(row.last_seen_at).getTime() > 3_600_000) {
    void pool.query(`UPDATE sessions SET last_seen_at = now(), expires_at = now() + interval '${config.sessionDays} days' WHERE token_hash = $1`, [tokenHash]);
  }
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    emailVerified: !!row.email_verified_at,
    timezone: row.timezone,
    tokenHash,
  };
}

export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  try {
    const u = await userFromToken(req.cookies?.[config.cookieName]);
    if (u) {
      const { tokenHash, ...user } = u;
      req.user = user;
      req.sessionTokenHash = tokenHash;
    }
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin') return next(forbidden());
  next();
}

/**
 * CSRF defence in depth: SameSite=Lax cookies + a custom header that cross-site forms cannot set
 * + Origin check when the browser sends it.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'animearena') return next(forbidden('Petición no permitida'));
  const origin = req.headers.origin;
  if (origin && !config.allowedOrigins.includes(origin) && !config.isTest) return next(forbidden('Origen no permitido'));
  next();
}
