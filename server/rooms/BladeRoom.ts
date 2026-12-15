import { Room, matchMaker, type Client, type StepContext } from 'colyseus';
import type { Rewind } from '@colyseus/core';
import {
  ARENA_MAPS,
  ARENA_RADIUS,
  CHARACTERS,
  FINAL_SHOWDOWN_REMAINING_SECONDS,
  MATCH_DURATION_SECONDS,
  MAX_ROOM_PARTICIPANTS,
  SWORD_SKINS,
  ZONE_SHRINK_AT_REMAINING_SECONDS,
  computeLoadoutBonuses,
} from '../../src/data/gameConfig.js';
import { DEFAULT_DEATH_MESSAGE, sanitizeDeathMessage, sanitizeUsername } from '../../src/utils/sanitize.js';
import {
  BLADE_PHYSICS,
  SHARED_ARENA_RADIUS,
  SHARED_TICK_RATE,
  SHARED_TWO_PI,
  applyBladeMovement,
  evaluateBladeInteraction,
  type ArenaPhysicsConfig,
  type BladeInputCommand,
} from '../../shared/bladePhysics.ts';
import {
  BladeRoomState,
  EnemyState,
  OrbState,
  PlayerInput,
  PlayerState,
  type BladeRoomStateType,
  type PlayerInputType,
  type PlayerStateType,
} from '../../shared/bladeSchema.ts';
import {
  COMBAT_FEEL_TUNING,
  OBJECTIVE_TUNING,
  RESPAWN_TUNING,
  RETENTION_LOOP_TUNING,
  RUN_PERKS,
  resolveBladeTier,
  resolveStreakTier,
  rollPerkChoices,
} from '../../shared/retentionConfig.ts';

export interface BladeRoomMetadata {
  roomCode: string;
  mapId: string;
  mode: string;
  isPrivate: boolean;
  hostName: string;
  phase: string;
  humanCount: number;
  maxPlayers: number;
}

interface ForgeZoneRuntime {
  id: string;
  x: number;
  y: number;
  radius: number;
  timeLeft: number;
  maxTime: number;
  progress: number;
  capturerId: string;
  capturerName: string;
  contested: boolean;
}

interface BountyRuntime {
  targetId: string;
  targetKind: 'player' | 'enemy';
  targetName: string;
  x: number;
  y: number;
  swordCount: number;
  rewardCoins: number;
  rewardScore: number;
}

interface FighterMeta {
  isBot: boolean;
  deathMessage: string;
  publicKillAnnounce: boolean;
  shopUpgrades: Record<string, number>;
  perks: Record<string, number>;
  pendingPerkIds: string[];
  hitCooldowns: Map<string, number>;
  clashCooldownUntil: number;
  lastSlashAtMs: number;
  kbVx: number;
  kbVy: number;
  comboCount: number;
  comboTimer: number;
  streakKills: number;
  bestStreak: number;
  clutchKills: number;
  aegisCooldown: number;
  bladeTier: number;
  botTargetAngle: number;
  botRetargetTimer: number;
  botBoostTimer: number;
  botAttackTimer: number;
  lastInputCmd: BladeInputCommand;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = [
  'Kael',
  'Vexis',
  'Ronan',
  'Lyra',
  'Draven',
  'Sora',
  'Zephyr',
  'Nyx',
  'Orin',
  'Kira',
  'Talon',
  'Valkor',
];
const VALID_MAP_IDS = new Set(ARENA_MAPS.map((m) => m.id));
const EMPTY_INPUT: BladeInputCommand = {
  dx: 0,
  dy: 0,
  boost: false,
  dash: false,
  attack: false,
  block: false,
  aimAngle: 0,
};

function generateRoomCode(length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

function normalizeRoomCode(raw: unknown): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function resolveMapId(raw: unknown): string {
  const id = String(raw || '').trim();
  if (id && VALID_MAP_IDS.has(id)) return id;
  return ARENA_MAPS[0]?.id || 'deep_moss';
}

export class BladeRoom extends Room<{
  state: BladeRoomStateType;
  input: PlayerInputType;
  metadata: BladeRoomMetadata;
}> {
  inputs = this.defineInput(PlayerInput);
  seatReservationTimeout = 45;
  private rewind!: Rewind;
  private fighterMeta = new Map<string, FighterMeta>();
  private enemyMeta = new Map<string, { hitCooldowns: Map<string, number>; dirX: number; dirY: number; retargetTimer: number }>();
  private mapPhysicsCfg: ArenaPhysicsConfig = { arenaRadius: SHARED_ARENA_RADIUS };
  private orbSeq = 0;
  private enemySeq = 0;
  private botSeq = 0;
  private fxQueue: Array<Record<string, unknown>> = [];
  private bossSpawnTimer = 42;
  private orbMaintainTimer = 0;
  private metaSyncTimer = 0;
  private objectiveBroadcastTimer = 0;
  private forgeZone: ForgeZoneRuntime | null = null;
  private forgeZoneSpawnTimer = OBJECTIVE_TUNING.FORGE_FIRST_SPAWN_SEC;
  private bounty: BountyRuntime | null = null;
  private bountyReassignTimer = OBJECTIVE_TUNING.BOUNTY_FIRST_ASSIGN_SEC;
  private zoneSeq = 0;
  private matchEnded = false;
  private hostName = 'Arena Host';

  async onCreate(options: Record<string, any> = {}) {
    const requestedCode = normalizeRoomCode(options.roomCode || options.room);
    let roomCode = requestedCode.length === 6 && !matchMaker.getLocalRoomById(requestedCode)
      ? requestedCode
      : generateRoomCode(6);
    while (matchMaker.getLocalRoomById(roomCode)) {
      roomCode = generateRoomCode(6);
    }
    const mapId = resolveMapId(options.mapId || options.map);
    const mode = String(options.mode || 'battle_arena');
    const isPrivate = Boolean(options.isPrivate);
    const maxPlayers = Math.max(2, Math.min(MAX_ROOM_PARTICIPANTS, Number(options.maxPlayers) || MAX_ROOM_PARTICIPANTS));
    this.hostName = sanitizeUsername(options.username || 'Warrior');

    // Use the clean 6-character code as the roomId so joinById(roomCode) works directly!
    this.roomId = roomCode;
    this.seatReservationTimeout = 45;
    this.maxClients = maxPlayers;
    this.patchRate = 50; // 20Hz authoritative snapshots
    this.autoBatchMessages = true;

    const state = new BladeRoomState();
    state.roomCode = roomCode;
    state.mapId = mapId;
    state.mode = mode;
    state.phase = 'playing';
    state.isPrivate = isPrivate;
    state.maxPlayers = maxPlayers;
    state.safeRadius = ARENA_RADIUS;
    state.matchTime = 0;
    state.wave = 1;
    this.state = state;

    await this.setMatchmaking({
      private: isPrivate,
      maxClients: maxPlayers,
      metadata: {
        roomCode,
        mapId,
        mode,
        isPrivate,
        hostName: this.hostName,
        phase: 'playing',
        humanCount: 0,
        maxPlayers,
      },
    });

    // Enable Colyseus v0.18 server-side lag compensation (rewind history up to 500ms)
    this.rewind = this.allowRewindState({ maxRewindMs: 500 });
    this.rewind.attachAll(this.state.players, { fields: ['x', 'y', 'orbitAngle'] });
    this.rewind.attachAll(this.state.enemies, { fields: ['x', 'y', 'orbitAngle'] });

    // Pre-populate arena orbs & lively AI bots
    this.seedInitialOrbs(130);
    this.ensureBotPopulation();
    this.spawnArenaGuards(6);

    // Register client messages
    this.onMessage('respawn', (client) => {
      this.respawnPlayer(client.sessionId);
    });

    this.onMessage('update_death_message', (client, payload: any) => {
      const meta = this.fighterMeta.get(client.sessionId);
      if (!meta || !payload) return;
      if (typeof payload.deathMessage === 'string') {
        meta.deathMessage = sanitizeDeathMessage(payload.deathMessage);
      }
      if (payload.publicKillAnnounce !== undefined) {
        meta.publicKillAnnounce = Boolean(payload.publicKillAnnounce);
      }
    });

    this.onMessage('update_account_level', (client, payload: any) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !payload) return;
      p.accountLevel = Math.max(1, Math.min(200, Math.floor(Number(payload.accountLevel) || 1)));
    });

    this.onMessage('choose_perk', (client, payload: any) => {
      this.handleChoosePerk(client.sessionId, String(payload?.perkId || ''));
    });

    this.onMessage('ping', (client, payload: any) => {
      client.send('pong', { t: payload?.t || Date.now() });
    });

    // Deterministic 60Hz fixed-timestep authoritative loop
    this.setFixedTimestep((ctx) => this.stepSimulation(ctx), SHARED_TICK_RATE);
  }

  async onJoin(client: Client, options: Record<string, any> = {}) {
    const sid = client.sessionId;
    const username = sanitizeUsername(options.username || 'Warrior');
    const charCfg = CHARACTERS.find((c) => c.id === options.characterId) || CHARACTERS[0];
    const skinId = SWORD_SKINS.some((s) => s.id === options.skinId) ? String(options.skinId) : 'molten_edge';
    const accountLevel = Math.max(1, Math.min(200, Math.floor(Number(options.accountLevel) || 1)));
    const shopUpgrades = (options.shopUpgrades && typeof options.shopUpgrades === 'object') ? options.shopUpgrades : {};

    // Replace one AI bot when a real player joins so arena density stays crisp
    if (this.state.players.size >= MAX_ROOM_PARTICIPANTS) {
      for (const [bid, bp] of this.state.players.entries()) {
        if (bp.isBot) {
          this.state.players.delete(bid);
          this.fighterMeta.delete(bid);
          break;
        }
      }
    }

    const isHost = !this.state.hostId || !this.state.players.has(this.state.hostId);
    if (isHost) {
      this.state.hostId = sid;
      this.hostName = username;
    }

    const spawn = this.findSafeSpawnPoint();
    const player = this.createFighter(sid, {
      name: username,
      characterId: charCfg.id,
      colorTheme: String(options.colorTheme || charCfg.colorTheme || 'crimson'),
      skinId,
      accountLevel,
      shopUpgrades,
      deathMessage: sanitizeDeathMessage(options.deathMessage || DEFAULT_DEATH_MESSAGE),
      publicKillAnnounce: Boolean(options.publicKillAnnounce),
      isBot: false,
      isHost,
      x: spawn.x,
      y: spawn.y,
    });

    this.state.players.set(sid, player);
    await this.syncMatchmakingMetadata();
  }

  onDrop(client: Client, _code: number) {
    try {
      const reconnection = this.allowReconnection(client, 30);
      reconnection?.catch?.(() => {});
    } catch {
      // Room may already be disposing
    }
  }

  onReconnect(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      player.vx = 0;
      player.vy = 0;
    }
  }

  async onLeave(client: Client) {
    const sid = client.sessionId;
    this.state.players.delete(sid);
    this.fighterMeta.delete(sid);

    // Promote next human to host if host left
    if (this.state.hostId === sid) {
      let nextHostId = '';
      for (const [pid, p] of this.state.players.entries()) {
        if (!p.isBot) {
          nextHostId = pid;
          p.isHost = true;
          this.hostName = p.name;
          break;
        }
      }
      this.state.hostId = nextHostId;
    }

    this.ensureBotPopulation();
    await this.syncMatchmakingMetadata();
  }

  private async syncMatchmakingMetadata() {
    let humanCount = 0;
    for (const p of this.state.players.values()) {
      if (!p.isBot) humanCount += 1;
    }
    try {
      await this.setMatchmaking({
        metadata: {
          roomCode: this.state.roomCode,
          mapId: this.state.mapId,
          mode: this.state.mode,
          isPrivate: this.state.isPrivate,
          hostName: this.hostName,
          phase: this.state.phase,
          humanCount,
          maxPlayers: this.state.maxPlayers,
        },
      });
    } catch {
      // Room may be disposing
    }
  }

  private createFighter(
    id: string,
    cfg: {
      name: string;
      characterId: string;
      colorTheme: string;
      skinId: string;
      accountLevel: number;
      shopUpgrades: Record<string, number>;
      deathMessage: string;
      publicKillAnnounce: boolean;
      isBot: boolean;
      isHost: boolean;
      x: number;
      y: number;
    }
  ): PlayerStateType {
    const loadout = computeLoadoutBonuses(cfg.characterId, cfg.skinId, cfg.shopUpgrades);
    const p = new PlayerState();
    p.x = Math.fround(cfg.x);
    p.y = Math.fround(cfg.y);
    p.vx = 0;
    p.vy = 0;
    p.yaw = 0;
    p.orbitAngle = Math.fround(Math.random() * SHARED_TWO_PI);
    p.nitro = 100;
    p.boosting = false;
    p.isDashing = false;
    p.name = cfg.name;
    p.characterId = cfg.characterId;
    p.colorTheme = cfg.colorTheme;
    p.skinId = cfg.skinId;
    p.alive = true;
    p.isBot = cfg.isBot;
    p.isHost = cfg.isHost;
    p.isKing = false;
    p.swordCount = Math.max(2, loadout.startingSwords || 2);
    p.hp = p.swordCount;
    p.maxHp = p.swordCount;
    p.level = 1;
    p.accountLevel = cfg.accountLevel;
    p.xp = 0;
    p.xpToNext = 100;
    p.score = 0;
    p.kills = 0;
    p.bossKills = 0;
    p.pvpKills = 0;
    p.coins = 0;
    p.invulnTimer = RESPAWN_TUNING.SPAWN_PROTECTION_SEC;
    p.spawnProtectTimer = RESPAWN_TUNING.SPAWN_PROTECTION_SEC;
    p.moveSpeed = Math.fround(loadout.speed || BLADE_PHYSICS.BASE_SPEED);
    p.swordOrbitSpeed = Math.fround(4.4 + (loadout.spinBonus || 0));
    p.swordSizeMult = Math.fround(loadout.swordSizeMult || 1.0);
    p.swordDamage = Math.round(24 * (loadout.damageMult || 1));
    p.weaponsCsv = `orbit:${p.swordCount}`;
    this.fighterMeta.set(id, {
      isBot: cfg.isBot,
      deathMessage: cfg.deathMessage,
      publicKillAnnounce: cfg.publicKillAnnounce,
      shopUpgrades: cfg.shopUpgrades,
      perks: {},
      pendingPerkIds: [],
      hitCooldowns: new Map(),
      clashCooldownUntil: 0,
      lastSlashAtMs: 0,
      kbVx: 0,
      kbVy: 0,
      comboCount: 0,
      comboTimer: 0,
      streakKills: 0,
      bestStreak: 0,
      clutchKills: 0,
      aegisCooldown: 0,
      bladeTier: 1,
      botTargetAngle: Math.random() * SHARED_TWO_PI,
      botRetargetTimer: 0.4 + Math.random() * 1.1,
      botBoostTimer: 0,
      botAttackTimer: 0.8 + Math.random() * 1.5,
      lastInputCmd: { ...EMPTY_INPUT },
    });
    this.recalcPlayerScale(p, id);

    return p;
  }

  private recalcPlayerScale(p: PlayerStateType, playerId?: string) {
    const s = Math.max(0, p.swordCount || 0);
    const lvl = Math.max(1, p.level || 1);
    const meta = playerId ? this.fighterMeta.get(playerId) : undefined;
    const tierDef = resolveBladeTier(s);
    if (meta && tierDef.tier > meta.bladeTier && this.state.matchTime > 1.5) {
      meta.bladeTier = tierDef.tier;
      if (!p.isBot) {
        this.fxQueue.push({
          t: 'tier_up',
          playerId,
          tier: tierDef.tier,
          name: tierDef.name,
          accent: tierDef.accentColor,
          x: Math.round(p.x),
          y: Math.round(p.y),
        });
      }
    } else if (meta) {
      meta.bladeTier = tierDef.tier;
    }
    const titanMult = 1 + (meta?.perks?.titan_reach || 0) * 0.14;
    const scale = 1 + Math.min(1.15, Math.max(0, s - 2) * 0.038 + Math.max(0, lvl - 1) * 0.025);
    p.scale = Math.fround(scale);
    p.swordRange = Math.fround((46 + tierDef.reachBonus + Math.min(62, s * 2.8 + (scale - 1) * 32)) * titanMult);
  }

  private handleChoosePerk(sid: string, perkId: string) {
    const p = this.state.players.get(sid);
    const meta = this.fighterMeta.get(sid);
    if (!p || !meta || !perkId) return;
    const perkDef = RUN_PERKS.find((pk) => pk.id === perkId);
    if (!perkDef) return;
    if (meta.pendingPerkIds.length > 0 && !meta.pendingPerkIds.includes(perkId)) return;
    const stacks = meta.perks[perkId] || 0;
    if (stacks >= perkDef.maxStacks) return;
    meta.perks[perkId] = stacks + 1;
    meta.pendingPerkIds = [];

    if (perkId === 'tempest_spin') {
      p.swordOrbitSpeed = Math.fround(Math.min(10.5, (p.swordOrbitSpeed || 4.4) * 1.24));
    } else if (perkId === 'titan_reach') {
      this.recalcPlayerScale(p, sid);
    } else if (perkId === 'vampiric_edge') {
      p.nitro = Math.min(100, (p.nitro || 0) + 30);
    } else if (perkId === 'aegis_counter') {
      meta.aegisCooldown = 0;
    }

    this.fxQueue.push({
      t: 'perk_picked',
      playerId: sid,
      perkId,
      name: perkDef.name,
      accent: perkDef.accent,
      stacks: meta.perks[perkId],
      x: Math.round(p.x),
      y: Math.round(p.y),
    });
    const client = this.clients.find((c) => c.sessionId === sid);
    client?.send('perk_state', { perks: { ...meta.perks }, pendingOffer: null });
  }

  private findSafeSpawnPoint(): { x: number; y: number } {
    const safeR = Math.max(380, (this.state.safeRadius || ARENA_RADIUS) * 0.62);
    let bestX = 0;
    let bestY = 0;
    let bestClearance = -1;

    for (let attempt = 0; attempt < 10; attempt++) {
      const ang = Math.random() * SHARED_TWO_PI;
      const r = Math.sqrt(Math.random()) * safeR;
      const cx = Math.cos(ang) * r;
      const cy = Math.sin(ang) * r;
      let nearest = Infinity;
      for (const p of this.state.players.values()) {
        if (!p.alive) continue;
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (d < nearest) nearest = d;
      }
      if (nearest > bestClearance) {
        bestClearance = nearest;
        bestX = cx;
        bestY = cy;
      }
    }
    return { x: bestX, y: bestY };
  }

  private ensureBotPopulation() {
    const targetTotal = Math.min(MAX_ROOM_PARTICIPANTS, 8);
    while (this.state.players.size < targetTotal) {
      const botId = `bot_${++this.botSeq}`;
      const ch = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)] || CHARACTERS[0];
      const sk = SWORD_SKINS[Math.floor(Math.random() * Math.min(5, SWORD_SKINS.length))] || SWORD_SKINS[0];
      const spawn = this.findSafeSpawnPoint();
      const bot = this.createFighter(botId, {
        name: BOT_NAMES[this.botSeq % BOT_NAMES.length],
        characterId: ch.id,
        colorTheme: ch.colorTheme || 'crimson',
        skinId: sk.id,
        accountLevel: 1 + Math.floor(Math.random() * 12),
        shopUpgrades: {},
        deathMessage: DEFAULT_DEATH_MESSAGE,
        publicKillAnnounce: false,
        isBot: true,
        isHost: false,
        x: spawn.x,
        y: spawn.y,
      });
      this.state.players.set(botId, bot);
    }
  }

  private seedInitialOrbs(count: number) {
    for (let i = 0; i < count; i++) {
      this.spawnRandomOrb();
    }
  }

  private spawnRandomOrb(kindOverride?: string, xOverride?: number, yOverride?: number) {
    const id = `o_${++this.orbSeq}`;
    const orb = new OrbState();
    if (xOverride !== undefined && yOverride !== undefined) {
      orb.x = Math.fround(xOverride);
      orb.y = Math.fround(yOverride);
    } else {
      const rMax = Math.max(450, (this.state.safeRadius || ARENA_RADIUS) * 0.88);
      const ang = Math.random() * SHARED_TWO_PI;
      const dist = Math.sqrt(Math.random()) * rMax;
      orb.x = Math.fround(Math.cos(ang) * dist);
      orb.y = Math.fround(Math.sin(ang) * dist);
    }
    if (kindOverride) {
      orb.kind = kindOverride;
      orb.value = kindOverride === 'coin_large' ? 25 : 10;
    } else {
      let shieldCount = 0;
      let speedCount = 0;
      let magnetCount = 0;
      for (const existing of this.state.orbs.values()) {
        if (existing.kind === 'shield') shieldCount += 1;
        else if (existing.kind === 'speed_potion') speedCount += 1;
        else if (existing.kind === 'magnet') magnetCount += 1;
      }

      const roll = Math.random();
      if (roll < 0.36) {
        orb.kind = 'sword';
        orb.value = 1;
      } else if (roll < 0.385 && shieldCount < 5) {
        orb.kind = 'shield';
        orb.value = 1;
      } else if (roll < 0.41 && speedCount < 5) {
        orb.kind = 'speed_potion';
        orb.value = 1;
      } else if (roll < 0.435 && magnetCount < 4) {
        orb.kind = 'magnet';
        orb.value = 1;
      } else if (roll < 0.56) {
        orb.kind = 'coin_large';
        orb.value = 25;
      } else {
        orb.kind = 'coin';
        orb.value = 10;
      }
    }
    this.state.orbs.set(id, orb);
  }

  private spawnArenaGuards(count: number) {
    for (let i = 0; i < count; i++) {
      this.spawnEnemy(false);
    }
  }

  private spawnEnemy(isBoss: boolean) {
    const id = `${isBoss ? 'boss' : 'mob'}_${++this.enemySeq}`;
    const e = new EnemyState();
    const spawn = this.findSafeSpawnPoint();
    e.x = Math.fround(spawn.x);
    e.y = Math.fround(spawn.y);
    e.isBoss = isBoss;
    e.isKing = isBoss;
    e.scale = isBoss ? 1.85 : 1.0;
    e.swordCount = isBoss ? 10 + Math.min(8, this.state.wave * 2) : 2 + Math.floor(Math.random() * 3);
    e.hp = e.swordCount;
    e.maxHp = e.swordCount;
    e.swordRange = isBoss ? 92 : 48;
    e.swordOrbitSpeed = isBoss ? 3.5 : 4.1;
    e.orbitAngle = Math.fround(Math.random() * SHARED_TWO_PI);
    e.name = isBoss ? 'Colossal Titan' : 'Arena Guard';
    e.skinId = isBoss ? 'obsidian_flame' : 'molten_edge';
    e.characterId = isBoss ? 'void_warlord' : 'crimson_knight';
    this.state.enemies.set(id, e);
    this.enemyMeta.set(id, {
      hitCooldowns: new Map(),
      dirX: Math.cos(Math.random() * SHARED_TWO_PI),
      dirY: Math.sin(Math.random() * SHARED_TWO_PI),
      retargetTimer: 0.6 + Math.random(),
    });

    if (isBoss) {
      this.state.bossAlert = e.name;
      this.fxQueue.push({ t: 'boss_spawn', name: e.name });
      this.fxQueue.push({ t: 'banner', text: `BOSS SPAWNED: ${e.name.toUpperCase()}!` });
    }
  }

  private respawnPlayer(playerId: string) {
    const p = this.state.players.get(playerId);
    const meta = this.fighterMeta.get(playerId);
    if (!p || !meta) return;
    const loadout = computeLoadoutBonuses(p.characterId, p.skinId, meta.shopUpgrades);
    const spawn = this.findSafeSpawnPoint();
    p.x = Math.fround(spawn.x);
    p.y = Math.fround(spawn.y);
    p.vx = 0;
    p.vy = 0;
    p.alive = true;
    p.isKing = false;
    p.respawnTimer = 0;
    p.invulnTimer = RESPAWN_TUNING.SPAWN_PROTECTION_SEC;
    p.spawnProtectTimer = RESPAWN_TUNING.SPAWN_PROTECTION_SEC;
    p.outsideZoneTimer = 0;
    p.nitro = 100;
    p.boosting = false;
    p.isDashing = false;
    p.dashTimer = 0;
    p.dashCooldown = 0;
    p.slashTimer = 0;
    p.slashCooldown = 0;
    p.blockTimer = 0;
    p.shieldCount = 0;
    p.shieldTimer = 0;
    p.speedBoostTimer = 0;
    p.magnetTimer = 0;
    p.swordCount = Math.max(2, loadout.startingSwords || 2);
    p.hp = p.swordCount;
    p.maxHp = p.swordCount;
    p.weaponsCsv = `orbit:${p.swordCount}`;
    meta.kbVx = 0;
    meta.kbVy = 0;
    meta.comboCount = 0;
    meta.comboTimer = 0;
    meta.streakKills = 0;
    this.recalcPlayerScale(p, playerId);
  }

  private stepSimulation(ctx: StepContext) {
    if (this.matchEnded) return;
    const dt = ctx.dt;
    const nowMs = Date.now();

    // 1. Advance match timer & shrinking safe zone
    this.state.matchTime = Math.fround(this.state.matchTime + dt);
    const remaining = Math.max(0, MATCH_DURATION_SECONDS - this.state.matchTime);
    if (remaining <= ZONE_SHRINK_AT_REMAINING_SECONDS) {
      const progress = Math.min(1, (ZONE_SHRINK_AT_REMAINING_SECONDS - remaining) / ZONE_SHRINK_AT_REMAINING_SECONDS);
      this.state.safeRadius = Math.fround(Math.max(460, ARENA_RADIUS * (1 - progress * 0.86)));
    }
    this.state.wave = Math.max(1, 1 + Math.floor(this.state.matchTime / 45));

    // Check match end (time up OR final 30s last-survivor showdown)
    let aliveCount = 0;
    for (const p of this.state.players.values()) {
      if (p.alive) aliveCount += 1;
    }
    if (remaining <= 0 || (remaining <= FINAL_SHOWDOWN_REMAINING_SECONDS && aliveCount <= 1 && this.state.players.size > 1)) {
      this.finishMatch();
      return;
    }

    // 2. Step all players using shared deterministic `applyBladeMovement`
    for (const [sid, p] of this.state.players.entries()) {
      const meta = this.fighterMeta.get(sid);
      if (!meta) continue;

      // Cooldown & buff timers
      if (p.invulnTimer > 0) p.invulnTimer = Math.fround(Math.max(0, p.invulnTimer - dt));
      if (p.spawnProtectTimer > 0) p.spawnProtectTimer = Math.fround(Math.max(0, p.spawnProtectTimer - dt));
      if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.fround(Math.max(0, p.speedBoostTimer - dt));
      if (p.magnetTimer > 0) p.magnetTimer = Math.fround(Math.max(0, p.magnetTimer - dt));
      if (p.shieldTimer > 0) {
        p.shieldTimer = Math.fround(Math.max(0, p.shieldTimer - dt));
        if (p.shieldTimer <= 0) p.shieldCount = 0;
      }
      if (meta.aegisCooldown > 0) meta.aegisCooldown = Math.max(0, meta.aegisCooldown - dt);
      if (meta.comboTimer > 0) {
        meta.comboTimer = Math.max(0, meta.comboTimer - dt);
        if (meta.comboTimer <= 0) meta.comboCount = 0;
      }

      if (!p.alive) {
        if (p.respawnTimer > 0 && remaining > FINAL_SHOWDOWN_REMAINING_SECONDS) {
          p.respawnTimer = Math.fround(Math.max(0, p.respawnTimer - dt));
          if (p.isBot && p.respawnTimer <= 0) {
            this.respawnPlayer(sid);
          }
        }
        continue;
      }

      if (p.isBot) {
        const botCmd = this.computeBotCommand(sid, p, meta, dt);
        if (botCmd.attack && p.slashCooldown <= 0) meta.lastSlashAtMs = nowMs;
        applyBladeMovement(p, botCmd, this.mapPhysicsCfg, dt);
      } else {
        for (const cmd of this.inputs.get(sid)) {
          meta.lastInputCmd.dx = cmd.dx;
          meta.lastInputCmd.dy = cmd.dy;
          meta.lastInputCmd.boost = cmd.boost;
          meta.lastInputCmd.dash = cmd.dash;
          meta.lastInputCmd.attack = cmd.attack;
          meta.lastInputCmd.block = cmd.block;
          meta.lastInputCmd.aimAngle = cmd.aimAngle;
          if (cmd.attack && p.slashCooldown <= 0) {
            meta.lastSlashAtMs = nowMs;
          }
          const wasDashing = p.isDashing;
          applyBladeMovement(p, cmd, this.mapPhysicsCfg, dt);
          if (!wasDashing && p.isDashing) {
            const galeStacks = meta.perks?.gale_dash || 0;
            if (galeStacks > 0) {
              p.dashCooldown = Math.fround(p.dashCooldown * Math.pow(0.68, galeStacks));
            }
            this.fxQueue.push({
              t: 'dash_burst',
              playerId: sid,
              x: Math.round(p.x),
              y: Math.round(p.y),
              ang: p.yaw || 0,
            });
          }
        }
      }

      // Apply knockback decay (from clashes or hits)
      if (Math.abs(meta.kbVx) > 2 || Math.abs(meta.kbVy) > 2) {
        p.x = Math.fround(p.x + meta.kbVx * dt);
        p.y = Math.fround(p.y + meta.kbVy * dt);
        const kbDrag = Math.exp(-9.5 * dt);
        meta.kbVx *= kbDrag;
        meta.kbVy *= kbDrag;
      }

      // Safe zone damage check
      const distCenter = Math.hypot(p.x, p.y);
      if (distCenter > this.state.safeRadius) {
        p.outsideZoneTimer = Math.fround(p.outsideZoneTimer + dt);
        if (p.outsideZoneTimer >= 5.0) {
          p.outsideZoneTimer = 0;
          this.applyBladeDamage(null, sid, p.x, p.y, true);
        }
      } else if (p.outsideZoneTimer > 0) {
        p.outsideZoneTimer = 0;
      }
    }

    // 3. Step AI Enemies / Bosses
    this.stepEnemies(dt);

    // 4. Orb collection & magnet pull
    this.stepOrbPickups(dt);

    // 5. Lag-Compensated Blade Combat & 120ms Blade Clash Evaluation
    this.stepCombat(nowMs);

    // 6. Step Forge Surge Zone & Active Bounty Hook
    this.stepForgeZone(dt);
    this.stepBounty(dt);

    // 7. Update King Crown
    this.updateKingCrown();

    // 8. Maintain arena orbs & boss timer
    this.orbMaintainTimer += dt;
    if (this.orbMaintainTimer >= 0.65) {
      this.orbMaintainTimer = 0;
      if (this.state.orbs.size < 130) {
        const deficit = Math.min(8, 130 - this.state.orbs.size);
        for (let i = 0; i < deficit; i++) this.spawnRandomOrb();
      }
      if (this.state.enemies.size < 5) {
        this.spawnEnemy(false);
      }
    }

    this.bossSpawnTimer -= dt;
    if (this.bossSpawnTimer <= 0) {
      this.bossSpawnTimer = 65;
      let hasBoss = false;
      for (const e of this.state.enemies.values()) {
        if (e.isBoss) {
          hasBoss = true;
          break;
        }
      }
      if (!hasBoss) this.spawnEnemy(true);
    }

    // 9. Broadcast Forge Zone + Bounty objective snapshot at ~5Hz (no schema index changes needed!)
    this.objectiveBroadcastTimer += dt;
    if (this.objectiveBroadcastTimer >= 0.2) {
      this.objectiveBroadcastTimer = 0;
      this.broadcast('objective_state', {
        forgeZone: this.forgeZone ? { ...this.forgeZone } : null,
        bounty: this.bounty ? { ...this.bounty } : null,
      });
    }

    // 10. Broadcast batched FX events once per tick
    if (this.fxQueue.length > 0) {
      this.broadcast('fx', this.fxQueue);
      this.fxQueue = [];
    }

    // 11. Periodic matchmaking metadata refresh
    this.metaSyncTimer += dt;
    if (this.metaSyncTimer >= 5) {
      this.metaSyncTimer = 0;
      void this.syncMatchmakingMetadata();
    }
  }

  private stepForgeZone(dt: number) {
    if (!this.forgeZone) {
      this.forgeZoneSpawnTimer -= dt;
      if (this.forgeZoneSpawnTimer <= 0) {
        const maxR = Math.max(280, Math.min(ARENA_RADIUS - 420, (this.state.safeRadius || ARENA_RADIUS) * 0.65));
        const ang = Math.random() * SHARED_TWO_PI;
        const r = Math.min(260, maxR * 0.35) + Math.sqrt(Math.random()) * Math.max(40, maxR - Math.min(260, maxR * 0.35));
        this.forgeZone = {
          id: `fz_${++this.zoneSeq}`,
          x: Math.round(Math.cos(ang) * r),
          y: Math.round(Math.sin(ang) * r),
          radius: OBJECTIVE_TUNING.FORGE_RADIUS,
          timeLeft: OBJECTIVE_TUNING.FORGE_ACTIVE_DURATION_SEC,
          maxTime: OBJECTIVE_TUNING.FORGE_ACTIVE_DURATION_SEC,
          progress: 0,
          capturerId: '',
          capturerName: '',
          contested: false,
        };
        this.fxQueue.push({
          t: 'zone_spawn',
          x: this.forgeZone.x,
          y: this.forgeZone.y,
          radius: this.forgeZone.radius,
        });
      }
      return;
    }

    const fz = this.forgeZone;
    fz.timeLeft -= dt;
    if (fz.timeLeft <= 0 || Math.hypot(fz.x, fz.y) > Math.max(200, (this.state.safeRadius || ARENA_RADIUS) - 60)) {
      this.forgeZone = null;
      this.forgeZoneSpawnTimer = OBJECTIVE_TUNING.FORGE_RESPAWN_INTERVAL_SEC;
      return;
    }

    const inside: Array<[string, PlayerStateType]> = [];
    const rSq = fz.radius * fz.radius;
    for (const [sid, p] of this.state.players.entries()) {
      if (!p.alive) continue;
      const dx = p.x - fz.x;
      const dy = p.y - fz.y;
      if (dx * dx + dy * dy <= rSq) inside.push([sid, p]);
    }

    if (inside.length === 1) {
      const [holderId, holder] = inside[0];
      fz.contested = false;
      if (fz.capturerId && fz.capturerId !== holderId) {
        fz.progress = Math.max(0, fz.progress - (dt / OBJECTIVE_TUNING.FORGE_CAPTURE_TIME_SEC) * 1.4);
        if (fz.progress <= 0.01) {
          fz.capturerId = holderId;
          fz.capturerName = holder.name;
        }
      } else {
        fz.capturerId = holderId;
        fz.capturerName = holder.name;
        fz.progress = Math.min(1, fz.progress + dt / OBJECTIVE_TUNING.FORGE_CAPTURE_TIME_SEC);
      }

      if (fz.progress >= 1) {
        const meta = this.fighterMeta.get(holderId);
        const greedMult = 1 + (meta?.perks?.bounty_magnet || 0) * 0.35;
        const bonusCoins = Math.round(OBJECTIVE_TUNING.FORGE_REWARD_COINS * greedMult);
        holder.coins += bonusCoins;
        holder.score += OBJECTIVE_TUNING.FORGE_REWARD_SCORE;
        holder.nitro = Math.min(100, (holder.nitro || 0) + OBJECTIVE_TUNING.FORGE_REWARD_NITRO);
        holder.speedBoostTimer = Math.max(holder.speedBoostTimer || 0, OBJECTIVE_TUNING.FORGE_FURY_DURATION_SEC * 0.75);
        for (let b = 0; b < OBJECTIVE_TUNING.FORGE_REWARD_BLADES; b++) {
          if (holder.swordCount < 24) {
            holder.swordCount += 1;
            holder.hp = holder.swordCount;
            holder.maxHp = Math.max(holder.maxHp, holder.swordCount);
            holder.weaponsCsv = `orbit:${holder.swordCount}`;
          }
        }
        this.recalcPlayerScale(holder, holderId);
        this.grantXp(holder, OBJECTIVE_TUNING.FORGE_REWARD_XP, holderId);
        this.fxQueue.push({
          t: 'zone_captured',
          playerId: holderId,
          playerName: holder.name,
          x: fz.x,
          y: fz.y,
          coins: bonusCoins,
          score: OBJECTIVE_TUNING.FORGE_REWARD_SCORE,
          blades: OBJECTIVE_TUNING.FORGE_REWARD_BLADES,
        });
        this.forgeZone = null;
        this.forgeZoneSpawnTimer = OBJECTIVE_TUNING.FORGE_RESPAWN_INTERVAL_SEC;
      }
    } else if (inside.length > 1) {
      fz.contested = true;
    } else {
      fz.contested = false;
      fz.progress = Math.max(0, fz.progress - dt * OBJECTIVE_TUNING.FORGE_DECAY_RATE * 0.25);
      if (fz.progress <= 0) {
        fz.capturerId = '';
        fz.capturerName = '';
      }
    }
  }

  private stepBounty(dt: number) {
    if (this.bounty) {
      const target =
        this.bounty.targetKind === 'player'
          ? this.state.players.get(this.bounty.targetId)
          : this.state.enemies.get(this.bounty.targetId);
      const alive = target && (this.bounty.targetKind === 'player' ? (target as PlayerStateType).alive : (target.swordCount || 0) > 0);
      if (!alive) {
        this.bounty = null;
        this.bountyReassignTimer = OBJECTIVE_TUNING.BOUNTY_REASSIGN_DELAY_SEC;
      } else {
        this.bounty.x = Math.round(target.x);
        this.bounty.y = Math.round(target.y);
        this.bounty.swordCount = target.swordCount || 1;
        return;
      }
    }

    this.bountyReassignTimer -= dt;
    if (this.bountyReassignTimer > 0) return;

    let best: BountyRuntime | null = null;
    let bestScore = -Infinity;
    for (const [pid, p] of this.state.players.entries()) {
      if (!p.alive) continue;
      const sc = (p.isKing ? 420 : 0) + (p.swordCount || 1) * 30 + (p.kills || 0) * 15;
      if (sc > bestScore) {
        bestScore = sc;
        best = {
          targetId: pid,
          targetKind: 'player',
          targetName: p.name || 'Rival',
          x: Math.round(p.x),
          y: Math.round(p.y),
          swordCount: p.swordCount || 1,
          rewardCoins: OBJECTIVE_TUNING.BOUNTY_REWARD_COINS,
          rewardScore: OBJECTIVE_TUNING.BOUNTY_REWARD_SCORE,
        };
      }
    }
    for (const [eid, e] of this.state.enemies.entries()) {
      if ((e.swordCount || 0) <= 0 || !e.isBoss) continue;
      const sc = 550 + (e.swordCount || 1) * 25;
      if (sc > bestScore) {
        bestScore = sc;
        best = {
          targetId: eid,
          targetKind: 'enemy',
          targetName: e.name || 'Titan',
          x: Math.round(e.x),
          y: Math.round(e.y),
          swordCount: e.swordCount || 1,
          rewardCoins: OBJECTIVE_TUNING.BOUNTY_REWARD_COINS + 45,
          rewardScore: OBJECTIVE_TUNING.BOUNTY_REWARD_SCORE + 120,
        };
      }
    }
    if (best) {
      this.bounty = best;
      this.fxQueue.push({
        t: 'bounty_marked',
        targetId: best.targetId,
        targetName: best.targetName,
        x: best.x,
        y: best.y,
        rewardCoins: best.rewardCoins,
      });
    } else {
      this.bountyReassignTimer = 3.0;
    }
  }

  private computeBotCommand(sid: string, p: PlayerStateType, meta: FighterMeta, dt: number): BladeInputCommand {
    meta.botRetargetTimer -= dt;
    meta.botBoostTimer = Math.max(0, meta.botBoostTimer - dt);
    meta.botAttackTimer -= dt;

    let steerX = Math.cos(meta.botTargetAngle);
    let steerY = Math.sin(meta.botTargetAngle);
    let wantBoost = meta.botBoostTimer > 0;
    let wantAttack = false;
    let wantDash = false;

    // Stay inside safe zone
    const dCenter = Math.hypot(p.x, p.y);
    if (dCenter > this.state.safeRadius * 0.82) {
      steerX = -p.x / Math.max(1, dCenter);
      steerY = -p.y / Math.max(1, dCenter);
      wantBoost = p.nitro > 35;
    } else if (meta.botRetargetTimer <= 0) {
      meta.botRetargetTimer = 0.35 + Math.random() * 0.55;
      let bestTargetX = 0;
      let bestTargetY = 0;
      let foundTarget = false;
      let bestDist = 420;

      // Hunt weaker player or flee stronger one
      for (const [oid, other] of this.state.players.entries()) {
        if (oid === sid || !other.alive) continue;
        const d = Math.hypot(other.x - p.x, other.y - p.y);
        if (d < bestDist) {
          if (other.swordCount > p.swordCount + 2) {
            bestTargetX = p.x - (other.x - p.x);
            bestTargetY = p.y - (other.y - p.y);
            bestDist = d;
            foundTarget = true;
            wantBoost = p.nitro > 40;
          } else if (other.swordCount <= p.swordCount && p.swordCount >= 3) {
            bestTargetX = other.x;
            bestTargetY = other.y;
            bestDist = d;
            foundTarget = true;
            if (d < 165 && meta.botAttackTimer <= 0) {
              wantAttack = true;
              meta.botAttackTimer = 1.2 + Math.random();
            }
          }
        }
      }

      if (!foundTarget) {
        let bestOrbDist = 520;
        for (const o of this.state.orbs.values()) {
          const d = Math.hypot(o.x - p.x, o.y - p.y);
          const score = o.kind === 'sword' ? d * 0.72 : d;
          if (score < bestOrbDist) {
            bestOrbDist = score;
            bestTargetX = o.x;
            bestTargetY = o.y;
            foundTarget = true;
          }
        }
      }

      if (foundTarget) {
        meta.botTargetAngle = Math.atan2(bestTargetY - p.y, bestTargetX - p.x);
      } else {
        meta.botTargetAngle += (Math.random() - 0.5) * 1.4;
      }
      if (Math.random() < 0.14 && p.nitro > 55) meta.botBoostTimer = 0.55;
      if (Math.random() < 0.08 && p.dashCooldown <= 0) wantDash = true;
      steerX = Math.cos(meta.botTargetAngle);
      steerY = Math.sin(meta.botTargetAngle);
    }

    return {
      dx: steerX,
      dy: steerY,
      boost: wantBoost,
      dash: wantDash,
      attack: wantAttack,
      block: false,
      aimAngle: meta.botTargetAngle,
    };
  }

  private stepEnemies(dt: number) {
    for (const [eid, e] of this.state.enemies.entries()) {
      const em = this.enemyMeta.get(eid);
      if (!em) continue;

      em.retargetTimer -= dt;
      if (em.retargetTimer <= 0) {
        em.retargetTimer = 0.6 + Math.random() * 0.9;
        let nearestDist = e.isBoss ? 900 : 520;
        let target: PlayerStateType | null = null;
        for (const p of this.state.players.values()) {
          if (!p.alive) continue;
          const d = Math.hypot(p.x - e.x, p.y - e.y);
          if (d < nearestDist) {
            nearestDist = d;
            target = p;
          }
        }
        if (target) {
          const dx = target.x - e.x;
          const dy = target.y - e.y;
          const d = Math.max(1, Math.hypot(dx, dy));
          em.dirX = dx / d;
          em.dirY = dy / d;
        } else {
          const ang = Math.random() * SHARED_TWO_PI;
          em.dirX = Math.cos(ang);
          em.dirY = Math.sin(ang);
        }
      }

      const spd = e.isBoss ? 255 : 225;
      e.vx = Math.fround(em.dirX * spd);
      e.vy = Math.fround(em.dirY * spd);
      let nx = e.x + e.vx * dt;
      let ny = e.y + e.vy * dt;
      const maxR = Math.max(420, this.state.safeRadius - 80);
      const dist = Math.hypot(nx, ny);
      if (dist > maxR) {
        nx = (nx / dist) * maxR;
        ny = (ny / dist) * maxR;
        em.dirX = -em.dirX;
        em.dirY = -em.dirY;
      }
      e.x = Math.fround(nx);
      e.y = Math.fround(ny);
      e.orbitAngle = Math.fround((e.orbitAngle + (e.swordOrbitSpeed || 4.1) * dt) % SHARED_TWO_PI);
    }
  }

  private stepOrbPickups(dt: number) {
    for (const [oid, orb] of this.state.orbs.entries()) {
      // Magnet ONLY pulls nearby coins & swords when close, accelerating smoothly into the player
      const isMagnetTarget = orb.kind === 'coin' || orb.kind === 'coin_large' || orb.kind === 'sword';
      if (isMagnetTarget) {
        let bestPlayer: PlayerStateType | null = null;
        let bestDistSq = Infinity;
        let bestPullR = 240;
        for (const p of this.state.players.values()) {
          if (!p.alive || (p.magnetTimer || 0) <= 0) continue;
          const pullR = 240 * Math.max(1, p.scale || 1);
          const dx = p.x - orb.x;
          const dy = p.y - orb.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < pullR * pullR && dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPlayer = p;
            bestPullR = pullR;
          }
        }
        if (bestPlayer && bestDistSq > 1) {
          const d = Math.sqrt(bestDistSq);
          const closeness = Math.max(0, Math.min(1, 1 - d / bestPullR));
          const pullSpeed = 480 + closeness * 560;
          const step = Math.min(d, pullSpeed * dt);
          orb.x = Math.fround(orb.x + ((bestPlayer.x - orb.x) / d) * step);
          orb.y = Math.fround(orb.y + ((bestPlayer.y - orb.y) / d) * step);
        }
      }

      for (const [sid, p] of this.state.players.entries()) {
        if (!p.alive) continue;
        const basePickup = isMagnetTarget && (p.magnetTimer || 0) > 0 ? 86 : 72;
        const pickupR = basePickup * Math.max(1, p.scale || 1);
        const dx = orb.x - p.x;
        const dy = orb.y - p.y;
        if (dx * dx + dy * dy > pickupR * pickupR) continue;

        if (orb.kind === 'sword') {
          if (p.swordCount < 24) {
            p.swordCount += 1;
            p.hp = p.swordCount;
            p.maxHp = Math.max(p.maxHp, p.swordCount);
            p.weaponsCsv = `orbit:${p.swordCount}`;
            this.recalcPlayerScale(p);
          } else {
            p.score += 15;
          }
          this.grantXp(p, 14, sid);
        } else if (orb.kind === 'shield') {
          p.shieldCount = Math.min(2, p.shieldCount + 1);
          p.shieldTimer = 6.0;
          this.fxQueue.push({ t: 'sfx', name: 'shieldPickup', playerId: sid });
        } else if (orb.kind === 'speed_potion') {
          p.speedBoostTimer = 4.5;
          this.fxQueue.push({ t: 'sfx', name: 'speedPotion', playerId: sid });
        } else if (orb.kind === 'magnet') {
          p.magnetTimer = 8.0;
          this.fxQueue.push({ t: 'sfx', name: 'levelUp', playerId: sid });
        } else {
          const val = orb.value || 10;
          p.coins += val;
          p.score += val;
          this.grantXp(p, Math.round(val * 0.9), sid);
        }

        this.state.orbs.delete(oid);
        break;
      }
    }
  }

  private stepCombat(nowMs: number) {
    const entries = Array.from(this.state.players.entries());

    // 1. Player vs Player (with Colyseus v0.18 Lag-Compensated Rewind + 120ms Blade Clash!)
    for (let i = 0; i < entries.length; i++) {
      const [idA, pA] = entries[i];
      if (!pA.alive || pA.swordCount <= 0) continue;
      const metaA = this.fighterMeta.get(idA);
      if (!metaA) continue;

      // Rewind targets to what human attacker A actually saw on screen
      const seenByA = !pA.isBot ? this.rewind.lastSeenBy(idA) : null;

      for (let j = i + 1; j < entries.length; j++) {
        const [idB, pB] = entries[j];
        if (!pB.alive) continue;
        const metaB = this.fighterMeta.get(idB);
        if (!metaB) continue;

        const targetX = seenByA ? seenByA.value(pB, 'x') : pB.x;
        const targetY = seenByA ? seenByA.value(pB, 'y') : pB.y;
        const targetOrbit = seenByA ? seenByA.value(pB, 'orbitAngle') : pB.orbitAngle;

        const res = evaluateBladeInteraction(
          {
            x: pA.x,
            y: pA.y,
            scale: pA.scale,
            swordCount: pA.swordCount,
            swordRange: pA.swordRange,
            orbitAngle: pA.orbitAngle,
            slashTimer: pA.slashTimer,
            blockTimer: pA.blockTimer,
          },
          {
            x: targetX,
            y: targetY,
            scale: pB.scale,
            swordCount: pB.swordCount,
            swordRange: pB.swordRange,
            orbitAngle: targetOrbit,
            slashTimer: pB.slashTimer,
            blockTimer: pB.blockTimer,
          }
        );

        const withinClashWindow =
          metaA.lastSlashAtMs > 0 &&
          metaB.lastSlashAtMs > 0 &&
          Math.abs(metaA.lastSlashAtMs - metaB.lastSlashAtMs) <= BLADE_PHYSICS.CLASH_WINDOW_SEC * 1000;

        // Blade Clash / Parry check
        if ((res.clash || (res.hit && withinClashWindow)) && nowMs >= metaA.clashCooldownUntil && nowMs >= metaB.clashCooldownUntil) {
          metaA.clashCooldownUntil = nowMs + 280;
          metaB.clashCooldownUntil = nowMs + 280;
          metaA.kbVx = -res.knockDirX * BLADE_PHYSICS.CLASH_KNOCKBACK;
          metaA.kbVy = -res.knockDirY * BLADE_PHYSICS.CLASH_KNOCKBACK;
          metaB.kbVx = res.knockDirX * BLADE_PHYSICS.CLASH_KNOCKBACK;
          metaB.kbVy = res.knockDirY * BLADE_PHYSICS.CLASH_KNOCKBACK;
          this.fxQueue.push({
            t: 'clash',
            x: Math.round(res.contactX),
            y: Math.round(res.contactY),
            win: pA.swordCount >= pB.swordCount,
          });
          continue;
        }

        if (!res.hit) continue;

        // Apply blade hit from A -> B and B -> A on per-pair cooldown
        const cdAB = metaA.hitCooldowns.get(idB) || 0;
        if (nowMs >= cdAB && pB.invulnTimer <= 0 && pB.spawnProtectTimer <= 0 && !pB.isDashing) {
          metaA.hitCooldowns.set(idB, nowMs + 260);
          metaB.kbVx = res.knockDirX * BLADE_PHYSICS.HIT_KNOCKBACK;
          metaB.kbVy = res.knockDirY * BLADE_PHYSICS.HIT_KNOCKBACK;
          this.applyBladeDamage(idA, idB, res.contactX, res.contactY, false);
        }

        if (pB.alive && pB.swordCount > 0) {
          const cdBA = metaB.hitCooldowns.get(idA) || 0;
          if (nowMs >= cdBA && pA.invulnTimer <= 0 && pA.spawnProtectTimer <= 0 && !pA.isDashing) {
            metaB.hitCooldowns.set(idA, nowMs + 260);
            metaA.kbVx = -res.knockDirX * BLADE_PHYSICS.HIT_KNOCKBACK;
            metaA.kbVy = -res.knockDirY * BLADE_PHYSICS.HIT_KNOCKBACK;
            this.applyBladeDamage(idB, idA, res.contactX, res.contactY, false);
          }
        }
      }
    }

    // 2. Players vs Enemies/Bosses (also lag-compensated for human attackers)
    for (const [sid, p] of entries) {
      if (!p.alive) continue;
      const meta = this.fighterMeta.get(sid);
      if (!meta) continue;
      const seen = !p.isBot ? this.rewind.lastSeenBy(sid) : null;

      for (const [eid, e] of this.state.enemies.entries()) {
        const em = this.enemyMeta.get(eid);
        if (!em) continue;
        const ex = seen ? seen.value(e, 'x') : e.x;
        const ey = seen ? seen.value(e, 'y') : e.y;
        const dx = ex - p.x;
        const dy = ey - p.y;
        const dist = Math.hypot(dx, dy);
        const reach = (p.swordRange || 46) + (e.swordRange || 48) * 0.72;
        if (dist > reach) continue;

        const cdPE = meta.hitCooldowns.get(eid) || 0;
        if (nowMs >= cdPE && p.swordCount > 0) {
          meta.hitCooldowns.set(eid, nowMs + 240);
          e.swordCount = Math.max(0, e.swordCount - 1);
          e.hp = e.swordCount;
          this.fxQueue.push({
            t: 'clash',
            x: Math.round((p.x + e.x) * 0.5),
            y: Math.round((p.y + e.y) * 0.5),
            win: true,
          });
          if (e.swordCount <= 0) {
            const rewardScore = e.isBoss ? 320 : 65;
            const rewardCoins = e.isBoss ? 120 : 22;
            p.score += rewardScore;
            p.coins += rewardCoins;
            p.kills += 1;
            if (e.isBoss) {
              p.bossKills += 1;
              this.state.bossAlert = '';
            }
            this.grantXp(p, e.isBoss ? 160 : 40, sid);
            this.fxQueue.push({
              t: 'kill_confirm',
              killerId: sid,
              x: Math.round(e.x),
              y: Math.round(e.y),
              rewardScore,
              isBoss: e.isBoss,
              isKing: e.isKing,
              combo: 1,
            });
            for (let k = 0; k < (e.isBoss ? 6 : 2); k++) {
              const ang = Math.random() * SHARED_TWO_PI;
              const r = 40 + Math.random() * 80;
              this.spawnRandomOrb(k === 0 ? 'sword' : 'coin_large', e.x + Math.cos(ang) * r, e.y + Math.sin(ang) * r);
            }
            this.state.enemies.delete(eid);
            this.enemyMeta.delete(eid);
            continue;
          }
        }

        const cdEP = em.hitCooldowns.get(sid) || 0;
        if (nowMs >= cdEP && p.invulnTimer <= 0 && p.spawnProtectTimer <= 0 && !p.isDashing) {
          em.hitCooldowns.set(sid, nowMs + 420);
          this.applyBladeDamage(null, sid, (p.x + e.x) * 0.5, (p.y + e.y) * 0.5, false, e.name);
        }
      }
    }
  }

  private applyBladeDamage(
    attackerId: string | null,
    victimId: string,
    hitX: number,
    hitY: number,
    fromZone: boolean,
    envKillerName?: string
  ) {
    const victim = this.state.players.get(victimId);
    if (!victim || !victim.alive) return;

    // Shield absorbs a hit with crisp parry feedback
    if (!fromZone && victim.shieldCount > 0) {
      victim.shieldCount -= 1;
      if (victim.shieldCount <= 0) victim.shieldTimer = 0;
      victim.invulnTimer = 0.28;
      this.fxQueue.push({ t: 'parry', playerId: victimId, x: Math.round(hitX), y: Math.round(hitY) });
      return;
    }

    const victimPreSwords = victim.swordCount || 1;
    const victimMeta = this.fighterMeta.get(victimId);
    victim.swordCount = Math.max(0, victim.swordCount - 1);
    victim.hp = victim.swordCount;
    victim.weaponsCsv = `orbit:${victim.swordCount}`;
    this.recalcPlayerScale(victim, victimId);

    // Aegis Counter perk in multiplayer
    if (victim.swordCount === 1 && victimMeta && (victimMeta.perks?.aegis_counter || 0) > 0 && victimMeta.aegisCooldown <= 0) {
      const aegisStacks = victimMeta.perks.aegis_counter;
      victimMeta.aegisCooldown = Math.max(7, 12 - (aegisStacks - 1) * 3);
      victim.shieldCount = Math.max(1, victim.shieldCount);
      victim.shieldTimer = Math.max(victim.shieldTimer, 1.8 + (aegisStacks - 1) * 0.6);
      victim.speedBoostTimer = Math.max(victim.speedBoostTimer, 1.8);
      victim.invulnTimer = Math.max(victim.invulnTimer, 0.35);
      this.fxQueue.push({ t: 'parry', playerId: victimId, x: Math.round(victim.x), y: Math.round(victim.y), isAegis: true });
    }

    // Scatter a dropped sword orb nearby
    const ang = Math.random() * SHARED_TWO_PI;
    const dist = 75 + Math.random() * 80;
    const tx = Math.max(-ARENA_RADIUS + 60, Math.min(ARENA_RADIUS - 60, victim.x + Math.cos(ang) * dist));
    const ty = Math.max(-ARENA_RADIUS + 60, Math.min(ARENA_RADIUS - 60, victim.y + Math.sin(ang) * dist));
    this.spawnRandomOrb('sword', tx, ty);
    this.fxQueue.push({
      t: 'scatter_swords',
      ox: Math.round(victim.x),
      oy: Math.round(victim.y),
      skinId: victim.skinId || 'molten_edge',
      pts: [{ x: Math.round(tx), y: Math.round(ty) }],
    });

    if (victim.swordCount > 0) {
      this.fxQueue.push({ t: 'clash', x: Math.round(hitX), y: Math.round(hitY), win: false });
      return;
    }

    // Victim eliminated!
    const wasKing = victim.isKing;
    const wasBounty = Boolean(this.bounty && this.bounty.targetKind === 'player' && this.bounty.targetId === victimId);
    const victimBestStreak = victimMeta?.bestStreak || 0;
    const victimClutchKills = victimMeta?.clutchKills || 0;
    victim.alive = false;
    victim.isKing = false;
    victim.respawnTimer = victim.isBot ? 2.5 : RESPAWN_TUNING.AUTO_RESPAWN_COUNTDOWN_SEC;
    if (victimMeta) {
      victimMeta.streakKills = 0;
      victimMeta.comboCount = 0;
      victimMeta.comboTimer = 0;
    }

    const attacker = attackerId ? this.state.players.get(attackerId) : null;
    const attackerMeta = attackerId ? this.fighterMeta.get(attackerId) : null;
    const killerName = attacker ? attacker.name : fromZone ? 'Storm Zone' : envKillerName || 'Arena Guard';
    const taunt = attackerMeta?.deathMessage || DEFAULT_DEATH_MESSAGE;

    if (attacker && attackerMeta) {
      attacker.kills += 1;
      if (!victim.isBot) attacker.pvpKills += 1;
      attackerMeta.comboCount += 1;
      attackerMeta.comboTimer = 5.0;
      attackerMeta.streakKills += 1;
      attackerMeta.bestStreak = Math.max(attackerMeta.bestStreak, attackerMeta.streakKills);
      const streakTier = resolveStreakTier(attackerMeta.streakKills);
      const streakMult = streakTier?.rewardMult || 1;
      const greedMult = 1 + (attackerMeta.perks?.bounty_magnet || 0) * 0.35;
      const isClutch =
        attacker.swordCount <= RETENTION_LOOP_TUNING.CLUTCH_LOW_BLADE_THRESHOLD ||
        victimPreSwords >= attacker.swordCount + RETENTION_LOOP_TUNING.CLUTCH_OUTNUMBERED_DIFF;

      let rewardScore = Math.round(((wasKing ? 180 : 75) + attackerMeta.comboCount * 20) * streakMult);
      let rewardCoins = Math.round((wasKing ? 60 : 25) * streakMult * greedMult);

      if (wasBounty && this.bounty) {
        const bCoins = Math.round(this.bounty.rewardCoins * greedMult);
        rewardCoins += bCoins;
        rewardScore += this.bounty.rewardScore;
        attacker.nitro = Math.min(100, (attacker.nitro || 0) + OBJECTIVE_TUNING.BOUNTY_REWARD_NITRO);
        this.fxQueue.push({
          t: 'bounty_claimed',
          playerId: attackerId,
          targetName: victim.name,
          coins: bCoins,
          score: this.bounty.rewardScore,
          x: Math.round(victim.x),
          y: Math.round(victim.y),
        });
        this.bounty = null;
        this.bountyReassignTimer = OBJECTIVE_TUNING.BOUNTY_REASSIGN_DELAY_SEC;
      }

      if (isClutch) {
        attackerMeta.clutchKills += 1;
        rewardCoins += RETENTION_LOOP_TUNING.CLUTCH_COIN_BONUS;
        rewardScore += RETENTION_LOOP_TUNING.CLUTCH_SCORE_BONUS;
        attacker.nitro = Math.min(100, (attacker.nitro || 0) + RETENTION_LOOP_TUNING.CLUTCH_NITRO_BONUS);
        this.fxQueue.push({
          t: 'clutch_kill',
          playerId: attackerId,
          victimName: victim.name,
          coins: RETENTION_LOOP_TUNING.CLUTCH_COIN_BONUS,
          x: Math.round(victim.x),
          y: Math.round(victim.y),
        });
      }

      const vampStacks = attackerMeta.perks?.vampiric_edge || 0;
      if (vampStacks > 0 || isClutch) {
        attacker.nitro = Math.min(100, (attacker.nitro || 0) + vampStacks * 25);
        const addBlades = vampStacks + (isClutch ? RETENTION_LOOP_TUNING.CLUTCH_BLADE_RESTORE : 0);
        for (let b = 0; b < addBlades; b++) {
          if (attacker.swordCount < 24) {
            attacker.swordCount += 1;
            attacker.hp = attacker.swordCount;
            attacker.maxHp = Math.max(attacker.maxHp, attacker.swordCount);
            attacker.weaponsCsv = `orbit:${attacker.swordCount}`;
          }
        }
        this.recalcPlayerScale(attacker, attackerId || undefined);
      }

      attacker.score += rewardScore;
      attacker.coins += rewardCoins;
      this.grantXp(attacker, (wasKing ? 90 : 45) + (wasBounty ? OBJECTIVE_TUNING.BOUNTY_REWARD_XP : 0), attackerId || undefined);

      this.fxQueue.push({
        t: 'kill_confirm',
        killerId: attackerId,
        x: Math.round(victim.x),
        y: Math.round(victim.y),
        rewardScore,
        rewardCoins,
        isKing: wasKing,
        isBoss: false,
        isClutch,
        isBounty: wasBounty,
        combo: attackerMeta.comboCount,
        streakKills: attackerMeta.streakKills,
      });
    }

    this.fxQueue.push({
      t: 'kill_feed',
      killerId: attackerId || '',
      killerName,
      victimName: victim.name,
      wasKing,
    });

    this.fxQueue.push({
      t: 'player_death',
      victimId,
      killerId: attackerId || '',
      x: Math.round(victim.x),
      y: Math.round(victim.y),
      taunt,
    });

    // Notify human victim directly to open DeathScreen
    if (!victim.isBot) {
      const client = this.clients.find((c) => c.sessionId === victimId);
      const remainingSec = Math.max(0, MATCH_DURATION_SECONDS - this.state.matchTime);
      const canRespawn = remainingSec > FINAL_SHOWDOWN_REMAINING_SECONDS;
      if (!canRespawn) {
        let alivePlayers = 0;
        let aliveHumans = 0;
        for (const pl of this.state.players.values()) {
          if (pl.alive) {
            alivePlayers += 1;
            if (!pl.isBot) aliveHumans += 1;
          }
        }
        if (alivePlayers <= 1 || aliveHumans === 0) {
          this.finishMatch();
          return;
        }
      }
      client?.send('died', {
        killerId: attackerId || null,
        killerName,
        killerCharacterId: attacker?.characterId || 'crimson_knight',
        taunt,
        deathMessage: taunt,
        score: victim.score,
        kills: victim.kills,
        bossKills: victim.bossKills,
        pvpKills: victim.pvpKills,
        coins: victim.coins,
        bestStreak: victimBestStreak,
        clutchKills: victimClutchKills,
        activeHookLabel: this.forgeZone
          ? 'Forge Surge Active · Jump back in!'
          : this.bounty
          ? `Bounty on ${this.bounty.targetName} · Claim +${this.bounty.rewardCoins} Coins!`
          : 'Arena heated up · Jump back in!',
        survivalTime: Math.floor(this.state.matchTime),
        canRespawn,
        isMultiplayer: true,
      });
    }
  }

  private grantXp(p: PlayerStateType, amount: number, playerId?: string) {
    p.xp += Math.max(0, Math.round(amount));
    let leveledUp = false;
    const meta = playerId ? this.fighterMeta.get(playerId) : undefined;
    while (p.xp >= p.xpToNext) {
      p.xp -= p.xpToNext;
      p.level += 1;
      p.xpToNext = Math.round(100 + p.level * 45);
      if (p.swordCount < 24) {
        p.swordCount += 1;
        p.hp = p.swordCount;
        p.maxHp = Math.max(p.maxHp, p.swordCount);
        p.weaponsCsv = `orbit:${p.swordCount}`;
      }
      this.recalcPlayerScale(p, playerId);
      leveledUp = true;

      if (playerId && !p.isBot && meta && RETENTION_LOOP_TUNING.PERK_OFFER_LEVELS.includes(p.level)) {
        const choices = rollPerkChoices(meta.perks, RETENTION_LOOP_TUNING.PERK_CHOICES_COUNT);
        meta.pendingPerkIds = choices.map((c) => c.id);
        const client = this.clients.find((c) => c.sessionId === playerId);
        client?.send('perk_state', {
          perks: { ...meta.perks },
          pendingOffer: {
            level: p.level,
            choices,
            timeLeft: RETENTION_LOOP_TUNING.PERK_OFFER_DURATION_SEC,
          },
        });
      }
    }
    if (leveledUp && playerId && !p.isBot) {
      const client = this.clients.find((c) => c.sessionId === playerId);
      client?.send('level_up', {
        level: p.level,
        swordCount: p.swordCount,
      });
    }
  }

  private updateKingCrown() {
    let bestId = '';
    let bestScore = 0;
    for (const [pid, p] of this.state.players.entries()) {
      if (!p.alive) {
        if (p.isKing) p.isKing = false;
        continue;
      }
      const rankScore = p.kills * 100 + p.swordCount * 10 + p.score * 0.05;
      if (rankScore > bestScore && p.kills >= 1) {
        bestScore = rankScore;
        bestId = pid;
      }
    }
    for (const [pid, p] of this.state.players.entries()) {
      const shouldBeKing = pid === bestId && bestId !== '';
      if (p.isKing !== shouldBeKing) p.isKing = shouldBeKing;
    }
  }

  private finishMatch() {
    this.matchEnded = true;
    this.state.phase = 'ended';
    const standings = Array.from(this.state.players.entries())
      .map(([id, p]) => ({
        id,
        name: p.name,
        kills: p.kills,
        score: p.score,
        coins: p.coins,
        bossKills: p.bossKills,
        pvpKills: p.pvpKills,
        isBot: p.isBot,
        characterId: p.characterId,
      }))
      .sort((a, b) => b.score - a.score || b.kills - a.kills);

    const winner = standings[0] || null;
    const survivalTime = Math.floor(this.state.matchTime);

    for (const client of this.clients) {
      const me = this.state.players.get(client.sessionId);
      client.send('match_end', {
        roomCode: this.state.roomCode,
        mapId: this.state.mapId,
        isVictory: Boolean(winner && winner.id === client.sessionId),
        winnerName: winner?.name || 'Blade Champion',
        winnerCharacterId: winner?.characterId || 'crimson_knight',
        score: me?.score ?? 0,
        kills: me?.kills ?? 0,
        bossKills: me?.bossKills ?? 0,
        pvpKills: me?.pvpKills ?? 0,
        coins: me?.coins ?? 0,
        survivalTime,
        matchTime: survivalTime,
        standings,
        winner,
      });
    }
    void this.syncMatchmakingMetadata();
  }
}
