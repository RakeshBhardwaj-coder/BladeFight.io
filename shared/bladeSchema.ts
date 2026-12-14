import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Flat primitive input schema exchanged via Colyseus v0.18 `room.input()` & `this.defineInput()`.
 */
export const PlayerInput = schema(
  {
    dx: t.float32().default(0),
    dy: t.float32().default(0),
    boost: t.boolean().default(false),
    dash: t.boolean().default(false),
    attack: t.boolean().default(false),
    block: t.boolean().default(false),
    aimAngle: t.float32().default(0),
  },
  'PlayerInput'
);
export type PlayerInputType = SchemaType<typeof PlayerInput>;

export const PlayerState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    yaw: t.float32().default(0),
    orbitAngle: t.float32().default(0),
    nitro: t.float32().default(100),
    boosting: t.boolean().default(false),
    isDashing: t.boolean().default(false),
    dashTimer: t.float32().default(0),
    dashCooldown: t.float32().default(0),
    dashBufferTimer: t.float32().default(0),
    slashTimer: t.float32().default(0),
    slashCooldown: t.float32().default(0),
    slashBufferTimer: t.float32().default(0),
    blockTimer: t.float32().default(0),
    animState: t.uint8().default(0),

    name: t.string().default('Warrior'),
    characterId: t.string().default('crimson_knight'),
    colorTheme: t.string().default('crimson'),
    skinId: t.string().default('molten_edge'),
    weaponsCsv: t.string().default('orbit:2'),
    evolutionsCsv: t.string().default(''),

    alive: t.boolean().default(true),
    isKing: t.boolean().default(false),
    isBot: t.boolean().default(false),
    isHost: t.boolean().default(false),

    swordCount: t.uint16().default(2),
    hp: t.uint16().default(2),
    maxHp: t.uint16().default(2),
    level: t.uint16().default(1),
    accountLevel: t.uint16().default(1),
    xp: t.uint32().default(0),
    xpToNext: t.uint32().default(100),
    score: t.uint32().default(0),
    kills: t.uint16().default(0),
    bossKills: t.uint16().default(0),
    pvpKills: t.uint16().default(0),
    coins: t.uint32().default(0),

    respawnTimer: t.float32().default(0),
    invulnTimer: t.float32().default(2),
    spawnProtectTimer: t.float32().default(2),
    outsideZoneTimer: t.float32().default(0),
    shieldCount: t.uint8().default(0),
    shieldTimer: t.float32().default(0),
    speedBoostTimer: t.float32().default(0),

    scale: t.float32().default(1),
    moveSpeed: t.float32().default(500),
    swordRange: t.float32().default(46),
    swordOrbitSpeed: t.float32().default(4.4),
    swordSizeMult: t.float32().default(1),
    swordDamage: t.uint16().default(24),
    magnetTimer: t.float32().default(0),
  },
  'PlayerState'
);
export type PlayerStateType = SchemaType<typeof PlayerState>;

export const EnemyState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    scale: t.float32().default(1),
    swordCount: t.uint16().default(2),
    hp: t.uint16().default(2),
    maxHp: t.uint16().default(2),
    swordRange: t.float32().default(48),
    swordOrbitSpeed: t.float32().default(4.2),
    orbitAngle: t.float32().default(0),
    skinId: t.string().default('molten_edge'),
    name: t.string().default('Guard'),
    characterId: t.string().default('crimson_knight'),
    isBoss: t.boolean().default(false),
    isKing: t.boolean().default(false),
    burning: t.boolean().default(false),
  },
  'EnemyState'
);
export type EnemyStateType = SchemaType<typeof EnemyState>;

export const OrbState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    kind: t.string().default('coin'),
    value: t.uint16().default(10),
  },
  'OrbState'
);
export type OrbStateType = SchemaType<typeof OrbState>;

export const ProjectileState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    angle: t.float32().default(0),
    kind: t.string().default('throwing'),
  },
  'ProjectileState'
);
export type ProjectileStateType = SchemaType<typeof ProjectileState>;

export const BladeRoomState = schema(
  {
    roomCode: t.string().default(''),
    mapId: t.string().default('deep_moss'),
    mode: t.string().default('battle_arena'),
    phase: t.string().default('playing'),
    isPrivate: t.boolean().default(false),
    hostId: t.string().default(''),
    maxPlayers: t.uint8().default(10),
    matchTime: t.float32().default(0),
    safeRadius: t.float32().default(4200),
    wave: t.uint16().default(1),
    bossAlert: t.string().default(''),
    players: t.map(PlayerState),
    enemies: t.map(EnemyState),
    orbs: t.map(OrbState),
    projectiles: t.map(ProjectileState),
  },
  'BladeRoomState'
);
export type BladeRoomStateType = SchemaType<typeof BladeRoomState>;

/**
 * Scalar fields mirrored by Colyseus v0.18 `predict.reconciler()` for zero-rubberband local prediction.
 */
export const RECONCILER_PLAYER_FIELDS = [
  'x',
  'y',
  'vx',
  'vy',
  'yaw',
  'orbitAngle',
  'nitro',
  'boosting',
  'isDashing',
  'dashTimer',
  'dashCooldown',
  'dashBufferTimer',
  'slashTimer',
  'slashCooldown',
  'slashBufferTimer',
  'blockTimer',
  'animState',
  'moveSpeed',
  'swordOrbitSpeed',
  'speedBoostTimer',
  'scale',
  'alive',
] as const;
