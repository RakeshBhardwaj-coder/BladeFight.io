import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';
import { leaderboardStore } from './leaderboard/LeaderboardStore.js';
import { createProgressionRouter } from './routes/progression.js';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

export async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  app.use('/api/progression', createProgressionRouter());

  let firebaseProject = process.env.FIREBASE_PROJECT_ID || '';
  try {
    const cfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));
    if (cfg?.projectId) firebaseProject = String(cfg.projectId);
  } catch {
    // Ignore if config missing
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      engine: 'photon-realtime-core',
      firebaseProject,
      crazygamesEnabled: process.env.CRAZYGAMES_ENABLED === 'true',
    });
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
  app.use(express.static(publicDir));
  const srcAssetsDir = path.resolve(process.cwd(), 'src/assets');
  app.use('/src/assets', express.static(srcAssetsDir));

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

    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      try {
        const templatePath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(templatePath, 'utf-8');
        const html = await vite.transformIndexHtml(url, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        if (vite) {
          vite.ssrFixStacktrace(e);
        }
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  await new Promise((resolve) => httpServer.listen(PORT, '0.0.0.0', resolve));
  console.log(`\n  🎮 BladeFight.io ready for VS Code / local development:`);
  console.log(`  ➜  Local:   http://localhost:${PORT}/`);
  console.log(`  ➜  Network: http://0.0.0.0:${PORT}/ (${IS_PROD ? 'production' : 'development'})\n`);
}
