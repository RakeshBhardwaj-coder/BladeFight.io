import { getGratitudeTitle } from './gameConfig.js';
import { computeLevelState } from './ProgressionSystem.js';
import { sanitizeUsername } from '../utils/sanitize.js';

const LEADERBOARD_STORAGE_KEY = 'blade_fight_leaderboard_v2';

function readCachedEntries() {
  try {
    const raw = window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function writeCachedEntries(entries) {
  try {
    window.localStorage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(entries.slice(0, 50)));
  } catch {}
}

export function cacheCloudLeaderboard(entries) {
  if (!Array.isArray(entries)) return;
  writeCachedEntries(entries);
}

export function recordLeaderboardResult({
  uid = '',
  name,
  score = 0,
  survivalTime = 0,
  kills = 0,
  bossKills = 0,
  xp = 0,
  accountLevel = 1,
  collectionValue = 0,
  isCurrentUser = true,
}) {
  const cleanName = sanitizeUsername(name);
  const entries = readCachedEntries();
  const existingIdx = entries.findIndex(
    (e) => (uid && e.uid === uid) || (isCurrentUser && e.isCurrentUser) || e.name.toLowerCase() === cleanName.toLowerCase()
  );

  const prev =
    existingIdx >= 0
      ? entries[existingIdx]
      : {
          uid: uid || '',
          name: cleanName,
          accountLevel: 1,
          xp: 0,
          collectionValue: 0,
          bestScore: 0,
          bestTime: 0,
          totalKills: 0,
          bossesDefeated: 0,
          rankTitle: 'Recruit',
          isCurrentUser: Boolean(isCurrentUser),
          updatedAt: Date.now(),
        };

  const next = {
    ...prev,
    uid: uid || prev.uid || '',
    name: cleanName,
    xp: Math.max(prev.xp || 0, Math.floor(xp || 0)),
    accountLevel: Math.max(prev.accountLevel || 1, Math.floor(accountLevel || computeLevelState(xp).level)),
    collectionValue: Math.max(prev.collectionValue || 0, Math.floor(collectionValue || 0)),
    bestScore: Math.max(prev.bestScore || 0, Math.floor(score || 0)),
    bestTime: Math.max(prev.bestTime || 0, Math.floor(survivalTime || 0)),
    totalKills: (prev.totalKills || 0) + Math.max(0, Math.floor(kills || 0)),
    bossesDefeated: (prev.bossesDefeated || 0) + Math.max(0, Math.floor(bossKills || 0)),
    isCurrentUser: Boolean(isCurrentUser || prev.isCurrentUser),
    updatedAt: Date.now(),
  };
  next.rankTitle = getGratitudeTitle(next.bestScore, next.bossesDefeated);

  if (existingIdx >= 0) {
    entries[existingIdx] = next;
  } else {
    entries.push(next);
  }
  writeCachedEntries(entries);
  return next;
}

export function getLeaderboardEntries(metric = 'accountLevel', limit = 25, profile = null) {
  const validMetrics = new Set(['accountLevel', 'totalKills', 'bestScore', 'collectionValue', 'bestTime']);
  const sortKey = validMetrics.has(metric) ? metric : 'accountLevel';
  const list = readCachedEntries().map((e) => ({ ...e }));

  if (profile) {
    const cleanName = sanitizeUsername(profile.username);
    const profileBestScore = Math.max(0, Math.floor(Number(profile.bestScore) || 0));
    const profileBestTime = Math.max(0, Math.floor(Number(profile.bestTime) || 0));
    const profileKills = Math.max(0, Math.floor(Number(profile.totalKills || profile.bestKills || 0)));
    const profileBosses = Math.max(0, Math.floor(Number(profile.totalBossKills || 0)));
    const profileXp = Math.max(0, Math.floor(Number(profile.xp || 0)));
    const profileLevel = Math.max(1, Math.floor(Number(profile.accountLevel || computeLevelState(profileXp).level)));
    const profileCollection = Math.max(0, Math.floor(Number(profile.collectionValue || 0)));

    const idx = list.findIndex(
      (e) => (profile.uid && e.uid === profile.uid) || e.isCurrentUser || e.name.toLowerCase() === cleanName.toLowerCase()
    );

    const mergedEntry = {
      ...(idx >= 0 ? list[idx] : {}),
      uid: profile.uid || '',
      name: cleanName,
      accountLevel: Math.max(idx >= 0 ? list[idx].accountLevel || 1 : 1, profileLevel),
      xp: Math.max(idx >= 0 ? list[idx].xp || 0 : 0, profileXp),
      collectionValue: Math.max(idx >= 0 ? list[idx].collectionValue || 0 : 0, profileCollection),
      bestScore: Math.max(idx >= 0 ? list[idx].bestScore || 0 : 0, profileBestScore),
      bestTime: Math.max(idx >= 0 ? list[idx].bestTime || 0 : 0, profileBestTime),
      totalKills: Math.max(idx >= 0 ? list[idx].totalKills || 0 : 0, profileKills),
      bossesDefeated: Math.max(idx >= 0 ? list[idx].bossesDefeated || 0 : 0, profileBosses),
      rankTitle: getGratitudeTitle(profileBestScore, profileBosses),
      isCurrentUser: true,
      updatedAt: Date.now(),
    };

    if (idx >= 0) {
      list[idx] = mergedEntry;
    } else {
      list.push(mergedEntry);
    }
  }

  return list
    .sort(
      (a, b) =>
        (Number(b[sortKey]) || 0) - (Number(a[sortKey]) || 0) ||
        (Number(b.xp) || 0) - (Number(a.xp) || 0) ||
        (b.isCurrentUser ? 1 : 0) - (a.isCurrentUser ? 1 : 0)
    )
    .slice(0, limit);
}
