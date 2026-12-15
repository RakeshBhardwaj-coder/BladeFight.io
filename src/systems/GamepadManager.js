import { GAMEPAD_TUNING } from '../../shared/retentionConfig.ts';

/**
 * Standard HTML5 Gamepad Manager (Xbox / PlayStation / Switch Pro / Generic USB & Bluetooth)
 * -----------------------------------------------------------------------------------------
 * Standard mapping button indices:
 *   0: A / Cross      (Boost in-arena, Confirm / Respawn / Play in menus)
 *   1: B / Circle     (Dash & Parry in-arena, Back / Resume / Leave in menus)
 *   2: X / Square     (Dash & Parry alt)
 *   3: Y / Triangle   (Dash alt)
 *   4: LB / L1        (Dash & Parry shoulder)
 *   5: RB / R1        (Nitro Boost shoulder)
 *   6: LT / L2        (Nitro Boost left trigger)
 *   7: RT / R2        (Nitro Boost right trigger)
 *   8: Select / Back
 *   9: Start / Options (Pause / Resume / Play)
 *  12: D-Pad Up       (Move Up, or Perk 2 when Perk Tray is open)
 *  13: D-Pad Down     (Move Down)
 *  14: D-Pad Left     (Move Left, or Perk 1 when Perk Tray is open)
 *  15: D-Pad Right    (Move Right, or Perk 3 when Perk Tray is open)
 */

const EMPTY_SNAPSHOT = Object.freeze({
  connected: false,
  id: '',
  dx: 0,
  dy: 0,
  boost: false,
  dashHeld: false,
  dashPressed: false,
  pausePressed: false,
  confirmPressed: false,
  cancelPressed: false,
  perkLeftPressed: false,
  perkUpPressed: false,
  perkRightPressed: false,
  anyActivity: false,
});

function isBtnPressed(btn, threshold = GAMEPAD_TUNING.TRIGGER_THRESHOLD) {
  if (!btn) return false;
  if (typeof btn === 'number') return btn > threshold;
  return Boolean(btn.pressed || (typeof btn.value === 'number' && btn.value > threshold));
}

function applyRadialDeadzone(rawX, rawY, deadzone = GAMEPAD_TUNING.STICK_DEADZONE) {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadzone) / Math.max(0.01, 1 - deadzone));
  return {
    x: (x / mag) * scaled,
    y: (y / mag) * scaled,
  };
}

class GamepadManager {
  constructor() {
    this.activeIndex = -1;
    this.connected = false;
    this.connectedId = '';
    this.lastActiveMs = 0;
    this._consumerPrev = new Map();
    this._listeners = new Set();
    this._bound = false;

    if (typeof window !== 'undefined') {
      this._bindWindowEvents();
    }
  }

  _bindWindowEvents() {
    if (this._bound || typeof window === 'undefined') return;
    this._bound = true;

    this._onConnected = (ev) => {
      const gp = ev?.gamepad;
      if (!gp) return;
      this.activeIndex = gp.index;
      this._setConnected(true, gp.id || 'Gamepad');
    };

    this._onDisconnected = (ev) => {
      const gp = ev?.gamepad;
      if (gp && gp.index === this.activeIndex) {
        this.activeIndex = -1;
      }
      const nextPad = this._findGamepad();
      if (nextPad) {
        this.activeIndex = nextPad.index;
        this._setConnected(true, nextPad.id || 'Gamepad');
      } else {
        this._consumerPrev.clear();
        this._setConnected(false, '');
      }
    };

    window.addEventListener('gamepadconnected', this._onConnected);
    window.addEventListener('gamepaddisconnected', this._onDisconnected);
  }

  _setConnected(state, id) {
    const nextState = Boolean(state);
    const nextId = nextState ? String(id || 'Controller') : '';
    if (this.connected === nextState && this.connectedId === nextId) return;
    this.connected = nextState;
    this.connectedId = nextId;
    for (const cb of this._listeners) {
      try {
        cb({ connected: this.connected, id: this.connectedId });
      } catch {
        // ignore listener errors
      }
    }
  }

  subscribe(cb) {
    if (typeof cb !== 'function') return () => {};
    this._listeners.add(cb);
    // Sync immediately on subscribe (including already-connected pads)
    const pad = this._findGamepad();
    if (pad && !this.connected) {
      this.activeIndex = pad.index;
      this._setConnected(true, pad.id || 'Controller');
    } else {
      cb({ connected: this.connected, id: this.connectedId });
    }
    return () => {
      this._listeners.delete(cb);
    };
  }

  _getRawGamepads() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    try {
      const list = navigator.getGamepads();
      return list ? Array.from(list) : [];
    } catch {
      return [];
    }
  }

  _findGamepad() {
    const pads = this._getRawGamepads();
    let fallback = null;
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      if (!fallback) fallback = gp;
      // Prefer whichever pad currently has active input (handles multiple plugged controllers)
      const hasAxis =
        gp.axes &&
        (Math.abs(gp.axes[0] || 0) > GAMEPAD_TUNING.STICK_DEADZONE ||
          Math.abs(gp.axes[1] || 0) > GAMEPAD_TUNING.STICK_DEADZONE);
      const hasBtn = gp.buttons && gp.buttons.some((b) => isBtnPressed(b, 0.35));
      if (hasAxis || hasBtn) {
        this.activeIndex = gp.index;
        return gp;
      }
    }
    if (this.activeIndex >= 0 && pads[this.activeIndex]?.connected) {
      return pads[this.activeIndex];
    }
    if (fallback) {
      this.activeIndex = fallback.index;
    }
    return fallback;
  }

  isRecentlyActive(withinMs = 8000) {
    return this.connected && performance.now() - this.lastActiveMs <= withinMs;
  }

  /**
   * Reads the current gamepad state with independent edge-detection per consumer
   * (e.g. 'arena' in Phaser and 'ui' in React) so button edges are never stolen.
   */
  read(consumerId = 'default') {
    const gp = this._findGamepad();
    if (!gp) {
      if (this.connected) {
        this._setConnected(false, '');
      }
      this._consumerPrev.delete(consumerId);
      return EMPTY_SNAPSHOT;
    }

    if (!this.connected || this.connectedId !== (gp.id || 'Controller')) {
      this._setConnected(true, gp.id || 'Controller');
    }

    const buttons = gp.buttons || [];
    const axes = gp.axes || [];

    // Left stick with radial deadzone
    const leftStick = applyRadialDeadzone(axes[0] || 0, axes[1] || 0);
    // Optional fallback: some generic controllers put D-Pad on axes 6/7 or buttons 12-15
    const dpadUp = isBtnPressed(buttons[12], 0.5);
    const dpadDown = isBtnPressed(buttons[13], 0.5);
    const dpadLeft = isBtnPressed(buttons[14], 0.5);
    const dpadRight = isBtnPressed(buttons[15], 0.5);

    let dx = leftStick.x;
    let dy = leftStick.y;
    if (dx === 0 && dy === 0 && (dpadUp || dpadDown || dpadLeft || dpadRight)) {
      if (dpadLeft) dx -= 1;
      if (dpadRight) dx += 1;
      if (dpadUp) dy -= 1;
      if (dpadDown) dy += 1;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
    }

    const btnA = isBtnPressed(buttons[0], 0.5);
    const btnB = isBtnPressed(buttons[1], 0.5);
    const btnX = isBtnPressed(buttons[2], 0.5);
    const btnY = isBtnPressed(buttons[3], 0.5);
    const btnLB = isBtnPressed(buttons[4], 0.5);
    const btnRB = isBtnPressed(buttons[5], 0.5);
    const btnLT = isBtnPressed(buttons[6], GAMEPAD_TUNING.TRIGGER_THRESHOLD);
    const btnRT = isBtnPressed(buttons[7], GAMEPAD_TUNING.TRIGGER_THRESHOLD);
    const btnStart = isBtnPressed(buttons[9], 0.5);

    const cur = {
      boost: btnRT || btnLT || btnRB || btnA,
      dash: btnB || btnX || btnLB || btnY,
      pause: btnStart,
      confirm: btnA || btnStart,
      cancel: btnB,
      perkLeft: dpadLeft,
      perkUp: dpadUp,
      perkRight: dpadRight,
    };

    const prev = this._consumerPrev.get(consumerId) || {
      boost: false,
      dash: false,
      pause: false,
      confirm: false,
      cancel: false,
      perkLeft: false,
      perkUp: false,
      perkRight: false,
    };
    this._consumerPrev.set(consumerId, cur);

    const anyActivity =
      dx !== 0 ||
      dy !== 0 ||
      cur.boost ||
      cur.dash ||
      cur.pause ||
      cur.perkLeft ||
      cur.perkUp ||
      cur.perkRight ||
      dpadDown;

    if (anyActivity) {
      this.lastActiveMs = performance.now();
    }

    return {
      connected: true,
      id: gp.id || 'Controller',
      dx,
      dy,
      boost: cur.boost,
      dashHeld: cur.dash,
      dashPressed: cur.dash && !prev.dash,
      pausePressed: cur.pause && !prev.pause,
      confirmPressed: cur.confirm && !prev.confirm,
      cancelPressed: cur.cancel && !prev.cancel,
      perkLeftPressed: cur.perkLeft && !prev.perkLeft,
      perkUpPressed: cur.perkUp && !prev.perkUp,
      perkRightPressed: cur.perkRight && !prev.perkRight,
      anyActivity,
    };
  }

  /**
   * Subtle dual-rumble haptic feedback on supported controllers (Xbox, DualSense, Switch Pro).
   */
  rumble(durationMs = 70, weakMagnitude = 0.28, strongMagnitude = 0.22) {
    if (!GAMEPAD_TUNING.RUMBLE_ENABLED || !this.connected) return;
    const gp = this._findGamepad();
    const actuator = gp?.vibrationActuator;
    if (!actuator || typeof actuator.playEffect !== 'function') return;
    try {
      const p = actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(20, Math.min(450, durationMs)),
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
      });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Ignore unsupported haptic implementations
    }
  }
}

export const gamepadManager = new GamepadManager();
