// Shared deterministic movement, dash, slash, clash, and collision physics
// Imported identically by BOTH the Colyseus v0.18 server and the React/Phaser client.

import { COMBAT_FEEL_TUNING, MOVEMENT_TUNING } from './retentionConfig.ts';

export const SHARED_ARENA_RADIUS = 4200;
export const SHARED_TWO_PI = Math.PI * 2;
export const SHARED_TICK_RATE = 60;
export const SHARED_FIXED_DT = 1 / SHARED_TICK_RATE;

export const BLADE_PHYSICS = {
  BASE_SPEED: MOVEMENT_TUNING.BASE_SPEED,
  NITRO_SPEED_MULT: MOVEMENT_TUNING.NITRO_MULTIPLIER,
  POTION_SPEED_MULT: MOVEMENT_TUNING.POTION_SPEED_MULT,
  DASH_SPEED_MULT: MOVEMENT_TUNING.DASH_SPEED_MULT,
  DASH_DURATION: MOVEMENT_TUNING.DASH_DURATION_SEC,
  DASH_COOLDOWN: MOVEMENT_TUNING.DASH_COOLDOWN_SEC,
  SLASH_DURATION: 0.22,
  SLASH_COOLDOWN: 0.36,
  SLASH_SPIN_MULT: 2.15,
  BLOCK_DURATION: 0.28,
  BLOCK_SPEED_MULT: 0.62,
  INPUT_BUFFER_SEC: 0.1, // 100ms input buffer for dash & slash
  CLASH_WINDOW_SEC: COMBAT_FEEL_TUNING.CLASH_WINDOW_SEC, // 120ms blade clash window
  CLASH_KNOCKBACK: COMBAT_FEEL_TUNING.CLASH_KNOCKBACK,
  HIT_KNOCKBACK: COMBAT_FEEL_TUNING.HIT_KNOCKBACK,
  ACCEL_RATE: MOVEMENT_TUNING.ACCEL_RATE,
  DRIFT_TURN_GRIP: MOVEMENT_TUNING.DRIFT_TURN_GRIP,
  NITRO_DRIFT_GRIP: MOVEMENT_TUNING.NITRO_DRIFT_GRIP,
  DECEL_FRICTION: MOVEMENT_TUNING.DECEL_FRICTION,
  NITRO_DRAIN_PER_SEC: MOVEMENT_TUNING.NITRO_DRAIN_PER_SEC,
  NITRO_REGEN_PER_SEC: MOVEMENT_TUNING.NITRO_REGEN_PER_SEC,
  BOUNDARY_MARGIN: 36,
  PLAYER_BASE_RADIUS: 34,
} as const;

export interface BladeInputCommand {
  dx: number;
  dy: number;
  boost: boolean;
  dash: boolean;
  attack: boolean;
  block: boolean;
  aimAngle: number;
}

export interface BladePhysicsState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  yaw: number;
  orbitAngle: number;
  moveSpeed: number;
  swordOrbitSpeed: number;
  nitro: number;
  boosting: boolean;
  isDashing: boolean;
  dashTimer: number;
  dashCooldown: number;
  dashBufferTimer: number;
  slashTimer: number;
  slashCooldown: number;
  slashBufferTimer: number;
  blockTimer: number;
  speedBoostTimer: number;
  scale: number;
  alive: boolean;
  animState: number; // 0=idle, 1=move, 2=nitro, 3=dash, 4=slash, 5=block
}

export interface ArenaPhysicsConfig {
  arenaRadius?: number;
  obstacles?: ReadonlyArray<{ x: number; y: number; r: number }>;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function f32(v: number): number {
  return Math.fround(v);
}

/**
 * Deterministic fixed-step movement & action integrator.
 * Executed identically on the client (Colyseus v0.18 Reconciler) and server (BladeRoom setFixedTimestep).
 */
export function applyBladeMovement(
  state: BladePhysicsState,
  cmd: BladeInputCommand,
  mapCfg: ArenaPhysicsConfig | null | undefined,
  dt: number
): void {
  if (!state.alive) {
    state.vx = 0;
    state.vy = 0;
    state.boosting = false;
    state.isDashing = false;
    state.animState = 0;
    return;
  }

  const safeDt = clamp(Number.isFinite(dt) ? dt : SHARED_FIXED_DT, 0.001, 0.05);

  // 1. Normalize input vector (handles diagonal movement + anti-cheat magnitude clamp)
  const rawDx = Number.isFinite(cmd.dx) ? clamp(cmd.dx, -1, 1) : 0;
  const rawDy = Number.isFinite(cmd.dy) ? clamp(cmd.dy, -1, 1) : 0;
  const len = Math.hypot(rawDx, rawDy);
  const ndx = len > 0.01 ? (len > 1 ? rawDx / len : rawDx) : 0;
  const ndy = len > 0.01 ? (len > 1 ? rawDy / len : rawDy) : 0;
  const isMovingInput = len > 0.02;

  if (isMovingInput) {
    state.yaw = f32(Math.atan2(ndy, ndx));
  } else if (Number.isFinite(cmd.aimAngle) && cmd.aimAngle !== 0) {
    state.yaw = f32(cmd.aimAngle);
  }

  // 2. Cooldowns & 100ms Input Buffering
  if (state.dashCooldown > 0) state.dashCooldown = f32(Math.max(0, state.dashCooldown - safeDt));
  if (state.dashTimer > 0) state.dashTimer = f32(Math.max(0, state.dashTimer - safeDt));
  if (state.slashCooldown > 0) state.slashCooldown = f32(Math.max(0, state.slashCooldown - safeDt));
  if (state.slashTimer > 0) state.slashTimer = f32(Math.max(0, state.slashTimer - safeDt));
  if (state.blockTimer > 0) state.blockTimer = f32(Math.max(0, state.blockTimer - safeDt));

  if (cmd.dash) {
    state.dashBufferTimer = f32(BLADE_PHYSICS.INPUT_BUFFER_SEC);
  } else if (state.dashBufferTimer > 0) {
    state.dashBufferTimer = f32(Math.max(0, state.dashBufferTimer - safeDt));
  }

  if (cmd.attack) {
    state.slashBufferTimer = f32(BLADE_PHYSICS.INPUT_BUFFER_SEC);
  } else if (state.slashBufferTimer > 0) {
    state.slashBufferTimer = f32(Math.max(0, state.slashBufferTimer - safeDt));
  }

  // Trigger buffered Dash
  if (state.dashBufferTimer > 0 && state.dashCooldown <= 0 && state.dashTimer <= 0) {
    state.dashTimer = f32(BLADE_PHYSICS.DASH_DURATION);
    state.dashCooldown = f32(BLADE_PHYSICS.DASH_COOLDOWN);
    state.dashBufferTimer = 0;
    state.isDashing = true;
    const dirX = isMovingInput ? ndx : Math.cos(state.yaw || 0);
    const dirY = isMovingInput ? ndy : Math.sin(state.yaw || 0);
    const dashSpd = (state.moveSpeed || BLADE_PHYSICS.BASE_SPEED) * BLADE_PHYSICS.DASH_SPEED_MULT;
    state.vx = f32(dirX * dashSpd);
    state.vy = f32(dirY * dashSpd);
  } else if (state.dashTimer <= 0) {
    state.isDashing = false;
  }

  // Trigger buffered Slash burst
  if (state.slashBufferTimer > 0 && state.slashCooldown <= 0 && state.slashTimer <= 0) {
    state.slashTimer = f32(BLADE_PHYSICS.SLASH_DURATION);
    state.slashCooldown = f32(BLADE_PHYSICS.SLASH_COOLDOWN);
    state.slashBufferTimer = 0;
  }

  // Trigger Block / Parry stance
  if (cmd.block && !state.isDashing && state.slashTimer <= 0) {
    state.blockTimer = f32(BLADE_PHYSICS.BLOCK_DURATION);
  }

  // 3. Nitro boost & speed calculation
  const canBoost = Boolean(cmd.boost) && isMovingInput && !state.isDashing && state.nitro > 2;
  state.boosting = canBoost;
  if (canBoost) {
    state.nitro = f32(Math.max(0, state.nitro - BLADE_PHYSICS.NITRO_DRAIN_PER_SEC * safeDt));
  } else {
    state.nitro = f32(Math.min(100, state.nitro + BLADE_PHYSICS.NITRO_REGEN_PER_SEC * safeDt));
  }

  const baseSpeed = Math.max(240, state.moveSpeed || BLADE_PHYSICS.BASE_SPEED);
  const sizeSpeedFactor = 1 / (1 + Math.max(0, (state.scale || 1) - 1) * 0.14);
  let targetSpeed = baseSpeed * sizeSpeedFactor;
  if (canBoost) targetSpeed *= BLADE_PHYSICS.NITRO_SPEED_MULT;
  if ((state.speedBoostTimer || 0) > 0) targetSpeed *= BLADE_PHYSICS.POTION_SPEED_MULT;
  if (state.blockTimer > 0) targetSpeed *= BLADE_PHYSICS.BLOCK_SPEED_MULT;

  // 4. Expressive arcade drift acceleration / momentum-carry turning / smooth coasting
  if (!state.isDashing) {
    const targetVx = ndx * targetSpeed;
    const targetVy = ndy * targetSpeed;
    const curSpd = Math.hypot(state.vx, state.vy);
    let rate: number = BLADE_PHYSICS.DECEL_FRICTION;
    if (isMovingInput) {
      let turnDot = 1;
      if (curSpd > 90) {
        turnDot = (state.vx * ndx + state.vy * ndy) / curSpd;
      }
      if (canBoost) {
        rate = turnDot < 0.78 ? BLADE_PHYSICS.NITRO_DRIFT_GRIP : BLADE_PHYSICS.DRIFT_TURN_GRIP * 1.15;
      } else if (curSpd > 110 && turnDot < 0.72) {
        rate = BLADE_PHYSICS.DRIFT_TURN_GRIP;
      } else {
        rate = BLADE_PHYSICS.ACCEL_RATE;
      }
    }
    const blend = 1 - Math.exp(-rate * safeDt);
    state.vx = f32(state.vx + (targetVx - state.vx) * blend);
    state.vy = f32(state.vy + (targetVy - state.vy) * blend);
    if (!isMovingInput && Math.hypot(state.vx, state.vy) < 8) {
      state.vx = 0;
      state.vy = 0;
    }
  } else {
    // Gentle aerodynamic drag during dash impulse (carries into drift cleanly)
    const dashDrag = Math.exp(-2.2 * safeDt);
    state.vx = f32(state.vx * dashDrag);
    state.vy = f32(state.vy * dashDrag);
  }

  // 5. Integrate position
  let nextX = state.x + state.vx * safeDt;
  let nextY = state.y + state.vy * safeDt;

  // 6. Circular arena boundary collision
  const arenaRadius = Math.max(400, (mapCfg?.arenaRadius ?? SHARED_ARENA_RADIUS) - BLADE_PHYSICS.BOUNDARY_MARGIN);
  const distFromCenter = Math.hypot(nextX, nextY);
  if (distFromCenter > arenaRadius) {
    const inv = arenaRadius / distFromCenter;
    nextX *= inv;
    nextY *= inv;
  }

  // 7. Optional map obstacle circle collision
  if (mapCfg?.obstacles && mapCfg.obstacles.length > 0) {
    const playerR = BLADE_PHYSICS.PLAYER_BASE_RADIUS * Math.max(1, state.scale || 1);
    for (let i = 0; i < mapCfg.obstacles.length; i++) {
      const obs = mapCfg.obstacles[i];
      const ox = nextX - obs.x;
      const oy = nextY - obs.y;
      const d = Math.hypot(ox, oy);
      const minD = obs.r + playerR;
      if (d < minD && d > 0.0001) {
        const push = (minD - d) / d;
        nextX += ox * push;
        nextY += oy * push;
      }
    }
  }

  state.x = f32(nextX);
  state.y = f32(nextY);

  // 8. Deterministic blade orbit rotation (stays active while drifting at speed)
  const orbitBase = state.swordOrbitSpeed || 4.4;
  const slashMult = state.slashTimer > 0 ? BLADE_PHYSICS.SLASH_SPIN_MULT : 1;
  const driftSpeed = Math.hypot(state.vx, state.vy);
  const moveFactor = isMovingInput || state.isDashing || state.slashTimer > 0 || driftSpeed > 45 ? 1 : 0.28;
  state.orbitAngle = f32((state.orbitAngle + orbitBase * slashMult * moveFactor * safeDt) % SHARED_TWO_PI);

  // 9. Compact animation state enum
  if (state.isDashing) state.animState = 3;
  else if (state.slashTimer > 0) state.animState = 4;
  else if (state.blockTimer > 0) state.animState = 5;
  else if (canBoost) state.animState = 2;
  else if (isMovingInput || Math.hypot(state.vx, state.vy) > 12) state.animState = 1;
  else state.animState = 0;
}

export interface BladeCombatCandidate {
  x: number;
  y: number;
  scale: number;
  swordCount: number;
  swordRange: number;
  orbitAngle: number;
  slashTimer: number;
  blockTimer: number;
}

export interface BladeHitCheckResult {
  hit: boolean;
  clash: boolean;
  contactX: number;
  contactY: number;
  knockDirX: number;
  knockDirY: number;
}

/**
 * Evaluates orbiting blade / slash arc intersection & 120ms Blade Clash / Parry detection.
 */
export function evaluateBladeInteraction(
  attacker: BladeCombatCandidate,
  defender: BladeCombatCandidate
): BladeHitCheckResult {
  const dx = defender.x - attacker.x;
  const dy = defender.y - attacker.y;
  const dist = Math.hypot(dx, dy);
  const invDist = dist > 0.001 ? 1 / dist : 1;
  const nx = dist > 0.001 ? dx * invDist : 1;
  const ny = dist > 0.001 ? dy * invDist : 0;

  const atkRange = (attacker.swordRange || 46) + 26 * Math.max(1, attacker.scale || 1);
  const defRange = (defender.swordRange || 46) + 26 * Math.max(1, defender.scale || 1);
  const defBodyRadius = BLADE_PHYSICS.PLAYER_BASE_RADIUS * Math.max(1, defender.scale || 1);

  // Check active blade clash (both slashing within 120ms window or defender actively blocking/parrying)
  const bothSlashing = attacker.slashTimer > 0 && defender.slashTimer > 0;
  const defenderParrying = defender.blockTimer > 0 && defender.swordCount > 0;
  const clashReach = atkRange + defRange * 0.72;

  if ((bothSlashing || defenderParrying) && dist <= clashReach) {
    return {
      hit: false,
      clash: true,
      contactX: attacker.x + dx * 0.5,
      contactY: attacker.y + dy * 0.5,
      knockDirX: nx,
      knockDirY: ny,
    };
  }

  // Standard blade-to-blade clash when both have swords in outer blade rings
  const bodyHitDist = atkRange + defBodyRadius * 0.85;
  if (attacker.swordCount > 0 && dist <= bodyHitDist) {
    return {
      hit: true,
      clash: false,
      contactX: attacker.x + nx * Math.min(dist, atkRange),
      contactY: attacker.y + ny * Math.min(dist, atkRange),
      knockDirX: nx,
      knockDirY: ny,
    };
  }

  return {
    hit: false,
    clash: false,
    contactX: attacker.x,
    contactY: attacker.y,
    knockDirX: nx,
    knockDirY: ny,
  };
}
