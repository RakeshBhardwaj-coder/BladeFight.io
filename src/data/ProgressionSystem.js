import {
  ACHIEVEMENTS,
  ARENA_MAPS,
  CHARACTERS,
  SHOP_UPGRADES,
  SWORD_SKINS,
  TAUNT_OPTIONS,
} from './gameConfig.js';
import {
  EYE_SHEET_SPEC,
  FACE_SHEET_SPEC,
  MOUTH_SHEET_SPEC,
  STARTER_UNLOCKED_EMOJIS,
  STARTER_UNLOCKED_EYES,
  STARTER_UNLOCKED_FACES,
  calculateTotalCustomizationValue,
  getEmojiCoinPrice,
  getEyeCoinPrice,
  getFaceCoinPrice,
} from '../systems/FaceCustomizer.js';

export const PROGRESSION_ACHIEVEMENTS = [
  ...ACHIEVEMENTS,
  { id: 'collector_starter', name: 'Collector', icon: 'Smile', target: 500, metric: 'collectionValue', rewardCoins: 150, rewardXp: 100 },
  { id: 'collector_vault', name: 'Archivist', icon: 'Award', target: 3000, metric: 'collectionValue', rewardCoins: 500, rewardXp: 350 },
  { id: 'level_5', name: 'Rising Blade', icon: 'Award', target: 5, metric: 'accountLevel', rewardCoins: 250, rewardXp: 150 },
  { id: 'level_12', name: 'Grandmaster', icon: 'Crown', target: 12, metric: 'accountLevel', rewardCoins: 750, rewardXp: 450 },
];

/**
 * Gradual, balanced XP required to advance from `level` -> `level + 1`.
 * Level 1 -> 2 = 100 XP; +65 XP each subsequent level so early progression feels
 * rewarding and higher levels remain meaningful over time.
 */
export function getXpForNextLevelStep(level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return 100 + (lv - 1) * 65;
}

export function getTotalXpForLevel(level = 1) {
  const target = Math.max(1, Math.floor(Number(level) || 1));
  let total = 0;
  for (let lv = 1; lv < target; lv++) {
    total += getXpForNextLevelStep(lv);
  }
  return total;
}

export function computeLevelState(rawXp = 0) {
  const totalXp = Math.max(0, Math.floor(Number(rawXp) || 0));
  let level = 1;
  let remaining = totalXp;
  let stepNeed = getXpForNextLevelStep(level);

  while (remaining >= stepNeed && level < 200) {
    remaining -= stepNeed;
    level += 1;
    stepNeed = getXpForNextLevelStep(level);
  }

  const currentLevelBaseXp = totalXp - remaining;
  const nextLevelBaseXp = currentLevelBaseXp + stepNeed;
  const progressPct = Math.max(0, Math.min(100, Math.round((remaining / stepNeed) * 100)));

  return {
    level,
    totalXp,
    currentLevelBaseXp,
    nextLevelBaseXp,
    xpIntoLevel: remaining,
    xpNeededForNext: stepNeed,
    xpRemaining: Math.max(0, stepNeed - remaining),
    progressPct,
  };
}

/**
 * Higher-value coin purchases award proportionally more progression XP.
 */
export function computePurchaseProgressionXp(coinValue = 0) {
  const cost = Math.max(0, Math.floor(Number(coinValue) || 0));
  if (cost <= 0) return 0;
  return Math.max(20, Math.round(cost * 0.45 + Math.sqrt(cost) * 1.8));
}

/**
 * Ad-unlocked items also grow the player's collection level cleanly.
 */
export function computeAdUnlockProgressionXp(equivalentCoinCost = 100) {
  const cost = Math.max(50, Math.floor(Number(equivalentCoinCost) || 100));
  return Math.max(25, Math.round(cost * 0.3));
}

export function computeCollectionBreakdown(profile = {}) {
  const customizationCoins = calculateTotalCustomizationValue(profile);

  const unlockedSkins = Array.isArray(profile.unlockedSkins) ? profile.unlockedSkins : [];
  const skinCoins = SWORD_SKINS.reduce((sum, skin) => {
    if (skin.unlockCoins > 0 && unlockedSkins.includes(skin.id)) {
      return sum + skin.unlockCoins;
    }
    return sum;
  }, 0);

  const unlockedMaps = Array.isArray(profile.unlockedMaps) ? profile.unlockedMaps : [];
  const mapCoins = ARENA_MAPS.reduce((sum, map) => {
    if (map.unlockCoins > 0 && unlockedMaps.includes(map.id)) {
      return sum + map.unlockCoins;
    }
    return sum;
  }, 0);

  const unlockedChars = Array.isArray(profile.unlockedCharacters) ? profile.unlockedCharacters : [];
  const charCoins = CHARACTERS.reduce((sum, ch) => {
    if (ch.unlockCoins > 0 && unlockedChars.includes(ch.id)) {
      return sum + ch.unlockCoins;
    }
    return sum;
  }, 0);

  const upgrades = profile.shopUpgrades || {};
  let upgradeCoins = 0;
  for (const upg of SHOP_UPGRADES) {
    const lv = Math.max(0, Math.min(upg.maxLevel, Math.floor(Number(upgrades[upg.id]) || 0)));
    for (let i = 0; i < lv; i++) {
      upgradeCoins += upg.coinCosts[i] || 0;
    }
  }

  const totalCollectionValue = customizationCoins + skinCoins + mapCoins + charCoins + upgradeCoins;
  const totalOwnedFaces = new Set([...STARTER_UNLOCKED_FACES, ...(profile.unlockedFaces || [])]).size;
  const totalOwnedEyes = new Set([...STARTER_UNLOCKED_EYES, ...(profile.unlockedEyes || [])]).size;
  const totalOwnedEmojis = new Set([...STARTER_UNLOCKED_EMOJIS, ...(profile.unlockedEmojis || [])]).size;
  const totalItemsMax =
    FACE_SHEET_SPEC.count +
    EYE_SHEET_SPEC.count +
    MOUTH_SHEET_SPEC.count +
    SWORD_SKINS.length +
    ARENA_MAPS.length +
    CHARACTERS.length;
  const totalItemsOwned =
    totalOwnedFaces +
    totalOwnedEyes +
    totalOwnedEmojis +
    Math.max(1, unlockedSkins.length) +
    Math.max(1, unlockedMaps.length) +
    Math.max(1, unlockedChars.length);

  // Baseline progression XP guaranteed by current collection
  const collectionBaselineXp = Math.round(totalCollectionValue * 0.38);

  return {
    customizationCoins,
    skinCoins,
    mapCoins,
    charCoins,
    upgradeCoins,
    totalCollectionValue,
    totalItemsOwned,
    totalItemsMax,
    collectionPct: Math.min(100, Math.round((totalItemsOwned / totalItemsMax) * 100)),
    collectionBaselineXp,
  };
}

export function getCanonicalCatalogItem(category, itemId, currentUpgradeLevel = 0) {
  if (category === 'face') {
    const idx = Math.floor(Number(itemId));
    if (idx < 0 || idx >= FACE_SHEET_SPEC.count) return null;
    const price = getFaceCoinPrice(idx);
    return { category, itemId: idx, name: `Face #${idx + 1}`, coinCost: price, xpReward: computePurchaseProgressionXp(price) };
  }
  if (category === 'eyes') {
    const idx = Math.floor(Number(itemId));
    if (idx < 0 || idx >= EYE_SHEET_SPEC.count) return null;
    const price = getEyeCoinPrice(idx);
    return { category, itemId: idx, name: `Eyes #${idx + 1}`, coinCost: price, xpReward: computePurchaseProgressionXp(price) };
  }
  if (category === 'emoji') {
    const idx = Math.floor(Number(itemId));
    if (idx < 0 || idx >= MOUTH_SHEET_SPEC.count) return null;
    const price = getEmojiCoinPrice(idx);
    return { category, itemId: idx, name: `Emoji #${idx + 1}`, coinCost: price, xpReward: computePurchaseProgressionXp(price) };
  }
  if (category === 'skin') {
    const skin = SWORD_SKINS.find((s) => s.id === itemId);
    if (!skin) return null;
    return { category, itemId: skin.id, name: skin.name, coinCost: skin.unlockCoins || 0, adCost: skin.unlockAds || 1, xpReward: computePurchaseProgressionXp(skin.unlockCoins || 0) };
  }
  if (category === 'map') {
    const map = ARENA_MAPS.find((m) => m.id === itemId);
    if (!map) return null;
    return { category, itemId: map.id, name: map.name, coinCost: map.unlockCoins || 0, adCost: map.unlockAds || 1, xpReward: computePurchaseProgressionXp(map.unlockCoins || 0) };
  }
  if (category === 'character') {
    const ch = CHARACTERS.find((c) => c.id === itemId);
    if (!ch) return null;
    return { category, itemId: ch.id, name: ch.name, coinCost: ch.unlockCoins || 0, adCost: ch.unlockAds || 1, xpReward: computePurchaseProgressionXp(ch.unlockCoins || 0) };
  }
  if (category === 'taunt') {
    const tauntObj = TAUNT_OPTIONS.find((t) => t.id === itemId);
    if (!tauntObj) return null;
    return { category, itemId: tauntObj.id, name: tauntObj.text, coinCost: tauntObj.coinCost, xpReward: computePurchaseProgressionXp(tauntObj.coinCost) };
  }
  if (category === 'upgrade') {
    const upg = SHOP_UPGRADES.find((u) => u.id === itemId);
    if (!upg) return null;
    const lv = Math.max(0, Math.floor(Number(currentUpgradeLevel) || 0));
    if (lv >= upg.maxLevel) return null;
    const price = upg.coinCosts[lv] || 0;
    return { category, itemId: upg.id, name: `${upg.name} Lv.${lv + 1}`, nextLevel: lv + 1, coinCost: price, adCost: upg.adCosts[lv] || 1, xpReward: computePurchaseProgressionXp(price) };
  }
  return null;
}

export function createTransactionRecord({
  id,
  type,
  amount = 0,
  balanceAfter = 0,
  xpAwarded = 0,
  itemKey = '',
  description = '',
  serverVerified = false,
}) {
  return {
    id: id || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type: String(type || 'purchase').slice(0, 32),
    amount: Math.floor(Number(amount) || 0),
    balanceAfter: Math.max(0, Math.floor(Number(balanceAfter) || 0)),
    xpAwarded: Math.max(0, Math.floor(Number(xpAwarded) || 0)),
    itemKey: String(itemKey || '').slice(0, 64),
    description: String(description || '').slice(0, 96),
    serverVerified: Boolean(serverVerified),
    createdAt: Date.now(),
  };
}
