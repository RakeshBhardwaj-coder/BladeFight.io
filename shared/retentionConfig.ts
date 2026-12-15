/**
 * Centralized Retention, Combat Feel & Pacing Tuning Configuration
 * ----------------------------------------------------------------
 * Edit any constant below to fine-tune movement responsiveness, dash/parry feel,
 * hitstop durations, blade tier scaling, arena objectives, perk cadence, and
 * respawn pacing across BOTH Solo (LocalSimulation) and Multiplayer (BladeRoom).
 */

export const MOVEMENT_TUNING = {
  BASE_SPEED: 490,
  NITRO_MULTIPLIER: 1.54,
  POTION_SPEED_MULT: 1.48,
  NITRO_DRAIN_PER_SEC: 34,
  NITRO_REGEN_PER_SEC: 18,
  NITRO_IGNITION_IMPULSE: 145,
  DASH_SPEED_MULT: 2.25,
  DASH_DURATION_SEC: 0.16,
  DASH_COOLDOWN_SEC: 1.15,
  DASH_NITRO_COST: 12,
  DASH_PARRY_WINDOW_SEC: 0.24,
  ACCEL_RATE: 8.5,
  DRIFT_TURN_GRIP: 4.8,
  NITRO_DRIFT_GRIP: 3.9,
  DECEL_FRICTION: 3.4,
};

export const GAMEPAD_TUNING = {
  STICK_DEADZONE: 0.16,
  TRIGGER_THRESHOLD: 0.25,
  RUMBLE_ENABLED: true,
};

export const COMBAT_FEEL_TUNING = {
  CLASH_WINDOW_SEC: 0.12,
  CLASH_HITSTOP_SEC: 0.022,
  PARRY_HITSTOP_SEC: 0.036,
  CRIT_HITSTOP_SEC: 0.032,
  CLUTCH_HITSTOP_SEC: 0.044,
  KILL_HITSTOP_SEC: 0.048,
  BOSS_KING_HITSTOP_SEC: 0.068,
  CLASH_KNOCKBACK: 460,
  PARRY_KNOCKBACK: 560,
  HIT_KNOCKBACK: 260,
  TELEGRAPH_DUEL_RANGE_MULT: 1.48,
  DANGER_TELEGRAPH_BLADE_DIFF: 2,
};

export interface BladeTierDef {
  id: string;
  tier: number;
  name: string;
  minBlades: number;
  reachBonus: number;
  powerMult: number;
  accentColor: string;
  glowHex: number;
}

export const SCALING_TUNING = {
  MAX_BLADES: 24,
  XP_BASE_TO_NEXT: 95,
  XP_PER_LEVEL_STEP: 42,
  BLADE_TIERS: [
    {
      id: 'iron',
      tier: 1,
      name: 'Iron Edge',
      minBlades: 0,
      reachBonus: 0,
      powerMult: 1.0,
      accentColor: '#CBD5E1',
      glowHex: 0xcbd5e1,
    },
    {
      id: 'steel',
      tier: 2,
      name: 'Tempered',
      minBlades: 5,
      reachBonus: 4,
      powerMult: 1.06,
      accentColor: '#38BDF8',
      glowHex: 0x38bdf8,
    },
    {
      id: 'inferno',
      tier: 3,
      name: 'Inferno',
      minBlades: 9,
      reachBonus: 8,
      powerMult: 1.12,
      accentColor: '#FB923C',
      glowHex: 0xfb923c,
    },
    {
      id: 'storm',
      tier: 4,
      name: 'Tempest',
      minBlades: 13,
      reachBonus: 12,
      powerMult: 1.18,
      accentColor: '#A78BFA',
      glowHex: 0xa78bfa,
    },
    {
      id: 'sovereign',
      tier: 5,
      name: 'Sovereign',
      minBlades: 18,
      reachBonus: 16,
      powerMult: 1.26,
      accentColor: '#FACC15',
      glowHex: 0xfacc15,
    },
  ] as BladeTierDef[],
};

export const OBJECTIVE_TUNING = {
  // High-risk / high-reward contested Forge Surge zone
  FORGE_FIRST_SPAWN_SEC: 16,
  FORGE_RESPAWN_INTERVAL_SEC: 28,
  FORGE_ACTIVE_DURATION_SEC: 28,
  FORGE_RADIUS: 185,
  FORGE_CAPTURE_TIME_SEC: 4.0,
  FORGE_DECAY_RATE: 0.45,
  FORGE_REWARD_BLADES: 2,
  FORGE_REWARD_COINS: 65,
  FORGE_REWARD_SCORE: 165,
  FORGE_REWARD_XP: 115,
  FORGE_REWARD_NITRO: 65,
  FORGE_FURY_DURATION_SEC: 5.5,

  // Active Bounty / Roaming High-Value Rival hook
  BOUNTY_FIRST_ASSIGN_SEC: 5,
  BOUNTY_REASSIGN_DELAY_SEC: 3.5,
  BOUNTY_REWARD_COINS: 75,
  BOUNTY_REWARD_SCORE: 190,
  BOUNTY_REWARD_XP: 120,
  BOUNTY_REWARD_NITRO: 50,
};

export interface StreakTierDef {
  id: string;
  label: string;
  minKills: number;
  rewardMult: number;
  color: string;
}

export const RETENTION_LOOP_TUNING = {
  // Near-miss / Close Call feedback
  NEAR_MISS_COOLDOWN_SEC: 4.2,
  NEAR_MISS_PROXIMITY_PX: 78,
  NEAR_MISS_NITRO_BONUS: 18,
  NEAR_MISS_SCORE_BONUS: 30,
  NEAR_MISS_COINS_BONUS: 8,

  // Clutch / Underdog Outplay bonuses
  CLUTCH_LOW_BLADE_THRESHOLD: 2,
  CLUTCH_OUTNUMBERED_DIFF: 2,
  CLUTCH_COIN_BONUS: 45,
  CLUTCH_SCORE_BONUS: 125,
  CLUTCH_NITRO_BONUS: 45,
  CLUTCH_BLADE_RESTORE: 1,

  // Mid-run perk choice cadence
  PERK_OFFER_LEVELS: [2, 4, 6, 9, 12, 16],
  PERK_CHOICES_COUNT: 3,
  PERK_OFFER_DURATION_SEC: 15,
  PERK_SOLO_GRACE_SEC: 1.4,

  // Kill-streak tiers (reset on death)
  STREAK_TIERS: [
    { id: 'hunter', label: 'HUNTER', minKills: 2, rewardMult: 1.2, color: '#FACC15' },
    { id: 'executioner', label: 'SLAYER', minKills: 4, rewardMult: 1.4, color: '#FB923C' },
    { id: 'warlord', label: 'WARLORD', minKills: 6, rewardMult: 1.65, color: '#F87171' },
    { id: 'apex', label: 'APEX', minKills: 9, rewardMult: 2.0, color: '#C084FC' },
  ] as StreakTierDef[],
};

export const RESPAWN_TUNING = {
  DEATH_SPOTLIGHT_DELAY_MS: 850,
  AUTO_RESPAWN_COUNTDOWN_SEC: 3,
  SPAWN_PROTECTION_SEC: 2.2,
  INSTANT_RESPAWN_ENABLED: true,
};

export interface RunPerkDef {
  id: string;
  name: string;
  shortDesc: string;
  tag: string;
  accent: string;
  maxStacks: number;
}

export const RUN_PERKS: RunPerkDef[] = [
  {
    id: 'vampiric_edge',
    name: 'Vampiric Edge',
    shortDesc: 'Kills restore +1 Blade & +35% Nitro',
    tag: 'SUSTAIN',
    accent: '#F43F5E',
    maxStacks: 2,
  },
  {
    id: 'gale_dash',
    name: 'Gale Step',
    shortDesc: 'Faster Dash CD + wider parry wave',
    tag: 'AGILITY',
    accent: '#38BDF8',
    maxStacks: 2,
  },
  {
    id: 'titan_reach',
    name: 'Titan Reach',
    shortDesc: '+14% Blade reach & heavy clash knockback',
    tag: 'REACH',
    accent: '#F59E0B',
    maxStacks: 2,
  },
  {
    id: 'tempest_spin',
    name: 'Tempest Spin',
    shortDesc: '+24% Blade orbit speed & clash pressure',
    tag: 'TEMPO',
    accent: '#A855F7',
    maxStacks: 2,
  },
  {
    id: 'bounty_magnet',
    name: 'Golden Pull',
    shortDesc: 'Passive blade/coin pull + 35% bonus coins',
    tag: 'GREED',
    accent: '#22C55E',
    maxStacks: 2,
  },
  {
    id: 'aegis_counter',
    name: 'Aegis Counter',
    shortDesc: 'Auto-parry shield & burst at 1 Blade (12s CD)',
    tag: 'CLUTCH',
    accent: '#06B6D4',
    maxStacks: 2,
  },
];

export function resolveBladeTier(swordCount: number): BladeTierDef {
  const blades = Math.max(0, Math.floor(Number(swordCount) || 0));
  const tiers = SCALING_TUNING.BLADE_TIERS;
  let current = tiers[0];
  for (let i = 0; i < tiers.length; i++) {
    if (blades >= tiers[i].minBlades) current = tiers[i];
  }
  return current;
}

export function resolveStreakTier(streakKills: number): StreakTierDef | null {
  const k = Math.max(0, Math.floor(Number(streakKills) || 0));
  const tiers = RETENTION_LOOP_TUNING.STREAK_TIERS;
  let current: StreakTierDef | null = null;
  for (let i = 0; i < tiers.length; i++) {
    if (k >= tiers[i].minKills) current = tiers[i];
  }
  return current;
}

export function getNextStreakTier(streakKills: number): StreakTierDef | null {
  const k = Math.max(0, Math.floor(Number(streakKills) || 0));
  for (const tier of RETENTION_LOOP_TUNING.STREAK_TIERS) {
    if (k < tier.minKills) return tier;
  }
  return null;
}

export function rollPerkChoices(ownedStacks: Record<string, number> = {}, count = RETENTION_LOOP_TUNING.PERK_CHOICES_COUNT): RunPerkDef[] {
  const pool = RUN_PERKS.filter((p) => (ownedStacks[p.id] || 0) < p.maxStacks);
  const candidates = pool.length >= count ? [...pool] : [...RUN_PERKS];
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }
  return candidates.slice(0, count);
}
