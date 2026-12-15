import { Client } from '@colyseus/sdk';
import { SHARED_ARENA_RADIUS, applyBladeMovement } from '../../shared/bladePhysics.ts';
import { PlayerInput } from '../../shared/bladeSchema.ts';
import { ARENA_MAPS, MAX_ROOM_PARTICIPANTS } from '../data/gameConfig.js';
import {
  buildShareLink,
  clearBrowserRoomUrl,
  normalizeMapId,
  normalizeRoomCode,
  syncBrowserRoomUrl,
} from './shareLinks.js';
import { createPeerFallbackRoom, joinPeerFallbackRoom } from './PeerRoomFallback.js';

const ROOM_TYPE = 'blade_room';
const SESSION_STORAGE_KEY = 'blade_fight_colyseus_session_v1';
const SERVER_OVERRIDE_STORAGE_KEY = 'blade_fight_colyseus_server_override_v1';
const DEFAULT_LIVE_COLYSEUS_URL = 'wss://bladefight-server.onrender.com';

function isStaticFrontendWithoutColyseus() {
  if (typeof window === 'undefined') return false;
  if (getConfiguredRemoteEndpoint()) return false;
  const host = String(window.location?.hostname || '').toLowerCase();
  return /\.(web\.app|firebaseapp\.com|itch\.io|itch\.zone|hwcdn\.net|github\.io|netlify\.app)$/i.test(host);
}

function normalizeEndpointUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^http/i, 'ws');
  }
  if (/^wss?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const secure = typeof window !== 'undefined' && window.location?.protocol === 'https:';
  return `${secure ? 'wss' : 'ws'}://${trimmed}`;
}

function readDynamicServerOverride() {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search || '');
    const fromQuery = String(params.get('server') || '').trim();
    if (fromQuery) {
      if (fromQuery.toLowerCase() === 'reset' || fromQuery.toLowerCase() === 'clear') {
        window.localStorage?.removeItem?.(SERVER_OVERRIDE_STORAGE_KEY);
        return '';
      }
      const normalized = normalizeEndpointUrl(fromQuery);
      if (normalized) {
        window.localStorage?.setItem?.(SERVER_OVERRIDE_STORAGE_KEY, normalized);
        return normalized;
      }
    }
    const stored = String(window.localStorage?.getItem?.(SERVER_OVERRIDE_STORAGE_KEY) || '').trim();
    return normalizeEndpointUrl(stored);
  } catch {
    return '';
  }
}

function getSameOriginWsEndpoint() {
  if (typeof window !== 'undefined' && window.location?.host && /^https?:$/i.test(window.location.protocol)) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}`;
  }
  return '';
}

function getConfiguredRemoteEndpoint() {
  const overrideUrl = readDynamicServerOverride();
  const envUrl = normalizeEndpointUrl(import.meta.env.VITE_COLYSEUS_URL);
  const host = typeof window !== 'undefined' ? String(window.location?.hostname || '').toLowerCase() : '';
  const isLiveStaticHost =
    host === 'playbladefight.web.app' ||
    host === 'playbladefight.firebaseapp.com' ||
    /(^|\.)(itch\.io|itch\.zone|hwcdn\.net)$/i.test(host);
  const raw = overrideUrl || envUrl || (isLiveStaticHost ? DEFAULT_LIVE_COLYSEUS_URL : '');
  if (!raw) return '';
  // Avoid Mixed Content blocks when an https:// page has a non-local ws:// env URL
  if (
    typeof window !== 'undefined' &&
    window.location?.protocol === 'https:' &&
    /^ws:\/\//i.test(raw) &&
    !/^ws:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(raw)
  ) {
    return raw.replace(/^ws:/i, 'wss:');
  }
  return raw;
}

function resolveColyseusEndpoint() {
  const remote = getConfiguredRemoteEndpoint();
  if (remote) return remote;
  return getSameOriginWsEndpoint() || 'ws://localhost:3000';
}

function resolveCandidateEndpoints(primaryEndpoint) {
  const candidates = [];
  const add = (url) => {
    const clean = normalizeEndpointUrl(url);
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  add(primaryEndpoint || resolveColyseusEndpoint());

  const configuredRemote = getConfiguredRemoteEndpoint();
  if (configuredRemote) add(configuredRemote);

  const sameOrigin = getSameOriginWsEndpoint();
  // Only fall back to same-origin on localhost / non-Firebase-static hosts
  if (sameOrigin && (typeof window === 'undefined' || !/web\.app$|firebaseapp\.com$/i.test(window.location?.hostname || ''))) {
    add(sameOrigin);
  }

  // Local VS Code convenience: if frontend is opened on another local port (e.g. Vite 5173 or Live Server 5500),
  // automatically fall back to the local Colyseus server ports.
  if (typeof window !== 'undefined') {
    const host = window.location?.hostname || '';
    const proto = window.location?.protocol || '';
    if (proto === 'file:' || host === 'localhost' || host === '127.0.0.1') {
      add('ws://localhost:3000');
      add('ws://127.0.0.1:3000');
      add('ws://localhost:2567');
    }
  }

  return candidates;
}

function endpointToHttpBase(wsEndpoint) {
  const clean = normalizeEndpointUrl(wsEndpoint || resolveColyseusEndpoint());
  return clean.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/+$/, '');
}

async function safeColyseusFetch(input, init = {}) {
  const urlStr = typeof input === 'string' ? input : input?.url || String(input);
  let isSameOrigin = false;
  try {
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      const target = new URL(urlStr, window.location.href);
      isSameOrigin = target.origin === window.location.origin;
    }
  } catch {
    isSameOrigin = false;
  }

  // Strip Colyseus HTTP helper's non-standard `query`/`params` keys and avoid
  // `credentials: 'include'` on cross-origin / wildcard-CORS responses which causes
  // Chrome/Edge/Safari to reject with `TypeError: Failed to fetch`.
  const { query: _q, params: _p, ...rest } = init || {};
  const cleanInit = {
    ...rest,
    credentials: isSameOrigin ? 'same-origin' : 'omit',
    mode: isSameOrigin ? 'same-origin' : 'cors',
  };

  const res = await fetch(urlStr, cleanInit);

  // Detect static Firebase Hosting / CDN responses (405 or HTML SPA fallback on /matchmake/*)
  if (/\/matchmake\//i.test(urlStr)) {
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 405 || ct.includes('text/html')) {
      const err = new Error('STATIC_HOST_NO_COLYSEUS');
      err.code = 'STATIC_HOST_NO_COLYSEUS';
      throw err;
    }
  }

  return res;
}

function createColyseusClient(endpoint) {
  return new Client(endpoint, { fetchFn: safeColyseusFetch });
}

function isStaticHostError(err) {
  const msg = String(err?.message || err?.code || '');
  return /STATIC_HOST_NO_COLYSEUS|method not allowed/i.test(msg);
}

function isSeatExpiredError(err) {
  const code = Number(err?.code || 0);
  const msg = String(err?.message || err || '');
  return code === 524 || /seat reservation expired/i.test(msg);
}

function isColdStartOrNetworkError(err) {
  const msg = String(err?.message || err || '');
  const code = Number(err?.code || 0);
  if (code === 502 || code === 503 || code === 504 || code === 520 || code === 521 || code === 522) {
    return true;
  }
  return /failed to fetch|networkerror|load failed|fetch failed|econnrefused|err_connection|network request failed|bad gateway|service unavailable|gateway timeout|timed out/i.test(
    msg
  );
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatFriendlyNetworkError(err, fallbackMsg) {
  if (isStaticHostError(err)) {
    return 'No Colyseus game server is connected to this Firebase Hosting site yet. Deploy the free-tier Colyseus server (render.yaml) and set VITE_COLYSEUS_URL=wss://<your-service>.onrender.com in .env.production before running npm run build && firebase deploy.';
  }
  if (isSeatExpiredError(err)) {
    return 'Connection took too long and the room seat expired. Please try again.';
  }
  const raw = String(err?.message || '').trim();
  if (!isColdStartOrNetworkError(err)) {
    return raw || fallbackMsg;
  }
  if (typeof window !== 'undefined') {
    const host = window.location?.hostname || '';
    const proto = window.location?.protocol || '';
    if (proto === 'file:' || host === 'localhost' || host === '127.0.0.1') {
      return 'Cannot reach the multiplayer server. Make sure you started the app with "npm run dev" (port 3000).';
    }
    if (!getConfiguredRemoteEndpoint() && /web\.app$|firebaseapp\.com$/i.test(host)) {
      return 'No Colyseus game server is connected to playbladefight.web.app yet. Deploy render.yaml on Render (free tier) and set VITE_COLYSEUS_URL in .env.production before deploying to Firebase.';
    }
  }
  return 'Free-tier Colyseus server is waking up or unreachable. Please wait 10 seconds and try again.';
}

function randomMapId() {
  return ARENA_MAPS[Math.floor(Math.random() * ARENA_MAPS.length)]?.id || 'deep_moss';
}

function generateClientRoomCode(length = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

class BladeMultiplayerClient {
  constructor() {
    this.endpoint = resolveColyseusEndpoint();
    this.client = createColyseusClient(this.endpoint);
    this.room = null;
    this.inputHandle = null;
    this.listeners = new Map();
    this.lastError = '';
    this.lastRoomInfo = null;
    this._mapPhysicsCfg = { arenaRadius: SHARED_ARENA_RADIUS };
    this._pendingInput = {
      dx: 0,
      dy: 0,
      boost: false,
      dash: false,
      attack: false,
      block: false,
      aimAngle: 0,
    };
    this._lastTickNowMs = 0;
    this._inputAccumSec = 0;
    this._localPred = null;
    this._interpCache = new Map();
    this._desiredAccountLevel = 1;
    this._warmUpStarted = false;
    this._connectSeq = 0;
    this.objectiveState = { forgeZone: null, bounty: null };
    this.perkState = { perks: {}, pendingOffer: null };
    this.streakKills = 0;

    // Pre-warm remote free-tier Colyseus server (Render / Koyeb / Fly.io) in the background on page load
    if (typeof window !== 'undefined' && getConfiguredRemoteEndpoint()) {
      this.warmUpServer();
    }
  }

  warmUpServer(endpoint = this.endpoint) {
    if (this._warmUpStarted && endpoint === this.endpoint) return;
    if (endpoint === this.endpoint) this._warmUpStarted = true;
    const base = endpointToHttpBase(endpoint);
    if (!/^https?:\/\//i.test(base)) return;
    safeColyseusFetch(`${base}/health`, { method: 'GET', headers: { Accept: 'application/json' } }).catch(() => {});
  }

  async _withClientFallback(operation, { retrySeatExpired = true } = {}) {
    const configuredRemote = getConfiguredRemoteEndpoint();
    const candidates = resolveCandidateEndpoints(this.endpoint);
    let lastErr = null;

    for (let i = 0; i < candidates.length; i++) {
      const ep = candidates[i];
      const candidateClient = ep === this.endpoint ? this.client : createColyseusClient(ep);
      // Free-tier hosts (Render / Koyeb / Fly.io) can sleep after 15 min idle and need 1-3 retries while waking
      const maxAttempts = configuredRemote && ep === configuredRemote ? 3 : 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const result = await operation(candidateClient, ep);
          if (ep !== this.endpoint) {
            this.endpoint = ep;
            this.client = candidateClient;
          }
          this.emit('status', '');
          return result;
        } catch (err) {
          lastErr = err;
          if (isStaticHostError(err)) {
            break;
          }
          const canRetrySeat = retrySeatExpired && isSeatExpiredError(err) && attempt < 2;
          const canRetryNetwork = isColdStartOrNetworkError(err) && attempt < maxAttempts;
          if (!canRetrySeat && !canRetryNetwork) {
            if (!isColdStartOrNetworkError(err) && !isSeatExpiredError(err)) {
              this.emit('status', '');
              throw err;
            }
            break;
          }
          if (canRetrySeat) {
            this.emit('status', 'Refreshing room seat...');
            await sleepMs(250);
            continue;
          }
          this.emit('status', `Waking free-tier server... (${attempt}/${maxAttempts})`);
          this.warmUpServer(ep);
          await sleepMs(attempt * 3000);
        }
      }
    }

    this.emit('status', '');
    throw lastErr || new Error('Failed to fetch');
  }

  on(event, cb) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(cb);
    return () => this.listeners.get(event)?.delete(cb);
  }

  emit(event, payload) {
    this.listeners.get(event)?.forEach((cb) => {
      try {
        cb(payload);
      } catch {
        // Keep game loop resilient
      }
    });
  }

  _saveSessionMeta(room) {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return;
      const payload = {
        roomCode: room.state?.roomCode || room.roomId,
        mapId: room.state?.mapId || 'deep_moss',
        reconnectionToken: room.reconnectionToken || '',
        ts: Date.now(),
      };
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage failures
    }
  }

  _clearSessionMeta() {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
  }

  _cleanupActivePrediction() {
    this.inputHandle = null;
    this._lastTickNowMs = 0;
    this._inputAccumSec = 0;
    this._localPred = null;
    this._interpCache.clear();
  }

  _syncLocalPredictionFromServer(localPlayer, dt) {
    if (!localPlayer) {
      this._localPred = null;
      return;
    }
    const srvX = Number(localPlayer.x) || 0;
    const srvY = Number(localPlayer.y) || 0;
    const srvAlive = Boolean(localPlayer.alive);

    // Initialize or snap ONLY on first frame, respawn (dead -> alive), or extreme server warp (> 520px)
    if (!this._localPred || (!this._localPred.alive && srvAlive)) {
      this._localPred = {
        x: srvX,
        y: srvY,
        vx: Number(localPlayer.vx) || 0,
        vy: Number(localPlayer.vy) || 0,
        yaw: Number(localPlayer.yaw) || 0,
        orbitAngle: Number(localPlayer.orbitAngle) || 0,
        moveSpeed: Number(localPlayer.moveSpeed) || 260,
        swordOrbitSpeed: Number(localPlayer.swordOrbitSpeed) || 4.4,
        nitro: Number(localPlayer.nitro) || 100,
        boosting: Boolean(localPlayer.boosting),
        speedBoostTimer: Number(localPlayer.speedBoostTimer) || 0,
        dashTimer: Number(localPlayer.dashTimer) || 0,
        dashCooldown: Number(localPlayer.dashCooldown) || 0,
        dashDirX: Number(localPlayer.dashDirX) || 1,
        dashDirY: Number(localPlayer.dashDirY) || 0,
        isDashing: Boolean(localPlayer.isDashing),
        isSwinging: Boolean(localPlayer.isSwinging),
        swingTimer: Number(localPlayer.swingTimer) || 0,
        swingCooldown: Number(localPlayer.swingCooldown) || 0,
        swingAngle: Number(localPlayer.swingAngle) || 0,
        isBlocking: Boolean(localPlayer.isBlocking),
        parryWindow: Number(localPlayer.parryWindow) || 0,
        stunTimer: Number(localPlayer.stunTimer) || 0,
        alive: srvAlive,
        scale: Number(localPlayer.scale) || 1,
      };
      return;
    }

    const pred = this._localPred;
    pred.alive = srvAlive;
    pred.moveSpeed = Number(localPlayer.moveSpeed) || pred.moveSpeed || 260;
    pred.swordOrbitSpeed = Number(localPlayer.swordOrbitSpeed) || pred.swordOrbitSpeed || 4.4;
    pred.speedBoostTimer = Number(localPlayer.speedBoostTimer) || 0;
    pred.scale = Number(localPlayer.scale) || 1;
    pred.stunTimer = Number(localPlayer.stunTimer) || 0;

    if (!srvAlive) {
      pred.x = srvX;
      pred.y = srvY;
      pred.vx = 0;
      pred.vy = 0;
      return;
    }

    // Advance local prediction with the exact shared movement math
    applyBladeMovement(pred, this._pendingInput, this._mapPhysicsCfg, dt);

    // Smooth exponential reconciliation toward authoritative server position — eliminates rubberband teleporting
    const errX = srvX - pred.x;
    const errY = srvY - pred.y;
    const errDist = Math.hypot(errX, errY);
    if (errDist > 520) {
      pred.x = srvX;
      pred.y = srvY;
      pred.vx = Number(localPlayer.vx) || 0;
      pred.vy = Number(localPlayer.vy) || 0;
    } else if (errDist > 1.5) {
      // Slightly firmer correction when further off (e.g. knockback/clash), silky gentle when close
      const pullRate = errDist > 90 ? 14 : 8.5;
      const blend = 1 - Math.exp(-pullRate * dt);
      pred.x += errX * blend;
      pred.y += errY * blend;
    }

    // Keep nitro/dash timers gently aligned with server authority
    pred.nitro += ((Number(localPlayer.nitro) || 0) - pred.nitro) * Math.min(1, 10 * dt);
    if (Number.isFinite(localPlayer.orbitAngle)) {
      let diff = ((localPlayer.orbitAngle - pred.orbitAngle + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      pred.orbitAngle += diff * Math.min(1, 10 * dt);
    }
  }

  _stepRemoteInterpolation(dt) {
    if (!this.room?.state) return;
    const localSid = this.room.sessionId;
    const blend = 1 - Math.exp(-15 * dt);
    const activeKeys = new Set();

    const updateEntity = (prefix, id, e) => {
      const key = `${prefix}:${id}`;
      activeKeys.add(key);
      const sx = Number(e.x) || 0;
      const sy = Number(e.y) || 0;
      const so = Number(e.orbitAngle) || 0;
      const syaw = Number(e.yaw) || 0;
      const cur = this._interpCache.get(key);
      if (!cur) {
        this._interpCache.set(key, { x: sx, y: sy, orbitAngle: so, yaw: syaw, alive: Boolean(e.alive ?? true) });
        return;
      }
      const aliveNow = Boolean(e.alive ?? true);
      const jumpDist = Math.hypot(sx - cur.x, sy - cur.y);
      if ((!cur.alive && aliveNow) || jumpDist > 520) {
        cur.x = sx;
        cur.y = sy;
        cur.orbitAngle = so;
        cur.yaw = syaw;
      } else {
        cur.x += (sx - cur.x) * blend;
        cur.y += (sy - cur.y) * blend;
        let diffO = ((so - cur.orbitAngle + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (diffO < -Math.PI) diffO += Math.PI * 2;
        cur.orbitAngle += diffO * blend;
        let diffY = ((syaw - cur.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (diffY < -Math.PI) diffY += Math.PI * 2;
        cur.yaw += diffY * blend;
      }
      cur.alive = aliveNow;
    };

    this.room.state.players?.forEach((p, id) => {
      if (id !== localSid) updateEntity('p', id, p);
    });
    this.room.state.enemies?.forEach((e, id) => {
      updateEntity('e', id, e);
    });

    for (const k of this._interpCache.keys()) {
      if (!activeKeys.has(k)) this._interpCache.delete(k);
    }
  }

  _attachRoom(room, fallbackMapId = 'deep_moss') {
    this._cleanupActivePrediction();
    this.room = room;
    this.lastError = '';

    if (!room.isPeerRoom) {
      this.inputHandle = room.input({ type: PlayerInput, mode: 'reliable' });
    }

    room.onMessage('fx', (batch) => {
      if (Array.isArray(batch)) {
        for (let i = 0; i < batch.length; i++) {
          const ev = batch[i];
          if (ev?.t === 'kill_confirm' && ev.killerId === room.sessionId && typeof ev.streakKills === 'number') {
            this.streakKills = ev.streakKills;
          } else if (ev?.t === 'player_death' && ev.victimId === room.sessionId) {
            this.streakKills = 0;
          }
        }
        this.emit('fx', batch);
      }
    });
    room.onMessage('objective_state', (payload) => {
      this.objectiveState = {
        forgeZone: payload?.forgeZone || null,
        bounty: payload?.bounty || null,
      };
      this.emit('objective_state', this.objectiveState);
    });
    room.onMessage('perk_state', (payload) => {
      this.perkState = {
        perks: payload?.perks || {},
        pendingOffer: payload?.pendingOffer || null,
      };
      this.emit('perk_state', this.perkState);
    });
    room.onMessage('level_up', (payload) => {
      this.emit('level_up', payload);
    });
    room.onMessage('died', (payload) => {
      this.streakKills = 0;
      this.emit('died', payload);
      this.emit('player_killed', payload);
    });
    room.onMessage('match_end', (payload) => {
      this.emit('match_end', payload);
      this.emit('match_ended', payload);
    });
    room.onMessage('room_error', (payload) => {
      this.lastError = payload?.message || 'Room error';
      this.emit('room_error', payload);
    });

    room.onStateChange.once((state) => {
      const roomCode = normalizeRoomCode(state?.roomCode || room.roomId);
      const mapId = normalizeMapId(state?.mapId || fallbackMapId);
      this.lastRoomInfo = {
        roomId: room.roomId,
        roomCode,
        mapId,
        isPrivate: Boolean(state?.isPrivate),
        shareUrl: buildShareLink(roomCode, mapId),
      };
      syncBrowserRoomUrl(roomCode, mapId);
      this._saveSessionMeta(room);
      if (this._desiredAccountLevel > 1) {
        this.updateAccountLevel(this._desiredAccountLevel);
      }
    });

    room.onStateChange((state) => {
      this.emit('state', state);
    });

    room.onError((code, message) => {
      if (Number(code) === 524 || /seat reservation expired/i.test(String(message || ''))) {
        if (room.reconnection) {
          room.reconnection.enabled = false;
        }
        this._clearSessionMeta();
      }
      this.lastError = formatFriendlyNetworkError({ code, message }, 'Room connection error');
      this.emit('room_error', { code, message: this.lastError });
    });

    room.onLeave((code) => {
      if (this.room === room) {
        this._cleanupActivePrediction();
        this.room = null;
        this.emit('left', { code });
        this.emit('leave', { code });
      }
    });

    const initialCode = normalizeRoomCode(room.state?.roomCode || room.roomId);
    const initialMap = normalizeMapId(room.state?.mapId || fallbackMapId);
    this.lastRoomInfo = {
      roomId: room.roomId,
      roomCode: initialCode,
      mapId: initialMap,
      isPrivate: Boolean(room.state?.isPrivate),
      shareUrl: buildShareLink(initialCode, initialMap),
    };
    syncBrowserRoomUrl(initialCode, initialMap);
    this._saveSessionMeta(room);

    return room;
  }

  _buildJoinOptions(options = {}) {
    const mapId = options.mapId ? normalizeMapId(options.mapId) : randomMapId();
    return {
      username: options.username || 'Warrior',
      characterId: options.characterId || 'crimson_knight',
      colorTheme: options.colorTheme || '',
      skinId: options.skinId || 'molten_edge',
      accountLevel: Math.max(1, Math.floor(Number(options.accountLevel) || 1)),
      shopUpgrades: options.shopUpgrades || {},
      deathMessage: options.deathMessage || '',
      publicKillAnnounce: Boolean(options.publicKillAnnounce),
      mode: options.mode || 'battle_arena',
      mapId,
      map: mapId,
      isPrivate: Boolean(options.isPrivate),
      maxPlayers: Math.max(2, Math.min(MAX_ROOM_PARTICIPANTS, Number(options.maxPlayers) || MAX_ROOM_PARTICIPANTS)),
      roomCode: options.roomCode ? normalizeRoomCode(options.roomCode) : undefined,
    };
  }

  async _attachIfCurrent(seq, room, fallbackMapId) {
    if (!room) return null;
    if (seq !== this._connectSeq) {
      try {
        await room.leave?.(true);
      } catch {
        // Ignore cleanup failure for superseded attempt
      }
      return null;
    }
    return this._attachRoom(room, fallbackMapId);
  }

  async playOnline(options = {}) {
    return this.quickPlay(options);
  }

  async quickPlay(options = {}) {
    const seq = ++this._connectSeq;
    await this.leave(false);
    if (seq !== this._connectSeq) return null;

    const joinOpts = this._buildJoinOptions({
      ...options,
      isPrivate: false,
      roomCode: options.roomCode || generateClientRoomCode(6),
    });

    if (isStaticFrontendWithoutColyseus()) {
      try {
        this.emit('status', 'Creating online arena...');
        const peerRoom = await createPeerFallbackRoom(joinOpts);
        this.emit('status', '');
        return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
      } catch (err) {
        this.emit('status', '');
        this.lastError = formatFriendlyNetworkError(err, 'Could not connect to multiplayer arena');
        return null;
      }
    }

    try {
      const openRooms = await this.fetchOpenRooms(joinOpts.mode);
      if (seq !== this._connectSeq) return null;
      const preferred = openRooms.find(
        (r) => !r.isPrivate && r.clients < r.maxClients && (!options.mapId || r.mapId === joinOpts.mapId)
      );
      if (preferred) {
        const room = await this._withClientFallback((client) => client.joinById(preferred.roomId, joinOpts));
        return this._attachIfCurrent(seq, room, preferred.mapId || joinOpts.mapId);
      }
      const room = await this._withClientFallback((client) => client.create(ROOM_TYPE, joinOpts));
      return this._attachIfCurrent(seq, room, joinOpts.mapId);
    } catch (err) {
      if (seq !== this._connectSeq) return null;
      if (isStaticHostError(err) || isColdStartOrNetworkError(err)) {
        try {
          this.emit('status', 'Connecting direct peer room...');
          const peerRoom = await createPeerFallbackRoom(joinOpts);
          this.emit('status', '');
          return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
        } catch {
          this.emit('status', '');
        }
      }
      this.lastError = formatFriendlyNetworkError(err, 'Could not connect to multiplayer arena');
      return null;
    }
  }

  async createPublicRoom(options = {}) {
    const seq = ++this._connectSeq;
    await this.leave(false);
    if (seq !== this._connectSeq) return null;

    const joinOpts = this._buildJoinOptions({
      ...options,
      isPrivate: false,
      roomCode: options.roomCode || generateClientRoomCode(6),
    });

    if (isStaticFrontendWithoutColyseus()) {
      try {
        this.emit('status', 'Creating online room...');
        const peerRoom = await createPeerFallbackRoom(joinOpts);
        this.emit('status', '');
        return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
      } catch (err) {
        this.emit('status', '');
        this.lastError = formatFriendlyNetworkError(err, 'Failed to create public room');
        return null;
      }
    }

    try {
      const room = await this._withClientFallback((client) => client.create(ROOM_TYPE, joinOpts));
      return this._attachIfCurrent(seq, room, joinOpts.mapId);
    } catch (err) {
      if (seq !== this._connectSeq) return null;
      if (isStaticHostError(err) || isColdStartOrNetworkError(err)) {
        try {
          this.emit('status', 'Connecting direct peer room...');
          const peerRoom = await createPeerFallbackRoom(joinOpts);
          this.emit('status', '');
          return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
        } catch {
          this.emit('status', '');
        }
      }
      this.lastError = formatFriendlyNetworkError(err, 'Failed to create public room');
      return null;
    }
  }

  async createPrivateRoom(options = {}) {
    const seq = ++this._connectSeq;
    await this.leave(false);
    if (seq !== this._connectSeq) return null;

    const joinOpts = this._buildJoinOptions({
      ...options,
      isPrivate: true,
      roomCode: options.roomCode || generateClientRoomCode(6),
    });

    if (isStaticFrontendWithoutColyseus()) {
      try {
        this.emit('status', 'Creating private room...');
        const peerRoom = await createPeerFallbackRoom(joinOpts);
        this.emit('status', '');
        return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
      } catch (err) {
        this.emit('status', '');
        this.lastError = formatFriendlyNetworkError(err, 'Failed to create private room');
        return null;
      }
    }

    try {
      const room = await this._withClientFallback((client) => client.create(ROOM_TYPE, joinOpts));
      return this._attachIfCurrent(seq, room, joinOpts.mapId);
    } catch (err) {
      if (seq !== this._connectSeq) return null;
      if (isStaticHostError(err) || isColdStartOrNetworkError(err)) {
        try {
          this.emit('status', 'Connecting direct peer room...');
          const peerRoom = await createPeerFallbackRoom(joinOpts);
          this.emit('status', '');
          return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
        } catch {
          this.emit('status', '');
        }
      }
      this.lastError = formatFriendlyNetworkError(err, 'Failed to create private room');
      return null;
    }
  }

  async createInstantFriendsRoom(options = {}) {
    return this.createPrivateRoom(options);
  }

  async joinByCode(code, options = {}) {
    const cleanCode = normalizeRoomCode(code);
    if (cleanCode.length < 4) {
      this.lastError = 'Please enter a valid 6-character room code.';
      return null;
    }
    const seq = ++this._connectSeq;
    await this.leave(false);
    if (seq !== this._connectSeq) return null;

    const joinOpts = this._buildJoinOptions({ ...options, roomCode: cleanCode });

    if (isStaticFrontendWithoutColyseus()) {
      try {
        this.emit('status', `Joining room ${cleanCode}...`);
        const peerRoom = await joinPeerFallbackRoom(cleanCode, joinOpts);
        this.emit('status', '');
        return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
      } catch (err) {
        this.emit('status', '');
        this.lastError = err?.message || `Room ${cleanCode} has expired or was not found.`;
        return null;
      }
    }

    try {
      const room = await this._withClientFallback((client) => client.joinById(cleanCode, joinOpts));
      return this._attachIfCurrent(seq, room, joinOpts.mapId);
    } catch (err) {
      if (seq !== this._connectSeq) return null;
      if (isStaticHostError(err) || isColdStartOrNetworkError(err)) {
        try {
          this.emit('status', `Joining peer room ${cleanCode}...`);
          const peerRoom = await joinPeerFallbackRoom(cleanCode, joinOpts);
          this.emit('status', '');
          return this._attachIfCurrent(seq, peerRoom, joinOpts.mapId);
        } catch (peerErr) {
          this.emit('status', '');
          this.lastError = peerErr?.message || `Room ${cleanCode} has expired or was not found.`;
          return null;
        }
      }
      const raw = String(err?.message || '');
      if (/not found|404|locked|full|maxClients/i.test(raw)) {
        this.lastError = /locked|full|maxClients/i.test(raw)
          ? `Room ${cleanCode} is full.`
          : `Room ${cleanCode} has expired or was not found.`;
      } else {
        this.lastError = formatFriendlyNetworkError(err, `Could not join room ${cleanCode}.`);
      }
      return null;
    }
  }

  async joinByRoomId(roomId, options = {}) {
    return this.joinByCode(roomId, options);
  }

  async fetchOpenRooms(modeFilter = '') {
    if (isStaticFrontendWithoutColyseus()) return [];
    const candidates = resolveCandidateEndpoints(this.endpoint);
    for (let i = 0; i < candidates.length; i++) {
      const ep = candidates[i];
      try {
        const res = await safeColyseusFetch(`${endpointToHttpBase(ep)}/api/rooms`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) continue;
        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('json')) continue;
        const data = await res.json();
        if (ep !== this.endpoint) {
          this.endpoint = ep;
          this.client = createColyseusClient(ep);
        }
        const list = Array.isArray(data?.rooms) ? data.rooms : [];
        return modeFilter ? list.filter((r) => !r.mode || r.mode === modeFilter) : list;
      } catch {
        // Try next candidate endpoint
      }
    }
    return [];
  }

  async tryReconnect() {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return null;
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved?.reconnectionToken || Date.now() - (saved.ts || 0) > 60000) {
        this._clearSessionMeta();
        return null;
      }
      const room = await this._withClientFallback((client) => client.reconnect(saved.reconnectionToken), {
        retrySeatExpired: false,
      });
      return this._attachRoom(room, saved.mapId || 'deep_moss');
    } catch {
      this._clearSessionMeta();
      return null;
    }
  }

  /**
   * Called from Phaser's 60fps `update()` loop (zero React state updates!).
   * Steps smooth client-side local prediction, remote interpolation, and clean 60Hz network input sending.
   */
  tickFrame(nowMs, dx, dy, boost = false, dash = false, attack = false, block = false, aimAngle = 0) {
    if (!this.room) return;
    if (this.room.isPeerRoom) {
      this.room.tickLocalInput(dx, dy, Boolean(boost));
      return;
    }
    if (!this.inputHandle) return;

    const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : performance.now();
    const dt =
      this._lastTickNowMs > 0
        ? Math.min(0.05, Math.max(0.001, (now - this._lastTickNowMs) / 1000))
        : 1 / 60;
    this._lastTickNowMs = now;

    this._pendingInput.dx = dx;
    this._pendingInput.dy = dy;
    this._pendingInput.boost = Boolean(boost);
    if (dash) this._pendingInput.dash = true;
    if (attack) this._pendingInput.attack = true;
    this._pendingInput.block = Boolean(block);
    this._pendingInput.aimAngle = aimAngle || 0;

    // Advance smooth local prediction and remote entity interpolation
    const localPlayer = this.room.state?.players?.get?.(this.room.sessionId);
    this._syncLocalPredictionFromServer(localPlayer, dt);
    this._stepRemoteInterpolation(dt);

    // Emit network input at fixed 60Hz (capped at 2 packets per frame so tab-switch never bursts)
    const FIXED_DT = 1 / 60;
    this._inputAccumSec = Math.min(FIXED_DT * 2, this._inputAccumSec + dt);
    let sent = 0;
    while (this._inputAccumSec >= FIXED_DT && sent < 2) {
      this._inputAccumSec -= FIXED_DT;
      this.inputHandle.data.dx = this._pendingInput.dx;
      this.inputHandle.data.dy = this._pendingInput.dy;
      this.inputHandle.data.boost = this._pendingInput.boost;
      this.inputHandle.data.dash = this._pendingInput.dash;
      this.inputHandle.data.attack = this._pendingInput.attack;
      this.inputHandle.data.block = this._pendingInput.block;
      this.inputHandle.data.aimAngle = this._pendingInput.aimAngle;
      this.inputHandle.send();
      this._pendingInput.dash = false;
      this._pendingInput.attack = false;
      sent += 1;
    }
  }

  // Compatibility alias for callers using sendInput(dx, dy, boost)
  sendInput(dx, dy, boost = false, dash = false, attack = false, block = false, aimAngle = 0) {
    if (this.room?.isPeerRoom) {
      this.room.tickLocalInput(dx, dy, Boolean(boost));
      return;
    }
    this._pendingInput.dx = dx;
    this._pendingInput.dy = dy;
    this._pendingInput.boost = Boolean(boost);
    if (dash) this._pendingInput.dash = true;
    if (attack) this._pendingInput.attack = true;
    this._pendingInput.block = Boolean(block);
    this._pendingInput.aimAngle = aimAngle || 0;
  }

  /**
   * Unified render read for BOTH smoothly predicted local player AND smoothly interpolated remote players/enemies.
   */
  getPredictedValue(entity, field, fallback = 0) {
    if (!entity) return fallback;
    if (this.room?.isPeerRoom) {
      return this.room.getInterpolatedValue(entity, field, fallback);
    }
    const localSid = this.room?.sessionId;
    if (localSid && entity.id === localSid && this._localPred) {
      const predVal = this._localPred[field];
      if (typeof predVal === 'number' && Number.isFinite(predVal)) return predVal;
    }
    if (entity.id) {
      const cached = this._interpCache.get(`p:${entity.id}`) || this._interpCache.get(`e:${entity.id}`);
      if (cached) {
        const interpVal = cached[field];
        if (typeof interpVal === 'number' && Number.isFinite(interpVal)) return interpVal;
      }
    }
    const raw = entity[field];
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  }

  respawn() {
    this.streakKills = 0;
    this.room?.send('respawn');
  }

  triggerDash() {
    this._pendingInput.dash = true;
  }

  choosePerk(perkId) {
    if (!perkId || !this.room) return;
    if (this.perkState?.pendingOffer) {
      this.perkState = { ...this.perkState, pendingOffer: null };
    }
    this.room.send('choose_perk', { perkId });
  }

  updateDeathMessage(deathMessage, publicKillAnnounce) {
    this.room?.send('update_death_message', { deathMessage, publicKillAnnounce });
  }

  updateAccountLevel(accountLevel) {
    const clean = Math.max(1, Math.min(200, Math.floor(Number(accountLevel) || 1)));
    this._desiredAccountLevel = Math.max(this._desiredAccountLevel || 1, clean);
    this.room?.send('update_account_level', {
      accountLevel: this._desiredAccountLevel,
    });
  }

  updatePlayerName(username) {
    const clean = String(username || '').trim().slice(0, 16);
    if (!clean) return;
    this.room?.send('update_name', { username: clean });
  }

  getRoomShareInfo() {
    const code = normalizeRoomCode(this.room?.state?.roomCode || this.room?.roomId || this.lastRoomInfo?.roomCode || '');
    const mapId = normalizeMapId(this.room?.state?.mapId || this.lastRoomInfo?.mapId || 'deep_moss');
    return {
      roomCode: code,
      roomId: code,
      mapId,
      isPrivate: Boolean(this.room?.state?.isPrivate ?? this.lastRoomInfo?.isPrivate),
      shareUrl: buildShareLink(code, mapId),
    };
  }

  getLiveRoomDetails() {
    if (!this.room) return null;
    const info = this.getRoomShareInfo();
    const hostId = this.room.state?.hostId || '';
    const localSid = this.room.sessionId;
    let humanCount = 0;
    const members = [];
    this.room.state?.players?.forEach((p, id) => {
      const isBot = Boolean(p.isBot);
      if (!isBot) humanCount += 1;
      members.push({
        id: id || p.id,
        name: p.name || 'Blade',
        swordCount: Number(p.swordCount || 2),
        isLocal: id === localSid,
        isBot,
        isHost: Boolean(p.isHost || (hostId && id === hostId)),
      });
    });
    members.sort((a, b) => {
      if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
      if (a.isBot !== b.isBot) return a.isBot ? 1 : -1;
      return b.swordCount - a.swordCount;
    });
    const maxPlayers = this.room.state?.maxPlayers || MAX_ROOM_PARTICIPANTS;
    return {
      ...info,
      sessionId: localSid,
      humanCount,
      maxPlayers,
      isJoinable: humanCount < maxPlayers,
      phase: this.room.state?.phase || 'playing',
      members,
    };
  }

  async leave(clearUrl = true) {
    const active = this.room;
    this._cleanupActivePrediction();
    this.room = null;
    this.objectiveState = { forgeZone: null, bounty: null };
    this.perkState = { perks: {}, pendingOffer: null };
    this.streakKills = 0;
    this._clearSessionMeta();
    if (clearUrl) clearBrowserRoomUrl();
    if (active) {
      try {
        await active.leave(true);
      } catch {
        // Already closed
      }
    }
  }
}

export const multiplayerClient = new BladeMultiplayerClient();
