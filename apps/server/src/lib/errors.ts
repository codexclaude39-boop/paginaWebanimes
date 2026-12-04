import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { pool } from './db.js';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}
export const badRequest = (m: string) => new HttpError(400, m);
export const unauthorized = (m = 'Debes iniciar sesión') => new HttpError(401, m);
export const forbidden = (m = 'No tienes permiso') => new HttpError(403, m);
export const notFound = (m = 'No encontrado') => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

export async function logError(source: string, err: unknown, context?: Record<string, unknown>, level = 'error') {
  const e = err instanceof Error ? err : new Error(String(err));
  if (!process.env.VITEST) console.error(`[${source}]`, e.message);
  try {
    await pool.query('INSERT INTO error_logs(level, source, message, stack, context) VALUES ($1,$2,$3,$4,$5)', [
      level,
      source,
      e.message.slice(0, 2000),
      e.stack?.slice(0, 8000) ?? null,
      context ? JSON.stringify(context) : null,
    ]);
  } catch {
    /* never throw from the logger */
  }
}

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return res.status(400).json({ error: first ? `${first.path.join('.') || 'dato'}: ${first.message}` : 'Datos no válidos' });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Archivo demasiado grande' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON no válido' });
  void logError('http', err, { path: req.path, method: req.method });
  res.status(500).json({ error: 'Error interno del servidor' });
}
