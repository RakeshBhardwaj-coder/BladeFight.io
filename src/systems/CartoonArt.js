import { ARENA_MAPS, CHARACTERS, SWORD_SKINS } from '../data/gameConfig.js';

const swordPreviewCache = new Map();
const charFacePreviewCache = new Map();

function hexCss(num, alpha = 1) {
  const hex = (num >>> 0).toString(16).padStart(6, '0');
  if (alpha >= 1) return `#${hex}`;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shadeHex(num, factor) {
  const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((num & 0xff) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

function mixWhiteHex(num, amt = 0.45) {
  const r = Math.round(((num >> 16) & 0xff) * (1 - amt) + 255 * amt);
  const g = Math.round(((num >> 8) & 0xff) * (1 - amt) + 255 * amt);
  const b = Math.round((num & 0xff) * (1 - amt) + 255 * amt);
  return `rgb(${r}, ${g}, ${b})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Draws a crisp, bold-ink cel-shaded 2D cartoon sword onto a canvas context (96x192 coordinate space).
 */
export function drawCartoonSword(ctx, w, h, skin) {
  const tier = Math.max(1, Math.min(20, skin?.tier || 1));
  const ink = '#141118';
  const bladeBright = mixWhiteHex(skin?.bladeColor || 0xe2e8f0, 0.48);
  const bladeBase = hexCss(skin?.bladeColor || 0xe2e8f0);
  const bladeShadow = shadeHex(skin?.bladeColor || 0xe2e8f0, 0.72);
  const edgeCss = hexCss(skin?.edgeColor || 0xf59e0b);
  const edgeBright = mixWhiteHex(skin?.edgeColor || 0xf59e0b, 0.5);
  const coreCss = hexCss(skin?.coreColor || 0x38bdf8);

  const shapeKind = tier % 5; // 5 distinct cartoon silhouettes across tiers

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / 96, h / 192);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Subtle colored cartoon power halo for mid/high tier blades
  if (tier >= 5) {
    const halo = ctx.createRadialGradient(48, 86, 6, 48, 86, 42);
    halo.addColorStop(0, hexCss(skin?.edgeColor || 0xf59e0b, 0.28));
    halo.addColorStop(1, hexCss(skin?.edgeColor || 0xf59e0b, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.ellipse(48, 86, 36, 74, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Define silhouette path centered at x=48, tip y=10, base y=132
  const traceBlade = () => {
    ctx.beginPath();
    if (shapeKind === 2) {
      // Curved Cartoon Cutlass / Scimitar
      ctx.moveTo(52, 10);
      ctx.quadraticCurveTo(72, 48, 66, 132);
      ctx.lineTo(35, 132);
      ctx.quadraticCurveTo(36, 60, 42, 30);
      ctx.closePath();
    } else if (shapeKind === 3) {
      // Jagged Cartoon Fang / Sawtooth Blade
      ctx.moveTo(48, 9);
      ctx.lineTo(65, 36);
      ctx.lineTo(59, 54);
      ctx.lineTo(68, 74);
      ctx.lineTo(60, 96);
      ctx.lineTo(67, 114);
      ctx.lineTo(63, 132);
      ctx.lineTo(33, 132);
      ctx.lineTo(29, 114);
      ctx.lineTo(36, 96);
      ctx.lineTo(28, 74);
      ctx.lineTo(37, 54);
      ctx.lineTo(31, 36);
      ctx.closePath();
    } else if (shapeKind === 4) {
      // Heavy Cartoon Cleaver / Broad Greatsword
      ctx.moveTo(48, 10);
      ctx.lineTo(69, 34);
      ctx.lineTo(66, 132);
      ctx.lineTo(30, 132);
      ctx.lineTo(27, 34);
      ctx.closePath();
    } else if (shapeKind === 0) {
      // Winged Rune / Champion Blade
      ctx.moveTo(48, 8);
      ctx.lineTo(65, 36);
      ctx.lineTo(61, 88);
      ctx.lineTo(70, 106);
      ctx.lineTo(64, 132);
      ctx.lineTo(32, 132);
      ctx.lineTo(26, 106);
      ctx.lineTo(35, 88);
      ctx.lineTo(31, 36);
      ctx.closePath();
    } else {
      // Classic Chunky Cartoon Broadsword
      ctx.moveTo(48, 10);
      ctx.lineTo(64, 38);
      ctx.lineTo(63, 132);
      ctx.lineTo(33, 132);
      ctx.lineTo(32, 38);
      ctx.closePath();
    }
  };

  // 1. Solid cel-shaded left bright & right dark split clipped inside blade
  ctx.save();
  traceBlade();
  ctx.clip();

  // Base fill
  ctx.fillStyle = bladeBase;
  ctx.fillRect(16, 4, 64, 134);

  // Shaded right half for crisp comic 2-tone cel shading
  ctx.fillStyle = bladeShadow;
  ctx.fillRect(48, 4, 34, 134);

  // Bright comic bevel strip on left edge
  ctx.fillStyle = bladeBright;
  ctx.beginPath();
  ctx.moveTo(48, 8);
  ctx.lineTo(31, 38);
  ctx.lineTo(33, 134);
  ctx.lineTo(41, 134);
  ctx.lineTo(40, 44);
  ctx.closePath();
  ctx.fill();

  // Glowing cartoon fuller / rune stripe down center
  ctx.fillStyle = edgeCss;
  roundRectPath(ctx, 43.5, 34, 9, 92, 4);
  ctx.fill();
  ctx.fillStyle = edgeBright;
  roundRectPath(ctx, 45, 38, 3.5, 82, 2);
  ctx.fill();

  // Comic slash glint bars
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.beginPath();
  ctx.moveTo(35, 48);
  ctx.lineTo(43, 40);
  ctx.lineTo(43, 47);
  ctx.lineTo(35, 55);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // 2. Bold comic ink outline around blade
  traceBlade();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4.6;
  ctx.stroke();

  // 3. Grip handle (chunky leather wrap)
  ctx.fillStyle = '#7C2D12';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  roundRectPath(ctx, 41.5, 140, 13, 30, 5);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 2.4;
  for (let gy = 148; gy <= 163; gy += 7) {
    ctx.beginPath();
    ctx.moveTo(43.5, gy);
    ctx.lineTo(52.5, gy - 2.5);
    ctx.stroke();
  }

  // 4. Chunky Cartoon Crossguard (winged or curved per tier)
  ctx.fillStyle = edgeCss;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  if (tier >= 10) {
    // Winged horned guard
    ctx.moveTo(15, 122);
    ctx.quadraticCurveTo(48, 135, 81, 122);
    ctx.lineTo(75, 142);
    ctx.quadraticCurveTo(48, 148, 21, 142);
    ctx.closePath();
  } else {
    // Chunky rounded arcade guard
    ctx.moveTo(20, 128);
    ctx.quadraticCurveTo(48, 134, 76, 128);
    ctx.lineTo(72, 143);
    ctx.quadraticCurveTo(48, 147, 24, 143);
    ctx.closePath();
  }
  ctx.fill();
  // Guard top cel-highlight
  ctx.save();
  ctx.clip();
  ctx.fillStyle = edgeBright;
  ctx.fillRect(14, 121, 68, 9);
  ctx.restore();
  ctx.stroke();

  // Guard center gem
  ctx.fillStyle = coreCss;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(48, 136, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(46, 134, 2, 0, Math.PI * 2);
  ctx.fill();

  // 5. Chunky Pommel
  ctx.fillStyle = edgeCss;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(48, 174, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFBEB';
  ctx.beginPath();
  ctx.arc(45, 171, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function getCartoonSwordPreviewUrl(skinId) {
  const skin = SWORD_SKINS.find((s) => s.id === skinId) || SWORD_SKINS[0];
  if (!skin || typeof document === 'undefined') return '';
  if (swordPreviewCache.has(skin.id)) return swordPreviewCache.get(skin.id);
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  drawCartoonSword(ctx, 96, 192, skin);
  const url = canvas.toDataURL('image/png');
  swordPreviewCache.set(skin.id, url);
  return url;
}

export function getCartoonArenaPreviewUrl(mapId) {
  const map = ARENA_MAPS.find((m) => m.id === mapId) || ARENA_MAPS[0];
  return map?.texturePath || '';
}

function drawCartoonCharacterFace(ctx, size, ch) {
  const s = size / 128;
  const primary = hexCss(ch?.primaryColor || 0xdc2626);
  const primaryDark = shadeHex(ch?.primaryColor || 0xdc2626, 0.72);
  const secondary = hexCss(ch?.secondaryColor || 0x94a3b8);
  const secondaryBright = mixWhiteHex(ch?.secondaryColor || 0x94a3b8, 0.35);
  const visor = hexCss(ch?.visorColor || 0xfbbf24);
  const ink = '#101521';

  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Radial background aura
  const bg = ctx.createRadialGradient(64, 58, 10, 64, 64, 64);
  bg.addColorStop(0, hexCss(ch?.primaryColor || 0xdc2626, 0.34));
  bg.addColorStop(1, '#141C2E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 128);

  // Shoulders / cape base
  ctx.fillStyle = primaryDark;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.ellipse(64, 114, 46, 26, 0, Math.PI, Math.PI * 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left & right pauldrons
  for (const px of [24, 104]) {
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.arc(px, 104, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Main helmet / head
  ctx.fillStyle = secondary;
  ctx.beginPath();
  ctx.arc(64, 64, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Top helmet highlight
  ctx.fillStyle = secondaryBright;
  ctx.beginPath();
  ctx.ellipse(54, 42, 16, 8, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Crest / brow accent
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.moveTo(64, 20);
  ctx.lineTo(75, 42);
  ctx.lineTo(53, 42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dark visor slot
  ctx.fillStyle = '#0F172A';
  roundRectPath(ctx, 35, 52, 58, 24, 11);
  ctx.fill();
  ctx.stroke();

  // Expressive glowing eyes inside visor
  ctx.fillStyle = visor;
  ctx.beginPath();
  ctx.ellipse(49, 64, 7.5, 6.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(79, 64, 7.5, 6.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eye shine dots
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(46.5, 61.5, 2.3, 0, Math.PI * 2);
  ctx.arc(76.5, 61.5, 2.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function getCharacterFacePreviewUrl(characterId, customFacePreview = null, customFaceEnabled = false) {
  if (customFaceEnabled && customFacePreview) {
    return customFacePreview;
  }
  const ch = CHARACTERS.find((c) => c.id === characterId) || CHARACTERS[0];
  if (ch?.portrait) return ch.portrait;
  if (!ch || typeof document === 'undefined') return '';
  if (charFacePreviewCache.has(ch.id)) return charFacePreviewCache.get(ch.id);
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  drawCartoonCharacterFace(ctx, 128, ch);
  const url = canvas.toDataURL('image/png');
  charFacePreviewCache.set(ch.id, url);
  return url;
}
