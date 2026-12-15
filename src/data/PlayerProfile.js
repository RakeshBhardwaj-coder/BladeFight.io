import { ARENA_MAPS, CHARACTERS, SWORD_SKINS } from './gameConfig.js';
import {
  PROGRESSION_ACHIEVEMENTS,
  computeCollectionBreakdown,
  computeLevelState,
  getTotalXpForLevel,
} from './ProgressionSystem.js';
import {
  DEFAULT_CUSTOM_FACE_CONFIG,
  STARTER_UNLOCKED_EMOJIS,
  STARTER_UNLOCKED_EYES,
  STARTER_UNLOCKED_FACES,
} from '../systems/FaceCustomizer.js';
import { DEFAULT_DEATH_MESSAGE, sanitizeDeathMessage, sanitizeUsername } from '../utils/sanitize.js';

const PROFILE_STORAGE_KEY = 'blade_fight_profile_v1';
const DEFAULT_MAP_ID = ARENA_MAPS[0]?.id || 'deep_moss';
const VALID_MAP_IDS = new Set(ARENA_MAPS.map((m) => m.id));

export function resolveValidMapId(mapId) {
  return VALID_MAP_IDS.has(mapId) ? mapId : DEFAULT_MAP_ID;
}

export function filterValidMapIds(mapIds) {
  return Array.from(new Set([DEFAULT_MAP_ID, ...(Array.isArray(mapIds) ? mapIds : [])])).filter((id) =>
    VALID_MAP_IDS.has(id)
  );
}

export function normalizeAndReconcileProfile(rawProfile) {
  const base = createEmptyProfileSkeleton();
  const parsed = rawProfile && typeof rawProfile === 'object' ? rawProfile : {};

  const unlockedFaces = Array.from(
    new Set([
      ...STARTER_UNLOCKED_FACES,
      ...(Array.isArray(parsed.unlockedFaces) ? parsed.unlockedFaces : []),
      ...(parsed.customFace?.enabled && typeof parsed.customFace.faceIndex === 'number'
        ? [parsed.customFace.faceIndex]
        : []),
    ])
  );
  const unlockedEyes = Array.from(
    new Set([
      ...STARTER_UNLOCKED_EYES,
      ...(Array.isArray(parsed.unlockedEyes) ? parsed.unlockedEyes : []),
      ...(parsed.customFace?.enabled && typeof parsed.customFace.eyeIndex === 'number'
        ? [parsed.customFace.eyeIndex]
        : []),
    ])
  );
  const unlockedEmojis = Array.from(
    new Set([
      ...STARTER_UNLOCKED_EMOJIS,
      ...(Array.isArray(parsed.unlockedEmojis) ? parsed.unlockedEmojis : []),
      ...(parsed.customFace?.enabled && typeof parsed.customFace.mouthIndex === 'number'
        ? [parsed.customFace.mouthIndex]
        : []),
    ])
  );

  const purchasedCustomization = {
    faces: Array.from(
      new Set([
        ...(Array.isArray(parsed.purchasedCustomization?.faces) ? parsed.purchasedCustomization.faces : []),
        ...unlockedFaces.filter((id) => !STARTER_UNLOCKED_FACES.includes(id)),
      ])
    ),
    eyes: Array.from(
      new Set([
        ...(Array.isArray(parsed.purchasedCustomization?.eyes) ? parsed.purchasedCustomization.eyes : []),
        ...unlockedEyes.filter((id) => !STARTER_UNLOCKED_EYES.includes(id)),
      ])
    ),
    emojis: Array.from(
      new Set([
        ...(Array.isArray(parsed.purchasedCustomization?.emojis) ? parsed.purchasedCustomization.emojis : []),
        ...unlockedEmojis.filter((id) => !STARTER_UNLOCKED_EMOJIS.includes(id)),
      ])
    ),
  };

  const merged = {
    ...base,
    ...parsed,
    username: parsed.username ? sanitizeUsername(parsed.username) : base.username,
    customName: Boolean(parsed.customName),
    coins: Math.max(0, Math.floor(Number(parsed.coins ?? base.coins) || 0)),
    xp: Math.max(0, Math.floor(Number(parsed.xp ?? 0) || 0)),
    totalSpentCoins: Math.max(0, Math.floor(Number(parsed.totalSpentCoins ?? 0) || 0)),
    bestScore: Math.max(0, Math.floor(Number(parsed.bestScore ?? 0) || 0)),
    bestTime: Math.max(0, Math.floor(Number(parsed.bestTime ?? 0) || 0)),
    bestKills: Math.max(0, Math.floor(Number(parsed.bestKills ?? 0) || 0)),
    totalKills: Math.max(0, Math.floor(Number(parsed.totalKills ?? 0) || 0)),
    totalBossKills: Math.max(0, Math.floor(Number(parsed.totalBossKills ?? 0) || 0)),
    totalPvpKills: Math.max(0, Math.floor(Number(parsed.totalPvpKills ?? 0) || 0)),
    maxBlades: Math.max(2, Math.floor(Number(parsed.maxBlades ?? 2) || 2)),
    matchesPlayed: Math.max(0, Math.floor(Number(parsed.matchesPlayed ?? 0) || 0)),
    selectedMap: resolveValidMapId(parsed.selectedMap),
    unlockedCharacters: Array.from(new Set([...base.unlockedCharacters, ...(parsed.unlockedCharacters || [])])),
    unlockedSkins: Array.from(new Set([...base.unlockedSkins, ...(parsed.unlockedSkins || [])])),
    unlockedMaps: filterValidMapIds(parsed.unlockedMaps),
    unlockedFaces,
    unlockedEyes,
    unlockedEmojis,
    unlockedTaunts: Array.from(new Set(['better_luck', 'too_slow', 'blade_win', ...(Array.isArray(parsed.unlockedTaunts) ? parsed.unlockedTaunts : [])])),
    purchasedCustomization,
    unlockedAchievements: Array.isArray(parsed.unlockedAchievements) ? Array.from(new Set(parsed.unlockedAchievements)) : [],
    adProgress: parsed.adProgress && typeof parsed.adProgress === 'object' ? parsed.adProgress : {},
    shopUpgrades: { ...base.shopUpgrades, ...(parsed.shopUpgrades || {}) },
    customFace: { ...base.customFace, ...(parsed.customFace || {}) },
    deathMessage: sanitizeDeathMessage(parsed.deathMessage),
    settings: { ...base.settings, ...(parsed.settings || {}) },
    coinTransactions: Array.isArray(parsed.coinTransactions) ? parsed.coinTransactions.slice(0, 60) : [],
  };

  const breakdown = computeCollectionBreakdown(merged);
  const lockedSavedLevel = Math.max(1, Math.min(200, Math.floor(Number(parsed.accountLevel || 1))));
  const minXpForSavedLevel = getTotalXpForLevel(lockedSavedLevel);
  merged.collectionValue = Math.max(breakdown.totalCollectionValue, Number(merged.collectionValue || 0));
  merged.xp = Math.max(merged.xp, breakdown.collectionBaselineXp, minXpForSavedLevel);
  merged.accountLevel = Math.max(lockedSavedLevel, computeLevelState(merged.xp).level);

  return checkScoreUnlocks(merged);
}

function createEmptyProfileSkeleton() {
  return {
    uid: '',
    username: `Blade${Math.floor(100 + Math.random() * 899)}`,
    customName: false,
    isAnonymous: true,
    email: '',
    photoURL: '',
    coins: 250,
    xp: 0,
    accountLevel: 1,
    collectionValue: 0,
    totalSpentCoins: 0,
    bestScore: 0,
    bestTime: 0,
    bestKills: 0,
    totalKills: 0,
    totalBossKills: 0,
    totalPvpKills: 0,
    maxBlades: 2,
    matchesPlayed: 0,
    selectedCharacter: 'crimson_knight',
    selectedSkin: 'molten_edge',
    selectedMap: DEFAULT_MAP_ID,
    unlockedCharacters: ['crimson_knight'],
    unlockedSkins: ['molten_edge'],
    unlockedMaps: [DEFAULT_MAP_ID],
    unlockedFaces: [...STARTER_UNLOCKED_FACES],
    unlockedEyes: [...STARTER_UNLOCKED_EYES],
    unlockedEmojis: [...STARTER_UNLOCKED_EMOJIS],
    unlockedTaunts: ['better_luck', 'too_slow', 'blade_win'],
    purchasedCustomization: { faces: [], eyes: [], emojis: [] },
    adProgress: {},
    shopUpgrades: { forge: 0, blades: 0, boots: 0, crit: 0 },
    customFace: { ...DEFAULT_CUSTOM_FACE_CONFIG },
    unlockedAchievements: [],
    deathMessage: DEFAULT_DEATH_MESSAGE,
    coinTransactions: [],
    settings: {
      musicEnabled: true,
      sfxEnabled: true,
      musicMode: 'game',
      customMusicName: '',
      onlyMySounds: true,
      masterVolume: 1.0,
      musicVolume: 0.55,
      sfxVolume: 0.75,
      reducedParticles: false,
      orientationPref: 'auto',
    },
  };
}

export function createDefaultProfile() {
  const base = createEmptyProfileSkeleton();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return normalizeAndReconcileProfile(parsed);
        }
      }
    }
  } catch {}
  return base;
}

export async function loadPlayerProfile() {
  const base = createDefaultProfile();
  try {
    const raw =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(PROFILE_STORAGE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      const merged = normalizeAndReconcileProfile({
        ...base,
        ...parsed,
        settings: { ...base.settings, ...(parsed.settings || {}) },
        unlockedCharacters: Array.from(new Set([...base.unlockedCharacters, ...(parsed.unlockedCharacters || [])])),
        unlockedSkins: Array.from(new Set([...base.unlockedSkins, ...(parsed.unlockedSkins || [])])),
        unlockedMaps: filterValidMapIds([...base.unlockedMaps, ...(parsed.unlockedMaps || [])]),
        unlockedFaces: Array.from(new Set([...base.unlockedFaces, ...(parsed.unlockedFaces || [])])),
        unlockedEyes: Array.from(new Set([...base.unlockedEyes, ...(parsed.unlockedEyes || [])])),
        unlockedEmojis: Array.from(new Set([...base.unlockedEmojis, ...(parsed.unlockedEmojis || [])])),
        unlockedTaunts: Array.from(new Set([...(base.unlockedTaunts || ['better_luck', 'too_slow', 'blade_win']), ...(parsed.unlockedTaunts || [])])),
        unlockedAchievements: Array.from(new Set([...(base.unlockedAchievements || []), ...(parsed.unlockedAchievements || [])])),
      });
      merged.customName = Boolean(parsed.customName || !/^Blade\d{3}$/.test(merged.username));
      return merged;
    }
  } catch {}

  return base;
}

export async function savePlayerProfile(profile) {
  const safe = normalizeAndReconcileProfile(profile);
  const serialized = JSON.stringify(safe);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, serialized);
    }
  } catch {}
  return safe;
}

export function checkScoreUnlocks(profile) {
  const next = {
    ...profile,
    unlockedCharacters: [...(profile.unlockedCharacters || ['crimson_knight'])],
    unlockedSkins: [...(profile.unlockedSkins || ['molten_edge'])],
    unlockedMaps: filterValidMapIds(profile.unlockedMaps),
    unlockedAchievements: [...(profile.unlockedAchievements || [])],
    newlyUnlockedAchievements: [],
  };

  let bonusCoins = 0;
  let bonusXp = 0;

  for (const char of CHARACTERS) {
    if (char.unlockScore > 0 && next.bestScore >= char.unlockScore && !next.unlockedCharacters.includes(char.id)) {
      next.unlockedCharacters.push(char.id);
    }
  }
  for (const skin of SWORD_SKINS) {
    if (skin.unlockScore > 0 && next.bestScore >= skin.unlockScore && !next.unlockedSkins.includes(skin.id)) {
      next.unlockedSkins.push(skin.id);
    }
  }

  // Compute collectionValue & current level before evaluating progression achievements (never allow saved level to decrease)
  const lockedLevel = Math.max(1, Math.min(200, Math.floor(Number(next.accountLevel || 1))));
  const breakdown = computeCollectionBreakdown(next);
  next.collectionValue = Math.max(breakdown.totalCollectionValue, Number(next.collectionValue || 0));
  next.xp = Math.max(Number(next.xp || 0), breakdown.collectionBaselineXp, getTotalXpForLevel(lockedLevel));
  next.accountLevel = Math.max(lockedLevel, computeLevelState(next.xp).level);

  for (const ach of PROGRESSION_ACHIEVEMENTS) {
    const val = Number(next[ach.metric] || 0);
    if (val >= ach.target && !next.unlockedAchievements.includes(ach.id)) {
      next.unlockedAchievements.push(ach.id);
      bonusCoins += ach.rewardCoins || 0;
      bonusXp += ach.rewardXp || 50;
      next.newlyUnlockedAchievements.push(ach);
    }
  }

  next.coins = Math.max(0, Number(next.coins || 0) + bonusCoins);
  next.xp = Math.max(0, Number(next.xp || 0) + bonusXp, getTotalXpForLevel(lockedLevel));
  next.accountLevel = Math.max(lockedLevel, computeLevelState(next.xp).level);
  return next;
}

export function applyMatchRewards(profile, summary) {
  const coinsEarned = Math.max(0, Math.floor(summary.coinsEarned || 0));
  const xpEarned = Math.max(0, Math.floor(summary.xpEarned || 0));
  const next = {
    ...profile,
    matchesPlayed: (profile.matchesPlayed || 0) + 1,
    coins: (profile.coins || 0) + coinsEarned,
    xp: (profile.xp || 0) + xpEarned,
    bestScore: Math.max(profile.bestScore || 0, Math.floor(summary.score || 0)),
    bestTime: Math.max(profile.bestTime || 0, Math.floor(summary.survivalTime || 0)),
    bestKills: Math.max(profile.bestKills || 0, Math.floor(summary.kills || 0)),
    totalKills: (profile.totalKills || 0) + Math.floor(summary.kills || 0),
    totalBossKills: (profile.totalBossKills || 0) + Math.floor(summary.bossKills || 0),
    totalPvpKills: (profile.totalPvpKills || 0) + Math.floor(summary.pvpKills || 0),
    maxBlades: Math.max(profile.maxBlades || 2, Math.floor(summary.maxBlades || 2)),
  };
  const prevLockedLevel = Math.max(1, Math.min(200, Math.floor(Number(profile.accountLevel || 1))));
  next.xp = Math.max(next.xp, getTotalXpForLevel(prevLockedLevel));
  next.accountLevel = Math.max(prevLockedLevel, computeLevelState(next.xp).level);
  return checkScoreUnlocks(next);
}
