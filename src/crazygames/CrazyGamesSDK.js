// Official CrazyGames HTML5 SDK v3 integration wrapper
// Supports Play with Friends (updateRoom, leftRoom, addJoinRoomListener, isInstantMultiplayer,
// inviteParams, inviteLink), User module (getUser, addAuthListener, listFriends), Data, and Ads.

const SDK_SCRIPT_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const MAX_DATA_BYTES = 1000000; // Stay safely under CrazyGames 1 MB data limit

class CrazyGamesBridge {
  constructor() {
    this.initialized = false;
    this._sdkReady = false;
    this.environment = 'disabled'; // 'crazygames' | 'local' | 'disabled'
    this.user = null;
    this.muteAudio = false;
    this.isInstantMultiplayer = false;
    this.settingsListeners = new Set();
    this.joinRoomListeners = new Set();
    this.authListeners = new Set();
    this.adBusy = false;
    this.hasAdblock = false;
    this._initPromise = null;
    this._lastRoomPayloadKey = '';
  }

  _shouldLoadSdk() {
    if (typeof window === 'undefined') return false;
    if (window.CrazyGames?.SDK) return true;
    const host = (window.location.hostname || '').toLowerCase();
    const ref = (document.referrer || '').toLowerCase();
    const params = new URLSearchParams(window.location.search);
    if (params.get('useLocalSdk') === 'true') return true;
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (host.endsWith('crazygames.com') || host.endsWith('crazygames-qa.com')) return true;
    if (ref.includes('crazygames')) return true;
    return false;
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._doInit();
    return this._initPromise;
  }

  async _doInit() {
    if (typeof window === 'undefined') return this;
    try {
      if (!this._shouldLoadSdk()) {
        this.environment = 'disabled';
        this.initialized = true;
        this._sdkReady = false;
        return this;
      }

      if (!window.CrazyGames?.SDK) {
        await this._loadScript(SDK_SCRIPT_URL, 3000);
      }
      if (window.CrazyGames?.SDK) {
        await window.CrazyGames.SDK.init();
        const env = window.CrazyGames.SDK.environment || 'disabled';
        this.environment = env;
        this.initialized = true;
        this._sdkReady = env !== 'disabled';

        if (!this._sdkReady) {
          return this;
        }

        try {
          const gameMod = window.CrazyGames.SDK.game;
          if (gameMod) {
            this.isInstantMultiplayer = Boolean(gameMod.isInstantMultiplayer);
            const settings = gameMod.settings;
            if (settings && typeof settings.muteAudio === 'boolean') {
              this.muteAudio = settings.muteAudio;
            }
            gameMod.addSettingsChangeListener?.((newSettings) => {
              if (typeof newSettings.muteAudio === 'boolean') {
                this.muteAudio = newSettings.muteAudio;
                this.settingsListeners.forEach((cb) => cb(newSettings));
              }
            });
            gameMod.addJoinRoomListener?.((inviteParams) => {
              const normalized = this._normalizeInviteParams(inviteParams);
              this.joinRoomListeners.forEach((cb) => {
                try {
                  cb(normalized);
                } catch {}
              });
            });
          }
        } catch {
          // Ignore game module listener errors outside QA
        }

        try {
          const userMod = window.CrazyGames.SDK.user;
          if (userMod) {
            if (userMod.isUserAccountAvailable) {
              this.user = await userMod.getUser();
            }
            userMod.addAuthListener?.((nextUser) => {
              this.user = nextUser || null;
              this.authListeners.forEach((cb) => {
                try {
                  cb(this.user);
                } catch {}
              });
            });
          }
        } catch {
          this.user = null;
        }

        try {
          const adMod = window.CrazyGames.SDK.ad;
          if (adMod && typeof adMod.hasAdblock === 'function') {
            this.hasAdblock = Boolean(await adMod.hasAdblock());
          }
        } catch {
          this.hasAdblock = false;
        }
      }
    } catch {
      this.environment = 'disabled';
      this.initialized = true;
      this._sdkReady = false;
    }
    return this;
  }

  _loadScript(src, timeoutMs) {
    return new Promise((resolve) => {
      if (window.CrazyGames?.SDK) {
        resolve(true);
        return;
      }
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        const timer = setTimeout(() => resolve(Boolean(window.CrazyGames?.SDK)), timeoutMs);
        existing.addEventListener('load', () => {
          clearTimeout(timer);
          resolve(Boolean(window.CrazyGames?.SDK));
        }, { once: true });
        existing.addEventListener('error', () => {
          clearTimeout(timer);
          resolve(false);
        }, { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      const timer = setTimeout(() => resolve(false), timeoutMs);
      script.onload = () => {
        clearTimeout(timer);
        resolve(true);
      };
      script.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
      document.head.appendChild(script);
    });
  }

  _normalizeInviteParams(raw = {}) {
    return {
      roomId: String(raw?.roomId || raw?.room || ''),
      roomCode: String(raw?.roomCode || ''),
      mode: String(raw?.mode || ''),
      mapId: String(raw?.mapId || ''),
    };
  }

  isPortalActive() {
    return this.initialized && this._sdkReady && this.environment !== 'disabled';
  }

  isAdBlocked() {
    return Boolean(this.hasAdblock);
  }

  isDataModuleAvailable() {
    return Boolean(this.isPortalActive() && window.CrazyGames?.SDK?.data);
  }

  onSettingsChange(cb) {
    this.settingsListeners.add(cb);
    return () => this.settingsListeners.delete(cb);
  }

  onJoinRoom(cb) {
    this.joinRoomListeners.add(cb);
    return () => this.joinRoomListeners.delete(cb);
  }

  onAuthChange(cb) {
    this.authListeners.add(cb);
    return () => this.authListeners.delete(cb);
  }

  loadingStart() {
    try {
      if (this.isPortalActive()) window.CrazyGames.SDK.game.loadingStart();
    } catch {}
  }

  loadingStop() {
    try {
      if (this.isPortalActive()) window.CrazyGames.SDK.game.loadingStop();
    } catch {}
  }

  gameplayStart() {
    try {
      if (this.isPortalActive()) window.CrazyGames.SDK.game.gameplayStart();
    } catch {}
  }

  gameplayStop() {
    try {
      if (this.isPortalActive()) window.CrazyGames.SDK.game.gameplayStop();
    } catch {}
  }

  happytime() {
    try {
      if (this.isPortalActive()) window.CrazyGames.SDK.game.happytime();
    } catch {}
  }

  async promptAuth() {
    try {
      if (this.isPortalActive() && window.CrazyGames?.SDK?.user?.showAuthPrompt) {
        const user = await window.CrazyGames.SDK.user.showAuthPrompt();
        if (user) {
          this.user = user;
          this.authListeners.forEach((cb) => cb(user));
        }
        return user;
      }
    } catch {}
    return null;
  }

  async listFriends(page = 0, size = 20) {
    try {
      if (this.isPortalActive() && window.CrazyGames?.SDK?.user?.listFriends) {
        return await window.CrazyGames.SDK.user.listFriends({ page, size });
      }
    } catch {}
    return { friends: [], hasMore: false };
  }

  getInviteParams() {
    const params = new URLSearchParams(window.location.search);
    let roomId = params.get('roomId') || params.get('room') || '';
    let roomCode = params.get('roomCode') || '';
    let mode = params.get('mode') || '';
    let mapId = params.get('mapId') || '';

    try {
      const gameMod = window.CrazyGames?.SDK?.game;
      if (this.isPortalActive() && gameMod) {
        if (gameMod.inviteParams && typeof gameMod.inviteParams === 'object') {
          roomId = gameMod.inviteParams.roomId || roomId;
          roomCode = gameMod.inviteParams.roomCode || roomCode;
          mode = gameMod.inviteParams.mode || mode;
          mapId = gameMod.inviteParams.mapId || mapId;
        }
        if (gameMod.getInviteParam) {
          roomId = gameMod.getInviteParam('roomId') || roomId;
          roomCode = gameMod.getInviteParam('roomCode') || roomCode;
          mode = gameMod.getInviteParam('mode') || mode;
          mapId = gameMod.getInviteParam('mapId') || mapId;
        }
      }
    } catch {}

    return { roomId: roomId || roomCode, roomCode, mode, mapId };
  }

  updateRoom({ roomId, isJoinable = true, inviteParams = {} }) {
    if (!roomId) return;
    const key = `${roomId}:${Boolean(isJoinable)}:${inviteParams.roomCode || ''}:${inviteParams.mapId || ''}`;
    if (this._lastRoomPayloadKey === key) return;
    this._lastRoomPayloadKey = key;

    try {
      const gameMod = window.CrazyGames?.SDK?.game;
      if (!this.isPortalActive() || !gameMod) return;
      if (typeof gameMod.updateRoom === 'function') {
        gameMod.updateRoom({
          roomId: String(roomId),
          isJoinable: Boolean(isJoinable),
          inviteParams,
        });
      } else if (isJoinable && typeof gameMod.showInviteButton === 'function') {
        gameMod.showInviteButton(inviteParams);
      } else if (!isJoinable && typeof gameMod.hideInviteButton === 'function') {
        gameMod.hideInviteButton();
      }
    } catch {}
  }

  leftRoom() {
    this._lastRoomPayloadKey = '';
    try {
      const gameMod = window.CrazyGames?.SDK?.game;
      if (!this.isPortalActive() || !gameMod) return;
      if (typeof gameMod.leftRoom === 'function') {
        gameMod.leftRoom();
      }
      if (typeof gameMod.hideInviteButton === 'function') {
        gameMod.hideInviteButton();
      }
    } catch {}
  }

  createInviteLink(params) {
    try {
      if (this.isPortalActive() && window.CrazyGames?.SDK?.game?.inviteLink) {
        return window.CrazyGames.SDK.game.inviteLink(params);
      }
    } catch {}
    const url = new URL('https://rakeshbhardwaj.itch.io/bladefight');
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v) url.searchParams.set(k, String(v));
    });
    return url.toString();
  }

  showInviteButton(params) {
    try {
      if (this.isPortalActive() && window.CrazyGames?.SDK?.game?.showInviteButton) {
        return window.CrazyGames.SDK.game.showInviteButton(params);
      }
    } catch {}
    return null;
  }

  hideInviteButton() {
    try {
      if (this.isPortalActive() && window.CrazyGames?.SDK?.game?.hideInviteButton) {
        window.CrazyGames.SDK.game.hideInviteButton();
      }
    } catch {}
  }

  async dataGetItem(key) {
    try {
      if (this.isDataModuleAvailable()) {
        return window.CrazyGames.SDK.data.getItem(key);
      }
    } catch {}
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  async dataSetItem(key, value) {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    if (new Blob([str]).size > MAX_DATA_BYTES) {
      return false;
    }
    try {
      if (this.isDataModuleAvailable()) {
        window.CrazyGames.SDK.data.setItem(key, str);
      }
    } catch {}
    try {
      window.localStorage.setItem(key, str);
    } catch {}
    return true;
  }

  requestAd(adType = 'rewarded', { onStarted, onFinished, onError } = {}) {
    if (this.adBusy) return;
    if (this.hasAdblock && adType === 'rewarded') {
      onError?.({ code: 'adblock', adBlocked: true });
      return;
    }

    this.adBusy = true;

    const finish = (ok, err) => {
      this.adBusy = false;
      if (ok) onFinished?.();
      else onError?.(err);
    };

    if (this.isPortalActive() && window.CrazyGames?.SDK?.ad) {
      try {
        window.CrazyGames.SDK.ad.requestAd(adType, {
          adStarted: () => onStarted?.(),
          adFinished: () => finish(true),
          adError: (error) => {
            if (error?.code === 'adblock') {
              this.hasAdblock = true;
            }
            finish(false, error);
          },
        });
        return;
      } catch (e) {
        finish(false, e);
        return;
      }
    }

    // Outside CrazyGames portal, allow local dev preview for rewarded flows; skip midgame smoothly
    if (adType === 'midgame') {
      finish(false, { code: 'outside_portal' });
      return;
    }
    onStarted?.({ fallbackPreview: true });
    finish(false, { code: 'outside_portal', fallbackPreview: true });
  }
}

export const crazyGames = new CrazyGamesBridge();
