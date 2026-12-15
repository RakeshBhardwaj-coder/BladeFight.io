import Peer from 'peerjs';
import { ARENA_RADIUS, MAX_ROOM_PARTICIPANTS } from '../data/gameConfig.js';
import { LocalSimulation } from '../systems/LocalSimulation.js';
import { normalizeMapId, normalizeRoomCode } from './shareLinks.js';

const PEER_PREFIX = 'bladefight-v1-';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
];

function generateCode(length = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function makeShortId(prefix = 'p') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function createEmitter() {
  const fns = new Set();
  const register = (cb) => {
    if (typeof cb === 'function') fns.add(cb);
    return () => fns.delete(cb);
  };
  register.once = (cb) => {
    if (typeof cb !== 'function') return () => {};
    const wrap = (...args) => {
      fns.delete(wrap);
      cb(...args);
    };
    fns.add(wrap);
    return () => fns.delete(wrap);
  };
  register.fire = (...args) => {
    fns.forEach((fn) => {
      try {
        fn(...args);
      } catch {
        // Keep game loop resilient
      }
    });
  };
  register.clear = () => fns.clear();
  return register;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function syncEntityMap(map, list, nowMs, interpolate = false) {
  if (!Array.isArray(list)) return;
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || !item.id) continue;
    seen.add(item.id);
    const prev = map.get(item.id);
    if (!prev) {
      const created = { ...item };
      if (interpolate) {
        created._pX = item.x;
        created._pY = item.y;
        created._tX = item.x;
        created._tY = item.y;
        created._pOrbit = item.orbitAngle || 0;
        created._tOrbit = item.orbitAngle || 0;
        created._snapAt = nowMs;
      }
      map.set(item.id, created);
    } else {
      if (interpolate) {
        const curX = prev._tX ?? prev.x ?? item.x;
        const curY = prev._tY ?? prev.y ?? item.y;
        const curO = prev._tOrbit ?? prev.orbitAngle ?? 0;
        const snapJump = Math.hypot((item.x ?? curX) - curX, (item.y ?? curY) - curY) > 320;
        prev._pX = snapJump ? item.x : curX;
        prev._pY = snapJump ? item.y : curY;
        prev._tX = item.x;
        prev._tY = item.y;
        prev._pOrbit = snapJump ? (item.orbitAngle || 0) : curO;
        prev._tOrbit = item.orbitAngle || 0;
        prev._snapAt = nowMs;
      }
      Object.assign(prev, item);
    }
  }
  for (const key of map.keys()) {
    if (!seen.has(key)) map.delete(key);
  }
}

function openPeerInstance(peerId, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const peer = peerId
      ? new Peer(peerId, { debug: 0, config: { iceServers: ICE_SERVERS } })
      : new Peer({ debug: 0, config: { iceServers: ICE_SERVERS } });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      reject(new Error('Could not connect to peer signaling server.'));
    }, timeoutMs);

    peer.once('open', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(peer);
    });

    peer.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      reject(err || new Error('Peer initialization error'));
    });
  });
}

class PeerHostRoom {
  constructor({ peer, roomCode, hostSessionId, joinOpts }) {
    this.isPeerRoom = true;
    this.isHost = true;
    this.peer = peer;
    this.roomId = roomCode;
    this.sessionId = hostSessionId;
    this.reconnectionToken = '';
    this.connections = new Map(); // playerId -> DataConnection
    this.messageHandlers = new Map();
    this.onStateChange = createEmitter();
    this.onLeave = createEmitter();
    this._closed = false;
    this._tickCount = 0;

    const mapId = normalizeMapId(joinOpts.mapId || joinOpts.map || 'deep_moss');
    const maxPlayers = Math.max(2, Math.min(MAX_ROOM_PARTICIPANTS, Number(joinOpts.maxPlayers) || MAX_ROOM_PARTICIPANTS));

    this.sim = new LocalSimulation({
      mode: joinOpts.mode || 'battle_arena',
      mapId,
      username: joinOpts.username || 'Warrior',
      characterId: joinOpts.characterId || 'crimson_knight',
      colorTheme: joinOpts.colorTheme || '',
      skinId: joinOpts.skinId || 'molten_edge',
      shopUpgrades: joinOpts.shopUpgrades || {},
      deathMessage: joinOpts.deathMessage || '',
      publicKillAnnounce: Boolean(joinOpts.publicKillAnnounce),
      accountLevel: Math.max(1, Math.min(200, Math.floor(Number(joinOpts.accountLevel) || 1))),
      localId: hostSessionId,
      isNetworkHost: true,
      roomCode,
      maxPlayers,
      isPrivate: Boolean(joinOpts.isPrivate),
      hostId: hostSessionId,
      onFx: (batch) => {
        this._dispatchLocalMessage('fx', batch);
        this._broadcast({ type: 'fx', payload: batch });
      },
      onAnyLevelUp: (targetId, payload) => {
        if (targetId === hostSessionId) {
          this._dispatchLocalMessage('level_up', payload);
        } else {
          this._sendToPeer(targetId, { type: 'level_up', payload });
        }
      },
      onAnyKilled: (targetId, payload) => {
        if (targetId === hostSessionId) {
          this._dispatchLocalMessage('died', payload);
        } else {
          this._sendToPeer(targetId, { type: 'died', payload });
        }
      },
      onAnyMatchEnded: (targetId, payload) => {
        if (targetId === hostSessionId) {
          this._dispatchLocalMessage('match_end', payload);
        } else {
          this._sendToPeer(targetId, { type: 'match_end', payload });
        }
      },
    });

    this.state = this.sim;

    this.peer.on('connection', (conn) => this._handleIncomingPeer(conn));
    this.peer.on('error', () => {
      // Non-fatal peer signaling warnings while room is active
    });

    this._lastStepMs = performance.now();
    this._simInterval = setInterval(() => this._stepLoop(), 16);
    this._netInterval = setInterval(() => this._broadcastState(), 50);
  }

  _countHumans() {
    let humans = 0;
    this.sim.players.forEach((p) => {
      if (!p.isBot) humans += 1;
    });
    return humans;
  }

  _handleIncomingPeer(conn) {
    if (this._closed || !conn) return;
    const remoteSid = makeShortId('peer');
    let joined = false;

    const cleanup = () => {
      if (this.connections.get(remoteSid) === conn) {
        this.connections.delete(remoteSid);
      }
      if (joined) {
        this.sim.removeNetworkPlayer(remoteSid);
        this.onStateChange.fire(this.state);
      }
    };

    conn.on('data', (msg) => {
      if (this._closed || !msg || typeof msg !== 'object') return;
      if (msg.type === 'join') {
        if (this._countHumans() >= (this.sim.maxPlayers || MAX_ROOM_PARTICIPANTS)) {
          try {
            conn.send({ type: 'join_error', message: `Room ${this.roomId} is full.` });
          } catch {
            // Ignore
          }
          setTimeout(() => {
            try {
              conn.close();
            } catch {
              // Ignore
            }
          }, 150);
          return;
        }
        joined = true;
        this.connections.set(remoteSid, conn);
        this.sim.addNetworkPlayer(remoteSid, msg.options || {}, false);
        const snap = this.sim.exportNetState({ includeOrbs: true });
        this._sendToPeer(remoteSid, {
          type: 'welcome',
          sessionId: remoteSid,
          roomCode: this.roomId,
          snap,
        });
        this.onStateChange.fire(this.state);
        return;
      }

      if (!joined) return;
      if (msg.type === 'input') {
        this.sim.setPlayerInput(remoteSid, Number(msg.dx) || 0, Number(msg.dy) || 0, Boolean(msg.boost));
      } else if (msg.type === 'respawn') {
        this.sim.respawnPlayer(remoteSid);
      } else if (msg.type === 'update_death_message') {
        this.sim.updatePlayerDeathMessage(remoteSid, msg.deathMessage, msg.publicKillAnnounce);
      } else if (msg.type === 'update_account_level') {
        this.sim.updatePlayerAccountLevel(remoteSid, msg.accountLevel);
      } else if (msg.type === 'update_name') {
        this.sim.updatePlayerName(remoteSid, msg.username);
      }
    });

    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }

  _stepLoop() {
    if (this._closed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.004, (now - this._lastStepMs) / 1000));
    this._lastStepMs = now;
    this.sim.step(dt);
  }

  _broadcastState() {
    if (this._closed) return;
    this._tickCount += 1;
    this.onStateChange.fire(this.state);
    if (this.connections.size === 0) return;
    const snap = this.sim.exportNetState({ includeOrbs: this._tickCount % 3 === 0 });
    this._broadcast({ type: 'state', snap });
  }

  _sendToPeer(playerId, payload) {
    const conn = this.connections.get(playerId);
    if (!conn || !conn.open) return;
    try {
      conn.send(payload);
    } catch {
      // Peer disconnected
    }
  }

  _broadcast(payload) {
    this.connections.forEach((conn) => {
      if (!conn?.open) return;
      try {
        conn.send(payload);
      } catch {
        // Peer disconnected
      }
    });
  }

  _dispatchLocalMessage(type, payload) {
    const set = this.messageHandlers.get(type);
    if (!set) return;
    set.forEach((cb) => {
      try {
        cb(payload);
      } catch {
        // Ignore handler errors
      }
    });
  }

  onMessage(type, cb) {
    if (!this.messageHandlers.has(type)) this.messageHandlers.set(type, new Set());
    this.messageHandlers.get(type).add(cb);
    return () => this.messageHandlers.get(type)?.delete(cb);
  }

  tickLocalInput(dx, dy, boost) {
    if (this._closed) return;
    this.sim.setInput(dx, dy, boost);
  }

  getInterpolatedValue(entity, field, fallback = 0) {
    if (!entity) return fallback;
    const raw = entity[field];
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  }

  send(type, payload = {}) {
    if (this._closed) return;
    if (type === 'respawn') {
      this.sim.respawnPlayer(this.sessionId);
    } else if (type === 'update_death_message') {
      this.sim.updatePlayerDeathMessage(this.sessionId, payload.deathMessage, payload.publicKillAnnounce);
    } else if (type === 'update_account_level') {
      this.sim.updatePlayerAccountLevel(this.sessionId, payload.accountLevel);
    } else if (type === 'update_name') {
      this.sim.updatePlayerName(this.sessionId, payload.username);
    }
  }

  async leave() {
    if (this._closed) return;
    this._closed = true;
    clearInterval(this._simInterval);
    clearInterval(this._netInterval);
    this.connections.forEach((conn) => {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    });
    this.connections.clear();
    try {
      this.peer.destroy();
    } catch {
      // Ignore
    }
    this.onLeave.fire(1000);
    this.onStateChange.clear();
    this.onLeave.clear();
    this.messageHandlers.clear();
  }
}

class PeerGuestRoom {
  constructor({ peer, conn, roomCode, sessionId, initialSnap }) {
    this.isPeerRoom = true;
    this.isHost = false;
    this.peer = peer;
    this.conn = conn;
    this.roomId = roomCode;
    this.sessionId = sessionId;
    this.reconnectionToken = '';
    this.messageHandlers = new Map();
    this.onStateChange = createEmitter();
    this.onLeave = createEmitter();
    this._closed = false;
    this._lastSentAt = 0;
    this._lastDx = 0;
    this._lastDy = 0;
    this._lastBoost = false;

    this.state = {
      roomCode,
      mode: initialSnap?.mode || 'battle_arena',
      mapId: normalizeMapId(initialSnap?.mapId || 'deep_moss'),
      phase: initialSnap?.phase || 'playing',
      matchTime: Number(initialSnap?.matchTime) || 0,
      wave: Number(initialSnap?.wave) || 1,
      maxPlayers: Number(initialSnap?.maxPlayers) || MAX_ROOM_PARTICIPANTS,
      isPrivate: Boolean(initialSnap?.isPrivate),
      hostId: initialSnap?.hostId || '',
      bossAlert: initialSnap?.bossAlert || '',
      safeRadius: Number(initialSnap?.safeRadius) || ARENA_RADIUS,
      players: new Map(),
      enemies: new Map(),
      orbs: new Map(),
      projectiles: new Map(),
    };

    this._applySnapshot(initialSnap);

    this.conn.on('data', (msg) => {
      if (this._closed || !msg || typeof msg !== 'object') return;
      if (msg.type === 'state' && msg.snap) {
        this._applySnapshot(msg.snap);
        this.onStateChange.fire(this.state);
      } else if (msg.type === 'fx' || msg.type === 'level_up' || msg.type === 'died' || msg.type === 'match_end') {
        this._dispatchMessage(msg.type, msg.payload);
      }
    });

    const handleDisconnect = () => {
      if (this._closed) return;
      this._closed = true;
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.onLeave.fire(1006);
      this.onStateChange.clear();
      this.onLeave.clear();
      this.messageHandlers.clear();
    };

    this.conn.on('close', handleDisconnect);
    this.conn.on('error', handleDisconnect);
  }

  _applySnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    const nowMs = performance.now();
    if (snap.roomCode) this.state.roomCode = snap.roomCode;
    if (snap.mode) this.state.mode = snap.mode;
    if (snap.mapId) this.state.mapId = normalizeMapId(snap.mapId);
    if (snap.phase) this.state.phase = snap.phase;
    if (snap.matchTime !== undefined) this.state.matchTime = Number(snap.matchTime) || 0;
    if (snap.wave !== undefined) this.state.wave = Number(snap.wave) || 1;
    if (snap.maxPlayers !== undefined) this.state.maxPlayers = Number(snap.maxPlayers) || MAX_ROOM_PARTICIPANTS;
    if (snap.isPrivate !== undefined) this.state.isPrivate = Boolean(snap.isPrivate);
    if (snap.hostId !== undefined) this.state.hostId = snap.hostId || '';
    if (snap.bossAlert !== undefined) this.state.bossAlert = snap.bossAlert || '';
    if (snap.safeRadius !== undefined) this.state.safeRadius = Number(snap.safeRadius) || ARENA_RADIUS;

    syncEntityMap(this.state.players, snap.players, nowMs, true);
    syncEntityMap(this.state.enemies, snap.enemies, nowMs, true);
    syncEntityMap(this.state.projectiles, snap.projectiles, nowMs, false);
    if (Array.isArray(snap.orbs)) {
      syncEntityMap(this.state.orbs, snap.orbs, nowMs, false);
    }
  }

  _dispatchMessage(type, payload) {
    const set = this.messageHandlers.get(type);
    if (!set) return;
    set.forEach((cb) => {
      try {
        cb(payload);
      } catch {
        // Ignore
      }
    });
  }

  onMessage(type, cb) {
    if (!this.messageHandlers.has(type)) this.messageHandlers.set(type, new Set());
    this.messageHandlers.get(type).add(cb);
    return () => this.messageHandlers.get(type)?.delete(cb);
  }

  tickLocalInput(dx, dy, boost) {
    if (this._closed || !this.conn?.open) return;
    const now = performance.now();
    const changed =
      Math.abs(dx - this._lastDx) > 0.04 ||
      Math.abs(dy - this._lastDy) > 0.04 ||
      Boolean(boost) !== this._lastBoost;
    if (!changed && now - this._lastSentAt < 33) return;
    this._lastSentAt = now;
    this._lastDx = dx;
    this._lastDy = dy;
    this._lastBoost = Boolean(boost);
    try {
      this.conn.send({ type: 'input', dx, dy, boost: Boolean(boost) });
    } catch {
      // Ignore
    }
  }

  getInterpolatedValue(entity, field, fallback = 0) {
    if (!entity) return fallback;
    if (entity._snapAt !== undefined) {
      const t = Math.max(0, Math.min(1, (performance.now() - entity._snapAt) / 60));
      if (field === 'x' && typeof entity._pX === 'number' && typeof entity._tX === 'number') {
        return entity._pX + (entity._tX - entity._pX) * t;
      }
      if (field === 'y' && typeof entity._pY === 'number' && typeof entity._tY === 'number') {
        return entity._pY + (entity._tY - entity._pY) * t;
      }
      if (field === 'orbitAngle' && typeof entity._pOrbit === 'number' && typeof entity._tOrbit === 'number') {
        return lerpAngle(entity._pOrbit, entity._tOrbit, t);
      }
    }
    const raw = entity[field];
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  }

  send(type, payload = {}) {
    if (this._closed || !this.conn?.open) return;
    try {
      this.conn.send({ type, ...payload });
    } catch {
      // Ignore
    }
  }

  async leave() {
    if (this._closed) return;
    this._closed = true;
    try {
      this.conn.close();
    } catch {
      // Ignore
    }
    try {
      this.peer.destroy();
    } catch {
      // Ignore
    }
    this.onLeave.fire(1000);
    this.onStateChange.clear();
    this.onLeave.clear();
    this.messageHandlers.clear();
  }
}

export async function createPeerFallbackRoom(joinOpts = {}) {
  let code = normalizeRoomCode(joinOpts.roomCode) || generateCode(6);
  if (code.length < 6) code = generateCode(6);

  let peer;
  try {
    peer = await openPeerInstance(`${PEER_PREFIX}${code}`, 8000);
  } catch (err) {
    if (err?.type === 'unavailable-id') {
      code = generateCode(6);
      peer = await openPeerInstance(`${PEER_PREFIX}${code}`, 8000);
    } else {
      throw err;
    }
  }

  const hostSessionId = makeShortId('host');
  return new PeerHostRoom({
    peer,
    roomCode: code,
    hostSessionId,
    joinOpts: { ...joinOpts, roomCode: code },
  });
}

export async function joinPeerFallbackRoom(roomCode, joinOpts = {}) {
  const cleanCode = normalizeRoomCode(roomCode);
  if (cleanCode.length < 4) {
    throw new Error('Please enter a valid 6-character room code.');
  }

  const peer = await openPeerInstance(undefined, 8000);

  return new Promise((resolve, reject) => {
    let settled = false;
    const conn = peer.connect(`${PEER_PREFIX}${cleanCode}`, { reliable: true });

    const fail = (message) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        conn.close();
      } catch {
        // Ignore
      }
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      reject(new Error(message));
    };

    const timer = setTimeout(() => {
      fail(`Room ${cleanCode} has expired or was not found.`);
    }, 8500);

    peer.once('error', (err) => {
      if (err?.type === 'peer-unavailable') {
        fail(`Room ${cleanCode} has expired or was not found.`);
      } else {
        fail(err?.message || `Could not join room ${cleanCode}.`);
      }
    });

    conn.once('open', () => {
      try {
        conn.send({ type: 'join', options: joinOpts });
      } catch {
        fail(`Could not join room ${cleanCode}.`);
      }
    });

    conn.on('data', (msg) => {
      if (settled || !msg || typeof msg !== 'object') return;
      if (msg.type === 'join_error') {
        fail(msg.message || `Room ${cleanCode} is full.`);
        return;
      }
      if (msg.type === 'welcome' && msg.sessionId && msg.snap) {
        settled = true;
        clearTimeout(timer);
        resolve(
          new PeerGuestRoom({
            peer,
            conn,
            roomCode: normalizeRoomCode(msg.roomCode || cleanCode),
            sessionId: msg.sessionId,
            initialSnap: msg.snap,
          })
        );
      }
    });

    conn.once('close', () => {
      fail(`Room ${cleanCode} closed before joining completed.`);
    });
    conn.once('error', () => {
      fail(`Room ${cleanCode} has expired or was not found.`);
    });
  });
}
