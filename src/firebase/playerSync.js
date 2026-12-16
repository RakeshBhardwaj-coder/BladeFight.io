import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ARENA_MAPS,
  CHARACTERS,
  SWORD_SKINS,
  getRankMeta,
} from '../data/gameConfig.js';
import {
  computeCollectionBreakdown,
  computeLevelState,
  createTransactionRecord,
  getCanonicalCatalogItem,
  getTotalXpForLevel,
} from '../data/ProgressionSystem.js';
import {
  checkScoreUnlocks,
  filterValidMapIds,
  normalizeAndReconcileProfile,
  resolveValidMapId,
  savePlayerProfile,
} from '../data/PlayerProfile.js';
import { resolveCustomFaceColorTheme } from '../systems/FaceCustomizer.js';
import { sanitizeDeathMessage, sanitizeUsername } from '../utils/sanitize.js';
import {
  OperationType,
  auth,
  buildFirestoreErrorInfo,
  db,
  googleProvider,
  isPermissionDeniedError,
  trackGameEvent,
} from './config.js';

let syncDebounceTimer = null;

function resolveColorThemeForCloud(profile) {
  if (profile?.customFace?.enabled) {
    const customTheme = resolveCustomFaceColorTheme(profile.customFace);
    if (customTheme) return customTheme;
  }
  const ch = CHARACTERS.find((c) => c.id === profile?.selectedCharacter);
  return ch?.colorTheme || 'crimson';
}

function sanitizeNumberInt(val, minVal, maxVal) {
  const num = Math.floor(Number(val) || 0);
  return Math.max(minVal, Math.min(maxVal, num));
}

function buildPlayerDocPayload(profile, uid, existingDocData = null, { isCreate = false } = {}) {
  const clean = normalizeAndReconcileProfile(profile);
  const prev = existingDocData && typeof existingDocData === 'object' ? existingDocData : null;

  const lockedLevel = Math.max(
    1,
    sanitizeNumberInt(clean.accountLevel, 1, 200),
    prev ? sanitizeNumberInt(prev.accountLevel, 1, 200) : 1
  );
  const xp = Math.max(
    sanitizeNumberInt(clean.xp, 0, 50000000),
    prev ? sanitizeNumberInt(prev.xp, 0, 50000000) : 0,
    getTotalXpForLevel(lockedLevel)
  );
  const totalKills = Math.max(
    sanitizeNumberInt(clean.totalKills, 0, 5000000),
    prev ? sanitizeNumberInt(prev.totalKills, 0, 5000000) : 0
  );
  const bestScore = Math.max(
    sanitizeNumberInt(clean.bestScore, 0, 10000000),
    prev ? sanitizeNumberInt(prev.bestScore, 0, 10000000) : 0
  );
  const level = Math.max(lockedLevel, sanitizeNumberInt(computeLevelState(xp).level, 1, 200));

  let coins = sanitizeNumberInt(clean.coins, 0, 50000000);
  if (isCreate) {
    coins = Math.min(2500, coins);
  } else if (prev && typeof prev.coins === 'number') {
    coins = Math.min(sanitizeNumberInt(prev.coins, 0, 50000000) + 2500, coins);
  }

  const safeUsername = sanitizeUsername(clean.username || 'Warrior').slice(0, 16) || 'Warrior';

  return {
    uid,
    username: safeUsername,
    customName: Boolean(clean.customName),
    isAnonymous: Boolean(clean.isAnonymous),
    email: String(clean.email || '').slice(0, 200),
    photoURL: String(clean.photoURL || '').slice(0, 500),
    coins,
    xp,
    accountLevel: level,
    collectionValue: sanitizeNumberInt(clean.collectionValue, 0, 50000000),
    totalSpentCoins: sanitizeNumberInt(clean.totalSpentCoins, 0, 50000000),
    bestScore,
    bestTime: Math.max(
      sanitizeNumberInt(clean.bestTime, 0, 86400),
      prev ? sanitizeNumberInt(prev.bestTime, 0, 86400) : 0
    ),
    bestKills: Math.max(
      sanitizeNumberInt(clean.bestKills, 0, 100000),
      prev ? sanitizeNumberInt(prev.bestKills, 0, 100000) : 0
    ),
    totalKills,
    totalBossKills: Math.max(
      sanitizeNumberInt(clean.totalBossKills, 0, 500000),
      prev ? sanitizeNumberInt(prev.totalBossKills, 0, 500000) : 0
    ),
    totalPvpKills: Math.max(
      sanitizeNumberInt(clean.totalPvpKills, 0, 5000000),
      prev ? sanitizeNumberInt(prev.totalPvpKills, 0, 5000000) : 0
    ),
    maxBlades: Math.max(
      sanitizeNumberInt(clean.maxBlades, 1, 200),
      prev ? sanitizeNumberInt(prev.maxBlades, 1, 200) : 2
    ),
    matchesPlayed: Math.max(
      sanitizeNumberInt(clean.matchesPlayed, 0, 1000000),
      prev ? sanitizeNumberInt(prev.matchesPlayed, 0, 1000000) : 0
    ),
    selectedCharacter: String(clean.selectedCharacter || 'crimson_knight').slice(0, 64),
    selectedSkin: String(clean.selectedSkin || 'molten_edge').slice(0, 64),
    selectedMap: resolveValidMapId(clean.selectedMap),
    unlockedCharacters: Array.from(new Set(['crimson_knight', ...(clean.unlockedCharacters || [])])).slice(0, 30),
    unlockedSkins: Array.from(new Set(['molten_edge', ...(clean.unlockedSkins || [])])).slice(0, 50),
    unlockedMaps: filterValidMapIds(clean.unlockedMaps).slice(0, 30),
    unlockedFaces: Array.from(new Set(clean.unlockedFaces || [0])).slice(0, 50),
    unlockedEyes: Array.from(new Set(clean.unlockedEyes || [11])).slice(0, 30),
    unlockedEmojis: Array.from(new Set(clean.unlockedEmojis || [0])).slice(0, 35),
    unlockedTaunts: Array.from(new Set(['better_luck', 'too_slow', 'blade_win', ...(clean.unlockedTaunts || [])])).slice(0, 30),
    purchasedCustomization: {
      faces: Array.from(new Set(clean.purchasedCustomization?.faces || [])).slice(0, 50),
      eyes: Array.from(new Set(clean.purchasedCustomization?.eyes || [])).slice(0, 30),
      emojis: Array.from(new Set(clean.purchasedCustomization?.emojis || [])).slice(0, 35),
    },
    adProgress: clean.adProgress && typeof clean.adProgress === 'object' ? clean.adProgress : {},
    shopUpgrades: {
      forge: sanitizeNumberInt(clean.shopUpgrades?.forge, 0, 5),
      blades: sanitizeNumberInt(clean.shopUpgrades?.blades, 0, 3),
      boots: sanitizeNumberInt(clean.shopUpgrades?.boots, 0, 5),
      crit: sanitizeNumberInt(clean.shopUpgrades?.crit, 0, 5),
    },
    customFace: clean.customFace && typeof clean.customFace === 'object' ? clean.customFace : {},
    unlockedAchievements: Array.from(new Set(clean.unlockedAchievements || [])).slice(0, 60),
    deathMessage: sanitizeDeathMessage(clean.deathMessage).slice(0, 64),
    settings: clean.settings && typeof clean.settings === 'object' ? clean.settings : {},
    createdAt: isCreate ? serverTimestamp() : prev?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildLeaderboardPayload(profile, uid, existingLbData = null) {
  const clean = normalizeAndReconcileProfile(profile);
  const prev = existingLbData && typeof existingLbData === 'object' ? existingLbData : null;

  const lockedLevel = Math.max(
    1,
    sanitizeNumberInt(clean.accountLevel, 1, 200),
    prev ? sanitizeNumberInt(prev.accountLevel, 1, 200) : 1
  );
  const xp = Math.max(
    sanitizeNumberInt(clean.xp, 0, 50000000),
    prev ? sanitizeNumberInt(prev.xp, 0, 50000000) : 0,
    getTotalXpForLevel(lockedLevel)
  );
  const totalKills = Math.max(
    sanitizeNumberInt(clean.totalKills, 0, 5000000),
    prev ? sanitizeNumberInt(prev.totalKills, 0, 5000000) : 0
  );
  const bestScore = Math.max(
    sanitizeNumberInt(clean.bestScore, 0, 10000000),
    prev ? sanitizeNumberInt(prev.bestScore, 0, 10000000) : 0
  );
  const accountLevel = Math.max(lockedLevel, sanitizeNumberInt(computeLevelState(xp).level, 1, 200));
  const totalBossKills = Math.max(
    sanitizeNumberInt(clean.totalBossKills, 0, 500000),
    prev ? sanitizeNumberInt(prev.bossesDefeated, 0, 500000) : 0
  );
  const rankTitle = String(getRankMeta(bestScore, totalBossKills)?.name || 'Recruit').slice(0, 32);

  return {
    uid,
    name: sanitizeUsername(clean.username || 'Warrior').slice(0, 16) || 'Warrior',
    accountLevel,
    xp,
    rankTitle,
    characterId: String(clean.selectedCharacter || 'crimson_knight').slice(0, 64),
    skinId: String(clean.selectedSkin || 'molten_edge').slice(0, 64),
    colorTheme: String(resolveColorThemeForCloud(clean) || 'crimson').slice(0, 32),
    collectionValue: sanitizeNumberInt(clean.collectionValue, 0, 50000000),
    bestScore,
    bestTime: Math.max(
      sanitizeNumberInt(clean.bestTime, 0, 86400),
      prev ? sanitizeNumberInt(prev.bestTime, 0, 86400) : 0
    ),
    bestKills: Math.max(
      sanitizeNumberInt(clean.bestKills, 0, 100000),
      prev ? sanitizeNumberInt(prev.bestKills, 0, 100000) : 0
    ),
    totalKills,
    bossesDefeated: totalBossKills,
    pvpKills: Math.max(
      sanitizeNumberInt(clean.totalPvpKills, 0, 5000000),
      prev ? sanitizeNumberInt(prev.pvpKills, 0, 5000000) : 0
    ),
    matchesPlayed: Math.max(
      sanitizeNumberInt(clean.matchesPlayed, 0, 1000000),
      prev ? sanitizeNumberInt(prev.matchesPlayed, 0, 1000000) : 0
    ),
    achievementsCount: Math.min(60, (clean.unlockedAchievements || []).length),
    updatedAt: serverTimestamp(),
  };
}

function mergeTwoProfiles(cloudData, localProfile, user, isSameUserOrUpgrade = false) {
  const c = cloudData || {};
  const l = localProfile || {};

  // When signing into a DIFFERENT existing cloud account, cloud wallet & upgrades lead;
  // when upgrading guest -> linked account or syncing the same UID, combine progress safely.
  const sameOwner = isSameUserOrUpgrade || !l.uid || l.uid === user.uid;

  const unlockedCharacters = Array.from(
    new Set(['crimson_knight', ...(c.unlockedCharacters || []), ...(sameOwner ? l.unlockedCharacters || [] : [])])
  );
  const unlockedSkins = Array.from(
    new Set(['molten_edge', ...(c.unlockedSkins || []), ...(sameOwner ? l.unlockedSkins || [] : [])])
  );
  const unlockedMaps = filterValidMapIds([
    ...(c.unlockedMaps || []),
    ...(sameOwner ? l.unlockedMaps || [] : []),
  ]);
  const unlockedFaces = Array.from(
    new Set([...(c.unlockedFaces || [0]), ...(sameOwner ? l.unlockedFaces || [] : [])])
  );
  const unlockedEyes = Array.from(
    new Set([...(c.unlockedEyes || [11]), ...(sameOwner ? l.unlockedEyes || [] : [])])
  );
  const unlockedEmojis = Array.from(
    new Set([...(c.unlockedEmojis || [0]), ...(sameOwner ? l.unlockedEmojis || [] : [])])
  );
  const unlockedAchievements = Array.from(
    new Set([...(c.unlockedAchievements || []), ...(sameOwner ? l.unlockedAchievements || [] : [])])
  );

  const cloudUpgrades = c.shopUpgrades || {};
  const localUpgrades = sameOwner ? l.shopUpgrades || {} : {};
  const shopUpgrades = {
    forge: Math.max(Number(cloudUpgrades.forge || 0), Number(localUpgrades.forge || 0)),
    blades: Math.max(Number(cloudUpgrades.blades || 0), Number(localUpgrades.blades || 0)),
    boots: Math.max(Number(cloudUpgrades.boots || 0), Number(localUpgrades.boots || 0)),
    crit: Math.max(Number(cloudUpgrades.crit || 0), Number(localUpgrades.crit || 0)),
  };

  const mergedName = c.customName
    ? c.username
    : l.customName && sameOwner
    ? l.username
    : user.displayName
    ? sanitizeUsername(user.displayName)
    : c.username || l.username || `Blade${Math.floor(100 + Math.random() * 899)}`;

  const merged = normalizeAndReconcileProfile({
    ...l,
    ...c,
    uid: user.uid,
    isAnonymous: Boolean(user.isAnonymous),
    email: user.email || c.email || '',
    photoURL: user.photoURL || c.photoURL || '',
    username: sanitizeUsername(mergedName),
    customName: Boolean(c.customName || (sameOwner && l.customName) || user.displayName),
    coins: typeof c.coins === 'number'
      ? sameOwner
        ? Math.max(c.coins, Number(l.coins || 0))
        : c.coins
      : Number(l.coins || 250),
    xp: Math.max(Number(c.xp || 0), sameOwner ? Number(l.xp || 0) : 0),
    totalSpentCoins: Math.max(Number(c.totalSpentCoins || 0), sameOwner ? Number(l.totalSpentCoins || 0) : 0),
    bestScore: Math.max(Number(c.bestScore || 0), sameOwner ? Number(l.bestScore || 0) : 0),
    bestTime: Math.max(Number(c.bestTime || 0), sameOwner ? Number(l.bestTime || 0) : 0),
    bestKills: Math.max(Number(c.bestKills || 0), sameOwner ? Number(l.bestKills || 0) : 0),
    totalKills: Math.max(Number(c.totalKills || 0), sameOwner ? Number(l.totalKills || 0) : 0),
    totalBossKills: Math.max(Number(c.totalBossKills || 0), sameOwner ? Number(l.totalBossKills || 0) : 0),
    totalPvpKills: Math.max(Number(c.totalPvpKills || 0), sameOwner ? Number(l.totalPvpKills || 0) : 0),
    maxBlades: Math.max(2, Number(c.maxBlades || 2), sameOwner ? Number(l.maxBlades || 2) : 2),
    matchesPlayed: Math.max(Number(c.matchesPlayed || 0), sameOwner ? Number(l.matchesPlayed || 0) : 0),
    unlockedCharacters,
    unlockedSkins,
    unlockedMaps,
    unlockedFaces,
    unlockedEyes,
    unlockedEmojis,
    unlockedAchievements,
    shopUpgrades,
    customFace: c.customFace?.enabled ? c.customFace : l.customFace || c.customFace,
    selectedCharacter: c.selectedCharacter || l.selectedCharacter || 'crimson_knight',
    selectedSkin: c.selectedSkin || l.selectedSkin || 'molten_edge',
    selectedMap: resolveValidMapId(c.selectedMap || l.selectedMap),
    settings: { ...(l.settings || {}), ...(c.settings || {}) },
  });

  const lockedLevel = Math.max(
    1,
    sanitizeNumberInt(c.accountLevel, 1, 200),
    sameOwner ? sanitizeNumberInt(l.accountLevel, 1, 200) : 1
  );
  const breakdown = computeCollectionBreakdown(merged);
  merged.collectionValue = Math.max(merged.collectionValue || 0, breakdown.totalCollectionValue);
  merged.xp = Math.max(merged.xp || 0, breakdown.collectionBaselineXp, getTotalXpForLevel(lockedLevel));
  merged.accountLevel = Math.max(lockedLevel, computeLevelState(merged.xp).level);
  return merged;
}

export function initFirebaseAuthSession({ onUserChanged, onAuthError } = {}) {
  const unsub = onAuthStateChanged(auth, (user) => {
    onUserChanged?.(user || null);
  });
  // Complete any pending Google sign-in redirect on standalone Firebase Hosting
  if (isStandaloneFirebaseHosting()) {
    getRedirectResult(auth)
      .then((res) => {
        if (res?.user) {
          trackGameEvent('login', { method: 'google_redirect' });
          onUserChanged?.(res.user);
        }
      })
      .catch((err) => {
        if (err?.code) {
          onAuthError?.(mapFirebaseAuthError(err));
        }
      });
  }
  return unsub;
}

function isStandaloneFirebaseHosting() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self !== window.top) return false;
    const host = String(window.location?.hostname || '').toLowerCase();
    return /(^|\.)(web\.app|firebaseapp\.com)$/i.test(host);
  } catch {
    return false;
  }
}

const GOOGLE_AUTH_BRIDGE_ORIGIN = 'https://playbladefight.web.app';

export function isEmbeddedItchEnvironment() {
  if (typeof window === 'undefined') return false;
  try {
    const host = (window.location.hostname || '').toLowerCase();
    if (host.endsWith('.itch.zone') || host.endsWith('.itch.io') || host.endsWith('.hwcdn.net')) {
      return true;
    }
    return window.self !== window.top && host !== 'playbladefight.web.app' && host !== 'playbladefight.firebaseapp.com' && !host.endsWith('.run.app');
  } catch {
    return true;
  }
}

export function isGoogleSignInSupportedEnvironment() {
  if (typeof window === 'undefined') return false;
  try {
    return window.location.protocol !== 'file:';
  } catch {
    return false;
  }
}

export function mapFirebaseAuthError(err) {
  const code = String(err?.code || err?.message || '').toLowerCase();
  const projectId = String(auth?.app?.options?.projectId || '').trim();
  const host = typeof window !== 'undefined' ? String(window.location?.hostname || '').toLowerCase() : '';

  if (code.includes('unauthorized-domain') || code.includes('invalid_continue_uri')) {
    const isEmbeddedHost = /(^|\.)(itch\.io|itch\.zone|hwcdn\.net)$/i.test(host);
    if (isEmbeddedHost) {
      return 'Google Sign-In bridge could not complete. Please allow popups or use Email Sign-In.';
    }
    return host
      ? `Domain "${host}" is not authorized for Google Sign-In on Firebase project "${projectId || 'current'}". Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
      : 'This domain is not authorized for Google Sign-In yet. Your progress is automatically saved on this device.';
  }
  if (code.includes('operation-not-supported-in-this-environment')) {
    return 'Embedded browser mode detected. Your progress is automatically saved locally on this device.';
  }
  if (code.includes('popup-blocked')) {
    return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return 'Sign-in window was closed before completing.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'An account with this email already exists using Email & Password. Switch to Sign In with Email instead.';
  }
  if (code.includes('network-request-failed')) {
    return 'Network error while signing in. Check your connection and try again.';
  }
  if (code.includes('email-already-in-use') || code.includes('credential-already-in-use')) {
    return 'This account already exists — signing you into your existing cloud profile.';
  }
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (code.includes('weak-password')) return 'Password must be at least 6 characters.';
  if (code.includes('invalid-email')) return 'Please enter a valid email address.';
  if (code.includes('operation-not-allowed')) {
    return `Google Sign-In is disabled in Firebase Console for project "${projectId || 'current'}". Enable Google under Authentication → Sign-in method, or use Email Sign-In.`;
  }
  if (code.includes('internal-error')) {
    return 'Google Sign-In encountered a browser or OAuth setup error. Allow popups or try Email Sign-In.';
  }
  return 'Could not connect to Google right now. Your progress remains safely saved on this device.';
}

async function applyGoogleOAuthCredential(idToken, accessToken) {
  const credential = GoogleAuthProvider.credential(idToken || undefined, accessToken || undefined);
  const current = auth.currentUser;
  if (current && current.isAnonymous) {
    try {
      const cred = await linkWithCredential(current, credential);
      await trackGameEvent('login', { method: 'google_itch_linked' });
      return { user: cred.user, linked: true };
    } catch (linkErr) {
      const code = String(linkErr?.code || '');
      if (
        code === 'auth/credential-already-in-use' ||
        code === 'auth/email-already-in-use' ||
        code === 'auth/provider-already-linked' ||
        code === 'auth/operation-not-allowed'
      ) {
        const res = await signInWithCredential(auth, credential);
        await trackGameEvent('login', { method: 'google_itch' });
        return { user: res.user, linked: false };
      }
      throw linkErr;
    }
  }
  const res = await signInWithCredential(auth, credential);
  await trackGameEvent('login', { method: 'google_itch' });
  return { user: res.user, linked: false };
}

function signInPlayerWithGoogleViaBridge() {
  return new Promise((resolve, reject) => {
    const bridgeId = `bf_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const width = 480;
    const height = 640;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const bridgeUrl = `${GOOGLE_AUTH_BRIDGE_ORIGIN}/?authBridge=google&origin=${encodeURIComponent(
      window.location.origin
    )}&bridgeId=${encodeURIComponent(bridgeId)}`;

    const popup = window.open(
      bridgeUrl,
      'bf_google_auth',
      `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=yes,status=no`
    );

    if (!popup || popup.closed) {
      reject(new Error('Popup was blocked by your browser. Please allow popups for itch.io and try again, or use Email Sign-In.'));
      return;
    }

    let settled = false;
    let closeCheckTimer = null;
    let closeGraceTimer = null;
    let timeoutTimer = null;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (closeCheckTimer !== null) window.clearInterval(closeCheckTimer);
      if (closeGraceTimer !== null) window.clearTimeout(closeGraceTimer);
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
    };

    const onMessage = async (event) => {
      if (event.origin !== GOOGLE_AUTH_BRIDGE_ORIGIN) return;
      const data = event.data;
      if (!data || data.type !== 'BF_GOOGLE_AUTH_RESULT' || data.bridgeId !== bridgeId) return;
      if (settled) return;
      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close restrictions
      }
      if (!data.ok) {
        reject(new Error(data.error || 'Google Sign-In was cancelled.'));
        return;
      }
      try {
        const res = await applyGoogleOAuthCredential(data.idToken, data.accessToken);
        resolve(res);
      } catch (err) {
        reject(new Error(mapFirebaseAuthError(err)));
      }
    };

    window.addEventListener('message', onMessage);

    closeCheckTimer = window.setInterval(() => {
      if (settled) return;
      if (popup.closed) {
        if (closeGraceTimer === null) {
          closeGraceTimer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('Sign-in window was closed before completing.'));
          }, 900);
        }
      }
    }, 350);

    timeoutTimer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Google Sign-In timed out. Please try again.'));
    }, 180000);
  });
}

export async function signInPlayerWithGoogle() {
  if (!isGoogleSignInSupportedEnvironment()) {
    throw new Error('Google Sign-In requires HTTP/HTTPS hosting.');
  }
  if (isEmbeddedItchEnvironment()) {
    return await signInPlayerWithGoogleViaBridge();
  }
  const current = auth.currentUser;
  if (current && current.isAnonymous) {
    try {
      const cred = await linkWithPopup(current, googleProvider);
      await trackGameEvent('login', { method: 'google_linked' });
      return { user: cred.user, linked: true };
    } catch (err) {
      const code = String(err?.code || '');
      if (
        code === 'auth/credential-already-in-use' ||
        code === 'auth/email-already-in-use' ||
        code === 'auth/provider-already-linked' ||
        code === 'auth/operation-not-allowed'
      ) {
        try {
          const res = await signInWithPopup(auth, googleProvider);
          await trackGameEvent('login', { method: 'google_existing' });
          return { user: res.user, linked: false };
        } catch (fallbackErr) {
          throw new Error(mapFirebaseAuthError(fallbackErr));
        }
      }
      throw new Error(mapFirebaseAuthError(err));
    }
  }
  try {
    const res = await signInWithPopup(auth, googleProvider);
    await trackGameEvent('login', { method: 'google' });
    return { user: res.user, linked: false };
  } catch (err) {
    const code = String(err?.code || '').toLowerCase();
    if (
      isStandaloneFirebaseHosting() &&
      (code.includes('popup-blocked') || code.includes('operation-not-supported-in-this-environment'))
    ) {
      await signInWithRedirect(auth, googleProvider);
      return { user: null, linked: false, redirected: true };
    }
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function registerPlayerWithEmail(email, password, username) {
  const cleanEmail = String(email || '').trim();
  const cleanName = sanitizeUsername(username || cleanEmail.split('@')[0] || 'Warrior');
  const current = auth.currentUser;

  try {
    if (current && current.isAnonymous) {
      try {
        const cred = EmailAuthProvider.credential(cleanEmail, password);
        const linked = await linkWithCredential(current, cred);
        await updateProfile(linked.user, { displayName: cleanName }).catch(() => {});
        await trackGameEvent('sign_up', { method: 'email_linked' });
        return { user: linked.user, linked: true, displayName: cleanName };
      } catch (linkErr) {
        const code = String(linkErr?.code || '');
        if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
          throw new Error('This email already has an account. Switch to Sign In instead.');
        }
        if (!code.includes('operation-not-allowed')) {
          throw linkErr;
        }
      }
    }

    const res = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    await updateProfile(res.user, { displayName: cleanName }).catch(() => {});
    await trackGameEvent('sign_up', { method: 'email' });
    return { user: res.user, linked: false, displayName: cleanName };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function loginPlayerWithEmail(email, password) {
  const cleanEmail = String(email || '').trim();
  try {
    const res = await signInWithEmailAndPassword(auth, cleanEmail, password);
    await trackGameEvent('login', { method: 'email' });
    return { user: res.user };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function signOutPlayerAccount() {
  await signOut(auth);
}

export async function loadAndMergeCloudProfile(user, localProfile) {
  if (!user?.uid) return { profile: localProfile, cloudStatus: 'offline' };
  const uid = user.uid;
  const playerRef = doc(db, 'players', uid);
  const lbRef = doc(db, 'leaderboard', uid);

  try {
    const snap = await getDoc(playerRef);
    const existingData = snap.exists() ? snap.data() : null;
    const isSameOrUpgrade = !localProfile?.uid || localProfile.uid === uid;
    const merged = mergeTwoProfiles(existingData, localProfile, user, isSameOrUpgrade);

    // Fetch latest cloud transactions so UI immediately shows persistent coin history
    let recentTx = merged.coinTransactions || [];
    try {
      const cloudTxs = await fetchCoinTransactions(uid, 30);
      if (cloudTxs.length > 0) recentTx = cloudTxs;
    } catch {
      // Keep local list if subcollection not readable yet
    }
    merged.coinTransactions = recentTx;

    await runTransaction(db, async (tx) => {
      const curSnap = await tx.get(playerRef);
      const curLbSnap = await tx.get(lbRef);
      const curData = curSnap.exists() ? curSnap.data() : null;
      const curLbData = curLbSnap.exists() ? curLbSnap.data() : null;

      const payload = buildPlayerDocPayload(merged, uid, curData, { isCreate: !curSnap.exists() });
      const lbPayload = buildLeaderboardPayload(merged, uid, curLbData);

      tx.set(playerRef, payload, { merge: curSnap.exists() });
      tx.set(lbRef, lbPayload, { merge: curLbSnap.exists() });
    });

    await savePlayerProfile(merged);
    return { profile: merged, cloudStatus: 'synced' };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn('Firestore Rules Notice:', buildFirestoreErrorInfo(err, OperationType.WRITE, `players/${uid}`));
      return { profile: { ...localProfile, uid, isAnonymous: Boolean(user.isAnonymous), email: user.email || '' }, cloudStatus: 'permission_denied', error: err };
    }
    console.warn('Cloud profile sync warning:', err?.message || err);
    return { profile: { ...localProfile, uid, isAnonymous: Boolean(user.isAnonymous), email: user.email || '' }, cloudStatus: 'offline', error: err };
  }
}

export function scheduleCloudProfileSync(user, profile, { immediate = false } = {}) {
  if (!user?.uid) return;
  if (syncDebounceTimer) {
    clearTimeout(syncDebounceTimer);
    syncDebounceTimer = null;
  }

  const run = async () => {
    const uid = user.uid;
    const playerRef = doc(db, 'players', uid);
    const lbRef = doc(db, 'leaderboard', uid);
    try {
      await runTransaction(db, async (tx) => {
        const curSnap = await tx.get(playerRef);
        const curLbSnap = await tx.get(lbRef);
        const curData = curSnap.exists() ? curSnap.data() : null;
        const curLbData = curLbSnap.exists() ? curLbSnap.data() : null;

        const payload = buildPlayerDocPayload(profile, uid, curData, { isCreate: !curSnap.exists() });
        const lbPayload = buildLeaderboardPayload(profile, uid, curLbData);

        tx.set(playerRef, payload, { merge: curSnap.exists() });
        tx.set(lbRef, lbPayload, { merge: curLbSnap.exists() });
      });
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        console.warn('Firestore Sync Permission Notice:', buildFirestoreErrorInfo(err, OperationType.UPDATE, `players/${uid}`));
      }
    }
  };

  if (immediate) {
    void run();
  } else {
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      void run();
    }, 900);
  }
}

async function callBackendValidation(endpoint, body) {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const token = await user.getIdToken();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: data.error || 'Server validation failed' };
    }
    return { ok: true, ...data };
  } catch {
    return null;
  }
}

function makeTxId(prefix = 'tx') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function commitTransactionAndProfile({
  user,
  nextProfile,
  txRecord,
}) {
  const checked = checkScoreUnlocks(nextProfile);
  const newlyUnlocked = checked.newlyUnlockedAchievements || [];
  delete checked.newlyUnlockedAchievements;

  if (newlyUnlocked.length > 0) {
    const achTxs = newlyUnlocked.map((ach) =>
      createTransactionRecord({
        id: `ach_${ach.id}`,
        type: 'achievement',
        amount: ach.rewardCoins || 0,
        balanceAfter: checked.coins,
        xpAwarded: ach.rewardXp || 50,
        itemKey: `ach_${ach.id}`,
        description: `Achievement: ${ach.name}`,
        serverVerified: Boolean(txRecord.serverVerified),
      })
    );
    checked.coinTransactions = [txRecord, ...achTxs, ...(checked.coinTransactions || [])].slice(0, 60);
  } else {
    checked.coinTransactions = [txRecord, ...(checked.coinTransactions || [])].slice(0, 60);
  }

  const savedLocal = await savePlayerProfile(checked);

  if (user?.uid) {
    const uid = user.uid;
    const playerRef = doc(db, 'players', uid);
    const lbRef = doc(db, 'leaderboard', uid);
    const txRef = doc(db, 'players', uid, 'transactions', txRecord.id);

    try {
      await runTransaction(db, async (tx) => {
        const [pSnap, lbSnap, existingTxSnap] = await Promise.all([
          tx.get(playerRef),
          tx.get(lbRef),
          tx.get(txRef),
        ]);
        if (existingTxSnap.exists()) {
          throw new Error('duplicate_transaction');
        }
        const curData = pSnap.exists() ? pSnap.data() : null;
        const curLbData = lbSnap.exists() ? lbSnap.data() : null;

        const payload = buildPlayerDocPayload(savedLocal, uid, curData, { isCreate: !pSnap.exists() });
        const lbPayload = buildLeaderboardPayload(savedLocal, uid, curLbData);

        tx.set(playerRef, payload, { merge: pSnap.exists() });
        tx.set(lbRef, lbPayload, { merge: lbSnap.exists() });
        tx.set(txRef, {
          uid,
          txId: txRecord.id,
          type: txRecord.type,
          amount: sanitizeNumberInt(txRecord.amount, -500000, 5000),
          balanceAfter: sanitizeNumberInt(savedLocal.coins, 0, 50000000),
          xpAwarded: sanitizeNumberInt(txRecord.xpAwarded, 0, 50000),
          itemKey: String(txRecord.itemKey || '').slice(0, 64),
          description: String(txRecord.description || '').slice(0, 96),
          serverVerified: Boolean(txRecord.serverVerified),
          createdAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (String(err?.message).includes('duplicate_transaction')) {
        return { ok: false, duplicate: true, profile: savedLocal, newlyUnlocked };
      }
      if (isPermissionDeniedError(err)) {
        console.warn('Firestore Transaction Permission Notice:', buildFirestoreErrorInfo(err, OperationType.WRITE, `players/${uid}/transactions/${txRecord.id}`));
      }
    }
  }

  return { ok: true, profile: savedLocal, newlyUnlocked };
}

export async function executeVerifiedPurchase({
  profile,
  kind,
  items = [],
  category = '',
  itemId = '',
  currentUpgradeLevel = 0,
  respawnCount = 0,
  survivalTime = 0,
  customFaceCfg = null,
}) {
  const user = auth.currentUser;
  const txId = makeTxId('buy');
  const prevLevel = computeLevelState(profile.xp || 0).level;

  let serverReceipt = null;
  if (user) {
    serverReceipt = await callBackendValidation('/api/progression/validate-purchase', {
      txId,
      kind,
      items,
      category,
      itemId,
      currentUpgradeLevel,
      respawnCount,
      survivalTime,
    });
    if (serverReceipt && serverReceipt.ok === false) {
      return { ok: false, error: serverReceipt.error || 'Purchase validation failed' };
    }
  }

  let coinCost = 0;
  let xpAwarded = 0;
  let itemKey = '';
  let description = '';
  let nextProfile = { ...profile };

  if (kind === 'customization_bundle') {
    for (const entry of items) {
      const c = getCanonicalCatalogItem(entry.category, entry.itemId);
      if (!c || c.coinCost <= 0) return { ok: false, error: 'Invalid customization item' };
      coinCost += c.coinCost;
    }
    xpAwarded = serverReceipt?.xpAwarded ?? Math.max(20, Math.round(coinCost * 0.45 + Math.sqrt(coinCost) * 1.8));
    coinCost = serverReceipt?.coinCost ?? coinCost;
    itemKey = serverReceipt?.itemKey || 'customization_bundle';
    description = serverReceipt?.description || 'Custom Look Bundle';

    if ((profile.coins || 0) < coinCost) {
      return { ok: false, error: 'Not enough coins' };
    }

    const unlockedFaces = new Set(profile.unlockedFaces || [0]);
    const unlockedEyes = new Set(profile.unlockedEyes || [11]);
    const unlockedEmojis = new Set(profile.unlockedEmojis || [0]);
    const purchased = {
      faces: new Set(profile.purchasedCustomization?.faces || []),
      eyes: new Set(profile.purchasedCustomization?.eyes || []),
      emojis: new Set(profile.purchasedCustomization?.emojis || []),
    };

    for (const entry of items) {
      const idx = Math.floor(Number(entry.itemId));
      if (entry.category === 'face') {
        unlockedFaces.add(idx);
        purchased.faces.add(idx);
      } else if (entry.category === 'eyes') {
        unlockedEyes.add(idx);
        purchased.eyes.add(idx);
      } else if (entry.category === 'emoji') {
        unlockedEmojis.add(idx);
        purchased.emojis.add(idx);
      }
    }

    nextProfile = {
      ...nextProfile,
      coins: (profile.coins || 0) - coinCost,
      totalSpentCoins: (profile.totalSpentCoins || 0) + coinCost,
      xp: (profile.xp || 0) + xpAwarded,
      unlockedFaces: Array.from(unlockedFaces),
      unlockedEyes: Array.from(unlockedEyes),
      unlockedEmojis: Array.from(unlockedEmojis),
      purchasedCustomization: {
        faces: Array.from(purchased.faces),
        eyes: Array.from(purchased.eyes),
        emojis: Array.from(purchased.emojis),
      },
      customFace: customFaceCfg || profile.customFace,
    };
  } else if (kind === 'catalog_item') {
    const canonical = getCanonicalCatalogItem(category, itemId, currentUpgradeLevel);
    if (!canonical || canonical.coinCost <= 0) return { ok: false, error: 'Invalid catalog item' };

    coinCost = serverReceipt?.coinCost ?? canonical.coinCost;
    xpAwarded = serverReceipt?.xpAwarded ?? canonical.xpReward;
    itemKey = serverReceipt?.itemKey || `${category}_${canonical.itemId}`;
    description = serverReceipt?.description || `Unlocked ${canonical.name}`;

    if ((profile.coins || 0) < coinCost) {
      return { ok: false, error: 'Not enough coins' };
    }

    nextProfile = {
      ...nextProfile,
      coins: (profile.coins || 0) - coinCost,
      totalSpentCoins: (profile.totalSpentCoins || 0) + coinCost,
      xp: (profile.xp || 0) + xpAwarded,
    };

    if (category === 'skin') {
      nextProfile.unlockedSkins = Array.from(new Set([...(profile.unlockedSkins || ['molten_edge']), canonical.itemId]));
      nextProfile.selectedSkin = canonical.itemId;
    } else if (category === 'map') {
      nextProfile.unlockedMaps = filterValidMapIds([...(profile.unlockedMaps || []), canonical.itemId]);
      nextProfile.selectedMap = canonical.itemId;
    } else if (category === 'character') {
      nextProfile.unlockedCharacters = Array.from(
        new Set([...(profile.unlockedCharacters || ['crimson_knight']), canonical.itemId])
      );
      nextProfile.selectedCharacter = canonical.itemId;
    } else if (category === 'upgrade') {
      const nextProgress = { ...(profile.adProgress || {}) };
      delete nextProgress[`upg_${canonical.itemId}`];
      nextProfile.adProgress = nextProgress;
      nextProfile.shopUpgrades = {
        ...(profile.shopUpgrades || {}),
        [canonical.itemId]: canonical.nextLevel,
      };
    }
  } else if (kind === 'respawn') {
    coinCost =
      serverReceipt?.coinCost ??
      40 + Math.floor(respawnCount || 0) * 35 + Math.floor((survivalTime || 0) / 45) * 15;
    xpAwarded = serverReceipt?.xpAwarded ?? 10;
    itemKey = serverReceipt?.itemKey || `respawn_${respawnCount + 1}`;
    description = serverReceipt?.description || `Arena Respawn #${respawnCount + 1}`;

    if ((profile.coins || 0) < coinCost) {
      return { ok: false, error: 'Not enough coins' };
    }

    nextProfile = {
      ...nextProfile,
      coins: (profile.coins || 0) - coinCost,
      totalSpentCoins: (profile.totalSpentCoins || 0) + coinCost,
      xp: (profile.xp || 0) + xpAwarded,
    };
  } else {
    return { ok: false, error: 'Unsupported purchase type' };
  }

  const normalized = normalizeAndReconcileProfile(nextProfile);
  const txRecord = createTransactionRecord({
    id: txId,
    type: kind === 'respawn' ? 'respawn' : 'purchase',
    amount: -coinCost,
    balanceAfter: normalized.coins,
    xpAwarded,
    itemKey,
    description,
    serverVerified: Boolean(serverReceipt?.verified),
  });

  const committed = await commitTransactionAndProfile({ user, nextProfile: normalized, txRecord });
  if (!committed.ok) return committed;

  const newLevel = computeLevelState(committed.profile.xp).level;
  await trackGameEvent('spend_virtual_currency', {
    item_name: itemKey,
    value: coinCost,
    virtual_currency_name: 'coins',
    xp_awarded: xpAwarded,
    account_level: newLevel,
  });

  return {
    ok: true,
    profile: committed.profile,
    xpAwarded,
    coinCost,
    previousLevel: prevLevel,
    newLevel,
    leveledUp: newLevel > prevLevel,
    newlyUnlocked: committed.newlyUnlocked,
  };
}

export async function executeVerifiedRewardClaim({
  profile,
  rewardType,
  category = '',
  itemId = '',
  currentUpgradeLevel = 0,
  nextAdCount = 1,
}) {
  const user = auth.currentUser;
  const txId = makeTxId('rew');
  const prevLevel = computeLevelState(profile.xp || 0).level;

  let serverReceipt = null;
  if (user) {
    serverReceipt = await callBackendValidation('/api/progression/validate-reward', {
      txId,
      rewardType,
      category,
      itemId,
      currentUpgradeLevel,
      nextAdCount,
    });
    if (serverReceipt && serverReceipt.ok === false) {
      return { ok: false, error: serverReceipt.error || 'Reward validation failed' };
    }
  }

  let coinAmount = 0;
  let xpAwarded = 0;
  let itemKey = '';
  let description = '';
  let nextProfile = { ...profile };

  if (rewardType === 'ad_coins_250') {
    coinAmount = serverReceipt?.coinAmount ?? 250;
    xpAwarded = serverReceipt?.xpAwarded ?? 15;
    itemKey = 'ad_coins_250';
    description = serverReceipt?.description || 'Rewarded Video (+250 Coins)';
    nextProfile = {
      ...profile,
      coins: (profile.coins || 0) + coinAmount,
      xp: (profile.xp || 0) + xpAwarded,
    };
  } else if (rewardType === 'ad_unlock') {
    const canonical = getCanonicalCatalogItem(category, itemId, currentUpgradeLevel);
    if (!canonical) return { ok: false, error: 'Item not found' };
    const requiredAds = Math.max(1, canonical.adCost || 1);
    const unlockedNow = serverReceipt?.unlockedNow ?? nextAdCount >= requiredAds;
    xpAwarded = serverReceipt?.xpAwarded ?? (unlockedNow ? Math.max(25, Math.round((canonical.coinCost || 100) * 0.3)) : 10);
    itemKey = `${category}_${canonical.itemId}`;
    description =
      serverReceipt?.description ||
      (unlockedNow ? `Ad Unlocked ${canonical.name}` : `${canonical.name} (${nextAdCount}/${requiredAds} Ads)`);

    const nextProgress = { ...(profile.adProgress || {}) };
    const progKey =
      category === 'map'
        ? `map_${canonical.itemId}`
        : category === 'skin'
        ? `skin_${canonical.itemId}`
        : category === 'character'
        ? `char_${canonical.itemId}`
        : `upg_${canonical.itemId}`;

    if (unlockedNow) {
      delete nextProgress[progKey];
    } else {
      nextProgress[progKey] = nextAdCount;
    }

    nextProfile = {
      ...profile,
      xp: (profile.xp || 0) + xpAwarded,
      adProgress: nextProgress,
    };

    if (unlockedNow) {
      if (category === 'map') {
        nextProfile.unlockedMaps = filterValidMapIds([...(profile.unlockedMaps || []), canonical.itemId]);
        nextProfile.selectedMap = canonical.itemId;
      } else if (category === 'skin') {
        nextProfile.unlockedSkins = Array.from(new Set([...(profile.unlockedSkins || ['molten_edge']), canonical.itemId]));
        nextProfile.selectedSkin = canonical.itemId;
      } else if (category === 'character') {
        nextProfile.unlockedCharacters = Array.from(
          new Set([...(profile.unlockedCharacters || ['crimson_knight']), canonical.itemId])
        );
        nextProfile.selectedCharacter = canonical.itemId;
      } else if (category === 'upgrade') {
        nextProfile.shopUpgrades = {
          ...(profile.shopUpgrades || {}),
          [canonical.itemId]: canonical.nextLevel,
        };
      }
    }
  } else {
    return { ok: false, error: 'Unsupported reward claim' };
  }

  const normalized = normalizeAndReconcileProfile(nextProfile);
  const txRecord = createTransactionRecord({
    id: txId,
    type: rewardType === 'ad_coins_250' ? 'ad_reward' : 'ad_unlock',
    amount: coinAmount,
    balanceAfter: normalized.coins,
    xpAwarded,
    itemKey,
    description,
    serverVerified: Boolean(serverReceipt?.verified),
  });

  const committed = await commitTransactionAndProfile({ user, nextProfile: normalized, txRecord });
  if (!committed.ok) return committed;

  const newLevel = computeLevelState(committed.profile.xp).level;
  await trackGameEvent('earn_virtual_currency', {
    virtual_currency_name: 'coins',
    value: coinAmount,
    item_name: itemKey,
    xp_awarded: xpAwarded,
  });

  return {
    ok: true,
    profile: committed.profile,
    coinAmount,
    xpAwarded,
    previousLevel: prevLevel,
    newLevel,
    leveledUp: newLevel > prevLevel,
    newlyUnlocked: committed.newlyUnlocked,
  };
}

export async function executeVerifiedMatchSubmission({ profile, summary, isVictory = false }) {
  const user = auth.currentUser;
  const txId = makeTxId('match');
  const prevLevel = computeLevelState(profile.xp || 0).level;

  let serverReceipt = null;
  if (user) {
    serverReceipt = await callBackendValidation('/api/progression/validate-match', {
      txId,
      username: profile.username,
      characterId: profile.selectedCharacter,
      score: summary.score || 0,
      survivalTime: summary.survivalTime || 0,
      kills: summary.kills || 0,
      bossKills: summary.bossKills || 0,
      pvpKills: summary.pvpKills || 0,
      coinsCollected: summary.coinsEarned || 0,
      maxBlades: summary.maxBlades || 2,
      isVictory,
    });
    if (serverReceipt && serverReceipt.ok === false) {
      return { ok: false, error: serverReceipt.error };
    }
  }

  const coinsEarned = serverReceipt?.coinAmount ?? Math.max(0, Math.floor(summary.coinsEarned || 0));
  const xpEarned = serverReceipt?.xpAwarded ?? Math.max(15, Math.floor(summary.xpEarned || 0));
  const kills = Math.max(0, Math.floor(summary.kills || 0));
  const bossKills = Math.max(0, Math.floor(summary.bossKills || 0));
  const pvpKills = Math.max(0, Math.floor(summary.pvpKills || 0));
  const score = Math.max(0, Math.floor(summary.score || 0));
  const survivalTime = Math.max(0, Math.floor(summary.survivalTime || 0));
  const maxBlades = Math.max(2, Math.floor(summary.maxBlades || 2));

  const nextProfile = normalizeAndReconcileProfile({
    ...profile,
    matchesPlayed: (profile.matchesPlayed || 0) + 1,
    coins: (profile.coins || 0) + coinsEarned,
    xp: (profile.xp || 0) + xpEarned,
    bestScore: Math.max(profile.bestScore || 0, score),
    bestTime: Math.max(profile.bestTime || 0, survivalTime),
    bestKills: Math.max(profile.bestKills || 0, kills),
    totalKills: (profile.totalKills || 0) + kills,
    totalBossKills: (profile.totalBossKills || 0) + bossKills,
    totalPvpKills: (profile.totalPvpKills || 0) + pvpKills,
    maxBlades: Math.max(profile.maxBlades || 2, maxBlades),
  });

  const txRecord = createTransactionRecord({
    id: txId,
    type: 'match_reward',
    amount: coinsEarned,
    balanceAfter: nextProfile.coins,
    xpAwarded: xpEarned,
    itemKey: isVictory ? 'match_victory' : 'match_run',
    description: serverReceipt?.description || `Arena Match (${kills} Kills · ${score} pts)`,
    serverVerified: Boolean(serverReceipt?.verified),
  });

  const committed = await commitTransactionAndProfile({ user, nextProfile, txRecord });
  if (!committed.ok) return committed;

  const newLevel = computeLevelState(committed.profile.xp).level;
  await trackGameEvent('post_score', {
    score,
    kills,
    victory: isVictory,
    account_level: newLevel,
    xp_awarded: xpEarned,
  });

  return {
    ok: true,
    profile: committed.profile,
    coinsEarned,
    xpEarned,
    previousLevel: prevLevel,
    newLevel,
    leveledUp: newLevel > prevLevel,
    newlyUnlocked: committed.newlyUnlocked,
  };
}

export function subscribeLeaderboard(metric = 'accountLevel', limitCount = 25, onUpdate, onError) {
  const validFields = new Set(['accountLevel', 'totalKills', 'bestScore', 'collectionValue']);
  const orderField = validFields.has(metric) ? metric : 'accountLevel';
  const q = query(collection(db, 'leaderboard'), orderBy(orderField, 'desc'), limit(limitCount));

  return onSnapshot(
    q,
    (snapshot) => {
      const currentUid = auth.currentUser?.uid || '';
      const entries = snapshot.docs.map((d) => {
        const data = d.data() || {};
        return {
          uid: d.id,
          name: data.name || 'Warrior',
          accountLevel: Math.max(1, Number(data.accountLevel || 1)),
          xp: Math.max(0, Number(data.xp || 0)),
          rankTitle: data.rankTitle || 'Recruit',
          characterId: data.characterId || 'crimson_knight',
          skinId: data.skinId || 'molten_edge',
          colorTheme: data.colorTheme || 'crimson',
          collectionValue: Math.max(0, Number(data.collectionValue || 0)),
          bestScore: Math.max(0, Number(data.bestScore || 0)),
          bestTime: Math.max(0, Number(data.bestTime || 0)),
          bestKills: Math.max(0, Number(data.bestKills || 0)),
          totalKills: Math.max(0, Number(data.totalKills || 0)),
          bossesDefeated: Math.max(0, Number(data.bossesDefeated || 0)),
          pvpKills: Math.max(0, Number(data.pvpKills || 0)),
          matchesPlayed: Math.max(0, Number(data.matchesPlayed || 0)),
          achievementsCount: Math.max(0, Number(data.achievementsCount || 0)),
          isCurrentUser: Boolean(currentUid && d.id === currentUid),
          updatedAt: data.updatedAt?.toMillis?.() || Date.now(),
        };
      });
      onUpdate?.(entries);
    },
    (err) => {
      if (isPermissionDeniedError(err)) {
        console.warn('Leaderboard Permission Notice:', buildFirestoreErrorInfo(err, OperationType.LIST, 'leaderboard'));
      }
      onError?.(err);
    }
  );
}

export function subscribeCloudPlayerLevel(uid, onLevelUpdate, onError) {
  if (!uid) return () => {};
  const playerRef = doc(db, 'players', uid);
  return onSnapshot(
    playerRef,
    (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data() || {};
      const rawXp = Math.max(0, Math.floor(Number(data.xp || 0)));
      const derivedLevel = computeLevelState(rawXp).level;
      const savedLevel = Math.max(1, Math.min(200, Math.floor(Number(data.accountLevel || 1))));
      const accountLevel = Math.max(savedLevel, derivedLevel);
      const xp = Math.max(rawXp, getTotalXpForLevel(accountLevel));
      onLevelUpdate?.({ xp, accountLevel });
    },
    (err) => {
      if (isPermissionDeniedError(err)) {
        console.warn('Player Level Sync Notice:', buildFirestoreErrorInfo(err, OperationType.GET, `players/${uid}`));
      }
      onError?.(err);
    }
  );
}

export async function fetchCoinTransactions(uid, maxCount = 30) {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'players', uid, 'transactions'),
      orderBy('createdAt', 'desc'),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: data.txId || d.id,
        type: data.type || 'purchase',
        amount: Number(data.amount || 0),
        balanceAfter: Number(data.balanceAfter || 0),
        xpAwarded: Number(data.xpAwarded || 0),
        itemKey: data.itemKey || '',
        description: data.description || '',
        serverVerified: Boolean(data.serverVerified),
        createdAt: data.createdAt?.toMillis?.() || Date.now(),
      };
    });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn(
        'Coin Ledger Permission Notice:',
        buildFirestoreErrorInfo(err, OperationType.LIST, `players/${uid}/transactions`)
      );
    }
    throw err;
  }
}
