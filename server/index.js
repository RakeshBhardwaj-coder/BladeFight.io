import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server as ColyseusServer, matchMaker } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { leaderboardStore } from './leaderboard/LeaderboardStore.js';
import { createProgressionRouter } from './routes/progression.js';
import { BladeRoom } from './rooms/BladeRoom.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function buildAllowedOriginChecker() {
  const extra = String(process.env.COLYSEUS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const exactSet = new Set([
    'https://rakeshbhardwaj.itch.io',
    'https://html-classic.itch.zone',
    'https://html.itch.zone',
    'https://playbladefight.web.app',
    'https://playbladefight.firebaseapp.com',
    ...extra,
  ]);

  return (origin, callback) => {
    if (!origin) return callback(null, true);
    if (
      exactSet.has(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
      /^https:\/\/[a-z0-9.-]+\.(run\.app|web\.app|firebaseapp\.com|itch\.io|itch\.zone|hwcdn\.net)$/i.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(null, true);
  };
}

export async function startServer() {
  let firebaseProject = process.env.FIREBASE_PROJECT_ID || '';
  try {
    const cfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));
    if (cfg?.projectId) firebaseProject = String(cfg.projectId);
  } catch {
    // Ignore if config missing
  }

  const corsMiddleware = cors({
    origin: buildAllowedOriginChecker(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  const healthHandler = async (_req, res) => {
    let activeRooms = 0;
    try {
      const rooms = await matchMaker.query({ name: 'blade_room' });
      activeRooms = rooms.length;
    } catch {
      activeRooms = 0;
    }
    res.json({
      ok: true,
      status: 'ok',
      engine: 'colyseus-v0.18',
      activeRooms,
      uptimeSec: Math.round(process.uptime()),
      firebaseProject,
    });
  };

  let vite = null;
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
  }

  // Configure Colyseus v0.18 matchmaker CORS cleanly:
  // Never emit `Access-Control-Allow-Origin: *` alongside `Access-Control-Allow-Credentials: true`
  // (browsers immediately reject that combination with `TypeError: Failed to fetch`).
  matchMaker.controller.standardHttpStatus = true;
  matchMaker.controller.getCorsHeaders = (headers) => {
    const origin = headers?.get?.('origin') || '';
    if (origin && origin !== 'null') {
      return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        Vary: 'Origin',
      };
    }
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Credentials': 'false',
    };
  };

  const httpServer = http.createServer();
  const gameServer = new ColyseusServer({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 15000,
      pingMaxRetries: 4,
    }),
    express: async (app) => {
      app.set('trust proxy', true);
      app.use((req, res, next) => {
        if (req.originalUrl.startsWith('/matchmake')) return next();
        return corsMiddleware(req, res, next);
      });
      app.use(express.json({ limit: '64kb' }));
      app.use('/api/progression', createProgressionRouter());

      // Keep-alive health endpoints for Render / Koyeb / Railway / Fly.io / AI Studio
      app.get('/health', healthHandler);
      app.get('/api/health', healthHandler);

      // Public joinable Colyseus room directory (6-char room codes + maps)
      app.get('/api/rooms', async (_req, res) => {
        try {
          const listings = await matchMaker.query({ name: 'blade_room', private: false, locked: false });
          const rooms = listings.map((r) => ({
            roomId: r.roomId,
            roomCode: r.metadata?.roomCode || r.roomId,
            mapId: r.metadata?.mapId || 'deep_moss',
            mode: r.metadata?.mode || 'battle_arena',
            hostName: r.metadata?.hostName || 'Warrior',
            phase: r.metadata?.phase || 'playing',
            clients: r.clients || 0,
            maxClients: r.maxClients || 10,
            isPrivate: Boolean(r.metadata?.isPrivate),
          }));
          res.json({ rooms });
        } catch (err) {
          res.status(500).json({ rooms: [], error: err?.message || 'Failed to query rooms' });
        }
      });

      app.get('/api/leaderboard', (req, res) => {
        const metric = String(req.query.metric || 'bestScore');
        const limit = Number(req.query.limit) || 25;
        res.json({ entries: leaderboardStore.getTop(metric, limit) });
      });

      app.post('/api/leaderboard', (req, res) => {
        const body = req.body || {};
        if (!body.name || typeof body.score !== 'number') {
          res.status(400).json({ error: 'Invalid leaderboard payload' });
          return;
        }
        const saved = leaderboardStore.recordMatchResult({
          name: body.name,
          score: body.score,
          survivalTime: body.survivalTime,
          kills: body.kills,
          bossKills: body.bossKills,
          characterId: body.characterId,
          authoritative: false,
        });
        res.json({ entry: saved });
      });

      const publicDir = path.resolve(process.cwd(), 'public');
      if (fs.existsSync(publicDir)) {
        app.use(express.static(publicDir));
      }
      const srcAssetsDir = path.resolve(process.cwd(), 'src/assets');
      if (fs.existsSync(srcAssetsDir)) {
        app.use('/src/assets', express.static(srcAssetsDir));
      }

      if (!IS_PROD && vite) {
        app.use((req, res, next) => {
          if (req.originalUrl.startsWith('/matchmake') || req.originalUrl.startsWith('/api')) {
            return next();
          }
          return vite.middlewares(req, res, next);
        });
      } else {
        const distDir = path.resolve(process.cwd(), 'dist');
        if (fs.existsSync(distDir)) {
          app.use(express.static(distDir));
        }
      }
    },
  });

  gameServer.define('blade_room', BladeRoom).filterBy(['roomCode']);

  await gameServer.listen(PORT, '0.0.0.0');

  // Prepend proxy-header sanitizer BEFORE Colyseus's own prepended request listener:
  // Multi-hop proxies (Cloud Run / Cloudflare / Render / Nginx) may send comma-separated
  // `x-forwarded-proto: https, http`, which would otherwise break URL parsing in Colyseus's router.
  httpServer.prependListener('request', (req) => {
    const rawProto = req.headers['x-forwarded-proto'];
    if (typeof rawProto === 'string' && rawProto.includes(',')) {
      req.headers['x-forwarded-proto'] = rawProto.split(',')[0].trim();
    }
    const rawHost = req.headers['x-forwarded-host'];
    if (typeof rawHost === 'string' && rawHost.includes(',')) {
      req.headers['x-forwarded-host'] = rawHost.split(',')[0].trim();
    }
  });

  // Register SPA / Headless fallback AFTER Colyseus has mounted `/matchmake/*` routes on the Express app!
  const expressApp = gameServer.transport.getExpressApp();
  if (!IS_PROD && vite) {
    expressApp.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/matchmake') || req.originalUrl.startsWith('/api')) {
        return next();
      }
      try {
        const templatePath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(templatePath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distIndex = path.join(distDir, 'index.html');
    const hasDistBundle = fs.existsSync(distIndex);

    expressApp.get('*', (req, res, next) => {
      if (req.originalUrl.startsWith('/matchmake') || req.originalUrl.startsWith('/api')) {
        return next();
      }
      if (hasDistBundle) {
        res.sendFile(distIndex);
        return;
      }
      // Headless backend-only deploy (e.g. Render / Koyeb / Fly.io free tier serving https://playbladefight.web.app)
      res.json({
        ok: true,
        service: 'BladeFight Colyseus v0.18 Server',
        frontend: 'https://rakeshbhardwaj.itch.io/bladefight',
        health: '/health',
        rooms: '/api/rooms',
      });
    });
  }

  // Optional free-tier keep-alive heartbeat when RENDER_EXTERNAL_URL or KEEP_ALIVE_URL is set
  const keepAliveBase = String(process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (IS_PROD && keepAliveBase && /^https?:\/\//i.test(keepAliveBase)) {
    const pingIntervalMs = Math.max(60_000, Number(process.env.KEEP_ALIVE_INTERVAL_MS) || 780_000);
    const timer = setInterval(() => {
      fetch(`${keepAliveBase}/health`).catch(() => {});
    }, pingIntervalMs);
    timer.unref?.();
  }

  console.log(`\n  BladeFight Colyseus v0.18 + Express server ready:`);
  console.log(`  ➜  Local:   http://localhost:${PORT}/`);
  console.log(`  ➜  Health:  http://localhost:${PORT}/health`);
  console.log(`  ➜  Mode:    ${IS_PROD ? 'production' : 'development'}\n`);
}
