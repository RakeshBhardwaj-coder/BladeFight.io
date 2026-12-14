import { ARENA_MAPS } from '../data/gameConfig.js';

export const SHARE_BASE_URL = 'https://playbladefight.web.app';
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
  return `${SHARE_BASE_URL}/?${params.toString()}`;
}

export function parseInviteInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;

  // Try parsing as full URL or query string first
  if (text.includes('?') || /^https?:\/\//i.test(text) || text.includes('room=')) {
    try {
      const normalized = /^https?:\/\//i.test(text)
        ? text
        : text.startsWith('?')
        ? `${SHARE_BASE_URL}/${text}`
        : `${SHARE_BASE_URL}/?${text}`;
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

export function parseInviteFromLocation() {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const room = normalizeRoomCode(
      params.get('room') || params.get('roomCode') || params.get('roomId') || ''
    );
    const rawMap = params.get('map') || params.get('mapId') || '';
    const map = rawMap && VALID_MAP_IDS.has(rawMap) ? rawMap : '';
    if (!room) return null;
    return {
      roomCode: room,
      roomId: room,
      mapId: map || undefined,
    };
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
  if (!text || typeof navigator === 'undefined') return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export async function shareOrCopyInviteLink({ roomCode, mapId, title = 'Join my BladeFight Match!' }) {
  const url = buildShareLink(roomCode, mapId);
  const copied = await copyTextToClipboard(url);
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');

  if (isMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title,
        text: `Battle me in BladeFight! Room ${normalizeRoomCode(roomCode)}`,
        url,
      });
      return { url, shared: true, copied };
    } catch {
      // User dismissed native share sheet — clipboard copy already succeeded
    }
  }

  return { url, shared: false, copied };
}
