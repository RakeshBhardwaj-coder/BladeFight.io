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

## Free-Tier Colyseus v0.18 Server + Firebase Hosting (`playbladefight.web.app`)

Firebase Hosting serves only the static frontend (`dist/`). To enable Create Private Room & Play with Friends on `https://playbladefight.web.app`, deploy the Colyseus v0.18 server on a free tier (Render recommended — no credit card required) and point Firebase Hosting to it:

### Step 1 — Deploy the Free-Tier Colyseus Server (Render)
1. Push this repo to GitHub.
2. Open [https://dashboard.render.com/blueprints](https://dashboard.render.com/blueprints) → **New Blueprint Instance** → select your repo.
3. Render automatically reads `render.yaml` (`plan: free`, `npm run start:server`, `/health` check, CORS for `https://playbladefight.web.app`).
4. Copy your live server URL, e.g. `https://bladefight-server.onrender.com` (WebSocket URL: `wss://bladefight-server.onrender.com`).

*(Alternative free tiers: `Dockerfile` works directly on **Koyeb** and **Railway**, and `fly.toml` works with `fly launch` on **Fly.io**.)*

### Step 2 — Connect `playbladefight.web.app` & Deploy Firebase Hosting
1. Create `.env.production` in the project root (or copy `.env.production.example`):
   ```env
   VITE_COLYSEUS_URL=wss://bladefight-server.onrender.com
   ```
2. Build and deploy to Firebase Hosting:
   ```bash
   npm run build
   firebase deploy --only hosting
   ```
*(Tip: You can also test a newly deployed server URL right away without rebuilding by opening `https://playbladefight.web.app/?server=wss://bladefight-server.onrender.com`.)*

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Colyseus v0.18 + Express + Vite dev server on `http://localhost:3000` |
| `npm run start:server` | Runs the standalone Colyseus v0.18 production server (used by Render/Koyeb/Fly.io) |
| `npm run build` | Builds the production client bundle into `dist/` |
| `npm run lint` | Runs TypeScript checks (`tsc --noEmit`) |
| `npm start` | Starts the production Node server |
