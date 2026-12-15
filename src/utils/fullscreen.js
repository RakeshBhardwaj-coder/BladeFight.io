/**
 * Mobile & Desktop Fullscreen + Landscape Orientation helper.
 * Removes the top browser URL bar on mobile devices when entering gameplay.
 */

export function isTouchMobileDevice() {
  if (typeof window === 'undefined') return false;
  try {
    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches || false;
    const hasTouch = (navigator?.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
    const ua = String(navigator?.userAgent || '');
    const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    return Boolean(mobileUa || (coarse && hasTouch && Math.min(window.innerWidth, window.innerHeight) <= 900));
  } catch {
    return false;
  }
}

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(
      window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        window.navigator?.standalone === true
    );
  } catch {
    return false;
  }
}

export function getFullscreenElement() {
  if (typeof document === 'undefined') return null;
  return (
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement ||
    null
  );
}

export function isFullscreenActive() {
  return Boolean(getFullscreenElement()) || isStandalonePwa();
}

export function isFullscreenApiSupported() {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  if (!root) return false;
  const enabled =
    document.fullscreenEnabled ??
    document.webkitFullscreenEnabled ??
    document.mozFullScreenEnabled ??
    true;
  if (!enabled) return false;
  return Boolean(
    root.requestFullscreen ||
      root.webkitRequestFullscreen ||
      root.mozRequestFullScreen ||
      root.msRequestFullscreen
  );
}

export async function requestGameFullscreen({ lockLandscape = true } = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (isStandalonePwa()) return true;

  // Collapse Safari / mobile browser chrome if Fullscreen API is unavailable
  const nudgeMobileUrlBar = () => {
    try {
      window.scrollTo(0, 1);
    } catch {
      // Ignore
    }
  };

  if (getFullscreenElement()) {
    if (lockLandscape) await tryLockLandscape();
    return true;
  }

  const root = document.documentElement;
  const reqFn =
    root?.requestFullscreen ||
    root?.webkitRequestFullscreen ||
    root?.mozRequestFullScreen ||
    root?.msRequestFullscreen;

  if (!reqFn) {
    nudgeMobileUrlBar();
    return false;
  }

  try {
    const result =
      reqFn === root.requestFullscreen
        ? root.requestFullscreen({ navigationUI: 'hide' })
        : reqFn.call(root);
    if (result && typeof result.then === 'function') {
      await result;
    }
    if (lockLandscape) {
      await tryLockLandscape();
    }
    // Trigger resize so Phaser & HUD immediately expand into the full height
    window.setTimeout(() => {
      try {
        window.dispatchEvent(new Event('resize'));
      } catch {
        // Ignore
      }
    }, 80);
    return true;
  } catch {
    // Fallback for browsers that reject options object or block programmatic fullscreen
    try {
      if (reqFn === root.requestFullscreen) {
        const res2 = root.requestFullscreen();
        if (res2 && typeof res2.then === 'function') await res2;
        if (lockLandscape) await tryLockLandscape();
        return true;
      }
    } catch {
      // Ignore user-gesture or iOS restrictions
    }
    nudgeMobileUrlBar();
    return false;
  }
}

export async function exitGameFullscreen() {
  if (typeof document === 'undefined') return false;
  if (!getFullscreenElement()) return false;
  const exitFn =
    document.exitFullscreen ||
    document.webkitExitFullscreen ||
    document.mozCancelFullScreen ||
    document.msExitFullscreen;
  if (!exitFn) return false;
  try {
    const result = exitFn.call(document);
    if (result && typeof result.then === 'function') await result;
    try {
      screen?.orientation?.unlock?.();
    } catch {
      // Ignore
    }
    window.setTimeout(() => {
      try {
        window.dispatchEvent(new Event('resize'));
      } catch {
        // Ignore
      }
    }, 80);
    return true;
  } catch {
    return false;
  }
}

export async function toggleGameFullscreen() {
  if (getFullscreenElement()) {
    await exitGameFullscreen();
    return false;
  }
  return requestGameFullscreen({ lockLandscape: isTouchMobileDevice() });
}

export async function tryLockLandscape() {
  try {
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.lock === 'function') {
      await screen.orientation.lock('landscape');
    }
  } catch {
    // Orientation lock is optional and only supported in fullscreen on mobile browsers
  }
}

export function subscribeFullscreenChange(callback) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
  const handleChange = () => {
    callback(isFullscreenActive());
    window.setTimeout(() => {
      try {
        window.dispatchEvent(new Event('resize'));
      } catch {
        // Ignore
      }
    }, 60);
  };
  document.addEventListener('fullscreenchange', handleChange);
  document.addEventListener('webkitfullscreenchange', handleChange);
  document.addEventListener('mozfullscreenchange', handleChange);
  document.addEventListener('MSFullscreenChange', handleChange);
  return () => {
    document.removeEventListener('fullscreenchange', handleChange);
    document.removeEventListener('webkitfullscreenchange', handleChange);
    document.removeEventListener('mozfullscreenchange', handleChange);
    document.removeEventListener('MSFullscreenChange', handleChange);
  };
}
