// Custom Face Sprite Sheet Processor & Compositor
// Handles 1536x1024 Face Base Shapes (7x5), 702x468 Eye Expressions (5x4), and 483x322 Mouth Expressions (5x5)
import { drawDefaultSmileyFace } from './CartoonArt.js';

export const FACE_SHEET_SPEC = {
  key: 'faces',
  label: 'Face Base Shapes',
  width: 1536,
  height: 1024,
  cols: 7,
  rows: 5,
  count: 35,
  defaultUrl: './assets/customizer/face_base_shapes.svg',
  downloadName: 'Cartoon Face Base Shape Collection.png',
};

export const EYE_SHEET_SPEC = {
  key: 'eyes',
  label: 'Eye Expressions',
  width: 702,
  height: 468,
  cols: 5,
  rows: 4,
  count: 20,
  defaultUrl: './assets/customizer/eye_expressions.svg',
  downloadName: 'Cartoon Eye Expression Sprite Sheet.png',
};

export const MOUTH_SHEET_SPEC = {
  key: 'mouths',
  label: 'Mouth Expressions',
  width: 483,
  height: 322,
  cols: 5,
  rows: 5,
  count: 25,
  defaultUrl: './assets/customizer/mouth_expressions.svg',
  downloadName: 'Cartoon Mouth Expression Asset Sheet.png',
};

export const FACE_SHAPES_META = [
  { name: 'Circle' },
  { name: 'Oval' },
  { name: 'Rounded Square' },
  { name: 'Squircle' },
  { name: 'Bean' },
  { name: 'Egg' },
  { name: 'Heart', eyeY: -0.02, mouthY: -0.02, eyeScale: 0.9, mouthScale: 0.85 },

  { name: 'Star', eyeScale: 0.78, mouthScale: 0.78 },
  { name: 'Cloud', eyeScale: 0.86, mouthScale: 0.86 },
  { name: 'Fluffy', eyeScale: 0.84, mouthScale: 0.84 },
  { name: 'Pentagon', eyeScale: 0.88, mouthScale: 0.86 },
  { name: 'Hexagon', eyeScale: 0.88, mouthScale: 0.86 },
  { name: 'Octagon', eyeScale: 0.9, mouthScale: 0.88 },
  { name: 'Shield', eyeY: -0.04, mouthY: -0.03, eyeScale: 0.86, mouthScale: 0.84 },

  { name: 'Mouse', eyeY: 0.04, mouthY: 0.04, eyeScale: 0.92, mouthScale: 0.9 },
  { name: 'Cat', eyeY: 0.05, mouthY: 0.05, eyeScale: 0.92, mouthScale: 0.9 },
  { name: 'Fox', eyeY: 0.04, mouthY: 0.04, eyeScale: 0.88, mouthScale: 0.85 },
  { name: 'Bunny', eyeY: 0.09, mouthY: 0.08, eyeScale: 0.84, mouthScale: 0.82 },
  { name: 'Panda', eyeY: 0.04, mouthY: 0.04, eyeScale: 0.92, mouthScale: 0.9 },
  { name: 'Puppy', eyeY: 0.03, mouthY: 0.04, eyeScale: 0.86, mouthScale: 0.86 },
  { name: 'Piggy', eyeY: 0.04, mouthY: 0.04, eyeScale: 0.92, mouthScale: 0.9 },

  { name: 'Cow', eyeY: 0.05, mouthY: 0.05, eyeScale: 0.88, mouthScale: 0.88 },
  { name: 'Tiger', eyeY: 0.04, mouthY: 0.05, eyeScale: 0.86, mouthScale: 0.86 },
  { name: 'Lion', eyeY: 0.03, mouthY: 0.04, eyeScale: 0.76, mouthScale: 0.76 },
  { name: 'Monkey', eyeY: 0.04, mouthY: 0.05, eyeScale: 0.78, mouthScale: 0.78 },
  { name: 'Wolf', eyeY: 0.06, mouthY: 0.06, eyeScale: 0.84, mouthScale: 0.82 },
  { name: 'Chick', eyeY: 0.05, mouthY: 0.05, eyeScale: 0.88, mouthScale: 0.86 },
  { name: 'Penguin', eyeY: 0.05, mouthY: 0.05, eyeScale: 0.86, mouthScale: 0.86 },

  { name: 'Alien', eyeY: 0.06, mouthY: 0.05, eyeScale: 0.86, mouthScale: 0.84 },
  { name: 'Blue Horn', eyeY: 0.05, mouthY: 0.06, eyeScale: 0.82, mouthScale: 0.8 },
  { name: 'Fuzz Beast', eyeY: 0.05, mouthY: 0.06, eyeScale: 0.78, mouthScale: 0.78 },
  { name: 'Slime Drop', eyeY: 0.08, mouthY: 0.07, eyeScale: 0.88, mouthScale: 0.86 },
  { name: 'Robo Helm', eyeY: 0.06, mouthY: 0.06, eyeScale: 0.78, mouthScale: 0.76 },
  { name: 'Hood Mage', eyeY: 0.06, mouthY: 0.06, eyeScale: 0.76, mouthScale: 0.76 },
  { name: 'Royal King', eyeY: 0.08, mouthY: 0.07, eyeScale: 0.88, mouthScale: 0.86 },
];

export const DEFAULT_CUSTOM_FACE_CONFIG = {
  enabled: false,
  faceIndex: 0,
  eyeIndex: 11,
  mouthIndex: 0,
  eyeScale: 1.0,
  eyeY: 0,
  mouthScale: 1.0,
  mouthY: 0,
  faceTint: 'none',
};

export const FACE_TINT_OPTIONS = [
  { id: 'none', label: 'Original', hex: null },
  { id: 'yellow', label: 'Yellow', hex: '#FDE047' },
  { id: 'amber', label: 'Amber', hex: '#F59E0B' },
  { id: 'crimson', label: 'Crimson', hex: '#EF4444' },
  { id: 'emerald', label: 'Emerald', hex: '#10B981' },
  { id: 'sky', label: 'Sky', hex: '#38BDF8' },
  { id: 'violet', label: 'Violet', hex: '#A855F7' },
  { id: 'rose', label: 'Rose', hex: '#F43F5E' },
  { id: 'gold', label: 'Gold', hex: '#FACC15' },
];

export const STARTER_UNLOCKED_FACES = [0];
export const STARTER_UNLOCKED_EYES = [11];
export const STARTER_UNLOCKED_EMOJIS = [0];
export const RANDOM_FACE_COIN_COST = 50;

// Individual coin prices for every Face (35 items: 0..34, sorted by design complexity & rarity)
export const FACE_COIN_PRICES = [
  0,    // 0: Circle (Starter)
  25,   // 1: Oval
  35,   // 2: Rounded Square
  45,   // 3: Squircle
  55,   // 4: Bean
  65,   // 5: Egg
  80,   // 6: Heart
  95,   // 7: Star
  110,  // 8: Cloud
  125,  // 9: Fluffy
  140,  // 10: Pentagon
  155,  // 11: Hexagon
  170,  // 12: Octagon
  190,  // 13: Shield
  210,  // 14: Mouse
  230,  // 15: Cat
  250,  // 16: Fox
  275,  // 17: Bunny
  300,  // 18: Panda
  325,  // 19: Puppy
  350,  // 20: Piggy
  380,  // 21: Cow
  410,  // 22: Tiger
  445,  // 23: Lion
  480,  // 24: Monkey
  520,  // 25: Wolf
  560,  // 26: Chick
  600,  // 27: Penguin
  650,  // 28: Alien
  700,  // 29: Blue Horn
  760,  // 30: Fuzz Beast
  820,  // 31: Slime Drop
  900,  // 32: Robo Helm
  1000, // 33: Hood Mage
  1200, // 34: Royal King
];

// Individual coin prices for every Eye design (20 items: 0..19, index 11 is starter)
export const EYE_COIN_PRICES = [
  45,  // 0
  60,  // 1
  75,  // 2
  90,  // 3
  105, // 4
  120, // 5
  135, // 6
  150, // 7
  170, // 8
  190, // 9
  210, // 10
  0,   // 11 (Starter)
  235, // 12
  260, // 13
  290, // 14
  320, // 15
  360, // 16
  400, // 17
  450, // 18
  520, // 19
];

// Individual coin prices for every Emoji / Facial Expression (25 items: 0..24, index 0 is starter)
export const EMOJI_COIN_PRICES = [
  0,   // 0 (Starter)
  35,  // 1
  50,  // 2
  65,  // 3
  80,  // 4
  95,  // 5
  110, // 6
  125, // 7
  145, // 8
  165, // 9
  185, // 10
  205, // 11
  225, // 12
  250, // 13
  275, // 14
  300, // 15
  330, // 16
  360, // 17
  395, // 18
  430, // 19
  470, // 20
  510, // 21
  560, // 22
  620, // 23
  700, // 24
];

export function getFaceCoinPrice(faceIndex) {
  const idx = Math.max(0, Math.min(FACE_SHEET_SPEC.count - 1, Number(faceIndex) || 0));
  if (STARTER_UNLOCKED_FACES.includes(idx)) return 0;
  return FACE_COIN_PRICES[idx] ?? 50 + idx * 25;
}

export function getEyeCoinPrice(eyeIndex) {
  const idx = Math.max(0, Math.min(EYE_SHEET_SPEC.count - 1, Number(eyeIndex) || 0));
  if (STARTER_UNLOCKED_EYES.includes(idx)) return 0;
  return EYE_COIN_PRICES[idx] ?? 60 + idx * 20;
}

export function getEmojiCoinPrice(emojiIndex) {
  const idx = Math.max(0, Math.min(MOUTH_SHEET_SPEC.count - 1, Number(emojiIndex) || 0));
  if (STARTER_UNLOCKED_EMOJIS.includes(idx)) return 0;
  return EMOJI_COIN_PRICES[idx] ?? 40 + idx * 20;
}

export function getFaceUnlockMeta(faceIndex) {
  const idx = Math.max(0, Math.min(FACE_SHEET_SPEC.count - 1, Number(faceIndex) || 0));
  const unlockCoins = getFaceCoinPrice(idx);
  return {
    index: idx,
    isFree: unlockCoins === 0,
    unlockCoins,
    unlockAds: unlockCoins === 0 ? 0 : 1,
  };
}

export function getEyeUnlockMeta(eyeIndex) {
  const idx = Math.max(0, Math.min(EYE_SHEET_SPEC.count - 1, Number(eyeIndex) || 0));
  const unlockCoins = getEyeCoinPrice(idx);
  return {
    index: idx,
    isFree: unlockCoins === 0,
    unlockCoins,
    unlockAds: unlockCoins === 0 ? 0 : 1,
  };
}

export function getEmojiUnlockMeta(emojiIndex) {
  const idx = Math.max(0, Math.min(MOUTH_SHEET_SPEC.count - 1, Number(emojiIndex) || 0));
  const unlockCoins = getEmojiCoinPrice(idx);
  return {
    index: idx,
    isFree: unlockCoins === 0,
    unlockCoins,
    unlockAds: unlockCoins === 0 ? 0 : 1,
  };
}

export function calculateTotalCustomizationValue(profile) {
  const purchased = profile?.purchasedCustomization;
  const faceIds =
    purchased && Array.isArray(purchased.faces)
      ? Array.from(new Set(purchased.faces))
      : (Array.isArray(profile?.unlockedFaces) ? profile.unlockedFaces : []).filter(
          (id) => !STARTER_UNLOCKED_FACES.includes(id)
        );
  const eyeIds =
    purchased && Array.isArray(purchased.eyes)
      ? Array.from(new Set(purchased.eyes))
      : (Array.isArray(profile?.unlockedEyes) ? profile.unlockedEyes : []).filter(
          (id) => !STARTER_UNLOCKED_EYES.includes(id)
        );
  const emojiIds =
    purchased && Array.isArray(purchased.emojis)
      ? Array.from(new Set(purchased.emojis))
      : (Array.isArray(profile?.unlockedEmojis) ? profile.unlockedEmojis : []).filter(
          (id) => !STARTER_UNLOCKED_EMOJIS.includes(id)
        );

  const faceTotal = faceIds.reduce((sum, id) => sum + getFaceCoinPrice(id), 0);
  const eyeTotal = eyeIds.reduce((sum, id) => sum + getEyeCoinPrice(id), 0);
  const emojiTotal = emojiIds.reduce((sum, id) => sum + getEmojiCoinPrice(id), 0);

  return faceTotal + eyeTotal + emojiTotal;
}

export const CUSTOM_FACE_IMAGE_STORAGE_KEY = 'blade_fight_custom_face_png_v1';
export const CUSTOM_FACE_THEME_STORAGE_KEY = 'blade_fight_custom_face_theme_v1';
const IDB_NAME = 'blade_fight_custom_sheets_v1';
const IDB_STORE = 'sheets';

function openSheetDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCustomSheetToDb(key, dataUrl) {
  try {
    const db = await openSheetDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataUrl, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors gracefully
  }
}

export async function loadCustomSheetFromDb(key) {
  try {
    const db = await openSheetDb();
    const val = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return val;
  } catch {
    return null;
  }
}

export async function clearCustomSheetFromDb(key) {
  try {
    const db = await openSheetDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors gracefully
  }
}

export function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Flood-fills connected white/near-white background pixels starting from edges & grid lines
 * so inner whites (teeth, eye scleras, white faces) stay 100% opaque while outer background becomes transparent.
 */
export function makeSpriteSheetTransparentCanvas(img, targetWidth, targetHeight, forceStripWhite = true) {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  if (!forceStripWhite) return canvas;

  const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const data = imgData.data;
  const total = targetWidth * targetHeight;

  // Check if corners already have transparent pixels; if already transparent, skip flood-fill
  const cornerCoords = [
    0,
    targetWidth - 1,
    (targetHeight - 1) * targetWidth,
    targetHeight * targetWidth - 1,
  ];
  let transparentCorners = 0;
  for (const idx of cornerCoords) {
    if (data[idx * 4 + 3] < 20) transparentCorners += 1;
  }
  if (transparentCorners >= 3) {
    return canvas;
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isBgPixel = (idx) => {
    const off = idx * 4;
    const a = data[off + 3];
    if (a < 20) return true;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    // Near-white low-saturation pixel
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    return minC >= 224 && maxC - minC <= 26;
  };

  const enqueue = (idx) => {
    if (idx < 0 || idx >= total || visited[idx]) return;
    if (!isBgPixel(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  // Seed outer borders
  for (let x = 0; x < targetWidth; x++) {
    enqueue(x);
    enqueue((targetHeight - 1) * targetWidth + x);
  }
  for (let y = 0; y < targetHeight; y++) {
    enqueue(y * targetWidth);
    enqueue(y * targetWidth + (targetWidth - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % targetWidth;
    const y = (idx - x) / targetWidth;
    if (x > 0) enqueue(idx - 1);
    if (x + 1 < targetWidth) enqueue(idx + 1);
    if (y > 0) enqueue(idx - targetWidth);
    if (y + 1 < targetHeight) enqueue(idx + targetWidth);
  }

  // Softly feather 1px fringe around removed background pixels
  for (let y = 1; y < targetHeight - 1; y++) {
    for (let x = 1; x < targetWidth - 1; x++) {
      const idx = y * targetWidth + x;
      if (visited[idx]) continue;
      const off = idx * 4;
      const r = data[off];
      const g = data[off + 1];
      const b = data[off + 2];
      const lum = (r + g + b) / 3;
      if (lum > 195 && Math.max(r, g, b) - Math.min(r, g, b) < 30) {
        if (visited[idx - 1] || visited[idx + 1] || visited[idx - targetWidth] || visited[idx + targetWidth]) {
          data[off + 3] = Math.round(data[off + 3] * Math.max(0, (245 - lum) / 55));
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

const sheetCache = new Map();

export async function loadSheetCanvas(spec, forceReload = false) {
  if (!forceReload && sheetCache.has(spec.key)) {
    return sheetCache.get(spec.key);
  }

  const customDataUrl = await loadCustomSheetFromDb(spec.key);
  const src = customDataUrl || spec.defaultUrl;
  const img = await loadImageElement(src);
  const canvas = makeSpriteSheetTransparentCanvas(img, spec.width, spec.height, Boolean(customDataUrl));
  const result = {
    canvas,
    isCustom: Boolean(customDataUrl),
    cells: sliceSheetCells(canvas, spec),
  };
  sheetCache.set(spec.key, result);
  return result;
}

export async function loadAllCustomizerSheets(forceReload = false) {
  const [faces, eyes, mouths] = await Promise.all([
    loadSheetCanvas(FACE_SHEET_SPEC, forceReload),
    loadSheetCanvas(EYE_SHEET_SPEC, forceReload),
    loadSheetCanvas(MOUTH_SHEET_SPEC, forceReload),
  ]);
  return { faces, eyes, mouths };
}

export async function importCustomSpriteSheet(file, spec) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await loadImageElement(dataUrl);
  const transparentCanvas = makeSpriteSheetTransparentCanvas(img, spec.width, spec.height, true);
  const pngDataUrl = transparentCanvas.toDataURL('image/png');
  await saveCustomSheetToDb(spec.key, pngDataUrl);
  sheetCache.delete(spec.key);
  clearBotFacePoolCache();
  return loadSheetCanvas(spec, true);
}

export async function resetCustomSpriteSheet(spec) {
  await clearCustomSheetFromDb(spec.key);
  sheetCache.delete(spec.key);
  clearBotFacePoolCache();
  return loadSheetCanvas(spec, true);
}

/**
 * Slices a sprite sheet canvas into trimmed transparent sub-canvases for each grid cell.
 */
export function sliceSheetCells(sheetCanvas, spec) {
  const { cols, rows, count } = spec;
  const cw = sheetCanvas.width / cols;
  const ch = sheetCanvas.height / rows;
  const ctx = sheetCanvas.getContext('2d', { willReadFrequently: true });
  const cells = [];

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const sx = Math.floor(col * cw);
    const sy = Math.floor(row * ch);
    const sw = Math.floor((col + 1) * cw) - sx;
    const sh = Math.floor((row + 1) * ch) - sy;

    const rawData = ctx.getImageData(sx, sy, sw, sh);
    const d = rawData.data;

    let minX = sw, minY = sh, maxX = -1, maxY = -1;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (d[(y * sw + x) * 4 + 3] > 14) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const cellCanvas = document.createElement('canvas');
    if (maxX >= minX && maxY >= minY) {
      const tw = maxX - minX + 1;
      const th = maxY - minY + 1;
      cellCanvas.width = tw;
      cellCanvas.height = th;
      const cctx = cellCanvas.getContext('2d');
      cctx.drawImage(sheetCanvas, sx + minX, sy + minY, tw, th, 0, 0, tw, th);
    } else {
      cellCanvas.width = sw;
      cellCanvas.height = sh;
      const cctx = cellCanvas.getContext('2d');
      cctx.drawImage(sheetCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    }

    cells.push({
      index: i,
      canvas: cellCanvas,
      dataUrl: cellCanvas.toDataURL('image/png'),
      width: cellCanvas.width,
      height: cellCanvas.height,
    });
  }
  return cells;
}

/**
 * Composites Face Base + Eye Expression + Mouth Expression into a single transparent sprite canvas.
 */
export function composeCustomFaceCanvas(sheets, cfg = DEFAULT_CUSTOM_FACE_CONFIG, outSize = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, outSize, outSize);

  const faceIdx = Math.max(0, Math.min((sheets?.faces?.cells?.length || 1) - 1, cfg.faceIndex ?? 0));
  const eyeIdx = Math.max(0, Math.min((sheets?.eyes?.cells?.length || 1) - 1, cfg.eyeIndex ?? 11));
  const mouthIdx = Math.max(0, Math.min((sheets?.mouths?.cells?.length || 1) - 1, cfg.mouthIndex ?? 0));

  // Starter default combination renders the clean circular smiling character face
  if (faceIdx === 0 && eyeIdx === 11 && mouthIdx === 0) {
    const tintObj = cfg.faceTint && cfg.faceTint !== 'none'
      ? FACE_TINT_OPTIONS.find((t) => t.id === cfg.faceTint)
      : null;
    drawDefaultSmileyFace(ctx, outSize, {
      withShadow: false,
      fillTop: tintObj?.hex ? '#FFFDF7' : '#FFF3A1',
      fillMid: tintObj?.hex || '#FFD426',
      fillBottom: tintObj?.hex || '#F59E0B',
    });
    return canvas;
  }

  if (!sheets?.faces?.cells?.length) return canvas;

  const faceCell = sheets.faces.cells[faceIdx];
  const eyeCell = sheets.eyes?.cells?.[eyeIdx];
  const mouthCell = sheets.mouths?.cells?.[mouthIdx];
  const meta = FACE_SHAPES_META[faceIdx] || {};

  // 1. Draw Face Base Shape scaled to fit cleanly with small margin
  const pad = outSize * 0.06;
  const avail = outSize - pad * 2;
  const fScale = Math.min(avail / faceCell.width, avail / faceCell.height);
  const fw = faceCell.width * fScale;
  const fh = faceCell.height * fScale;
  const fx = (outSize - fw) / 2;
  const fy = (outSize - fh) / 2;

  if (cfg.faceTint && cfg.faceTint !== 'none') {
    const tintObj = FACE_TINT_OPTIONS.find((t) => t.id === cfg.faceTint);
    if (tintObj?.hex) {
      const tmp = document.createElement('canvas');
      tmp.width = outSize;
      tmp.height = outSize;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(faceCell.canvas, fx, fy, fw, fh);
      tctx.globalCompositeOperation = 'multiply';
      tctx.fillStyle = tintObj.hex;
      tctx.fillRect(0, 0, outSize, outSize);
      tctx.globalCompositeOperation = 'destination-in';
      tctx.drawImage(faceCell.canvas, fx, fy, fw, fh);
      ctx.drawImage(tmp, 0, 0);
    } else {
      ctx.drawImage(faceCell.canvas, fx, fy, fw, fh);
    }
  } else {
    ctx.drawImage(faceCell.canvas, fx, fy, fw, fh);
  }

  // 2. Draw Eye Expression centered over the face interior
  if (eyeCell) {
    const baseEyeScale = (meta.eyeScale ?? 0.9) * (cfg.eyeScale ?? 1.0);
    const maxEyeW = fw * 0.62 * baseEyeScale;
    const maxEyeH = fh * 0.30 * baseEyeScale;
    const eScale = Math.min(maxEyeW / eyeCell.width, maxEyeH / eyeCell.height);
    const ew = eyeCell.width * eScale;
    const eh = eyeCell.height * eScale;
    const ex = (outSize - ew) / 2;
    const ey = fy + fh * (0.37 + (meta.eyeY ?? 0) + (cfg.eyeY ?? 0)) - eh / 2;
    ctx.drawImage(eyeCell.canvas, ex, ey, ew, eh);
  }

  // 3. Draw Mouth Expression centered below eyes
  if (mouthCell) {
    const baseMouthScale = (meta.mouthScale ?? 0.9) * (cfg.mouthScale ?? 1.0);
    const maxMouthW = fw * 0.38 * baseMouthScale;
    const maxMouthH = fh * 0.24 * baseMouthScale;
    const mScale = Math.min(maxMouthW / mouthCell.width, maxMouthH / mouthCell.height);
    const mw = mouthCell.width * mScale;
    const mh = mouthCell.height * mScale;
    const mx = (outSize - mw) / 2;
    const my = fy + fh * (0.66 + (meta.mouthY ?? 0) + (cfg.mouthY ?? 0)) - mh / 2;
    ctx.drawImage(mouthCell.canvas, mx, my, mw, mh);
  }

  return canvas;
}

const VALID_FACE_COLOR_THEMES = new Set(['crimson', 'sky', 'amber', 'violet', 'cyan', 'rose', 'emerald', 'yellow', 'gold']);

export function detectCanvasColorTheme(canvas) {
  if (!canvas) return '';
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const buckets = {
      crimson: 0,
      rose: 0,
      amber: 0,
      yellow: 0,
      emerald: 0,
      cyan: 0,
      sky: 0,
      violet: 0,
    };
    const step = 2;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const off = (y * width + x) * 4;
        const a = data[off + 3];
        if (a < 140) continue;
        const r = data[off] / 255;
        const g = data[off + 1] / 255;
        const b = data[off + 2] / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        if (max < 0.2 || delta < 0.18) continue; // skip dark outlines / whites / greys
        const sat = delta / max;
        if (sat < 0.25) continue;
        let hue = 0;
        if (max === r) hue = ((g - b) / delta) % 6;
        else if (max === g) hue = (b - r) / delta + 2;
        else hue = (r - g) / delta + 4;
        hue *= 60;
        if (hue < 0) hue += 360;

        const weight = sat * (0.4 + max * 0.6);
        if (hue < 16) buckets.crimson += weight;
        else if (hue < 38) buckets.amber += weight;
        else if (hue < 72) buckets.yellow += weight * 1.15;
        else if (hue < 160) buckets.emerald += weight;
        else if (hue < 194) buckets.cyan += weight;
        else if (hue < 245) buckets.sky += weight;
        else if (hue < 312) buckets.violet += weight;
        else if (hue < 344) buckets.rose += weight;
        else buckets.crimson += weight;
      }
    }
    let bestTheme = '';
    let bestScore = 1.5;
    for (const [k, score] of Object.entries(buckets)) {
      if (score > bestScore) {
        bestScore = score;
        bestTheme = k;
      }
    }
    return bestTheme;
  } catch {
    return '';
  }
}

export function resolveCustomFaceColorTheme(customFaceCfg) {
  if (!customFaceCfg?.enabled) return '';
  const tint = String(customFaceCfg.faceTint || '').trim().toLowerCase();
  if (tint && tint !== 'none' && VALID_FACE_COLOR_THEMES.has(tint)) {
    return tint === 'gold' ? 'yellow' : tint;
  }
  const stored = String(customFaceCfg.detectedTheme || getCachedCustomFaceTheme() || '').trim().toLowerCase();
  if (stored && VALID_FACE_COLOR_THEMES.has(stored)) {
    return stored === 'gold' ? 'yellow' : stored;
  }
  // Known yellow built-in face bases (Star #7, Tiger #22, Lion #23, Chick #26, Royal King #34)
  if ([7, 22, 23, 26, 34].includes(Number(customFaceCfg.faceIndex))) {
    return 'yellow';
  }
  return '';
}

export function setCachedCustomFaceTheme(themeId) {
  try {
    if (themeId) {
      localStorage.setItem(CUSTOM_FACE_THEME_STORAGE_KEY, themeId);
    } else {
      localStorage.removeItem(CUSTOM_FACE_THEME_STORAGE_KEY);
    }
  } catch {}
}

export function getCachedCustomFaceTheme() {
  try {
    return localStorage.getItem(CUSTOM_FACE_THEME_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export async function renderAndCacheCustomFaceDataUrl(customFaceCfg) {
  if (!customFaceCfg?.enabled) {
    try {
      localStorage.removeItem(CUSTOM_FACE_IMAGE_STORAGE_KEY);
      localStorage.removeItem(CUSTOM_FACE_THEME_STORAGE_KEY);
    } catch {}
    return null;
  }
  try {
    const sheets = await loadAllCustomizerSheets();
    const canvas = composeCustomFaceCanvas(sheets, customFaceCfg, 128);
    const dataUrl = canvas.toDataURL('image/png');
    const explicitTint = customFaceCfg.faceTint && customFaceCfg.faceTint !== 'none' ? customFaceCfg.faceTint : '';
    const detected = explicitTint || detectCanvasColorTheme(canvas);
    if (detected) setCachedCustomFaceTheme(detected);
    try {
      localStorage.setItem(CUSTOM_FACE_IMAGE_STORAGE_KEY, dataUrl);
    } catch {}
    return dataUrl;
  } catch {
    return null;
  }
}

export function setCachedCustomFaceDataUrl(dataUrl) {
  try {
    if (dataUrl) {
      localStorage.setItem(CUSTOM_FACE_IMAGE_STORAGE_KEY, dataUrl);
    } else {
      localStorage.removeItem(CUSTOM_FACE_IMAGE_STORAGE_KEY);
    }
  } catch {}
}

export function getCachedCustomFaceDataUrl() {
  try {
    return localStorage.getItem(CUSTOM_FACE_IMAGE_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

let cachedBotFaceCanvases = null;
let botFacePoolPromise = null;

export function clearBotFacePoolCache() {
  cachedBotFaceCanvases = null;
  botFacePoolPromise = null;
}

/**
 * Builds a pool of randomized 64x64 enemy bot face canvases from the available
 * Face Base Shapes, Eye Expressions, and Mouth Expressions sheets.
 */
export async function getBotRandomFaceCanvases(poolSize = 28) {
  if (cachedBotFaceCanvases && cachedBotFaceCanvases.length >= poolSize) {
    return cachedBotFaceCanvases;
  }
  if (botFacePoolPromise) {
    return botFacePoolPromise;
  }

  botFacePoolPromise = (async () => {
    try {
      const sheets = await loadAllCustomizerSheets();
      const faceCount = sheets?.faces?.cells?.length || 0;
      const eyeCount = sheets?.eyes?.cells?.length || 0;
      const mouthCount = sheets?.mouths?.cells?.length || 0;
      if (!faceCount || !eyeCount || !mouthCount) return [];

      const tintChoices = ['none', 'none', 'none', 'crimson', 'amber', 'emerald', 'sky', 'violet', 'rose'];
      const usedCombos = new Set();
      const result = [];

      for (let i = 0; i < poolSize; i++) {
        const pickCleanFaceIdx = () => {
          let idx = Math.floor(Math.random() * faceCount);
          if (idx === 32) idx = 0; // Skip robotic helmet face
          return idx;
        };
        let faceIndex = pickCleanFaceIdx();
        let eyeIndex = Math.floor(Math.random() * eyeCount);
        let mouthIndex = Math.floor(Math.random() * mouthCount);
        const faceTint = tintChoices[Math.floor(Math.random() * tintChoices.length)];

        // Retry briefly so the pool itself has high variety
        for (let tries = 0; tries < 6; tries++) {
          const key = `${faceIndex}_${eyeIndex}_${mouthIndex}_${faceTint}`;
          if (!usedCombos.has(key)) {
            usedCombos.add(key);
            break;
          }
          faceIndex = pickCleanFaceIdx();
          eyeIndex = Math.floor(Math.random() * eyeCount);
          mouthIndex = Math.floor(Math.random() * mouthCount);
        }

        const composed = composeCustomFaceCanvas(
          sheets,
          {
            enabled: true,
            faceIndex,
            eyeIndex,
            mouthIndex,
            eyeScale: 0.96 + Math.random() * 0.1,
            eyeY: 0,
            mouthScale: 0.96 + Math.random() * 0.1,
            mouthY: 0,
            faceTint,
          },
          64
        );

        const framed = document.createElement('canvas');
        framed.width = 64;
        framed.height = 64;
        const fctx = framed.getContext('2d');
        fctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        fctx.beginPath();
        fctx.ellipse(32, 52, 20, 8, 0, 0, Math.PI * 2);
        fctx.fill();
        fctx.drawImage(composed, 5, 3, 54, 54);
        result.push(framed);
      }

      cachedBotFaceCanvases = result;
      return result;
    } catch {
      return [];
    } finally {
      botFacePoolPromise = null;
    }
  })();

  return botFacePoolPromise;
}

