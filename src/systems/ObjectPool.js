import Phaser from 'phaser';

// Comprehensive pre-warmed Object Pools so ZERO mid-game allocations or GC hitches occur during gameplay.

export class SpritePool {
  constructor(scene, defaultTexture, initialSize = 64, defaultDepth = 20) {
    this.scene = scene;
    this.defaultTexture = defaultTexture;
    this.defaultDepth = defaultDepth;
    this.free = [];

    for (let i = 0; i < initialSize; i++) {
      this.free.push(this._createSprite(defaultTexture, defaultDepth));
    }
  }

  _createSprite(texture, depth) {
    const tex = this.scene.textures.exists(texture) ? texture : this.defaultTexture;
    const img = this.scene.add.image(-99999, -99999, tex);
    img.setDepth(depth);
    img.setVisible(false);
    img.setActive(false);
    return img;
  }

  acquire(texture, x = 0, y = 0, depth = this.defaultDepth) {
    const img = this.free.length > 0 ? this.free.pop() : this._createSprite(texture, depth);
    const targetTex = texture && this.scene.textures.exists(texture) ? texture : this.defaultTexture;
    if (img.texture?.key !== targetTex) {
      img.setTexture(targetTex);
    }
    img.setPosition(x, y);
    img.setDepth(depth);
    img.setOrigin(0.5, 0.5);
    img.setRotation(0);
    img.setScale(1);
    img.setAlpha(1);
    img.clearTint();
    img.setVisible(true);
    img.setActive(true);
    return img;
  }

  release(img) {
    if (!img || !img.scene) return;
    if (img.parentContainer) {
      img.parentContainer.remove(img, false);
    }
    img.setActive(false);
    img.setVisible(false);
    img.clearTint();
    img.setAlpha(1);
    img.setRotation(0);
    img.setScale(1);
    img.curAngOffset = undefined;
    this.free.push(img);
  }
}

export class TransientRingPool {
  constructor(maxSize = 48) {
    this.items = [];
    for (let i = 0; i < maxSize; i++) {
      this.items.push({ active: false, x: 0, y: 0, r: 60, color: 0xffffff, life: 0, maxLife: 0.3 });
    }
  }

  spawn(x, y, r, color, life = 0.25) {
    for (let i = 0; i < this.items.length; i++) {
      const slot = this.items[i];
      if (!slot.active) {
        slot.active = true;
        slot.x = x;
        slot.y = y;
        slot.r = r;
        slot.color = color;
        slot.life = life;
        slot.maxLife = life;
        return slot;
      }
    }
    return null;
  }

  hasActive() {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].active) return true;
    }
    return false;
  }
}

export class PlayerViewPool {
  constructor(scene, initialSize = 14) {
    this.scene = scene;
    this.free = [];
    for (let i = 0; i < initialSize; i++) {
      this.free.push(this._buildView());
    }
  }

  _buildView() {
    const scene = this.scene;
    const addBlend = Phaser.BlendModes?.ADD ?? 1;
    const textRes = typeof scene._getTextResolution === 'function' ? scene._getTextResolution() : 2;
    const container = scene.add.container(-99999, -99999);
    container.setDepth(40);
    container.setVisible(false);
    container.setActive(false);

    const nitroAura = scene.add.image(0, 0, 'fx_nitro_aura');
    nitroAura.setBlendMode(addBlend);
    nitroAura.setVisible(false);
    nitroAura.setAlpha(0);

    const nitroFlame = scene.add.image(0, 0, 'fx_nitro_flame');
    nitroFlame.setOrigin(0.5, 0.08);
    nitroFlame.setBlendMode(addBlend);
    nitroFlame.setVisible(false);
    nitroFlame.setAlpha(0);

    const shieldRing = scene.add.image(0, 0, 'fx_shield_ring');
    shieldRing.setVisible(false);
    shieldRing.setAlpha(0);

    const speedAura = scene.add.image(0, 0, 'fx_speed_aura');
    speedAura.setVisible(false);
    speedAura.setAlpha(0);

    const magnetAura = scene.add.image(0, 0, 'fx_magnet_aura');
    magnetAura.setVisible(false);
    magnetAura.setAlpha(0);

    const body = scene.add.image(0, 0, 'char_crimson_knight');

    const nameTxt = scene.add
      .text(0, -39, '', {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#F8FAFC',
        stroke: '#0B101B',
        strokeThickness: 5,
        resolution: textRes,
        shadow: { offsetX: 0, offsetY: 2, color: '#090D16', blur: 3, stroke: true, fill: true },
      })
      .setOrigin(0.5);

    const crown = scene.add.image(0, -52, 'boss_crown');
    crown.setScale(0.92);
    crown.setVisible(false);

    // Lv.1 badge sits snugly BELOW the player face
    const lvlBadge = scene.add
      .text(0, 38, 'Lv.1', {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#38BDF8',
        stroke: '#0B101B',
        strokeThickness: 4.5,
        resolution: textRes,
        shadow: { offsetX: 0, offsetY: 1, color: '#090D16', blur: 2, stroke: true, fill: true },
      })
      .setOrigin(0.5);

    container.add([nitroAura, nitroFlame, magnetAura, speedAura, shieldRing, body, crown, nameTxt, lvlBadge]);

    return {
      container,
      nitroAura,
      nitroFlame,
      magnetAura,
      shieldRing,
      speedAura,
      body,
      crown,
      nameTxt,
      lvlBadge,
      swords: [],
      trailPoints: [],
    };
  }

  acquire(x, y) {
    const view = this.free.length > 0 ? this.free.pop() : this._buildView();
    view.container.setPosition(x, y);
    view.container.setVisible(true);
    view.container.setActive(true);
    view.body.clearTint();
    view.body.setAlpha(1);
    view.nitroAura.setVisible(false);
    view.nitroFlame.setVisible(false);
    view.magnetAura?.setVisible(false);
    view.shieldRing.setVisible(false);
    view.speedAura.setVisible(false);
    view.nameTxt.setVisible(true);
    view.crown.setVisible(false);
    view.trailPoints.length = 0;
    return view;
  }

  release(view, swordPool) {
    if (!view) return;
    while (view.swords.length > 0) {
      const sw = view.swords.pop();
      if (swordPool) swordPool.release(sw);
      else sw?.destroy?.();
    }
    view.trailPoints.length = 0;
    view.container.setVisible(false);
    view.container.setActive(false);
    view.container.setPosition(-99999, -99999);
    this.free.push(view);
  }
}

export class EnemyViewPool {
  constructor(scene, initialSize = 20) {
    this.scene = scene;
    this.free = [];
    for (let i = 0; i < initialSize; i++) {
      this.free.push(this._buildView());
    }
  }

  _buildView() {
    const scene = this.scene;
    const textRes = typeof scene._getTextResolution === 'function' ? scene._getTextResolution() : 2;
    const container = scene.add.container(-99999, -99999);
    container.setDepth(30);
    container.setVisible(false);
    container.setActive(false);

    const body = scene.add.image(0, 0, 'char_crimson_knight');
    const nameTxt = scene.add
      .text(0, -39, '', {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '14.5px',
        fontStyle: 'bold',
        color: '#FCA5A5',
        stroke: '#0B101B',
        strokeThickness: 4.5,
        resolution: textRes,
      })
      .setOrigin(0.5);

    const lvlBadge = scene.add
      .text(0, 38, 'Lv.1', {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#4ADE80',
        stroke: '#0B101B',
        strokeThickness: 4.5,
        resolution: textRes,
      })
      .setOrigin(0.5);

    const crown = scene.add.image(0, -52, 'boss_crown');
    crown.setVisible(false);

    container.add([body, nameTxt, lvlBadge, crown]);
    return {
      container,
      body,
      nameTxt,
      lvlBadge,
      crown,
      swords: [],
    };
  }

  acquire(x, y, isBoss = false) {
    const view = this.free.length > 0 ? this.free.pop() : this._buildView();
    view.container.setPosition(x, y);
    view.container.setDepth(isBoss ? 36 : 30);
    view.container.setVisible(true);
    view.container.setActive(true);
    view.body.clearTint();
    view.body.setAlpha(1);
    view.crown.setScale(isBoss ? 1.1 : 0.9);
    view.crown.setVisible(false);
    view.nameTxt.setVisible(true);
    return view;
  }

  release(view, swordPool) {
    if (!view) return;
    while (view.swords.length > 0) {
      const sw = view.swords.pop();
      if (swordPool) swordPool.release(sw);
      else sw?.destroy?.();
    }
    view.container.setVisible(false);
    view.container.setActive(false);
    view.container.setPosition(-99999, -99999);
    this.free.push(view);
  }
}

export class DamageTextPool {
  constructor(scene, maxSize = 64) {
    this.scene = scene;
    this.pool = [];
    const textRes = typeof window !== 'undefined' ? Math.min(3, Math.max(2, Math.ceil((window.devicePixelRatio || 1) * 1.5))) : 2;
    for (let i = 0; i < maxSize; i++) {
      const txt = scene.add.text(0, 0, '', {
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#090d16',
        strokeThickness: 5,
        resolution: textRes,
      });
      txt.setOrigin(0.5);
      txt.setDepth(90);
      txt.setVisible(false);
      txt.setActive(false);
      this.pool.push({ obj: txt, life: 0, maxLife: 0.65, vy: -48 });
    }
  }

  spawn(x, y, value, kind = 0) {
    const cam = this.scene.cameras.main;
    if (!cam.worldView.contains(x, y)) return;

    let item = null;
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].obj.active) {
        item = this.pool[i];
        break;
      }
    }
    if (!item) return;

    const txt = item.obj;
    const isCrit = kind === 1;
    const isPlayerHit = kind === 2;

    txt.setText(isCrit ? `${value}!` : `${value}`);
    txt.setPosition(x + (Math.random() - 0.5) * 16, y - 10);
    txt.setColor(isCrit ? '#FBBF24' : isPlayerHit ? '#EF4444' : '#F8FAFC');
    txt.setScale(isCrit ? 1.25 : 0.95);
    txt.setAlpha(1);
    txt.setVisible(true);
    txt.setActive(true);
    item.life = 0.62;
    item.maxLife = 0.62;
    item.vy = isCrit ? -68 : -48;
  }

  update(dt) {
    for (let i = 0; i < this.pool.length; i++) {
      const item = this.pool[i];
      if (!item.obj.active) continue;
      item.life -= dt;
      if (item.life <= 0) {
        item.obj.setActive(false);
        item.obj.setVisible(false);
        continue;
      }
      item.obj.y += item.vy * dt;
      item.obj.setAlpha(Math.min(1, item.life / (item.maxLife * 0.5)));
    }
  }
}

export class ParticlePool {
  constructor(scene, maxSize = 160) {
    this.scene = scene;
    this.pool = [];
    for (let i = 0; i < maxSize; i++) {
      const img = scene.add.image(0, 0, 'particle_spark');
      img.setDepth(75);
      img.setVisible(false);
      img.setActive(false);
      this.pool.push({ img, vx: 0, vy: 0, life: 0, maxLife: 0.35 });
    }
  }

  burst(x, y, tint, count = 6, speed = 150, reducedMode = false) {
    const cam = this.scene.cameras.main;
    if (!cam.worldView.contains(x, y)) return;

    const actual = reducedMode ? Math.max(1, Math.floor(count / 3)) : count;
    let spawned = 0;
    for (let i = 0; i < this.pool.length; i++) {
      if (spawned >= actual) break;
      const p = this.pool[i];
      if (p.img.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.8);
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.life = 0.26 + Math.random() * 0.16;
      p.maxLife = p.life;
      p.img.setPosition(x, y);
      p.img.setTint(tint);
      p.img.setScale(0.35 + Math.random() * 0.4);
      p.img.setAlpha(1);
      p.img.setVisible(true);
      p.img.setActive(true);
      spawned++;
    }
  }

  update(dt) {
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.img.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.img.setActive(false);
        p.img.setVisible(false);
        continue;
      }
      p.img.x += p.vx * dt;
      p.img.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.img.setAlpha(p.life / p.maxLife);
    }
  }
}

export class NitroEffectPool {
  constructor(scene, streakCount = 64, ghostCount = 28) {
    this.scene = scene;
    this.streaks = [];
    this.ghosts = [];
    const addBlend = Phaser.BlendModes?.ADD ?? 1;

    for (let i = 0; i < streakCount; i++) {
      const img = scene.add.image(0, 0, 'fx_speed_streak');
      img.setDepth(37);
      img.setBlendMode(addBlend);
      img.setVisible(false);
      img.setActive(false);
      this.streaks.push({ img, vx: 0, vy: 0, life: 0, maxLife: 0.22, baseScaleX: 1, baseScaleY: 0.8 });
    }

    for (let i = 0; i < ghostCount; i++) {
      const img = scene.add.image(0, 0, 'char_crimson_knight');
      img.setDepth(38);
      img.setBlendMode(addBlend);
      img.setVisible(false);
      img.setActive(false);
      this.ghosts.push({ img, life: 0, maxLife: 0.2, startScale: 1, startAlpha: 0.34 });
    }
  }

  spawnStreak(x, y, angle, tint = 0x38bdf8, speed = 260, scaleX = 1, scaleY = 0.85, reducedMode = false) {
    if (reducedMode && Math.random() > 0.45) return;
    const wv = this.scene.cameras.main.worldView;
    if (x < wv.x - 160 || x > wv.right + 160 || y < wv.y - 160 || y > wv.bottom + 160) return;

    let item = null;
    for (let i = 0; i < this.streaks.length; i++) {
      if (!this.streaks[i].img.active) {
        item = this.streaks[i];
        break;
      }
    }
    if (!item) return;

    const life = 0.16 + Math.random() * 0.1;
    item.vx = Math.cos(angle) * speed;
    item.vy = Math.sin(angle) * speed;
    item.life = life;
    item.maxLife = life;
    item.baseScaleX = scaleX;
    item.baseScaleY = scaleY;

    item.img.setPosition(x, y);
    item.img.setRotation(angle);
    item.img.setTint(tint);
    item.img.setScale(scaleX, scaleY);
    item.img.setAlpha(0.92);
    item.img.setVisible(true);
    item.img.setActive(true);
  }

  spawnGhost(x, y, textureKey, scale = 1, tint = 0x38bdf8, alpha = 0.34) {
    const wv = this.scene.cameras.main.worldView;
    if (x < wv.x - 160 || x > wv.right + 160 || y < wv.y - 160 || y > wv.bottom + 160) return;

    let item = null;
    for (let i = 0; i < this.ghosts.length; i++) {
      if (!this.ghosts[i].img.active) {
        item = this.ghosts[i];
        break;
      }
    }
    if (!item) return;

    if (textureKey && item.img.texture?.key !== textureKey && this.scene.textures.exists(textureKey)) {
      item.img.setTexture(textureKey);
    }
    item.life = 0.19;
    item.maxLife = 0.19;
    item.startScale = scale * 0.96;
    item.startAlpha = alpha;

    item.img.setPosition(x, y);
    item.img.setScale(item.startScale);
    item.img.setTint(tint);
    item.img.setAlpha(alpha);
    item.img.setVisible(true);
    item.img.setActive(true);
  }

  update(dt) {
    const drag = Math.exp(-5.5 * dt);
    for (let i = 0; i < this.streaks.length; i++) {
      const s = this.streaks[i];
      if (!s.img.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.img.setActive(false);
        s.img.setVisible(false);
        continue;
      }
      s.img.x += s.vx * dt;
      s.img.y += s.vy * dt;
      s.vx *= drag;
      s.vy *= drag;
      const t = s.life / s.maxLife;
      s.img.setAlpha(0.92 * t);
      s.img.setScale(s.baseScaleX * (0.45 + 0.55 * t), s.baseScaleY * (0.55 + 0.45 * t));
    }

    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.img.active) continue;
      g.life -= dt;
      if (g.life <= 0) {
        g.img.setActive(false);
        g.img.setVisible(false);
        continue;
      }
      const t = g.life / g.maxLife;
      g.img.setAlpha(g.startAlpha * t * t);
      g.img.setScale(g.startScale * (0.8 + 0.2 * t));
    }
  }
}
