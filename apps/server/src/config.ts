import 'dotenv/config';
import path from 'node:path';

const env = process.env;
const isProd = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test' || !!env.VITEST;

export const config = {
  isProd,
  isTest,
  port: Number(env.PORT ?? 4000),
  databaseUrl: isTest
    ? env.TEST_DATABASE_URL ?? 'postgres://anime:anime@localhost:5432/animearena_test'
    : env.DATABASE_URL ?? 'postgres://anime:anime@localhost:5432/animearena',
  /** public origin of the web app, used for links in emails */
  appOrigin: env.APP_ORIGIN ?? 'http://localhost:5173',
  allowedOrigins: (env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://localhost:4000,http://127.0.0.1:5173,http://127.0.0.1:4000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  sessionDays: 30,
  cookieName: 'aa_session',
  uploadDir: path.resolve(env.UPLOAD_DIR ?? path.join(process.cwd(), 'uploads')),
  webDist: env.WEB_DIST ? path.resolve(env.WEB_DIST) : path.resolve(process.cwd(), '../web/dist'),
  smtp: env.SMTP_HOST
    ? {
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT ?? 587),
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
        from: env.SMTP_FROM ?? 'AnimeArena <no-reply@animearena.local>',
      }
    : null,
  ai: {
    enabled: !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) && env.AI_ENABLED !== 'false' && !isTest,
    model: env.AI_MODEL ?? 'claude-opus-5-5',
    /** minimum approved questions per (anime, type, difficulty) before the worker generates more */
    targetInventory: Number(env.AI_TARGET_INVENTORY ?? 25),
    intervalMinutes: Number(env.AI_INTERVAL_MINUTES ?? 30),
    batchSize: Number(env.AI_BATCH_SIZE ?? 6),
    autoApprove: env.AI_AUTO_APPROVE === 'true',
  },
  game: {
    countdownMs: isTest ? 30 : 3000,
    revealMs: isTest ? 30 : 4500,
    leaderboardMs: isTest ? 40 : 9000,
    abandonAfterMs: isTest ? 300 : 90_000,
    /** network grace accepted after the deadline */
    graceMs: 250,
    /** time scale for question timers (tests run faster) */
    timeScale: isTest ? Number(env.TEST_TIME_SCALE ?? 0.05) : 1,
  },
  adminEmails: (env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
};
