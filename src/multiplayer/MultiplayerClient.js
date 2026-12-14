import { isRealtimeError } from '@photonengine/realtime-core';
import { createClientWithModule, loadNativeModule } from '@photonengine/realtime-core/integration';
import wasmUrl from '@photonengine/realtime-core/realtimecore.wasm?url';
import { LocalSimulation } from '../systems/LocalSimulation.js';
import { DEFAULT_DEATH_MESSAGE, sanitizeRoomLookup } from '../utils/sanitize.js';

const DEFAULT_PHOTON_APP_ID = '812b92c6-0164-4b4f-bf9c-e6021ed8c239';
export const PHOTON_APP_ID = (import.meta.env?.VITE_PHOTON_APP_ID || DEFAULT_PHOTON_APP_ID).trim();
export const PHOTON_DASHBOARD_URL = 'https://dashboard.photonengine.com';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Photon Custom Event Codes
const EV_JOIN_INFO = 1;
const EV_INPUT = 2;
const EV_RESPAWN = 3;
const EV_DEATH_MSG = 4;
const EV_ACCOUNT_LEVEL = 5;

const EV_STATE = 10;
const EV_FX = 11;
const EV_LEVEL_UP = 12;
const EV_PLAYER_KILLED = 13;
const EV_MATCH_ENDED = 14;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeJsonBytes(obj) {
  return textEncoder.encode(JSON.stringify(obj));
}

function decodeJsonBytes(data) {
  if (data instanceof Uint8Array) {
    return JSON.parse(textDecoder.decode(data));
  }
  if (typeof data === 'string') {
    return JSON.parse(data);
  }
  return data;
}

function generateRoomCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

function playerIdFromNumber(num) {
  return `p_${num}`;
}

function playerNumberFromId(id) {
  const m = String(id || '').match(/^p_(\d+)$/);
  return m ? Number(m[1]) : 0;
}

function createEmptyStateMirror() {
  return {
    roomCode: '',
    mode: 'battle_arena',
    mapId: 'deep_moss',
    phase: 'playing',
    matchTime: 0,
    wave: 1,
    maxPlayers: 10,
    isPrivate: false,
    hostId: '',
    bossAlert: '',
    safeRadius: 2400,
    players: new Map(),
    enemies: new Map(),
    orbs: new Map(),
    projectiles: new Map(),
  };
}

function syncArrayIntoMap(targetMap, list) {
  if (!Array.isArray(list)) return;
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || !item.id) continue;
    seen.add(item.id);
    const existing = targetMap.get(item.id);
    if (existing) {
      existing.x = item.x ?? existing.x;
      existing.y = item.y ?? existing.y;
      existing.vx = item.vx ?? existing.vx;
      existing.vy = item.vy ?? existing.vy;
      Object.assign(existing, item);
    } else {
      targetMap.set(item.id, { ...item });
    }
  }
  targetMap.forEach((_, key) => {
    if (!seen.has(key)) {
      targetMap.delete(key);
    }
  });
}

class MultiplayerClient {
  constructor() {
    this.client = null;
    this.listeners = new Map();
    this.lastInputSentAt = 0;
    this._lastSentDx = 0;
    this._lastSentDy = 0;
    this._lastSentBoost = false;
    this.lastError = '';

    this._connectPromise = null;
    this._clientWired = false;
    this._hostSim = null;
    this._hostInterval = null;
    this._lastTickAt = 0;
    this._lastStateBroadcastAt = 0;
    this._orbSyncCounter = 0;
    this._forceOrbSync = false;

    this._guestState = createEmptyStateMirror();
    this._joinOptions = null;
    this._lastRoomCode = '';
    this._roomView = null;
    this._cloudBackoffUntil = 0;
  }

  get room() {
    if (!this.client?.isInRoom || !this.client.room?.isActive) {
      return null;
    }
    const photonRoom = this.client.room;
    const localNum = this.client.localPlayer?.number || 0;
    const activeState = photonRoom.isMasterClient && this._hostSim ? this._hostSim : this._guestState;
    if (!this._roomView) {
      this._roomView = {};
    }
    this._roomView.roomId = photonRoom.name;
    this._roomView.sessionId = playerIdFromNumber(localNum);
    this._roomView.state = activeState;
    this._roomView.isMasterClient = Boolean(photonRoom.isMasterClient);
    return this._roomView;
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  _emit(event, payload) {
    this.listeners.get(event)?.forEach((fn) => {
      try {
        fn(payload);
      } catch {}
    });
  }

  _formatPhotonError(err, fallback = 'Connection error') {
    if (isRealtimeError(err)) {
      switch (err.code) {
        case 'roomNotFound':
          return 'Room not found or already closed.';
        case 'roomFull':
          return 'Room is full.';
        case 'roomClosed':
          return 'Room is closed.';
        case 'noMatchFound':
          return 'No open rooms found.';
        case 'invalidAuthentication':
          return 'Invalid Photon App ID.';
        case 'maxCcuReached':
          return 'Photon server CCU limit reached.';
        case 'connectionFailed':
        case 'disconnected':
          return 'Could not connect to Photon Cloud.';
        default:
          return err.message || fallback;
      }
    }
    return err?.message || fallback;
  }

  async _ensureClient() {
    if (this.client && !this.client.isDisposed) {
      return this.client;
    }
    if (!PHOTON_APP_ID) {
      throw new Error('Missing Photon App ID');
    }
    this._clientWired = false;
    const mod = await loadNativeModule({ url: wasmUrl });
    try {
      mod.setLogSink((level, message) => {
        const text = String(message || '');
        const isTransportConnectNotice =
          text.includes('Connection error') ||
          text.includes('Connect') ||
          text.includes('NameServer') ||
          text.includes('Master');
        if (level >= 16 && !isTransportConnectNotice) {
          console.error(`[RealtimeCore] ${text}`);
        } else if (level >= 8) {
          console.warn(`[RealtimeCore] ${text}`);
        }
      });
    } catch {}
    this.client = createClientWithModule(mod, {
      appId: PHOTON_APP_ID,
      appVersion: '1.0',
      protocol: 'wss',
      useAlternativePorts: true,
      disconnectTimeoutMs: 6000,
      autoPump: { intervalMs: 16 },
    });
    this._wireClientEvents(this.client);
    return this.client;
  }

  _wireClientEvents(client) {
    if (this._clientWired) return;
    this._clientWired = true;

    client.on('error', (err) => {
      this.lastError = this._formatPhotonError(err, 'Could not connect to Photon Cloud.');
    });

    client.on('playerJoined', ({ player }) => {
      if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
      const pid = playerIdFromNumber(player.number);
      if (pid === this._hostSim.localId) return;
      this._forceOrbSync = true;
      const props = player.customProperties || {};
      const joinedName =
        (typeof props.username === 'string' && props.username.trim()) ||
        (typeof player.name === 'string' && player.name.trim()) ||
        'Warrior';
      this._hostSim.addNetworkPlayer(
        pid,
        {
          username: joinedName,
          characterId: props.characterId || 'crimson_knight',
          colorTheme: props.colorTheme || '',
          skinId: props.skinId || 'molten_edge',
          deathMessage: props.deathMessage || DEFAULT_DEATH_MESSAGE,
          publicKillAnnounce: Boolean(props.publicKillAnnounce),
          accountLevel: Math.max(1, Math.floor(Number(props.accountLevel) || 1)),
        },
        false
      );
      this._broadcastStateNow(true);
    });

    client.on('playerPropertiesChanged', ({ player, changedProperties }) => {
      if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim || !player) return;
      const pid = playerIdFromNumber(player.number);
      if (pid === this._hostSim.localId) return;
      const props = { ...(player.customProperties || {}), ...(changedProperties || {}) };
      const propName =
        (typeof props.username === 'string' && props.username.trim()) ||
        (typeof player.name === 'string' && player.name.trim()) ||
        '';
      if (
        propName ||
        props.characterId ||
        props.skinId ||
        props.deathMessage !== undefined ||
        props.publicKillAnnounce !== undefined ||
        props.accountLevel !== undefined
      ) {
        this._hostSim.addNetworkPlayer(
          pid,
          {
            username: propName || undefined,
            characterId: props.characterId,
            colorTheme: props.colorTheme,
            skinId: props.skinId,
            deathMessage: props.deathMessage,
            publicKillAnnounce: props.publicKillAnnounce,
            accountLevel: props.accountLevel,
          },
          false
        );
        this._broadcastStateNow(false);
      }
    });

    client.on('playerLeft', ({ playerNumber }) => {
      if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
      const pid = playerIdFromNumber(playerNumber);
      if (pid !== this._hostSim.localId) {
        this._hostSim.removeNetworkPlayer(pid);
      }
    });

    client.on('masterClientChanged', ({ newMasterNumber }) => {
      if (!client.isInRoom || !client.room) return;
      const localNum = client.localPlayer?.number || 0;
      if (newMasterNumber === localNum && !this._hostSim) {
        // Promote this client cleanly to authoritative Master Client
        const localPid = playerIdFromNumber(localNum);
        this._hostSim = LocalSimulation.importNetState(this._guestState, localPid, this._createHostCallbacks());
        // Ensure every active Photon player exists in the promoted simulation
        for (const pl of client.room.players) {
          if (pl.isInactive) continue;
          const pid = playerIdFromNumber(pl.number);
          const props = pl.customProperties || {};
          if (!this._hostSim.players.has(pid)) {
            this._hostSim.addNetworkPlayer(
              pid,
              {
                username: props.username || pl.name || 'Warrior',
                characterId: props.characterId || 'crimson_knight',
                colorTheme: props.colorTheme || '',
                skinId: props.skinId || 'molten_edge',
                deathMessage: props.deathMessage || DEFAULT_DEATH_MESSAGE,
                publicKillAnnounce: Boolean(props.publicKillAnnounce),
                accountLevel: Math.max(1, Math.floor(Number(props.accountLevel) || 1)),
              },
              pl.number === localNum
            );
          } else {
            if (props.deathMessage) {
              this._hostSim.updatePlayerDeathMessage(pid, props.deathMessage, props.publicKillAnnounce);
            }
            if (props.accountLevel !== undefined) {
              this._hostSim.updatePlayerAccountLevel(pid, props.accountLevel);
            }
          }
        }
        this._hostSim.updateRoomMeta({ hostId: localPid });
        this._startHostLoop();
        this._broadcastStateNow(true);
      }
    });

    client.on('disconnected', () => {
      const wasInMatch = Boolean(this._hostSim || this._guestState.players.size > 0);
      this._stopHostLoop();
      this._hostSim = null;
      this._guestState = createEmptyStateMirror();
      if (wasInMatch) {
        this._emit('leave', 1006);
      }
    });

    client.onEvent(
      EV_JOIN_INFO,
      ({ senderNumber, data }) => {
        if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
        try {
          const info = decodeJsonBytes(data);
          const pid = playerIdFromNumber(senderNumber);
          this._forceOrbSync = true;
          this._hostSim.addNetworkPlayer(pid, info || {}, false);
          this._broadcastStateNow(true);
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(EV_INPUT, ({ senderNumber, data }) => {
      if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
      const pid = playerIdFromNumber(senderNumber);
      if (data && typeof data === 'object') {
        this._hostSim.setPlayerInput(pid, Number(data.dx) || 0, Number(data.dy) || 0, Boolean(data.boost));
      }
    });

    client.onEvent(EV_RESPAWN, ({ senderNumber }) => {
      if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
      const pid = playerIdFromNumber(senderNumber);
      this._hostSim.respawnPlayer(pid);
    });

    client.onEvent(
      EV_DEATH_MSG,
      ({ senderNumber, data }) => {
        if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
        try {
          const msgInfo = decodeJsonBytes(data);
          const pid = playerIdFromNumber(senderNumber);
          this._hostSim.updatePlayerDeathMessage(pid, msgInfo?.deathMessage, msgInfo?.publicKillAnnounce);
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(
      EV_ACCOUNT_LEVEL,
      ({ senderNumber, data }) => {
        if (!client.isInRoom || !client.room?.isMasterClient || !this._hostSim) return;
        try {
          const lvlInfo = decodeJsonBytes(data);
          const pid = playerIdFromNumber(senderNumber);
          if (lvlInfo?.accountLevel !== undefined) {
            this._hostSim.updatePlayerAccountLevel(pid, lvlInfo.accountLevel);
            this._broadcastStateNow(false);
          }
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(
      EV_STATE,
      ({ data }) => {
        if (!client.isInRoom || client.room?.isMasterClient) return;
        try {
          const snap = decodeJsonBytes(data);
          if (!snap) return;
          const st = this._guestState;
          st.roomCode = snap.roomCode || client.room?.name || '';
          st.mode = snap.mode || 'battle_arena';
          st.mapId = snap.mapId || 'deep_moss';
          st.phase = snap.phase || 'playing';
          st.matchTime = Number(snap.matchTime) || 0;
          st.wave = Number(snap.wave) || 1;
          st.maxPlayers = Number(snap.maxPlayers) || 10;
          st.isPrivate = Boolean(snap.isPrivate);
          st.hostId = snap.hostId || '';
          st.bossAlert = snap.bossAlert || '';
          st.safeRadius = Number(snap.safeRadius) || 2400;

          syncArrayIntoMap(st.players, snap.players);
          syncArrayIntoMap(st.enemies, snap.enemies);
          syncArrayIntoMap(st.projectiles, snap.projectiles);
          if (Array.isArray(snap.orbs)) {
            syncArrayIntoMap(st.orbs, snap.orbs);
          }

          this._emit('state', st);
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(
      EV_FX,
      ({ data }) => {
        if (!client.isInRoom || client.room?.isMasterClient) return;
        try {
          const batch = decodeJsonBytes(data);
          if (Array.isArray(batch)) {
            this._emit('fx', batch);
          }
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(
      EV_LEVEL_UP,
      ({ data }) => {
        try {
          const payload = decodeJsonBytes(data);
          this._emit('level_up', payload);
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(
      EV_PLAYER_KILLED,
      ({ data }) => {
        try {
          const payload = decodeJsonBytes(data);
          this._emit('player_killed', payload);
        } catch {}
      },
      { asBytes: true }
    );

    client.onEvent(
      EV_MATCH_ENDED,
      ({ data }) => {
        try {
          const payload = decodeJsonBytes(data);
          this._emit('match_ended', payload);
        } catch {}
      },
      { asBytes: true }
    );
  }

  async _ensureConnected(username = 'Warrior') {
    if (Date.now() < this._cloudBackoffUntil) {
      throw new Error('Cloud matchmaking temporarily offline.');
    }
    const client = await this._ensureClient();
    const cleanName = typeof username === 'string' && username.trim() ? username.trim() : '';
    if (client.isConnected) {
      if (cleanName) {
        try {
          client.setPlayerName(cleanName);
        } catch {}
      }
      return client;
    }

    if (this._connectPromise) {
      await this._connectPromise;
      if (cleanName && client.isConnected) {
        try {
          client.setPlayerName(cleanName);
        } catch {}
      }
      return client;
    }

    this._connectPromise = (async () => {
      try {
        if (client.state === 'connecting') {
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        if (!client.isConnected) {
          await client.connect({ username: cleanName || 'Warrior' });
        }
        this._cloudBackoffUntil = 0;
        return client;
      } catch (err) {
        this._cloudBackoffUntil = Date.now() + 20000;
        try {
          if (this.client && !this.client.isDisposed) {
            this.client.dispose();
          }
        } catch {}
        this.client = null;
        this._clientWired = false;
        throw err;
      } finally {
        this._connectPromise = null;
      }
    })();

    const connected = await this._connectPromise;
    if (cleanName && connected.isConnected) {
      try {
        connected.setPlayerName(cleanName);
      } catch {}
    }
    return connected;
  }

  async _getJoinablePublicRooms(client, preferredMapId = '') {
    if (!client.isInLobby) {
      const waitList = client.once('roomListUpdated', { timeoutMs: 450 }).catch(() => null);
      await client.joinLobby();
      await waitList;
    }
    const open = (client.cachedRoomList || []).filter(
      (r) =>
        r.isOpen &&
        r.isVisible &&
        !r.customProperties?.isPrivate &&
        r.playerCount < (r.maxPlayers || 10)
    );
    open.sort((a, b) => {
      const aMap = preferredMapId && a.customProperties?.mapId === preferredMapId ? 1 : 0;
      const bMap = preferredMapId && b.customProperties?.mapId === preferredMapId ? 1 : 0;
      if (bMap !== aMap) return bMap - aMap;
      return (b.playerCount || 0) - (a.playerCount || 0);
    });
    return open;
  }

  async fetchOpenRooms() {
    if (this.client?.isInRoom) return [];
    try {
      const client = await this._ensureConnected();
      if (client.isInRoom) return [];
      const open = await this._getJoinablePublicRooms(client);
      return open.map((r) => ({
        roomId: r.name,
        roomCode: r.customProperties?.roomCode || r.name,
        clients: r.playerCount,
        maxClients: r.maxPlayers || 10,
        mode: r.customProperties?.mode || 'battle_arena',
        mapId: r.customProperties?.mapId || 'deep_moss',
        phase: r.customProperties?.phase || 'playing',
      }));
    } catch {
      return [];
    }
  }

  _createHostCallbacks() {
    return {
      onFx: (batch) => {
        if (!Array.isArray(batch) || batch.length === 0) return;
        this._emit('fx', batch);
        if (this.client?.isInRoom && this.client.room?.playerCount > 1) {
          const isReliableFx = batch.some(
            (f) => f.t === 'player_death' || f.t === 'kill_confirm' || f.t === 'kill_feed' || f.t === 'boss_die' || f.t === 'boss_spawn'
          );
          try {
            this.client.sendEvent(EV_FX, encodeJsonBytes(batch), { reliable: isReliableFx, receivers: 'others' });
          } catch {}
        }
      },
      onAnyLevelUp: (playerId, payload) => {
        if (this._hostSim && playerId === this._hostSim.localId) {
          this._emit('level_up', payload);
          return;
        }
        const num = playerNumberFromId(playerId);
        if (num > 0 && this.client?.isInRoom) {
          try {
            this.client.sendEvent(EV_LEVEL_UP, encodeJsonBytes(payload), { reliable: true, targetPlayers: [num] });
          } catch {}
        }
      },
      onAnyKilled: (playerId, payload) => {
        if (this._hostSim && playerId === this._hostSim.localId) {
          this._emit('player_killed', payload);
          return;
        }
        const num = playerNumberFromId(playerId);
        if (num > 0 && this.client?.isInRoom) {
          try {
            this.client.sendEvent(EV_PLAYER_KILLED, encodeJsonBytes(payload), { reliable: true, targetPlayers: [num] });
          } catch {}
        }
      },
      onAnyMatchEnded: (baseSummary) => {
        if (!this._hostSim) return;
        this._hostSim.players.forEach((p, id) => {
          if (p.isBot) return;
          const payload = {
            ...baseSummary,
            isVictory: Boolean(baseSummary.winnerId === id),
            score: p.score || 0,
            kills: p.kills || 0,
            bossKills: p.bossKills || 0,
            pvpKills: p.pvpKills || 0,
            coins: p.coins || 0,
          };
          if (id === this._hostSim.localId) {
            this._emit('match_ended', payload);
          } else {
            const num = playerNumberFromId(id);
            if (num > 0 && this.client?.isInRoom) {
              try {
                this.client.sendEvent(EV_MATCH_ENDED, encodeJsonBytes(payload), { reliable: true, targetPlayers: [num] });
              } catch {}
            }
          }
        });
        this._broadcastStateNow(true);
      },
    };
  }

  _startHostLoop() {
    this._stopHostLoop();
    this._lastTickAt = performance.now();
    this._lastStateBroadcastAt = 0;
    this._hostInterval = setInterval(() => {
      if (!this._hostSim || !this.client?.isInRoom || !this.client.room?.isMasterClient) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - this._lastTickAt) / 1000));
      this._lastTickAt = now;
      this._hostSim.step(dt);
      if (now - this._lastStateBroadcastAt >= 48) {
        this._lastStateBroadcastAt = now;
        this._broadcastStateNow(false);
      }
    }, 33);
  }

  _stopHostLoop() {
    if (this._hostInterval) {
      clearInterval(this._hostInterval);
      this._hostInterval = null;
    }
  }

  _broadcastStateNow(forceOrbs = false) {
    if (!this._hostSim || !this.client?.isInRoom || !this.client.room?.isMasterClient) return;
    this._emit('state', this._hostSim);
    if (this.client.room.playerCount <= 1) return;

    this._orbSyncCounter += 1;
    const includeOrbs = Boolean(forceOrbs || this._forceOrbSync || this._orbSyncCounter % 4 === 0);
    this._forceOrbSync = false;
    try {
      const snap = this._hostSim.exportNetState({ includeOrbs });
      this.client.sendEvent(EV_STATE, encodeJsonBytes(snap), { reliable: false, receivers: 'others' });
    } catch {}
  }

  _setupEnteredRoom(photonRoom, options = {}, { forceRoomCode } = {}) {
    this._stopHostLoop();
    this._hostSim = null;
    this._guestState = createEmptyStateMirror();
    this._lastSentDx = 0;
    this._lastSentDy = 0;
    this._lastSentBoost = false;
    this._joinOptions = options;
    this._lastRoomCode = forceRoomCode || photonRoom.customProperties?.roomCode || photonRoom.name;

    const localNum = this.client.localPlayer?.number || 1;
    const localPid = playerIdFromNumber(localNum);
    const props = photonRoom.customProperties || {};
    const roomCode = forceRoomCode || props.roomCode || photonRoom.name;
    const mapId = props.mapId || options.mapId || 'deep_moss';
    const mode = props.mode || options.mode || 'battle_arena';
    const maxPlayers = photonRoom.maxPlayers || Number(options.maxPlayers) || 10;
    const isPrivate = Boolean(props.isPrivate ?? options.isPrivate);

    const localUsername = (typeof options.username === 'string' && options.username.trim()) || 'Warrior';
    try {
      this.client.setPlayerName(localUsername);
    } catch {}
    const localAccountLevel = Math.max(1, Math.min(200, Math.floor(Number(options.accountLevel) || 1)));
    try {
      this.client.setPlayerProperties({
        username: localUsername,
        characterId: options.characterId || 'crimson_knight',
        colorTheme: options.colorTheme || '',
        skinId: options.skinId || 'molten_edge',
        deathMessage: options.deathMessage || DEFAULT_DEATH_MESSAGE,
        publicKillAnnounce: Boolean(options.publicKillAnnounce),
        accountLevel: localAccountLevel,
      });
    } catch {}

    if (photonRoom.isMasterClient) {
      this._hostSim = new LocalSimulation({
        mode,
        mapId,
        username: localUsername,
        characterId: options.characterId || 'crimson_knight',
        colorTheme: options.colorTheme || '',
        skinId: options.skinId || 'molten_edge',
        shopUpgrades: options.shopUpgrades || {},
        deathMessage: options.deathMessage || DEFAULT_DEATH_MESSAGE,
        publicKillAnnounce: Boolean(options.publicKillAnnounce),
        accountLevel: localAccountLevel,
        localId: localPid,
        isNetworkHost: true,
        roomCode,
        maxPlayers,
        isPrivate,
        hostId: localPid,
        ...this._createHostCallbacks(),
      });

      // Add any existing players already inside the room if applicable
      for (const pl of photonRoom.players) {
        if (pl.number !== localNum && !pl.isInactive) {
          const plProps = pl.customProperties || {};
          this._hostSim.addNetworkPlayer(
            playerIdFromNumber(pl.number),
            {
              username: plProps.username || pl.name || 'Warrior',
              characterId: plProps.characterId || 'crimson_knight',
              colorTheme: plProps.colorTheme || '',
              skinId: plProps.skinId || 'molten_edge',
              deathMessage: plProps.deathMessage || DEFAULT_DEATH_MESSAGE,
              publicKillAnnounce: Boolean(plProps.publicKillAnnounce),
              accountLevel: Math.max(1, Math.floor(Number(plProps.accountLevel) || 1)),
            },
            false
          );
        }
      }

      this._startHostLoop();
      this._broadcastStateNow(true);
    } else {
      this._guestState.roomCode = roomCode;
      this._guestState.mapId = mapId;
      this._guestState.mode = mode;
      this._guestState.maxPlayers = maxPlayers;
      this._guestState.isPrivate = isPrivate;

      const sendJoinInfo = () => {
        if (!this.client?.isInRoom || this.client.room?.isMasterClient) return;
        try {
          this.client.sendEvent(
            EV_JOIN_INFO,
            encodeJsonBytes({
              username: localUsername,
              characterId: options.characterId || 'crimson_knight',
              colorTheme: options.colorTheme || '',
              skinId: options.skinId || 'molten_edge',
              shopUpgrades: options.shopUpgrades || {},
              deathMessage: options.deathMessage || DEFAULT_DEATH_MESSAGE,
              publicKillAnnounce: Boolean(options.publicKillAnnounce),
              accountLevel: localAccountLevel,
            }),
            { reliable: true, receivers: 'masterClient' }
          );
        } catch {}
      };
      sendJoinInfo();
      setTimeout(sendJoinInfo, 280);
      this._emit('state', this._guestState);
    }

    return this.room;
  }

  async _createPhotonRoom(options = {}, { isPrivate = false } = {}) {
    this.lastError = '';
    try {
      const client = await this._ensureConnected(options.username);
      if (client.isInRoom) {
        await client.leaveRoom(false);
      }
      const maxPlayers = isPrivate ? Math.min(10, Math.max(5, Number(options.maxPlayers) || 10)) : 10;
      const mode = options.mode || 'battle_arena';
      const mapId = options.mapId || 'deep_moss';

      for (let attempt = 0; attempt < 3; attempt++) {
        const roomCode = generateRoomCode(6);
        try {
          const photonRoom = await client.createRoom(roomCode, {
            isVisible: !isPrivate,
            isOpen: true,
            maxPlayers,
            emptyRoomTtlMs: 0,
            playerTtlMs: 0,
            publishUserId: false,
            customProperties: {
              roomCode,
              mode,
              mapId,
              phase: 'playing',
              isPrivate: Boolean(isPrivate),
            },
            lobbyProperties: ['roomCode', 'mode', 'mapId', 'phase', 'isPrivate'],
          });
          return this._setupEnteredRoom(photonRoom, { ...options, isPrivate, maxPlayers }, { forceRoomCode: roomCode });
        } catch (err) {
          if (isRealtimeError(err) && err.code === 'roomAlreadyExists' && attempt < 2) {
            continue;
          }
          throw err;
        }
      }
      return null;
    } catch (err) {
      this.lastError = this._formatPhotonError(err, 'Could not create Photon room.');
      return null;
    }
  }

  async quickPlay(options = {}) {
    this.lastError = '';
    try {
      const client = await this._ensureConnected(options.username);
      if (client.isInRoom) {
        await client.leaveRoom(false);
      }
      const candidates = await this._getJoinablePublicRooms(client, options.mapId);
      for (const candidate of candidates.slice(0, 3)) {
        try {
          const photonRoom = await client.joinRoom(candidate.name);
          return this._setupEnteredRoom(photonRoom, { ...options, isPrivate: false });
        } catch (err) {
          if (
            isRealtimeError(err) &&
            (err.code === 'roomFull' || err.code === 'roomClosed' || err.code === 'roomNotFound' || err.code === 'noMatchFound')
          ) {
            continue;
          }
          throw err;
        }
      }
      return null;
    } catch (err) {
      if (!isRealtimeError(err) || err.code !== 'noMatchFound') {
        this.lastError = this._formatPhotonError(err, 'No open rooms found.');
      }
      return null;
    }
  }

  async playOnline(options = {}) {
    this.lastError = '';
    try {
      const client = await this._ensureConnected(options.username);
      if (client.isInRoom) {
        await client.leaveRoom(false);
      }
      const candidates = await this._getJoinablePublicRooms(client, options.mapId);
      for (const candidate of candidates.slice(0, 3)) {
        try {
          const photonRoom = await client.joinRoom(candidate.name);
          return this._setupEnteredRoom(photonRoom, { ...options, isPrivate: false });
        } catch (err) {
          if (
            isRealtimeError(err) &&
            (err.code === 'roomFull' || err.code === 'roomClosed' || err.code === 'roomNotFound' || err.code === 'noMatchFound')
          ) {
            continue;
          }
          throw err;
        }
      }
      return await this.createPublicRoom(options);
    } catch (err) {
      this.lastError = this._formatPhotonError(err, 'Could not join online match.');
      return null;
    }
  }

  async createPublicRoom(options = {}) {
    return this._createPhotonRoom(options, { isPrivate: false });
  }

  async createPrivateRoom(options = {}) {
    return this._createPhotonRoom(options, { isPrivate: true });
  }

  async createInstantFriendsRoom(options = {}) {
    return this._createPhotonRoom({ ...options, maxPlayers: 10 }, { isPrivate: true });
  }

  async joinByRoomId(roomId, options = {}) {
    return this.joinByCode(roomId, options);
  }

  async joinByCode(rawCode, options = {}) {
    this.lastError = '';
    const code = sanitizeRoomLookup(String(rawCode || '')).toUpperCase();
    if (!code) {
      this.lastError = 'Enter a valid room code or invite link.';
      return null;
    }
    try {
      const client = await this._ensureConnected(options.username);
      if (client.isInRoom) {
        await client.leaveRoom(false);
      }
      const photonRoom = await client.joinRoom(code);
      return this._setupEnteredRoom(photonRoom, options, { forceRoomCode: photonRoom.customProperties?.roomCode || code });
    } catch (err) {
      this.lastError = this._formatPhotonError(err, 'Room not found or already closed.');
      return null;
    }
  }

  async tryReconnect() {
    if (!this._lastRoomCode || !this._joinOptions) return null;
    return this.joinByCode(this._lastRoomCode, this._joinOptions);
  }

  getRoomShareInfo() {
    const r = this.room;
    if (!r) return null;
    const maxPlayers = Number(r.state?.maxPlayers) || 10;
    let humanCount = 0;
    r.state?.players?.forEach((p) => {
      if (!p.isBot) humanCount += 1;
    });
    return {
      roomId: r.state?.roomCode || r.roomId,
      roomCode: r.state?.roomCode || r.roomId,
      mapId: r.state?.mapId || 'deep_moss',
      humanCount,
      maxPlayers,
      isJoinable: humanCount < maxPlayers,
    };
  }

  getLiveRoomDetails() {
    const r = this.room;
    if (!r) return null;
    const members = [];
    let humanCount = 0;
    r.state?.players?.forEach((p, id) => {
      if (!p.isBot) humanCount += 1;
      members.push({
        id,
        name: p.name || 'Warrior',
        isBot: Boolean(p.isBot),
        isLocal: id === r.sessionId,
        isHost: Boolean(p.isHost),
        alive: Boolean(p.alive),
        swordCount: p.swordCount || 0,
        level: p.level || 1,
      });
    });
    members.sort(
      (a, b) =>
        Number(a.isBot) - Number(b.isBot) ||
        Number(b.isLocal) - Number(a.isLocal) ||
        (b.swordCount || 0) - (a.swordCount || 0)
    );
    return {
      isConnected: true,
      roomId: r.roomId,
      roomCode: r.state?.roomCode || r.roomId,
      isPrivate: Boolean(r.state?.isPrivate),
      mapId: r.state?.mapId || 'deep_moss',
      maxPlayers: Number(r.state?.maxPlayers) || 10,
      humanCount,
      members,
    };
  }

  sendInput(dx, dy, boost = false) {
    if (!this.client?.isInRoom || !this.client.room) return;
    if (this.client.room.isMasterClient && this._hostSim) {
      this._hostSim.setInput(dx, dy, boost);
      return;
    }

    const qx = Math.round((Number(dx) || 0) * 1000) / 1000;
    const qy = Math.round((Number(dy) || 0) * 1000) / 1000;
    const b = Boolean(boost);
    const isZeroMove = qx === 0 && qy === 0;
    const wasZeroMove = this._lastSentDx === 0 && this._lastSentDy === 0;
    const isZeroAll = isZeroMove && !b;
    const wasZeroAll = wasZeroMove && !this._lastSentBoost;
    if (isZeroAll && wasZeroAll) return;

    const stopJustReleased = isZeroMove && !wasZeroMove;
    const now = performance.now();
    const changed = qx !== this._lastSentDx || qy !== this._lastSentDy || b !== this._lastSentBoost;
    if (!changed && now - this.lastInputSentAt < 110) return;
    if (!isZeroAll && !stopJustReleased && changed && !wasZeroAll && now - this.lastInputSentAt < 22 && b === this._lastSentBoost) return;

    this.lastInputSentAt = now;
    this._lastSentDx = qx;
    this._lastSentDy = qy;
    this._lastSentBoost = b;
    try {
      this.client.sendEvent(EV_INPUT, { dx: qx, dy: qy, boost: b }, { reliable: false, receivers: 'masterClient' });
    } catch {}
  }

  respawn() {
    if (!this.client?.isInRoom || !this.client.room) return;
    if (this.client.room.isMasterClient && this._hostSim) {
      this._hostSim.respawnLocal();
      this._broadcastStateNow(false);
      return;
    }
    try {
      this.client.sendEvent(EV_RESPAWN, 1, { reliable: true, receivers: 'masterClient' });
    } catch {}
  }

  updateDeathMessage(deathMessage, publicKillAnnounce) {
    if (!this.client?.isInRoom || !this.client.room) return;
    try {
      this.client.setPlayerProperties({
        deathMessage: deathMessage || DEFAULT_DEATH_MESSAGE,
        publicKillAnnounce: Boolean(publicKillAnnounce),
      });
    } catch {}
    if (this.client.room.isMasterClient && this._hostSim) {
      this._hostSim.updatePlayerDeathMessage(this._hostSim.localId, deathMessage, publicKillAnnounce);
      return;
    }
    try {
      this.client.sendEvent(
        EV_DEATH_MSG,
        encodeJsonBytes({ deathMessage, publicKillAnnounce }),
        { reliable: true, receivers: 'masterClient' }
      );
    } catch {}
  }

  updateAccountLevel(accountLevel) {
    if (!this.client?.isInRoom || !this.client.room) return;
    const safeLevel = Math.max(1, Math.min(200, Math.floor(Number(accountLevel) || 1)));
    try {
      this.client.setPlayerProperties({ accountLevel: safeLevel });
    } catch {}
    if (this.client.room.isMasterClient && this._hostSim) {
      this._hostSim.updatePlayerAccountLevel(this._hostSim.localId, safeLevel);
      this._broadcastStateNow(false);
      return;
    }
    try {
      this.client.sendEvent(
        EV_ACCOUNT_LEVEL,
        encodeJsonBytes({ accountLevel: safeLevel }),
        { reliable: true, receivers: 'masterClient' }
      );
    } catch {}
  }

  async leave() {
    this._stopHostLoop();
    this._hostSim = null;
    this._guestState = createEmptyStateMirror();
    if (this.client?.isInRoom) {
      try {
        await this.client.leaveRoom(false);
      } catch {}
    }
  }
}

export const multiplayerClient = new MultiplayerClient();
