# BladeFight.io

A fast-paced, authoritative top-down multiplayer survival arena built with React, TypeScript, Phaser, Express, and **Colyseus v0.18** — featuring orbiting blades, boss battles, customizable faces/swords, object pooling for zero mid-game GC lag, and direct invite links on `https://playbladefight.web.app`.

---

## Quick Start in VS Code

1. Open the project folder in VS Code.
2. Install dependencies (required once so `tsx`, Colyseus, and Vite are installed locally):
   ```bash
   npm install
   ```
3. Start the full-stack dev server (Colyseus v0.18 + Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```
4. Open **[http://localhost:3000](http://localhost:3000)**.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Colyseus v0.18 + Express + Vite dev server on `http://localhost:3000` |
| `npm run dev:vite` | Runs standalone Vite frontend dev server |
| `npm run build` | Builds the production client bundle into `dist/` |
| `npm run lint` | Runs TypeScript checks (`tsc --noEmit`) |
| `npm start` | Starts the production Colyseus v0.18 + Express server |

---

## Deploy to Firebase Hosting (`playbladefight.web.app`)

1. Set `VITE_COLYSEUS_URL=wss://<your-colyseus-server-host>` in `.env.production` (for Render, Koyeb, Railway, or Fly.io).
2. Build and deploy the frontend:
   ```bash
   npm run build
   firebase deploy --only hosting
   ```

## Environment Variables

Copy `.env.example` to `.env` if you want to customize local settings:
- `PORT`: Server port (default: `3000`)
- `VITE_COLYSEUS_URL`: WebSocket URL of your Colyseus v0.18 server (empty = same origin; e.g. `wss://your-server.onrender.com`)
- `COLYSEUS_ALLOWED_ORIGINS`: Comma-separated allowed CORS origins (includes `https://playbladefight.web.app` and `http://localhost:*`)
