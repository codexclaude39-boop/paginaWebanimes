import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@animearena/shared';
import { config } from './config.js';
import { errorHandler, notFound } from './lib/errors.js';
import { adminRouter } from './modules/admin/routes.js';
import { authRouter } from './modules/auth/routes.js';
import { csrfGuard, loadUser } from './modules/auth/session.js';
import { attachSockets } from './modules/rooms/socket.js';
import { roomsRouter } from './modules/rooms/routes.js';
import { animesRouter, statsRouter } from './modules/stats/routes.js';
import { assetsRouter, usersRouter } from './modules/users/routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'", 'ws:', 'wss:'],
          'style-src': ["'self'", "'unsafe-inline'"],
          'font-src': ["'self'", 'data:'],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.isTest ? 100_000 : 400,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Demasiadas peticiones' },
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', apiLimiter, loadUser, csrfGuard);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/assets', assetsRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api/stats', statsRouter);
  app.use('/api/animes', animesRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api', (_req, _res, next) => next(notFound('Ruta no encontrada')));

  // user uploads (already re-encoded to WebP)
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      maxAge: '30d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
      },
    }),
  );

  // production: serve the built SPA
  if (fs.existsSync(path.join(config.webDist, 'index.html'))) {
    app.use(express.static(config.webDist, { maxAge: '1h', index: false }));
    app.get(/^\/(?!api|uploads|socket\.io).*/, (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}

export function createServer() {
  const app = createApp();
  const server = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: { origin: config.allowedOrigins, credentials: true },
    pingInterval: 10_000,
    pingTimeout: 8_000,
    maxHttpBufferSize: 20_000,
  });
  attachSockets(io);
  return { app, server, io };
}
