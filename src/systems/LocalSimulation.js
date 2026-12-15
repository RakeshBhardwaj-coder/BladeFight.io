import {
  ARENA_RADIUS,
  BOT_NAMES,
  CHARACTERS,
  FINAL_SHOWDOWN_REMAINING_SECONDS,
  MATCH_DURATION_SECONDS,
  SWORD_SKINS,
  UPGRADE_POOL,
  WEAPON_EVOLUTIONS,
  ZONE_SHRINK_AT_REMAINING_SECONDS,
  computeLoadoutBonuses,
  getKillStreakMeta,
} from '../data/gameConfig.js';
import { DEFAULT_DEATH_MESSAGE, sanitizeDeathMessage } from '../utils/sanitize.js';
import {
  COMBAT_FEEL_TUNING,
  MOVEMENT_TUNING,
  OBJECTIVE_TUNING,
  RESPAWN_TUNING,
  RETENTION_LOOP_TUNING,
  RUN_PERKS,
  SCALING_TUNING,
  getNextStreakTier,
  resolveBladeTier,
  resolveStreakTier,
  rollPerkChoices,
} from '../../shared/retentionConfig.ts';

const SHIELD_DURATION = 5.0;
const SPEED_BOOST_DURATION = 4.5;
const MAGNET_DURATION = 8.0;
const MAGNET_PULL_RADIUS = 240;
const MAGNET_BASE_PULL_SPEED = 480;
const MAGNET_CLOSE_BONUS_SPEED = 560;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export class LocalSimulation {
  constructor({
    mode,
    mapId,
    username,
    characterId,
    colorTheme,
    skinId,
    shopUpgrades,
    deathMessage,
    publicKillAnnounce,
    accountLevel = 1,
    localId,
    isNetworkHost = false,
    roomCode = '',
    maxPlayers = 10,
    isPrivate = false,
    hostId = '',
    skipInitialLocalPlayer = false,
    skipInitialWorld = false,
    onFx,
    onLevelUp,
    onAnyLevelUp,
    onKilled,
    onAnyKilled,
    onMatchEnded,
    onAnyMatchEnded,
  }) {
    this.mode = mode || 'solo';
    this.isDemo = this.mode === 'demo';
    this.isNetworkHost = Boolean(isNetworkHost);
    this.roomCode = roomCode || '';
    this.maxPlayers = Number(maxPlayers) || 10;
    this.isPrivate = Boolean(isPrivate);
    this.hostId = hostId || '';
    this.mapId = mapId || 'deep_moss';
    this.shopUpgrades = shopUpgrades || {};
    this.phase = 'playing';
    this.matchTime = 0;
    this.safeRadius = ARENA_RADIUS;
    this.wave = 1;
    this.bossAlert = '';
    this.paused = false;

    this.players = new Map();
    this.enemies = new Map();
    this.orbs = new Map();
    this.projectiles = new Map();
    this.playerMeta = new Map();
    this.enemyMeta = new Map();
    this.projMeta = new Map();

    this.onFx = onFx;
    this.onLevelUp = onLevelUp;
    this.onAnyLevelUp = onAnyLevelUp;
    this.onKilled = onKilled;
    this.onAnyKilled = onAnyKilled;
    this.onMatchEnded = onMatchEnded;
    this.onAnyMatchEnded = onAnyMatchEnded;

    this.localId = localId || 'local_player';
    if (this.isNetworkHost && !this.hostId) {
      this.hostId = this.localId;
    }
    this.nextId = 1;
    this.spawnTimer = this.isDemo ? 0.5 : 1.6;
    this.swordSpawnTimer = this.isDemo ? 0.6 : 1.8;
    this.powerupSpawnTimer = this.isDemo ? 3.5 : 6.5;
    this.bossTimer = mode === 'boss_rush' ? 6 : 38;
    this.bossIndex = 0;
    this.nextKingTime = 8;
    this.regicideUntil = 0;
    this.firstBloodClaimed = false;
    this.fxQueue = [];
    this.input = { dx: 0, dy: 0, boost: false, dashQueued: false };
    this.localDeathTimer = 0;
    this.pendingDeathPayload = null;

    // Core Session Loop: High-Risk / High-Reward Arena Objectives & Active Bounty Hook
    this.forgeZone = null;
    this.forgeZoneSpawnTimer = this.isDemo ? 999 : OBJECTIVE_TUNING.FORGE_FIRST_SPAWN_SEC;
    this.bounty = null;
    this.bountyReassignTimer = this.isDemo ? 999 : OBJECTIVE_TUNING.BOUNTY_FIRST_ASSIGN_SEC;
    this.activeHook = null;

    if (skipInitialWorld) {
      return;
    }

    if (!skipInitialLocalPlayer) {
      const localSpawn = this.isDemo ? { x: -80, y: 20 } : this._findSafeSpawnPoint(this.localId);
      const charCfg = CHARACTERS.find((c) => c.id === characterId) || CHARACTERS[0];
      this._createPlayer(this.localId, {
        name: username || 'Warrior',
        isBot: false,
        isHost: this.isNetworkHost ? (!this.hostId || this.hostId === this.localId) : false,
        isKing: false,
        characterId: charCfg.id,
        colorTheme: colorTheme || charCfg.colorTheme || '',
        skinId: skinId || 'molten_edge',
        shopUpgrades: this.shopUpgrades,
        deathMessage: deathMessage || DEFAULT_DEATH_MESSAGE,
        publicKillAnnounce: Boolean(publicKillAnnounce),
        accountLevel: Math.max(1, Math.min(200, Math.floor(Number(accountLevel) || 1))),
        x: localSpawn.x,
        y: localSpawn.y,
      });

      if (this.isDemo) {
        const lp = this.players.get(this.localId);
        const lMeta = this.playerMeta.get(this.localId);
        if (lp && lMeta) {
          lp.swordCount = 4;
          lp.hp = 4;
          lp.maxHp = 4;
          lp.invulnTimer = 0.2;
          lMeta.weapons.orbit = 4;
          lp.weaponsCsv = 'orbit:4';
          this._recalcPlayerScale(lp);
        }
      }
    }

    // Spawn normal rival players; strongest ones can rise as Kings over time
    const botCount = this.isDemo ? 5 : mode === 'endless' ? 0 : 9;
    const shuffled = BOT_NAMES.filter((n) => n.toLowerCase() !== (username || '').toLowerCase()).sort(() => Math.random() - 0.5);
    for (let i = 0; i < botCount; i++) {
      const bChar = CHARACTERS[(i + 1) % CHARACTERS.length];
      const botId = `bot_${i}`;
      const botAng = (i / Math.max(1, botCount)) * Math.PI * 2 + 0.4;
      const botDist = 280 + (i % 3) * 160;
      const botSpawn = this.isDemo
        ? { x: Math.cos(botAng) * botDist, y: Math.sin(botAng) * botDist }
        : this._findSafeSpawnPoint(botId);
      this._createPlayer(botId, {
        name: shuffled[i] || `Blade${200 + i}`,
        isBot: true,
        isKing: false,
        characterId: bChar.id,
        skinId: ['molten_edge', 'glacial_fang', 'ember_serpent', 'storm_caller'][i % 4],
        deathMessage: ['Too slow!', 'Blade wins!', 'Better luck next time!', 'Skill issue!'][i % 4],
        publicKillAnnounce: false,
        accountLevel: 2 + ((i * 7 + 3) % 24),
        x: botSpawn.x,
        y: botSpawn.y,
        botSeed: i * 11.3 + 1,
      });
      if (this.isDemo) {
        const botP = this.players.get(botId);
        const botMeta = this.playerMeta.get(botId);
        if (botP && botMeta) {
          const targetSwords = i === 0 ? 7 : i === 1 ? 4 : 1 + (i % 2);
          botP.swordCount = targetSwords;
          botP.hp = targetSwords;
          botP.maxHp = targetSwords;
          botP.level = i === 0 ? 3 : 1;
          botP.invulnTimer = 0.2;
          botMeta.weapons.orbit = targetSwords;
          botP.weaponsCsv = `orbit:${targetSwords}`;
          this._recalcPlayerScale(botP);
        }
      }
    }

    if (this.isDemo) {
      // Focused showcase arena around center
      for (let i = 0; i < 24; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 110 + Math.sqrt(Math.random()) * 780;
        this._spawnOrb(i % 4 === 0 ? 'coin_large' : 'coin', Math.cos(ang) * dist, Math.sin(ang) * dist, i % 4 === 0 ? 15 : 5);
      }
      for (let i = 0; i < 44; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 90 + Math.sqrt(Math.random()) * 780;
        this._spawnOrb('sword', Math.cos(ang) * dist, Math.sin(ang) * dist, 1);
      }
      const demoBuffs = ['shield', 'speed_potion', 'magnet'];
      for (let i = 0; i < demoBuffs.length; i++) {
        const ang = (i / demoBuffs.length) * Math.PI * 2;
        const dist = 220 + (i % 2) * 180;
        this._spawnOrb(demoBuffs[i], Math.cos(ang) * dist, Math.sin(ang) * dist, 1);
      }
    } else {
      // Scatter mid and large coins across the arena (no blue XP pills)
      for (let i = 0; i < 78; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 160 + Math.sqrt(Math.random()) * (ARENA_RADIUS - 300);
        this._spawnOrb('coin', Math.cos(ang) * dist, Math.sin(ang) * dist, 5);
      }
      for (let i = 0; i < 30; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 180 + Math.sqrt(Math.random()) * (ARENA_RADIUS - 320);
        this._spawnOrb('coin_large', Math.cos(ang) * dist, Math.sin(ang) * dist, 15);
      }
      // Scatter lots of collectible swords across the enlarged arena
      for (let i = 0; i < 165; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 140 + Math.sqrt(Math.random()) * (ARENA_RADIUS - 260);
        this._spawnOrb('sword', Math.cos(ang) * dist, Math.sin(ang) * dist, 1);
      }
      // Balanced initial power-up scatter (Shield, Speed, Magnet)
      const initialPowerups = [
        { kind: 'shield', count: 6 },
        { kind: 'speed_potion', count: 6 },
        { kind: 'magnet', count: 5 },
      ];
      for (const { kind, count } of initialPowerups) {
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + Math.random() * 0.55;
          const dist = 260 + Math.sqrt(Math.random()) * (ARENA_RADIUS - 440);
          this._spawnOrb(kind, Math.cos(ang) * dist, Math.sin(ang) * dist, 1);
        }
      }
    }
  }

  _createPlayer(id, cfg) {
    const loadout = computeLoadoutBonuses(cfg.characterId, cfg.skinId, cfg.isBot ? {} : cfg.shopUpgrades);
    const charCfg = loadout.charCfg;
    const startSwords = loadout.startingSwords;
    const p = {
      id,
      name: cfg.name,
      isBot: cfg.isBot,
      isHost: Boolean(cfg.isHost),
      isKing: Boolean(cfg.isKing),
      characterId: charCfg.id,
      colorTheme: cfg.colorTheme || charCfg.colorTheme || '',
      skinId: cfg.skinId,
      x: cfg.x,
      y: cfg.y,
      vx: 0,
      vy: 0,
      moveSpeed: loadout.speed,
      hp: startSwords,
      maxHp: Math.max(1, startSwords),
      level: 1,
      accountLevel: Math.max(1, Math.min(200, Math.floor(Number(cfg.accountLevel) || 1))),
      xp: 0,
      xpToNext: 38,
      score: 0,
      kills: 0,
      bossKills: 0,
      pvpKills: 0,
      coins: 0,
      alive: true,
      scale: 1,
      swordCount: startSwords,
      swordOrbitSpeed: 4.4 + loadout.spinBonus,
      swordRange: 46 + (loadout.swordRangeBonus || 0),
      swordSizeMult: loadout.swordSizeMult || 1.0,
      swordDamage: Math.round(24 * loadout.damageMult),
      shieldCount: 0,
      shieldTimer: 0,
      orbitAngle: 0,
      weaponsCsv: `orbit:${startSwords}`,
      evolutionsCsv: '',
      invulnTimer: RESPAWN_TUNING.SPAWN_PROTECTION_SEC,
      spawnProtectTimer: 0,
      respawnTimer: 0,
      nitro: 100,
      boosting: false,
      isDashing: false,
      dashTimer: 0,
      dashCooldown: 0,
      furyTimer: 0,
      speedBoostTimer: 0,
      magnetTimer: 0,
      outsideZoneTimer: 0,
      bladeTier: 1,
      streakKills: 0,
    };
    this.players.set(id, p);
    this.playerMeta.set(id, {
      speed: loadout.speed,
      critChance: loadout.critChance,
      swordRangeBonus: loadout.swordRangeBonus || 0,
      shopUpgrades: cfg.isBot ? {} : cfg.shopUpgrades || {},
      weapons: { orbit: startSwords },
      evolutions: new Set(),
      perks: {},
      pendingPerkOffer: null,
      deathMessage: sanitizeDeathMessage(cfg.deathMessage),
      publicKillAnnounce: Boolean(cfg.publicKillAnnounce),
      hitCooldowns: new Map(),
      attackTimers: { shadow: 0 },
      isMoving: false,
      dirX: 0,
      dirY: 0,
      lastFaceX: 1,
      lastFaceY: 0,
      targetDirX: 0,
      targetDirY: 0,
      kbVx: 0,
      kbVy: 0,
      dashDirX: 1,
      dashDirY: 0,
      parryWindowTimer: 0,
      wasBoosting: false,
      idleTime: 0,
      anchorX: cfg.x,
      anchorY: cfg.y,
      stayTime: 0,
      drainTimer: 0,
      lastX: cfg.x,
      lastY: cfg.y,
      growthTimer: 2 + Math.random() * 2,
      nitroCooldown: 0,
      comboCount: 0,
      comboTimer: 0,
      streakKills: 0,
      bestStreak: 0,
      clutchKills: 0,
      nearMissCooldown: 0,
      aegisCooldown: 0,
      botThinkTimer: Math.random() * 0.14,
      pendingChoices: [],
      botSeed: cfg.botSeed || 1,
    });
    this._recalcPlayerScale(p);
  }

  setInput(dx, dy, boost = false, dash = false) {
    if (this.isDemo) return;
    this.input.boost = Boolean(boost);
    if (dash) this.input.dashQueued = true;
    const len = Math.hypot(dx, dy);
    if (len > 0.01) {
      this.input.dx = dx / Math.max(1, len);
      this.input.dy = dy / Math.max(1, len);
    } else {
      this.input.dx = 0;
      this.input.dy = 0;
    }
  }

  triggerDash(playerId = this.localId) {
    if (this.isDemo) return false;
    if (playerId === this.localId) {
      this.input.dashQueued = true;
      return true;
    }
    const meta = this.playerMeta.get(playerId);
    if (meta) {
      meta.dashQueued = true;
      return true;
    }
    return false;
  }

  choosePerk(perkId, playerId = this.localId) {
    const p = this.players.get(playerId);
    const meta = this.playerMeta.get(playerId);
    if (!p || !meta || !perkId) return false;
    const perkDef = RUN_PERKS.find((pk) => pk.id === perkId);
    if (!perkDef) return false;
    if (meta.pendingPerkOffer && !meta.pendingPerkOffer.choices.some((c) => c.id === perkId)) {
      return false;
    }
    const curStacks = meta.perks[perkId] || 0;
    if (curStacks >= perkDef.maxStacks) return false;
    meta.perks[perkId] = curStacks + 1;
    meta.pendingPerkOffer = null;

    if (perkId === 'tempest_spin') {
      p.swordOrbitSpeed = Math.min(10.5, Number((p.swordOrbitSpeed * 1.24).toFixed(2)));
    } else if (perkId === 'titan_reach') {
      this._recalcPlayerScale(p);
    } else if (perkId === 'vampiric_edge') {
      p.nitro = Math.min(100, (p.nitro || 0) + 30);
    } else if (perkId === 'aegis_counter') {
      meta.aegisCooldown = 0;
    }

    this.fxQueue.push({
      t: 'perk_picked',
      playerId,
      perkId,
      name: perkDef.name,
      accent: perkDef.accent,
      stacks: meta.perks[perkId],
      x: Math.round(p.x),
      y: Math.round(p.y),
    });
    this._plantNextHook(p, meta, 'perk');
    return true;
  }

  getLocalRetentionMeta() {
    const lp = this.players.get(this.localId);
    const meta = this.playerMeta.get(this.localId);
    if (!lp || !meta) return null;
    const bladeTier = resolveBladeTier(lp.swordCount || 0);
    const streakTier = resolveStreakTier(meta.streakKills || 0);
    const nextStreakTier = getNextStreakTier(meta.streakKills || 0);
    const galeStacks = meta.perks?.gale_dash || 0;
    const dashMaxCd = Number((MOVEMENT_TUNING.DASH_COOLDOWN_SEC * Math.pow(0.68, galeStacks)).toFixed(2));
    return {
      bladeTier,
      streakKills: meta.streakKills || 0,
      bestStreak: meta.bestStreak || 0,
      clutchKills: meta.clutchKills || 0,
      streakTier,
      nextStreakTier,
      perks: { ...(meta.perks || {}) },
      pendingPerkOffer: meta.pendingPerkOffer
        ? {
            level: meta.pendingPerkOffer.level,
            choices: meta.pendingPerkOffer.choices,
            timeLeft: Math.max(0, Number((meta.pendingPerkOffer.expiresAt - this.matchTime).toFixed(1))),
          }
        : null,
      dashCooldown: Number(Math.max(0, lp.dashCooldown || 0).toFixed(2)),
      dashMaxCooldown: dashMaxCd,
      isDashing: Boolean(lp.isDashing),
      furyTimer: Number(Math.max(0, lp.furyTimer || 0).toFixed(1)),
      forgeZone: this.forgeZone ? { ...this.forgeZone } : null,
      bounty: this.bounty ? { ...this.bounty } : null,
      activeHook: this.activeHook && this.activeHook.until > this.matchTime ? { ...this.activeHook } : null,
    };
  }

  setPlayerInput(playerId, dx, dy, boost = false) {
    if (playerId === this.localId) {
      this.setInput(dx, dy, boost);
      return;
    }
    const meta = this.playerMeta.get(playerId);
    if (!meta) return;
    meta.wantsBoost = Boolean(boost);
    const len = Math.hypot(dx, dy);
    if (len > 0.01) {
      meta.dirX = dx / Math.max(1, len);
      meta.dirY = dy / Math.max(1, len);
    } else {
      meta.dirX = 0;
      meta.dirY = 0;
    }
  }

  addNetworkPlayer(playerId, cfg = {}, isHost = false) {
    if (!playerId) return;
    const existing = this.players.get(playerId);
    const incomingName = typeof cfg.username === 'string' ? cfg.username.trim() : '';
    if (existing) {
      const existingBase = String(existing.name || '').replace(/^King\s+/i, '').trim();
      const isPlaceholder = !existingBase || existingBase === 'Warrior';
      const incomingIsReal = incomingName && incomingName !== 'Warrior';
      if (incomingIsReal || (incomingName && isPlaceholder)) {
        existing.name = existing.isKing ? `King ${incomingName.replace(/^King\s+/i, '')}` : incomingName;
      }
      if (cfg.characterId) existing.characterId = cfg.characterId;
      if (cfg.colorTheme !== undefined) existing.colorTheme = cfg.colorTheme;
      if (cfg.skinId) existing.skinId = cfg.skinId;
      if (cfg.accountLevel !== undefined) {
        const incoming = Math.max(1, Math.min(200, Math.floor(Number(cfg.accountLevel) || 1)));
        existing.accountLevel = Math.max(existing.accountLevel || 1, incoming);
      }
      const existingMeta = this.playerMeta.get(playerId);
      if (existingMeta) {
        if (typeof cfg.deathMessage === 'string' && cfg.deathMessage.trim()) {
          existingMeta.deathMessage = sanitizeDeathMessage(cfg.deathMessage);
        }
        if (cfg.publicKillAnnounce !== undefined) {
          existingMeta.publicKillAnnounce = Boolean(cfg.publicKillAnnounce);
        }
      }
      existing.isHost = Boolean(isHost);
      existing.isBot = false;
      return;
    }

    // Replace one bot when a remote human joins so total arena combatant count stays balanced
    if (this.players.size >= 10) {
      for (const [bid, bp] of this.players.entries()) {
        if (bp.isBot) {
          this.players.delete(bid);
          this.playerMeta.delete(bid);
          break;
        }
      }
    }

    const spawn = this._findSafeSpawnPoint(playerId);
    const charCfg = CHARACTERS.find((c) => c.id === cfg.characterId) || CHARACTERS[0];
    this._createPlayer(playerId, {
      name: cfg.username || 'Warrior',
      isBot: false,
      isHost: Boolean(isHost),
      isKing: false,
      characterId: charCfg.id,
      colorTheme: cfg.colorTheme || charCfg.colorTheme || '',
      skinId: cfg.skinId || 'molten_edge',
      shopUpgrades: cfg.shopUpgrades || {},
      deathMessage: cfg.deathMessage || DEFAULT_DEATH_MESSAGE,
      publicKillAnnounce: Boolean(cfg.publicKillAnnounce),
      accountLevel: Math.max(1, Math.min(200, Math.floor(Number(cfg.accountLevel) || 1))),
      x: spawn.x,
      y: spawn.y,
    });
  }

  removeNetworkPlayer(playerId) {
    if (!playerId) return;
    this.players.delete(playerId);
    this.playerMeta.delete(playerId);
  }

  updatePlayerDeathMessage(playerId, deathMessage, publicKillAnnounce) {
    const meta = this.playerMeta.get(playerId);
    if (!meta) return;
    if (typeof deathMessage === 'string') meta.deathMessage = sanitizeDeathMessage(deathMessage);
    if (publicKillAnnounce !== undefined) meta.publicKillAnnounce = Boolean(publicKillAnnounce);
  }

  updatePlayerAccountLevel(playerId, accountLevel) {
    const p = this.players.get(playerId);
    if (!p) return;
    const incoming = Math.max(1, Math.min(200, Math.floor(Number(accountLevel) || 1)));
    p.accountLevel = Math.max(p.accountLevel || 1, incoming);
  }

  updatePlayerName(playerId, username) {
    const p = this.players.get(playerId);
    if (!p) return;
    const clean = String(username || '').replace(/^King\s+/i, '').trim().slice(0, 16);
    if (!clean) return;
    p.name = p.isKing ? `King ${clean}` : clean;
  }

  updateRoomMeta({ roomCode, hostId, maxPlayers, isPrivate } = {}) {
    if (roomCode !== undefined) this.roomCode = roomCode;
    if (hostId !== undefined) {
      this.hostId = hostId;
      this.players.forEach((p, id) => {
        if (!p.isBot) p.isHost = id === hostId;
      });
    }
    if (maxPlayers !== undefined) this.maxPlayers = Number(maxPlayers) || 10;
    if (isPrivate !== undefined) this.isPrivate = Boolean(isPrivate);
  }

  updateDemoLoadout({ username, characterId, colorTheme, skinId, mapId, accountLevel } = {}) {
    if (!this.isDemo) return;
    if (mapId) this.mapId = mapId;
    const p = this.players.get(this.localId);
    if (!p) return;
    if (username) {
      p.name = p.isKing ? `King ${username.replace(/^King\s+/i, '')}` : username;
    }
    if (characterId) p.characterId = characterId;
    if (colorTheme !== undefined) p.colorTheme = colorTheme;
    if (skinId) p.skinId = skinId;
    if (accountLevel !== undefined) {
      p.accountLevel = Math.max(1, Math.min(200, Math.floor(Number(accountLevel) || 1)));
    }

    const loadout = computeLoadoutBonuses(p.characterId, p.skinId, this.shopUpgrades);
    p.swordSizeMult = loadout.swordSizeMult || 1.0;
    p.swordOrbitSpeed = 4.4 + loadout.spinBonus;
    p.swordDamage = Math.round(24 * loadout.damageMult);
    p.moveSpeed = loadout.speed;
    const meta = this.playerMeta.get(this.localId);
    if (meta) {
      meta.speed = loadout.speed;
      meta.swordRangeBonus = loadout.swordRangeBonus || 0;
    }
    this._recalcPlayerScale(p);
  }

  _stepDemoShowcase(dt) {
    const p = this.players.get(this.localId);
    const meta = this.playerMeta.get(this.localId);
    if (!p || !meta) return;

    if (!p.alive || p.swordCount <= 0) {
      p.alive = true;
      p.swordCount = 4;
      p.hp = 4;
      p.maxHp = 4;
      p.invulnTimer = 1.0;
      p.nitro = 100;
      meta.weapons.orbit = 4;
      p.weaponsCsv = 'orbit:4';
      this._recalcPlayerScale(p);
    }

    const mySwords = p.swordCount || 1;
    let steerX = 0;
    let steerY = 0;
    let wantBoost = false;

    // 1. Avoid significantly stronger rivals
    let threat = null;
    let threatD = 270;
    this.players.forEach((r, rid) => {
      if (rid === this.localId || !r.alive) return;
      if ((r.swordCount || 1) > mySwords + 1) {
        const d = Math.hypot(r.x - p.x, r.y - p.y);
        if (d < threatD) {
          threatD = d;
          threat = r;
        }
      }
    });

    if (threat) {
      const dx = (p.x - threat.x) / Math.max(1, threatD);
      const dy = (p.y - threat.y) / Math.max(1, threatD);
      const weave = Math.sin(this.matchTime * 2.4) * 0.35;
      steerX = dx - dy * weave;
      steerY = dy + dx * weave;
      wantBoost = threatD < 210 && (p.nitro || 0) > 25;
    } else {
      // 2. Chase a nearby weaker target or gather closest sword/buff orb
      let prey = null;
      let preyD = 320;
      this.players.forEach((r, rid) => {
        if (rid === this.localId || !r.alive) return;
        if ((r.swordCount || 1) < mySwords) {
          const d = Math.hypot(r.x - p.x, r.y - p.y);
          if (d < preyD) {
            preyD = d;
            prey = r;
          }
        }
      });

      if (prey && mySwords >= 4) {
        const d = Math.max(1, preyD);
        steerX = (prey.x - p.x) / d;
        steerY = (prey.y - p.y) / d;
        wantBoost = d > 110 && d < 260 && (p.nitro || 0) > 40;
      } else {
        let bestOrb = null;
        let bestScore = Infinity;
        this.orbs.forEach((o) => {
          const d = Math.hypot(o.x - p.x, o.y - p.y);
          const weight = o.kind === 'sword' ? 0.85 : o.kind === 'shield' || o.kind === 'speed_potion' ? 0.95 : 1.3;
          const sc = d * weight;
          if (sc < bestScore) {
            bestScore = sc;
            bestOrb = o;
          }
        });
        if (bestOrb) {
          const dx = bestOrb.x - p.x;
          const dy = bestOrb.y - p.y;
          const d = Math.hypot(dx, dy) || 1;
          steerX = dx / d;
          steerY = dy / d;
        }
      }
    }

    const distFromCenter = Math.hypot(p.x, p.y);
    if (distFromCenter > 760) {
      const pull = (distFromCenter - 760) / 140;
      steerX -= (p.x / distFromCenter) * pull * 1.8;
      steerY -= (p.y / distFromCenter) * pull * 1.8;
    }

    const sLen = Math.hypot(steerX, steerY);
    if (sLen > 0.01) {
      this.input.dx = steerX / sLen;
      this.input.dy = steerY / sLen;
    } else {
      this.input.dx = Math.cos(this.matchTime * 0.8);
      this.input.dy = Math.sin(this.matchTime * 0.8);
    }
    this.input.boost = wantBoost;
  }

  respawnLocal() {
    this.respawnPlayer(this.localId);
  }

  respawnPlayer(playerId) {
    const p = this.players.get(playerId);
    const meta = this.playerMeta.get(playerId);
    if (!p) return;
    const loadout = computeLoadoutBonuses(p.characterId, p.skinId, meta?.shopUpgrades || this.shopUpgrades);
    p.moveSpeed = loadout.speed;
    p.alive = true;
    if (playerId === this.localId) {
      this.localDeathTimer = 0;
      this.pendingDeathPayload = null;
    }
    this._uncrownPlayer(p);
    p.invulnTimer = RESPAWN_TUNING.SPAWN_PROTECTION_SEC;
    p.spawnProtectTimer = RESPAWN_TUNING.SPAWN_PROTECTION_SEC;
    p.nitro = 100;
    p.boosting = false;
    p.isDashing = false;
    p.dashTimer = 0;
    p.dashCooldown = 0;
    p.furyTimer = 0;
    p.shieldCount = 0;
    p.shieldTimer = 0;
    p.speedBoostTimer = 0;
    p.magnetTimer = 0;
    p.outsideZoneTimer = 0;
    p.streakKills = 0;
    p.vx = 0;
    p.vy = 0;
    if (meta) {
      meta.nitroCooldown = 0;
      meta.kbVx = 0;
      meta.kbVy = 0;
      meta.idleTime = 0;
      meta.stayTime = 0;
      meta.drainTimer = 0;
      meta.dirX = 0;
      meta.dirY = 0;
      meta.wantsBoost = false;
      meta.dashQueued = false;
      meta.parryWindowTimer = 0;
      meta.wasBoosting = false;
      meta.streakKills = 0;
      meta.comboCount = 0;
      meta.comboTimer = 0;
    }
    p.swordCount = Math.max(loadout.startingSwords, 2);
    p.hp = p.swordCount;
    p.maxHp = Math.max(1, p.swordCount);
    p.swordRange = 46;
    if (meta) {
      meta.weapons.orbit = p.swordCount;
      p.weaponsCsv = Object.entries(meta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
    }
    this._recalcPlayerScale(p);
    const spawnPt = this._findSafeSpawnPoint(playerId);
    p.x = spawnPt.x;
    p.y = spawnPt.y;
    if (meta) {
      meta.lastX = p.x;
      meta.lastY = p.y;
      meta.anchorX = p.x;
      meta.anchorY = p.y;
    }
  }

  _getActiveFightZones() {
    const fights = [];
    const players = [];
    this.players.forEach((p) => {
      if (p.alive) players.push(p);
    });
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const dx = players[i].x - players[j].x;
        const dy = players[i].y - players[j].y;
        if (dx * dx + dy * dy < 680 * 680) {
          fights.push({ x: (players[i].x + players[j].x) * 0.5, y: (players[i].y + players[j].y) * 0.5 });
        }
      }
    }
    this.enemies.forEach((e) => {
      if (e.hp <= 0) return;
      for (let i = 0; i < players.length; i++) {
        const dx = players[i].x - e.x;
        const dy = players[i].y - e.y;
        if (dx * dx + dy * dy < 620 * 620) {
          fights.push({ x: (players[i].x + e.x) * 0.5, y: (players[i].y + e.y) * 0.5 });
        }
      }
    });
    return fights;
  }

  _findSafeSpawnPoint(excludeId = '') {
    const others = [];
    this.players.forEach((p, id) => {
      if (id !== excludeId && p.alive) others.push(p);
    });
    const activeEnemies = [];
    this.enemies.forEach((e) => {
      if (e.hp > 0) activeEnemies.push(e);
    });
    const fights = this._getActiveFightZones();

    const maxR = Math.min(ARENA_RADIUS - 380, Math.max(240, (this.safeRadius || ARENA_RADIUS) * 0.84));
    let bestPt = null;
    let bestScore = -Infinity;

    for (let i = 0; i < 72; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.min(280, maxR * 0.4) + Math.sqrt(Math.random()) * Math.max(40, maxR - Math.min(280, maxR * 0.4));
      const cx = Math.cos(ang) * dist;
      const cy = Math.sin(ang) * dist;

      let minPlayerDist = others.length > 0 ? Infinity : 3000;
      for (let j = 0; j < others.length; j++) {
        const d = Math.hypot(cx - others[j].x, cy - others[j].y);
        if (d < minPlayerDist) minPlayerDist = d;
      }

      let minEnemyDist = activeEnemies.length > 0 ? Infinity : 2000;
      for (let j = 0; j < activeEnemies.length; j++) {
        const d = Math.hypot(cx - activeEnemies[j].x, cy - activeEnemies[j].y);
        if (d < minEnemyDist) minEnemyDist = d;
      }

      let minFightDist = fights.length > 0 ? Infinity : 2000;
      for (let j = 0; j < fights.length; j++) {
        const d = Math.hypot(cx - fights[j].x, cy - fights[j].y);
        if (d < minFightDist) minFightDist = d;
      }

      const closePenalty =
        (minPlayerDist < 1100 ? (1100 - minPlayerDist) * 2.5 : 0) +
        (minEnemyDist < 950 ? (950 - minEnemyDist) * 2.5 : 0) +
        (minFightDist < 1050 ? (1050 - minFightDist) * 1.8 : 0);

      const score =
        Math.min(minPlayerDist, 2200) +
        Math.min(minEnemyDist, 1800) * 0.95 +
        Math.min(minFightDist, 1800) * 0.65 -
        closePenalty;

      if (score > bestScore) {
        bestScore = score;
        bestPt = { x: cx, y: cy };
      }
    }

    return bestPt || { x: 0, y: 0 };
  }

  _findQuietEnemySpawnPoint(anchor, minDist = 1150, maxDist = 2300) {
    const alivePlayers = [];
    this.players.forEach((p) => {
      if (p.alive) alivePlayers.push(p);
    });
    const activeEnemies = [];
    this.enemies.forEach((e) => {
      if (e.hp > 0) activeEnemies.push(e);
    });
    const fights = this._getActiveFightZones();

    const activeSafeR = Math.max(240, this.safeRadius || ARENA_RADIUS);
    const safeR = Math.max(190, Math.min(ARENA_RADIUS - 220, activeSafeR - 120));
    let bestPt = null;
    let bestScore = -Infinity;

    for (let i = 0; i < 64; i++) {
      let cx;
      let cy;
      if (i < 24 && anchor) {
        const ang = Math.random() * Math.PI * 2;
        const d = minDist + Math.random() * (maxDist - minDist);
        cx = anchor.x + Math.cos(ang) * d;
        cy = anchor.y + Math.sin(ang) * d;
        const rCenter = Math.hypot(cx, cy);
        if (rCenter > safeR) {
          const s = safeR / rCenter;
          cx *= s;
          cy *= s;
        }
      } else {
        const ang = Math.random() * Math.PI * 2;
        const r = 320 + Math.sqrt(Math.random()) * (safeR - 320);
        cx = Math.cos(ang) * r;
        cy = Math.sin(ang) * r;
      }

      let minPlayerDist = alivePlayers.length > 0 ? Infinity : 2200;
      for (let j = 0; j < alivePlayers.length; j++) {
        const d = Math.hypot(cx - alivePlayers[j].x, cy - alivePlayers[j].y);
        if (d < minPlayerDist) minPlayerDist = d;
      }

      let minFightDist = fights.length > 0 ? Infinity : 2000;
      for (let j = 0; j < fights.length; j++) {
        const d = Math.hypot(cx - fights[j].x, cy - fights[j].y);
        if (d < minFightDist) minFightDist = d;
      }

      let minEnemyDist = activeEnemies.length > 0 ? Infinity : 800;
      for (let j = 0; j < activeEnemies.length; j++) {
        const d = Math.hypot(cx - activeEnemies[j].x, cy - activeEnemies[j].y);
        if (d < minEnemyDist) minEnemyDist = d;
      }

      const anchorDist = anchor ? Math.hypot(cx - anchor.x, cy - anchor.y) : 1400;
      const anchorBandBonus = anchorDist >= minDist && anchorDist <= maxDist + 400 ? 450 : 0;
      const closePenalty =
        (minPlayerDist < 1020 ? (1020 - minPlayerDist) * 3.2 : 0) +
        (minFightDist < 950 ? (950 - minFightDist) * 2.4 : 0) +
        (minEnemyDist < 340 ? (340 - minEnemyDist) * 1.4 : 0);

      const score =
        Math.min(minPlayerDist, 2000) +
        Math.min(minFightDist, 1800) * 0.75 +
        Math.min(minEnemyDist, 700) * 0.4 +
        anchorBandBonus -
        closePenalty;

      if (score > bestScore) {
        bestScore = score;
        bestPt = { x: cx, y: cy };
      }
    }

    return bestPt || { x: 1400, y: 0 };
  }

  step(dt) {
    if (this.paused || this.phase !== 'playing') return;
    dt = Math.min(0.05, dt);
    this.matchTime += dt;
    const remaining = this.isDemo ? MATCH_DURATION_SECONDS : Math.max(0, MATCH_DURATION_SECONDS - this.matchTime);

    if (this.isDemo) {
      this.safeRadius = ARENA_RADIUS;
      this._stepDemoShowcase(dt);
    } else {
      // Safe Zone Shrink: Full until 3:00 left, shrinks 3:00 -> 0:30, tightens further 0:30 -> 0:00
      const shrinkStartElapsed = MATCH_DURATION_SECONDS - ZONE_SHRINK_AT_REMAINING_SECONDS;
      const finalStartElapsed = MATCH_DURATION_SECONDS - FINAL_SHOWDOWN_REMAINING_SECONDS;
      if (remaining > ZONE_SHRINK_AT_REMAINING_SECONDS) {
        this.safeRadius = ARENA_RADIUS;
      } else if (remaining > FINAL_SHOWDOWN_REMAINING_SECONDS) {
        const progress = Math.min(1, Math.max(0, (this.matchTime - shrinkStartElapsed) / Math.max(1, finalStartElapsed - shrinkStartElapsed)));
        this.safeRadius = Math.max(620, ARENA_RADIUS - progress * (ARENA_RADIUS - 620));
      } else {
        const finalProg = Math.min(1, Math.max(0, (this.matchTime - finalStartElapsed) / Math.max(1, FINAL_SHOWDOWN_REMAINING_SECONDS)));
        this.safeRadius = Math.max(260, 620 - finalProg * (620 - 260));
      }
    }

    const localPlayer = this.players.get(this.localId);
    let highestLevel = 1;
    this.players.forEach((pl) => {
      if ((pl.level || 1) > highestLevel) highestLevel = pl.level;
    });
    this.wave = Math.max(1, localPlayer?.level || highestLevel);

    const isPvp = this.mode === 'solo' || this.mode === 'battle_arena' || this.isDemo;
    const alivePlayers = [];
    this.players.forEach((p) => {
      if (p.alive) alivePlayers.push(p);
    });

    // Final 30s Single-Winner Check or 4:00 Time Limit (skip in endless tutorial demo)
    if (
      !this.isDemo &&
      this.phase === 'playing' &&
      (remaining <= 0 || (remaining <= FINAL_SHOWDOWN_REMAINING_SECONDS && alivePlayers.length <= 1 && this.players.size > 1))
    ) {
      this._concludeMatch(alivePlayers);
      return;
    }

    this._stepKingProgression();

    const alivePickers = [];
    this.players.forEach((p, id) => {
      const meta = this.playerMeta.get(id);
      if (!meta) return;
      if (!p.alive) {
        if (p.isBot && remaining > FINAL_SHOWDOWN_REMAINING_SECONDS) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) {
            const charCfg = CHARACTERS.find((c) => c.id === p.characterId) || CHARACTERS[0];
            p.alive = true;
            p.isKing = false;
            p.name = (p.name || 'Warrior').replace(/^King\s+/i, '');
            p.invulnTimer = this.isDemo ? 0.8 : 1.6;
            const timeFloor = this.isDemo
              ? (id === 'bot_0' ? 8 : 2)
              : Math.min(8, 2 + Math.floor(this.matchTime / 28));
            p.swordCount = Math.max(charCfg.bonuses.startingSwords, timeFloor);
            p.hp = p.swordCount;
            p.maxHp = Math.max(1, p.swordCount);
            this._recalcPlayerScale(p);
            const minOrbit = Math.round(30 * p.scale + 16);
            p.swordRange = Math.min(96, Math.max(minOrbit, Math.round(46 + p.swordCount * 0.65)));
            meta.weapons.orbit = p.swordCount;
            p.weaponsCsv = Object.entries(meta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
            p.outsideZoneTimer = 0;
            p.vx = 0;
            p.vy = 0;
            meta.kbVx = 0;
            meta.kbVy = 0;
            const dAng = Math.random() * Math.PI * 2;
            const dDist = 320 + Math.random() * 440;
            const botSpawn = this.isDemo
              ? { x: Math.cos(dAng) * dDist, y: Math.sin(dAng) * dDist }
              : this._findSafeSpawnPoint(id);
            p.x = botSpawn.x;
            p.y = botSpawn.y;
            meta.anchorX = botSpawn.x;
            meta.anchorY = botSpawn.y;
            meta.stayTime = 0;
            meta.drainTimer = 0;
            meta.idleTime = 0;
          }
        }
        return;
      }

      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (p.spawnProtectTimer > 0) p.spawnProtectTimer = Math.max(0, p.spawnProtectTimer - dt);
      if ((p.shieldTimer || 0) > 0) {
        p.shieldTimer = Math.max(0, p.shieldTimer - dt);
        if (p.shieldTimer <= 0) {
          p.shieldTimer = 0;
          p.shieldCount = 0;
        }
      }
      if ((p.speedBoostTimer || 0) > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
      if ((p.magnetTimer || 0) > 0) p.magnetTimer = Math.max(0, p.magnetTimer - dt);
      if ((p.furyTimer || 0) > 0) p.furyTimer = Math.max(0, p.furyTimer - dt);
      if ((p.dashCooldown || 0) > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
      if ((meta.parryWindowTimer || 0) > 0) meta.parryWindowTimer = Math.max(0, meta.parryWindowTimer - dt);
      if ((meta.nearMissCooldown || 0) > 0) meta.nearMissCooldown = Math.max(0, meta.nearMissCooldown - dt);
      if ((meta.aegisCooldown || 0) > 0) meta.aegisCooldown = Math.max(0, meta.aegisCooldown - dt);
      if (meta.pendingPerkOffer && this.matchTime >= meta.pendingPerkOffer.expiresAt) {
        meta.pendingPerkOffer = null;
      }
      if (meta.comboTimer > 0) {
        meta.comboTimer = Math.max(0, meta.comboTimer - dt);
        if (meta.comboTimer <= 0) meta.comboCount = 0;
      }

      let dirX = this.input.dx;
      let dirY = this.input.dy;
      if (p.isBot) {
        // Bots gradually collect stray swords up to match floor, but only level up through kills
        meta.growthTimer -= dt;
        if (meta.growthTimer <= 0) {
          meta.growthTimer = p.isKing ? 4.5 : 7.0;
          const timeTargetSwords = Math.min(18, (p.isKing ? 5 : 2) + Math.floor(this.matchTime / 14));
          if (p.swordCount < timeTargetSwords) {
            this._collectSword(p, meta);
          }
        }

        meta.botThinkTimer -= dt;
        if (meta.botThinkTimer <= 0) {
          meta.botThinkTimer = 0.16;
          const bDir = this._computeBotDir(p, meta, isPvp);
          meta.targetDirX = bDir.dirX;
          meta.targetDirY = bDir.dirY;
        }
        const botSteerLerp = 1 - Math.exp(-9 * dt);
        meta.dirX = (meta.dirX || 0) + ((meta.targetDirX ?? meta.dirX ?? 0) - (meta.dirX || 0)) * botSteerLerp;
        meta.dirY = (meta.dirY || 0) + ((meta.targetDirY ?? meta.dirY ?? 0) - (meta.dirY || 0)) * botSteerLerp;
        const dMag = Math.hypot(meta.dirX, meta.dirY);
        if (dMag > 1) {
          meta.dirX /= dMag;
          meta.dirY /= dMag;
        }
        dirX = meta.dirX;
        dirY = meta.dirY;
      } else if (id !== this.localId) {
        dirX = meta.dirX || 0;
        dirY = meta.dirY || 0;
      }

      meta.isMoving = Math.abs(dirX) > 0.04 || Math.abs(dirY) > 0.04;
      if (meta.isMoving) {
        const faceLen = Math.hypot(dirX, dirY) || 1;
        meta.lastFaceX = dirX / faceLen;
        meta.lastFaceY = dirY / faceLen;
      }
      const movedFromAnchor = Math.hypot(p.x - (meta.anchorX ?? p.x), p.y - (meta.anchorY ?? p.y));
      if (!meta.isMoving || movedFromAnchor < 48) {
        meta.idleTime += dt;
        meta.stayTime = (meta.stayTime || 0) + dt;
      } else {
        meta.idleTime = 0;
        meta.stayTime = 0;
        meta.drainTimer = 0;
        meta.anchorX = p.x;
        meta.anchorY = p.y;
      }

      // Crisp Dash / Parry Surge trigger
      const wantsDash = id === this.localId ? Boolean(this.input.dashQueued) : Boolean(meta.dashQueued);
      if (id === this.localId) this.input.dashQueued = false;
      else meta.dashQueued = false;

      if (wantsDash && !p.isDashing && (p.dashCooldown || 0) <= 0 && (p.nitro || 0) >= MOVEMENT_TUNING.DASH_NITRO_COST) {
        const galeStacks = meta.perks?.gale_dash || 0;
        p.isDashing = true;
        p.dashTimer = MOVEMENT_TUNING.DASH_DURATION_SEC * (1 + galeStacks * 0.14);
        p.dashCooldown = MOVEMENT_TUNING.DASH_COOLDOWN_SEC * Math.pow(0.68, galeStacks);
        p.nitro = Math.max(0, (p.nitro || 0) - MOVEMENT_TUNING.DASH_NITRO_COST);
        meta.parryWindowTimer = MOVEMENT_TUNING.DASH_PARRY_WINDOW_SEC * (1 + galeStacks * 0.25);
        meta.dashDirX = meta.isMoving ? meta.lastFaceX : (meta.lastFaceX || 1);
        meta.dashDirY = meta.isMoving ? meta.lastFaceY : (meta.lastFaceY || 0);
        this.fxQueue.push({
          t: 'dash_burst',
          playerId: id,
          x: Math.round(p.x),
          y: Math.round(p.y),
          ang: Math.atan2(meta.dashDirY, meta.dashDirX),
        });
      }

      const wantsBoost = id === this.localId ? Boolean(this.input.boost) : Boolean(meta.wantsBoost);
      if (meta.nitroCooldown > 0) {
        meta.nitroCooldown = Math.max(0, meta.nitroCooldown - dt);
      }

      const canBoost = wantsBoost && meta.isMoving && (p.nitro || 0) > 4 && meta.nitroCooldown <= 0;
      if (canBoost) {
        if (!meta.wasBoosting && !p.isDashing) {
          p.vx += (meta.lastFaceX || 0) * MOVEMENT_TUNING.NITRO_IGNITION_IMPULSE;
          p.vy += (meta.lastFaceY || 0) * MOVEMENT_TUNING.NITRO_IGNITION_IMPULSE;
        }
        p.boosting = true;
        p.nitro = Math.max(0, (p.nitro || 0) - dt * 30);
        if (p.nitro <= 1) {
          p.boosting = false;
          meta.nitroCooldown = 1.1;
        }
      } else {
        p.boosting = false;
        p.nitro = Math.min(100, (p.nitro || 0) + dt * 16);
      }
      meta.wasBoosting = Boolean(p.boosting);

      if (p.isDashing) {
        p.dashTimer = Math.max(0, (p.dashTimer || 0) - dt);
        const galeStacks = meta.perks?.gale_dash || 0;
        const dashSpeed = Math.min(meta.speed, 500) * MOVEMENT_TUNING.DASH_SPEED_MULT * (1 + galeStacks * 0.12);
        p.vx = meta.dashDirX * dashSpeed;
        p.vy = meta.dashDirY * dashSpeed;
        if (p.dashTimer <= 0) {
          p.isDashing = false;
        }
      } else if (meta.isMoving) {
        const extraBlades = Math.max(0, (p.swordCount || 2) - 2);
        const sizeSlowMult = Math.max(0.65, 1 / (1 + extraBlades * 0.02 + Math.max(0, (p.scale || 1) - 1) * 0.16));
        const potionMult = (p.speedBoostTimer || 0) > 0 ? MOVEMENT_TUNING.POTION_SPEED_MULT : 1;
        const furyMult = (p.furyTimer || 0) > 0 ? 1.16 : 1;
        const kingMult = p.isKing ? 1.04 : 1;
        const nitroMult = p.boosting ? MOVEMENT_TUNING.NITRO_MULTIPLIER : 1.0;
        const effectiveSpeed = Math.min(meta.speed, 500) * sizeSlowMult * potionMult * furyMult * kingMult * nitroMult;
        const targetVx = dirX * effectiveSpeed;
        const targetVy = dirY * effectiveSpeed;
        const curSpd = Math.hypot(p.vx || 0, p.vy || 0);
        let turnDot = 1;
        if (curSpd > 90) {
          turnDot = ((p.vx || 0) * dirX + (p.vy || 0) * dirY) / curSpd;
        }
        const accelRate = p.boosting
          ? turnDot < 0.78
            ? MOVEMENT_TUNING.NITRO_DRIFT_GRIP
            : MOVEMENT_TUNING.DRIFT_TURN_GRIP * 1.15
          : curSpd > 110 && turnDot < 0.72
          ? MOVEMENT_TUNING.DRIFT_TURN_GRIP
          : MOVEMENT_TUNING.ACCEL_RATE;
        const accel = 1 - Math.exp(-accelRate * dt);
        p.vx += (targetVx - p.vx) * accel;
        p.vy += (targetVy - p.vy) * accel;
      } else {
        // Smooth drift glide on release instead of instant hard brake
        const decel = Math.exp(-MOVEMENT_TUNING.DECEL_FRICTION * dt);
        p.vx *= decel;
        p.vy *= decel;
        if (Math.hypot(p.vx || 0, p.vy || 0) < 8) {
          p.vx = 0;
          p.vy = 0;
        }
      }

      if (p.vx !== 0 || p.vy !== 0) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }

      // Smooth elastic recoil velocity (eliminates sudden teleport flicker on sword clash)
      if (Math.abs(meta.kbVx) > 1 || Math.abs(meta.kbVy) > 1) {
        p.x += meta.kbVx * dt;
        p.y += meta.kbVy * dt;
        const decay = Math.exp(-10 * dt);
        meta.kbVx *= decay;
        meta.kbVy *= decay;
      } else {
        meta.kbVx = 0;
        meta.kbVy = 0;
      }

      const maxR = ARENA_RADIUS - 28;
      const distSq = p.x * p.x + p.y * p.y;
      if (distSq > maxR * maxR) {
        const ratio = maxR / Math.sqrt(distSq);
        p.x *= ratio;
        p.y *= ratio;
      }

      if (this.safeRadius < ARENA_RADIUS - 10 && (p.spawnProtectTimer || 0) <= 0) {
        const zoneDistSq = p.x * p.x + p.y * p.y;
        if (zoneDistSq > this.safeRadius * this.safeRadius) {
          p.outsideZoneTimer = (p.outsideZoneTimer || 0) + dt;
          if (p.outsideZoneTimer >= 5.0) {
            this._eliminateOutsideZone(p, meta);
            return;
          }
        } else {
          p.outsideZoneTimer = 0;
        }
      } else {
        p.outsideZoneTimer = 0;
      }

      const isDrifting = Math.hypot(p.vx || 0, p.vy || 0) > 45;
      p.orbitAngle = (p.orbitAngle + p.swordOrbitSpeed * (meta.isMoving || isDrifting ? 1 : 0.22) * dt) % (Math.PI * 2);

      meta.hitCooldowns.forEach((t, k) => {
        if (t - dt <= 0) meta.hitCooldowns.delete(k);
        else meta.hitCooldowns.set(k, t - dt);
      });

      const pickupR = 76 * p.scale;
      const magnetPickupR = 90 * p.scale;
      alivePickers.push({
        p,
        meta,
        id,
        px: p.x,
        py: p.y,
        rSq: pickupR * pickupR,
        magRSq: magnetPickupR * magnetPickupR,
      });
    });

    const swordOrbs = [];
    const coinOrbs = [];
    let shieldOrbsCount = 0;
    let potionOrbsCount = 0;
    let magnetOrbsCount = 0;
    this.orbs.forEach((o, oid) => {
      // Magnet ONLY pulls nearby swords and coins when close, accelerating smoothly right into the player
      const isMagnetTarget = o.kind === 'coin' || o.kind === 'coin_large' || o.kind === 'sword';
      if (isMagnetTarget) {
        let bestPicker = null;
        let bestDistSq = Infinity;
        let bestPullR = MAGNET_PULL_RADIUS;
        for (let i = 0; i < alivePickers.length; i++) {
          const picker = alivePickers[i];
          const perkMagnetStacks = picker.meta?.perks?.bounty_magnet || 0;
          const hasActiveMagnet = (picker.p.magnetTimer || 0) > 0;
          if (!hasActiveMagnet && perkMagnetStacks <= 0) continue;
          const baseRadius = hasActiveMagnet
            ? MAGNET_PULL_RADIUS + perkMagnetStacks * 45
            : 145 + perkMagnetStacks * 38;
          const pullR = baseRadius * Math.max(1, picker.p.scale || 1);
          const dx = picker.px - o.x;
          const dy = picker.py - o.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < pullR * pullR && dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPicker = picker;
            bestPullR = pullR;
          }
        }
        if (bestPicker && bestDistSq > 1) {
          const d = Math.sqrt(bestDistSq);
          const closeness = Math.max(0, Math.min(1, 1 - d / bestPullR));
          const pullSpeed = MAGNET_BASE_PULL_SPEED + closeness * MAGNET_CLOSE_BONUS_SPEED;
          const pullStep = Math.min(d, pullSpeed * dt);
          o.x += ((bestPicker.px - o.x) / d) * pullStep;
          o.y += ((bestPicker.py - o.y) / d) * pullStep;
        }
      }

      const isBottlePowerup = o.kind === 'shield' || o.kind === 'speed_potion' || o.kind === 'magnet';
      let picked = false;
      for (let i = 0; i < alivePickers.length; i++) {
        const picker = alivePickers[i];
        // Never allow AI bots to steal or delete player power-up bottles
        if (isBottlePowerup && picker.p.isBot) continue;
        const dx = o.x - picker.px;
        const dy = o.y - picker.py;
        const hasPull = (picker.p.magnetTimer || 0) > 0 || (picker.meta?.perks?.bounty_magnet || 0) > 0;
        const effRSq = isMagnetTarget && hasPull ? picker.magRSq : picker.rSq;
        if (dx * dx + dy * dy < effRSq) {
          const { p, meta, id } = picker;
          if (o.kind === 'sword') {
            this._collectSword(p, meta);
            if (!p.isBot) this.fxQueue.push({ t: 'sfx', playerId: id, name: 'clash' });
          } else if (o.kind === 'shield') {
            p.shieldCount = Math.max(1, p.shieldCount || 0);
            p.shieldTimer = SHIELD_DURATION;
            this.fxQueue.push({ t: 'dmg', x: p.x, y: p.y - 22, v: '+DEFENSE 5s', c: 1 });
            if (!p.isBot) this.fxQueue.push({ t: 'sfx', playerId: id, name: 'shieldPickup' });
          } else if (o.kind === 'speed_potion') {
            p.speedBoostTimer = SPEED_BOOST_DURATION;
            p.nitro = Math.min(100, (p.nitro || 0) + 35);
            this.fxQueue.push({ t: 'dmg', x: p.x, y: p.y - 22, v: '+SPEED 4.5s', c: 1 });
            if (!p.isBot) this.fxQueue.push({ t: 'sfx', playerId: id, name: 'speedPotion' });
          } else if (o.kind === 'magnet') {
            p.magnetTimer = MAGNET_DURATION;
            this.fxQueue.push({ t: 'dmg', x: p.x, y: p.y - 22, v: '+MAGNET 8s', c: 1 });
            if (!p.isBot) this.fxQueue.push({ t: 'sfx', playerId: id, name: 'levelUp' });
          } else if (o.kind === 'coin' || o.kind === 'coin_large') {
            const greedMult = 1 + (meta?.perks?.bounty_magnet || 0) * 0.35;
            const gainedCoins = Math.round(o.value * greedMult);
            p.coins += gainedCoins;
            p.score += gainedCoins * 4;
            if (!p.isBot) this.fxQueue.push({ t: 'sfx', playerId: id, name: 'coin' });
          }
          this.orbs.delete(oid);
          picked = true;
          break;
        }
      }
      if (picked) return;

      if (o.ttl > 0) {
        o.ttl -= dt;
        if (o.ttl <= 0) {
          this.orbs.delete(oid);
          return;
        }
      }
      if (this.safeRadius < ARENA_RADIUS - 10) {
        const maxStayR = Math.max(120, this.safeRadius - 24);
        if (o.x * o.x + o.y * o.y > maxStayR * maxStayR) {
          if (isBottlePowerup) {
            // Relocate power-up bottles smoothly back inside the safe zone instead of deleting them
            const relAng = Math.random() * Math.PI * 2;
            const relR = Math.min(maxStayR * 0.72, 120 + Math.sqrt(Math.random()) * Math.max(40, maxStayR * 0.72 - 120));
            o.x = Math.round(Math.cos(relAng) * relR);
            o.y = Math.round(Math.sin(relAng) * relR);
          } else {
            this.orbs.delete(oid);
            return;
          }
        }
      }
      if (o.kind === 'sword') swordOrbs.push({ id: oid, orb: o });
      else if (o.kind === 'coin' || o.kind === 'coin_large') coinOrbs.push({ id: oid, orb: o });
      else if (o.kind === 'shield') shieldOrbsCount += 1;
      else if (o.kind === 'speed_potion') potionOrbsCount += 1;
      else if (o.kind === 'magnet') magnetOrbsCount += 1;
    });

    for (let i = 0; i < alivePickers.length; i++) {
      const { p, meta } = alivePickers[i];
      if (!p.alive) continue;
      // All orbiting swords collide continuously across rivals & monsters
      this._stepOrbitCombat(p, meta, isPvp);
      if (meta.isMoving) {
        this._stepWeaponTimers(p, meta, dt, isPvp);
      }
    }

    if (!this.isDemo) {
      this._stepForgeZone(dt, alivePlayers);
      this._stepBounty(dt);
      this._stepNearMissDetection(alivePlayers);
    }

    this._stepSpawning(dt, swordOrbs.length, coinOrbs.length, shieldOrbsCount, potionOrbsCount, magnetOrbsCount);
    this._stepEnemies(dt, alivePlayers, swordOrbs, coinOrbs);

    if (this.fxQueue.length > 0) {
      this.onFx?.(this.fxQueue.splice(0, 48));
    }
  }

  _stepForgeZone(dt, alivePlayers) {
    if (!this.forgeZone) {
      this.forgeZoneSpawnTimer -= dt;
      if (this.forgeZoneSpawnTimer <= 0) {
        const maxR = Math.max(260, Math.min(ARENA_RADIUS - 420, (this.safeRadius || ARENA_RADIUS) * 0.65));
        const ang = Math.random() * Math.PI * 2;
        const r = Math.min(260, maxR * 0.35) + Math.sqrt(Math.random()) * Math.max(40, maxR - Math.min(260, maxR * 0.35));
        this.forgeZone = {
          id: `fz_${this.nextId++}`,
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
    if (fz.timeLeft <= 0 || Math.hypot(fz.x, fz.y) > Math.max(200, (this.safeRadius || ARENA_RADIUS) - 60)) {
      this.forgeZone = null;
      this.forgeZoneSpawnTimer = OBJECTIVE_TUNING.FORGE_RESPAWN_INTERVAL_SEC;
      return;
    }

    const inside = [];
    const rSq = fz.radius * fz.radius;
    for (let i = 0; i < alivePlayers.length; i++) {
      const p = alivePlayers[i];
      const dx = p.x - fz.x;
      const dy = p.y - fz.y;
      if (dx * dx + dy * dy <= rSq) inside.push(p);
    }

    if (inside.length === 1) {
      const holder = inside[0];
      fz.contested = false;
      if (fz.capturerId && fz.capturerId !== holder.id) {
        fz.progress = Math.max(0, fz.progress - dt / OBJECTIVE_TUNING.FORGE_CAPTURE_TIME_SEC * 1.4);
        if (fz.progress <= 0.01) {
          fz.capturerId = holder.id;
          fz.capturerName = holder.name;
        }
      } else {
        fz.capturerId = holder.id;
        fz.capturerName = holder.name;
        fz.progress = Math.min(1, fz.progress + dt / OBJECTIVE_TUNING.FORGE_CAPTURE_TIME_SEC);
      }

      if (fz.progress >= 1) {
        const meta = this.playerMeta.get(holder.id);
        const greedMult = 1 + (meta?.perks?.bounty_magnet || 0) * 0.35;
        const bonusCoins = Math.round(OBJECTIVE_TUNING.FORGE_REWARD_COINS * greedMult);
        const bonusScore = OBJECTIVE_TUNING.FORGE_REWARD_SCORE;
        holder.coins += bonusCoins;
        holder.score += bonusScore;
        holder.nitro = Math.min(100, (holder.nitro || 0) + OBJECTIVE_TUNING.FORGE_REWARD_NITRO);
        holder.furyTimer = OBJECTIVE_TUNING.FORGE_FURY_DURATION_SEC;
        if (meta) {
          for (let b = 0; b < OBJECTIVE_TUNING.FORGE_REWARD_BLADES; b++) {
            this._collectSword(holder, meta);
          }
          this._grantXp(holder, meta, OBJECTIVE_TUNING.FORGE_REWARD_XP);
        }
        this.fxQueue.push({
          t: 'zone_captured',
          playerId: holder.id,
          playerName: holder.name,
          x: fz.x,
          y: fz.y,
          coins: bonusCoins,
          score: bonusScore,
          blades: OBJECTIVE_TUNING.FORGE_REWARD_BLADES,
        });
        if (holder.id === this.localId && meta) {
          this._plantNextHook(holder, meta, 'zone');
        }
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

  _stepBounty(dt) {
    if (this.bounty) {
      const target =
        this.bounty.targetKind === 'player'
          ? this.players.get(this.bounty.targetId)
          : this.enemies.get(this.bounty.targetId);
      const alive = target && (this.bounty.targetKind === 'player' ? target.alive : (target.hp ?? target.swordCount ?? 0) > 0);
      if (!alive || this.bounty.targetId === this.localId) {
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

    const lp = this.players.get(this.localId);
    const lx = lp?.x || 0;
    const ly = lp?.y || 0;
    let best = null;
    let bestScore = -Infinity;

    this.players.forEach((p, pid) => {
      if (pid === this.localId || !p.alive) return;
      const dist = Math.hypot(p.x - lx, p.y - ly);
      const score = (p.isKing ? 420 : 0) + (p.swordCount || 1) * 28 - dist * 0.08;
      if (score > bestScore) {
        bestScore = score;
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
    });

    this.enemies.forEach((e, eid) => {
      if ((e.hp ?? e.swordCount ?? 0) <= 0) return;
      if (!e.isBoss && !e.isKing) return;
      const dist = Math.hypot(e.x - lx, e.y - ly);
      const score = (e.isBoss ? 520 : 380) + (e.swordCount || 1) * 24 - dist * 0.06;
      if (score > bestScore) {
        bestScore = score;
        best = {
          targetId: eid,
          targetKind: 'enemy',
          targetName: e.name || 'Boss',
          x: Math.round(e.x),
          y: Math.round(e.y),
          swordCount: e.swordCount || 1,
          rewardCoins: OBJECTIVE_TUNING.BOUNTY_REWARD_COINS + (e.isBoss ? 45 : 0),
          rewardScore: OBJECTIVE_TUNING.BOUNTY_REWARD_SCORE + (e.isBoss ? 120 : 0),
        };
      }
    });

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

  _stepNearMissDetection(alivePlayers) {
    const lp = this.players.get(this.localId);
    const meta = this.playerMeta.get(this.localId);
    if (!lp || !lp.alive || !meta || (meta.nearMissCooldown || 0) > 0) return;
    if ((lp.spawnProtectTimer || 0) > 0 || (lp.invulnTimer || 0) > 0) return;

    const speedSq = (lp.vx || 0) ** 2 + (lp.vy || 0) ** 2;
    const evadingFast = lp.isDashing || lp.boosting || speedSq > 360 * 360;
    if (!evadingFast) return;

    const mySwords = lp.swordCount || 1;
    const prox = RETENTION_LOOP_TUNING.NEAR_MISS_PROXIMITY_PX;
    for (let i = 0; i < alivePlayers.length; i++) {
      const rival = alivePlayers[i];
      if (rival.id === lp.id || !rival.alive) continue;
      if ((rival.swordCount || 1) < mySwords + 1 && mySwords > 2) continue;
      const dist = Math.hypot(rival.x - lp.x, rival.y - lp.y);
      const edgeGap = dist - ((lp.swordRange || 46) + (rival.swordRange || 46));
      if (edgeGap > 8 && edgeGap < prox) {
        // Confirm player is skimming past / peeling away rather than running head-first into death
        const awayDot = (lp.vx || 0) * (lp.x - rival.x) + (lp.vy || 0) * (lp.y - rival.y);
        if (awayDot > 0) {
          meta.nearMissCooldown = RETENTION_LOOP_TUNING.NEAR_MISS_COOLDOWN_SEC;
          lp.nitro = Math.min(100, (lp.nitro || 0) + RETENTION_LOOP_TUNING.NEAR_MISS_NITRO_BONUS);
          lp.coins += RETENTION_LOOP_TUNING.NEAR_MISS_COINS_BONUS;
          lp.score += RETENTION_LOOP_TUNING.NEAR_MISS_SCORE_BONUS;
          this.fxQueue.push({
            t: 'near_miss',
            playerId: lp.id,
            x: Math.round(lp.x),
            y: Math.round(lp.y),
            nitro: RETENTION_LOOP_TUNING.NEAR_MISS_NITRO_BONUS,
            coins: RETENTION_LOOP_TUNING.NEAR_MISS_COINS_BONUS,
          });
          break;
        }
      }
    }
  }

  _plantNextHook(p, meta, source = 'kill') {
    if (!p || p.id !== this.localId || this.isDemo) return;
    if (meta?.pendingPerkOffer) {
      this.activeHook = {
        kind: 'perk',
        label: 'UPGRADE READY',
        sub: 'Pick 1 of 3 tactical blade perks',
        until: this.matchTime + 8,
      };
      return;
    }
    const nextStreak = getNextStreakTier(meta?.streakKills || 0);
    if (source === 'kill' && nextStreak && nextStreak.minKills - (meta?.streakKills || 0) === 1) {
      this.activeHook = {
        kind: 'streak',
        label: `1 KILL TO ${nextStreak.label}!`,
        sub: `Unlocks ${nextStreak.rewardMult}x coin & score bonus`,
        until: this.matchTime + 7,
      };
      return;
    }
    if (this.forgeZone) {
      this.activeHook = {
        kind: 'forge',
        label: 'FORGE SURGE ACTIVE',
        sub: `Capture zone for +${OBJECTIVE_TUNING.FORGE_REWARD_BLADES} Blades & Fury`,
        x: this.forgeZone.x,
        y: this.forgeZone.y,
        until: this.matchTime + 8,
      };
      return;
    }
    if (this.bounty) {
      this.activeHook = {
        kind: 'bounty',
        label: `NEXT BOUNTY: ${this.bounty.targetName}`,
        sub: `Hunt for +${this.bounty.rewardCoins} Bonus Coins`,
        x: this.bounty.x,
        y: this.bounty.y,
        until: this.matchTime + 8,
      };
    }
  }

  _uncrownPlayer(p) {
    if (!p) return;
    p.isKing = false;
    p.name = (p.name || 'Warrior').replace(/^King\s+/i, '');
  }

  _uncrownEnemy(e) {
    if (!e) return;
    e.isKing = false;
    e.name = (e.name || 'Guard').replace(/^King\s+/i, '');
  }

  _crownPlayer(p) {
    if (!p || !p.alive) return;
    this.players.forEach((other) => {
      if (other.id !== p.id) {
        this._uncrownPlayer(other);
      }
    });
    this.enemies.forEach((en) => {
      this._uncrownEnemy(en);
    });
    const cleanName = (p.name || 'Warrior').replace(/^King\s+/i, '');
    p.isKing = true;
    p.name = `King ${cleanName}`;
  }

  _crownEnemy(e) {
    if (!e || (e.hp ?? e.swordCount ?? 0) <= 0) return;
    this.players.forEach((other) => {
      this._uncrownPlayer(other);
    });
    this.enemies.forEach((en) => {
      if (en.id !== e.id) {
        this._uncrownEnemy(en);
      }
    });
    const cleanName = (e.name || 'Guard').replace(/^King\s+/i, '');
    e.isKing = true;
    e.name = `King ${cleanName}`;
  }

  _stepKingProgression() {
    let currentKing = null;
    let best = null;
    const isBetter = (a, b) => {
      if (!b) return true;
      if (a.lvl !== b.lvl) return a.lvl > b.lvl;
      if (a.swords !== b.swords) return a.swords > b.swords;
      return a.score > b.score;
    };

    this.players.forEach((p) => {
      if (!p.alive) return;
      const entry = {
        kind: 'player',
        id: p.id,
        ref: p,
        lvl: Math.max(1, p.level || 1),
        swords: p.swordCount || 0,
        score: p.score || 0,
      };
      if (p.isKing) {
        if (!currentKing) {
          currentKing = entry;
        } else {
          this._uncrownPlayer(p);
        }
      }
      if (isBetter(entry, best)) {
        best = entry;
      }
    });

    this.enemies.forEach((e) => {
      if ((e.hp ?? e.swordCount ?? 0) <= 0) return;
      const entry = {
        kind: 'enemy',
        id: e.id,
        ref: e,
        lvl: Math.max(1, e.swordCount || 1),
        swords: e.swordCount || 0,
        score: e.isBoss ? 1000 : 0,
      };
      if (e.isKing) {
        if (!currentKing) {
          currentKing = entry;
        } else {
          this._uncrownEnemy(e);
        }
      }
      if (isBetter(entry, best)) {
        best = entry;
      }
    });

    if (currentKing) {
      this.nextKingTime = Math.max(this.nextKingTime, this.matchTime + 6);
      // Largest level in the arena always takes the Crown (outside brief post-regicide grace)
      if (
        best &&
        (best.kind !== currentKing.kind || best.id !== currentKing.id) &&
        best.lvl > currentKing.lvl &&
        this.matchTime >= this.regicideUntil
      ) {
        if (best.kind === 'player') {
          this._crownPlayer(best.ref);
        } else {
          this._crownEnemy(best.ref);
        }
        this.fxQueue.push({ t: 'boss_spawn', name: best.ref.name });
      }
      return;
    }

    if (this.matchTime < this.nextKingTime || !best) return;

    if (best.kind === 'player') {
      this._crownPlayer(best.ref);
    } else {
      this._crownEnemy(best.ref);
    }
    this.fxQueue.push({ t: 'boss_spawn', name: best.ref.name });
    this.nextKingTime = this.matchTime + 8;
  }

  _computeBotDir(bot, meta, isPvp) {
    let sx = 0;
    let sy = 0;
    const bx = bot.x;
    const by = bot.y;
    const centerSq = bx * bx + by * by;
    const activeZone = this.isDemo ? 920 : Math.min(ARENA_RADIUS, this.safeRadius || ARENA_RADIUS);
    const safeBorder = Math.max(120, activeZone - 240);
    if (centerSq > safeBorder * safeBorder) {
      const d = Math.sqrt(centerSq) || 1;
      const push = Math.min(4.2, (d - safeBorder) / 95 + 1.0);
      sx -= (bx / d) * push * 2.6;
      sy -= (by / d) * push * 2.6;
    }

    // Bots contest active Forge Surge Zones when within medium range to spark arena fights naturally
    if (!this.isDemo && this.forgeZone) {
      const fdx = this.forgeZone.x - bx;
      const fdy = this.forgeZone.y - by;
      const fd = Math.hypot(fdx, fdy);
      if (fd > 36 && fd < 1050) {
        const pull = fd < 420 ? 1.55 : 0.85;
        sx += (fdx / fd) * pull;
        sy += (fdy / fd) * pull;
      }
    }

    let nearPrey = null;
    let nearPreyDSq = 780 * 780;
    let nearThreat = null;
    let nearThreatDSq = 480 * 480;
    const mySwords = bot.swordCount || 1;

    const considerFighter = (other, stayTime, isWeakened) => {
      const dx = other.x - bx;
      const dy = other.y - by;
      const dSq = dx * dx + dy * dy;
      const oSwords = other.swordCount || 1;
      const isThreat = !isWeakened && (oSwords > mySwords || (mySwords <= 2 && oSwords >= mySwords));
      if (isThreat) {
        const dangerR = oSwords >= mySwords + 4 ? 540 : 460;
        if (dSq < dangerR * dangerR && dSq < nearThreatDSq) {
          nearThreatDSq = dSq;
          nearThreat = other;
        }
        return;
      }
      const maxHunt = isWeakened ? 1300 : bot.isKing || mySwords > oSwords ? 760 : 380;
      const weightedDSq = isWeakened ? dSq * 0.45 : dSq;
      if (dSq < maxHunt * maxHunt && (mySwords > oSwords || isWeakened || (mySwords >= 2 && mySwords === oSwords)) && weightedDSq < nearPreyDSq) {
        nearPreyDSq = weightedDSq;
        nearPrey = other;
      }
    };

    // 1. Evaluate ALL arena combatants equally (rival players + NPC enemies)
    if (isPvp) {
      this.players.forEach((r, rid) => {
        if (rid === bot.id || !r.alive || r.invulnTimer > 0.35) return;
        const rMeta = this.playerMeta.get(rid);
        const rStay = rMeta?.stayTime || 0;
        considerFighter(r, rStay, rStay >= 4.5);
      });
    }

    this.enemies.forEach((e, eid) => {
      if (e.isBoss && e.telegraphTimer > 0) {
        const tx = bx - e.telegraphX;
        const ty = by - e.telegraphY;
        const r = e.telegraphRadius + 40;
        if (tx * tx + ty * ty < r * r) {
          const td = Math.sqrt(tx * tx + ty * ty) || 1;
          sx += (tx / td) * 3.2;
          sy += (ty / td) * 3.2;
        }
      }
      const em = this.enemyMeta.get(eid);
      const eStay = em?.stayTime || 0;
      considerFighter(e, eStay, eStay >= 4.5);
    });

    // 2. Collect nearby swords & XP orbs to keep growing over time
    let nearOrb = null;
    let nearOrbScoreSq = 900 * 900;
    const lowSwords = mySwords <= 3;
    this.orbs.forEach((o) => {
      const dx = o.x - bx;
      const dy = o.y - by;
      const dSq = dx * dx + dy * dy;
      const weight = o.kind === 'sword' ? (lowSwords ? 0.06 : 0.16) : 0.9;
      const effSq = dSq * weight;
      if (effSq < nearOrbScoreSq) {
        nearOrbScoreSq = effSq;
        nearOrb = o;
      }
    });

    if (nearThreat) {
      const td = Math.sqrt(nearThreatDSq) || 1;
      const awayX = (bx - nearThreat.x) / td;
      const awayY = (by - nearThreat.y) / td;
      sx += awayX * 2.6;
      sy += awayY * 2.6;
      if (nearOrb && nearOrb.kind === 'sword') {
        const ox = nearOrb.x - bx;
        const oy = nearOrb.y - by;
        const od = Math.hypot(ox, oy) || 1;
        if ((ox / od) * awayX + (oy / od) * awayY > 0.15) {
          sx += (ox / od) * 0.9;
          sy += (oy / od) * 0.9;
        }
      }
    } else if (lowSwords && nearOrb) {
      const dx = nearOrb.x - bx;
      const dy = nearOrb.y - by;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      sx += (dx / d) * 1.6;
      sy += (dy / d) * 1.6;
    } else if (nearPrey && (mySwords > (nearPrey.swordCount || 1) || nearPreyDSq < 560 * 560 || bot.isKing || !nearOrb)) {
      const dx = nearPrey.x - bx;
      const dy = nearPrey.y - by;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      sx += (dx / d) * 1.65;
      sy += (dy / d) * 1.65;
    } else if (nearOrb) {
      const dx = nearOrb.x - bx;
      const dy = nearOrb.y - by;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      sx += (dx / d) * 1.4;
      sy += (dy / d) * 1.4;
    } else {
      const pdx = (meta.patrolX ?? bx) - bx;
      const pdy = (meta.patrolY ?? by) - by;
      const patrolSafeLimit = Math.max(180, activeZone - 260);
      const patrolOutOfSafe = Math.hypot(meta.patrolX ?? bx, meta.patrolY ?? by) > patrolSafeLimit;
      if (pdx * pdx + pdy * pdy < 160 * 160 || meta.patrolX == null || patrolOutOfSafe) {
        const ang = Math.random() * Math.PI * 2;
        const maxPatrolDist = Math.max(160, patrolSafeLimit - 60);
        const minPatrolDist = Math.min(350, maxPatrolDist * 0.35);
        const dist = minPatrolDist + Math.random() * Math.max(40, maxPatrolDist - minPatrolDist);
        meta.patrolX = Math.cos(ang) * dist;
        meta.patrolY = Math.sin(ang) * dist;
      }
      const d = Math.hypot(meta.patrolX - bx, meta.patrolY - by) || 1;
      sx += (meta.patrolX - bx) / d;
      sy += (meta.patrolY - by) / d;
    }

    const mSq = sx * sx + sy * sy;
    if (mSq <= 0.0025) return { dirX: 0, dirY: 0 };
    const m = Math.sqrt(mSq);
    return { dirX: sx / m, dirY: sy / m };
  }

  _getPlayerSwordGeom(p) {
    const count = Math.max(0, p.swordCount || 0);
    const pScale = p.scale || 1;
    const lvl = Math.max(1, p.level || 1);
    const growthTier = Math.floor(lvl / 5);
    const range = p.swordRange || 46;
    const sizeMult = Math.max(1, p.swordSizeMult || 1);
    const sScale = (0.245 + Math.min(0.055, count * 0.0022)) * sizeMult * (1 + Math.min(7, growthTier) * 0.16);
    return {
      count,
      pScale,
      range,
      midReach: range + 62 * sScale,
      tipReach: range + 128 * sScale,
    };
  }

  _getEnemySwordGeom(e) {
    const count = Math.max(0, e.swordCount || 0);
    const eScale = e.scale || 1;
    const range = e.swordRange || 48;
    const esScale = (e.isBoss ? 0.34 : 0.24) + Math.min(0.08, count * 0.0045);
    return {
      count,
      eScale,
      range,
      midReach: range + 62 * esScale,
      tipReach: range + 128 * esScale,
    };
  }

  _stepOrbitCombat(p, meta, isPvp) {
    const { count, pScale, range, midReach, tipReach } = this._getPlayerSwordGeom(p);
    const hasFire = (meta.weapons.fire || 0) > 0;
    const hitR = 20 * pScale;
    const stepAng = count > 0 ? (Math.PI * 2) / count : 0;
    const midX = new Array(count);
    const midY = new Array(count);
    const tipX = new Array(count);
    const tipY = new Array(count);
    for (let i = 0; i < count; i++) {
      const ang = p.orbitAngle + i * stepAng;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      midX[i] = p.x + cosA * midReach;
      midY[i] = p.y + sinA * midReach;
      tipX[i] = p.x + cosA * tipReach;
      tipY[i] = p.y + sinA * tipReach;
    }

    const pOuter = count > 0 ? tipReach : 26 * pScale;
    const pHasShield = (p.shieldTimer || 0) > 0 || (p.shieldCount || 0) > 0;
    const pProtected = (p.spawnProtectTimer || 0) > 0;

    // 1. Player Swords <-> Enemy Swords (head-corner tip collision & solid ring separation)
    if (!pProtected) {
      this.enemies.forEach((e, eid) => {
      const em = this.enemyMeta.get(eid);
      const bdx = e.x - p.x;
      const bdy = e.y - p.y;
      const centerDist = Math.hypot(bdx, bdy) || 0.001;
      const eg = this._getEnemySwordGeom(e);
      const eOuter = eg.count > 0 ? eg.tipReach : e.radius;
      const minDensity = Math.min(1, Math.min(count, eg.count) / 5);
      const ringRatio = count > 0 && eg.count > 0 ? 0.50 + 0.08 * minDensity : 0.64;
      const outerKeep = Math.max(40, (pOuter + eOuter) * ringRatio);

      if (centerDist < outerKeep) {
        const nx = bdx / centerDist;
        const ny = bdy / centerDist;
        const push = Math.min((outerKeep - centerDist) * 0.34, 8);
        const pStronger = pHasShield || count > eg.count;
        const pShare = pHasShield ? 0.08 : pStronger ? 0.22 : count < eg.count ? 0.76 : 0.48;
        const eShare = 1 - pShare;
        p.x = clamp(p.x - nx * push * pShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
        p.y = clamp(p.y - ny * push * pShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
        e.x = clamp(e.x + nx * push * eShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
        e.y = clamp(e.y + ny * push * eShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
      }

      if (count === 0) return;
      const maxReach = tipReach + eOuter + 18;
      if (centerDist > maxReach) return;

      const eStep = eg.count > 0 ? (Math.PI * 2) / eg.count : 0;
      const eAngle = e.orbitAngle || 0;
      const bladeClashR = 7.5 * pScale + 7.5 * eg.eScale;
      const bladeClashRSq = bladeClashR * bladeClashR;
      const bodyR = 11 * pScale + e.radius * 0.8;
      const bodyRSq = bodyR * bodyR;
      const onCooldown = meta.hitCooldowns.has(eid);

      let collided = false;
      for (let i = 0; i < count && !collided; i++) {
        const sxTip = tipX[i];
        const syTip = tipY[i];
        const sxMid = midX[i];
        const syMid = midY[i];

        for (let j = 0; j < eg.count; j++) {
          const eAng = eAngle + j * eStep;
          const ecos = Math.cos(eAng);
          const esin = Math.sin(eAng);
          const exTip = e.x + ecos * eg.tipReach;
          const eyTip = e.y + esin * eg.tipReach;
          const exMid = e.x + ecos * eg.midReach;
          const eyMid = e.y + esin * eg.midReach;

          const dTT = (exTip - sxTip) ** 2 + (eyTip - syTip) ** 2;
          const dTM = (exMid - sxTip) ** 2 + (eyMid - syTip) ** 2;
          const dMT = (exTip - sxMid) ** 2 + (eyTip - syMid) ** 2;
          const bestDSq = Math.min(dTT, dTM, dMT);

          if (bestDSq < bladeClashRSq) {
            // Crisp physical parry bounce right where steel meets steel
            const curDx = e.x - p.x;
            const curDy = e.y - p.y;
            const curDist = Math.hypot(curDx, curDy) || 0.001;
            const nx = curDx / curDist;
            const ny = curDy / curDist;
            const overlap = Math.min(11, Math.max(3, bladeClashR - Math.sqrt(bestDSq) + 1.5));
            const pStronger = pHasShield || count > eg.count;
            const pShare = pHasShield ? 0.08 : pStronger ? 0.2 : count < eg.count ? 0.78 : 0.48;
            const eShare = 1 - pShare;
            p.x = clamp(p.x - nx * overlap * pShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
            p.y = clamp(p.y - ny * overlap * pShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
            e.x = clamp(e.x + nx * overlap * eShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
            e.y = clamp(e.y + ny * overlap * eShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);

            if (!onCooldown) {
              const cx = dTT <= dTM && dTT <= dMT ? (sxTip + exTip) * 0.5 : dTM <= dMT ? (sxTip + exMid) * 0.5 : (sxMid + exTip) * 0.5;
              const cy = dTT <= dTM && dTT <= dMT ? (syTip + eyTip) * 0.5 : dTM <= dMT ? (syTip + eyMid) * 0.5 : (syMid + eyTip) * 0.5;
              const mx = Math.round(cx);
              const my = Math.round(cy);
              this.fxQueue.push({ t: 'sword_clash', x: mx, y: my });
              if (!pHasShield) {
                meta.kbVx -= nx * (pStronger ? 75 : 195);
                meta.kbVy -= ny * (pStronger ? 75 : 195);
              }
              if (em) {
                em.kbVx += nx * (pHasShield ? 95 : pStronger ? 210 : 155);
                em.kbVy += ny * (pHasShield ? 95 : pStronger ? 210 : 155);
              }
              this._damageEnemy(p, meta, e, eid, p.swordDamage, mx, my, hasFire, false);
              meta.hitCooldowns.set(eid, 0.16);
            }
            collided = true;
            break;
          }
        }

        if (!collided && !onCooldown) {
          const dTip = (e.x - sxTip) ** 2 + (e.y - syTip) ** 2;
          const dMid = (e.x - sxMid) ** 2 + (e.y - syMid) ** 2;
          if (Math.min(dTip, dMid) < bodyRSq) {
            const hx = dTip <= dMid ? sxTip : sxMid;
            const hy = dTip <= dMid ? syTip : syMid;
            this.fxQueue.push({ t: 'sword_clash', x: Math.round(hx), y: Math.round(hy) });
            this._damageEnemy(p, meta, e, eid, p.swordDamage, hx, hy, hasFire, true);
            meta.hitCooldowns.set(eid, 0.16);
            collided = true;
          }
        }
      }
    });
    }

    // 2. All-Sword Collider: Player Swords <-> Rival Player Swords (head-corner clash & power-weighted separation)
    if (isPvp && !pProtected) {
      this.players.forEach((rival, rid) => {
        if (rid === p.id || !rival.alive || !this.players.has(rid)) return;
        if ((rival.spawnProtectTimer || 0) > 0) return;
        const rivalMeta = this.playerMeta.get(rid);
        if (!rivalMeta) return;

        const rHasShield = (rival.shieldTimer || 0) > 0 || (rival.shieldCount || 0) > 0;
        const pdx = rival.x - p.x;
        const pdy = rival.y - p.y;
        const centerDist = Math.hypot(pdx, pdy) || 0.001;
        const rg = this._getPlayerSwordGeom(rival);
        const rOuter = rg.count > 0 ? rg.tipReach : 26 * rg.pScale;
        const minDensity = Math.min(1, Math.min(count, rg.count) / 5);
        const ringRatio = count > 0 && rg.count > 0 ? 0.52 + 0.08 * minDensity : 0.66;
        const outerKeep = Math.max(42, (pOuter + rOuter) * ringRatio);

        if (p.id < rid && centerDist < outerKeep) {
          const nx = pdx / centerDist;
          const ny = pdy / centerDist;
          const push = Math.min((outerKeep - centerDist) * 0.34, 8);
          const pShare =
            pHasShield && !rHasShield
              ? 0.08
              : rHasShield && !pHasShield
              ? 0.92
              : count > rg.count
              ? 0.25
              : count < rg.count
              ? 0.75
              : 0.5;
          const rShare = 1 - pShare;
          p.x = clamp(p.x - nx * push * pShare * 2, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          p.y = clamp(p.y - ny * push * pShare * 2, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          rival.x = clamp(rival.x + nx * push * rShare * 2, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          rival.y = clamp(rival.y + ny * push * rShare * 2, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
        }

        if (count === 0) return;
        const maxReach = tipReach + rOuter + 18;
        if (centerDist > maxReach) return;

        const rStep = rg.count > 0 ? (Math.PI * 2) / rg.count : 0;
        const rAngle = rival.orbitAngle || 0;
        const bladeClashR = 8 * pScale + 8 * rg.pScale;
        const bladeClashRSq = bladeClashR * bladeClashR;
        const bodyR = hitR * 0.65 + 16 * rg.pScale;
        const bodyRSq = bodyR * bodyR;
        const onCooldown = meta.hitCooldowns.has(rid);

        let collided = false;
        for (let i = 0; i < count && !collided; i++) {
          const sxTip = tipX[i];
          const syTip = tipY[i];
          const sxMid = midX[i];
          const syMid = midY[i];

          for (let j = 0; j < rg.count; j++) {
            const rAng = rAngle + j * rStep;
            const rcos = Math.cos(rAng);
            const rsin = Math.sin(rAng);
            const rxTip = rival.x + rcos * rg.tipReach;
            const ryTip = rival.y + rsin * rg.tipReach;
            const rxMid = rival.x + rcos * rg.midReach;
            const ryMid = rival.y + rsin * rg.midReach;

            const dTT = (rxTip - sxTip) ** 2 + (ryTip - syTip) ** 2;
            const dTM = (rxMid - sxTip) ** 2 + (ryMid - syTip) ** 2;
            const dMT = (rxTip - sxMid) ** 2 + (ryTip - syMid) ** 2;
            const bestDSq = Math.min(dTT, dTM, dMT);

            if (bestDSq < bladeClashRSq) {
              const curDx = rival.x - p.x;
              const curDy = rival.y - p.y;
              const curDist = Math.hypot(curDx, curDy) || 0.001;
              const nx = curDx / curDist;
              const ny = curDy / curDist;
              const overlap = Math.min(14, Math.max(4, bladeClashR - Math.sqrt(bestDSq) + 2));
              const pGearPower = Math.floor(Math.max(0, (p.swordDamage || 24) - 24) / 16);
              const rGearPower = Math.floor(Math.max(0, (rival.swordDamage || 24) - 24) / 16);
              const pPower = p.swordCount + pGearPower;
              const rPower = rival.swordCount + rGearPower;
              const pStronger =
                (pHasShield && !rHasShield) ||
                (!rHasShield && (pPower > rPower || (pPower === rPower && ((p.level || 1) > (rival.level || 1) || ((p.level || 1) === (rival.level || 1) && (p.swordDamage || 24) > (rival.swordDamage || 24))))));
              const rStronger =
                (rHasShield && !pHasShield) ||
                (!pHasShield && (rPower > pPower || (rPower === pPower && ((rival.level || 1) > (p.level || 1) || ((rival.level || 1) === (p.level || 1) && (rival.swordDamage || 24) > (p.swordDamage || 24))))));
              const pShare = pHasShield && !rHasShield ? 0.08 : rHasShield && !pHasShield ? 0.92 : pStronger ? 0.2 : rStronger ? 0.8 : 0.5;
              const rShare = 1 - pShare;
              p.x = clamp(p.x - nx * overlap * pShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
              p.y = clamp(p.y - ny * overlap * pShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
              rival.x = clamp(rival.x + nx * overlap * rShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
              rival.y = clamp(rival.y + ny * overlap * rShare, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);

              if (!onCooldown) {
                const cx = dTT <= dTM && dTT <= dMT ? (sxTip + rxTip) * 0.5 : dTM <= dMT ? (sxTip + rxMid) * 0.5 : (sxMid + rxTip) * 0.5;
                const cy = dTT <= dTM && dTT <= dMT ? (syTip + ryTip) * 0.5 : dTM <= dMT ? (syTip + ryMid) * 0.5 : (syMid + ryTip) * 0.5;
                const mx = Math.round(cx);
                const my = Math.round(cy);
                this.fxQueue.push({ t: 'sword_clash', x: mx, y: my });

                meta.hitCooldowns.set(rid, 0.15);
                rivalMeta.hitCooldowns.set(p.id, 0.15);

                if (pHasShield && rHasShield) {
                  meta.kbVx -= nx * 145;
                  meta.kbVy -= ny * 145;
                  rivalMeta.kbVx += nx * 145;
                  rivalMeta.kbVy += ny * 145;
                } else if (pHasShield && !rHasShield) {
                  rivalMeta.kbVx += nx * 95;
                  rivalMeta.kbVy += ny * 95;
                  // 5s Defense Power: eliminate any rival on contact!
                  this._damagePlayer(p, meta, rival, rival.swordCount, mx, my);
                } else if (rHasShield && !pHasShield) {
                  meta.kbVx -= nx * 95;
                  meta.kbVy -= ny * 95;
                  // 5s Defense Power: eliminate any rival on contact!
                  this._damagePlayer(rival, rivalMeta, p, p.swordCount, mx, my);
                } else {
                  meta.kbVx -= nx * (pStronger ? 75 : rStronger ? 220 : 165);
                  meta.kbVy -= ny * (pStronger ? 75 : rStronger ? 220 : 165);
                  rivalMeta.kbVx += nx * (rStronger ? 75 : pStronger ? 220 : 165);
                  rivalMeta.kbVy += ny * (rStronger ? 75 : pStronger ? 220 : 165);

                  const gap = Math.abs(p.swordCount - rival.swordCount);
                  if (pStronger) {
                    const baseDrop = gap >= 8 ? 2 : 1;
                    const weakerDrop = Math.min(rival.swordCount, baseDrop);
                    const counterChip = gap < 6 && rival.swordCount >= 2 ? 1 : 0;
                    this._damagePlayer(p, meta, rival, weakerDrop, mx, my);
                    if (counterChip > 0 && rival.swordCount > 0 && p.invulnTimer <= 0 && p.swordCount > 1) {
                      this._damagePlayer(rival, rivalMeta, p, counterChip, mx, my);
                    }
                  } else if (rStronger) {
                    const baseDrop = gap >= 8 ? 2 : 1;
                    const weakerDrop = Math.min(p.swordCount, baseDrop);
                    const counterChip = gap < 6 && p.swordCount >= 2 ? 1 : 0;
                    this._damagePlayer(rival, rivalMeta, p, weakerDrop, mx, my);
                    if (counterChip > 0 && p.swordCount > 0 && rival.invulnTimer <= 0 && rival.swordCount > 1) {
                      this._damagePlayer(p, meta, rival, counterChip, mx, my);
                    }
                  } else if (meta.isMoving && !rivalMeta.isMoving) {
                    this._damagePlayer(p, meta, rival, 1, mx, my);
                  } else if (rivalMeta.isMoving && !meta.isMoving) {
                    this._damagePlayer(rival, rivalMeta, p, 1, mx, my);
                  } else if (p.swordCount > 1 && rival.swordCount > 1) {
                    this._damagePlayer(p, meta, rival, 1, mx, my);
                    if (rival.swordCount > 0) {
                      this._damagePlayer(rival, rivalMeta, p, 1, mx, my);
                    }
                  } else if (p.isKing && !rival.isKing) {
                    this._damagePlayer(p, meta, rival, 1, mx, my);
                  } else {
                    this._damagePlayer(rival, rivalMeta, p, 1, mx, my);
                  }
                }
              }
              collided = true;
              break;
            }
          }

          if (!collided && !onCooldown && rival.invulnTimer <= 0) {
            const dTip = (rival.x - sxTip) ** 2 + (rival.y - syTip) ** 2;
            const dMid = (rival.x - sxMid) ** 2 + (rival.y - syMid) ** 2;
            if (Math.min(dTip, dMid) < bodyRSq) {
              const hx = dTip <= dMid ? sxTip : sxMid;
              const hy = dTip <= dMid ? syTip : syMid;
              this.fxQueue.push({ t: 'sword_clash', x: Math.round(hx), y: Math.round(hy) });
              meta.hitCooldowns.set(rid, 0.16);
              if (rHasShield) {
                const curDist = Math.hypot(rival.x - p.x, rival.y - p.y) || 0.001;
                const nx = (rival.x - p.x) / curDist;
                const ny = (rival.y - p.y) / curDist;
                if (!pHasShield) {
                  meta.kbVx -= nx * 165;
                  meta.kbVy -= ny * 165;
                }
              } else {
                const gap = Math.max(0, p.swordCount - rival.swordCount);
                const drop = pHasShield ? rival.swordCount : Math.min(rival.swordCount, gap >= 7 ? 2 : 1);
                this._damagePlayer(p, meta, rival, drop, hx, hy);
              }
              collided = true;
            }
          }
        }
      });
    }
  }

  _stepWeaponTimers() {
    // Combat requires direct physical blade or body contact; no off-range auto-strikes.
  }

  _spawnProj(ownerId, kind, x, y, vx, vy, damage, pierce, ttl) {
    const id = `lp_${this.nextId++}`;
    this.projectiles.set(id, { id, ownerId, kind, x, y, vx, vy, angle: Math.atan2(vy, vx), radius: 14 });
    this.projMeta.set(id, { damage, pierce, ttl, maxTtl: ttl, hitSet: new Set() });
  }

  _stepProjectiles(dt, isPvp) {
    this.projectiles.forEach((proj, id) => {
      const pm = this.projMeta.get(id);
      if (!pm) return;
      pm.ttl -= dt;
      if (pm.ttl <= 0) {
        this.projectiles.delete(id);
        this.projMeta.delete(id);
        return;
      }
      if (proj.kind === 'returning' && pm.ttl < pm.maxTtl * 0.55) {
        const owner = this.players.get(proj.ownerId);
        if (owner) {
          const a = Math.atan2(owner.y - proj.y, owner.x - proj.x);
          proj.vx = Math.cos(a) * 520;
          proj.vy = Math.sin(a) * 520;
        }
      }
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.angle += 10 * dt;

      const owner = this.players.get(proj.ownerId);
      const ownerMeta = this.playerMeta.get(proj.ownerId);
      if (!owner || !ownerMeta) return;

      let consumed = false;
      if ((owner.spawnProtectTimer || 0) <= 0) {
        this.enemies.forEach((e, eid) => {
          if (consumed || pm.hitSet.has(eid)) return;
          if (Math.hypot(e.x - proj.x, e.y - proj.y) < proj.radius + e.radius) {
            pm.hitSet.add(eid);
            if (proj.kind === 'explosive') {
              this.fxQueue.push({ t: 'explosion', x: proj.x, y: proj.y, r: 115 });
              this.enemies.forEach((ae, aeid) => {
                if (Math.hypot(ae.x - proj.x, ae.y - proj.y) <= 115 + ae.radius) {
                  this._damageEnemy(owner, ownerMeta, ae, aeid, pm.damage, proj.x, proj.y, true);
                }
              });
              consumed = true;
            } else {
              this._damageEnemy(owner, ownerMeta, e, eid, pm.damage, proj.x, proj.y, (ownerMeta.weapons.fire || 0) > 0);
              pm.pierce -= 1;
              if (pm.pierce <= 0) consumed = true;
            }
          }
        });
      }

      if (!consumed && isPvp && (owner.spawnProtectTimer || 0) <= 0) {
        this.players.forEach((r, rid) => {
          if (consumed || rid === owner.id || !r.alive || r.invulnTimer > 0 || (r.spawnProtectTimer || 0) > 0 || pm.hitSet.has(rid)) return;
          if (Math.hypot(r.x - proj.x, r.y - proj.y) < proj.radius + 24 * r.scale) {
            pm.hitSet.add(rid);
            this._damagePlayer(owner, ownerMeta, r, 1, proj.x, proj.y);
            pm.pierce -= 1;
            if (pm.pierce <= 0) consumed = true;
          }
        });
      }

      if (consumed) {
        this.projectiles.delete(id);
        this.projMeta.delete(id);
      }
    });
  }

  _damageEnemy(attacker, attackerMeta, enemy, eid, rawDmg, hx, hy, applyBurn, forceCrit = false) {
    const em = this.enemyMeta.get(eid);
    const enemyWeakened = (em?.stayTime || 0) >= 4.5;
    const attackerHasShield = (attacker.shieldTimer || 0) > 0 || (attacker.shieldCount || 0) > 0;
    const gearSwordBonus = Math.floor(Math.max(0, (attacker.swordDamage || 24) - 24) / 14);
    const isCrit = Boolean(forceCrit || attackerHasShield || (attackerMeta && Math.random() < (attackerMeta.critChance || 0.1)));
    const effectiveAttackerSwords = attacker.swordCount + gearSwordBonus + (enemyWeakened ? 2 : 0);

    if (!attackerHasShield && !enemyWeakened && enemy.swordCount >= effectiveAttackerSwords) {
      const dx = enemy.x - attacker.x;
      const dy = enemy.y - attacker.y;
      const d = Math.hypot(dx, dy) || 1;
      if (em) {
        em.kbVx += (dx / d) * 180;
        em.kbVy += (dy / d) * 180;
      }
      const attackerHadBlades = attacker.swordCount > 0;
      this._scatterPlayerSwords(attacker, attackerMeta, enemy);
      // Mutual clash wear: even a giant enemy loses blades per clash as smaller attackers chip away
      if (attackerHadBlades && enemy.swordCount > 0) {
        const chip = Math.min(enemy.swordCount, (attacker.swordCount >= 12 || gearSwordBonus >= 1 ? 2 : 1) + (isCrit ? 1 : 0));
        enemy.swordCount = Math.max(0, enemy.swordCount - chip);
        enemy.hp = enemy.swordCount;
        this.fxQueue.push({ t: 'dmg', x: hx, y: hy, v: `-${chip}⚔`, c: isCrit ? 1 : 0 });
        if (enemy.swordCount <= 0) {
          this._killEnemy(attacker, enemy, eid);
        } else {
          enemy.swordRange = enemy.isBoss ? Math.min(96, Math.round(64 + enemy.swordCount * 0.75)) : Math.min(82, Math.round(46 + enemy.swordCount * 0.65));
          enemy.scale = Math.max(1, (enemy.isBoss ? 1.45 : 1) + Math.max(0, enemy.swordCount - 1) * 0.02);
          this._scatterSwords(enemy.x, enemy.y, chip, 75, 145, enemy.swordSkin || 'iron_broadsword');
        }
      }
      return;
    }

    const prevEnemySwords = enemy.swordCount;
    const rawGap = Math.max(0, attacker.swordCount - prevEnemySwords);
    const gap = Math.max(0, effectiveAttackerSwords - prevEnemySwords);
    const bodyBonus = (isCrit || enemyWeakened) ? 1 : 0;
    const rawDrop = (gap >= 8 ? 2 : 1) + bodyBonus;
    const drop = attackerHasShield
      ? prevEnemySwords
      : Math.min(prevEnemySwords, Math.min(3, rawDrop));
    enemy.swordCount = Math.max(0, prevEnemySwords - drop);
    enemy.hp = enemy.swordCount;

    const dx = enemy.x - attacker.x;
    const dy = enemy.y - attacker.y;
    const d = Math.hypot(dx, dy) || 1;
    const kbSpeed = enemy.isBoss ? 105 : attackerHasShield ? 95 : 210;
    if (em) {
      em.kbVx += (dx / d) * kbSpeed;
      em.kbVy += (dy / d) * kbSpeed;
    }

    if (applyBurn && em) {
      enemy.burning = true;
      em.burnTimer = 2.5;
      em.burnOwnerId = attacker.id;
    }

    this.fxQueue.push({ t: 'dmg', x: hx, y: hy, v: `-${drop}⚔`, c: isCrit ? 1 : 0 });

    if (!attackerHasShield && !forceCrit && !enemyWeakened && rawGap < 6 && prevEnemySwords >= 2 && attacker.swordCount > 1 && attacker.invulnTimer <= 0) {
      this._scatterPlayerSwords(attacker, attackerMeta, enemy, { mutualChip: true });
    }

    if (enemy.swordCount <= 0) {
      this._killEnemy(attacker, enemy, eid);
    } else {
      enemy.swordRange = enemy.isBoss ? Math.min(96, Math.round(64 + enemy.swordCount * 0.75)) : Math.min(82, Math.round(46 + enemy.swordCount * 0.65));
      enemy.scale = Math.max(1, (enemy.isBoss ? 1.45 : 1) + Math.max(0, enemy.swordCount - 1) * 0.02);
      this._scatterSwords(enemy.x, enemy.y, drop, 75, 145, enemy.swordSkin || 'iron_broadsword');
    }
  }

  _registerKillConfirm(attacker, attackerMeta, victimName, opts = {}) {
    if (!attacker) return null;
    const isFirstBlood = !this.firstBloodClaimed;
    this.firstBloodClaimed = true;
    let combo = 1;
    if (attackerMeta) {
      attackerMeta.comboCount = (attackerMeta.comboCount || 0) + 1;
      attackerMeta.comboTimer = 9.5;
      combo = attackerMeta.comboCount;
    }
    const streak = getKillStreakMeta({
      combo,
      totalKills: attacker.kills || 1,
      isFirstBlood,
      isKing: Boolean(opts.isKing),
      isBoss: Boolean(opts.isBoss),
    });

    this.fxQueue.push({
      t: 'kill_confirm',
      killerId: attacker.id,
      killerName: attacker.name || 'Warrior',
      victimName: victimName || 'Rival',
      isPvp: Boolean(opts.isPvp),
      isKing: Boolean(opts.isKing),
      isBoss: Boolean(opts.isBoss),
      isFirstBlood,
      combo,
      totalKills: attacker.kills || 1,
      title: streak.title,
      tier: streak.tier,
      taunt: opts.taunt || '',
      rewardScore: opts.rewardScore || 0,
      rewardCoins: opts.rewardCoins || 0,
      x: Math.round(opts.x ?? attacker.x ?? 0),
      y: Math.round(opts.y ?? attacker.y ?? 0),
    });
    return { ...streak, combo, isFirstBlood };
  }

  _killEnemy(attacker, enemy, eid) {
    if (!this.enemies.has(eid)) return;
    const remainingSwords = Math.max(1, enemy.swordCount || 1);
    this.enemies.delete(eid);
    this.enemyMeta.delete(eid);
    const wasKing = Boolean(enemy.isKing);
    const wasBounty = Boolean(this.bounty && this.bounty.targetKind === 'enemy' && this.bounty.targetId === eid);
    const enemyDisplayName = enemy.name || 'Arena Guard';
    const attackerIsPlayer = Boolean(attacker && this.players.has(attacker.id));
    const attackerMeta = attackerIsPlayer ? this.playerMeta.get(attacker.id) : null;
    const streakTierNow = attackerMeta ? resolveStreakTier((attackerMeta.streakKills || 0) + 1) : null;
    const streakMult = streakTierNow?.rewardMult || 1;
    const greedMult = 1 + (attackerMeta?.perks?.bounty_magnet || 0) * 0.35;
    let rewardScore = Math.round((wasKing ? 500 : enemy.isBoss ? 500 : 40 + remainingSwords * 10) * streakMult);
    let rewardCoins = Math.round((wasKing ? 45 : enemy.isBoss ? 40 : 4) * streakMult * greedMult);

    const isClutchKill = Boolean(
      attackerIsPlayer &&
      attacker.alive &&
      ((attacker.swordCount || 1) <= RETENTION_LOOP_TUNING.CLUTCH_LOW_BLADE_THRESHOLD ||
        remainingSwords >= (attacker.swordCount || 1) + RETENTION_LOOP_TUNING.CLUTCH_OUTNUMBERED_DIFF)
    );

    if (attackerIsPlayer) {
      attacker.kills += 1;
      if (attackerMeta) {
        attackerMeta.streakKills = (attackerMeta.streakKills || 0) + 1;
        attackerMeta.bestStreak = Math.max(attackerMeta.bestStreak || 0, attackerMeta.streakKills);
        attacker.streakKills = attackerMeta.streakKills;
      }
      if (wasBounty && this.bounty) {
        const bCoins = Math.round(this.bounty.rewardCoins * greedMult);
        rewardCoins += bCoins;
        rewardScore += this.bounty.rewardScore;
        attacker.nitro = Math.min(100, (attacker.nitro || 0) + OBJECTIVE_TUNING.BOUNTY_REWARD_NITRO);
        this.fxQueue.push({
          t: 'bounty_claimed',
          playerId: attacker.id,
          targetName: enemyDisplayName,
          coins: bCoins,
          score: this.bounty.rewardScore,
          x: Math.round(enemy.x),
          y: Math.round(enemy.y),
        });
        this.bounty = null;
        this.bountyReassignTimer = OBJECTIVE_TUNING.BOUNTY_REASSIGN_DELAY_SEC;
      }
      if (isClutchKill && attackerMeta) {
        attackerMeta.clutchKills = (attackerMeta.clutchKills || 0) + 1;
        rewardCoins += RETENTION_LOOP_TUNING.CLUTCH_COIN_BONUS;
        rewardScore += RETENTION_LOOP_TUNING.CLUTCH_SCORE_BONUS;
        attacker.nitro = Math.min(100, (attacker.nitro || 0) + RETENTION_LOOP_TUNING.CLUTCH_NITRO_BONUS);
        this.fxQueue.push({
          t: 'clutch_kill',
          playerId: attacker.id,
          victimName: enemyDisplayName,
          coins: RETENTION_LOOP_TUNING.CLUTCH_COIN_BONUS,
          x: Math.round(enemy.x),
          y: Math.round(enemy.y),
        });
      }
      attacker.score += rewardScore;
      attacker.coins += rewardCoins;
    }
    this.fxQueue.push({ t: 'clash', x: enemy.x, y: enemy.y, win: 1 });

    this._scatterSwords(enemy.x, enemy.y, Math.min(6, remainingSwords), 55, 155, enemy.swordSkin || 'iron_broadsword');

    if (enemy.isBoss) {
      if (attackerIsPlayer) attacker.bossKills += 1;
      this.bossAlert = '';
      this.fxQueue.push({ t: 'boss_die', x: enemy.x, y: enemy.y, killer: attacker?.name || 'Rival' });
      for (let i = 0; i < 6; i++) {
        this._spawnOrb('coin_large', enemy.x + (Math.random() - 0.5) * 95, enemy.y + (Math.random() - 0.5) * 95, 15);
      }
    } else {
      const dropLarge = Math.random() < 0.25;
      this._spawnOrb(dropLarge ? 'coin_large' : 'coin', enemy.x + (Math.random() - 0.5) * 34, enemy.y + (Math.random() - 0.5) * 34, dropLarge ? 15 : 6);
    }

    if (attackerIsPlayer) {
      if (attacker.alive && attackerMeta) {
        const vampStacks = attackerMeta.perks?.vampiric_edge || 0;
        attacker.nitro = Math.min(100, (attacker.nitro || 0) + 38 + vampStacks * 25);
        attackerMeta.nitroCooldown = 0;
        const bladesToAdd = 1 + vampStacks + (isClutchKill ? RETENTION_LOOP_TUNING.CLUTCH_BLADE_RESTORE : 0);
        for (let b = 0; b < bladesToAdd; b++) {
          if (attacker.swordCount < 30) {
            attacker.swordCount += 1;
            attacker.hp = attacker.swordCount;
            attacker.maxHp = Math.max(1, attacker.swordCount);
            attackerMeta.weapons.orbit = attacker.swordCount;
            attacker.weaponsCsv = Object.entries(attackerMeta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
          }
        }
        this._recalcPlayerScale(attacker);
        const killXp =
          (wasKing
            ? Math.max(150, remainingSwords * 20)
            : enemy.isBoss
            ? 140 + remainingSwords * 10
            : Math.max(30, 22 + remainingSwords * 8)) +
          (wasBounty ? OBJECTIVE_TUNING.BOUNTY_REWARD_XP : 0);
        this._grantXp(attacker, attackerMeta, killXp);
      }
      if (wasKing && attacker.alive) {
        this._crownPlayer(attacker);
        this.regicideUntil = this.matchTime + 4.0;
        this.fxQueue.push({ t: 'boss_spawn', name: attacker.name });
      }

      const streak = this._registerKillConfirm(attacker, attackerMeta, enemyDisplayName, {
        isPvp: false,
        isKing: wasKing,
        isBoss: Boolean(enemy.isBoss),
        isClutch: isClutchKill,
        isBounty: wasBounty,
        rewardScore,
        rewardCoins,
        x: enemy.x,
        y: enemy.y,
      });

      this._plantNextHook(attacker, attackerMeta, 'kill');

      this.fxQueue.push({
        t: 'kill_feed',
        killerId: attacker.id,
        killer: attacker.name || 'Blade Rival',
        victim: enemyDisplayName,
        isBoss: Boolean(enemy.isBoss),
        isKing: wasKing,
        badge: streak?.combo >= 2 || streak?.isFirstBlood || enemy.isBoss || wasKing ? streak?.title : '',
        msg: '',
      });
    } else {
      if (attacker && this.enemies.has(attacker.id)) {
        this._collectEnemySword(attacker);
        if (wasKing) {
          this._crownEnemy(attacker);
          this.regicideUntil = this.matchTime + 4.0;
          this.fxQueue.push({ t: 'boss_spawn', name: attacker.name });
        }
      }
      this.fxQueue.push({
        t: 'kill_feed',
        killerId: attacker?.id || '',
        killer: attacker?.name || 'Arena Guard',
        victim: enemyDisplayName,
        isBoss: Boolean(enemy.isBoss),
        isKing: wasKing,
        badge: '',
        msg: '',
      });
    }
  }

  _damagePlayer(attacker, attackerMeta, victim, dropCountInput, hx, hy) {
    const attackerHasShield = Boolean(attacker && ((attacker.shieldTimer || 0) > 0 || (attacker.shieldCount || 0) > 0));
    if (!victim.alive || (!attackerHasShield && victim.invulnTimer > 0) || (victim.spawnProtectTimer || 0) > 0 || (attacker?.spawnProtectTimer || 0) > 0) return;

    victim.invulnTimer = 0.14;
    const victimMeta = this.playerMeta.get(victim.id);
    const victimPreHitSwords = victim.swordCount || 1;
    const victimHasShield = Boolean((victim.shieldTimer || 0) > 0 || (victim.shieldCount || 0) > 0);
    const isDashParry = !attackerHasShield && Boolean(victim.isDashing || (victimMeta?.parryWindowTimer || 0) > 0);
    if (victimHasShield || isDashParry) {
      victim.invulnTimer = isDashParry ? 0.24 : 0.16;
      this.fxQueue.push({ t: 'parry', playerId: victim.id, x: Math.round(hx), y: Math.round(hy), isDashParry });
      if (attacker && victimMeta) {
        const dx = victim.x - attacker.x;
        const dy = victim.y - attacker.y;
        const d = Math.hypot(dx, dy) || 1;
        victimMeta.kbVx += (dx / d) * 110;
        victimMeta.kbVy += (dy / d) * 110;
        if (attackerMeta) {
          const galeBonus = 1 + (victimMeta.perks?.gale_dash || 0) * 0.28;
          const parryKb = (isDashParry ? COMBAT_FEEL_TUNING.PARRY_KNOCKBACK : 260) * galeBonus;
          attackerMeta.kbVx -= (dx / d) * parryKb;
          attackerMeta.kbVy -= (dy / d) * parryKb;
        }
      }
      return;
    }
    const victimWeakened = (victimMeta?.stayTime || 0) >= 4.5;
    const gearBonus = attacker && attackerMeta ? (Math.random() < (attackerMeta.critChance || 0.1) ? 1 : 0) : 0;
    const drop = attackerHasShield
      ? Math.max(1, victim.swordCount)
      : Math.min(victim.swordCount, Math.max(1, Math.min(18, Math.round(dropCountInput || 1) + (victimWeakened ? 1 : 0) + gearBonus)));
    victim.swordCount = Math.max(0, victim.swordCount - drop);
    victim.hp = victim.swordCount;
    victim.maxHp = Math.max(1, victim.swordCount);

    // Aegis Counter perk: clutching at 1 blade pops an automatic parry shield & speed surge
    if (victim.swordCount === 1 && victimMeta && (victimMeta.perks?.aegis_counter || 0) > 0 && (victimMeta.aegisCooldown || 0) <= 0) {
      const aegisStacks = victimMeta.perks.aegis_counter;
      victimMeta.aegisCooldown = Math.max(7, 12 - (aegisStacks - 1) * 3);
      victim.shieldCount = Math.max(1, victim.shieldCount || 0);
      victim.shieldTimer = Math.max(victim.shieldTimer || 0, 1.8 + (aegisStacks - 1) * 0.6);
      victim.speedBoostTimer = Math.max(victim.speedBoostTimer || 0, 1.8);
      victim.invulnTimer = Math.max(victim.invulnTimer || 0, 0.35);
      this.fxQueue.push({ t: 'parry', playerId: victim.id, x: Math.round(victim.x), y: Math.round(victim.y), isAegis: true });
    } else if (victim.swordCount === 1 && victim.id === this.localId && victimMeta && (victimMeta.nearMissCooldown || 0) <= 0) {
      victimMeta.nearMissCooldown = RETENTION_LOOP_TUNING.NEAR_MISS_COOLDOWN_SEC;
      victim.nitro = Math.min(100, (victim.nitro || 0) + RETENTION_LOOP_TUNING.NEAR_MISS_NITRO_BONUS);
      this.fxQueue.push({
        t: 'near_miss',
        playerId: victim.id,
        x: Math.round(victim.x),
        y: Math.round(victim.y),
        nitro: RETENTION_LOOP_TUNING.NEAR_MISS_NITRO_BONUS,
        coins: 0,
        lastBlade: true,
      });
    }

    if (victimMeta) {
      victimMeta.weapons.orbit = victim.swordCount;
      victim.weaponsCsv = Object.entries(victimMeta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
    }
    this._recalcPlayerScale(victim);

    if (drop > 0) {
      this._scatterSwords(victim.x, victim.y, drop, 120 * victim.scale, 210 * victim.scale, victim.skinId || 'default');
    }

    this.fxQueue.push({ t: 'dmg', x: hx, y: hy, v: `-${drop}⚔`, c: attackerHasShield ? 1 : 2 });

    if (attacker && victimMeta) {
      const dx = victim.x - attacker.x;
      const dy = victim.y - attacker.y;
      const d = Math.hypot(dx, dy) || 1;
      const titanMult = 1 + (attackerMeta?.perks?.titan_reach || 0) * 0.3;
      const kbForce = (attackerHasShield ? 95 : attacker.swordCount > victim.swordCount ? 185 : 220) * titanMult;
      victimMeta.kbVx += (dx / d) * kbForce;
      victimMeta.kbVy += (dy / d) * kbForce;
    }

    if (victim.swordCount <= 0) {
      victim.hp = 0;
      victim.alive = false;
      const wasKing = Boolean(victim.isKing);
      const wasBounty = Boolean(this.bounty && this.bounty.targetKind === 'player' && this.bounty.targetId === victim.id);
      const victimDisplayName = victim.name;
      this._uncrownPlayer(victim);
      const victimBestStreak = victimMeta?.bestStreak || 0;
      const victimClutchKills = victimMeta?.clutchKills || 0;
      if (victimMeta) {
        victimMeta.comboCount = 0;
        victimMeta.comboTimer = 0;
        victimMeta.streakKills = 0;
      }
      victim.streakKills = 0;
      victim.respawnTimer = Number((2 + Math.random() * 2.5).toFixed(2));
      let streak = null;
      const msg = (attacker && attackerMeta?.deathMessage) || DEFAULT_DEATH_MESSAGE;
      if (attacker && attacker.id !== victim.id) {
        const nextStreakTier = attackerMeta ? resolveStreakTier((attackerMeta.streakKills || 0) + 1) : null;
        const streakMult = nextStreakTier?.rewardMult || 1;
        const greedMult = 1 + (attackerMeta?.perks?.bounty_magnet || 0) * 0.35;
        let rewardScore = Math.round((wasKing ? 500 : 250) * streakMult);
        let rewardCoins = Math.round((wasKing ? 45 : 20) * streakMult * greedMult);

        const isClutchKill = Boolean(
          attacker.alive &&
          ((attacker.swordCount || 1) <= RETENTION_LOOP_TUNING.CLUTCH_LOW_BLADE_THRESHOLD ||
            victimPreHitSwords >= (attacker.swordCount || 1) + RETENTION_LOOP_TUNING.CLUTCH_OUTNUMBERED_DIFF)
        );

        attacker.pvpKills += 1;
        attacker.kills += 1;
        if (attackerMeta) {
          attackerMeta.streakKills = (attackerMeta.streakKills || 0) + 1;
          attackerMeta.bestStreak = Math.max(attackerMeta.bestStreak || 0, attackerMeta.streakKills);
          attacker.streakKills = attackerMeta.streakKills;
        }
        if (wasBounty && this.bounty) {
          const bCoins = Math.round(this.bounty.rewardCoins * greedMult);
          rewardCoins += bCoins;
          rewardScore += this.bounty.rewardScore;
          attacker.nitro = Math.min(100, (attacker.nitro || 0) + OBJECTIVE_TUNING.BOUNTY_REWARD_NITRO);
          this.fxQueue.push({
            t: 'bounty_claimed',
            playerId: attacker.id,
            targetName: victimDisplayName,
            coins: bCoins,
            score: this.bounty.rewardScore,
            x: Math.round(victim.x),
            y: Math.round(victim.y),
          });
          this.bounty = null;
          this.bountyReassignTimer = OBJECTIVE_TUNING.BOUNTY_REASSIGN_DELAY_SEC;
        }
        if (isClutchKill && attackerMeta) {
          attackerMeta.clutchKills = (attackerMeta.clutchKills || 0) + 1;
          rewardCoins += RETENTION_LOOP_TUNING.CLUTCH_COIN_BONUS;
          rewardScore += RETENTION_LOOP_TUNING.CLUTCH_SCORE_BONUS;
          attacker.nitro = Math.min(100, (attacker.nitro || 0) + RETENTION_LOOP_TUNING.CLUTCH_NITRO_BONUS);
          this.fxQueue.push({
            t: 'clutch_kill',
            playerId: attacker.id,
            victimName: victimDisplayName,
            coins: RETENTION_LOOP_TUNING.CLUTCH_COIN_BONUS,
            x: Math.round(victim.x),
            y: Math.round(victim.y),
          });
        }

        attacker.score += rewardScore;
        attacker.coins += rewardCoins;
        if (attacker.alive && attackerMeta) {
          const vampStacks = attackerMeta.perks?.vampiric_edge || 0;
          attacker.nitro = Math.min(100, (attacker.nitro || 0) + 45 + vampStacks * 25);
          attackerMeta.nitroCooldown = 0;
          const bladesToAdd = 1 + vampStacks + (isClutchKill ? RETENTION_LOOP_TUNING.CLUTCH_BLADE_RESTORE : 0);
          for (let b = 0; b < bladesToAdd; b++) {
            if (attacker.swordCount < 30) {
              attacker.swordCount += 1;
              attacker.hp = attacker.swordCount;
              attacker.maxHp = Math.max(1, attacker.swordCount);
              attackerMeta.weapons.orbit = attacker.swordCount;
              attacker.weaponsCsv = Object.entries(attackerMeta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
            }
          }
          this._recalcPlayerScale(attacker);
          const killXp =
            (wasKing ? Math.max(150, (victim.level || 1) * 25) : Math.max(48, 38 + (victim.level || 1) * 14)) +
            (wasBounty ? OBJECTIVE_TUNING.BOUNTY_REWARD_XP : 0);
          this._grantXp(attacker, attackerMeta, killXp);
        }
        if (wasKing && attacker.alive) {
          this._crownPlayer(attacker);
          this.regicideUntil = this.matchTime + 4.0;
          this.fxQueue.push({ t: 'boss_spawn', name: attacker.name });
        }
        streak = this._registerKillConfirm(attacker, attackerMeta, victimDisplayName, {
          isPvp: true,
          isKing: wasKing,
          isBoss: false,
          isClutch: isClutchKill,
          isBounty: wasBounty,
          taunt: msg,
          rewardScore,
          rewardCoins,
          x: victim.x,
          y: victim.y,
        });
        this._plantNextHook(attacker, attackerMeta, 'kill');
      } else if (wasKing) {
        this.nextKingTime = Math.min(this.nextKingTime, this.matchTime + 6);
      }

      for (let i = 0; i < 4; i++) {
        this._spawnOrb(i < 2 ? 'coin_large' : 'coin', victim.x + (Math.random() - 0.5) * 70, victim.y + (Math.random() - 0.5) * 70, i < 2 ? 15 : 6);
      }

      this.fxQueue.push({
        t: 'kill_feed',
        killerId: attacker?.id || '',
        killer: attacker?.name || 'Blade Rival',
        victim: victimDisplayName,
        isPvp: true,
        isKing: wasKing,
        badge: streak?.combo >= 2 || streak?.isFirstBlood || wasKing ? streak?.title : '',
        msg: attackerMeta?.publicKillAnnounce ? msg : '',
        taunt: msg,
      });

      this.fxQueue.push({
        t: 'player_death',
        x: victim.x,
        y: victim.y,
        isLocal: victim.id === this.localId,
        victimId: victim.id,
        killerId: attacker?.id || '',
        isPvp: Boolean(attacker && attacker.id !== victim.id),
        taunt: msg,
      });

      if (!victim.isBot && !this.isDemo) {
        const deathPayload = {
          killerId: attacker?.id || 'rival',
          killerName: attacker?.name || 'Blade Rival',
          killerCharacterId: attacker?.characterId || 'crimson_knight',
          killerSkinId: attacker?.skinId || 'molten_edge',
          deathMessage: msg,
          survivalTime: Math.floor(this.matchTime),
          kills: victim.kills,
          bossKills: victim.bossKills,
          pvpKills: victim.pvpKills,
          score: victim.score,
          coins: victim.coins,
          bestStreak: victimBestStreak,
          clutchKills: victimClutchKills,
          activeHookLabel: this.forgeZone
            ? 'Forge Surge Active · Jump back in!'
            : this.bounty
            ? `Bounty on ${this.bounty.targetName} · Claim +${this.bounty.rewardCoins} Coins!`
            : 'Arena heated up · Jump back in!',
          canRespawn: Math.max(0, MATCH_DURATION_SECONDS - this.matchTime) > FINAL_SHOWDOWN_REMAINING_SECONDS,
        };
        this.onAnyKilled?.(victim.id, deathPayload);
        if (victim.id === this.localId) {
          if (!deathPayload.canRespawn) {
            const aliveNow = Array.from(this.players.values()).filter((pl) => pl.alive);
            this._concludeMatch(aliveNow);
          } else {
            this.onKilled?.(deathPayload);
          }
        }
      }
    }
  }

  _eliminateOutsideZone(victim, victimMeta) {
    if (!victim || !victim.alive) return;
    const lost = Math.max(0, victim.swordCount || 0);
    victim.shieldCount = 0;
    victim.shieldTimer = 0;
    victim.swordCount = 0;
    victim.hp = 0;
    victim.maxHp = 1;
    victim.alive = false;
    const wasKing = Boolean(victim.isKing);
    const victimDisplayName = victim.name || 'Warrior';
    this._uncrownPlayer(victim);
    if (victimMeta) {
      victimMeta.weapons.orbit = 0;
      victim.weaponsCsv = Object.entries(victimMeta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
      victimMeta.comboCount = 0;
      victimMeta.comboTimer = 0;
    }
    this._recalcPlayerScale(victim);
    if (lost > 0) {
      this._scatterSwords(victim.x, victim.y, lost, 95 * victim.scale, 185 * victim.scale, victim.skinId || 'default');
    }
    this.fxQueue.push({ t: 'dmg', x: victim.x, y: victim.y - 16, v: lost > 0 ? `-${lost}⚔ ZONE` : 'OUTSIDE ZONE', c: 2 });
    this.fxQueue.push({
      t: 'kill_feed',
      killerId: 'safe_zone',
      killer: 'Safe Zone',
      victim: victimDisplayName,
      isPvp: false,
      isKing: wasKing,
      badge: 'ZONE',
      msg: '',
    });
    this.fxQueue.push({
      t: 'player_death',
      x: victim.x,
      y: victim.y,
      isLocal: victim.id === this.localId,
      victimId: victim.id,
    });
    if (wasKing) {
      this.nextKingTime = Math.min(this.nextKingTime, this.matchTime + 6);
    }
    victim.respawnTimer = Number((2 + Math.random() * 3).toFixed(2));
    if (!victim.isBot && !this.isDemo) {
      const zonePayload = {
        killerId: 'safe_zone',
        killerName: 'Safe Zone',
        killerCharacterId: victim.characterId || 'crimson_knight',
        killerSkinId: victim.skinId || 'molten_edge',
        deathMessage: 'Lost all swords outside the Safe Zone!',
        survivalTime: Math.floor(this.matchTime),
        kills: victim.kills,
        bossKills: victim.bossKills,
        pvpKills: victim.pvpKills,
        score: victim.score,
        coins: victim.coins,
        canRespawn: Math.max(0, MATCH_DURATION_SECONDS - this.matchTime) > FINAL_SHOWDOWN_REMAINING_SECONDS,
      };
      this.onAnyKilled?.(victim.id, zonePayload);
      if (victim.id === this.localId) {
        if (!zonePayload.canRespawn) {
          const aliveNow = Array.from(this.players.values()).filter((pl) => pl.alive);
          this._concludeMatch(aliveNow);
        } else {
          this.onKilled?.(zonePayload);
        }
      }
    }
  }

  _grantXp(p, meta, amount) {
    p.xp += amount;
    p.score += amount;
    while (p.xp >= p.xpToNext) {
      p.xp -= p.xpToNext;
      p.level += 1;
      p.xpToNext = Math.round(p.xpToNext * 1.28 + 18);

      // Grant +1 Blade & power surge on level up (player size scales with level)
      this._collectSword(p, meta);
      this._recalcPlayerScale(p);
      p.swordDamage = Math.round(p.swordDamage * 1.1);
      p.swordOrbitSpeed = Math.min(9.5, Number((p.swordOrbitSpeed + 0.16).toFixed(2)));

      const milestoneWeapons = ['fire', 'shadow'];
      const wId = milestoneWeapons[(p.level - 2) % milestoneWeapons.length];
      if (wId) {
        this._applyUpgrade(p, meta, { category: 'weapon', weaponId: wId });
      }

      if (!p.isBot) {
        if (!this.isDemo && RETENTION_LOOP_TUNING.PERK_OFFER_LEVELS.includes(p.level)) {
          const choices = rollPerkChoices(meta.perks || {}, RETENTION_LOOP_TUNING.PERK_CHOICES_COUNT);
          meta.pendingPerkOffer = {
            level: p.level,
            choices,
            expiresAt: this.matchTime + RETENTION_LOOP_TUNING.PERK_OFFER_DURATION_SEC,
          };
          if (p.id === this.localId) {
            p.invulnTimer = Math.max(p.invulnTimer || 0, RETENTION_LOOP_TUNING.PERK_SOLO_GRACE_SEC);
            this._plantNextHook(p, meta, 'level');
          }
        }
        this.onAnyLevelUp?.(p.id, { level: p.level });
        if (p.id === this.localId) {
          this.onLevelUp?.({ level: p.level });
        }
      }
    }
  }

  _applyUpgrade(p, meta, choice) {
    if (choice.category === 'weapon') {
      const wId = choice.weaponId;
      if (wId === 'shield' || wId === 'lightning') return;
      meta.weapons[wId] = (meta.weapons[wId] || 0) + 1;
      if (wId === 'orbit') {
        p.swordCount = Math.min(30, p.swordCount + 1);
        p.hp = p.swordCount;
        p.maxHp = Math.max(1, p.swordCount);
        this._recalcPlayerScale(p);
      }
      for (const evo of WEAPON_EVOLUTIONS) {
        if (!meta.evolutions.has(evo.id) && evo.requires.every((r) => (meta.weapons[r] || 0) > 0)) {
          meta.evolutions.add(evo.id);
          p.swordDamage = Math.round(p.swordDamage * 1.25);
          p.evolutionsCsv = Array.from(meta.evolutions).join(',');
          this.fxQueue.push({ t: 'evo', playerId: p.id, name: evo.name });
        }
      }
    } else if (choice.category === 'stat') {
      if (choice.stat === 'damage') p.swordDamage = Math.round(p.swordDamage * 1.18);
      if (choice.stat === 'orbitSpeed') p.swordOrbitSpeed = Math.min(9.5, Number((p.swordOrbitSpeed * 1.22).toFixed(2)));
      if (choice.stat === 'range') p.swordRange = Math.min(Math.round(96 + Math.max(0, (p.scale || 1) - 1) * 36), Math.round(p.swordRange * 1.04));
      if (choice.stat === 'speed') meta.speed = Math.min(480, Math.round(meta.speed * 1.12));
    }
    p.weaponsCsv = Object.entries(meta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
  }

  _recalcPlayerScale(p) {
    const meta = this.playerMeta.get(p.id);
    const tierDef = resolveBladeTier(p.swordCount || 0);
    const prevTier = p.bladeTier || 1;
    p.bladeTier = tierDef.tier;
    if (!this.isDemo && p.id === this.localId && tierDef.tier > prevTier && this.matchTime > 1.5) {
      this.fxQueue.push({
        t: 'tier_up',
        playerId: p.id,
        tier: tierDef.tier,
        name: tierDef.name,
        accent: tierDef.accentColor,
        x: Math.round(p.x),
        y: Math.round(p.y),
      });
    }
    const titanStacks = meta?.perks?.titan_reach || 0;
    const rangeBonus = (meta?.swordRangeBonus || 0) + tierDef.reachBonus;
    const lvl = Math.max(1, p.level || 1);
    const growthTier = Math.floor(lvl / 5);
    p.scale = Math.min(2.2, Number((1 + growthTier * 0.16).toFixed(3)));
    const minOrbit = Math.round(30 * p.scale + 16);
    const titanMult = 1 + titanStacks * 0.14;
    const maxRange = Math.round((108 + rangeBonus + Math.max(0, p.scale - 1) * 36) * titanMult);
    p.swordRange = Math.min(
      maxRange,
      Math.max(minOrbit, Math.round((46 + rangeBonus + (p.swordCount || 2) * 0.65 + growthTier * 5) * titanMult))
    );
  }

  _spawnOrb(kind, x, y, value, ttl = 0) {
    if (this.orbs.size >= 320 && kind !== 'sword') return;
    if (this.orbs.size >= 520) return;
    const activeSafeR = Math.max(200, this.safeRadius || ARENA_RADIUS);
    const maxAllowedR = Math.max(110, Math.min(ARENA_RADIUS - 40, activeSafeR - 55));
    let ox = x;
    let oy = y;
    const d = Math.hypot(ox, oy);
    if (d > maxAllowedR) {
      const s = maxAllowedR / d;
      ox *= s;
      oy *= s;
    }
    const id = `lo_${this.nextId++}`;
    this.orbs.set(id, {
      id,
      kind,
      x: ox,
      y: oy,
      value,
      ttl: ttl > 0 ? ttl : 0,
    });
  }

  _scatterSwords(x, y, count, minDist = 65, maxDist = 145, skinId = null) {
    if (count <= 0) return;
    const activeSafeR = Math.max(200, this.safeRadius || ARENA_RADIUS);
    const maxScatterR = Math.max(100, Math.min(ARENA_RADIUS - 45, activeSafeR - 60));
    const baseAng = Math.random() * Math.PI * 2;
    const pts = [];
    for (let i = 0; i < count; i++) {
      const ang = baseAng + (i / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const dist = minDist + Math.random() * (maxDist - minDist);
      let tx = x + Math.cos(ang) * dist;
      let ty = y + Math.sin(ang) * dist;
      const td = Math.hypot(tx, ty);
      if (td > maxScatterR) {
        const s = maxScatterR / td;
        tx *= s;
        ty *= s;
      }
      this._spawnOrb('sword', tx, ty, 1, 12);
      pts.push({ x: Math.round(tx), y: Math.round(ty) });
    }
    if (pts.length > 0) {
      this.fxQueue.push({ t: 'scatter_swords', ox: Math.round(x), oy: Math.round(y), pts, skinId });
    }
  }

  _scatterPlayerSwords(p, meta, enemy, opts = {}) {
    const isStationaryHit = Boolean(opts.stationaryHit);
    const isMutualChip = Boolean(opts.mutualChip);
    if ((p.spawnProtectTimer || 0) > 0 || p.invulnTimer > 0) return;

    p.invulnTimer = isStationaryHit ? 0.18 : 0.16;

    const isDashParry = Boolean(p.isDashing || (meta?.parryWindowTimer || 0) > 0);
    if ((p.shieldTimer || 0) > 0 || (p.shieldCount || 0) > 0 || isDashParry) {
      this.fxQueue.push({ t: 'parry', playerId: p.id, x: Math.round(p.x), y: Math.round(p.y - 16), isDashParry });
      if (enemy) {
        const dx = p.x - enemy.x;
        const dy = p.y - enemy.y;
        const d = Math.hypot(dx, dy) || 1;
        const em = this.enemyMeta.get(enemy.id);
        if (em) {
          const parryPush = isDashParry ? COMBAT_FEEL_TUNING.PARRY_KNOCKBACK * 0.75 : 210;
          em.kbVx -= (dx / d) * parryPush;
          em.kbVy -= (dy / d) * parryPush;
        }
      }
      return;
    }

    const diff = Math.max(1, (enemy?.swordCount || p.swordCount) - p.swordCount + 1);
    const weakPenalty = (meta?.stayTime || 0) >= 4.5 ? 1 : 0;
    const maxDrop = isMutualChip ? 1 : isStationaryHit ? 1 + weakPenalty : Math.min(3, (diff >= 10 ? 2 : 1) + weakPenalty);
    const dropCount = Math.min(p.swordCount, maxDrop);

    if (dropCount > 0) {
      p.swordCount = Math.max(0, p.swordCount - dropCount);
      p.hp = p.swordCount;
      p.maxHp = Math.max(1, p.swordCount);
      this._recalcPlayerScale(p);
      meta.weapons.orbit = p.swordCount;
      p.weaponsCsv = Object.entries(meta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
      this._scatterSwords(p.x, p.y, dropCount, 125 * p.scale, 205 * p.scale, p.skinId || 'default');
      this.fxQueue.push({ t: 'dmg', x: p.x, y: p.y - 14, v: `-${dropCount}⚔`, c: 2 });
    }

    if (enemy && !isMutualChip) {
      const dx = p.x - enemy.x;
      const dy = p.y - enemy.y;
      const d = Math.hypot(dx, dy) || 1;
      const em = this.enemyMeta.get(enemy.id);
      if (!isStationaryHit) {
        meta.kbVx += (dx / d) * 260;
        meta.kbVy += (dy / d) * 260;
        if (em) {
          em.kbVx -= (dx / d) * 280;
          em.kbVy -= (dy / d) * 280;
        }
      } else if (em) {
        em.kbVx -= (dx / d) * 140;
        em.kbVy -= (dy / d) * 140;
      }
    }
    if (!isMutualChip) {
      this.fxQueue.push({ t: 'clash', x: p.x, y: p.y, win: 0 });
    }

    if (p.swordCount <= 0) {
      this._triggerClashDeath(p, enemy || { id: 'monster', kind: 'crimson_knight', swordCount: 1, isBoss: false });
    }
  }

  _collectSword(p, meta) {
    if (p.swordCount < 30) {
      p.swordCount += 1;
      p.hp = p.swordCount;
      p.maxHp = Math.max(1, p.swordCount);
      meta.weapons.orbit = p.swordCount;
      p.weaponsCsv = Object.entries(meta.weapons).map(([k, v]) => `${k}:${v}`).join(',');
    } else {
      p.swordDamage += 3;
    }
    this._recalcPlayerScale(p);
    p.swordDamage += 2;
    p.swordOrbitSpeed = Math.min(9.5, Number((p.swordOrbitSpeed + 0.12).toFixed(2)));
    p.score += 25;
  }

  _collectEnemySword(e) {
    if (e.swordCount < 25) {
      e.swordCount += 1;
      e.hp = e.swordCount;
      e.maxHp = Math.max(e.maxHp, e.swordCount);
      e.swordRange = e.isBoss ? Math.min(96, Math.round(64 + e.swordCount * 0.75)) : Math.min(82, Math.round(46 + e.swordCount * 0.65));
      e.scale = Math.min(1.5, (e.isBoss ? 1.45 : 1) + (e.swordCount - 1) * 0.02);
    }
    e.swordOrbitSpeed = Math.min(8.8, Number((e.swordOrbitSpeed + 0.12).toFixed(2)));
  }

  _getMaxEnemiesForLevel(level) {
    if (level <= 1) return 1;
    if (level === 2) return 2;
    if (level === 3) return 3;
    return Math.min(4, level);
  }

  _stepSpawning(dt, swordOrbsCount, coinOrbsCount = 0, shieldOrbsCount = 0, potionOrbsCount = 0, magnetOrbsCount = 0) {
    const local =
      this.players.get(this.localId) ||
      Array.from(this.players.values()).find((pl) => !pl.isBot && pl.alive) ||
      Array.from(this.players.values()).find((pl) => pl.alive) ||
      Array.from(this.players.values())[0];
    if (!local) return;
    if (this.isDemo) {
      this.swordSpawnTimer -= dt;
      if (this.swordSpawnTimer <= 0) {
        this.swordSpawnTimer = 0.9;
        const maxR = 820;
        const minR = 110;
        if (swordOrbsCount < 45) {
          const toSpawn = Math.min(8, 45 - swordOrbsCount);
          for (let i = 0; i < toSpawn; i++) {
            const ang = Math.random() * Math.PI * 2;
            const r = minR + Math.sqrt(Math.random()) * (maxR - minR);
            this._spawnOrb('sword', Math.cos(ang) * r, Math.sin(ang) * r, 1);
          }
        }
        if (coinOrbsCount < 24) {
          const toSpawnC = Math.min(5, 24 - coinOrbsCount);
          for (let i = 0; i < toSpawnC; i++) {
            const ang = Math.random() * Math.PI * 2;
            const r = minR + Math.sqrt(Math.random()) * (maxR - minR);
            const isLarge = Math.random() < 0.3;
            this._spawnOrb(isLarge ? 'coin_large' : 'coin', Math.cos(ang) * r, Math.sin(ang) * r, isLarge ? 15 : 5);
          }
        }
      }
      this.powerupSpawnTimer -= dt;
      if (this.powerupSpawnTimer <= 0) {
        this.powerupSpawnTimer = 5.5;
        const ang = Math.random() * Math.PI * 2;
        const r = 180 + Math.random() * 500;
        if (shieldOrbsCount < 2) this._spawnOrb('shield', Math.cos(ang) * r, Math.sin(ang) * r, 1);
        else if (potionOrbsCount < 2) this._spawnOrb('speed_potion', Math.cos(ang) * r, Math.sin(ang) * r, 1);
        else if (magnetOrbsCount < 2) this._spawnOrb('magnet', Math.cos(ang) * r, Math.sin(ang) * r, 1);
      }
      // Keep 2 quick AI guard enemies in demo theater for extra liveliness
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.size < 2) {
        this.spawnTimer = 2.4;
        const ang = Math.random() * Math.PI * 2;
        const r = 340 + Math.random() * 340;
        const charSkin = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id;
        this._spawnEnemy(charSkin, Math.cos(ang) * r, Math.sin(ang) * r, false, 1);
      }
      return;
    }

    // Scale threat over elapsed matchTime as well as local level so camping in place grows dangerous
    const timeThreat = 1 + Math.floor(this.matchTime / 20);
    const threatLevel = Math.max(1, local.level || 1, timeThreat);

    const activeSafeR = Math.max(220, this.safeRadius || ARENA_RADIUS);
    const swordOuterR = Math.max(160, Math.min(ARENA_RADIUS - 120, activeSafeR - 95));
    const coinOuterR = Math.max(160, Math.min(ARENA_RADIUS - 140, activeSafeR - 110));
    const buffOuterR = Math.max(150, Math.min(ARENA_RADIUS - 180, activeSafeR - 135));
    const minRingR = Math.min(140, swordOuterR * 0.25);

    this.swordSpawnTimer -= dt;
    if (this.swordSpawnTimer <= 0) {
      this.swordSpawnTimer = 0.85;

      if (swordOrbsCount < 165) {
        const toSpawn = Math.min(10, 165 - swordOrbsCount);
        for (let i = 0; i < toSpawn; i++) {
          const ang = Math.random() * Math.PI * 2;
          const r = minRingR + Math.sqrt(Math.random()) * Math.max(40, swordOuterR - minRingR);
          this._spawnOrb('sword', Math.cos(ang) * r, Math.sin(ang) * r, 1);
        }
      }
      if (coinOrbsCount < 105) {
        const toSpawnCoins = Math.min(6, 105 - coinOrbsCount);
        for (let i = 0; i < toSpawnCoins; i++) {
          const ang = Math.random() * Math.PI * 2;
          const r = minRingR + Math.sqrt(Math.random()) * Math.max(40, coinOuterR - minRingR);
          const isLarge = Math.random() < 0.28;
          this._spawnOrb(isLarge ? 'coin_large' : 'coin', Math.cos(ang) * r, Math.sin(ang) * r, isLarge ? 15 : 5);
        }
      }
    }

    // Keep power-up bottles consistently stocked across the arena (6 shield / 6 speed / 5 magnet)
    this.powerupSpawnTimer -= dt;
    if (this.powerupSpawnTimer <= 0) {
      this.powerupSpawnTimer = 4.5;
      const missing = [];
      if (shieldOrbsCount < 6) missing.push('shield');
      if (potionOrbsCount < 6) missing.push('speed_potion');
      if (magnetOrbsCount < 5) missing.push('magnet');
      if (missing.length > 0) {
        const kind = missing[Math.floor(Math.random() * missing.length)];
        const ang = Math.random() * Math.PI * 2;
        const r = minRingR + Math.sqrt(Math.random()) * Math.max(40, buffOuterR - minRingR);
        this._spawnOrb(kind, Math.cos(ang) * r, Math.sin(ang) * r, 1);
      }
    }

    this.spawnTimer -= dt;
    const maxEnemies = this._getMaxEnemiesForLevel(threatLevel);

    if (this.spawnTimer <= 0 && this.enemies.size < maxEnemies) {
      this.spawnTimer = Math.max(0.45, 2.2 - (threatLevel - 1) * 0.2);
      const burstCount =
        threatLevel <= 1 ? 1 : threatLevel === 2 ? 2 : threatLevel === 3 ? 4 : threatLevel >= 8 ? 4 : 3;

      for (let b = 0; b < burstCount && this.enemies.size < maxEnemies; b++) {
        const pt = this._findQuietEnemySpawnPoint(local, 1150, 2250);
        const charSkin = CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id;
        this._spawnEnemy(charSkin, pt.x, pt.y, false, threatLevel);
      }
    }

    if (threatLevel >= 3 || this.mode === 'boss_rush') {
      this.bossTimer -= dt;
      if (this.bossTimer <= 0) {
        this.bossTimer = Math.max(18, (this.mode === 'boss_rush' ? 20 : 44) - threatLevel * 1.2);
        const bossSkins = ['void_warlord', 'frost_warden', 'pyro_templar'];
        const bKind = bossSkins[this.bossIndex++ % bossSkins.length];
        const pt = this._findQuietEnemySpawnPoint(local, 1250, 2350);
        this._spawnEnemy(bKind, pt.x, pt.y, true, threatLevel);
        this.bossAlert = bKind === 'void_warlord' ? 'Void Blade Champion' : bKind === 'frost_warden' ? 'Frost Blade Sovereign' : 'Molten Warlord';
        this.fxQueue.push({ t: 'boss_spawn', name: this.bossAlert });
      }
    }
  }

  _spawnEnemy(kind, x, y, isBoss, threatLevel = 1) {
    const id = `le_${this.nextId++}`;
    const ws = 1 + (threatLevel - 1) * 0.24;
    const speedMult = 1 + Math.min(0.42, (threatLevel - 1) * 0.035);
    const maxSwords = Math.min(12, 1 + Math.floor((threatLevel - 1) * 0.75));
    const initialSwords = isBoss
      ? Math.max(4, Math.min(18, threatLevel + 2))
      : threatLevel <= 1
      ? 1
      : Math.random() < 0.55
      ? 1 + Math.floor(Math.random() * Math.max(1, Math.floor(maxSwords * 0.5)))
      : 1 + Math.floor(Math.random() * maxSwords);

    const swordSkin = SWORD_SKINS[Math.floor(Math.random() * SWORD_SKINS.length)].id;

    const enemyName = isBoss
      ? kind === 'void_warlord'
        ? 'Void Warlord'
        : kind === 'frost_warden'
        ? 'Frost Warden'
        : 'Molten Warlord'
      : BOT_NAMES[(this.nextId + Math.floor(Math.random() * BOT_NAMES.length)) % BOT_NAMES.length];

    this.enemies.set(id, {
      id,
      name: enemyName,
      kind,
      skinId: swordSkin,
      isBoss,
      isKing: false,
      x,
      y,
      hp: initialSwords,
      maxHp: Math.max(1, initialSwords),
      radius: isBoss ? 36 : 24,
      scale: isBoss ? 1.45 : 1 + (initialSwords - 1) * 0.025,
      swordCount: initialSwords,
      swordOrbitSpeed: 4.2 + Math.min(3.0, initialSwords * 0.14),
      swordRange: isBoss ? Math.min(96, Math.round(64 + initialSwords * 0.75)) : Math.min(82, Math.round(46 + initialSwords * 0.65)),
      shieldCount: 0,
      shieldTimer: 0,
      speedBoostTimer: 0,
      orbitAngle: Math.random() * Math.PI * 2,
      burning: false,
      telegraphTimer: 0,
      telegraphX: 0,
      telegraphY: 0,
      telegraphRadius: 0,
    });
    const baseSpeed = isBoss ? 158 : 185;
    const patrolMaxR = Math.max(180, Math.min(ARENA_RADIUS - 200, (this.safeRadius || ARENA_RADIUS) - 180));
    this.enemyMeta.set(id, {
      speed: Math.round(baseSpeed * speedMult),
      vx: 0,
      vy: 0,
      damage: isBoss ? Math.round(22 * ws) : Math.round(12 * ws),
      burnTimer: 0,
      burnTick: 0,
      burnOwnerId: null,
      attackCooldown: 0,
      kbVx: 0,
      kbVy: 0,
      coinCharge: 0,
      bossAbilityTimer: 4.5,
      anchorX: x,
      anchorY: y,
      stayTime: 0,
      drainTimer: 0,
      patrolX: clamp(x + (Math.random() - 0.5) * 900, -patrolMaxR, patrolMaxR),
      patrolY: clamp(y + (Math.random() - 0.5) * 900, -patrolMaxR, patrolMaxR),
      targetSwordCount: Math.max(initialSwords + 1, Math.min(14, threatLevel + 1)),
      hitCooldowns: new Map(),
    });
  }

  _stepEnemies(dt, alivePlayers, swordOrbs, coinOrbs = []) {
    this.enemies.forEach((e, eid) => {
      const em = this.enemyMeta.get(eid);
      if (!em) return;
      if (em.attackCooldown > 0) em.attackCooldown -= dt;
      if ((e.speedBoostTimer || 0) > 0) e.speedBoostTimer = Math.max(0, e.speedBoostTimer - dt);
      if (em.hitCooldowns) {
        em.hitCooldowns.forEach((cd, key) => {
          if (cd - dt <= 0) em.hitCooldowns.delete(key);
          else em.hitCooldowns.set(key, cd - dt);
        });
      }

      const enemyWeakened = (em.stayTime || 0) >= 4.5;
      e.orbitAngle = (e.orbitAngle + e.swordOrbitSpeed * (enemyWeakened ? 0.35 : 1) * dt) % (Math.PI * 2);

      if (em.burnTimer > 0) {
        em.burnTimer -= dt;
        if (em.burnTimer <= 0) e.burning = false;
      }

      const ePickupR = 58 * e.scale;
      const ePickupRSq = ePickupR * ePickupR;
      let nearSword = null;
      let bestSwordDSq = 420 * 420;
      const ex = e.x;
      const ey = e.y;

      for (let i = swordOrbs.length - 1; i >= 0; i--) {
        const entry = swordOrbs[i];
        const orb = entry.orb;
        const dx = orb.x - ex;
        const dy = orb.y - ey;
        const dSq = dx * dx + dy * dy;
        if (dSq < ePickupRSq) {
          this._collectEnemySword(e);
          this.orbs.delete(entry.id);
          swordOrbs.splice(i, 1);
        } else if (dSq < bestSwordDSq) {
          bestSwordDSq = dSq;
          nearSword = orb;
        }
      }

      let nearCoin = null;
      let bestCoinDSq = 400 * 400;
      for (let i = coinOrbs.length - 1; i >= 0; i--) {
        const entry = coinOrbs[i];
        const orb = entry.orb;
        const dx = orb.x - ex;
        const dy = orb.y - ey;
        const dSq = dx * dx + dy * dy;
        if (dSq < ePickupRSq) {
          em.coinCharge = (em.coinCharge || 0) + (orb.kind === 'coin_large' ? 2 : 1);
          if (em.coinCharge >= 2) {
            em.coinCharge -= 2;
            this._collectEnemySword(e);
          }
          this.orbs.delete(entry.id);
          coinOrbs.splice(i, 1);
        } else {
          const effSq = orb.kind === 'coin_large' ? dSq * 0.5 : dSq;
          if (effSq < bestCoinDSq) {
            bestCoinDSq = effSq;
            nearCoin = orb;
          }
        }
      }

      let nearestThreat = null;
      let bestThreatDSq = 540 * 540;
      let nearestPrey = null;
      let bestPreyDSq = Infinity;
      const detectRangeSq = 1050 * 1050;
      const eSwords = e.swordCount || 1;

      const evaluateFighter = (other, stayTime, canTarget) => {
        if (!canTarget) return;
        const dx = other.x - ex;
        const dy = other.y - ey;
        const dSq = dx * dx + dy * dy;
        const oSwords = other.swordCount || 1;
        const isWeak = stayTime >= 4.5;

        if (!isWeak && (oSwords > eSwords || (eSwords <= 2 && oSwords >= eSwords + 1))) {
          const dangerR = oSwords >= eSwords + 4 ? 540 : 450;
          if (dSq <= dangerR * dangerR && dSq < bestThreatDSq) {
            bestThreatDSq = dSq;
            nearestThreat = other;
          }
          return;
        }

        const canHunt = eSwords > oSwords || isWeak || (eSwords >= 2 && eSwords === oSwords && dSq < 380 * 380);
        if (!canHunt) return;
        const effDSq = isWeak ? dSq * 0.45 : dSq;
        if ((dSq <= detectRangeSq || (isWeak && dSq <= 1450 * 1450)) && effDSq < bestPreyDSq) {
          bestPreyDSq = effDSq;
          nearestPrey = other;
        }
      };

      for (let i = 0; i < alivePlayers.length; i++) {
        const p = alivePlayers[i];
        const pStay = this.playerMeta.get(p.id)?.stayTime || 0;
        evaluateFighter(p, pStay, Boolean(p.alive && p.invulnTimer <= 0.35 && (p.spawnProtectTimer || 0) <= 0));
      }

      this.enemies.forEach((other, otherId) => {
        if (otherId === eid) return;
        const oStay = this.enemyMeta.get(otherId)?.stayTime || 0;
        evaluateFighter(other, oStay, true);
      });

      const nearLoot = nearSword || nearCoin;
      const bestLootDSq = nearSword ? bestSwordDSq : bestCoinDSq;
      const activeSafeLimit = this.isDemo
        ? 850
        : Math.max(180, Math.min(ARENA_RADIUS - 160, (this.safeRadius || ARENA_RADIUS) - 140));
      const shouldEscape = Boolean(nearestThreat);
      const closeDuel = Boolean(!shouldEscape && nearestPrey && bestPreyDSq < 250 * 250 && (eSwords >= 2 || eSwords >= (nearestPrey.swordCount || 1)));
      const shouldSeekLoot =
        !shouldEscape &&
        !closeDuel &&
        nearLoot &&
        (!nearestPrey || eSwords < em.targetSwordCount || (eSwords <= (nearestPrey.swordCount || 1) && bestLootDSq < bestPreyDSq * 0.81));

      let moveTarget = null;
      if (shouldEscape) {
        const td = Math.sqrt(bestThreatDSq) || 1;
        const awayX = (ex - nearestThreat.x) / td;
        const awayY = (ey - nearestThreat.y) / td;
        let escX = awayX;
        let escY = awayY;
        if (nearSword) {
          const ox = nearSword.x - ex;
          const oy = nearSword.y - ey;
          const od = Math.hypot(ox, oy) || 1;
          if ((ox / od) * awayX + (oy / od) * awayY > 0.15) {
            escX = awayX * 0.72 + (ox / od) * 0.28;
            escY = awayY * 0.72 + (oy / od) * 0.28;
          }
        }
        let escTx = ex + escX * 320;
        let escTy = ey + escY * 320;
        const escLen = Math.hypot(escTx, escTy);
        if (escLen > activeSafeLimit) {
          const s = activeSafeLimit / escLen;
          escTx *= s;
          escTy *= s;
        }
        moveTarget = { x: escTx, y: escTy };
      } else {
        moveTarget = shouldSeekLoot ? nearLoot : nearestPrey;
      }

      if (!moveTarget) {
        const pdx = (em.patrolX ?? ex) - ex;
        const pdy = (em.patrolY ?? ey) - ey;
        const patrolOut = Math.hypot(em.patrolX ?? ex, em.patrolY ?? ey) > activeSafeLimit;
        if (pdx * pdx + pdy * pdy < 160 * 160 || em.patrolX == null || patrolOut) {
          const ang = Math.random() * Math.PI * 2;
          const maxDist = Math.max(150, activeSafeLimit - 40);
          const minDist = Math.min(350, maxDist * 0.35);
          const dist = minDist + Math.random() * Math.max(40, maxDist - minDist);
          em.patrolX = Math.cos(ang) * dist;
          em.patrolY = Math.sin(ang) * dist;
        }
        moveTarget = { x: em.patrolX, y: em.patrolY };
      }

      if (moveTarget) {
        const dx = moveTarget.x - ex;
        const dy = moveTarget.y - ey;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const eExtraBlades = Math.max(0, (e.swordCount || 1) - 1);
        const eSizeSlow = Math.max(0.68, 1 / (1 + eExtraBlades * 0.025 + Math.max(0, (e.scale || 1) - 1) * 0.16));
        const ePotionMult = (e.speedBoostTimer || 0) > 0 ? 1.48 : 1;
        let moveX = dx / d;
        let moveY = dy / d;
        // Smooth continuous close-range circle-strafe weaving during duels
        if (!shouldEscape && !shouldSeekLoot && nearestPrey && d < 185 && e.swordCount > 0) {
          const strafePhase = this.matchTime * 2.2 + (eid.charCodeAt(eid.length - 1) || 1);
          const strafeAmt = 0.36 * Math.sin(strafePhase);
          const perpX = -moveY * strafeAmt;
          const perpY = moveX * strafeAmt;
          const len = Math.hypot(moveX + perpX, moveY + perpY) || 1;
          moveX = (moveX + perpX) / len;
          moveY = (moveY + perpY) / len;
        }
        const targetSpeed = em.speed * eSizeSlow * ePotionMult;
        const targetVx = moveX * targetSpeed;
        const targetVy = moveY * targetSpeed;
        const eAccel = 1 - Math.exp(-8.5 * dt);
        em.vx = (em.vx || 0) + (targetVx - (em.vx || 0)) * eAccel;
        em.vy = (em.vy || 0) + (targetVy - (em.vy || 0)) * eAccel;
        e.x += em.vx * dt;
        e.y += em.vy * dt;
      }

      if (Math.abs(em.kbVx) > 1 || Math.abs(em.kbVy) > 1) {
        e.x += em.kbVx * dt;
        e.y += em.kbVy * dt;
        const decay = Math.exp(-10 * dt);
        em.kbVx *= decay;
        em.kbVy *= decay;
      } else {
        em.kbVx = 0;
        em.kbVy = 0;
      }

      const distSqCenter = e.x * e.x + e.y * e.y;
      const maxR = ARENA_RADIUS - 32;
      if (distSqCenter > maxR * maxR) {
        const r = maxR / Math.sqrt(distSqCenter);
        e.x *= r;
        e.y *= r;
      }

      // Anti-camping tracker for enemies (no sword drain)
      const enemyMovedDist = Math.hypot(e.x - (em.anchorX ?? e.x), e.y - (em.anchorY ?? e.y));
      if (enemyMovedDist < 48) {
        em.stayTime = (em.stayTime || 0) + dt;
      } else {
        em.anchorX = e.x;
        em.anchorY = e.y;
        em.stayTime = 0;
        em.drainTimer = 0;
      }

      const eg = this._getEnemySwordGeom(e);
      const eOuter = eg.count > 0 ? eg.tipReach : e.radius;
      for (let i = 0; i < alivePlayers.length; i++) {
        const p = alivePlayers[i];
        if (!p.alive || !this.enemies.has(eid)) continue;
        const pg = this._getPlayerSwordGeom(p);
        const pOuter = pg.count > 0 ? pg.tipReach : 26 * pg.pScale;
        const dx = p.x - e.x;
        const dy = p.y - e.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const minDensity = Math.min(1, Math.min(pg.count, eg.count) / 5);
        const ringKeep = Math.max(38, (pOuter + eOuter) * (pg.count > 0 && eg.count > 0 ? 0.50 + 0.08 * minDensity : 0.64));
        if (dist < ringKeep) {
          const nx = dx / dist;
          const ny = dy / dist;
          const push = Math.min((ringKeep - dist) * 0.34, 8);
          e.x = clamp(e.x - nx * push, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          e.y = clamp(e.y - ny * push, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
        }

        const collisionDist = e.radius * 0.85 + 18 * p.scale;
        if (dist < collisionDist) {
          if ((p.spawnProtectTimer || 0) > 0 || (p.invulnTimer || 0) > 0) continue;
          const pMeta = this.playerMeta.get(p.id);
          if (!pMeta) continue;
          if (!pMeta.isMoving) {
            if (em.attackCooldown <= 0) {
              em.attackCooldown = 0.48;
              this._scatterPlayerSwords(p, pMeta, e, { stationaryHit: true, rawDmg: em.damage });
            }
          } else if (e.swordCount < p.swordCount && !pMeta.hitCooldowns.has(eid)) {
            const mx = Math.round((p.x + e.x) * 0.5);
            const my = Math.round((p.y + e.y) * 0.5);
            this.fxQueue.push({ t: 'sword_clash', x: mx, y: my });
            this._damageEnemy(p, pMeta, e, eid, p.swordDamage, mx, my, (pMeta.weapons.fire || 0) > 0, true);
            pMeta.hitCooldowns.set(eid, 0.18);
          } else if (e.swordCount >= p.swordCount) {
            this._scatterPlayerSwords(p, pMeta, e, { rawDmg: em.damage });
          }
        }
      }
    });

    this._stepEnemyVsEnemyCombat();
  }

  _applyEnemySwordChip(loser, loserId, winner, dropAmount, hx, hy) {
    const drop = Math.min(loser.swordCount, Math.max(1, dropAmount));
    loser.swordCount = Math.max(0, loser.swordCount - drop);
    loser.hp = loser.swordCount;
    this.fxQueue.push({ t: 'dmg', x: Math.round(hx), y: Math.round(hy), v: `-${drop}⚔`, c: 0 });
    if (loser.swordCount <= 0) {
      this._killEnemy(winner, loser, loserId);
      return true;
    }
    loser.swordRange = loser.isBoss ? Math.min(96, Math.round(64 + loser.swordCount * 0.75)) : Math.min(82, Math.round(46 + loser.swordCount * 0.65));
    loser.scale = Math.min(1.5, (loser.isBoss ? 1.45 : 1) + Math.max(0, loser.swordCount - 1) * 0.02);
    this._scatterSwords(loser.x, loser.y, drop, 75, 145, loser.skinId || 'iron_broadsword');
    return false;
  }

  _resolveEnemyVsEnemyHit(eA, emA, eidA, eB, emB, eidB, mx, my, bodyBonusTarget = null) {
    emA.hitCooldowns?.set(eidB, 0.18);
    emB.hitCooldowns?.set(eidA, 0.18);
    this.fxQueue.push({ t: 'sword_clash', x: Math.round(mx), y: Math.round(my) });

    const dx = eB.x - eA.x;
    const dy = eB.y - eA.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d;
    const ny = dy / d;

    if (eA.swordCount === eB.swordCount) {
      emA.kbVx -= nx * 165;
      emA.kbVy -= ny * 165;
      emB.kbVx += nx * 165;
      emB.kbVy += ny * 165;
      if (eA.swordCount > 1 && eB.swordCount > 1) {
        this._applyEnemySwordChip(eA, eidA, eB, 1, mx, my);
        if (this.enemies.has(eidB)) {
          this._applyEnemySwordChip(eB, eidB, eA, 1, mx, my);
        }
      } else {
        this._applyEnemySwordChip(eB, eidB, eA, 1, mx, my);
      }
      return;
    }

    const aWins = eA.swordCount > eB.swordCount;
    const winner = aWins ? eA : eB;
    const winnerId = aWins ? eidA : eidB;
    const winnerMeta = aWins ? emA : emB;
    const loser = aWins ? eB : eA;
    const loserId = aWins ? eidB : eidA;
    const loserMeta = aWins ? emB : emA;
    const dir = aWins ? 1 : -1;

    winnerMeta.kbVx -= nx * dir * 85;
    winnerMeta.kbVy -= ny * dir * 85;
    loserMeta.kbVx += nx * dir * 205;
    loserMeta.kbVy += ny * dir * 205;

    const gap = Math.max(1, winner.swordCount - loser.swordCount);
    const weakBonus = (loserMeta?.stayTime || 0) >= 4.5 ? 1 : 0;
    const bodyBonus = bodyBonusTarget === loserId ? 1 : 0;
    const rawDrop = Math.min(3, (gap >= 8 ? 2 : 1) + (bodyBonus || weakBonus ? 1 : 0));
    const loserDrop = Math.min(loser.swordCount, rawDrop);
    const loserSwordsBefore = loser.swordCount;

    this._applyEnemySwordChip(loser, loserId, winner, loserDrop, mx, my);
    if (gap < 8 && loserSwordsBefore >= 2 && winner.swordCount > 1 && this.enemies.has(winnerId)) {
      this._applyEnemySwordChip(winner, winnerId, loser, 1, mx, my);
    }
  }

  _stepEnemyVsEnemyCombat() {
    const entries = Array.from(this.enemies.entries());
    const n = entries.length;
    if (n < 2) return;

    for (let i = 0; i < n; i++) {
      const [eidA, eA] = entries[i];
      if (!this.enemies.has(eidA)) continue;
      const emA = this.enemyMeta.get(eidA);
      if (!emA) continue;

      const egA = this._getEnemySwordGeom(eA);
      const outerA = egA.count > 0 ? egA.tipReach : eA.radius;
      const stepA = egA.count > 0 ? (Math.PI * 2) / egA.count : 0;
      const angA0 = eA.orbitAngle || 0;
      const tipXA = new Array(egA.count);
      const tipYA = new Array(egA.count);
      const midXA = new Array(egA.count);
      const midYA = new Array(egA.count);
      for (let k = 0; k < egA.count; k++) {
        const ang = angA0 + k * stepA;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        tipXA[k] = eA.x + c * egA.tipReach;
        tipYA[k] = eA.y + s * egA.tipReach;
        midXA[k] = eA.x + c * egA.midReach;
        midYA[k] = eA.y + s * egA.midReach;
      }

      for (let j = i + 1; j < n; j++) {
        const [eidB, eB] = entries[j];
        if (!this.enemies.has(eidA) || !this.enemies.has(eidB)) continue;
        const emB = this.enemyMeta.get(eidB);
        if (!emB) continue;

        const dx = eB.x - eA.x;
        const dy = eB.y - eA.y;
        const centerDist = Math.hypot(dx, dy) || 0.001;
        const egB = this._getEnemySwordGeom(eB);
        const outerB = egB.count > 0 ? egB.tipReach : eB.radius;

        const minDensity = Math.min(1, Math.min(egA.count, egB.count) / 5);
        const ringRatio = egA.count > 0 && egB.count > 0 ? 0.50 + 0.08 * minDensity : 0.64;
        const outerKeep = Math.max(38, (outerA + outerB) * ringRatio);

        if (centerDist < outerKeep) {
          const nx = dx / centerDist;
          const ny = dy / centerDist;
          const push = Math.min((outerKeep - centerDist) * 0.34, 8);
          const shareA = egA.count > egB.count ? 0.22 : egA.count < egB.count ? 0.78 : 0.5;
          const shareB = 1 - shareA;
          eA.x = clamp(eA.x - nx * push * shareA, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          eA.y = clamp(eA.y - ny * push * shareA, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          eB.x = clamp(eB.x + nx * push * shareB, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
          eB.y = clamp(eB.y + ny * push * shareB, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
        }

        const maxReach = outerA + outerB + 18;
        if (centerDist > maxReach) continue;

        const onCooldown = emA.hitCooldowns?.has(eidB) || emB.hitCooldowns?.has(eidA);
        const stepB = egB.count > 0 ? (Math.PI * 2) / egB.count : 0;
        const angB0 = eB.orbitAngle || 0;
        const bladeClashR = 7.5 * egA.eScale + 7.5 * egB.eScale;
        const bladeClashRSq = bladeClashR * bladeClashR;
        const bodyRA = 11 * egA.eScale + eB.radius * 0.8;
        const bodyRASq = bodyRA * bodyRA;
        const bodyRB = 11 * egB.eScale + eA.radius * 0.8;
        const bodyRBSq = bodyRB * bodyRB;

        let collided = false;
        for (let ka = 0; ka < egA.count && !collided; ka++) {
          const axTip = tipXA[ka];
          const ayTip = tipYA[ka];
          const axMid = midXA[ka];
          const ayMid = midYA[ka];

          for (let kb = 0; kb < egB.count; kb++) {
            const bAng = angB0 + kb * stepB;
            const bc = Math.cos(bAng);
            const bs = Math.sin(bAng);
            const bxTip = eB.x + bc * egB.tipReach;
            const byTip = eB.y + bs * egB.tipReach;
            const bxMid = eB.x + bc * egB.midReach;
            const byMid = eB.y + bs * egB.midReach;

            const dTT = (bxTip - axTip) ** 2 + (byTip - ayTip) ** 2;
            const dTM = (bxMid - axTip) ** 2 + (byMid - ayTip) ** 2;
            const dMT = (bxTip - axMid) ** 2 + (byTip - ayMid) ** 2;
            const bestDSq = Math.min(dTT, dTM, dMT);

            if (bestDSq < bladeClashRSq) {
              const curDx = eB.x - eA.x;
              const curDy = eB.y - eA.y;
              const curDist = Math.hypot(curDx, curDy) || 0.001;
              const nx = curDx / curDist;
              const ny = curDy / curDist;
              const overlap = Math.min(11, Math.max(3, bladeClashR - Math.sqrt(bestDSq) + 1.5));
              const shareA = egA.count > egB.count ? 0.22 : egA.count < egB.count ? 0.78 : 0.5;
              const shareB = 1 - shareA;
              eA.x = clamp(eA.x - nx * overlap * shareA, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
              eA.y = clamp(eA.y - ny * overlap * shareA, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
              eB.x = clamp(eB.x + nx * overlap * shareB, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);
              eB.y = clamp(eB.y + ny * overlap * shareB, -ARENA_RADIUS + 32, ARENA_RADIUS - 32);

              if (!onCooldown) {
                const cx = dTT <= dTM && dTT <= dMT ? (axTip + bxTip) * 0.5 : dTM <= dMT ? (axTip + bxMid) * 0.5 : (axMid + bxTip) * 0.5;
                const cy = dTT <= dTM && dTT <= dMT ? (ayTip + byTip) * 0.5 : dTM <= dMT ? (ayTip + byMid) * 0.5 : (ayMid + byTip) * 0.5;
                this._resolveEnemyVsEnemyHit(eA, emA, eidA, eB, emB, eidB, cx, cy, null);
              }
              collided = true;
              break;
            }
          }

          if (!collided && !onCooldown) {
            const dTipB = (eB.x - axTip) ** 2 + (eB.y - ayTip) ** 2;
            const dMidB = (eB.x - axMid) ** 2 + (eB.y - ayMid) ** 2;
            if (Math.min(dTipB, dMidB) < bodyRASq) {
              const hx = dTipB <= dMidB ? axTip : axMid;
              const hy = dTipB <= dMidB ? ayTip : ayMid;
              this._resolveEnemyVsEnemyHit(eA, emA, eidA, eB, emB, eidB, hx, hy, eidB);
              collided = true;
            }
          }
        }

        if (!collided && !onCooldown && this.enemies.has(eidA) && this.enemies.has(eidB)) {
          for (let kb = 0; kb < egB.count && !collided; kb++) {
            const bAng = angB0 + kb * stepB;
            const bxTip = eB.x + Math.cos(bAng) * egB.tipReach;
            const byTip = eB.y + Math.sin(bAng) * egB.tipReach;
            const bxMid = eB.x + Math.cos(bAng) * egB.midReach;
            const byMid = eB.y + Math.sin(bAng) * egB.midReach;
            const dTipA = (eA.x - bxTip) ** 2 + (eA.y - byTip) ** 2;
            const dMidA = (eA.x - bxMid) ** 2 + (eA.y - byMid) ** 2;
            if (Math.min(dTipA, dMidA) < bodyRBSq) {
              const hx = dTipA <= dMidA ? bxTip : bxMid;
              const hy = dTipA <= dMidA ? byTip : byMid;
              this._resolveEnemyVsEnemyHit(eA, emA, eidA, eB, emB, eidB, hx, hy, eidA);
              collided = true;
            }
          }
        }

        if (!collided && !onCooldown && this.enemies.has(eidA) && this.enemies.has(eidB)) {
          const bodyOverlapDist = eA.radius * 0.85 + eB.radius * 0.85;
          if (centerDist < bodyOverlapDist) {
            const mx = (eA.x + eB.x) * 0.5;
            const my = (eA.y + eB.y) * 0.5;
            const weakerId = eA.swordCount >= eB.swordCount ? eidB : eidA;
            this._resolveEnemyVsEnemyHit(eA, emA, eidA, eB, emB, eidB, mx, my, weakerId);
          }
        }
      }
    }
  }

  _triggerClashDeath(p, enemy) {
    const wasKing = Boolean(p.isKing);
    p.hp = 0;
    p.swordCount = 0;
    p.alive = false;
    this._uncrownPlayer(p);
    if (wasKing) {
      this.nextKingTime = Math.min(this.nextKingTime, this.matchTime + 6);
    }
    p.respawnTimer = 4.0;
    this.fxQueue.push({ t: 'clash', x: p.x, y: p.y, win: 0 });
    this.fxQueue.push({
      t: 'player_death',
      x: p.x,
      y: p.y,
      isLocal: p.id === this.localId,
      victimId: p.id,
      killerId: enemy?.id || '',
      taunt: enemy?.isBoss ? 'Bow to the Boss!' : `Outbladed by ⚔${enemy?.swordCount || 1}!`,
    });

    if (!p.isBot && !this.isDemo) {
      const charInfo = CHARACTERS.find((c) => c.id === enemy.kind) || CHARACTERS[0];
      const clashPayload = {
        killerId: enemy.id,
        killerName: enemy.name || (enemy.isBoss ? `${charInfo.name} Champion` : charInfo.name),
        killerCharacterId: enemy.kind,
        killerSkinId: enemy.skinId || 'molten_edge',
        deathMessage: `0 Swords Left! Outbladed by ⚔${enemy.swordCount || 1}.`,
        survivalTime: Math.floor(this.matchTime),
        kills: p.kills,
        bossKills: p.bossKills,
        pvpKills: p.pvpKills,
        score: p.score,
        coins: p.coins,
        canRespawn: Math.max(0, MATCH_DURATION_SECONDS - this.matchTime) > FINAL_SHOWDOWN_REMAINING_SECONDS,
      };
      this.onAnyKilled?.(p.id, clashPayload);
      if (p.id === this.localId) {
        if (!clashPayload.canRespawn) {
          const aliveNow = Array.from(this.players.values()).filter((pl) => pl.alive);
          this._concludeMatch(aliveNow);
        } else {
          this.onKilled?.(clashPayload);
        }
      }
    }
  }

  _concludeMatch(alivePlayers = []) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';

    const candidates = alivePlayers.length > 0 ? alivePlayers : Array.from(this.players.values());
    let winner = null;
    let bestWeight = -Infinity;
    for (const cand of candidates) {
      const w = (cand.swordCount || 0) * 1000 + (cand.level || 1) * 500 + (cand.kills || 0) * 200 + (cand.score || 0);
      if (w > bestWeight) {
        bestWeight = w;
        winner = cand;
      }
    }

    const standings = Array.from(this.players.values())
      .map((pl) => ({
        id: pl.id,
        name: pl.name || 'Warrior',
        kills: pl.kills || 0,
        score: pl.score || 0,
        coins: pl.coins || 0,
        alive: Boolean(pl.alive),
        isBot: Boolean(pl.isBot),
        characterId: pl.characterId || 'crimson_knight',
      }))
      .sort((a, b) => {
        if (winner && a.id === winner.id) return -1;
        if (winner && b.id === winner.id) return 1;
        return Number(b.alive) - Number(a.alive) || b.score - a.score || b.kills - a.kills;
      });

    const lp = this.players.get(this.localId);
    const reason = alivePlayers.length <= 1 ? 'last_survivor' : 'time_limit';
    const baseSummary = {
      matchTime: this.matchTime,
      winnerId: winner?.id || '',
      winnerName: winner?.name || 'Blade Champion',
      winnerCharacterId: winner?.characterId || 'crimson_knight',
      standings,
      reason,
      survivalTime: Math.floor(this.matchTime),
    };

    this.onAnyMatchEnded?.(baseSummary);
    this.onMatchEnded?.({
      ...baseSummary,
      isVictory: Boolean(winner && winner.id === this.localId),
      score: lp?.score || 0,
      kills: lp?.kills || 0,
      bossKills: lp?.bossKills || 0,
      pvpKills: lp?.pvpKills || 0,
      coins: lp?.coins || 0,
    });
  }

  exportNetState({ includeOrbs = true } = {}) {
    const players = [];
    this.players.forEach((p) => {
      players.push({
        id: p.id,
        name: p.name,
        isBot: Boolean(p.isBot),
        isHost: Boolean(p.isHost),
        isKing: Boolean(p.isKing),
        characterId: p.characterId,
        colorTheme: p.colorTheme || '',
        skinId: p.skinId || 'molten_edge',
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round((p.vx || 0) * 10) / 10,
        vy: Math.round((p.vy || 0) * 10) / 10,
        moveSpeed: Math.round(p.moveSpeed || 240),
        hp: p.hp || 0,
        maxHp: p.maxHp || 1,
        level: p.level || 1,
        accountLevel: Math.max(1, Math.min(200, Math.floor(Number(p.accountLevel) || 1))),
        xp: Math.round(p.xp || 0),
        xpToNext: Math.round(p.xpToNext || 38),
        score: Math.round(p.score || 0),
        kills: p.kills || 0,
        bossKills: p.bossKills || 0,
        pvpKills: p.pvpKills || 0,
        coins: p.coins || 0,
        alive: Boolean(p.alive),
        scale: Math.round((p.scale || 1) * 1000) / 1000,
        swordCount: p.swordCount || 0,
        swordOrbitSpeed: Math.round((p.swordOrbitSpeed || 4.4) * 100) / 100,
        swordRange: Math.round(p.swordRange || 46),
        swordSizeMult: Math.round((p.swordSizeMult || 1) * 100) / 100,
        swordDamage: Math.round(p.swordDamage || 24),
        shieldCount: p.shieldCount || 0,
        shieldTimer: Math.round((p.shieldTimer || 0) * 10) / 10,
        orbitAngle: Math.round((p.orbitAngle || 0) * 100) / 100,
        weaponsCsv: p.weaponsCsv || '',
        evolutionsCsv: p.evolutionsCsv || '',
        invulnTimer: Math.round((p.invulnTimer || 0) * 10) / 10,
        spawnProtectTimer: Math.round((p.spawnProtectTimer || 0) * 10) / 10,
        respawnTimer: Math.round((p.respawnTimer || 0) * 10) / 10,
        nitro: Math.round(p.nitro ?? 100),
        boosting: Boolean(p.boosting),
        speedBoostTimer: Math.round((p.speedBoostTimer || 0) * 10) / 10,
        magnetTimer: Math.round((p.magnetTimer || 0) * 10) / 10,
        outsideZoneTimer: Math.round((p.outsideZoneTimer || 0) * 10) / 10,
      });
    });

    const enemies = [];
    this.enemies.forEach((e) => {
      enemies.push({
        id: e.id,
        name: e.name,
        kind: e.kind,
        skinId: e.skinId || 'iron_broadsword',
        isBoss: Boolean(e.isBoss),
        isKing: Boolean(e.isKing),
        x: Math.round(e.x * 10) / 10,
        y: Math.round(e.y * 10) / 10,
        hp: e.hp || 0,
        maxHp: e.maxHp || 1,
        radius: e.radius || 24,
        scale: Math.round((e.scale || 1) * 1000) / 1000,
        swordCount: e.swordCount || 0,
        swordOrbitSpeed: Math.round((e.swordOrbitSpeed || 4.2) * 100) / 100,
        swordRange: Math.round(e.swordRange || 48),
        shieldCount: e.shieldCount || 0,
        shieldTimer: Math.round((e.shieldTimer || 0) * 10) / 10,
        speedBoostTimer: Math.round((e.speedBoostTimer || 0) * 10) / 10,
        orbitAngle: Math.round((e.orbitAngle || 0) * 100) / 100,
        burning: Boolean(e.burning),
        telegraphTimer: Math.round((e.telegraphTimer || 0) * 10) / 10,
        telegraphX: Math.round(e.telegraphX || 0),
        telegraphY: Math.round(e.telegraphY || 0),
        telegraphRadius: Math.round(e.telegraphRadius || 0),
      });
    });

    const projectiles = [];
    this.projectiles.forEach((pr) => {
      projectiles.push({
        id: pr.id,
        ownerId: pr.ownerId,
        kind: pr.kind,
        x: Math.round(pr.x * 10) / 10,
        y: Math.round(pr.y * 10) / 10,
        vx: Math.round(pr.vx || 0),
        vy: Math.round(pr.vy || 0),
        angle: Math.round((pr.angle || 0) * 100) / 100,
        radius: pr.radius || 14,
      });
    });

    const out = {
      roomCode: this.roomCode || '',
      mode: this.mode,
      mapId: this.mapId,
      phase: this.phase,
      matchTime: Math.round(this.matchTime * 10) / 10,
      wave: this.wave || 1,
      maxPlayers: this.maxPlayers || 10,
      isPrivate: Boolean(this.isPrivate),
      hostId: this.hostId || '',
      bossAlert: this.bossAlert || '',
      safeRadius: Math.round(this.safeRadius || ARENA_RADIUS),
      players,
      enemies,
      projectiles,
    };

    if (includeOrbs) {
      const orbs = [];
      this.orbs.forEach((o) => {
        orbs.push({
          id: o.id,
          kind: o.kind,
          x: Math.round(o.x),
          y: Math.round(o.y),
          value: o.value || 1,
          ttl: Math.round((o.ttl || 0) * 10) / 10,
        });
      });
      out.orbs = orbs;
    }

    return out;
  }

  static importNetState(snap, localPlayerId, callbacks = {}) {
    const sim = new LocalSimulation({
      mode: snap?.mode || 'battle_arena',
      mapId: snap?.mapId || 'deep_moss',
      localId: localPlayerId,
      isNetworkHost: true,
      roomCode: snap?.roomCode || '',
      maxPlayers: snap?.maxPlayers || 10,
      isPrivate: Boolean(snap?.isPrivate),
      hostId: localPlayerId,
      skipInitialWorld: true,
      ...callbacks,
    });
    sim.phase = snap?.phase || 'playing';
    sim.matchTime = Number(snap?.matchTime) || 0;
    sim.wave = Number(snap?.wave) || 1;
    sim.bossAlert = snap?.bossAlert || '';
    sim.safeRadius = Number(snap?.safeRadius) || ARENA_RADIUS;

    let maxNumId = 1;
    const trackNumericId = (idStr) => {
      const m = String(idStr || '').match(/(\d+)$/);
      if (m) maxNumId = Math.max(maxNumId, Number(m[1]) + 1);
    };

    const hydratePlayers = (list) => {
      if (!list) return;
      const entries = list instanceof Map ? Array.from(list.values()) : Array.isArray(list) ? list : [];
      entries.forEach((p) => {
        const clone = { ...p, isHost: p.id === localPlayerId };
        sim.players.set(p.id, clone);
        sim.playerMeta.set(p.id, {
          speed: clone.moveSpeed || 240,
          critChance: 0.1,
          swordRangeBonus: 0,
          shopUpgrades: {},
          weapons: { orbit: clone.swordCount || 2 },
          evolutions: new Set((clone.evolutionsCsv || '').split(',').filter(Boolean)),
          deathMessage: DEFAULT_DEATH_MESSAGE,
          publicKillAnnounce: false,
          hitCooldowns: new Map(),
          attackTimers: { shadow: 0 },
          isMoving: false,
          dirX: 0,
          dirY: 0,
          targetDirX: 0,
          targetDirY: 0,
          kbVx: 0,
          kbVy: 0,
          idleTime: 0,
          anchorX: clone.x,
          anchorY: clone.y,
          stayTime: 0,
          drainTimer: 0,
          lastX: clone.x,
          lastY: clone.y,
          growthTimer: 2 + Math.random() * 2,
          nitroCooldown: 0,
          comboCount: 0,
          comboTimer: 0,
          botThinkTimer: Math.random() * 0.14,
          pendingChoices: [],
          botSeed: Math.random() * 50 + 1,
        });
      });
    };

    const hydrateEnemies = (list) => {
      if (!list) return;
      const entries = list instanceof Map ? Array.from(list.values()) : Array.isArray(list) ? list : [];
      entries.forEach((e) => {
        trackNumericId(e.id);
        const clone = { ...e };
        sim.enemies.set(e.id, clone);
        sim.enemyMeta.set(e.id, {
          speed: clone.isBoss ? 165 : 190,
          vx: 0,
          vy: 0,
          damage: clone.isBoss ? 24 : 12,
          burnTimer: 0,
          burnTick: 0,
          burnOwnerId: null,
          attackCooldown: 0,
          kbVx: 0,
          kbVy: 0,
          coinCharge: 0,
          bossAbilityTimer: 4.5,
          anchorX: clone.x,
          anchorY: clone.y,
          stayTime: 0,
          drainTimer: 0,
          patrolX: clone.x,
          patrolY: clone.y,
          targetSwordCount: Math.max(clone.swordCount || 2, 4),
          hitCooldowns: new Map(),
        });
      });
    };

    const hydrateOrbs = (list) => {
      if (!list) return;
      const entries = list instanceof Map ? Array.from(list.values()) : Array.isArray(list) ? list : [];
      entries.forEach((o) => {
        trackNumericId(o.id);
        sim.orbs.set(o.id, { ...o });
      });
    };

    const hydrateProjectiles = (list) => {
      if (!list) return;
      const entries = list instanceof Map ? Array.from(list.values()) : Array.isArray(list) ? list : [];
      entries.forEach((pr) => {
        trackNumericId(pr.id);
        sim.projectiles.set(pr.id, { ...pr });
        sim.projMeta.set(pr.id, { damage: 20, pierce: 1, ttl: 1.5, maxTtl: 1.5, hitSet: new Set() });
      });
    };

    hydratePlayers(snap?.players);
    hydrateEnemies(snap?.enemies);
    hydrateOrbs(snap?.orbs);
    hydrateProjectiles(snap?.projectiles);
    sim.nextId = maxNumId + 1;
    return sim;
  }
}
