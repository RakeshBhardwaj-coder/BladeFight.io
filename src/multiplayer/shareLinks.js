import { ARENA_MAPS } from '../data/gameConfig.js';

export const SHARE_BASE_URL = 'https://rakeshbhardwaj.itch.io/bladefight';
const VALID_MAP_IDS = new Set(ARENA_MAPS.map((m) => m.id));

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function normalizeMapId(raw, fallback = 'deep_moss') {
  const cleaned = String(raw || '').trim();
  if (cleaned && VALID_MAP_IDS.has(cleaned)) return cleaned;
  return VALID_MAP_IDS.has(fallback) ? fallback : 'deep_moss';
}

export function buildShareLink(roomCode, mapId = 'deep_moss') {
  const code = normalizeRoomCode(roomCode);
  const map = normalizeMapId(mapId);
  if (!code) return SHARE_BASE_URL;
  const params = new URLSearchParams();
  params.set('room', code);
  params.set('map', map);
  return `${SHARE_BASE_URL}?${params.toString()}`;
}

export function parseInviteInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;

  // Try parsing as full URL, domain-only link, or query string first
  if (text.includes('?') || /^https?:\/\//i.test(text) || /itch\.io|web\.app|firebaseapp\.com/i.test(text) || text.includes('room=')) {
    try {
      const normalized = /^https?:\/\//i.test(text)
        ? text
        : text.startsWith('?')
        ? `${SHARE_BASE_URL}${text}`
        : /^[a-z0-9.-]+\.[a-z]{2,}(\/|\?|$)/i.test(text)
        ? `https://${text}`
        : `${SHARE_BASE_URL}?${text}`;
      const u = new URL(normalized);
      const room = normalizeRoomCode(
        u.searchParams.get('room') || u.searchParams.get('roomCode') || u.searchParams.get('roomId') || ''
      );
      const rawMap = u.searchParams.get('map') || u.searchParams.get('mapId') || '';
      const map = rawMap && VALID_MAP_IDS.has(rawMap) ? rawMap : '';
      if (room.length >= 4) {
        return { roomCode: room, mapId: map || undefined };
      }
    } catch {
      // Fall through to raw room code extraction
    }
  }

  const code = normalizeRoomCode(text);
  if (code.length >= 4) {
    return { roomCode: code, mapId: undefined };
  }
  return null;
}

function extractInviteFromParams(params) {
  if (!params) return null;
  const room = normalizeRoomCode(
    params.get('room') || params.get('roomCode') || params.get('roomId') || ''
  );
  if (room.length < 4) return null;
  const rawMap = params.get('map') || params.get('mapId') || '';
  const map = rawMap && VALID_MAP_IDS.has(rawMap) ? rawMap : '';
  return {
    roomCode: room,
    roomId: room,
    mapId: map || undefined,
  };
}

export function parseInviteFromLocation() {
  if (typeof window === 'undefined') return null;
  try {
    const fromSearch = extractInviteFromParams(new URLSearchParams(window.location.search));
    if (fromSearch) return fromSearch;

    // Also support hash query params (#room=BLADE7&map=deep_moss)
    const rawHash = String(window.location.hash || '').replace(/^#\/?\??/, '');
    if (rawHash && rawHash.includes('room=')) {
      const fromHash = extractInviteFromParams(new URLSearchParams(rawHash));
      if (fromHash) return fromHash;
    }

    // Inside itch.io HTML5 iframe (html-classic.itch.zone), parent query params may appear on document.referrer
    if (typeof document !== 'undefined' && document.referrer) {
      const refUrl = new URL(document.referrer);
      const fromReferrer = extractInviteFromParams(refUrl.searchParams);
      if (fromReferrer) return fromReferrer;
    }

    return null;
  } catch {
    return null;
  }
}

export function syncBrowserRoomUrl(roomCode, mapId) {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    if (mapId) url.searchParams.set('map', normalizeMapId(mapId));
    url.searchParams.delete('roomId');
    url.searchParams.delete('roomCode');
    url.searchParams.delete('mapId');
    window.history.replaceState({}, '', `${url.pathname}?${url.searchParams.toString()}${url.hash}`);
  } catch {
    // Ignore history API errors inside restricted sandboxes
  }
}

export function clearBrowserRoomUrl() {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (
      !url.searchParams.has('room') &&
      !url.searchParams.has('map') &&
      !url.searchParams.has('roomId') &&
      !url.searchParams.has('roomCode') &&
      !url.searchParams.has('mapId')
    ) {
      return;
    }
    url.searchParams.delete('room');
    url.searchParams.delete('map');
    url.searchParams.delete('roomId');
    url.searchParams.delete('roomCode');
    url.searchParams.delete('mapId');
    const qs = url.searchParams.toString();
    window.history.replaceState({}, '', `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`);
  } catch {
    // Ignore history API errors
  }
}

export async function copyTextToClipboard(text) {
  const value = String(text ?? '');
  if (!value) return false;

  // 1. Synchronous execCommand('copy') FIRST while transient user activation is guaranteed
  // (Crucial inside itch.io / html-classic.itch.zone iframes where async clipboard.writeText rejects and drops user gesture)
  if (typeof document !== 'undefined' && document.body) {
    let el = null;
    const prevActive = document.activeElement;
    try {
      el = document.createElement('textarea');
      el.value = value;
      el.setAttribute('aria-hidden', 'true');
      el.tabIndex = -1;
      el.style.position = 'fixed';
      el.style.top = '0';
      el.style.left = '0';
      el.style.width = '2em';
      el.style.height = '2em';
      el.style.padding = '0';
      el.style.border = 'none';
      el.style.outline = 'none';
      el.style.boxShadow = 'none';
      el.style.background = 'transparent';
      el.style.opacity = '0.01';
      el.style.fontSize = '16px';
      el.style.zIndex = '2147483647';
      document.body.appendChild(el);

      el.focus({ preventScroll: true });
      el.select();
      el.setSelectionRange(0, value.length);

      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }

      if (!ok && typeof window !== 'undefined' && window.getSelection && document.createRange) {
        try {
          const range = document.createRange();
          range.selectNodeContents(el);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          el.setSelectionRange(0, value.length);
          ok = document.execCommand('copy');
          sel?.removeAllRanges();
        } catch {
          ok = false;
        }
      }

      if (ok) return true;
    } catch {
      // Fall through to async Clipboard API
    } finally {
      if (el && el.parentNode) {
        el.parentNode.removeChild(el);
      }
      if (prevActive && typeof prevActive.focus === 'function') {
        try {
          prevActive.focus({ preventScroll: true });
        } catch {}
      }
    }
  }

  // 2. Async Clipboard API fallback (works on secure top-level origins / granted iframes)
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Blocked by iframe Permissions-Policy or browser privacy settings
  }

  return false;
}

export async function shareOrCopyInviteLink({ roomCode, mapId, title = 'Blade Fight.io — Endless Survival' } = {}) {
  const code = normalizeRoomCode(roomCode);
  const url = code ? buildShareLink(code, mapId) : SHARE_BASE_URL;
  const copied = await copyTextToClipboard(url);
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');

  if (isMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title,
        text: code
          ? `Battle me in BladeFight! Room ${code}`
          : `Play Blade Fight.io with me!`,
        url,
      });
      return { url, shared: true, copied };
    } catch {
      // User dismissed native share sheet — clipboard copy already succeeded
    }
  }

  return { url, shared: false, copied };
}
