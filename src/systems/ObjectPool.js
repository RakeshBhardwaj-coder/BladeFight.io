import Phaser from 'phaser';

// Object pooling for floating damage numbers and spark particles to keep 60fps smooth

export class DamageTextPool {
  constructor(scene, maxSize = 60) {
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
    // Camera view culling
    const cam = this.scene.cameras.main;
    if (!cam.worldView.contains(x, y)) return;

    const item = this.pool.find((p) => !p.obj.active);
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
    for (const item of this.pool) {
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
  constructor(scene, maxSize = 140) {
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
    for (const p of this.pool) {
      if (spawned >= actual) break;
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
    for (const p of this.pool) {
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
  constructor(scene, streakCount = 48, ghostCount = 20) {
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

    const item = this.streaks.find((s) => !s.img.active);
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

    const item = this.ghosts.find((g) => !g.img.active);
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
    for (const s of this.streaks) {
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

    for (const g of this.ghosts) {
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
