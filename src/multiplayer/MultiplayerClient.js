import { Client, Predict } from '@colyseus/sdk';
import { Callbacks } from '@colyseus/schema';
import { SHARED_ARENA_RADIUS, applyBladeMovement } from '../../shared/bladePhysics.ts';
import { PlayerInput, RECONCILER_PLAYER_FIELDS } from '../../shared/bladeSchema.ts';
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
    this.predict = null;
    this.inputHandle = null;
    this.reconciler = null;
    this.listeners = new Map();
    this.lastError = '';
    this.lastRoomInfo = null;
    this._reconcilerBoundSession = '';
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
    this._detachCallbacks = [];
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
    for (const fn of this._detachCallbacks) {
      try {
        fn?.();
      } catch {
        // Ignore
      }
    }
    this._detachCallbacks = [];
    if (this.reconciler) {
      try {
        this.reconciler.dispose?.();
      } catch {
        // Ignore
      }
      this.reconciler = null;
    }
    if (this.predict) {
      try {
        this.predict.dispose?.();
      } catch {
        // Ignore
      }
      this.predict = null;
    }
    this.inputHandle = null;
    this._reconcilerBoundSession = '';
  }

  _tryBindLocalReconciler() {
    if (!this.room || !this.predict || !this.inputHandle) return;
    if (this.reconciler && this._reconcilerBoundSession === this.room.sessionId) return;
    const localPlayer = this.room.state?.players?.get?.(this.room.sessionId);
    if (!localPlayer) return;

    this._reconcilerBoundSession = this.room.sessionId;
    this.reconciler = this.predict.reconciler(localPlayer, {
      input: this.inputHandle,
      fields: RECONCILER_PLAYER_FIELDS,
      step: (ctx, state, cmd) => {
        applyBladeMovement(state, cmd, this._mapPhysicsCfg, ctx.dt);
      },
      smoothMs: 50,
    });
  }

  _attachRoom(room, fallbackMapId = 'deep_moss') {
    this._cleanupActivePrediction();
    this.room = room;
    this.lastError = '';

    if (!room.isPeerRoom) {
      // Colyseus v0.18 Prediction + Entity Interpolation (80ms buffer) + Local Rollback Reconciler (50ms smooth)
      const predict = Predict.get(room, { mode: 'lerp', delay: 80 });
      this.predict = predict;
      this.inputHandle = room.input({ type: PlayerInput, mode: 'reliable' });

      const detachPlayers = predict.attachAll('players', {
        mode: 'lerp',
        delay: 80,
        fields: ['x', 'y', 'orbitAngle', 'yaw'],
        snap: 320,
      });
      const detachEnemies = predict.attachAll('enemies', {
        mode: 'lerp',
        delay: 80,
        fields: ['x', 'y', 'orbitAngle'],
        snap: 320,
      });
      this._detachCallbacks.push(detachPlayers, detachEnemies);

      // Watch players collection so the moment local player arrives, bind the Reconciler
      try {
        const callbacks = Callbacks.get(room);
        const unsubAdd = callbacks.onAdd('players', (_player, key) => {
          if (key === room.sessionId) {
            this._tryBindLocalReconciler();
          }
        });
        if (typeof unsubAdd === 'function') this._detachCallbacks.push(unsubAdd);
      } catch {
        // Fallback: _tryBindLocalReconciler is also checked in tickFrame()
      }
      this._tryBindLocalReconciler();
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
    });

    room.onStateChange((state) => {
      this._tryBindLocalReconciler();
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
   * Advances Colyseus v0.18 Predict + Reconciler and emits exactly the fixed-step send budget.
   */
  tickFrame(nowMs, dx, dy, boost = false, dash = false, attack = false, block = false, aimAngle = 0) {
    if (!this.room) return;
    if (this.room.isPeerRoom) {
      this.room.tickLocalInput(dx, dy, Boolean(boost));
      return;
    }
    if (!this.predict || !this.inputHandle) return;
    this._tryBindLocalReconciler();

    this._pendingInput.dx = dx;
    this._pendingInput.dy = dy;
    this._pendingInput.boost = Boolean(boost);
    if (dash) this._pendingInput.dash = true;
    if (attack) this._pendingInput.attack = true;
    this._pendingInput.block = Boolean(block);
    this._pendingInput.aimAngle = aimAngle || 0;

    const steps = this.predict.tick(nowMs);
    for (let i = 0; i < steps; i++) {
      this.inputHandle.data.dx = this._pendingInput.dx;
      this.inputHandle.data.dy = this._pendingInput.dy;
      this.inputHandle.data.boost = this._pendingInput.boost;
      this.inputHandle.data.dash = this._pendingInput.dash;
      this.inputHandle.data.attack = this._pendingInput.attack;
      this.inputHandle.data.block = this._pendingInput.block;
      this.inputHandle.data.aimAngle = this._pendingInput.aimAngle;
      this.inputHandle.send();

      // Consume one-shot edge-triggered actions after the first fixed step
      this._pendingInput.dash = false;
      this._pendingInput.attack = false;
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
   * Unified render read for BOTH locally-predicted player (reconciler) AND smoothly interpolated remote players/enemies.
   */
  getPredictedValue(entity, field, fallback = 0) {
    if (!entity) return fallback;
    if (this.room?.isPeerRoom) {
      return this.room.getInterpolatedValue(entity, field, fallback);
    }
    if (this.predict) {
      try {
        const val = this.predict.value(entity, field);
        if (typeof val === 'number' && Number.isFinite(val)) return val;
      } catch {
        // Fallback to raw schema value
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
    this.room?.send('update_account_level', {
      accountLevel: Math.max(1, Math.min(200, Math.floor(Number(accountLevel) || 1))),
    });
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
