import Phaser from 'phaser';
import {
  ARENA_MAPS,
  CHARACTERS,
  CHARACTER_VFX_THEMES,
  SWORD_SKINS,
} from '../data/gameConfig.js';
import { drawCartoonSword, drawDefaultSmileyFace } from './CartoonArt.js';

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

function makeSmoothCanvas(scene, key, w, h, drawFn) {
  const canvasTex = scene.textures.createCanvas(key, w, h);
  const ctx = canvasTex.getContext();
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawFn(ctx, w, h);
  canvasTex.refresh();
  if (Phaser.Textures?.FilterMode?.LINEAR !== undefined) {
    canvasTex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }
}

function refreshCustomFaceTexture(scene) {
  if (scene.textures.exists('char_custom_local')) {
    scene.textures.remove('char_custom_local');
  }
  if (scene.textures.exists('raw_char_custom_local')) {
    const customImg = scene.textures.get('raw_char_custom_local').getSourceImage();
    if (customImg) {
      makeSmoothCanvas(scene, 'char_custom_local', 128, 128, (ctx) => {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.ellipse(64, 104, 40, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(customImg, 10, 6, 108, 108);
      });
    }
  }
}

function drawSwordSkinTexture(scene, skin) {
  const key = `sword_${skin.id}`;
  if (scene.textures.exists(key)) {
    scene.textures.remove(key);
  }

  makeSmoothCanvas(scene, key, 96, 192, (ctx, w, h) => {
    drawCartoonSword(ctx, w, h, skin);
  });
}

function refreshSwordTextures(scene) {
  if (scene.textures.exists('particle_spark') && scene.textures.exists(`sword_${SWORD_SKINS[SWORD_SKINS.length - 1]?.id}`)) {
    return;
  }
  for (const skin of SWORD_SKINS) {
    drawSwordSkinTexture(scene, skin);
  }
}

// Generates crisp cartoon-style textures into Phaser's texture cache once on boot.
export function generateGameTextures(scene) {
  refreshCustomFaceTexture(scene);
  refreshSwordTextures(scene);
  if (scene.textures.exists('particle_spark')) return;

  // 1. Particle sparks & smoke
  {
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(0xffffff, 1);
    g.fillCircle(8, 8, 7);
    g.generateTexture('particle_spark', 16, 16);
    g.destroy();
  }

  // 2. Classic Juicy 2D Cartoon Coins (bold ink outline, bright gold face, 3D rim)
  const makeCoinTexture = (key, size, isLarge) => {
    makeSmoothCanvas(scene, key, size, size, (ctx) => {
      const c = size * 0.5;
      const r = size * 0.34;

      // Soft drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(c, c + r * 0.45, r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();

      // 3D lower coin extrusion rim
      ctx.fillStyle = '#B45309';
      ctx.strokeStyle = '#140E08';
      ctx.lineWidth = isLarge ? 3.2 : 2.8;
      ctx.beginPath();
      ctx.arc(c, c + 3.2, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Bright sunny yellow-gold front face
      const faceGrad = ctx.createLinearGradient(c - r, c - r, c + r, c + r);
      faceGrad.addColorStop(0, '#FFF59D');
      faceGrad.addColorStop(0.45, '#FFD426');
      faceGrad.addColorStop(1, '#F59E0B');
      ctx.fillStyle = faceGrad;
      ctx.strokeStyle = '#140E08';
      ctx.lineWidth = isLarge ? 3.2 : 2.8;
      ctx.beginPath();
      ctx.arc(c, c - 1, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner recessed cartoon ring
      ctx.fillStyle = '#FBBF24';
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(c, c - 1, r * 0.68, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Vertical cartoon shine bar
      ctx.fillStyle = '#FFFBEB';
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, c - r * 0.14, c - 1 - r * 0.38, r * 0.28, r * 0.76, 3);
      ctx.fill();
      ctx.stroke();

      // Crisp curved highlight
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(c, c - 1, r * 0.74, -Math.PI * 0.85, -Math.PI * 0.45);
      ctx.stroke();
    });
  };
  makeCoinTexture('orb_coin', 96, false);
  makeCoinTexture('orb_coin_large', 96, true);

  const makeOrb = (key, fill, rim) => {
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(rim, 0.35);
    g.fillCircle(14, 14, 13);
    g.lineStyle(2, 0x0f172a, 1);
    g.fillStyle(fill, 1);
    g.fillCircle(14, 14, 8);
    g.strokeCircle(14, 14, 8);
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(11, 11, 2.5);
    g.generateTexture(key, 28, 28);
    g.destroy();
  };
  makeOrb('orb_heal', 0xf43f5e, 0xbe123c);

  // Collectible Sword Pickup (96x96 HD supersampled unmistakable gleaming sword)
  makeSmoothCanvas(scene, 'orb_sword', 96, 96, (ctx) => {
    // Soft radial aura behind the sword (no harsh coin circle)
    const aura = ctx.createRadialGradient(48, 48, 4, 48, 48, 44);
    aura.addColorStop(0, 'rgba(251, 191, 36, 0.42)');
    aura.addColorStop(0.55, 'rgba(249, 115, 22, 0.16)');
    aura.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(48, 48, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(48, 49);
    ctx.rotate(Math.PI * 0.23);

    // Subtle glowing edge aura around sword silhouette
    ctx.shadowColor = 'rgba(251, 191, 36, 0.75)';
    ctx.shadowBlur = 10;

    // Blade left bright bevel
    ctx.beginPath();
    ctx.moveTo(0, -38);
    ctx.lineTo(-6.8, -22);
    ctx.lineTo(-8, 12);
    ctx.lineTo(0, 12);
    ctx.closePath();
    const leftGrad = ctx.createLinearGradient(-8, -36, 0, 12);
    leftGrad.addColorStop(0, '#ffffff');
    leftGrad.addColorStop(0.5, '#f1f5f9');
    leftGrad.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = leftGrad;
    ctx.fill();

    // Blade right shaded bevel
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(0, -38);
    ctx.lineTo(6.8, -22);
    ctx.lineTo(8, 12);
    ctx.lineTo(0, 12);
    ctx.closePath();
    const rightGrad = ctx.createLinearGradient(0, -36, 8, 12);
    rightGrad.addColorStop(0, '#cbd5e1');
    rightGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = rightGrad;
    ctx.fill();

    // Glowing molten/gold fuller down center
    const coreGrad = ctx.createLinearGradient(0, -28, 0, 10);
    coreGrad.addColorStop(0, '#fef08a');
    coreGrad.addColorStop(1, '#f97316');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.lineTo(2, -16);
    ctx.lineTo(2, 10);
    ctx.lineTo(-2, 10);
    ctx.lineTo(-2, -16);
    ctx.closePath();
    ctx.fill();

    // Crisp dark outline around blade
    ctx.strokeStyle = '#0b0f17';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -38);
    ctx.lineTo(6.8, -22);
    ctx.lineTo(8, 12);
    ctx.lineTo(-8, 12);
    ctx.lineTo(-6.8, -22);
    ctx.closePath();
    ctx.stroke();

    // Leather-wrapped grip
    ctx.fillStyle = '#7c2d12';
    ctx.strokeStyle = '#0b0f17';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, -3.6, 15, 7.2, 15, 2.5);
    ctx.fill();
    ctx.stroke();

    // Grip wrap ridges
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.5;
    for (let ry = 19; ry <= 27; ry += 4) {
      ctx.beginPath();
      ctx.moveTo(-2.6, ry);
      ctx.lineTo(2.6, ry - 1.5);
      ctx.stroke();
    }

    // Winged Golden Crossguard perpendicular to blade
    const guardGrad = ctx.createLinearGradient(-17, 10, 17, 18);
    guardGrad.addColorStop(0, '#f59e0b');
    guardGrad.addColorStop(0.5, '#fde047');
    guardGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = guardGrad;
    ctx.strokeStyle = '#0b0f17';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-17, 10);
    ctx.quadraticCurveTo(0, 14.5, 17, 10);
    ctx.lineTo(13, 17.5);
    ctx.quadraticCurveTo(0, 19.5, -13, 17.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ruby center jewel on crossguard
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0, 14.5, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Golden Pommel
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#0b0f17';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 32, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crisp glint highlight near tip
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-2.5, -24, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  });

  // Defence Shield Pickup (96x96 Futuristic Hex-Core Energy Aegis Shield)
  makeSmoothCanvas(scene, 'orb_shield', 96, 96, (ctx) => {
    const aura = ctx.createRadialGradient(48, 48, 8, 48, 48, 44);
    aura.addColorStop(0, 'rgba(34, 211, 238, 0.45)');
    aura.addColorStop(0.55, 'rgba(6, 182, 212, 0.16)');
    aura.addColorStop(1, 'rgba(6, 182, 212, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(48, 48, 44, 0, Math.PI * 2);
    ctx.fill();

    const hexShieldPath = (sx, sy) => {
      ctx.beginPath();
      ctx.moveTo(0, -32 * sy);
      ctx.lineTo(25 * sx, -20 * sy);
      ctx.lineTo(27 * sx, 2 * sy);
      ctx.lineTo(14 * sx, 22 * sy);
      ctx.lineTo(0, 32 * sy);
      ctx.lineTo(-14 * sx, 22 * sy);
      ctx.lineTo(-27 * sx, 2 * sy);
      ctx.lineTo(-25 * sx, -20 * sy);
      ctx.closePath();
    };

    ctx.save();
    ctx.translate(48, 48);
    ctx.shadowColor = 'rgba(34, 211, 238, 0.85)';
    ctx.shadowBlur = 11;

    // Outer armored obsidian-gold bevel frame
    hexShieldPath(1.04, 1.04);
    const frameGrad = ctx.createLinearGradient(-26, -32, 26, 32);
    frameGrad.addColorStop(0, '#fef08a');
    frameGrad.addColorStop(0.45, '#38bdf8');
    frameGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = frameGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = '#070b14';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Inner recessed energy-glass face
    hexShieldPath(0.83, 0.83);
    ctx.save();
    ctx.clip();

    const coreBg = ctx.createRadialGradient(0, -4, 3, 0, 2, 30);
    coreBg.addColorStop(0, '#ecfeff');
    coreBg.addColorStop(0.32, '#22d3ee');
    coreBg.addColorStop(0.75, '#0369a1');
    coreBg.addColorStop(1, '#0c1938');
    ctx.fillStyle = coreBg;
    ctx.fillRect(-30, -34, 60, 68);

    // Subtle hexagonal tech facets inside plate
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(0, 28);
    ctx.moveTo(-24, -6);
    ctx.lineTo(24, -6);
    ctx.moveTo(-18, 12);
    ctx.lineTo(0, 2);
    ctx.lineTo(18, 12);
    ctx.stroke();
    ctx.restore();

    // Crisp inner plate outline
    hexShieldPath(0.83, 0.83);
    ctx.strokeStyle = '#070b14';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Glowing Cyan-Gold Energy Reactor Emblem at center
    ctx.save();
    ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
    ctx.shadowBlur = 6;
    const gemGrad = ctx.createLinearGradient(0, -13, 0, 13);
    gemGrad.addColorStop(0, '#ffffff');
    gemGrad.addColorStop(0.45, '#fde047');
    gemGrad.addColorStop(1, '#06b6d4');
    ctx.fillStyle = gemGrad;
    ctx.strokeStyle = '#070b14';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(10, -2);
    ctx.lineTo(6, 11);
    ctx.lineTo(0, 14);
    ctx.lineTo(-6, 11);
    ctx.lineTo(-10, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Specular highlight bevel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.ellipse(-10, -15, 4.5, 1.8, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  });

  // Speed Boost Potion Pickup (96x96 Winged Emerald Elixir Vial)
  makeSmoothCanvas(scene, 'orb_speed_potion', 96, 96, (ctx) => {
    const aura = ctx.createRadialGradient(48, 50, 6, 48, 50, 42);
    aura.addColorStop(0, 'rgba(52, 211, 153, 0.36)');
    aura.addColorStop(0.55, 'rgba(16, 185, 129, 0.14)');
    aura.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(48, 50, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(48, 51);
    ctx.rotate(-0.18);

    // Stylized golden feather winglets behind flask shoulders
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      const wingGrad = ctx.createLinearGradient(10, -14, 30, 4);
      wingGrad.addColorStop(0, '#fde047');
      wingGrad.addColorStop(0.6, '#f59e0b');
      wingGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = wingGrad;
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(11, -4);
      ctx.quadraticCurveTo(24, -18, 30, -13);
      ctx.lineTo(23, -5);
      ctx.lineTo(29, -3);
      ctx.lineTo(20, 3);
      ctx.lineTo(25, 6);
      ctx.lineTo(12, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Cork stopper
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, -5.5, -31, 11, 8, 2.5);
    ctx.fill();
    ctx.stroke();

    // Faceted crystal flask silhouette
    const flaskPath = () => {
      ctx.beginPath();
      ctx.moveTo(-7, -23);
      ctx.lineTo(7, -23);
      ctx.lineTo(7, -14);
      ctx.lineTo(19, -2);
      ctx.lineTo(19, 17);
      ctx.quadraticCurveTo(19, 25, 10, 26);
      ctx.lineTo(-10, 26);
      ctx.quadraticCurveTo(-19, 25, -19, 17);
      ctx.lineTo(-19, -2);
      ctx.lineTo(-7, -14);
      ctx.closePath();
    };

    // Dark-tinted glass container base
    ctx.shadowColor = 'rgba(52, 211, 153, 0.78)';
    ctx.shadowBlur = 9;
    flaskPath();
    ctx.fillStyle = 'rgba(203, 213, 225, 0.34)';
    ctx.fill();
    ctx.shadowBlur = 0;

    // Clipped glowing emerald potion inside
    ctx.save();
    flaskPath();
    ctx.clip();

    const liqGrad = ctx.createLinearGradient(-18, -4, 18, 26);
    liqGrad.addColorStop(0, '#a7f3d0');
    liqGrad.addColorStop(0.38, '#10b981');
    liqGrad.addColorStop(1, '#047857');
    ctx.fillStyle = liqGrad;
    ctx.fillRect(-22, -4, 44, 34);

    // Bright meniscus top surface
    ctx.fillStyle = '#ecfdf5';
    ctx.beginPath();
    ctx.ellipse(0, -4, 17, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Effervescent bubbles & crisp vertical glass glare
    ctx.fillStyle = 'rgba(254, 240, 138, 0.9)';
    ctx.beginPath();
    ctx.arc(-6, 12, 2.6, 0, Math.PI * 2);
    ctx.arc(5, 6, 1.9, 0, Math.PI * 2);
    ctx.arc(2, 17, 1.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    roundRectPath(ctx, -14, -10, 4.5, 28, 2);
    ctx.fill();
    ctx.restore();

    // Crisp outer glass outline
    flaskPath();
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Gold neck collar ring
    const neckGrad = ctx.createLinearGradient(-9, -22, 9, -18);
    neckGrad.addColorStop(0, '#fef08a');
    neckGrad.addColorStop(0.5, '#f59e0b');
    neckGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = neckGrad;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2;
    roundRectPath(ctx, -9.5, -24, 19, 6, 2.5);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  });

  // Magnet Pickup (96x96 Iconic Cartoon Horseshoe Magnet with Magnetic Waves)
  makeSmoothCanvas(scene, 'orb_magnet', 96, 96, (ctx) => {
    const aura = ctx.createRadialGradient(48, 48, 8, 48, 48, 44);
    aura.addColorStop(0, 'rgba(244, 63, 94, 0.42)');
    aura.addColorStop(0.55, 'rgba(56, 189, 248, 0.22)');
    aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(48, 48, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(48, 50);
    ctx.rotate(-0.28);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Electric cyan magnetic pull wave arcs above poles
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -18, 12, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, -23, 19, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    // U-shaped horseshoe magnet body
    const drawUPath = () => {
      ctx.beginPath();
      ctx.moveTo(-20, -14);
      ctx.lineTo(-20, 4);
      ctx.arc(0, 4, 20, Math.PI, 0, true);
      ctx.lineTo(20, -14);
      ctx.lineTo(8, -14);
      ctx.lineTo(8, 4);
      ctx.arc(0, 4, 8, 0, Math.PI, false);
      ctx.lineTo(-8, -14);
      ctx.closePath();
    };

    const redGrad = ctx.createLinearGradient(-20, -14, 20, 24);
    redGrad.addColorStop(0, '#FB7185');
    redGrad.addColorStop(0.45, '#EF4444');
    redGrad.addColorStop(1, '#B91C1C');
    drawUPath();
    ctx.fillStyle = redGrad;
    ctx.fill();

    // Metallic silver pole tips clipped cleanly to U-shape
    ctx.save();
    drawUPath();
    ctx.clip();
    const tipGrad = ctx.createLinearGradient(-22, -16, 22, -4);
    tipGrad.addColorStop(0, '#F8FAFC');
    tipGrad.addColorStop(0.5, '#CBD5E1');
    tipGrad.addColorStop(1, '#94A3B8');
    ctx.fillStyle = tipGrad;
    ctx.fillRect(-24, -18, 48, 13);
    ctx.strokeStyle = '#101521';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-24, -5);
    ctx.lineTo(24, -5);
    ctx.stroke();
    ctx.restore();

    // Bold cartoon ink outline
    drawUPath();
    ctx.strokeStyle = '#101521';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.restore();
  });

  // Active Magnet Pull Aura (184x184)
  makeSmoothCanvas(scene, 'fx_magnet_aura', 184, 184, (ctx) => {
    const c = 92;
    const grad = ctx.createRadialGradient(c, c, 28, c, c, 84);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.03)');
    grad.addColorStop(0.65, 'rgba(56, 189, 248, 0.16)');
    grad.addColorStop(0.9, 'rgba(244, 63, 94, 0.34)');
    grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c, c, 84, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.arc(c, c, 70, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([8, 16]);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(c, c, 54, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  });

  // Active Protective Defence Barrier Auras (184x184 per character color theme & unique shield geometry)
  const drawThemedShieldRing = (texKey, theme) => {
    makeSmoothCanvas(scene, texKey, 184, 184, (ctx) => {
      const c = 92;
      const domeR = 66;
      const style = theme.shieldStyle || 'spiked_demon';

      // Translucent themed forcefield dome
      const domeGrad = ctx.createRadialGradient(c, c, 24, c, c, domeR);
      domeGrad.addColorStop(0, hexCss(theme.deepHex, 0.04));
      domeGrad.addColorStop(0.68, hexCss(theme.primaryHex, 0.16));
      domeGrad.addColorStop(0.92, hexCss(theme.brightHex, 0.38));
      domeGrad.addColorStop(1, hexCss(theme.brightHex, 0));
      ctx.fillStyle = domeGrad;
      ctx.beginPath();
      ctx.arc(c, c, domeR, 0, Math.PI * 2);
      ctx.fill();

      // Outer geometric ring tailored to shield design
      ctx.save();
      ctx.strokeStyle = hexCss(theme.brightHex, 0.8);
      ctx.lineWidth = 2.4;
      ctx.shadowColor = hexCss(theme.primaryHex, 0.92);
      ctx.shadowBlur = 9;
      ctx.beginPath();
      if (style === 'sunburst_hex') {
        // 12-point alternating sunburst barrier
        for (let i = 0; i <= 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const r = i % 2 === 0 ? 67 : 58;
          const rx = c + Math.cos(a) * r;
          const ry = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
      } else if (style === 'crystal_prism') {
        for (let i = 0; i <= 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const rx = c + Math.cos(a) * 65;
          const ry = c + Math.sin(a) * 65;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
      } else if (style === 'spiked_demon' || style === 'warlord_star') {
        const pts = style === 'warlord_star' ? 10 : 8;
        for (let i = 0; i <= pts; i++) {
          const a = (i / pts) * Math.PI * 2;
          const r = i % 2 === 0 ? 66 : 56;
          const rx = c + Math.cos(a) * r;
          const ry = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
      } else {
        const sides = style === 'templar_bastion' ? 8 : 12;
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          const rx = c + Math.cos(a) * 63;
          const ry = c + Math.sin(a) * 63;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // Inner runic dashed shield circuit ring
      ctx.save();
      ctx.strokeStyle = hexCss(theme.brightHex, 0.58);
      ctx.lineWidth = 1.6;
      ctx.setLineDash(style === 'sunburst_hex' ? [4, 4] : style === 'crystal_prism' ? [10, 5] : [7, 7]);
      ctx.beginPath();
      ctx.arc(c, c, 53, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Custom outer ward plates per shieldStyle
      const count = style === 'sunburst_hex' || style === 'crystal_prism' ? 6 : style === 'warlord_star' || style === 'lunar_rune' ? 5 : 4;
      for (let k = 0; k < count; k++) {
        const baseAng = k * ((Math.PI * 2) / count);
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(baseAng);
        ctx.shadowColor = hexCss(theme.primaryHex, 0.95);
        ctx.shadowBlur = 9;

        const plateGrad = ctx.createLinearGradient(56, -20, 76, 20);
        plateGrad.addColorStop(0, hexCss(theme.brightHex, 1));
        plateGrad.addColorStop(0.5, hexCss(theme.primaryHex, 1));
        plateGrad.addColorStop(1, hexCss(theme.deepHex, 1));

        ctx.beginPath();
        if (style === 'sunburst_hex') {
          // Crowned golden sun-crest wedge
          ctx.moveTo(60, -11);
          ctx.lineTo(77, 0);
          ctx.lineTo(60, 11);
          ctx.lineTo(64, 0);
          ctx.closePath();
        } else if (style === 'crystal_prism') {
          // Sharp frost crystal diamond
          ctx.moveTo(58, -9);
          ctx.lineTo(68, -12);
          ctx.lineTo(75, 0);
          ctx.lineTo(68, 12);
          ctx.lineTo(58, 9);
          ctx.closePath();
        } else if (style === 'spiked_demon' || style === 'warlord_star') {
          // Twin-horned jagged spike ward
          ctx.moveTo(60, -15);
          ctx.lineTo(76, -8);
          ctx.lineTo(69, 0);
          ctx.lineTo(76, 8);
          ctx.lineTo(60, 15);
          ctx.arc(0, 0, 62, 0.24, -0.24, true);
          ctx.closePath();
        } else if (style === 'lunar_rune') {
          // Crescent scythe blade ward
          ctx.arc(0, 0, 74, -0.36, 0.36);
          ctx.quadraticCurveTo(60, 10, 63, 0);
          ctx.quadraticCurveTo(60, -10, Math.cos(-0.36) * 74, Math.sin(-0.36) * 74);
          ctx.closePath();
        } else if (style === 'valkyrie_wings') {
          // Swept wing deflector
          ctx.moveTo(61, -18);
          ctx.lineTo(76, -4);
          ctx.lineTo(73, 12);
          ctx.lineTo(61, 16);
          ctx.closePath();
        } else {
          // Chamfered armored deflector plate
          ctx.arc(0, 0, 72, -0.34, 0.34);
          ctx.arc(0, 0, 62, 0.28, -0.28, true);
          ctx.closePath();
        }

        ctx.fillStyle = plateGrad;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = hexCss(theme.deepHex, 0.95);
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(67, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
  };

  for (const [themeId, theme] of Object.entries(CHARACTER_VFX_THEMES)) {
    drawThemedShieldRing(`fx_shield_ring_${themeId}`, theme);
  }
  drawThemedShieldRing('fx_shield_ring', CHARACTER_VFX_THEMES.crimson);

  // Active Speed Potion Cyclone Aura (128x128 crisp emerald-gold wind blades)
  makeSmoothCanvas(scene, 'fx_speed_aura', 128, 128, (ctx) => {
    const c = 64;
    for (let k = 0; k < 3; k++) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(k * ((Math.PI * 2) / 3));

      ctx.shadowColor = 'rgba(52, 211, 153, 0.85)';
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.arc(0, 0, 50, -0.55, 0.52);
      ctx.quadraticCurveTo(38, 16, 26, 26);
      ctx.arc(0, 0, 40, 0.42, -0.55, true);
      ctx.closePath();

      const windGrad = ctx.createLinearGradient(30, -30, 35, 30);
      windGrad.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      windGrad.addColorStop(0.5, 'rgba(52, 211, 153, 0.85)');
      windGrad.addColorStop(1, 'rgba(16, 185, 129, 0.15)');
      ctx.fillStyle = windGrad;
      ctx.fill();
      ctx.restore();
    }
  });

  // 3. Seamless Moss Arena Ground Tiles (512x512) from attached moss textures
  for (const map of ARENA_MAPS) {
    const key = `tile_${map.id}`;
    if (scene.textures.exists(key)) {
      scene.textures.remove(key);
    }
    const rawKey = `raw_tile_${map.id}`;
    const srcImg = scene.textures.exists(rawKey)
      ? scene.textures.get(rawKey).getSourceImage()
      : null;
    makeSmoothCanvas(scene, key, 512, 512, (ctx, w, h) => {
      if (srcImg) {
        ctx.drawImage(srcImg, 0, 0, w, h);
      } else {
        ctx.fillStyle = map.bgPrimary || '#12251A';
        ctx.fillRect(0, 0, w, h);
      }
    });
  }

  // 4. Characters (128x128 HD top-down cartoon fantasy heroes / custom sprites)
  for (const ch of CHARACTERS) {
    const rawKey = `raw_char_${ch.id}`;
    if (ch.sprite && scene.textures.exists(rawKey)) {
      const sourceImg = scene.textures.get(rawKey).getSourceImage();
      if (sourceImg) {
        makeSmoothCanvas(scene, `char_${ch.id}`, 128, 128, (ctx) => {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
          ctx.beginPath();
          ctx.ellipse(64, 104, 40, 16, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.drawImage(sourceImg, 10, 6, 108, 108);
        });
        continue;
      }
    }

    makeSmoothCanvas(scene, `char_${ch.id}`, 128, 128, (ctx) => {
      drawDefaultSmileyFace(ctx, 128, { withShadow: true });
    });
  }

  // 5. Sword Skins handled in refreshSwordTextures(scene) above

  // Giant Spinning Greatsword (88x208 HD)
  makeSmoothCanvas(scene, 'sword_giant', 88, 208, (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(244, 63, 94, 0.75)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(44, 10);
    ctx.lineTo(25, 44);
    ctx.lineTo(24, 148);
    ctx.lineTo(44, 148);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(44, 10);
    ctx.lineTo(63, 44);
    ctx.lineTo(64, 148);
    ctx.lineTo(44, 148);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(44, 24);
    ctx.lineTo(49, 48);
    ctx.lineTo(49, 144);
    ctx.lineTo(39, 144);
    ctx.lineTo(39, 48);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(44, 10);
    ctx.lineTo(63, 44);
    ctx.lineTo(64, 148);
    ctx.lineTo(24, 148);
    ctx.lineTo(25, 44);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.fillRect(38, 156, 12, 34);
    ctx.strokeRect(38, 156, 12, 34);

    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, 14, 146, 60, 14, 5);
    ctx.fill();
    ctx.stroke();
  });

  // Shield Sword (Aegis Crystal Bastion Blade)
  makeSmoothCanvas(scene, 'sword_shield', 36, 48, (ctx) => {
    ctx.save();
    ctx.translate(18, 24);
    ctx.shadowColor = 'rgba(34, 211, 238, 0.75)';
    ctx.shadowBlur = 5;

    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.lineTo(13, -10);
    ctx.lineTo(11, 10);
    ctx.lineTo(0, 19);
    ctx.lineTo(-11, 10);
    ctx.lineTo(-13, -10);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-12, -18, 12, 18);
    grad.addColorStop(0, '#ecfeff');
    grad.addColorStop(0.4, '#22d3ee');
    grad.addColorStop(1, '#0369a1');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = '#082f49';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(5, 0);
    ctx.lineTo(0, 10);
    ctx.lineTo(-5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  // Projectile Textures
  const makeProj = (key, color, core) => {
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(color, 0.4);
    g.fillCircle(16, 16, 13);
    g.lineStyle(2, 0x090d16, 1);
    g.fillStyle(core, 1);
    g.fillTriangle(28, 16, 6, 8, 6, 24);
    g.strokeTriangle(28, 16, 6, 8, 6, 24);
    g.generateTexture(key, 32, 32);
    g.destroy();
  };
  makeProj('proj_throwing', 0x38bdf8, 0xe0f2fe);
  makeProj('proj_returning', 0x10b981, 0xa7f3d0);
  makeProj('proj_piercing', 0xf8fafc, 0xcbd5e1);
  makeProj('proj_explosive', 0xf97316, 0xfef08a);

  // 6. Champion / Boss Crown Badge (used on boss Blade Warriors)
  {
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.lineStyle(2, 0x090d16, 1);
    g.fillStyle(0xfbbf24, 1);
    g.fillTriangle(4, 22, 8, 6, 15, 16);
    g.strokeTriangle(4, 22, 8, 6, 15, 16);
    g.fillTriangle(11, 22, 18, 3, 25, 22);
    g.strokeTriangle(11, 22, 18, 3, 25, 22);
    g.fillTriangle(21, 16, 28, 6, 32, 22);
    g.strokeTriangle(21, 16, 28, 6, 32, 22);
    g.fillRoundedRect(4, 20, 28, 6, 2);
    g.strokeRoundedRect(4, 20, 28, 6, 2);
    g.generateTexture('boss_crown', 36, 30);
    g.destroy();
  }

  // 7. Nitro Boost VFX Textures per character color theme & unique thruster design
  const drawThemedNitroAura = (texKey, theme) => {
    makeSmoothCanvas(scene, texKey, 96, 96, (ctx) => {
      const c = 48;
      const style = theme.nitroStyle || 'trident';
      const outer = ctx.createRadialGradient(c, c, 8, c, c, 46);
      outer.addColorStop(0, hexCss(theme.brightHex, 0.6));
      outer.addColorStop(0.38, hexCss(theme.primaryHex, 0.44));
      outer.addColorStop(0.75, hexCss(theme.deepHex, 0.18));
      outer.addColorStop(1, hexCss(theme.deepHex, 0));
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(c, c, 46, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hexCss(theme.brightHex, 0.65);
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      if (style === 'solar_bolt') {
        for (let i = 0; i <= 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const r = i % 2 === 0 ? 38 : 29;
          const px = c + Math.cos(a) * r;
          const py = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      } else if (style === 'frost_shard') {
        for (let i = 0; i <= 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const px = c + Math.cos(a) * 34;
          const py = c + Math.sin(a) * 34;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      } else if (style === 'trident' || style === 'nova_flare') {
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const r = i % 2 === 0 ? 37 : 27;
          const px = c + Math.cos(a) * r;
          const py = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      } else {
        ctx.arc(c, c, 32, 0, Math.PI * 2);
      }
      ctx.closePath();
      ctx.stroke();
    });
  };

  const drawThemedNitroFlame = (texKey, theme) => {
    makeSmoothCanvas(scene, texKey, 56, 84, (ctx) => {
      const cx = 28;
      const style = theme.nitroStyle || 'trident';
      const outerGrad = ctx.createLinearGradient(cx, 4, cx, 82);
      outerGrad.addColorStop(0, hexCss(theme.brightHex, 0.96));
      outerGrad.addColorStop(0.42, hexCss(theme.primaryHex, 0.85));
      outerGrad.addColorStop(0.82, hexCss(theme.deepHex, 0.36));
      outerGrad.addColorStop(1, hexCss(theme.deepHex, 0));
      ctx.fillStyle = outerGrad;

      if (style === 'solar_bolt') {
        // Jagged solar lightning bolt thruster + twin golden side darts
        ctx.beginPath();
        ctx.moveTo(cx - 18, 8);
        ctx.lineTo(cx, 2);
        ctx.lineTo(cx + 18, 8);
        ctx.lineTo(cx + 12, 34);
        ctx.lineTo(cx + 19, 38);
        ctx.lineTo(cx, 82);
        ctx.lineTo(cx - 19, 38);
        ctx.lineTo(cx - 12, 34);
        ctx.closePath();
        ctx.fill();
      } else if (style === 'twin_forge') {
        // Twin parallel afterburner cones
        for (const ox of [-10, 10]) {
          ctx.beginPath();
          ctx.moveTo(cx + ox - 9, 8);
          ctx.quadraticCurveTo(cx + ox, 0, cx + ox + 9, 8);
          ctx.quadraticCurveTo(cx + ox + 6, 44, cx + ox, 78);
          ctx.quadraticCurveTo(cx + ox - 6, 44, cx + ox - 9, 8);
          ctx.closePath();
          ctx.fill();
        }
      } else if (style === 'trident' || style === 'nova_flare') {
        // Triple-forked devil trident plume
        ctx.beginPath();
        ctx.moveTo(cx - 21, 8);
        ctx.lineTo(cx, 1);
        ctx.lineTo(cx + 21, 8);
        ctx.lineTo(cx + 18, 56);
        ctx.lineTo(cx + 8, 44);
        ctx.lineTo(cx, 82);
        ctx.lineTo(cx - 8, 44);
        ctx.lineTo(cx - 18, 56);
        ctx.closePath();
        ctx.fill();
      } else if (style === 'frost_shard') {
        // Faceted ice crystal lance jet
        ctx.beginPath();
        ctx.moveTo(cx - 17, 8);
        ctx.lineTo(cx, 2);
        ctx.lineTo(cx + 17, 8);
        ctx.lineTo(cx + 11, 46);
        ctx.lineTo(cx, 82);
        ctx.lineTo(cx - 11, 46);
        ctx.closePath();
        ctx.fill();
      } else if (style === 'storm_chevron') {
        // Swept chevron electric wing jet
        ctx.beginPath();
        ctx.moveTo(cx - 23, 12);
        ctx.lineTo(cx, 2);
        ctx.lineTo(cx + 23, 12);
        ctx.lineTo(cx + 9, 44);
        ctx.lineTo(cx, 81);
        ctx.lineTo(cx - 9, 44);
        ctx.closePath();
        ctx.fill();
      } else if (style === 'void_wings') {
        // Hooked phantom shadow reaper wings
        ctx.beginPath();
        ctx.moveTo(cx - 24, 6);
        ctx.quadraticCurveTo(cx, 2, cx + 24, 6);
        ctx.quadraticCurveTo(cx + 20, 40, cx + 6, 62);
        ctx.lineTo(cx, 82);
        ctx.lineTo(cx - 6, 62);
        ctx.quadraticCurveTo(cx - 20, 40, cx - 24, 6);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - 19, 8);
        ctx.quadraticCurveTo(cx, -2, cx + 19, 8);
        ctx.quadraticCurveTo(cx + 15, 42, cx, 82);
        ctx.quadraticCurveTo(cx - 15, 42, cx - 19, 8);
        ctx.closePath();
        ctx.fill();
      }

      // Hot white-tinted inner plasma core
      const coreGrad = ctx.createLinearGradient(cx, 6, cx, 58);
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      coreGrad.addColorStop(0.45, hexCss(theme.brightHex, 0.88));
      coreGrad.addColorStop(1, hexCss(theme.primaryHex, 0));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.moveTo(cx - 9, 10);
      ctx.quadraticCurveTo(cx, 3, cx + 9, 10);
      ctx.quadraticCurveTo(cx + 6, 36, cx, 58);
      ctx.quadraticCurveTo(cx - 6, 36, cx - 9, 10);
      ctx.closePath();
      ctx.fill();
    });
  };

  for (const [themeId, theme] of Object.entries(CHARACTER_VFX_THEMES)) {
    drawThemedNitroAura(`fx_nitro_aura_${themeId}`, theme);
    drawThemedNitroFlame(`fx_nitro_flame_${themeId}`, theme);
  }
  drawThemedNitroAura('fx_nitro_aura', CHARACTER_VFX_THEMES.crimson);
  drawThemedNitroFlame('fx_nitro_flame', CHARACTER_VFX_THEMES.crimson);

  makeSmoothCanvas(scene, 'fx_speed_streak', 48, 12, (ctx) => {
    const g = ctx.createLinearGradient(0, 6, 48, 6);
    g.addColorStop(0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.32, 'rgba(186, 230, 253, 0.78)');
    g.addColorStop(0.68, 'rgba(255, 255, 255, 0.98)');
    g.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.quadraticCurveTo(24, 0.5, 48, 6);
    ctx.quadraticCurveTo(24, 11.5, 0, 6);
    ctx.closePath();
    ctx.fill();
  });
}
