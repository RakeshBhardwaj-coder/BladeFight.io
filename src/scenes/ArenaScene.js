import Phaser from 'phaser';
import { soundEngine } from '../audio/SoundEngine.js';
import {
  ARENA_MAPS,
  ARENA_RADIUS,
  CHARACTERS,
  MATCH_DURATION_SECONDS,
  SWORD_SKINS,
  resolvePlayerColorTheme,
} from '../data/gameConfig.js';
import { multiplayerClient } from '../multiplayer/MultiplayerClient.js';
import {
  DamageTextPool,
  EnemyViewPool,
  NitroEffectPool,
  ParticlePool,
  PlayerViewPool,
  SpritePool,
  TransientRingPool,
} from '../systems/ObjectPool.js';
import { getBotRandomFaceCanvases, getCachedCustomFaceDataUrl } from '../systems/FaceCustomizer.js';
import { gamepadManager } from '../systems/GamepadManager.js';
import { generateGameTextures } from '../systems/TextureGenerator.js';
import { DEFAULT_DEATH_MESSAGE } from '../utils/sanitize.js';
import {
  COMBAT_FEEL_TUNING,
  MOVEMENT_TUNING,
  resolveBladeTier,
  resolveStreakTier,
  getNextStreakTier,
} from '../../shared/retentionConfig.ts';

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;

export class ArenaScene extends Phaser.Scene {
  constructor() {
    super({ key: 'ArenaScene' });
    this.bridge = null;
    this.playerViews = new Map();
    this.enemyViews = new Map();
    this.orbViews = new Map();
    this.projViews = new Map();
    this.ambientMotes = [];
    this.lastHudEmit = 0;
    this.shakeTrauma = 0;
    this.syncFrame = 1;
    this.joyCleared = true;
    this.fxCleared = true;
    this.nitroTrailCleared = true;
    this.nitroZoomKick = 1;
    this.killZoomPunch = 1;
    this.hitstopTimer = 0;
    this.deathSlowMoTimer = 0;
    this.slashArcs = [];
    this.joystick = { active: false, pointerId: null, nativeId: null, originX: 0, originY: 0, dx: 0, dy: 0 };
    this.wasBossActive = false;
    this.spectateTargetId = null;
    this.camFocusX = null;
    this.camFocusY = null;
    this._lastSafeRadius = null;
    this._safeRingCleared = true;
    this._safeArrowCleared = true;
    this._zoomTextScale = 1;
    this._lastHudKey = '';
    this._pressedKeys = new Set();
    this._isTouchDevice = Boolean(
      typeof window !== 'undefined' &&
        ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)')?.matches)
    );
    this._seenTouch = false;
    this.botFacePoolCount = 0;
    this._customFaceToken = 0;
    this._customFaceEnabled = true;
    this.killerTaunts = new Map();
    this._mobileScales = { faceBoost: 1, swordBoost: 1, orbitBoost: 1, orbBoost: 1 };
    this._wasDashKeyDown = false;
    this._gpSnapshot = null;
    this.objectiveCleared = true;
    this.objectiveLabel = null;
  }

  setSpectateTarget(id) {
    this.spectateTargetId = id || null;
  }

  _isJoystickPointerStillDown() {
    if (!this.joystick.active) return false;
    const pointers = this.input?.manager?.pointers;
    if (!Array.isArray(pointers)) return true;
    for (let i = 0; i < pointers.length; i++) {
      const ptr = pointers[i];
      if (ptr && ptr.id === this.joystick.pointerId) {
        return Boolean(ptr.isDown);
      }
    }
    return false;
  }

  resetJoystick() {
    const wasActive = this.joystick.active || this.joystick.dx !== 0 || this.joystick.dy !== 0;
    this.joystick.active = false;
    this.joystick.pointerId = null;
    this.joystick.nativeId = null;
    this.joystick.dx = 0;
    this.joystick.dy = 0;
    if (wasActive) {
      this._flushQuickInput();
    }
  }

  resetControls() {
    this._pressedKeys.clear();
    this._wasDashKeyDown = false;
    this.input?.keyboard?.resetKeys?.();
    this.resetJoystick();
    if (this.bridge?.getLocalSim?.()) {
      this.bridge.getLocalSim().setInput(0, 0, false, false);
    }
  }

  init(data) {
    this.bridge = data?.bridge || this.registry?.get('bridge') || null;
  }

  preload() {
    this.load.on('loaderror', (fileObj) => {
      console.warn(`[Asset Loader] Optional asset "${fileObj?.key}" could not be loaded; falling back to procedural generation.`);
    });
    for (const map of ARENA_MAPS) {
      if (map.texturePath && !this.textures.exists(`raw_tile_${map.id}`)) {
        this.load.image(`raw_tile_${map.id}`, map.texturePath);
      }
    }
    for (const ch of CHARACTERS) {
      if (ch.sprite && !this.textures.exists(`raw_char_${ch.id}`)) {
        this.load.image(`raw_char_${ch.id}`, ch.sprite);
      }
    }
    if (this.textures.exists('raw_char_custom_local')) {
      this.textures.remove('raw_char_custom_local');
    }
    const customFaceEnabled = this.bridge?.isCustomFaceEnabled?.();
    const customFaceUrl = customFaceEnabled === false ? null : getCachedCustomFaceDataUrl();
    if (customFaceUrl) {
      this.load.image('raw_char_custom_local', customFaceUrl);
    }
  }

  create() {
    if (typeof window !== 'undefined') {
      window.__bfBootLoader?.setProgress?.(78, 'Generating arena textures...');
    }
    generateGameTextures(this);
    this._customFaceEnabled =
      (this.bridge?.isCustomFaceEnabled?.() ?? true) && this.textures.exists('char_custom_local');
    this._initBotRandomFacePool();

    const mapId = this.bridge?.getMapId?.() || 'deep_moss';
    const mapCfg = ARENA_MAPS.find((m) => m.id === mapId) || ARENA_MAPS[0];
    this.mapCfg = mapCfg;

    this.cameras.main.setBackgroundColor(mapCfg.bgPrimary);

    // Painted tiling arena ground (oversized so zoomed-out mobile views near arena edges never expose raw canvas)
    this.ground = this.add.tileSprite(0, 0, ARENA_RADIUS * 4.5, ARENA_RADIUS * 4.5, `tile_${mapCfg.id}`);
    this.ground.setDepth(0);

    // Cartoon arena center emblem & bold-ink outer arena perimeter
    const runeG = this.add.graphics();
    runeG.setDepth(2);
    this.runeGraphics = runeG;
    this._drawArenaMarkings(mapCfg);

    // Graphics layer for arena objectives, blade telegraphing, nitro trails, and blast rings
    this.objectiveGraphics = this.add.graphics();
    this.objectiveGraphics.setDepth(6);
    this.objectiveLabel = this.add
      .text(0, 0, '', {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#E0F2FE',
        stroke: '#0B101B',
        strokeThickness: 4,
        align: 'center',
        resolution: this._getTextResolution(),
      })
      .setOrigin(0.5)
      .setDepth(18)
      .setVisible(false);
    this.objectiveCleared = true;

    this.nitroTrailGraphics = this.add.graphics();
    this.nitroTrailGraphics.setDepth(35);
    this.nitroTrailGraphics.setBlendMode(Phaser.BlendModes?.ADD ?? 1);
    this.fxGraphics = this.add.graphics();
    this.fxGraphics.setDepth(70);
    this.threatGraphics = this.add.graphics();
    this.threatGraphics.setDepth(95);
    this.threatLabels = [];
    this.threatCleared = true;
    this.transientRings = [];
    this.scatterAnims = [];
    this.recentScatterSpots = [];
    this.pendingScatterTargets = [];

    // Virtual joystick graphics
    this.joyGraphics = this.add.graphics();
    this.joyGraphics.setScrollFactor(0);
    this.joyGraphics.setDepth(200);

    if (typeof window !== 'undefined') {
      window.__bfBootLoader?.setProgress?.(90, 'Pre-warming object pools...');
    }

    // Comprehensive pre-warmed Object Pools so ZERO runtime allocations or GC hitches occur in gameplay
    this.dmgPool = new DamageTextPool(this, 64);
    this.particlePool = new ParticlePool(this, 160);
    this.nitroPool = new NitroEffectPool(this, 64, 28);
    this.orbPool = new SpritePool(this, 'orb_coin', 220, 20);
    this.projPool = new SpritePool(this, 'proj_throwing', 64, 50);
    this.swordPool = new SpritePool(this, 'sword_molten_edge', 180, 45);
    this.scatterSpritePool = new SpritePool(this, 'orb_sword', 48, 68);
    this.playerViewPool = new PlayerViewPool(this, 14);
    this.enemyViewPool = new EnemyViewPool(this, 22);
    this.ringPool = new TransientRingPool(48);

    // Clean arena floor without distracting floating sparks
    this.ambientMotes = [];

    if (typeof window !== 'undefined') {
      window.__bfBootLoader?.setProgress?.(96, 'Rendering arena...');
      this.events.once('postupdate', () => {
        requestAnimationFrame(() => {
          window.__bfBootLoader?.finish?.();
        });
      });
    }

    const isDemo = Boolean(this.bridge?.isDemo?.());

    if (!isDemo) {
      // Keyboard & Pointer controls (disabled during background main menu tutorial)
      this.cursors = this.input.keyboard.createCursorKeys();
      this.wasd = this.input.keyboard.addKeys('W,A,S,D,ESC,SPACE', false);
      this.shiftKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT, false);
      // Do not capture W/A/S/D/Space/Arrows globally so players can type freely in the Pause Name input
      this.input.keyboard.clearCaptures();

      this._onWinKeyDown = (ev) => {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (!this._pressedKeys.has(ev.code)) {
          this._pressedKeys.add(ev.code);
          this._flushQuickInput();
        }
      };
      this._onWinKeyUp = (ev) => {
        if (this._pressedKeys.delete(ev.code)) {
          this._flushQuickInput();
        }
      };
      this._onWinBlur = () => {
        this.resetControls();
      };
      this._onWinVisibility = () => {
        if (document.hidden) this.resetControls();
      };
      this._onWinPointerEnd = (ev) => {
        if (!this.joystick.active) return;
        if (this.joystick.nativeId == null || ev.pointerId === this.joystick.nativeId) {
          this.resetJoystick();
        }
      };
      this._onWinTouchEnd = (ev) => {
        if (!this.joystick.active) return;
        if (!ev.touches || ev.touches.length === 0) {
          this.resetJoystick();
          return;
        }
        if (this.joystick.nativeId != null && ev.changedTouches) {
          for (let i = 0; i < ev.changedTouches.length; i++) {
            if (ev.changedTouches[i].identifier === this.joystick.nativeId) {
              this.resetJoystick();
              return;
            }
          }
        }
      };
      window.addEventListener('keydown', this._onWinKeyDown);
      window.addEventListener('keyup', this._onWinKeyUp);
      window.addEventListener('blur', this._onWinBlur);
      window.addEventListener('pointerup', this._onWinPointerEnd, true);
      window.addEventListener('pointercancel', this._onWinPointerEnd, true);
      window.addEventListener('touchend', this._onWinTouchEnd, true);
      window.addEventListener('touchcancel', this._onWinTouchEnd, true);
      document.addEventListener('visibilitychange', this._onWinVisibility);

      this.input.keyboard.on('keydown-ESC', () => {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        this.bridge?.onTogglePause?.();
      });

      this.input.addPointer(2);

      this.input.on('pointerdown', (pointer) => {
        soundEngine.unlock();
        if (document.activeElement && document.activeElement !== document.body) {
          document.activeElement.blur?.();
        }
        const dpr = this._getDpr();
        const cam = this.cameras.main;
        const cssW = cam.width / dpr;
        const isTouch = pointer.pointerType === 'touch' || Boolean(pointer.event?.type?.startsWith('touch'));
        const showThumbControl = isTouch || this._isTouchDevice || this._seenTouch || cssW <= 1180;
        if (isTouch) {
          this._seenTouch = true;
          // On phone/touchscreens, keep the far-left edge reserved for left-thumb Nitro and steer freely on the right
          if (pointer.x < cam.width * 0.30) return;
        } else if (pointer.rightButtonDown?.() || (pointer.button !== undefined && pointer.button !== 0)) {
          // Do not open virtual joystick on right-click (reserved for Nitro Boost)
          return;
        }
        // Self-heal any stale pointer lock so a missed pointerup can NEVER freeze the joystick
        if (this.joystick.active) {
          if (this._isJoystickPointerStillDown() && pointer.id !== this.joystick.pointerId) {
            return;
          }
          this.resetJoystick();
        }

        const { anchorX, anchorY, padRadius } = this._getRightThumbAnchor(cam);
        const nearPad = showThumbControl && Math.hypot(pointer.x - anchorX, pointer.y - anchorY) <= padRadius + 40 * dpr;
        const maxThrow = Math.max(24 * dpr, padRadius - 10 * dpr);
        const deadzone = 6 * dpr;
        const nativeId =
          pointer.event?.pointerId ??
          pointer.event?.changedTouches?.[0]?.identifier ??
          null;
        this.joystick.active = true;
        this.joystick.pointerId = pointer.id;
        this.joystick.nativeId = nativeId;
        this.joystick.originX = nearPad ? anchorX : pointer.x;
        this.joystick.originY = nearPad ? anchorY : pointer.y;
        this.joystick.dx = 0;
        this.joystick.dy = 0;
        if (nearPad) {
          const dx = pointer.x - anchorX;
          const dy = pointer.y - anchorY;
          const dist = Math.hypot(dx, dy);
          if (dist > deadzone) {
            const mag = Math.min(1, (dist - deadzone) / maxThrow);
            this.joystick.dx = (dx / dist) * mag;
            this.joystick.dy = (dy / dist) * mag;
            this._flushQuickInput();
          }
        }
      });

      this.input.on('pointermove', (pointer) => {
        if (!this.joystick.active || pointer.id !== this.joystick.pointerId) return;
        const dpr = this._getDpr();
        const { padRadius } = this._getRightThumbAnchor(this.cameras.main);
        const maxThrow = Math.max(24 * dpr, padRadius - 10 * dpr);
        const deadzone = 6 * dpr;
        const dx = pointer.x - this.joystick.originX;
        const dy = pointer.y - this.joystick.originY;
        const dist = Math.hypot(dx, dy);
        if (dist > deadzone) {
          const mag = Math.min(1, (dist - deadzone) / maxThrow);
          this.joystick.dx = (dx / dist) * mag;
          this.joystick.dy = (dy / dist) * mag;
        } else {
          this.joystick.dx = 0;
          this.joystick.dy = 0;
        }
        this._flushQuickInput();
      });

      const releaseJoy = (pointer) => {
        if (this.joystick.active && (!pointer || pointer.id === this.joystick.pointerId)) {
          this.resetJoystick();
        }
      };
      this.input.on('pointerup', releaseJoy);
      this.input.on('pointerupoutside', releaseJoy);
      this.input.on('gameout', () => {
        if (this.joystick.active && !this._isJoystickPointerStillDown()) {
          this.resetJoystick();
        }
      });
    }

    // Subscribe to FX messages from server or local sim
    this._unsubFx = multiplayerClient.on('fx', (batch) => this.handleFxBatch(batch));
    if (this.bridge) {
      this.bridge.attachScene(this);
    }

    // Fit camera zoom immediately on frame 0 and respond smoothly to mobile/tablet viewport resizes
    const initCam = this.cameras.main;
    const initDpr = this._getDpr();
    initCam.setZoom(this._computeBaseScreenZoom(initCam.width / initDpr, initCam.height / initDpr) * initDpr);
    this._onScaleResize = (gameSize) => {
      if (!this.cameras?.main) return;
      const dpr = this._getDpr();
      const w = Math.max(1, gameSize?.width || this.scale.width || Math.round(window.innerWidth * dpr));
      const h = Math.max(1, gameSize?.height || this.scale.height || Math.round(window.innerHeight * dpr));
      this.cameras.main.setSize(w, h);
    };
    this.scale.on('resize', this._onScaleResize);

    this.events.once('shutdown', () => {
      this._unsubFx?.();
      if (this._onScaleResize) {
        this.scale.off('resize', this._onScaleResize);
        this._onScaleResize = null;
      }
      this.killerTaunts.forEach((t) => {
        if (t?.container) t.container.destroy();
      });
      this.killerTaunts.clear();
      if (this._onWinKeyDown) window.removeEventListener('keydown', this._onWinKeyDown);
      if (this._onWinKeyUp) window.removeEventListener('keyup', this._onWinKeyUp);
      if (this._onWinBlur) window.removeEventListener('blur', this._onWinBlur);
      if (this._onWinPointerEnd) {
        window.removeEventListener('pointerup', this._onWinPointerEnd, true);
        window.removeEventListener('pointercancel', this._onWinPointerEnd, true);
      }
      if (this._onWinTouchEnd) {
        window.removeEventListener('touchend', this._onWinTouchEnd, true);
        window.removeEventListener('touchcancel', this._onWinTouchEnd, true);
      }
      if (this._onWinVisibility) document.removeEventListener('visibilitychange', this._onWinVisibility);
    });
  }

  _getDpr() {
    return this.bridge?.getDpr?.() || (typeof window !== 'undefined' ? Math.min(2.5, Math.max(1, window.devicePixelRatio || 1)) : 1);
  }

  _getTextResolution() {
    return Math.min(3, Math.max(2, Math.ceil(this._getDpr() * 1.5)));
  }

  _computeBaseScreenZoom(cssWidth, cssHeight) {
    const w = Math.max(1, cssWidth || window.innerWidth || 800);
    const h = Math.max(1, cssHeight || window.innerHeight || 600);
    // Keep PC / large desktop sizing completely unchanged
    if (w >= 1024 && h >= 640) {
      return Math.max(0.48, Math.min(1.0, Math.min(w / 1160, h / 760)));
    }
    // On mobile & compact tablets, zoom closer so faces, swords, and fighters stay bold & readable
    const tW = Math.max(0, Math.min(1, (w - 360) / (1024 - 360)));
    const refW = 490 + tW * (1160 - 490);
    const tH = Math.max(0, Math.min(1, (h - 360) / (760 - 360)));
    const refH = 480 + tH * (760 - 480);
    return Math.max(0.72, Math.min(1.0, Math.min(w / refW, h / refH)));
  }

  _computeMobileScales(cssWidth, cssHeight) {
    const w = Math.max(1, cssWidth || window.innerWidth || 800);
    const h = Math.max(1, cssHeight || window.innerHeight || 600);
    if (w >= 1024 && h >= 640) {
      return { faceBoost: 1, swordBoost: 1, orbitBoost: 1, orbBoost: 1 };
    }
    const minDim = Math.min(w, h);
    const mobileT = 1 - Math.max(0, Math.min(1, (minDim - 420) / (820 - 420)));
    return {
      faceBoost: 1 + mobileT * 0.24,
      swordBoost: 1 + mobileT * 0.26,
      orbitBoost: 1 + mobileT * 0.14,
      orbBoost: 1 + mobileT * 0.18,
    };
  }

  _isBoostPressed() {
    return Boolean(
      this.bridge?.getBoost?.() ||
      this._gpSnapshot?.boost ||
      this._pressedKeys.has('Space') ||
      this._pressedKeys.has('ShiftLeft') ||
      this._pressedKeys.has('ShiftRight') ||
      this.cursors?.space?.isDown ||
      this.cursors?.shift?.isDown ||
      this.input?.activePointer?.rightButtonDown?.() ||
      this.registry?.get('boostActive')
    );
  }

  _gatherMoveInput() {
    const keys = this._pressedKeys;
    let dx = 0;
    let dy = 0;
    if (this.cursors?.left?.isDown || this.wasd?.A?.isDown || keys.has('ArrowLeft') || keys.has('KeyA')) dx -= 1;
    if (this.cursors?.right?.isDown || this.wasd?.D?.isDown || keys.has('ArrowRight') || keys.has('KeyD')) dx += 1;
    if (this.cursors?.up?.isDown || this.wasd?.W?.isDown || keys.has('ArrowUp') || keys.has('KeyW')) dy -= 1;
    if (this.cursors?.down?.isDown || this.wasd?.S?.isDown || keys.has('ArrowDown') || keys.has('KeyS')) dy += 1;

    if (dx !== 0 || dy !== 0) {
      const kLen = Math.hypot(dx, dy);
      if (kLen > 1) {
        dx /= kLen;
        dy /= kLen;
      }
      return { dx, dy };
    }

    if (this._gpSnapshot && (this._gpSnapshot.dx !== 0 || this._gpSnapshot.dy !== 0)) {
      return { dx: this._gpSnapshot.dx, dy: this._gpSnapshot.dy };
    }

    if (this.joystick.active) {
      return { dx: this.joystick.dx, dy: this.joystick.dy };
    }
    return { dx: 0, dy: 0 };
  }

  _flushQuickInput() {
    if (this.bridge?.getLocalSim?.() || !multiplayerClient.room) return;
    const { dx, dy } = this._gatherMoveInput();
    multiplayerClient.sendInput(dx, dy, this._isBoostPressed());
  }

  handleFxBatch(batch) {
    if (!Array.isArray(batch)) return;
    const isDemo = Boolean(this.bridge?.isDemo?.());
    const reduced = Boolean(this.bridge?.isReducedParticles?.());
    const now = performance.now();
    const localSim = this.bridge?.getLocalSim?.();
    const state = localSim || multiplayerClient.room?.state;
    const localId = localSim ? localSim.localId : multiplayerClient.room?.sessionId;
    const lp = state?.players?.get(localId);
    const onlyMine = Boolean(soundEngine.onlyMySounds);
    const isNear = (fx) => {
      if (isDemo) return false;
      if (!onlyMine || !lp) return true;
      const fxX = fx.x ?? fx.ox;
      const fxY = fx.y ?? fx.oy;
      if (typeof fxX !== 'number' || typeof fxY !== 'number') return true;
      return Math.hypot(fxX - lp.x, fxY - lp.y) <= 280;
    };

    for (let i = 0; i < batch.length; i++) {
      const fx = batch[i];
      const audible = isNear(fx);
      if (fx.t === 'dmg') {
        this.dmgPool.spawn(fx.x, fx.y, fx.v, fx.c);
        this.particlePool.burst(fx.x, fx.y, fx.c === 1 ? 0xfbbf24 : fx.c === 2 ? 0xef4444 : 0xf97316, fx.c === 1 ? 6 : 3, 130, reduced);
        if (audible) {
          if (fx.c === 1) {
            soundEngine.play('crit');
          } else if (fx.c === 2) {
            soundEngine.play('playerHit');
          } else {
            soundEngine.play('enemyHit');
          }
        }
      } else if (fx.t === 'sword_clash') {
        const lpSkin = SWORD_SKINS.find((s) => s.id === lp?.skinId);
        const clashCol = fx.col || lpSkin?.edgeColor || 0xfef08a;
        this.transientRings.push({ x: fx.x, y: fx.y, r: 34, color: clashCol, life: 0.16, maxLife: 0.16 });
        this.slashArcs.push({
          x: fx.x,
          y: fx.y,
          ang: Math.random() * Math.PI * 2,
          len: 32 + Math.random() * 18,
          color: 0xffffff,
          life: 0.14,
          maxLife: 0.14,
        });
        this.slashArcs.push({
          x: fx.x,
          y: fx.y,
          ang: Math.random() * Math.PI * 2,
          len: 28 + Math.random() * 14,
          color: clashCol,
          life: 0.17,
          maxLife: 0.17,
        });
        this.particlePool.burst(fx.x, fx.y, 0xfef08a, 7, 190, reduced);
        this.particlePool.burst(fx.x, fx.y, clashCol, 5, 155, reduced);
        if (audible) {
          this.shakeTrauma = Math.min(0.35, this.shakeTrauma + 0.085);
          if (lp && Math.hypot((fx.x ?? 0) - lp.x, (fx.y ?? 0) - lp.y) <= 190) {
            this.hitstopTimer = Math.max(this.hitstopTimer, COMBAT_FEEL_TUNING.CLASH_HITSTOP_SEC);
            gamepadManager.rumble(45, 0.22, 0.14);
          }
          soundEngine.play('clash');
        }
      } else if (fx.t === 'parry') {
        const parryCol = fx.isAegis ? 0xfbbf24 : 0x38bdf8;
        this.transientRings.push({ x: fx.x, y: fx.y, r: 64, color: 0xffffff, life: 0.18, maxLife: 0.18 });
        this.transientRings.push({ x: fx.x, y: fx.y, r: 96, color: parryCol, life: 0.26, maxLife: 0.26 });
        this.slashArcs.push({ x: fx.x, y: fx.y, ang: Math.PI * 0.25, len: 56, color: 0xffffff, life: 0.17, maxLife: 0.17 });
        this.slashArcs.push({ x: fx.x, y: fx.y, ang: Math.PI * 0.75, len: 56, color: parryCol, life: 0.19, maxLife: 0.19 });
        this.particlePool.burst(fx.x, fx.y, parryCol, 14, 240, reduced);
        this.particlePool.burst(fx.x, fx.y, 0xfef08a, 8, 190, reduced);
        if (fx.playerId === localId || audible) {
          this.dmgPool.spawn(fx.x, fx.y - 22, fx.isAegis ? 'AEGIS COUNTER!' : 'PARRY!', 1);
          if (!isDemo) {
            this.hitstopTimer = Math.max(this.hitstopTimer, COMBAT_FEEL_TUNING.PARRY_HITSTOP_SEC);
            this.shakeTrauma = Math.min(0.45, this.shakeTrauma + 0.18);
            gamepadManager.rumble(95, 0.45, 0.35);
            soundEngine.play('parry');
          }
        }
      } else if (fx.t === 'dash_burst') {
        const dashCol = 0x38bdf8;
        this.transientRings.push({ x: fx.x, y: fx.y, r: 46, color: dashCol, life: 0.18, maxLife: 0.18 });
        this.particlePool.burst(fx.x, fx.y, dashCol, 9, 180, reduced);
        if (!isDemo && (fx.playerId === localId || audible)) {
          if (fx.playerId === localId) gamepadManager.rumble(45, 0.2, 0.12);
          soundEngine.play('dash');
        }
      } else if (fx.t === 'near_miss') {
        if (!isDemo && (!fx.playerId || fx.playerId === localId)) {
          this.transientRings.push({ x: fx.x, y: fx.y, r: 58, color: 0x38bdf8, life: 0.22, maxLife: 0.22 });
          this.particlePool.burst(fx.x, fx.y, 0xfef08a, 8, 165, reduced);
          this.dmgPool.spawn(fx.x, fx.y - 26, `CLOSE CALL! +${fx.nitro || 18} NITRO`, 1);
          soundEngine.play('nearMiss');
        }
      } else if (fx.t === 'clutch_kill') {
        this.transientRings.push({ x: fx.x, y: fx.y, r: 120, color: 0xf472b6, life: 0.3, maxLife: 0.3 });
        this.transientRings.push({ x: fx.x, y: fx.y, r: 170, color: 0xfbbf24, life: 0.38, maxLife: 0.38 });
        this.particlePool.burst(fx.x, fx.y, 0xf472b6, 16, 260, reduced);
        if (!isDemo && fx.killerId === localId) {
          this.hitstopTimer = Math.max(this.hitstopTimer, COMBAT_FEEL_TUNING.CLUTCH_HITSTOP_SEC);
          this.shakeTrauma = Math.min(0.6, this.shakeTrauma + 0.28);
          this.dmgPool.spawn(fx.x, fx.y - 34, 'CLUTCH OUTPLAY!', 1);
          soundEngine.play('clutch');
          this.bridge?.onBanner?.(`CLUTCH OUTPLAY! +${fx.bonusCoins || 35} Coins`);
        }
      } else if (fx.t === 'bounty_marked') {
        if (!isDemo && lp?.alive && fx.targetName) {
          this.bridge?.onBanner?.(`BOUNTY ACTIVE: ${fx.targetName} (+${fx.rewardCoins || 75} Coins)`);
        }
      } else if (fx.t === 'bounty_claimed') {
        this.transientRings.push({ x: fx.x, y: fx.y, r: 135, color: 0xfbbf24, life: 0.34, maxLife: 0.34 });
        this.particlePool.burst(fx.x, fx.y, 0xfbbf24, 18, 250, reduced);
        if (!isDemo && fx.killerId === localId) {
          this.dmgPool.spawn(fx.x, fx.y - 30, `BOUNTY +${fx.rewardCoins || 75}c!`, 1);
          soundEngine.play('bountyClaim');
          this.bridge?.onBanner?.(`BOUNTY CLAIMED! +${fx.rewardCoins || 75} Coins & +${fx.rewardScore || 150} Score`);
        }
      } else if (fx.t === 'zone_spawn') {
        this.transientRings.push({ x: fx.x, y: fx.y, r: 180, color: 0x38bdf8, life: 0.45, maxLife: 0.45 });
        if (!isDemo && lp?.alive) {
          this.bridge?.onBanner?.('FORGE SURGE ACTIVE — Capture for +2 Blades & Coins!');
        }
      } else if (fx.t === 'zone_captured') {
        this.transientRings.push({ x: fx.x, y: fx.y, r: 165, color: 0x34d399, life: 0.38, maxLife: 0.38 });
        this.transientRings.push({ x: fx.x, y: fx.y, r: 225, color: 0xfbbf24, life: 0.46, maxLife: 0.46 });
        this.particlePool.burst(fx.x, fx.y, 0x34d399, 20, 260, reduced);
        this.particlePool.burst(fx.x, fx.y, 0xfbbf24, 14, 220, reduced);
        if (!isDemo && (fx.playerId === localId || audible)) {
          if (fx.playerId === localId) {
            this.dmgPool.spawn(fx.x, fx.y - 26, 'FORGE CAPTURED!', 1);
            this.bridge?.onBanner?.(`FORGE CAPTURED! +${fx.swords || 2} Blades & +${fx.coins || 60} Coins`);
          }
          soundEngine.play('zoneCapture');
        }
      } else if (fx.t === 'perk_picked') {
        if (!isDemo && (!fx.playerId || fx.playerId === localId)) {
          const px = lp?.x ?? fx.x ?? 0;
          const py = lp?.y ?? fx.y ?? 0;
          this.transientRings.push({ x: px, y: py, r: 95, color: 0x34d399, life: 0.28, maxLife: 0.28 });
          this.particlePool.burst(px, py, 0x34d399, 12, 190, reduced);
          this.dmgPool.spawn(px, py - 24, fx.name || 'PERK ACTIVE!', 1);
          soundEngine.play('perkPick');
        }
      } else if (fx.t === 'tier_up') {
        const tierCol = typeof fx.color === 'string' ? parseInt(fx.color.replace('#', ''), 16) || 0xfbbf24 : 0xfbbf24;
        const px = fx.x ?? lp?.x ?? 0;
        const py = fx.y ?? lp?.y ?? 0;
        this.transientRings.push({ x: px, y: py, r: 125, color: tierCol, life: 0.34, maxLife: 0.34 });
        this.particlePool.burst(px, py, tierCol, 16, 220, reduced);
        if (!isDemo && (!fx.playerId || fx.playerId === localId)) {
          this.dmgPool.spawn(px, py - 28, `TIER ${fx.tier} · ${fx.name}!`, 1);
          soundEngine.play('tierUp');
          this.bridge?.onBanner?.(`BLADE TIER ${fx.tier}: ${fx.name} UNLOCKED!`);
        }
      } else if (fx.t === 'scatter_swords' && Array.isArray(fx.pts)) {
        const ox = fx.ox ?? 0;
        const oy = fx.oy ?? 0;
        const duration = 0.42;
        const until = now + duration * 1000;
        this.particlePool.burst(ox, oy, 0xfbbf24, 6, 150, reduced);
        const skinKey = fx.skinId && this.textures.exists(`sword_${fx.skinId}`)
          ? `sword_${fx.skinId}`
          : (this.textures.exists('sword_molten_edge') ? 'sword_molten_edge' : 'orb_sword');
        for (let j = 0; j < fx.pts.length && this.pendingScatterTargets.length < 64; j++) {
          const pt = fx.pts[j];
          this.recentScatterSpots.push({ x: pt.x, y: pt.y, until });
          this.pendingScatterTargets.push({
            ox,
            oy,
            tx: pt.x,
            ty: pt.y,
            skinKey,
            until,
            born: now,
          });
        }
        if (this.recentScatterSpots.length > 64) {
          this.recentScatterSpots.splice(0, this.recentScatterSpots.length - 64);
        }
      } else if (fx.t === 'explosion') {
        this.transientRings.push({ x: fx.x, y: fx.y, r: fx.r, color: 0xf97316, life: 0.28, maxLife: 0.28 });
        this.particlePool.burst(fx.x, fx.y, 0xf97316, 12, 220, reduced);
        if (audible) {
          soundEngine.play('clash');
        }
      } else if (fx.t === 'boss_slam') {
        this.transientRings.push({ x: fx.x, y: fx.y, r: fx.r, color: 0xef4444, life: 0.35, maxLife: 0.35 });
        this.particlePool.burst(fx.x, fx.y, 0xef4444, 16, 250, reduced);
        if (audible) {
          soundEngine.play('bossAttack');
          this.shakeTrauma = Math.min(0.45, this.shakeTrauma + 0.18);
        }
      } else if (fx.t === 'shadow') {
        this.particlePool.burst(fx.x, fx.y, 0xa855f7, 8, 160, reduced);
        if (audible) soundEngine.play('swing');
      } else if (fx.t === 'boss_spawn') {
        if (!onlyMine) {
          soundEngine.play('bossSpawn');
        }
      } else if (fx.t === 'boss_die') {
        this.particlePool.burst(fx.x, fx.y, 0xfbbf24, 20, 260, reduced);
        if (audible) {
          soundEngine.play('victory');
          this.shakeTrauma = Math.min(0.4, this.shakeTrauma + 0.14);
        }
      } else if (fx.t === 'evo') {
        if (!isDemo && (!fx.playerId || fx.playerId === localId)) {
          soundEngine.play('evolution');
          this.bridge?.onBanner?.(`EVOLVED: ${fx.name}`);
        }
      } else if (fx.t === 'gratitude' || fx.t === 'banner') {
        if (!isDemo && (!fx.playerId || fx.playerId === localId) && fx.text) {
          this.bridge?.onBanner?.(fx.text);
        }
      } else if (fx.t === 'kill_confirm') {
        const ringCol = fx.isKing ? 0xfbbf24 : fx.isBoss ? 0xf97316 : fx.combo >= 3 ? 0xc084fc : 0xf43f5e;
        this.transientRings.push({ x: fx.x, y: fx.y, r: 105, color: 0xffffff, life: 0.25, maxLife: 0.25 });
        this.transientRings.push({ x: fx.x, y: fx.y, r: 165, color: ringCol, life: 0.36, maxLife: 0.36 });
        this.slashArcs.push({ x: fx.x, y: fx.y, ang: Math.random() * Math.PI, len: 68, color: 0xffffff, life: 0.18, maxLife: 0.18 });
        this.slashArcs.push({ x: fx.x, y: fx.y, ang: Math.random() * Math.PI, len: 54, color: ringCol, life: 0.2, maxLife: 0.2 });
        this.particlePool.burst(fx.x, fx.y, ringCol, 18, 265, reduced);
        this.particlePool.burst(fx.x, fx.y, 0xfef08a, 10, 195, reduced);
        if (fx.killerId === localId) {
          const popLabel = fx.isKing
            ? 'KING SLAIN!'
            : fx.isFirstBlood
            ? 'FIRST BLOOD!'
            : fx.combo >= 2
            ? `${fx.combo}x STREAK!`
            : `+${fx.rewardScore || 40}`;
          this.dmgPool.spawn(fx.x, fx.y - 18, popLabel, 1);
          if (!isDemo) {
            this.hitstopTimer = Math.max(
              this.hitstopTimer,
              fx.isKing || fx.isBoss ? COMBAT_FEEL_TUNING.BOSS_KING_HITSTOP_SEC : COMBAT_FEEL_TUNING.KILL_HITSTOP_SEC
            );
            this.shakeTrauma = Math.min(0.54, this.shakeTrauma + (fx.isKing || fx.combo >= 3 ? 0.32 : 0.24));
            this.killZoomPunch = fx.isKing || fx.isBoss || fx.combo >= 3 ? 1.095 : 1.062;
            const sfx = fx.isKing
              ? 'kill_king'
              : fx.combo >= 4
              ? 'kill_mega'
              : fx.combo === 3
              ? 'kill_triple'
              : fx.combo === 2
              ? 'kill_double'
              : 'kill_confirm';
            soundEngine.play(sfx);
            this.bridge?.onKillConfirm?.(fx);
            this.bridge?.onBanner?.(`${popLabel} — ELIMINATED!`);
          }
        }
      } else if (fx.t === 'kill_feed') {
        if (!isDemo) {
          this.bridge?.onKillFeed?.({ ...fx, isMine: Boolean(localId && fx.killerId === localId) });
        }
      } else if (fx.t === 'clash') {
        this.particlePool.burst(fx.x, fx.y, fx.win ? 0x4ade80 : 0xfbbf24, fx.win ? 10 : 7, 190, reduced);
        if (audible) {
          soundEngine.play('clash');
        }
      } else if (fx.t === 'player_death') {
        const isLocalVictim = Boolean(fx.isLocal || (localId && fx.victimId === localId));
        const isLocalKiller = Boolean(localId && fx.killerId && fx.killerId === localId);
        const tauntText = fx.taunt || DEFAULT_DEATH_MESSAGE;
        this.transientRings.push({ x: fx.x, y: fx.y, r: 85, color: 0xffffff, life: 0.36, maxLife: 0.36 });
        this.transientRings.push({ x: fx.x, y: fx.y, r: 185, color: 0xef4444, life: 0.52, maxLife: 0.52 });
        this.particlePool.burst(fx.x, fx.y, 0xef4444, 28, 320, reduced);
        this.particlePool.burst(fx.x, fx.y, 0xfbbf24, 20, 250, reduced);
        if (isLocalVictim && !isDemo) {
          this.deathSlowMoTimer = 0.95;
          this.shakeTrauma = Math.min(0.85, this.shakeTrauma + 0.65);
          this.killZoomPunch = 1.32;
          gamepadManager.rumble(260, 0.75, 0.85);
          soundEngine.play('playerDeath');
          this.showKillerTaunt(fx.killerId, tauntText);
        } else {
          if (!isDemo && fx.killerId && fx.taunt && (isLocalKiller || audible)) {
            this.showKillerTaunt(fx.killerId, tauntText);
          }
          if (audible) {
            this.shakeTrauma = Math.min(0.55, this.shakeTrauma + 0.28);
            soundEngine.play('playerHit');
          }
        }
      } else if (fx.t === 'sfx') {
        if (!isDemo && (!fx.playerId || fx.playerId === localId)) soundEngine.play(fx.name);
      }
    }
  }

  update(_time, deltaMs) {
    const rawDt = Math.min(0.05, deltaMs / 1000);
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
    }
    if (this.deathSlowMoTimer > 0) {
      this.deathSlowMoTimer = Math.max(0, this.deathSlowMoTimer - rawDt);
    }
    const dt = this.hitstopTimer > 0 ? rawDt * 0.14 : this.deathSlowMoTimer > 0 ? rawDt * 0.42 : rawDt;
    const localSim = this.bridge?.getLocalSim?.();

    const isDemo = Boolean(this.bridge?.isDemo?.());

    // Self-heal stale touch joystick if pointer released over a DOM overlay (DeathScreen/Pause) or while dead
    const preState = localSim || multiplayerClient.room?.state;
    const preLocalId = localSim ? localSim.localId : multiplayerClient.room?.sessionId;
    const preLocalAlive = Boolean(preState?.players?.get(preLocalId)?.alive);
    if (this.joystick.active && (isDemo || !preLocalAlive || localSim?.paused || !this._isJoystickPointerStillDown())) {
      this.resetJoystick();
    }

    // 1. Poll Gamepad + gather movement input (keyboard + gamepad analog/D-Pad + virtual joystick)
    this._gpSnapshot = isDemo ? null : gamepadManager.read('arena');
    const { dx, dy } = isDemo ? { dx: 0, dy: 0 } : this._gatherMoveInput();
    const boostPressed = isDemo ? false : this._isBoostPressed();
    const inLen = Math.hypot(dx, dy);
    const normDx = inLen > 0.02 ? dx / Math.max(1, inLen) : 0;
    const normDy = inLen > 0.02 ? dy / Math.max(1, inLen) : 0;

    const dashPressed = !isDemo && (this._pressedKeys.has('KeyE') || this._pressedKeys.has('KeyF'));
    const dashEdge = (dashPressed && !this._wasDashKeyDown) || Boolean(this._gpSnapshot?.dashPressed);
    this._wasDashKeyDown = dashPressed;
    const attackPressed = !isDemo && this._pressedKeys.has('KeyJ');
    const blockPressed = !isDemo && (this._pressedKeys.has('KeyQ') || this._pressedKeys.has('KeyK'));
    const aimAngle = inLen > 0.02 ? Math.atan2(normDy, normDx) : 0;

    if (localSim) {
      if (!isDemo) localSim.setInput(dx, dy, boostPressed, dashEdge);
      localSim.step(dt);
    } else if (multiplayerClient.room) {
      multiplayerClient.tickFrame(_time, normDx, normDy, boostPressed, dashEdge, attackPressed, blockPressed, aimAngle);
    }

    const state = localSim || multiplayerClient.room?.state;
    const localId = localSim ? localSim.localId : multiplayerClient.room?.sessionId;
    if (!state) return;

    const cam = this.cameras.main;
    const wv = cam.worldView;
    const pad = 320;
    const vLeft = wv.x - pad;
    const vRight = wv.right + pad;
    const vTop = wv.y - pad;
    const vBottom = wv.bottom + pad;

    const dpr = this._getDpr();
    const cssW = cam.width / dpr;
    const cssH = cam.height / dpr;
    const isDesktop = cssW >= 1024 && cssH >= 640;
    const isLandscapeCompact = cssH < 520;
    this._mobileScales = this._computeMobileScales(cssW, cssH);
    const baseScreenZoom = this._computeBaseScreenZoom(cssW, cssH);
    const cssZoom = Math.max(0.4, cam.zoom / dpr);
    const landscapeCap = isLandscapeCompact ? 0.92 : 1.0;
    this._zoomTextScale = Math.min(
      1.85 * landscapeCap,
      Math.max(0.95 * landscapeCap, (landscapeCap * 1.04) / Math.pow(cssZoom, 0.72))
    );

    const stamp = ++this.syncFrame;
    const isLocalSim = Boolean(localSim);
    this._syncPlayers(state, localId, dt, _time, stamp, vLeft, vRight, vTop, vBottom, normDx, normDy, isLocalSim, boostPressed);
    const activeBoss = this._syncEnemies(state, localId, dt, _time, stamp, vLeft, vRight, vTop, vBottom, isLocalSim);
    this._syncOrbs(state, _time, dt, stamp, vLeft, vRight, vTop, vBottom);
    this._syncProjectiles(state, stamp, vLeft, vRight, vTop, vBottom);
    this._updateScatterAnims(dt);
    this._renderArenaObjectives(state, localId, _time);
    this._renderNitroTrails(dt);
    this._renderTransientFx(state, dt);
    this._renderSafeZone(state, localId);
    this._renderBigThreatPointers(state, localId, _time);
    const localAlive = Boolean(state.players?.get(localId)?.alive);
    this._renderJoystick(!isDemo && localAlive);
    this._updateAmbientMotes(dt, wv);
    this._updateKillerTaunt(rawDt);

    this.dmgPool.update(dt);
    this.particlePool.update(dt);
    this.nitroPool.update(dt);

    // Dynamic perspective camera zoom: pulls back smoothly as player grows larger so more of the map is visible
    const localView = this.playerViews.get(localId);
    if (localView) {
      const lp = state.players?.get(localId);
      const localMoving = inLen > 0.02 || Math.abs(lp?.vx || 0) > 4 || Math.abs(lp?.vy || 0) > 4;
      const localNitro = Boolean(lp?.alive && (lp?.boosting || (boostPressed && localMoving && (lp?.nitro ?? 100) > 2)));
      const desiredKick = localNitro ? 0.955 : 1;
      this.nitroZoomKick = Phaser.Math.Linear(this.nitroZoomKick, desiredKick, 1 - Math.exp((localNitro ? -10 : -7) * dt));
      this.killZoomPunch = Phaser.Math.Linear(this.killZoomPunch, 1, 1 - Math.exp(-8.5 * dt));

      const pScale = lp?.alive ? Math.max(1, lp.scale || 1) : 1;
      const sizeZoomOut = Math.max(0.46, 1 / (1 + (pScale - 1) * 0.58));
      const demoZoomBias = isDemo && isDesktop ? 0.96 : 1;
      const targetZoom = Math.max(0.38, baseScreenZoom * sizeZoomOut * this.nitroZoomKick * this.killZoomPunch * demoZoomBias) * dpr;
      if (Math.abs(cam.zoom - targetZoom) > 0.0015) {
        const zoomLerp = 1 - Math.exp(-5.5 * dt);
        cam.setZoom(Phaser.Math.Linear(cam.zoom, targetZoom, zoomLerp));
      }

      let demoWorldOffsetY = 0;
      if (isDemo) {
        const topUiH = cssW < 640 ? 105 : 138;
        const dockH = cssH < 480 ? 210 : cssH < 680 ? 285 : 338;
        const openCenterY = topUiH + Math.max(72, cssH - topUiH - dockH) * 0.5;
        const cssShiftUp = Phaser.Math.Clamp(cssH * 0.5 - openCenterY, 54, cssH * 0.23);
        const curCssZoom = Math.max(0.35, cam.zoom / dpr);
        demoWorldOffsetY = cssShiftUp / curCssZoom;
      }

      if (lp?.alive) {
        this.spectateTargetId = null;
        this.camFocusX = localView.container.x;
        this.camFocusY = localView.container.y + demoWorldOffsetY;
      } else {
        const killerView = this.spectateTargetId
          ? this.playerViews.get(this.spectateTargetId) || this.enemyViews.get(this.spectateTargetId)
          : null;
        const goalX = killerView ? killerView.container.x : localView.container.x;
        const goalY = (killerView ? killerView.container.y : localView.container.y) + demoWorldOffsetY;
        if (this.camFocusX == null || this.camFocusY == null) {
          this.camFocusX = localView.container.x;
          this.camFocusY = localView.container.y + demoWorldOffsetY;
        }
        const panLerp = 1 - Math.exp(-8.5 * dt);
        this.camFocusX = Phaser.Math.Linear(this.camFocusX, goalX, panLerp);
        this.camFocusY = Phaser.Math.Linear(this.camFocusY, goalY, panLerp);
      }

      cam.scrollX = (this.camFocusX ?? localView.container.x) - cam.width / 2;
      cam.scrollY = (this.camFocusY ?? (localView.container.y + demoWorldOffsetY)) - cam.height / 2;

      if (this.shakeTrauma > 0) {
        const shake = this.shakeTrauma * this.shakeTrauma * 6;
        cam.scrollX += Math.sin(_time * 0.05) * shake;
        cam.scrollY += Math.cos(_time * 0.06) * shake;
        this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.8);
      }
    }

    // Music switching on boss presence (disabled during menu tutorial)
    if (!isDemo) {
      if (activeBoss && !this.wasBossActive) {
        this.wasBossActive = true;
        soundEngine.setMusicTrack('boss');
      } else if (!activeBoss && this.wasBossActive) {
        this.wasBossActive = false;
        soundEngine.setMusicTrack(state.mapId === 'dark' || state.mapId === 'dungeon' ? 'dark' : 'battle');
      }
    }

    // Throttled HUD state emission
    const lpHud = state.players?.get(localId);
    const outZoneActive = Boolean(lpHud?.alive && (lpHud?.outsideZoneTimer || 0) > 0.01);
    const retentionMeta = isLocalSim
      ? localSim.getLocalRetentionMeta()
      : (() => {
          const obj = multiplayerClient.objectiveState || {};
          const pSt = multiplayerClient.perkState || {};
          const streakKills = multiplayerClient.streakKills || 0;
          const streakTier = resolveStreakTier(streakKills);
          const nextStreakTier = getNextStreakTier(streakKills);
          const bladeTier = resolveBladeTier(lpHud?.swordCount || 2);
          let activeHook = null;
          if (pSt.pendingOffer) {
            activeHook = { kind: 'perk', label: 'PERK READY — Pick a Tactical Edge', accent: '#34D399' };
          } else if (obj.forgeZone) {
            activeHook = { kind: 'zone', label: 'FORGE SURGE — Capture for +2 Blades & +60c', accent: '#38BDF8' };
          } else if (obj.bounty && obj.bounty.targetId !== localId) {
            activeHook = {
              kind: 'bounty',
              label: `BOUNTY: ${obj.bounty.targetName} (+${obj.bounty.rewardCoins || 75}c)`,
              accent: '#FBBF24',
            };
          } else if (nextStreakTier && streakKills > 0) {
            const rem = Math.max(1, nextStreakTier.minKills - streakKills);
            activeHook = {
              kind: 'streak',
              label: `${rem} KILL${rem > 1 ? 'S' : ''} TO ${nextStreakTier.label} (${nextStreakTier.rewardMult}x)`,
              accent: nextStreakTier.color,
            };
          }
          return {
            bladeTier,
            streakKills,
            streakTier,
            nextStreakTier,
            bestStreak: streakKills,
            perks: pSt.perks || {},
            pendingPerkOffer: pSt.pendingOffer || null,
            dashCooldown: Math.max(0, Number((lpHud?.dashCooldown || 0).toFixed(2))),
            dashMaxCooldown: MOVEMENT_TUNING.DASH_COOLDOWN_SEC,
            isDashing: (lpHud?.dashTimer || 0) > 0,
            furyTimer: 0,
            forgeZone: obj.forgeZone || null,
            bounty: obj.bounty || null,
            activeHook,
          };
        })();
    const perkKey = retentionMeta?.pendingPerkOffer ? `P${retentionMeta.pendingPerkOffer.level}` : 'P0';
    const zoneKey = retentionMeta?.forgeZone ? `Z${Math.round(retentionMeta.forgeZone.progress * 10)}` : 'Z0';
    const hudKey = lpHud
      ? `${lpHud.swordCount}|${lpHud.level}|${lpHud.accountLevel || 1}|${lpHud.alive}|${outZoneActive}|${perkKey}|${zoneKey}`
      : '';
    const emitInterval = isDemo ? 240 : outZoneActive ? 85 : 115;
    if (lpHud && (_time - this.lastHudEmit > emitInterval || hudKey !== this._lastHudKey)) {
      this.lastHudEmit = _time;
      this._lastHudKey = hudKey;
      const lp = lpHud;
      if (lp) {
        const mySwords = Math.max(1, lp.swordCount || 1);
        const myLevel = Math.max(1, lp.level || 1);
        let humanCount = 0;
        let aliveCount = 0;
        let friendCount = 0;
        let enemyCount = 0;
        const minimapDots = [];

        state.players?.forEach((pl, pid) => {
          if (!pl.isBot) humanCount += 1;
          if (!pl.alive) return;
          aliveCount += 1;
          if (pid === localId) return;
          const isFriend = !pl.isBot;
          if (isFriend) {
            friendCount += 1;
          } else {
            enemyCount += 1;
          }
          const plSwords = Math.max(1, pl.swordCount || 1);
          const plLvl = Math.max(1, pl.level || 1);
          const isDanger = !isFriend && (plSwords > mySwords || plLvl > myLevel || Boolean(pl.isKing));
          minimapDots.push({
            x: Math.round(pl.x || 0),
            y: Math.round(pl.y || 0),
            kind: isFriend ? 'friend' : isDanger ? 'danger' : 'enemy',
            isBoss: false,
            isKing: Boolean(pl.isKing),
          });
        });

        state.enemies?.forEach((en) => {
          if ((en.hp ?? en.swordCount ?? 0) <= 0) return;
          enemyCount += 1;
          const eSwords = Math.max(1, en.swordCount || 1);
          const isDanger = eSwords > mySwords || eSwords > myLevel || Boolean(en.isBoss) || Boolean(en.isKing);
          minimapDots.push({
            x: Math.round(en.x || 0),
            y: Math.round(en.y || 0),
            kind: isDanger ? 'danger' : 'enemy',
            isBoss: Boolean(en.isBoss),
            isKing: Boolean(en.isKing),
          });
        });

        const outElapsed = lp.alive ? Math.max(0, lp.outsideZoneTimer || 0) : 0;
        const resolvedLocalThemeId = lp.colorTheme || this.bridge?.getColorTheme?.() || '';
        this.bridge?.onHudUpdate?.({
          playerName: lp.name || 'Warrior',
          characterId: lp.characterId || 'crimson_knight',
          colorTheme: resolvedLocalThemeId,
          level: lp.level,
          accountLevel: Math.max(1, Math.floor(Number(lp.accountLevel) || 1)),
          xp: lp.xp,
          xpToNext: lp.xpToNext,
          score: lp.score,
          kills: lp.kills,
          bossKills: lp.bossKills,
          pvpKills: lp.pvpKills,
          coins: lp.coins,
          alive: lp.alive,
          respawnTimer: Math.ceil(lp.respawnTimer || 0),
          spawnProtectTimer: Number((lp.spawnProtectTimer || 0).toFixed(1)),
          swordCount: lp.swordCount,
          shieldCount: lp.shieldCount || 0,
          shieldTimer: Number((lp.shieldTimer || 0).toFixed(1)),
          shieldMaxTimer: 6.0,
          speedBoostTimer: Number((lp.speedBoostTimer || 0).toFixed(1)),
          speedBoostMaxTimer: 4.5,
          magnetTimer: Number((lp.magnetTimer || 0).toFixed(1)),
          magnetMaxTimer: 8.0,
          outsideZoneTimer: Number(outElapsed.toFixed(1)),
          outsideZoneRemaining: outElapsed > 0.01 ? Math.max(0, Number((5.0 - outElapsed).toFixed(1))) : 0,
          weaponsCsv: lp.weaponsCsv,
          evolutionsCsv: lp.evolutionsCsv,
          nitro: Math.round(lp.nitro ?? 100),
          boosting: Boolean(lp.boosting),
          bladeTier: retentionMeta?.bladeTier || resolveBladeTier(lp.swordCount || 2),
          streakKills: retentionMeta?.streakKills || 0,
          streakTier: retentionMeta?.streakTier || null,
          nextStreakTier: retentionMeta?.nextStreakTier || null,
          bestStreak: retentionMeta?.bestStreak || 0,
          perks: retentionMeta?.perks || {},
          pendingPerkOffer: retentionMeta?.pendingPerkOffer || null,
          dashCooldown: retentionMeta?.dashCooldown || 0,
          dashMaxCooldown: retentionMeta?.dashMaxCooldown || MOVEMENT_TUNING.DASH_COOLDOWN_SEC,
          isDashing: Boolean(retentionMeta?.isDashing),
          furyTimer: retentionMeta?.furyTimer || 0,
          forgeZone: retentionMeta?.forgeZone || null,
          bounty: retentionMeta?.bounty || null,
          activeHook: retentionMeta?.activeHook || null,
          roomCode: state.roomCode || '',
          isPrivate: Boolean(state.isPrivate),
          isMultiplayer: !isLocalSim,
          humanCount,
          aliveCount,
          friendCount,
          enemyCount,
          arenaRadius: ARENA_RADIUS,
          minimap: {
            local: {
              x: Math.round(lp.x || 0),
              y: Math.round(lp.y || 0),
              alive: Boolean(lp.alive),
            },
            dots: minimapDots,
            forgeZone: retentionMeta?.forgeZone
              ? {
                  x: Math.round(retentionMeta.forgeZone.x || 0),
                  y: Math.round(retentionMeta.forgeZone.y || 0),
                  radius: Math.round(retentionMeta.forgeZone.radius || 210),
                  contested: Boolean(retentionMeta.forgeZone.contested),
                }
              : null,
            bounty:
              retentionMeta?.bounty && retentionMeta.bounty.targetId !== localId
                ? {
                    x: Math.round(retentionMeta.bounty.x || 0),
                    y: Math.round(retentionMeta.bounty.y || 0),
                  }
                : null,
          },
          matchTime: Math.floor(state.matchTime || 0),
          remainingTime: Math.max(0, Math.ceil(MATCH_DURATION_SECONDS - (state.matchTime || 0))),
          safeRadius: Math.round(state.safeRadius || ARENA_RADIUS),
          wave: state.wave || 1,
          boss: activeBoss
            ? {
                name: state.bossAlert || 'Colossal Titan',
                swordCount: Math.max(0, activeBoss.swordCount || 0),
                maxSwords: Math.max(1, activeBoss.maxHp || activeBoss.swordCount || 1),
              }
            : null,
        });
      }
    }
  }

  _claimScatterTarget(cx, cy, defaultSkinKey) {
    let bestIdx = -1;
    let bestDist = 320 * 320;
    for (let i = 0; i < this.pendingScatterTargets.length; i++) {
      const tgt = this.pendingScatterTargets[i];
      const dx = tgt.ox - cx;
      const dy = tgt.oy - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist) {
        bestDist = d2;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      return this.pendingScatterTargets.splice(bestIdx, 1)[0];
    }
    const ang = Math.random() * TWO_PI;
    const dist = 75 + Math.random() * 85;
    const maxBound = ARENA_RADIUS - 50;
    const tx = Phaser.Math.Clamp(cx + Math.cos(ang) * dist, -maxBound, maxBound);
    const ty = Phaser.Math.Clamp(cy + Math.sin(ang) * dist, -maxBound, maxBound);
    const until = performance.now() + 450;
    this.recentScatterSpots.push({ x: tx, y: ty, until });
    return {
      ox: cx,
      oy: cy,
      tx,
      ty,
      skinKey: defaultSkinKey,
      until,
      born: performance.now(),
    };
  }

  _spawnLostSword(cx, cy, sw, skinKey, pScale, isLocal) {
    if (!sw) return;
    const wx = cx + sw.x;
    const wy = cy + sw.y;
    const target = this._claimScatterTarget(cx, cy, skinKey);
    const texKey = (sw.texture && sw.texture.key) ? sw.texture.key : (target.skinKey || skinKey || 'sword_molten_edge');
    const lostSprite = this.scatterSpritePool.acquire(texKey, wx, wy, 68);
    lostSprite.setScale(sw.scaleX || 0.22);
    lostSprite.setRotation(sw.rotation);
    lostSprite.setOrigin(0.5, 0.7);

    const reduced = Boolean(this.bridge?.isReducedParticles?.());
    this.particlePool.burst(wx, wy, 0xfde047, 4, 110, reduced);

    if (isLocal && !this.bridge?.isDemo?.()) {
      soundEngine.play('swordBreak');
    }

    const { orbBoost } = this._mobileScales;
    this.scatterAnims.push({
      sprite: lostSprite,
      sx: wx,
      sy: wy,
      tx: target.tx,
      ty: target.ty,
      startScale: sw.scaleX || 0.22 * orbBoost,
      targetScale: 0.52 * orbBoost,
      elapsed: 0,
      duration: 0.42 + Math.random() * 0.08,
      arcH: 34 + Math.random() * 26,
      spin: (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 8),
      trailTimer: 0,
    });

    this.swordPool.release(sw);
  }

  _updateScatterAnims(dt) {
    const reduced = Boolean(this.bridge?.isReducedParticles?.());
    const now = performance.now();
    const { orbBoost } = this._mobileScales;

    // Flush any pending scatter targets that were not claimed by detached blades
    if (this.pendingScatterTargets && this.pendingScatterTargets.length > 0) {
      for (let j = this.pendingScatterTargets.length - 1; j >= 0; j--) {
        const tgt = this.pendingScatterTargets[j];
        if (now - tgt.born > 50 || this.scatterAnims.length < 32) {
          this.pendingScatterTargets.splice(j, 1);
          const sprite = this.scatterSpritePool.acquire(tgt.skinKey || 'orb_sword', tgt.ox, tgt.oy, 68);
          sprite.setScale(0.52 * orbBoost);
          this.scatterAnims.push({
            sprite,
            sx: tgt.ox,
            sy: tgt.oy,
            tx: tgt.tx,
            ty: tgt.ty,
            startScale: 0.52 * orbBoost,
            targetScale: 0.52 * orbBoost,
            elapsed: 0,
            duration: 0.38 + Math.random() * 0.06,
            arcH: 36 + Math.random() * 28,
            spin: (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 8),
            trailTimer: 0,
          });
        }
      }
    }

    for (let i = this.scatterAnims.length - 1; i >= 0; i--) {
      const a = this.scatterAnims[i];
      a.elapsed += dt;
      const t = Math.min(1, a.elapsed / a.duration);
      // Smooth cubic ease-out for elegant deceleration
      const ease = 1 - Math.pow(1 - t, 3);
      const x = a.sx + (a.tx - a.sx) * ease;
      const y = a.sy + (a.ty - a.sy) * ease - Math.sin(t * Math.PI) * a.arcH;
      a.sprite.setPosition(x, y);

      // Decelerate spin gracefully with air drag
      a.spin *= Math.exp(-2.2 * dt);
      a.sprite.rotation += a.spin * dt;

      // Smooth scale interpolation from initial blade size to orb size
      const baseScale = a.startScale + (a.targetScale - a.startScale) * ease;
      a.sprite.setScale(baseScale + Math.sin(t * Math.PI) * 0.08);

      // Spark trail during flight
      a.trailTimer = (a.trailTimer || 0) + dt;
      if (a.trailTimer >= 0.052 && !reduced && t < 0.85) {
        a.trailTimer = 0;
        this.particlePool.burst(x, y, 0xfde047, 1, 35, true);
      }

      if (t >= 1) {
        this.particlePool.burst(a.tx, a.ty, 0xfbbf24, 3, 75, reduced);
        this.scatterSpritePool.release(a.sprite);
        this.scatterAnims.splice(i, 1);
      }
    }

    const nowClean = performance.now();
    while (this.recentScatterSpots.length > 0 && this.recentScatterSpots[0].until <= nowClean) {
      this.recentScatterSpots.shift();
    }
  }

  _syncPlayers(state, localId, dt, timeMs, stamp, vLeft, vRight, vTop, vBottom, normDx = 0, normDy = 0, isLocalSim = false, boostPressed = false) {
    const remoteLerp = 1 - Math.pow(0.0001, dt);
    const softDriftLerp = 1 - Math.exp(-4.5 * dt);
    const idleSettleLerp = 1 - Math.exp(-10 * dt);
    const now = timeMs || performance.now();

    const { faceBoost, swordBoost, orbitBoost } = this._mobileScales;

    state.players?.forEach((p, id) => {
      let view = this.playerViews.get(id);
      if (!view) {
        const pooled = this.playerViewPool.acquire(p.x || 0, p.y || 0);
        const isLocalSpawn = id === localId;
        const botFaceIdx = p.isBot && !isLocalSpawn ? Math.floor(Math.random() * 28) : -1;
        const charTexKey = this._resolvePlayerTextureKey(p, id, localId, botFaceIdx);
        if (this.textures.exists(charTexKey)) pooled.body.setTexture(charTexKey);
        pooled.body.setScale((p.scale || 1) * 0.5 * faceBoost);
        const isKing = Boolean(p.isKing);
        const isFriend = !isLocalSpawn && !p.isBot;
        const displayName = String(p.name || 'Warrior').slice(0, 16);
        const nameColor = isLocalSpawn ? '#FEF08A' : isFriend ? '#4ADE80' : isKing ? '#FBBF24' : '#F8FAFC';
        pooled.nameTxt.setText(displayName);
        pooled.nameTxt.setColor(nameColor);
        pooled.nameTxt.setVisible(true);
        pooled.crown.setVisible(isKing);
        const initialAccountLevel = Math.max(1, Math.floor(Number(p.accountLevel) || 1));
        const badgeColor = isLocalSpawn ? '#FDE047' : isKing ? '#FBBF24' : isFriend ? '#4ADE80' : '#38BDF8';
        pooled.lvlBadge.setText(`Lv.${initialAccountLevel}`);
        pooled.lvlBadge.setColor(badgeColor);

        view = Object.assign(pooled, {
          charTexKey,
          botFaceIdx,
          wasAlive: Boolean(p.alive),
          lvlBaseY: 36,
          lvlPhase: Math.random() * TWO_PI,
          orbitAngle: p.orbitAngle || 0,
          stamp,
          lastLevel: initialAccountLevel,
          lastSwordCount: p.swordCount,
          lastBadgeColor: badgeColor,
          lastSkinKey: '',
          lastScale: p.scale || 1,
          lastBodyScale: -1,
          lastLabelMult: -1,
          lastZoomTextScale: -1,
          lastIsKing: isKing,
          lastIsBot: Boolean(p.isBot),
          lastName: p.name || 'Warrior',
          lastSwordRange: -1,
          lastVfxThemeId: '',
          lastServerX: p.x,
          lastServerY: p.y,
          predVx: p.vx || 0,
          predVy: p.vy || 0,
          patchAge: 0,
          nitroBlend: 0,
          wasNitro: false,
          wasPotion: false,
          wasMagnet: false,
          hitFlashTimer: 0,
          hadHitFlash: false,
          lastMoveDirX: 0,
          lastMoveDirY: -1,
          ghostTimer: 0,
          streakTimer: 0,
          trailTimer: 0,
        });
        this.playerViews.set(id, view);
      }

      view.stamp = stamp;
      if (!p.alive) {
        view.wasAlive = false;
        if (view.container.visible) view.container.setVisible(false);
        view.nitroBlend = 0;
        view.wasNitro = false;
        view.wasMagnet = false;
        view.nitroAura.setVisible(false);
        view.nitroFlame.setVisible(false);
        view.magnetAura?.setVisible(false);
        view.shieldRing?.setVisible(false);
        view.speedAura?.setVisible(false);
        view.trailPoints.length = 0;
        view.lastServerX = p.x;
        view.lastServerY = p.y;
        return;
      }

      const isLocal = id === localId;
      const renderX = isLocalSim ? p.x : multiplayerClient.getPredictedValue(p, 'x', p.x);
      const renderY = isLocalSim ? p.y : multiplayerClient.getPredictedValue(p, 'y', p.y);
      const inView = isLocal || id === this.spectateTargetId || (renderX >= vLeft && renderX <= vRight && renderY >= vTop && renderY <= vBottom);

      if (!inView) {
        if (view.container.visible) view.container.setVisible(false);
        view.nitroBlend = 0;
        view.wasNitro = false;
        view.wasPotion = false;
        view.wasMagnet = false;
        view.nitroAura.setVisible(false);
        view.nitroFlame.setVisible(false);
        view.magnetAura?.setVisible(false);
        view.shieldRing?.setVisible(false);
        view.speedAura?.setVisible(false);
        view.trailPoints.length = 0;
        view.container.x = renderX;
        view.container.y = renderY;
        view.lastServerX = renderX;
        view.lastServerY = renderY;
        return;
      }

      if (!view.container.visible) {
        view.container.setVisible(true);
        view.container.x = renderX;
        view.container.y = renderY;
        view.lastServerX = renderX;
        view.lastServerY = renderY;
        view.predVx = p.vx || 0;
        view.predVy = p.vy || 0;
        view.patchAge = 0;
      } else if (isLocalSim) {
        view.container.x = p.x;
        view.container.y = p.y;
        view.predVx = p.vx || 0;
        view.predVy = p.vy || 0;
      } else {
        // Colyseus v0.18 Predict handles BOTH local rollback reconciliation (smoothMs: 50)
        // AND remote entity interpolation (mode: "lerp", delay: 80) directly!
        view.container.x = renderX;
        view.container.y = renderY;
        view.lastServerX = renderX;
        view.lastServerY = renderY;
        view.predVx = p.vx || 0;
        view.predVy = p.vy || 0;
      }

      const pScale = p.scale || 1;
      const bodyScale = pScale * faceBoost;
      const sRange = (p.swordRange || 46) * orbitBoost;
      const zoomTextScale = this._zoomTextScale;
      const labelMult = Math.max(1, 1 + (pScale - 1) * 0.72) * faceBoost;
      if (Math.abs((view.lastBodyScale ?? view.lastScale ?? -1) - bodyScale) > 0.002) {
        view.lastScale = pScale;
        view.lastBodyScale = bodyScale;
        view.body.setScale(bodyScale * 0.5);
      }
      if (
        Math.abs((view.lastLabelMult ?? -1) - bodyScale) > 0.002 ||
        Math.abs((view.lastZoomTextScale ?? -1) - zoomTextScale) > 0.002
      ) {
        view.lastLabelMult = bodyScale;
        view.lastZoomTextScale = zoomTextScale;
        view.lastSwordRange = sRange;
        // Player name snugly ABOVE face, Crown above name if King, Lv.X snugly BELOW face
        const faceHalfH = 30 * bodyScale;
        const nameY = -(faceHalfH + 11 * zoomTextScale);
        const crownY = nameY - 17 * zoomTextScale;
        const levelY = faceHalfH + 9 * zoomTextScale;
        view.lvlBaseY = levelY;
        view.nameTxt.setVisible(true);
        view.nameTxt.setY(nameY);
        view.nameTxt.setScale(zoomTextScale);
        view.crown?.setY(crownY);
        view.lvlBadge.setY(levelY);
        view.lvlBadge.setScale(zoomTextScale);
      }

      const isProtected = (p.spawnProtectTimer || 0) > 0 || p.invulnTimer > 0.35;
      const targetAlpha = isProtected ? 0.68 + 0.18 * Math.sin(now * 0.02) : 1;
      if (Math.abs(view.body.alpha - targetAlpha) > 0.01) {
        view.body.setAlpha(targetAlpha);
      }

      const isKing = Boolean(p.isKing);
      const isBot = Boolean(p.isBot);
      const isFriend = !isLocal && !isBot;
      const nextName = String(p.name || 'Warrior').slice(0, 16);
      if (view.lastName !== nextName) {
        view.lastName = nextName;
        view.nameTxt.setText(nextName);
      }
      if (view.lastIsKing !== isKing || view.lastIsBot !== isBot) {
        view.lastIsKing = isKing;
        view.lastIsBot = isBot;
        view.crown?.setVisible(isKing);
        view.nameTxt.setColor(isLocal ? '#FEF08A' : isFriend ? '#4ADE80' : isKing ? '#FBBF24' : '#F8FAFC');
      }

      if (!view.wasAlive && p.alive && p.isBot && !isLocal) {
        view.botFaceIdx = Math.floor(Math.random() * 28);
      }
      view.wasAlive = Boolean(p.alive);

      const nextCharKey = this._resolvePlayerTextureKey(p, id, localId, view.botFaceIdx);
      if (view.charTexKey !== nextCharKey && this.textures.exists(nextCharKey)) {
        view.charTexKey = nextCharKey;
        view.body.setTexture(nextCharKey);
      }

      const sCount = Math.max(0, p.swordCount ?? 0);
      if (sCount < (view.lastSwordCount ?? sCount)) {
        view.hitFlashTimer = 0.14;
        if (isLocal && !this.bridge?.isDemo?.()) {
          this.shakeTrauma = Math.min(0.6, this.shakeTrauma + 0.22);
          soundEngine.play('swordBreak');
        }
      }
      view.lastSwordCount = sCount;
      if (view.hitFlashTimer > 0) {
        view.hitFlashTimer = Math.max(0, view.hitFlashTimer - dt);
        view.body.setTint(0xfca5a5);
        view.body.setScale(bodyScale * 0.5 * (1 + (view.hitFlashTimer / 0.14) * 0.18));
        view.hadHitFlash = true;
      } else if (view.hadHitFlash) {
        view.hadHitFlash = false;
        view.body.clearTint();
        view.body.setScale(bodyScale * 0.5);
      }

      const bridgeAccountLvl = isLocal ? Number(this.bridge?.getAccountLevel?.() || 1) : 1;
      const displayLevel = Math.max(
        1,
        Math.floor(Number(p.accountLevel) || 1),
        isLocal ? Math.floor(bridgeAccountLvl) : 1
      );
      if (view.lastLevel !== displayLevel) {
        view.lastLevel = displayLevel;
        view.lvlBadge.setText(`Lv.${displayLevel}`);
      }
      const nextBadgeColor = isLocal ? '#FDE047' : isFriend ? '#4ADE80' : isKing ? '#FBBF24' : '#38BDF8';
      if (view.lastBadgeColor !== nextBadgeColor) {
        view.lastBadgeColor = nextBadgeColor;
        view.lvlBadge.setColor(nextBadgeColor);
      }

      const isMoving = (isLocal && (normDx !== 0 || normDy !== 0)) || Math.abs(p.vx || 0) > 4 || Math.abs(p.vy || 0) > 4;
      if (isLocal && (normDx !== 0 || normDy !== 0)) {
        view.lastMoveDirX = normDx;
        view.lastMoveDirY = normDy;
      } else {
        const vMag = Math.hypot(p.vx || 0, p.vy || 0);
        if (vMag > 6) {
          view.lastMoveDirX = (p.vx || 0) / vMag;
          view.lastMoveDirY = (p.vy || 0) / vMag;
        }
      }

      const isNitro = Boolean(p.boosting || (isLocal && boostPressed && isMoving && (p.nitro ?? 100) > 2));
      const isPotion = (p.speedBoostTimer || 0) > 0;
      const resolvedThemeId = p.colorTheme || (isLocal ? (this.bridge?.getColorTheme?.() || '') : '');
      const vfxTheme = resolvePlayerColorTheme(p.characterId, resolvedThemeId);
      if (view.lastVfxThemeId !== vfxTheme.id) {
        view.lastVfxThemeId = vfxTheme.id;
        const auraKey = this.textures.exists(`fx_nitro_aura_${vfxTheme.id}`) ? `fx_nitro_aura_${vfxTheme.id}` : 'fx_nitro_aura';
        const flameKey = this.textures.exists(`fx_nitro_flame_${vfxTheme.id}`) ? `fx_nitro_flame_${vfxTheme.id}` : 'fx_nitro_flame';
        const shieldKey = this.textures.exists(`fx_shield_ring_${vfxTheme.id}`) ? `fx_shield_ring_${vfxTheme.id}` : 'fx_shield_ring';
        view.nitroAura?.setTexture(auraKey);
        view.nitroFlame?.setTexture(flameKey);
        view.shieldRing?.setTexture(shieldKey);
      }

      if (view.shieldRing) {
        const shields = p.shieldCount || 0;
        const shTimer = p.shieldTimer || 0;
        if (shields > 0) {
          view.shieldRing.setVisible(true);
          const pulse = 0.96 + 0.055 * Math.sin(now * 0.009);
          view.shieldRing.setScale(bodyScale * (0.62 + shields * 0.04) * pulse);
          const warnBlink = shTimer > 0 && shTimer <= 1.8 ? 0.48 + 0.46 * Math.sin(now * 0.025) : 0.92;
          view.shieldRing.setAlpha(warnBlink);
          view.shieldRing.rotation += 1.65 * dt;
        } else if (view.shieldRing.visible) {
          view.shieldRing.setVisible(false);
        }
      }
      const isMagnet = (p.magnetTimer || 0) > 0;
      if (view.magnetAura) {
        if (isMagnet) {
          view.magnetAura.setVisible(true);
          const mPulse = 0.94 + 0.085 * Math.sin(now * 0.012);
          const mBlink = (p.magnetTimer || 0) <= 1.6 ? 0.42 + 0.45 * Math.sin(now * 0.028) : 0.88;
          view.magnetAura.setScale(bodyScale * 0.86 * mPulse);
          view.magnetAura.setAlpha(mBlink);
          view.magnetAura.rotation += 2.1 * dt;
        } else if (view.magnetAura.visible) {
          view.magnetAura.setVisible(false);
        }
      }
      if (isMagnet && !view.wasMagnet) {
        this.transientRings.push({
          x: view.container.x,
          y: view.container.y,
          r: 72 * pScale,
          color: 0x38bdf8,
          life: 0.28,
          maxLife: 0.28,
        });
      }
      view.wasMagnet = isMagnet;

      if (view.speedAura) {
        if (isPotion) {
          view.speedAura.setVisible(true);
          const pPulse = 0.94 + 0.08 * Math.sin(now * 0.024);
          const spBlink = (p.speedBoostTimer || 0) <= 1.2 ? 0.48 + 0.42 * Math.sin(now * 0.028) : 0.9;
          view.speedAura.setScale(bodyScale * 0.72 * pPulse);
          view.speedAura.setAlpha(spBlink);
          view.speedAura.rotation -= 5.8 * dt;
        } else if (view.speedAura.visible) {
          view.speedAura.setVisible(false);
        }
      }
      const reduced = Boolean(this.bridge?.isReducedParticles?.());
      const moveAng = Math.atan2(view.lastMoveDirY, view.lastMoveDirX);
      const backAng = moveAng + Math.PI;

      // Speed Potion activation burst
      if (isPotion && !view.wasPotion) {
        this.transientRings.push({
          x: view.container.x,
          y: view.container.y,
          r: 62 * pScale,
          color: 0x34d399,
          life: 0.24,
          maxLife: 0.24,
        });
      }
      view.wasPotion = isPotion;

      // Nitro ignition burst + shockwave ring + SFX
      if (isNitro && !view.wasNitro) {
        this.transientRings.push({
          x: view.container.x,
          y: view.container.y,
          r: 68 * pScale,
          color: vfxTheme.primaryHex,
          life: 0.22,
          maxLife: 0.22,
        });
        const burstCount = reduced ? 3 : 7;
        for (let b = 0; b < burstCount; b++) {
          const spread = (Math.random() - 0.5) * 0.95;
          const lateral = (Math.random() - 0.5) * 28 * pScale;
          const perpX = -view.lastMoveDirY * lateral;
          const perpY = view.lastMoveDirX * lateral;
          this.nitroPool.spawnStreak(
            view.container.x - view.lastMoveDirX * 14 * pScale + perpX,
            view.container.y - view.lastMoveDirY * 14 * pScale + perpY,
            backAng + spread,
            b % 2 === 0 ? vfxTheme.brightHex : vfxTheme.primaryHex,
            270 + Math.random() * 140,
            (0.95 + Math.random() * 0.45) * pScale,
            (0.75 + Math.random() * 0.35) * pScale,
            false
          );
        }
        if (isLocal && !this.bridge?.isDemo?.()) soundEngine.play('nitro');
      }
      view.wasNitro = isNitro;

      // Smoothly ramp nitro aura + directional thruster flame cone
      view.nitroBlend = Phaser.Math.Linear(view.nitroBlend, isNitro ? 1 : 0, 1 - Math.exp((isNitro ? -16 : -10) * dt));
      if (view.nitroBlend > 0.025) {
        const b = view.nitroBlend;
        const pulse = 0.92 + 0.08 * Math.sin(now * 0.032);
        const flickerX = 0.86 + 0.14 * Math.sin(now * 0.064);
        const flickerY = 0.85 + 0.22 * Math.cos(now * 0.055);

        view.nitroAura.setVisible(true);
        view.nitroAura.setScale(bodyScale * (0.9 + 0.16 * b) * pulse);
        view.nitroAura.setAlpha(0.66 * b);

        view.nitroFlame.setVisible(true);
        view.nitroFlame.setPosition(-view.lastMoveDirX * 12 * bodyScale, -view.lastMoveDirY * 12 * bodyScale);
        view.nitroFlame.setRotation(moveAng + HALF_PI);
        view.nitroFlame.setScale(bodyScale * (0.72 + 0.2 * b) * flickerX, bodyScale * (0.62 + 0.62 * b) * flickerY);
        view.nitroFlame.setAlpha(0.95 * b);
      } else {
        if (view.nitroAura.visible) view.nitroAura.setVisible(false);
        if (view.nitroFlame.visible) view.nitroFlame.setVisible(false);
      }

      // Active slipstream ribbon points, directional speed streaks & afterimage ghosts
      if ((isNitro || isPotion) && isMoving) {
        view.trailTimer -= dt;
        const lastPt = view.trailPoints[view.trailPoints.length - 1];
        const movedEnough = !lastPt || Math.hypot(view.container.x - lastPt.x, view.container.y - lastPt.y) >= 10 * pScale;
        if (view.trailTimer <= 0 && movedEnough) {
          view.trailTimer = 0.022;
          view.trailPoints.push({
            x: view.container.x - view.lastMoveDirX * 10 * pScale,
            y: view.container.y - view.lastMoveDirY * 10 * pScale,
            life: 0.22,
            maxLife: 0.22,
            scale: pScale,
            isPotion: isPotion && !isNitro,
            primaryHex: vfxTheme.primaryHex,
            brightHex: vfxTheme.brightHex,
          });
          if (view.trailPoints.length > 15) view.trailPoints.shift();
        }

        view.streakTimer -= dt;
        if (view.streakTimer <= 0) {
          view.streakTimer = reduced ? 0.055 : 0.03;
          const lateral = (Math.random() - 0.5) * 32 * pScale;
          const perpX = -view.lastMoveDirY * lateral;
          const perpY = view.lastMoveDirX * lateral;
          const tint = isPotion && !isNitro
            ? (Math.random() < 0.7 ? 0x34d399 : 0xfef08a)
            : (Math.random() < 0.52 ? vfxTheme.brightHex : vfxTheme.primaryHex);
          this.nitroPool.spawnStreak(
            view.container.x - view.lastMoveDirX * 16 * pScale + perpX,
            view.container.y - view.lastMoveDirY * 16 * pScale + perpY,
            backAng + (Math.random() - 0.5) * 0.22,
            tint,
            240 + Math.random() * 140,
            (0.9 + Math.random() * 0.55) * pScale,
            (0.65 + Math.random() * 0.35) * pScale,
            reduced
          );
        }

        view.ghostTimer -= dt;
        if (view.ghostTimer <= 0 && !reduced) {
          view.ghostTimer = 0.058;
          this.nitroPool.spawnGhost(
            view.container.x,
            view.container.y,
            view.charTexKey,
            bodyScale * 0.5,
            isPotion && !isNitro ? 0x34d399 : vfxTheme.primaryHex,
            0.28
          );
        }
      } else {
        view.trailTimer = 0;
        view.streakTimer = 0;
        view.ghostTimer = 0;
      }
      view.orbitAngle = (view.orbitAngle + (p.swordOrbitSpeed || 4.4) * (isMoving ? 1 : 0.22) * dt) % TWO_PI;

      // Sync orbiting swords
      const skinKey = `sword_${p.skinId || 'molten_edge'}`;
      const skinChanged = view.lastSkinKey !== skinKey;
      view.lastSkinKey = skinKey;

      let addedSword = false;
      const cx = view.container.x;
      const cy = view.container.y;
      const stepAng = sCount > 0 ? TWO_PI / sCount : 0;

      while (view.swords.length < sCount) {
        const s = this.swordPool.acquire(skinKey, 0, 0, 45);
        s.setOrigin(0.5, 0.74);
        const initIdx = view.swords.length;
        s.curAngOffset = stepAng > 0 ? initIdx * stepAng : 0;
        view.container.add(s);
        view.swords.push(s);
        addedSword = true;
      }
      while (view.swords.length > sCount) {
        const lostSw = view.swords.pop();
        this._spawnLostSword(cx, cy, lostSw, skinKey, pScale, isLocal);
      }
      if (addedSword) {
        view.container.bringToTop(view.nameTxt);
        if (view.crown) view.container.bringToTop(view.crown);
        view.container.bringToTop(view.lvlBadge);
      }

      if (sCount > 0) {
        const range = (p.swordRange || 46) * orbitBoost;
        const pLvl = Math.max(1, p.level || 1);
        const growthTier = Math.floor(pLvl / 5);
        const skinMeta = SWORD_SKINS.find((sk) => sk.id === (p.skinId || 'molten_edge'));
        const swordSizeMult = Math.max(1, p.swordSizeMult || skinMeta?.bonuses?.sizeMult || 1);
        const sScale = (0.245 + Math.min(0.055, sCount * 0.0022)) * swordSizeMult * (1 + Math.min(7, growthTier) * 0.16) * swordBoost;
        for (let i = 0; i < sCount; i++) {
          const sw = view.swords[i];
          if (skinChanged) sw.setTexture(skinKey);
          const targetOffset = i * stepAng;
          if (sw.curAngOffset === undefined) {
            sw.curAngOffset = targetOffset;
          } else {
            const diff = Phaser.Math.Angle.Wrap(targetOffset - sw.curAngOffset);
            sw.curAngOffset += diff * Math.min(1, 14 * dt);
          }
          const ang = view.orbitAngle + sw.curAngOffset;
          sw.setPosition(Math.cos(ang) * range, Math.sin(ang) * range);
          sw.setRotation(ang + HALF_PI);
          if (Math.abs(sw.scaleX - sScale) > 0.004) sw.setScale(sScale);
        }
      }
    });

    for (const [id, view] of this.playerViews.entries()) {
      if (view.stamp !== stamp) {
        this.playerViewPool.release(view, this.swordPool);
        this.playerViews.delete(id);
      }
    }
  }

  _syncEnemies(state, localId, dt, timeMs, stamp, vLeft, vRight, vTop, vBottom, isLocalSim = false) {
    const localPlayer = state.players?.get(localId);
    const localSwordCount = localPlayer?.swordCount ?? 2;
    const lerp = 1 - Math.pow(0.0001, dt);
    const now = timeMs || performance.now();
    let activeBoss = null;

    const { faceBoost, swordBoost, orbitBoost } = this._mobileScales;

    state.enemies?.forEach((e, id) => {
      if (e.isBoss) activeBoss = e;

      let view = this.enemyViews.get(id);
      if (!view) {
        const pooled = this.enemyViewPool.acquire(e.x, e.y, Boolean(e.isBoss));
        const botFaceIdx = Math.floor(Math.random() * 28);
        const tex = this._resolveEnemyTextureKey(e, botFaceIdx);
        if (this.textures.exists(tex)) pooled.body.setTexture(tex);
        pooled.body.setScale((e.scale || 1) * 0.5 * faceBoost);

        const eSwords = Math.max(0, e.swordCount ?? 1);
        const badgeColor = eSwords < localSwordCount ? '#4ADE80' : eSwords === localSwordCount ? '#FBBF24' : '#FB7185';
        const isKing = Boolean(e.isKing);
        const enemyName = String(e.name || 'Guard').slice(0, 16);
        pooled.nameTxt.setText(enemyName);
        pooled.nameTxt.setColor(e.isBoss ? '#FDE047' : isKing ? '#FBBF24' : '#FCA5A5');
        pooled.nameTxt.setVisible(true);
        const baseLvlY = e.isBoss ? 54 : 42;
        pooled.lvlBadge.setY(baseLvlY);
        pooled.lvlBadge.setText(`Lv.${Math.max(1, eSwords)}`);
        pooled.lvlBadge.setColor(badgeColor);
        pooled.lvlBadge.setFontSize(e.isBoss ? '16px' : '14px');
        pooled.crown.setVisible(isKing);

        view = Object.assign(pooled, {
          charTexKey: tex,
          botFaceIdx,
          lvlBaseY: baseLvlY,
          lvlPhase: Math.random() * TWO_PI,
          orbitAngle: e.orbitAngle || 0,
          stamp,
          lastName: enemyName,
          lastIsKing: isKing,
          lastSwordCount: eSwords,
          lastBadgeColor: badgeColor,
          lastBurning: false,
          lastSkinKey: '',
          lastScale: e.scale || 1,
          lastBodyScale: -1,
          lastLabelMult: -1,
          lastZoomTextScale: -1,
          hitFlashTimer: 0,
          hadHitFlash: false,
          lastServerX: e.x,
          lastServerY: e.y,
          vxEst: 0,
          vyEst: 0,
          patchAge: 0,
        });
        this.enemyViews.set(id, view);
      }

      view.stamp = stamp;

      const enemyX = isLocalSim ? e.x : multiplayerClient.getPredictedValue(e, 'x', e.x);
      const enemyY = isLocalSim ? e.y : multiplayerClient.getPredictedValue(e, 'y', e.y);

      const inView = id === this.spectateTargetId || (enemyX >= vLeft && enemyX <= vRight && enemyY >= vTop && enemyY <= vBottom);
      if (!inView) {
        if (view.container.visible) view.container.setVisible(false);
        view.container.x = enemyX;
        view.container.y = enemyY;
        view.lastServerX = enemyX;
        view.lastServerY = enemyY;
        return;
      }

      if (!view.container.visible) {
        view.container.setVisible(true);
      }
      view.container.x = enemyX;
      view.container.y = enemyY;
      view.lastServerX = enemyX;
      view.lastServerY = enemyY;

      const eScale = e.scale || 1;
      const eBodyScale = eScale * faceBoost;
      const eZoomTextScale = this._zoomTextScale;
      const eLabelMult = Math.max(1, 1 + (eScale - 1) * 0.72) * faceBoost;
      if (Math.abs((view.lastBodyScale ?? view.lastScale ?? -1) - eBodyScale) > 0.002) {
        view.lastScale = eScale;
        view.lastBodyScale = eBodyScale;
        view.body.setScale(eBodyScale * 0.5);
      }
      if (
        Math.abs((view.lastLabelMult ?? -1) - eBodyScale) > 0.002 ||
        Math.abs((view.lastZoomTextScale ?? -1) - eZoomTextScale) > 0.002
      ) {
        view.lastLabelMult = eBodyScale;
        view.lastZoomTextScale = eZoomTextScale;
        const eFaceHalfH = (e.isBoss ? 34 : 30) * eBodyScale;
        const eNameY = -(eFaceHalfH + 11 * eZoomTextScale);
        view.nameTxt.setVisible(true);
        view.nameTxt.setY(eNameY);
        view.nameTxt.setScale(eZoomTextScale);
        view.crown?.setY(eNameY - 17 * eZoomTextScale);
        view.lvlBaseY = eFaceHalfH + 9 * eZoomTextScale;
        view.lvlBadge.setScale(eZoomTextScale);
      }
      view.lvlBadge.y = (view.lvlBaseY ?? (e.isBoss ? 44 : 38)) + Math.sin(now * 0.0042 + (view.lvlPhase || 0)) * 1.6;

      const burning = Boolean(e.burning);
      if (view.lastBurning !== burning) {
        view.lastBurning = burning;
        if (burning) view.body.setTint(0xf97316);
        else view.body.clearTint();
      }

      const isKing = Boolean(e.isKing);
      if (view.lastIsKing !== isKing) {
        view.lastIsKing = isKing;
        view.crown?.setVisible(isKing);
      }

      const nextEnemyTex = this._resolveEnemyTextureKey(e, view.botFaceIdx);
      if (view.charTexKey !== nextEnemyTex && this.textures.exists(nextEnemyTex)) {
        view.charTexKey = nextEnemyTex;
        view.body.setTexture(nextEnemyTex);
      }

      const eSwords = Math.max(0, e.swordCount ?? 1);
      if (eSwords < (view.lastSwordCount ?? eSwords)) {
        view.hitFlashTimer = 0.13;
      }
      if (view.hitFlashTimer > 0) {
        view.hitFlashTimer = Math.max(0, view.hitFlashTimer - dt);
        view.body.setTint(0xfef08a);
        view.body.setScale(eBodyScale * 0.5 * (1 + (view.hitFlashTimer / 0.13) * 0.2));
        view.hadHitFlash = true;
      } else if (view.hadHitFlash) {
        view.hadHitFlash = false;
        if (burning) view.body.setTint(0xf97316);
        else view.body.clearTint();
        view.body.setScale(eBodyScale * 0.5);
      }
      if (view.lastSwordCount !== eSwords) {
        view.lastSwordCount = eSwords;
        view.lvlBadge.setText(`Lv.${Math.max(1, eSwords)}`);
      }

      const badgeColor = eSwords < localSwordCount ? '#4ADE80' : eSwords === localSwordCount ? '#FBBF24' : '#FB7185';
      if (view.lastBadgeColor !== badgeColor) {
        view.lastBadgeColor = badgeColor;
        view.lvlBadge.setColor(badgeColor);
      }

      view.orbitAngle = (view.orbitAngle + (e.swordOrbitSpeed || 4.2) * dt) % TWO_PI;

      // Render enemy orbiting swords using their skinId
      const skinKey = this.textures.exists(`sword_${e.skinId}`) ? `sword_${e.skinId}` : 'sword_molten_edge';
      const skinChanged = view.lastSkinKey !== skinKey;
      view.lastSkinKey = skinKey;

      let addedEnemySword = false;
      const ecx = view.container.x;
      const ecy = view.container.y;
      const stepAng = eSwords > 0 ? TWO_PI / eSwords : 0;

      while (view.swords.length < eSwords) {
        const sw = this.swordPool.acquire(skinKey, 0, 0, 32);
        sw.setOrigin(0.5, 0.74);
        const initIdx = view.swords.length;
        sw.curAngOffset = stepAng > 0 ? initIdx * stepAng : 0;
        view.container.add(sw);
        view.swords.push(sw);
        addedEnemySword = true;
      }
      while (view.swords.length > eSwords) {
        const lostSw = view.swords.pop();
        this._spawnLostSword(ecx, ecy, lostSw, skinKey, e.scale || 1, false);
      }
      if (addedEnemySword) {
        view.container.bringToTop(view.nameTxt);
        view.container.bringToTop(view.lvlBadge);
        if (view.crown) view.container.bringToTop(view.crown);
      }

      if (eSwords > 0) {
        const range = (e.swordRange || 48) * orbitBoost;
        const sScale = ((e.isBoss ? 0.34 : 0.24) + Math.min(0.08, eSwords * 0.0045)) * swordBoost;
        for (let i = 0; i < eSwords; i++) {
          const sw = view.swords[i];
          if (skinChanged) sw.setTexture(skinKey);
          const targetOffset = i * stepAng;
          if (sw.curAngOffset === undefined) {
            sw.curAngOffset = targetOffset;
          } else {
            const diff = Phaser.Math.Angle.Wrap(targetOffset - sw.curAngOffset);
            sw.curAngOffset += diff * Math.min(1, 14 * dt);
          }
          const ang = view.orbitAngle + sw.curAngOffset;
          sw.setPosition(Math.cos(ang) * range, Math.sin(ang) * range);
          sw.setRotation(ang + HALF_PI);
          if (Math.abs(sw.scaleX - sScale) > 0.004) sw.setScale(sScale);
        }
      }
    });

    for (const [id, view] of this.enemyViews.entries()) {
      if (view.stamp !== stamp) {
        this.enemyViewPool.release(view, this.swordPool);
        this.enemyViews.delete(id);
      }
    }

    return activeBoss;
  }

  _syncOrbs(state, timeMs, dt, stamp, vLeft, vRight, vTop, vBottom) {
    const bobBase = timeMs * 0.005;
    const swordPulseBase = timeMs * 0.007;
    const hasScatterSpots = this.recentScatterSpots.length > 0;
    const now = hasScatterSpots ? performance.now() : 0;
    const { orbBoost, swordBoost } = this._mobileScales;
    const orbFollowLerp = 1 - Math.exp(-22 * (dt || 0.016));

    state.orbs?.forEach((o, id) => {
      let item = this.orbViews.get(id);
      const tex =
        o.kind === 'sword'
          ? 'orb_sword'
          : o.kind === 'shield'
          ? 'orb_shield'
          : o.kind === 'speed_potion'
          ? 'orb_speed_potion'
          : o.kind === 'magnet'
          ? 'orb_magnet'
          : o.kind === 'coin_large'
          ? 'orb_coin_large'
          : 'orb_coin';
      const isPowerup = o.kind === 'shield' || o.kind === 'speed_potion' || o.kind === 'magnet';
      const depth = isPowerup ? 26 : o.kind === 'sword' ? 24 : 20;
      const targetScale = isPowerup ? 0.54 * orbBoost : o.kind === 'sword' ? 0.56 * swordBoost : 0.453 * orbBoost;
      if (!item) {
        const img = this.orbPool.acquire(tex, o.x, o.y, depth);
        img.setScale(targetScale);
        item = { img, stamp, kind: o.kind, renderX: o.x, renderY: o.y };
        this.orbViews.set(id, item);
      } else if (item.kind !== o.kind) {
        item.kind = o.kind;
        item.img.setTexture(tex);
        item.img.setDepth(depth);
        item.img.setScale(targetScale);
      }
      item.stamp = stamp;

      let flyingToHere = false;
      if (o.kind === 'sword' && hasScatterSpots) {
        for (let i = 0; i < this.recentScatterSpots.length; i++) {
          const sp = this.recentScatterSpots[i];
          if (sp.until > now && Math.abs(sp.x - o.x) < 20 && Math.abs(sp.y - o.y) < 20) {
            flyingToHere = true;
            break;
          }
        }
      }

      const inView = !flyingToHere && o.x >= vLeft && o.x <= vRight && o.y >= vTop && o.y <= vBottom;
      if (!inView) {
        if (item.img.visible) item.img.setVisible(false);
        item.renderX = o.x;
        item.renderY = o.y;
        return;
      }
      if (!item.img.visible) {
        item.img.setVisible(true);
        item.renderX = o.x;
        item.renderY = o.y;
      } else {
        const dx = o.x - item.renderX;
        const dy = o.y - item.renderY;
        if (dx * dx + dy * dy > 260 * 260) {
          item.renderX = o.x;
          item.renderY = o.y;
        } else if (dx * dx + dy * dy > 0.25) {
          item.renderX += dx * orbFollowLerp;
          item.renderY += dy * orbFollowLerp;
        } else {
          item.renderX = o.x;
          item.renderY = o.y;
        }
      }

      const phase = (item.renderX + item.renderY) * 0.01;
      item.img.x = item.renderX;
      item.img.y = item.renderY + Math.sin(bobBase + phase) * 3;
      if (item.kind === 'sword') {
        item.img.setScale((0.54 + Math.sin(swordPulseBase + phase) * 0.04) * swordBoost);
        item.img.rotation = Math.sin(bobBase + phase * 0.8) * 0.07;
      } else if (item.kind === 'shield' || item.kind === 'speed_potion' || item.kind === 'magnet') {
        item.img.setScale((0.56 + Math.sin(swordPulseBase + phase) * 0.035) * orbBoost);
        item.img.rotation =
          item.kind === 'speed_potion' || item.kind === 'magnet'
            ? Math.sin(bobBase * 0.8 + item.renderX * 0.01) * 0.07
            : 0;
      } else {
        item.img.setScale((0.453 + Math.sin(swordPulseBase + phase * 1.5) * 0.028) * orbBoost);
      }
    });

    for (const [id, item] of this.orbViews.entries()) {
      if (item.stamp !== stamp) {
        this.orbPool.release(item.img);
        this.orbViews.delete(id);
      }
    }
  }

  _syncProjectiles(state, stamp, vLeft, vRight, vTop, vBottom) {
    state.projectiles?.forEach((p, id) => {
      let item = this.projViews.get(id);
      if (!item) {
        const tex = this.textures.exists(`proj_${p.kind}`) ? `proj_${p.kind}` : 'proj_throwing';
        const img = this.projPool.acquire(tex, p.x, p.y, 50);
        item = { img, stamp };
        this.projViews.set(id, item);
      }
      item.stamp = stamp;
      const inView = p.x >= vLeft && p.x <= vRight && p.y >= vTop && p.y <= vBottom;
      item.img.visible = inView;
      if (inView) {
        item.img.x = p.x;
        item.img.y = p.y;
        item.img.rotation = p.angle || 0;
      }
    });

    for (const [id, item] of this.projViews.entries()) {
      if (item.stamp !== stamp) {
        this.projPool.release(item.img);
        this.projViews.delete(id);
      }
    }
  }

  _renderArenaObjectives(state, localId, timeMs) {
    if (!this.objectiveGraphics) return;
    const localSim = this.bridge?.getLocalSim?.();
    const isDemo = Boolean(this.bridge?.isDemo?.());
    const forgeZone = localSim ? localSim.forgeZone : multiplayerClient.objectiveState?.forgeZone || null;
    const bounty = localSim ? localSim.bounty : multiplayerClient.objectiveState?.bounty || null;
    const lp = state?.players?.get(localId);
    const localView = this.playerViews.get(localId);
    const { orbitBoost } = this._mobileScales;

    const shouldDrawZone = Boolean(forgeZone && !isDemo);
    const shouldDrawBounty = Boolean(bounty && !isDemo);
    const shouldCheckTelegraph = Boolean(lp?.alive && localView?.container?.visible && !isDemo);

    if (!shouldDrawZone && !shouldDrawBounty && !shouldCheckTelegraph) {
      if (!this.objectiveCleared) {
        this.objectiveGraphics.clear();
        this.objectiveLabel?.setVisible(false);
        this.objectiveCleared = true;
      }
      return;
    }

    this.objectiveCleared = false;
    this.objectiveGraphics.clear();
    const g = this.objectiveGraphics;
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.006);

    // 1. Contested Forge Surge Zone
    if (shouldDrawZone) {
      const zx = forgeZone.x;
      const zy = forgeZone.y;
      const zr = forgeZone.radius || 210;
      const isLocalHolding = forgeZone.capturerId === localId;
      const contested = Boolean(forgeZone.contested);
      const baseCol = contested ? 0xf43f5e : isLocalHolding ? 0x34d399 : 0x38bdf8;
      const progress = Math.max(0, Math.min(1, forgeZone.progress || 0));

      g.fillStyle(baseCol, 0.08 + pulse * 0.04);
      g.fillCircle(zx, zy, zr);

      g.lineStyle(5, 0x0b101b, 0.65);
      g.strokeCircle(zx, zy, zr);
      g.lineStyle(3, baseCol, 0.72 + pulse * 0.24);
      g.strokeCircle(zx, zy, zr);
      g.lineStyle(1.8, 0xfef08a, 0.35 + pulse * 0.25);
      g.strokeCircle(zx, zy, zr * (0.86 + pulse * 0.04));

      if (progress > 0.01) {
        g.lineStyle(7, baseCol, 0.96);
        g.beginPath();
        g.arc(zx, zy, zr - 10, -HALF_PI, -HALF_PI + TWO_PI * progress, false);
        g.strokePath();
      }

      if (this.objectiveLabel) {
        const pct = Math.round(progress * 100);
        const text = contested
          ? 'FORGE SURGE · CONTESTED!'
          : progress > 0.01
          ? `FORGE SURGE · ${pct}%`
          : 'FORGE SURGE · +2 BLADES';
        this.objectiveLabel.setVisible(true);
        this.objectiveLabel.setPosition(zx, zy - zr - 20);
        this.objectiveLabel.setText(text);
        this.objectiveLabel.setColor(contested ? '#FDA4AF' : isLocalHolding ? '#6EE7B7' : '#BAE6FD');
        this.objectiveLabel.setScale(Math.max(0.95, Math.min(1.5, this._zoomTextScale || 1)));
      }
    } else if (this.objectiveLabel?.visible) {
      this.objectiveLabel.setVisible(false);
    }

    // 2. Active Bounty Target Reticle
    if (shouldDrawBounty && bounty.targetId !== localId) {
      const targetView = this.playerViews.get(bounty.targetId) || this.enemyViews.get(bounty.targetId);
      const bx = targetView?.container?.visible ? targetView.container.x : bounty.x;
      const by = targetView?.container?.visible ? targetView.container.y : bounty.y;
      if (typeof bx === 'number' && typeof by === 'number') {
        const rot = timeMs * 0.0022;
        const br = 54 + Math.sin(timeMs * 0.008) * 5;
        g.lineStyle(3, 0xfbbf24, 0.9);
        for (let k = 0; k < 4; k++) {
          const a0 = rot + k * HALF_PI - 0.28;
          const a1 = rot + k * HALF_PI + 0.28;
          g.beginPath();
          g.arc(bx, by, br, a0, a1, false);
          g.strokePath();
        }
      }
    }

    // 3. Crisp Blade Hitbox & Danger Telegraphing during active duels
    if (shouldCheckTelegraph) {
      const lx = localView.container.x;
      const ly = localView.container.y;
      const localReach = ((lp.swordRange || 46) + 28) * orbitBoost;
      const localSwords = lp.swordCount || 1;
      let rivalInDuelRange = false;

      const checkThreatRing = (rx, ry, rRange, rSwords, isBoss) => {
        const enemyReach = ((rRange || 46) + 28) * orbitBoost;
        const d = Math.hypot(rx - lx, ry - ly);
        const duelWindow = (localReach + enemyReach) * COMBAT_FEEL_TUNING.TELEGRAPH_DUEL_RANGE_MULT;
        if (d <= duelWindow) {
          rivalInDuelRange = true;
          if (isBoss || rSwords >= localSwords + COMBAT_FEEL_TUNING.DANGER_TELEGRAPH_BLADE_DIFF) {
            g.lineStyle(2.2, 0xf43f5e, 0.34 + pulse * 0.2);
            g.strokeCircle(rx, ry, enemyReach);
          }
        }
      };

      state.players?.forEach((p, pid) => {
        if (pid === localId || !p.alive) return;
        const pv = this.playerViews.get(pid);
        if (!pv?.container?.visible) return;
        checkThreatRing(pv.container.x, pv.container.y, p.swordRange, p.swordCount || 1, false);
      });

      state.enemies?.forEach((e, eid) => {
        if ((e.swordCount ?? e.hp ?? 0) <= 0) return;
        const ev = this.enemyViews.get(eid);
        if (!ev?.container?.visible) return;
        checkThreatRing(ev.container.x, ev.container.y, e.swordRange, e.swordCount || 1, Boolean(e.isBoss));
      });

      const isDashingNow = (lp.dashTimer || 0) > 0 || (localSim?.localMeta?.parryWindowTimer || 0) > 0;
      if (rivalInDuelRange || isDashingNow) {
        const tier = resolveBladeTier(localSwords);
        const tierHex = isDashingNow
          ? 0x38bdf8
          : parseInt(String(tier.accentColor || '#38BDF8').replace('#', ''), 16) || 0x38bdf8;
        g.lineStyle(isDashingNow ? 3.2 : 2, tierHex, isDashingNow ? 0.72 : 0.3 + pulse * 0.14);
        g.strokeCircle(lx, ly, localReach);
      }
    }
  }

  _renderNitroTrails(dt) {
    let anyActive = false;
    for (const view of this.playerViews.values()) {
      const pts = view.trailPoints;
      if (!pts || pts.length === 0) continue;
      for (let i = pts.length - 1; i >= 0; i--) {
        pts[i].life -= dt;
        if (pts[i].life <= 0) pts.splice(i, 1);
      }
      if (pts.length >= 2) anyActive = true;
    }

    if (!anyActive) {
      if (!this.nitroTrailCleared) {
        this.nitroTrailGraphics.clear();
        this.nitroTrailCleared = true;
      }
      return;
    }

    this.nitroTrailCleared = false;
    this.nitroTrailGraphics.clear();

    for (const view of this.playerViews.values()) {
      const pts = view.trailPoints;
      if (!pts || pts.length < 2) continue;
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const t = Math.max(0, Math.min(1, (i / (pts.length - 1)) * (p1.life / p1.maxLife)));
        const width = (6 + 18 * t) * (p1.scale || 1);
        const outerCol = p1.isPotion ? 0x10b981 : (p1.primaryHex ?? 0x0ea5e9);
        const innerCol = p1.isPotion ? 0xa7f3d0 : (p1.brightHex ?? 0xe0f2fe);
        this.nitroTrailGraphics.lineStyle(width, outerCol, 0.28 * t);
        this.nitroTrailGraphics.beginPath();
        this.nitroTrailGraphics.moveTo(p0.x, p0.y);
        this.nitroTrailGraphics.lineTo(p1.x, p1.y);
        this.nitroTrailGraphics.strokePath();

        this.nitroTrailGraphics.lineStyle(width * 0.42, innerCol, 0.52 * t);
        this.nitroTrailGraphics.beginPath();
        this.nitroTrailGraphics.moveTo(p0.x, p0.y);
        this.nitroTrailGraphics.lineTo(p1.x, p1.y);
        this.nitroTrailGraphics.strokePath();
      }
    }
  }

  _renderTransientFx(state, dt) {
    let hasBuffTimers = false;
    let hasSwordTrails = false;
    state.players?.forEach((p) => {
      if (!p.alive) return;
      if (
        (p.shieldCount > 0 && p.shieldTimer > 0) ||
        p.speedBoostTimer > 0 ||
        (p.magnetTimer || 0) > 0 ||
        (p.spawnProtectTimer || 0) > 0
      ) {
        hasBuffTimers = true;
      }
      if ((p.swordCount || 0) > 0 && (Math.abs(p.vx || 0) > 8 || Math.abs(p.vy || 0) > 8 || (p.swordSizeMult || 1) > 1.02)) {
        hasSwordTrails = true;
      }
    });

    const hasActiveFx = hasBuffTimers || hasSwordTrails || this.transientRings.length > 0 || this.slashArcs.length > 0;
    if (!hasActiveFx) {
      if (!this.fxCleared) {
        this.fxGraphics.clear();
        this.fxCleared = true;
      }
      return;
    }

    this.fxCleared = false;
    this.fxGraphics.clear();

    // Sleek sword battle aura + blade sweep trails for active warriors
    const { faceBoost, swordBoost, orbitBoost } = this._mobileScales;
    if (hasSwordTrails) {
      state.players?.forEach((p, pid) => {
        if (!p.alive || (p.swordCount || 0) <= 0) return;
        const view = this.playerViews.get(pid);
        if (!view || !view.container.visible) return;
        const cx = view.container.x;
        const cy = view.container.y;
        const skinMeta = SWORD_SKINS.find((sk) => sk.id === (p.skinId || 'molten_edge'));
        const trailCol = skinMeta?.edgeColor || 0xf97316;
        const sizeMult = Math.max(1, p.swordSizeMult || skinMeta?.bonuses?.sizeMult || 1);
        const movingFast = Math.abs(p.vx || 0) > 15 || Math.abs(p.vy || 0) > 15;
        const range = (p.swordRange || 46) * orbitBoost;
        const pLvl = Math.max(1, p.level || 1);
        const growthTier = Math.floor(pLvl / 5);
        const sScale = (0.245 + Math.min(0.055, (p.swordCount || 0) * 0.0022)) * sizeMult * (1 + Math.min(7, growthTier) * 0.16) * swordBoost;
        const tipR = range + 115 * sScale;
        const trailAlpha = movingFast ? 0.34 : 0.16;

        this.fxGraphics.lineStyle(2.2 * sizeMult * swordBoost, trailCol, trailAlpha);
        const maxArcs = Math.min(view.swords.length, 10);
        const step = Math.max(1, Math.floor(view.swords.length / maxArcs));
        for (let i = 0; i < view.swords.length; i += step) {
          const sw = view.swords[i];
          const ang = view.orbitAngle + (sw.curAngOffset || 0);
          this.fxGraphics.beginPath();
          this.fxGraphics.arc(cx, cy, tipR, ang - (movingFast ? 0.42 : 0.24), ang, false);
          this.fxGraphics.strokePath();
        }
      });
    }

    // Sleek circular countdown arcs around active Shield / Speed / Magnet players
    if (hasBuffTimers) {
      state.players?.forEach((p, pid) => {
        if (!p.alive) return;
        const view = this.playerViews.get(pid);
        if (!view || !view.container.visible) return;
        const cx = view.container.x;
        const cy = view.container.y;
        const sc = (p.scale || 1) * faceBoost;
        const shPct = p.shieldCount > 0 && p.shieldTimer > 0 ? Math.max(0, Math.min(1, p.shieldTimer / 6.0)) : 0;
        const spPct = p.speedBoostTimer > 0 ? Math.max(0, Math.min(1, p.speedBoostTimer / 4.5)) : 0;
        const magPct = (p.magnetTimer || 0) > 0 ? Math.max(0, Math.min(1, p.magnetTimer / 8.0)) : 0;
        const protectPct = (p.spawnProtectTimer || 0) > 0 ? Math.max(0, Math.min(1, p.spawnProtectTimer / 2.0)) : 0;

        if (protectPct > 0) {
          const r = 42 * sc;
          this.fxGraphics.fillStyle(0x38bdf8, 0.12);
          this.fxGraphics.fillCircle(cx, cy, r);
          this.fxGraphics.lineStyle(3.2, 0x0c4a6e, 0.55);
          this.fxGraphics.strokeCircle(cx, cy, r);
          this.fxGraphics.lineStyle(2.8, 0x38bdf8, 0.96);
          this.fxGraphics.beginPath();
          this.fxGraphics.arc(cx, cy, r, -HALF_PI, -HALF_PI + TWO_PI * protectPct, false);
          this.fxGraphics.strokePath();
        }
        if (shPct > 0) {
          const resolvedPidTheme = p.colorTheme || (pid === this.localPlayerId ? (this.bridge?.getColorTheme?.() || '') : '');
          const shTheme = resolvePlayerColorTheme(p.characterId, resolvedPidTheme);
          const r = 36 * sc;
          const endAng = -HALF_PI + TWO_PI * shPct;
          this.fxGraphics.lineStyle(3.4, shTheme.deepHex, 0.65);
          this.fxGraphics.strokeCircle(cx, cy, r);
          this.fxGraphics.lineStyle(2.8, shTheme.primaryHex, 0.96);
          this.fxGraphics.beginPath();
          this.fxGraphics.arc(cx, cy, r, -HALF_PI, endAng, false);
          this.fxGraphics.strokePath();
          this.fxGraphics.fillStyle(shTheme.brightHex, 0.98);
          this.fxGraphics.fillCircle(cx + Math.cos(endAng) * r, cy + Math.sin(endAng) * r, 2.6 * sc);
        }
        if (spPct > 0) {
          const r = (shPct > 0 ? 28.5 : 33) * sc;
          this.fxGraphics.lineStyle(2.8, 0x0f172a, 0.55);
          this.fxGraphics.strokeCircle(cx, cy, r);
          this.fxGraphics.lineStyle(2.4, 0x34d399, 0.94);
          this.fxGraphics.beginPath();
          this.fxGraphics.arc(cx, cy, r, -HALF_PI, -HALF_PI + TWO_PI * spPct, false);
          this.fxGraphics.strokePath();
        }
        if (magPct > 0) {
          const r = (shPct > 0 || spPct > 0 ? 41 : 35) * sc;
          this.fxGraphics.lineStyle(2.8, 0x0c4a6e, 0.55);
          this.fxGraphics.strokeCircle(cx, cy, r);
          this.fxGraphics.lineStyle(2.4, 0x38bdf8, 0.95);
          this.fxGraphics.beginPath();
          this.fxGraphics.arc(cx, cy, r, -HALF_PI, -HALF_PI + TWO_PI * magPct, false);
          this.fxGraphics.strokePath();
        }
      });
    }

    // Crisp blade clash & finisher slash streaks
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      const s = this.slashArcs[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.slashArcs.splice(i, 1);
        continue;
      }
      const alpha = s.life / s.maxLife;
      const halfLen = s.len * (0.65 + (1 - alpha) * 0.55);
      const cx = Math.cos(s.ang) * halfLen;
      const cy = Math.sin(s.ang) * halfLen;
      this.fxGraphics.lineStyle(3.5 * alpha + 1, s.color, alpha);
      this.fxGraphics.beginPath();
      this.fxGraphics.moveTo(s.x - cx, s.y - cy);
      this.fxGraphics.lineTo(s.x + cx, s.y + cy);
      this.fxGraphics.strokePath();
    }

    // Blast shockwaves
    for (let i = this.transientRings.length - 1; i >= 0; i--) {
      const r = this.transientRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.transientRings.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      this.fxGraphics.lineStyle(4, r.color, 1 - p);
      this.fxGraphics.strokeCircle(r.x, r.y, r.r * (0.35 + p * 0.65));
    }
  }

  _renderSafeZone(state, localId) {
    const safeRadius = state?.safeRadius || ARENA_RADIUS;
    if (!this.safeZoneGraphics) {
      this.safeZoneGraphics = this.add.graphics();
      this.safeZoneGraphics.setDepth(4);
      this.safeArrowGraphics = this.add.graphics();
      this.safeArrowGraphics.setDepth(5);
    }

    if (safeRadius >= ARENA_RADIUS - 10) {
      if (!this._safeRingCleared) {
        this.safeZoneGraphics.clear();
        this._safeRingCleared = true;
        this._lastSafeRadius = null;
      }
    } else if (this._lastSafeRadius === null || Math.abs(safeRadius - this._lastSafeRadius) >= 4) {
      this._safeRingCleared = false;
      this._lastSafeRadius = safeRadius;
      this.safeZoneGraphics.clear();
      this.safeZoneGraphics.lineStyle(6, 0xef4444, 0.85);
      this.safeZoneGraphics.strokeCircle(0, 0, safeRadius);
      this.safeZoneGraphics.lineStyle(2, 0xfca5a5, 0.4);
      this.safeZoneGraphics.strokeCircle(0, 0, safeRadius + 12);
    }

    const localView = this.playerViews.get(localId);
    const lp = state?.players?.get(localId);
    let drawArrow = false;
    if (localView && lp?.alive) {
      const px = localView.container.x;
      const py = localView.container.y;
      const dist = Math.hypot(px, py);
      if (dist > safeRadius - 120 && safeRadius < ARENA_RADIUS - 10) {
        drawArrow = true;
        this._safeArrowCleared = false;
        this.safeArrowGraphics.clear();
        const angToCenter = Math.atan2(-py, -px);
        const guideDist = 92 * (lp.scale || 1);
        const tipX = px + Math.cos(angToCenter) * (guideDist + 16);
        const tipY = py + Math.sin(angToCenter) * (guideDist + 16);
        const leftX = px + Math.cos(angToCenter + 0.14) * guideDist;
        const leftY = py + Math.sin(angToCenter + 0.14) * guideDist;
        const rightX = px + Math.cos(angToCenter - 0.14) * guideDist;
        const rightY = py + Math.sin(angToCenter - 0.14) * guideDist;
        this.safeArrowGraphics.fillStyle(0x22d3ee, 0.92);
        this.safeArrowGraphics.fillTriangle(tipX, tipY, leftX, leftY, rightX, rightY);
      }
    }
    if (!drawArrow && !this._safeArrowCleared) {
      this.safeArrowGraphics.clear();
      this._safeArrowCleared = true;
    }
  }

  _renderBigThreatPointers(state, localId, timeMs) {
    const lp = state?.players?.get(localId);
    const localView = this.playerViews.get(localId);
    if (!lp || !lp.alive || !localView) {
      if (!this.threatCleared) {
        this.threatGraphics.clear();
        this.threatCleared = true;
        for (let i = 0; i < this.threatLabels.length; i++) this.threatLabels[i].setVisible(false);
      }
      return;
    }

    const dpr = this._getDpr();
    const originX = localView.container.x;
    const originY = localView.container.y;
    const cssZoom = Math.max(0.4, (this.cameras.main.zoom || 1) / dpr);
    const invZoom = Math.min(1.85, 1 / cssZoom);
    const wv = this.cameras.main.worldView;
    const myLevel = lp.level || 1;
    const mySwords = lp.swordCount || 0;
    const maxThreatRange = Math.max(1500, Math.round(980 / cssZoom));
    const maxSearchRange = Math.max(2600, Math.round(1450 / cssZoom));
    const offscreenDist = Math.max(360, Math.min(wv.width, wv.height) * 0.44);
    const minRange = Math.max(125, (lp.swordRange || 46) + 45);
    const friends = [];
    const threats = [];
    const targets = [];

    state.players?.forEach((p, pid) => {
      if (pid === localId || !p.alive) return;
      const lvl = p.level || 1;
      const swords = p.swordCount || 0;
      const isFriend = !p.isBot;
      const isKing = Boolean(p.isKing);
      const isStronger = lvl > myLevel || swords > mySwords || isKing;
      const pView = this.playerViews.get(pid);
      const px = pView ? pView.container.x : p.x;
      const py = pView ? pView.container.y : p.y;
      const dx = px - originX;
      const dy = py - originY;
      const dist = Math.hypot(dx, dy);

      if (isFriend) {
        // Always show real friends in green from anywhere across the arena once outside immediate blade range
        if (dist >= minRange) {
          const cleanName = String(p.name || 'Friend').replace(/^King\s+/i, '').trim().slice(0, 10) || 'Friend';
          friends.push({
            dx,
            dy,
            dist,
            lvl: Math.max(lvl, swords),
            name: cleanName,
            isFriend: true,
            isKing,
            isSearch: false,
          });
        }
        return;
      }

      if (isStronger && dist >= minRange && dist <= maxThreatRange) {
        threats.push({ dx, dy, dist, lvl: Math.max(lvl, swords), isFriend: false, isKing, isSearch: false });
      } else if (!isStronger && dist >= offscreenDist && dist <= maxSearchRange) {
        targets.push({ dx, dy, dist, lvl: Math.max(lvl, swords), isFriend: false, isKing: false, isSearch: true });
      }
    });

    state.enemies?.forEach((e, eid) => {
      const eLevel = Math.max(1, e.swordCount || 1);
      const isKing = Boolean(e.isKing);
      const isStronger = eLevel > myLevel || eLevel > mySwords || isKing;
      const eView = this.enemyViews.get(eid);
      const ex = eView ? eView.container.x : e.x;
      const ey = eView ? eView.container.y : e.y;
      const dx = ex - originX;
      const dy = ey - originY;
      const dist = Math.hypot(dx, dy);
      if (isStronger && dist >= minRange && dist <= maxThreatRange) {
        threats.push({ dx, dy, dist, lvl: eLevel, isFriend: false, isKing, isSearch: false });
      } else if (!isStronger && dist >= offscreenDist && dist <= maxSearchRange) {
        targets.push({ dx, dy, dist, lvl: eLevel, isFriend: false, isKing: false, isSearch: true });
      }
    });

    friends.sort((a, b) => a.dist - b.dist);
    threats.sort((a, b) => a.dist - b.dist);
    targets.sort((a, b) => a.dist - b.dist);

    // Objective hooks (Forge Surge Zone + Active Bounty) so next objective is always readable
    const localSim = this.bridge?.getLocalSim?.();
    const forgeZone = localSim ? localSim.forgeZone : multiplayerClient.objectiveState?.forgeZone || null;
    const bounty = localSim ? localSim.bounty : multiplayerClient.objectiveState?.bounty || null;
    const objectivePointers = [];
    if (forgeZone) {
      const zdx = forgeZone.x - originX;
      const zdy = forgeZone.y - originY;
      const zdist = Math.hypot(zdx, zdy);
      if (zdist > (forgeZone.radius || 210) + 70) {
        objectivePointers.push({
          dx: zdx,
          dy: zdy,
          dist: zdist,
          label: 'FORGE',
          isObjective: true,
        });
      }
    }
    if (bounty && bounty.targetId !== localId) {
      const bv = this.playerViews.get(bounty.targetId) || this.enemyViews.get(bounty.targetId);
      const bx = bv?.container?.visible ? bv.container.x : bounty.x;
      const by = bv?.container?.visible ? bv.container.y : bounty.y;
      if (typeof bx === 'number' && typeof by === 'number') {
        const bdx = bx - originX;
        const bdy = by - originY;
        const bdist = Math.hypot(bdx, bdy);
        if (bdist >= minRange + 60) {
          objectivePointers.push({
            dx: bdx,
            dy: bdy,
            dist: bdist,
            label: 'BOUNTY',
            isBounty: true,
          });
        }
      }
    }

    // Prioritize objective hooks & real friends first, then bot/enemy threats (red/yellow) and targets (blue)
    const pointers = [...objectivePointers, ...friends, ...threats.slice(0, 4)];
    const searchSlots = Math.min(2, Math.max(1, 5 - Math.min(4, threats.length)));
    for (let i = 0; i < searchSlots && i < targets.length; i++) {
      pointers.push(targets[i]);
    }

    if (pointers.length === 0) {
      if (!this.threatCleared) {
        this.threatGraphics.clear();
        this.threatCleared = true;
        for (let i = 0; i < this.threatLabels.length; i++) this.threatLabels[i].setVisible(false);
      }
      return;
    }

    const showCount = pointers.length;

    this.threatCleared = false;
    this.threatGraphics.clear();

    const selfClearance = (lp.swordRange || 46) + 42 * invZoom;
    const baseRadius = Math.max(selfClearance, Math.min(440, Math.min(wv.width, wv.height) * 0.32));
    const pulse = 0.78 + 0.22 * Math.sin(timeMs * 0.008);
    const arrowScale = 1 + (invZoom - 1) * 0.65;
    const tRes = this._getTextResolution();

    while (this.threatLabels.length < showCount) {
      const t = this.add.text(0, 0, '', {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#FEF08A',
        stroke: '#0B101B',
        strokeThickness: 4,
        align: 'center',
        resolution: tRes,
      }).setOrigin(0.5);
      t.setDepth(96);
      this.threatLabels.push(t);
    }

    for (let i = 0; i < this.threatLabels.length; i++) {
      if (i >= showCount) {
        this.threatLabels[i].setVisible(false);
        continue;
      }
      const th = pointers[i];
      const ang = Math.atan2(th.dy, th.dx);
      const r = Math.min(baseRadius, Math.max(selfClearance * 0.88, th.dist - 55));
      const ax = originX + Math.cos(ang) * r;
      const ay = originY + Math.sin(ang) * r;

      const sz = th.isObjective || th.isBounty ? 1.12 : th.isFriend ? 1.06 : th.isSearch ? 0.82 : 1;
      const tipX = ax + Math.cos(ang) * 14 * arrowScale * sz;
      const tipY = ay + Math.sin(ang) * 14 * arrowScale * sz;
      const leftX = ax + Math.cos(ang + 2.42) * 12 * arrowScale * sz;
      const leftY = ay + Math.sin(ang + 2.42) * 12 * arrowScale * sz;
      const rightX = ax + Math.cos(ang - 2.42) * 12 * arrowScale * sz;
      const rightY = ay + Math.sin(ang - 2.42) * 12 * arrowScale * sz;

      const fillCol = th.isObjective
        ? 0x38bdf8
        : th.isBounty
        ? 0xfbbf24
        : th.isFriend
        ? 0x22c55e
        : th.isKing
        ? 0xfbbf24
        : th.isSearch
        ? 0x38bdf8
        : 0xf43f5e;
      this.threatGraphics.fillStyle(fillCol, th.isObjective || th.isBounty || th.isFriend ? 0.96 : th.isSearch ? 0.78 : pulse);
      this.threatGraphics.lineStyle(2 * arrowScale * sz, 0x090d16, 0.95);
      this.threatGraphics.fillTriangle(tipX, tipY, leftX, leftY, rightX, rightY);
      this.threatGraphics.strokeTriangle(tipX, tipY, leftX, leftY, rightX, rightY);

      const lbl = this.threatLabels[i];
      lbl.setVisible(true);
      lbl.setScale(arrowScale * (th.isFriend ? 0.94 : sz));
      const labelPull = 22;
      lbl.setPosition(
        originX + Math.cos(ang) * (r - labelPull * arrowScale * sz),
        originY + Math.sin(ang) * (r - labelPull * arrowScale * sz)
      );
      lbl.setText(
        th.isObjective || th.isBounty
          ? th.label
          : th.isFriend && th.name
          ? `${th.name}\nLv.${th.lvl}`
          : `Lv.${th.lvl}`
      );
      lbl.setColor(
        th.isObjective
          ? '#7DD3FC'
          : th.isBounty
          ? '#FDE047'
          : th.isFriend
          ? '#4ADE80'
          : th.isKing
          ? '#FDE047'
          : th.isSearch
          ? '#7DD3FC'
          : '#FDA4AF'
      );
    }
  }

  _getRightThumbAnchor(cam) {
    const dpr = this._getDpr();
    const cssW = (cam?.width || window.innerWidth || 800) / dpr;
    const cssH = (cam?.height || window.innerHeight || 600) / dpr;
    const isShort = cssH < 540;
    const isTablet = cssW >= 640 && cssH >= 540;
    const padRadiusCss = isShort ? 44 : isTablet ? 54 : 48;

    // Mirror left-side Nitro horizontal margin cleanly on the right side
    const marginXCss = padRadiusCss + (isShort ? 26 : isTablet ? 32 : 24);
    const anchorXCss = cssW - marginXCss;

    // Lock vertical centerline directly to the bottom-left Nitro button level
    let anchorYCss = cssH - (isShort ? 58 : cssW >= 768 ? 85 : cssW >= 640 ? 77 : 66);
    if (typeof document !== 'undefined') {
      const nitroEl = document.querySelector('[data-nitro-btn="true"]');
      const rect = nitroEl?.getBoundingClientRect?.();
      if (rect && rect.height > 0) {
        const nitroCenterCssY = rect.top + rect.height * 0.5;
        anchorYCss = Math.max(padRadiusCss + 16, Math.min(cssH - padRadiusCss - 10, nitroCenterCssY));
      }
    }

    return {
      anchorX: anchorXCss * dpr,
      anchorY: anchorYCss * dpr,
      padRadius: padRadiusCss * dpr,
      dpr,
    };
  }

  _renderJoystick(localAlive = true) {
    const dpr = this._getDpr();
    const cam = this.cameras.main;
    const cssW = (cam?.width || window.innerWidth || 800) / dpr;
    const coarsePointer = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    const gamepadActive = gamepadManager.isRecentlyActive(10000);
    const showTouchIdle = localAlive && !gamepadActive && (this._isTouchDevice || this._seenTouch || coarsePointer || cssW <= 1180);
    if (!this.joystick.active && !showTouchIdle) {
      if (!this.joyCleared) {
        this.joyGraphics.clear();
        this.joyCleared = true;
      }
      return;
    }

    this.joyCleared = false;
    this.joyGraphics.clear();

    // Neutralize camera zoom so the bottom-right thumbpad renders in exact CSS pixels locked to Nitro's Y level
    const camZoom = Math.max(0.1, cam?.zoom || 1);
    const halfW = (cam?.width || window.innerWidth * dpr) * 0.5;
    const halfH = (cam?.height || window.innerHeight * dpr) * 0.5;
    this.joyGraphics.setPosition(halfW, halfH);
    this.joyGraphics.setScale(1 / camZoom);

    const { anchorX, anchorY, padRadius } = this._getRightThumbAnchor(cam);
    const knobRadius = Math.max(18 * dpr, padRadius * 0.38);
    const maxThrow = Math.max(24 * dpr, padRadius - 10 * dpr);

    if (this.joystick.active) {
      const ox = this.joystick.originX - halfW;
      const oy = this.joystick.originY - halfH;
      const { dx, dy } = this.joystick;
      this.joyGraphics.fillStyle(0x0b0f17, 0.24);
      this.joyGraphics.fillCircle(ox, oy, padRadius);
      this.joyGraphics.lineStyle(2.4 * dpr, 0xff8a1e, 0.72);
      this.joyGraphics.strokeCircle(ox, oy, padRadius);

      const knobX = ox + dx * maxThrow;
      const knobY = oy + dy * maxThrow;
      this.joyGraphics.fillStyle(0xff8a1e, 0.78);
      this.joyGraphics.fillCircle(knobX, knobY, knobRadius);
      this.joyGraphics.lineStyle(2 * dpr, 0xfffdf7, 0.68);
      this.joyGraphics.strokeCircle(knobX, knobY, knobRadius);
      return;
    }

    // Idle translucent bottom-right thumb movement scroller aligned horizontally with bottom-left Nitro
    const ax = anchorX - halfW;
    const ay = anchorY - halfH;
    this.joyGraphics.fillStyle(0x0b0f17, 0.2);
    this.joyGraphics.fillCircle(ax, ay, padRadius);
    this.joyGraphics.lineStyle(2 * dpr, 0xffffff, 0.4);
    this.joyGraphics.strokeCircle(ax, ay, padRadius);

    const tickR = padRadius - 11 * dpr;
    const tickSize = 2.6 * dpr;
    this.joyGraphics.fillStyle(0xffffff, 0.48);
    this.joyGraphics.fillCircle(ax, ay - tickR, tickSize);
    this.joyGraphics.fillCircle(ax, ay + tickR, tickSize);
    this.joyGraphics.fillCircle(ax - tickR, ay, tickSize);
    this.joyGraphics.fillCircle(ax + tickR, ay, tickSize);

    this.joyGraphics.fillStyle(0xff8a1e, 0.4);
    this.joyGraphics.fillCircle(ax, ay, knobRadius);
    this.joyGraphics.lineStyle(1.8 * dpr, 0xfdba74, 0.64);
    this.joyGraphics.strokeCircle(ax, ay, knobRadius);
  }

  _updateAmbientMotes(dt, wv) {
    const reduced = Boolean(this.bridge?.isReducedParticles?.());
    const minX = wv.x - 80;
    const maxX = wv.right + 80;
    const minY = wv.y - 80;
    const maxY = wv.bottom + 80;
    const spanX = Math.max(400, maxX - minX);
    const spanY = Math.max(400, maxY - minY);

    for (let i = 0; i < this.ambientMotes.length; i++) {
      const m = this.ambientMotes[i];
      const vis = !reduced || i % 3 === 0;
      if (m.sprite.visible !== vis) m.sprite.setVisible(vis);
      if (!vis) continue;
      m.sprite.x += m.vx * dt;
      m.sprite.y += m.vy * dt;
      if (m.sprite.x < minX) m.sprite.x += spanX;
      else if (m.sprite.x > maxX) m.sprite.x -= spanX;
      if (m.sprite.y < minY) m.sprite.y += spanY;
      else if (m.sprite.y > maxY) m.sprite.y -= spanY;
    }
  }

  _resolvePlayerTextureKey(p, id, localId, botFaceIdx) {
    if (id === localId) {
      if (this._customFaceEnabled && this.textures.exists('char_custom_local')) {
        return 'char_custom_local';
      }
      const key = `char_${p.characterId || 'crimson_knight'}`;
      return this.textures.exists(key) ? key : 'char_crimson_knight';
    }
    if (p.isBot && this.botFacePoolCount > 0 && botFaceIdx >= 0) {
      const botKey = `bot_face_${botFaceIdx % this.botFacePoolCount}`;
      if (this.textures.exists(botKey)) return botKey;
    }
    const key = `char_${p.characterId || 'crimson_knight'}`;
    return this.textures.exists(key) ? key : 'char_crimson_knight';
  }

  _resolveEnemyTextureKey(e, botFaceIdx) {
    if (this.botFacePoolCount > 0 && botFaceIdx >= 0) {
      const botKey = `bot_face_${botFaceIdx % this.botFacePoolCount}`;
      if (this.textures.exists(botKey)) return botKey;
    }
    const key = `char_${e.kind}`;
    return this.textures.exists(key) ? key : 'char_crimson_knight';
  }

  async _initBotRandomFacePool() {
    try {
      const canvases = await getBotRandomFaceCanvases(28);
      if (
        !this.sys ||
        this.sys.isDestroyed ||
        !this.textures?.game?.renderer ||
        !Array.isArray(canvases) ||
        canvases.length === 0
      ) {
        return;
      }

      for (let i = 0; i < canvases.length; i++) {
        if (!this.sys || this.sys.isDestroyed || !this.textures?.game?.renderer) return;
        const key = `bot_face_${i}`;
        if (this.textures.exists(key)) {
          this.textures.remove(key);
        }
        const tex = this.textures.createCanvas(key, 128, 128);
        if (!tex) continue;
        const ctx = tex.getContext();
        ctx.clearRect(0, 0, 128, 128);
        ctx.drawImage(canvases[i], 0, 0, 128, 128);
        tex.refresh();
        if (Phaser.Textures?.FilterMode?.LINEAR !== undefined) {
          tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
        }
      }
      this.botFacePoolCount = canvases.length;
    } catch {
      // Fall back gracefully to character textures if sprite sheets fail to load
    }
  }

  _drawArenaMarkings(mapCfg) {
    if (!this.runeGraphics || !mapCfg) return;
    const g = this.runeGraphics;
    g.clear();

    const accent = mapCfg.accentHex || 0x10b981;
    const borderCol = mapCfg.borderColor || 0x34d399;

    // Subtle center arena circle
    g.lineStyle(3, accent, 0.22);
    g.strokeCircle(0, 0, 160);

    // Clean, bold arena boundary ring at ARENA_RADIUS
    g.lineStyle(14, 0x0b1710, 0.72);
    g.strokeCircle(0, 0, ARENA_RADIUS);
    g.lineStyle(6, borderCol, 0.75);
    g.strokeCircle(0, 0, ARENA_RADIUS);
  }

  showKillerTaunt(killerId, text = DEFAULT_DEATH_MESSAGE) {
    if (!this.sys || this.sys.isDestroyed) return;
    const key = killerId || '_default';
    const tauntText = String(text || DEFAULT_DEATH_MESSAGE).trim() || DEFAULT_DEATH_MESSAGE;
    const existing = this.killerTaunts.get(key);
    if (existing) {
      if (existing.text === tauntText && existing.elapsed < 0.45) {
        return;
      }
      if (existing.container) {
        existing.container.destroy();
      }
      this.killerTaunts.delete(key);
    }

    const killerView = killerId
      ? this.playerViews.get(killerId) || this.enemyViews.get(killerId)
      : null;
    const startX = killerView ? killerView.container.x : this.camFocusX ?? 0;
    const startY = killerView ? killerView.container.y : this.camFocusY ?? 0;

    const container = this.add.container(startX, startY - 90);
    container.setDepth(155);

    const label = this.add
      .text(0, -1, tauntText, {
        fontFamily: 'Fredoka, Nunito, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#EF4444',
        stroke: '#101521',
        strokeThickness: 4,
        align: 'center',
        wordWrap: { width: 220, useAdvancedWrap: true },
        resolution: this._getTextResolution(),
      })
      .setOrigin(0.5);

    const bubbleW = Math.max(128, Math.min(260, Math.ceil(label.width) + 34));
    const bubbleH = Math.max(44, Math.ceil(label.height) + 20);
    const bg = this.add.graphics();

    // Comic drop shadow
    bg.fillStyle(0x090d16, 0.9);
    bg.fillRoundedRect(-bubbleW / 2 + 2, -bubbleH / 2 + 5, bubbleW, bubbleH, 16);
    bg.fillTriangle(-9, bubbleH / 2 + 2, 11, bubbleH / 2 + 2, 0, bubbleH / 2 + 19);

    // Thick dark ink outline + cream comic speech fill
    bg.fillStyle(0x101521, 1);
    bg.fillRoundedRect(-bubbleW / 2 - 3.5, -bubbleH / 2 - 3.5, bubbleW + 7, bubbleH + 7, 18);
    bg.fillTriangle(-12, bubbleH / 2 - 2, 12, bubbleH / 2 - 2, 0, bubbleH / 2 + 17);

    bg.fillStyle(0xfffdf7, 1);
    bg.fillRoundedRect(-bubbleW / 2, -bubbleH / 2, bubbleW, bubbleH, 15);
    bg.fillTriangle(-8, bubbleH / 2 - 1, 8, bubbleH / 2 - 1, 0, bubbleH / 2 + 12);

    // Subtle sunny yellow inner top rim
    bg.fillStyle(0xfef08a, 0.65);
    bg.fillRoundedRect(-bubbleW / 2 + 6, -bubbleH / 2 + 3, bubbleW - 12, 8, 6);

    container.add([bg, label]);
    container.setScale(0.25);

    this.killerTaunts.set(key, {
      container,
      killerId: killerId || null,
      text: tauntText,
      fallbackX: startX,
      fallbackY: startY,
      elapsed: 0,
      duration: 2.35,
    });
  }

  _updateKillerTaunt(dt) {
    if (this.killerTaunts.size === 0) return;
    const zoomScale = Math.max(0.85, Math.min(1.45, this._zoomTextScale || 1));

    for (const [key, t] of this.killerTaunts.entries()) {
      if (!t || !t.container) {
        this.killerTaunts.delete(key);
        continue;
      }
      t.elapsed += dt;
      if (t.elapsed >= t.duration) {
        t.container.destroy();
        this.killerTaunts.delete(key);
        continue;
      }

      const view = t.killerId
        ? this.playerViews.get(t.killerId) || this.enemyViews.get(t.killerId)
        : null;
      if (view?.container?.visible) {
        t.fallbackX = view.container.x;
        t.fallbackY = view.container.y;
      }

      const scaleMult = view?.lastScale || 1;
      const headOffset = 88 * Math.max(1, scaleMult * 0.85) + Math.sin(t.elapsed * 9) * 3;
      t.container.setPosition(t.fallbackX, t.fallbackY - headOffset);

      // Pop-in spring then gentle hold & quick fade-out
      const popT = Math.min(1, t.elapsed / 0.22);
      const spring = popT < 1 ? 0.25 + Math.sin(popT * Math.PI * 0.72) * 0.95 : 1;
      t.container.setScale(spring * zoomScale);

      const fadeStart = t.duration - 0.35;
      t.container.setAlpha(t.elapsed > fadeStart ? Math.max(0, (t.duration - t.elapsed) / 0.35) : 1);
    }
  }

  setMap(mapId) {
    if (!this.sys || this.sys.isDestroyed) return;
    const mapCfg = ARENA_MAPS.find((m) => m.id === mapId) || ARENA_MAPS[0];
    if (!mapCfg || this.mapCfg?.id === mapCfg.id) return;
    this.mapCfg = mapCfg;

    this.cameras?.main?.setBackgroundColor(mapCfg.bgPrimary);
    const tileKey = `tile_${mapCfg.id}`;
    if (this.ground && this.textures.exists(tileKey)) {
      this.ground.setTexture(tileKey);
    }
    this._drawArenaMarkings(mapCfg);
    for (let i = 0; i < this.ambientMotes.length; i++) {
      const m = this.ambientMotes[i];
      m.sprite?.setTint(mapCfg.glowHex);
    }
  }

  setCustomFaceTexture(dataUrl, enabled = true) {
    if (!this.sys || this.sys.isDestroyed || !this.textures?.game?.renderer) return;
    const token = ++this._customFaceToken;
    const active = Boolean(enabled && dataUrl);
    this._customFaceEnabled = active;

    const applyLocalTextureNow = () => {
      if (!this.sys || this.sys.isDestroyed || !this.textures?.game?.renderer) return;
      const localSim = this.bridge?.getLocalSim?.();
      const localId = localSim ? localSim.localId : multiplayerClient.room?.sessionId;
      const state = localSim || multiplayerClient.room?.state;
      const lp = state?.players?.get(localId);
      const localView = this.playerViews.get(localId);
      if (lp && localView && localView.body?.active) {
        const nextKey = this._resolvePlayerTextureKey(lp, localId, localId, localView.botFaceIdx);
        if (this.textures.exists(nextKey)) {
          localView.charTexKey = nextKey;
          localView.body.setTexture(nextKey);
        }
      }
    };

    if (!active) {
      if (this.textures.exists('char_custom_local')) {
        this.textures.remove('char_custom_local');
      }
      if (this.textures.exists('raw_char_custom_local')) {
        this.textures.remove('raw_char_custom_local');
      }
      applyLocalTextureNow();
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (
        !this.sys ||
        this.sys.isDestroyed ||
        !this.textures?.game?.renderer ||
        token !== this._customFaceToken
      ) {
        return;
      }
      let tex = this.textures.exists('char_custom_local') ? this.textures.get('char_custom_local') : null;
      if (!tex || typeof tex.getContext !== 'function' || tex.width !== 128) {
        if (tex) this.textures.remove('char_custom_local');
        tex = this.textures.createCanvas('char_custom_local', 128, 128);
      }
      if (!tex) return;
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, 128, 128);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(64, 104, 40, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(img, 10, 6, 108, 108);
      tex.refresh();
      if (Phaser.Textures?.FilterMode?.LINEAR !== undefined) {
        tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
      this._customFaceEnabled = true;
      applyLocalTextureNow();
    };
    img.src = dataUrl;
  }
}
