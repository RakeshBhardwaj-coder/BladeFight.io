import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  PROGRESSION_ACHIEVEMENTS,
  computeAdUnlockProgressionXp,
  computePurchaseProgressionXp,
  getCanonicalCatalogItem,
} from '../../src/data/ProgressionSystem.js';
import { leaderboardStore } from '../leaderboard/LeaderboardStore.js';

function loadFirebaseProjectId() {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    if (parsed?.projectId) return String(parsed.projectId);
  } catch {
    // Fall back to env var if config file is missing
  }
  return process.env.FIREBASE_PROJECT_ID || '';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const FIREBASE_ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
const SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const SIGNING_KEY = process.env.PROGRESSION_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

let cachedCerts = null;
let certsExpiresAt = 0;

const seenNonces = new Map(); // key: `${uid}:${txId}` -> expiresAt
const adCoinHistory = new Map(); // key: uid -> { lastClaimAt, windowStart, count }
const claimedAchievementsByUid = new Map(); // key: uid -> Set<achievementId>

function pruneCaches(now = Date.now()) {
  if (seenNonces.size > 5000) {
    for (const [k, exp] of seenNonces.entries()) {
      if (exp <= now) seenNonces.delete(k);
    }
  }
}

function parseMaxAgeSeconds(cacheControl = '') {
  const m = /max-age=(\d+)/i.exec(String(cacheControl || ''));
  return m ? Math.max(60, Number(m[1])) : 3600;
}

async function fetchGoogleCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < certsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(SECURE_TOKEN_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${resp.status})`);
  }
  const json = await resp.json();
  const maxAge = parseMaxAgeSeconds(resp.headers.get('cache-control'));
  cachedCerts = json;
  certsExpiresAt = now + maxAge * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson(segment) {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const raw = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(raw);
}

async function verifyFirebaseIdToken(idToken) {
  if (typeof idToken !== 'string' || idToken.length < 32 || idToken.length > 8192) {
    throw new Error('Missing or malformed Firebase ID token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key id');
  }

  let certs = await fetchGoogleCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGoogleCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Unknown Firebase signing certificate');
  }

  const sigNormalized = signatureB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigPadded = sigNormalized + '='.repeat((4 - (sigNormalized.length % 4)) % 4);
  const signatureBuf = Buffer.from(sigPadded, 'base64');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSig = verifier.verify(pem, signatureBuf);
  if (!validSig) {
    throw new Error('Invalid Firebase token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== FIREBASE_ISSUER) {
    throw new Error('Token issuer mismatch');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Expired Firebase token');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at time');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    isAnonymous: payload?.firebase?.sign_in_provider === 'anonymous',
  };
}

function isValidTxId(txId) {
  return typeof txId === 'string' && /^[a-zA-Z0-9_-]{6,128}$/.test(txId);
}

function claimNonce(uid, txId) {
  const now = Date.now();
  pruneCaches(now);
  const key = `${uid}:${txId}`;
  const existing = seenNonces.get(key);
  if (existing && existing > now) {
    return false;
  }
  seenNonces.set(key, now + 1000 * 60 * 30);
  return true;
}

function signReceipt(payload) {
  const canonical = JSON.stringify(payload);
  return crypto.createHmac('sha256', SIGNING_KEY).update(canonical).digest('hex');
}

async function requireFirebaseAuth(req, res, next) {
  const authHeader = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    req.firebaseUser = await verifyFirebaseIdToken(match[1].trim());
    next();
  } catch (err) {
    res.status(401).json({ error: err?.message || 'Invalid Firebase authentication token' });
  }
}

export function createProgressionRouter() {
  const router = express.Router();
  router.use(requireFirebaseAuth);

  // Validate purchases against canonical catalog prices & award proportional progression XP
  router.post('/validate-purchase', (req, res) => {
    const uid = req.firebaseUser.uid;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const txId = body.txId;
    if (!isValidTxId(txId)) {
      res.status(400).json({ error: 'Invalid transaction ID' });
      return;
    }

    const kind = String(body.kind || '');

    if (kind === 'customization_bundle') {
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0 || rawItems.length > 3) {
        res.status(400).json({ error: 'Invalid customization bundle' });
        return;
      }

      const seenCategories = new Set();
      const verifiedItems = [];
      let totalCoinCost = 0;

      for (const rawItem of rawItems) {
        const category = String(rawItem?.category || '');
        if (!['face', 'eyes', 'emoji'].includes(category) || seenCategories.has(category)) {
          res.status(400).json({ error: 'Duplicate or unsupported customization category' });
          return;
        }
        seenCategories.add(category);
        const canonical = getCanonicalCatalogItem(category, rawItem?.itemId);
        if (!canonical || canonical.coinCost <= 0) {
          res.status(400).json({ error: 'Invalid or free customization item' });
          return;
        }
        totalCoinCost += canonical.coinCost;
        verifiedItems.push(canonical);
      }

      if (!claimNonce(uid, txId)) {
        res.status(409).json({ error: 'Duplicate purchase transaction' });
        return;
      }

      const xpAwarded = computePurchaseProgressionXp(totalCoinCost);
      const itemKey = verifiedItems.map((i) => `${i.category}_${i.itemId}`).join('+').slice(0, 64);
      const description = verifiedItems.map((i) => i.name).join(' + ').slice(0, 96);
      const receipt = {
        verified: true,
        txId,
        uid,
        type: 'purchase',
        coinCost: totalCoinCost,
        xpAwarded,
        itemKey,
        description,
        items: verifiedItems,
        issuedAt: Date.now(),
      };
      receipt.signature = signReceipt(receipt);
      res.json(receipt);
      return;
    }

    if (kind === 'catalog_item') {
      const category = String(body.category || '');
      if (!['skin', 'map', 'character', 'upgrade'].includes(category)) {
        res.status(400).json({ error: 'Invalid catalog category' });
        return;
      }
      const canonical = getCanonicalCatalogItem(category, body.itemId, body.currentUpgradeLevel);
      if (!canonical || canonical.coinCost <= 0) {
        res.status(400).json({ error: 'Invalid or non-purchasable catalog item' });
        return;
      }

      if (!claimNonce(uid, txId)) {
        res.status(409).json({ error: 'Duplicate purchase transaction' });
        return;
      }

      const xpAwarded = computePurchaseProgressionXp(canonical.coinCost);
      const itemKey = `${category}_${canonical.itemId}`.slice(0, 64);
      const receipt = {
        verified: true,
        txId,
        uid,
        type: 'purchase',
        coinCost: canonical.coinCost,
        xpAwarded,
        itemKey,
        description: `Unlocked ${canonical.name}`.slice(0, 96),
        item: canonical,
        issuedAt: Date.now(),
      };
      receipt.signature = signReceipt(receipt);
      res.json(receipt);
      return;
    }

    if (kind === 'respawn') {
      const respawnCount = Math.max(0, Math.min(20, Math.floor(Number(body.respawnCount) || 0)));
      const survivalTime = Math.max(0, Math.min(3600, Math.floor(Number(body.survivalTime) || 0)));
      const coinCost = 40 + respawnCount * 35 + Math.floor(survivalTime / 45) * 15;

      if (!claimNonce(uid, txId)) {
        res.status(409).json({ error: 'Duplicate respawn transaction' });
        return;
      }

      const receipt = {
        verified: true,
        txId,
        uid,
        type: 'respawn',
        coinCost,
        xpAwarded: 10,
        itemKey: `respawn_${respawnCount + 1}`,
        description: `Arena Respawn #${respawnCount + 1}`,
        issuedAt: Date.now(),
      };
      receipt.signature = signReceipt(receipt);
      res.json(receipt);
      return;
    }

    res.status(400).json({ error: 'Unsupported purchase kind' });
  });

  // Validate rewarded ad coin payouts, ad unlocks, and achievement claims against duplicate requests
  router.post('/validate-reward', (req, res) => {
    const uid = req.firebaseUser.uid;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const txId = body.txId;
    if (!isValidTxId(txId)) {
      res.status(400).json({ error: 'Invalid transaction ID' });
      return;
    }

    const rewardType = String(body.rewardType || '');
    const now = Date.now();

    if (rewardType === 'ad_coins_250') {
      const hist = adCoinHistory.get(uid) || { lastClaimAt: 0, windowStart: now, count: 0 };
      if (now - hist.lastClaimAt < 4000) {
        res.status(429).json({ error: 'Reward cooldown active — wait a few seconds' });
        return;
      }
      if (now - hist.windowStart > 3600 * 1000) {
        hist.windowStart = now;
        hist.count = 0;
      }
      if (hist.count >= 40) {
        res.status(429).json({ error: 'Hourly rewarded ad limit reached' });
        return;
      }
      if (!claimNonce(uid, txId)) {
        res.status(409).json({ error: 'Duplicate coin reward blocked' });
        return;
      }

      hist.lastClaimAt = now;
      hist.count += 1;
      adCoinHistory.set(uid, hist);

      const receipt = {
        verified: true,
        txId,
        uid,
        type: 'ad_reward',
        coinAmount: 250,
        xpAwarded: 15,
        itemKey: 'ad_coins_250',
        description: 'Rewarded Video (+250 Coins)',
        issuedAt: now,
      };
      receipt.signature = signReceipt(receipt);
      res.json(receipt);
      return;
    }

    if (rewardType === 'ad_unlock') {
      const category = String(body.category || '');
      if (!['skin', 'map', 'character', 'upgrade'].includes(category)) {
        res.status(400).json({ error: 'Invalid ad unlock category' });
        return;
      }
      const canonical = getCanonicalCatalogItem(category, body.itemId, body.currentUpgradeLevel);
      if (!canonical) {
        res.status(400).json({ error: 'Item not found' });
        return;
      }

      const nextAdCount = Math.max(1, Math.floor(Number(body.nextAdCount) || 1));
      const requiredAds = Math.max(1, canonical.adCost || 1);
      const unlockedNow = nextAdCount >= requiredAds;

      if (!claimNonce(uid, txId)) {
        res.status(409).json({ error: 'Duplicate ad unlock claim blocked' });
        return;
      }

      const xpAwarded = unlockedNow
        ? computeAdUnlockProgressionXp(canonical.coinCost || 100)
        : 10;

      const receipt = {
        verified: true,
        txId,
        uid,
        type: 'ad_unlock',
        coinAmount: 0,
        unlockedNow,
        xpAwarded,
        itemKey: `${category}_${canonical.itemId}`.slice(0, 64),
        description: unlockedNow
          ? `Ad Unlocked ${canonical.name}`.slice(0, 96)
          : `${canonical.name} Ad Progress (${nextAdCount}/${requiredAds})`.slice(0, 96),
        issuedAt: now,
      };
      receipt.signature = signReceipt(receipt);
      res.json(receipt);
      return;
    }

    if (rewardType === 'achievement') {
      const achId = String(body.achievementId || '');
      const ach = PROGRESSION_ACHIEVEMENTS.find((a) => a.id === achId);
      if (!ach) {
        res.status(400).json({ error: 'Unknown achievement' });
        return;
      }
      const metricValue = Number(body.metricValue || 0);
      if (metricValue < ach.target) {
        res.status(400).json({ error: 'Achievement target not met' });
        return;
      }

      let claimedSet = claimedAchievementsByUid.get(uid);
      if (!claimedSet) {
        claimedSet = new Set();
        claimedAchievementsByUid.set(uid, claimedSet);
      }
      if (claimedSet.has(achId) || !claimNonce(uid, txId)) {
        res.status(409).json({ error: 'Achievement reward already claimed' });
        return;
      }
      claimedSet.add(achId);

      const receipt = {
        verified: true,
        txId,
        uid,
        type: 'achievement',
        coinAmount: Math.max(0, Math.floor(ach.rewardCoins || 0)),
        xpAwarded: Math.max(0, Math.floor(ach.rewardXp || 50)),
        itemKey: `ach_${ach.id}`.slice(0, 64),
        description: `Achievement: ${ach.name}`.slice(0, 96),
        issuedAt: now,
      };
      receipt.signature = signReceipt(receipt);
      res.json(receipt);
      return;
    }

    res.status(400).json({ error: 'Unsupported rewardType' });
  });

  // Validate post-match coin & XP payouts to prevent inflated match submissions
  router.post('/validate-match', (req, res) => {
    const uid = req.firebaseUser.uid;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const txId = body.txId;
    if (!isValidTxId(txId)) {
      res.status(400).json({ error: 'Invalid transaction ID' });
      return;
    }
    if (!claimNonce(uid, txId)) {
      res.status(409).json({ error: 'Duplicate match reward blocked' });
      return;
    }

    const survivalTime = Math.max(0, Math.min(1800, Math.floor(Number(body.survivalTime) || 0)));
    const rawScore = Math.max(0, Math.min(250000, Math.floor(Number(body.score) || 0)));
    const kills = Math.max(0, Math.min(Math.max(40, Math.ceil(survivalTime * 2 + 15)), Math.floor(Number(body.kills) || 0)));
    const bossKills = Math.max(0, Math.min(25, Math.floor(Number(body.bossKills) || 0)));
    const pvpKills = Math.max(0, Math.min(kills, Math.floor(Number(body.pvpKills) || 0)));
    const maxBlades = Math.max(2, Math.min(50, Math.floor(Number(body.maxBlades) || 2)));
    const isVictory = Boolean(body.isVictory);
    const coinsCollected = Math.max(0, Math.min(2000, Math.floor(Number(body.coinsCollected) || 0)));

    const computedCoins = Math.min(
      3000,
      Math.max(
        isVictory ? 40 : rawScore > 0 || kills > 0 ? 10 : 0,
        coinsCollected + Math.floor(rawScore / 38) + (isVictory ? 50 : 0)
      )
    );
    const computedXp = Math.min(
      2500,
      Math.max(
        15,
        Math.round(
          rawScore / 10 +
            kills * 8 +
            bossKills * 35 +
            Math.min(300, survivalTime) * 0.25 +
            (isVictory ? 80 : 0)
        )
      )
    );

    if (body.username) {
      leaderboardStore.recordMatchResult({
        name: String(body.username).slice(0, 16),
        score: rawScore,
        survivalTime,
        kills,
        bossKills,
        characterId: String(body.characterId || 'crimson_knight').slice(0, 64),
        authoritative: false,
      });
    }

    const receipt = {
      verified: true,
      txId,
      uid,
      type: 'match_reward',
      coinAmount: computedCoins,
      xpAwarded: computedXp,
      itemKey: isVictory ? 'match_victory' : 'match_run',
      description: isVictory
        ? `Arena Victory (${kills} Kills)`
        : `Arena Match (${kills} Kills · ${rawScore} pts)`,
      summary: {
        score: rawScore,
        survivalTime,
        kills,
        bossKills,
        pvpKills,
        maxBlades,
        coinsEarned: computedCoins,
        xpEarned: computedXp,
        isVictory,
      },
      issuedAt: Date.now(),
    };
    receipt.signature = signReceipt(receipt);
    res.json(receipt);
  });

  return router;
}
