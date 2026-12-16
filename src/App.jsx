import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Map as MapIcon,
  Play,
  Share2,
  Smile,
  Sparkles,
  Swords,
  Trophy,
  User,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from './audio/SoundEngine.js';
import AccountModal from './components/AccountModal.jsx';
import BladeFightLogo from './components/BladeFightLogo.jsx';
import { CoinTreasuryBadge, GoldCoinIcon, WatchAdIcon } from './components/CoinUI.jsx';
import DeathScreen from './components/DeathScreen.jsx';
import FaceCustomizerModal from './components/FaceCustomizerModal.jsx';
import GameCanvas from './components/GameCanvas.jsx';
import InGameHUD from './components/InGameHUD.jsx';
import RoomModal from './components/RoomModal.jsx';
import {
  ArenasModal,
  ArmoryAndTauntModal,
  LeaderboardModal,
  SettingsModal,
  ShopModal,
} from './components/Modals.jsx';
import {
  ARENA_MAPS,
  CHARACTERS,
  FINAL_SHOWDOWN_REMAINING_SECONDS,
  SWORD_SKINS,
  ZONE_SHRINK_AT_REMAINING_SECONDS,
} from './data/gameConfig.js';
import { recordLeaderboardResult } from './data/LocalLeaderboard.js';
import { createDefaultProfile, loadPlayerProfile, savePlayerProfile } from './data/PlayerProfile.js';
import { computeLevelState } from './data/ProgressionSystem.js';
import { RESPAWN_TUNING } from '../shared/retentionConfig.ts';
import { trackGameEvent } from './firebase/config.js';
import {
  executeVerifiedMatchSubmission,
  executeVerifiedPurchase,
  executeVerifiedRewardClaim,
  initFirebaseAuthSession,
  loadAndMergeCloudProfile,
  scheduleCloudProfileSync,
  signInPlayerWithGoogle,
  subscribeCloudPlayerLevel,
} from './firebase/playerSync.js';
import { multiplayerClient } from './multiplayer/MultiplayerClient.js';
import { gamepadManager } from './systems/GamepadManager.js';
import {
  isFullscreenActive,
  isFullscreenApiSupported,
  isTouchMobileDevice,
  requestGameFullscreen,
  subscribeFullscreenChange,
  toggleGameFullscreen,
} from './utils/fullscreen.js';
import {
  SHARE_BASE_URL,
  clearBrowserRoomUrl,
  parseInviteFromLocation,
  parseInviteInput,
  shareOrCopyInviteLink,
  syncBrowserRoomUrl,
} from './multiplayer/shareLinks.js';
import {
  getCartoonArenaPreviewUrl,
  getCartoonSwordPreviewUrl,
  getCharacterFacePreviewUrl,
} from './systems/CartoonArt.js';
import {
  getCachedCustomFaceDataUrl,
  renderAndCacheCustomFaceDataUrl,
  resolveCustomFaceColorTheme,
  setCachedCustomFaceDataUrl,
} from './systems/FaceCustomizer.js';
import { LocalSimulation } from './systems/LocalSimulation.js';
import { DEFAULT_DEATH_MESSAGE, sanitizeUsername } from './utils/sanitize.js';

function pickRandomMapId() {
  return ARENA_MAPS[Math.floor(Math.random() * ARENA_MAPS.length)]?.id || 'deep_moss';
}

function resolveProfileColorTheme(p) {
  if (p?.customFace?.enabled) {
    const customTheme = resolveCustomFaceColorTheme(p.customFace);
    if (customTheme) return customTheme;
  }
  const ch = CHARACTERS.find((c) => c.id === p?.selectedCharacter);
  return ch?.colorTheme || 'crimson';
}

export default function App() {
  const [profile, setProfile] = useState(createDefaultProfile);
  const [screen, setScreen] = useState('menu'); // 'menu' | 'playing'
  const [activeModal, setActiveModal] = useState(null); // 'chars' | 'armory' | 'arenas' | 'face' | 'shop' | 'leaderboard' | 'settings' | 'room'
  const [roomModalTab, setRoomModalTab] = useState('join'); // 'join' | 'create' | 'browse'
  const [selectedMap, setSelectedMap] = useState(() => createDefaultProfile().selectedMap || 'deep_moss');
  const [customFacePreview, setCustomFacePreview] = useState(() => getCachedCustomFaceDataUrl());

  // Room & Game state
  const [isMultiplayer, setIsMultiplayer] = useState(false);
  const [joiningOnline, setJoiningOnline] = useState(false);
  const [gamepadConnected, setGamepadConnected] = useState(false);
  const [hud, setHud] = useState(null);
  const [deathData, setDeathData] = useState(null);
  const [killerSpotlight, setKillerSpotlight] = useState(null);
  const [paused, setPaused] = useState(false);
  const [killFeed, setKillFeed] = useState([]);
  const [killConfirm, setKillConfirm] = useState(null);
  const [banner, setBanner] = useState('');
  const [adNotice, setAdNotice] = useState('');
  const [inviteToast, setInviteToast] = useState('');
  const [expiredInviteMap, setExpiredInviteMap] = useState(null);
  const [matchDeathCount, setMatchDeathCount] = useState(0);
  const [nameInput, setNameInput] = useState(() => createDefaultProfile().username);
  const [entryPhaseBanner, setEntryPhaseBanner] = useState(null);
  const [loadingStage, setLoadingStage] = useState('Connecting to Arena...');
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [countdownLabel, setCountdownLabel] = useState(null);
  const [respawnCountdown, setRespawnCountdown] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [cloudStatus, setCloudStatus] = useState('syncing');
  const [googleSignInBusy, setGoogleSignInBusy] = useState(false);
  const [authModalError, setAuthModalError] = useState('');

  const localSimRef = useRef(null);
  const sceneRef = useRef(null);
  const demoSimRef = useRef(null);
  const demoSceneRef = useRef(null);
  const bannerTimerRef = useRef(null);
  const killConfirmTimerRef = useRef(null);
  const deathRevealTimerRef = useRef(null);
  const respawnSeqRef = useRef(0);
  const matchEndedRef = useRef(false);
  const announcedPhaseRef = useRef('safe');
  const boostRef = useRef(false);
  const hudRef = useRef(hud);
  hudRef.current = hud;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const authUserRef = useRef(authUser);
  authUserRef.current = authUser;
  const customFacePreviewRef = useRef(customFacePreview);
  customFacePreviewRef.current = customFacePreview;

  const activeColorTheme = useMemo(() => resolveProfileColorTheme(profile), [profile]);
  const colorThemeRef = useRef(activeColorTheme);
  colorThemeRef.current = activeColorTheme;
  const levelState = useMemo(() => computeLevelState(profile.xp || 0), [profile.xp]);
  const savedAccountLevel = useMemo(
    () => Math.max(1, Math.min(200, Math.floor(Number(profile.accountLevel || 1))), levelState.level),
    [profile.accountLevel, levelState.level]
  );
  const accountLevelRef = useRef(savedAccountLevel);
  accountLevelRef.current = savedAccountLevel;

  const activeMenuMapId = profile.selectedMap || selectedMap || 'deep_moss';

  const [isFullscreen, setIsFullscreen] = useState(() => isFullscreenActive());
  const canToggleFullscreen = useMemo(() => isFullscreenApiSupported(), []);
  const userExitedFullscreenRef = useRef(false);

  useEffect(() => {
    return subscribeFullscreenChange((active) => {
      setIsFullscreen(active);
    });
  }, []);

  const enterMobileFullscreenOnPlay = useCallback(() => {
    if (!isTouchMobileDevice()) return;
    userExitedFullscreenRef.current = false;
    void requestGameFullscreen({ lockLandscape: true });
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    soundEngine.play('click');
    const wasActive = isFullscreenActive();
    const nowActive = await toggleGameFullscreen();
    if (wasActive && !nowActive) {
      userExitedFullscreenRef.current = true;
    } else if (nowActive) {
      userExitedFullscreenRef.current = false;
    }
    setIsFullscreen(nowActive);
  }, []);

  // Keep mobile gameplay in fullscreen (hides top URL bar) if user taps arena after swiping bar down
  useEffect(() => {
    if (screen !== 'playing' || paused || !isTouchMobileDevice()) return undefined;
    const onArenaInteract = (ev) => {
      if (userExitedFullscreenRef.current || isFullscreenActive()) return;
      const target = ev.target;
      if (target && typeof target.closest === 'function' && target.closest('button, input, textarea, a')) {
        return;
      }
      void requestGameFullscreen({ lockLandscape: true });
    };
    window.addEventListener('pointerdown', onArenaInteract, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onArenaInteract);
    };
  }, [screen, paused]);

  // Keep live menu background simulation running smoothly while customizing Face, Arena, or Sword
  useEffect(() => {
    if (screen !== 'menu') {
      demoSimRef.current = null;
      demoSceneRef.current = null;
      return;
    }

    const startMap = profileRef.current.selectedMap || selectedMap || 'deep_moss';
    const startAccountLevel = Math.max(
      1,
      Math.floor(Number(profileRef.current.accountLevel || 1)),
      computeLevelState(profileRef.current.xp || 0).level
    );
    demoSimRef.current = new LocalSimulation({
      mode: 'demo',
      mapId: startMap,
      username: profileRef.current.username,
      characterId: profileRef.current.selectedCharacter,
      colorTheme: colorThemeRef.current,
      skinId: profileRef.current.selectedSkin,
      shopUpgrades: profileRef.current.shopUpgrades,
      accountLevel: startAccountLevel,
      onFx: (batch) => demoSceneRef.current?.handleFxBatch(batch),
    });

    return () => {
      demoSimRef.current = null;
    };
  }, [screen]);

  useEffect(() => {
    if (screen !== 'menu') return;
    demoSimRef.current?.updateDemoLoadout({
      username: profile.username,
      characterId: profile.selectedCharacter,
      colorTheme: activeColorTheme,
      skinId: profile.selectedSkin,
      mapId: activeMenuMapId,
      accountLevel: savedAccountLevel,
    });
    demoSceneRef.current?.setMap?.(activeMenuMapId);
  }, [screen, profile.username, profile.selectedCharacter, activeColorTheme, profile.selectedSkin, activeMenuMapId, savedAccountLevel]);

  // Automatically update displayed level in gameplay & multiplayer whenever saved level updates
  useEffect(() => {
    demoSimRef.current?.updatePlayerAccountLevel?.(demoSimRef.current.localId, savedAccountLevel);
    localSimRef.current?.updatePlayerAccountLevel?.(localSimRef.current.localId, savedAccountLevel);
    if (screen === 'playing' && isMultiplayer) {
      multiplayerClient.updateAccountLevel?.(savedAccountLevel);
    }
  }, [savedAccountLevel, screen, isMultiplayer]);

  // Keep saved level synchronized with Firebase in real time (never allow saved level to decrease)
  useEffect(() => {
    const uid = authUser?.uid;
    if (!uid) return undefined;
    return subscribeCloudPlayerLevel(uid, ({ xp: cloudXp, accountLevel: cloudLevel }) => {
      const cur = profileRef.current;
      if (!cur || cur.uid !== uid) return;
      const curLevel = Math.max(1, Math.floor(Number(cur.accountLevel || 1)), computeLevelState(cur.xp || 0).level);
      const nextLevel = Math.max(curLevel, Math.floor(Number(cloudLevel || 1)), computeLevelState(cloudXp || 0).level);
      const nextXp = Math.max(Number(cur.xp || 0), Number(cloudXp || 0));
      if (nextLevel > curLevel || nextXp > (cur.xp || 0)) {
        const nextProfile = { ...cur, xp: nextXp, accountLevel: nextLevel };
        profileRef.current = nextProfile;
        accountLevelRef.current = nextLevel;
        setProfile(nextProfile);
        savePlayerProfile(nextProfile);
        demoSimRef.current?.updatePlayerAccountLevel?.(demoSimRef.current.localId, nextLevel);
        localSimRef.current?.updatePlayerAccountLevel?.(localSimRef.current.localId, nextLevel);
        multiplayerClient.updateAccountLevel?.(nextLevel);
      }
    });
  }, [authUser?.uid]);




  const cancelRespawnCountdown = useCallback(() => {
    respawnSeqRef.current += 1;
    setRespawnCountdown(null);
  }, []);

  const clearDeathDelay = useCallback(() => {
    if (deathRevealTimerRef.current) {
      clearTimeout(deathRevealTimerRef.current);
      deathRevealTimerRef.current = null;
    }
    setKillerSpotlight(null);
    sceneRef.current?.setSpectateTarget?.(null);
  }, []);

  const triggerDelayedGameOver = useCallback(
    (payload, { isLocal = false } = {}) => {
      if (matchEndedRef.current) return;
      boostRef.current = false;
      sceneRef.current?.resetControls?.();
      cancelRespawnCountdown();
      clearDeathDelay();
      setDeathData(null);
      if (!payload?.isMatchEnd && payload?.canRespawn !== false) {
        setMatchDeathCount((prev) => prev + 1);
      }
      setKillerSpotlight({ ...payload, key: `${Date.now()}_${Math.random()}` });
      sceneRef.current?.setSpectateTarget?.(payload?.killerId || null);
      sceneRef.current?.showKillerTaunt?.(payload?.killerId, payload?.deathMessage || DEFAULT_DEATH_MESSAGE);

      deathRevealTimerRef.current = setTimeout(() => {
        deathRevealTimerRef.current = null;
        if (matchEndedRef.current) return;
        setKillerSpotlight(null);
        sceneRef.current?.setSpectateTarget?.(null);
        sceneRef.current?.resetControls?.();
        if (isLocal && payload?.canRespawn !== false && localSimRef.current) {
          localSimRef.current.paused = true;
        }
        setDeathData(payload);
      }, RESPAWN_TUNING.DEATH_SPOTLIGHT_DELAY_MS);
    },
    [cancelRespawnCountdown, clearDeathDelay]
  );

  const updateProfile = useCallback((nextProfile, { syncCloud = true } = {}) => {
    profileRef.current = nextProfile;
    setProfile(nextProfile);
    setNameInput(nextProfile.username);
    soundEngine.applySettings(nextProfile.settings);
    savePlayerProfile(nextProfile);
    if (syncCloud && authUserRef.current) {
      scheduleCloudProfileSync(authUserRef.current, nextProfile);
    }
  }, []);

  const syncWithAuthenticatedUser = useCallback(async (user, explicitDisplayName = '') => {
    setAuthUser(user || null);
    authUserRef.current = user || null;
    if (!user) {
      setCloudStatus('offline');
      return;
    }
    const baseProfile = explicitDisplayName
      ? { ...profileRef.current, username: sanitizeUsername(explicitDisplayName), customName: true }
      : profileRef.current;
    const { profile: merged, cloudStatus: status } = await loadAndMergeCloudProfile(user, baseProfile);
    const mergedLevel = Math.max(1, Math.floor(Number(merged.accountLevel || 1)), computeLevelState(merged.xp || 0).level);
    setCloudStatus(status);
    profileRef.current = merged;
    accountLevelRef.current = mergedLevel;
    setProfile(merged);
    setNameInput(merged.username);
    setSelectedMap(merged.selectedMap || 'deep_moss');
    soundEngine.applySettings(merged.settings);
    demoSimRef.current?.updatePlayerAccountLevel?.(demoSimRef.current.localId, mergedLevel);
    localSimRef.current?.updatePlayerAccountLevel?.(localSimRef.current.localId, mergedLevel);
    multiplayerClient.updateAccountLevel?.(mergedLevel);
    if (merged.username) {
      localSimRef.current?.updatePlayerName?.(localSimRef.current.localId, merged.username);
      multiplayerClient.updatePlayerName?.(merged.username);
    }
    renderAndCacheCustomFaceDataUrl(merged.customFace).then((url) => {
      setCustomFacePreview(url);
      customFacePreviewRef.current = url;
      demoSceneRef.current?.setCustomFaceTexture?.(url, Boolean(merged.customFace?.enabled));
    });
  }, []);

  const handleDirectGoogleSignIn = useCallback(async () => {
    if (googleSignInBusy) return;
    soundEngine.unlock();
    soundEngine.play('click');
    setGoogleSignInBusy(true);
    setAuthModalError('');
    try {
      const res = await signInPlayerWithGoogle();
      if (res?.redirected) {
        setInviteToast('Opening Google Sign-In...');
        return;
      }
      if (res?.user) {
        await syncWithAuthenticatedUser(res.user);
        setInviteToast(res.linked ? 'Progress linked to Google!' : 'Signed in with Google!');
      }
    } catch (err) {
      setAuthModalError(err?.message || 'Could not sign in with Google right now.');
      setActiveModal('account');
    } finally {
      setGoogleSignInBusy(false);
    }
  }, [googleSignInBusy, syncWithAuthenticatedUser]);

  const commitPlayerName = useCallback(
    (rawName) => {
      const clean = sanitizeUsername(typeof rawName === 'string' ? rawName : nameInput);
      setNameInput(clean);
      if (clean !== profileRef.current.username || !profileRef.current.customName) {
        updateProfile({ ...profileRef.current, username: clean, customName: true });
      }
      localSimRef.current?.updatePlayerName?.(localSimRef.current.localId, clean);
      multiplayerClient.updatePlayerName?.(clean);
      return clean;
    },
    [nameInput, updateProfile]
  );

  const syncRoomUrl = useCallback(() => {
    const share = multiplayerClient.getRoomShareInfo();
    if (!share?.roomCode) return;
    syncBrowserRoomUrl(share.roomCode, share.mapId);
  }, []);

  const joinFriendInvite = useCallback(
    async (invite, loadedProfile = profileRef.current) => {
      const targetCode = invite?.roomCode || invite?.roomId;
      if (!targetCode) return false;
      const requestedMap = invite?.mapId || null;
      if (requestedMap) {
        setSelectedMap(requestedMap);
      }
      setExpiredInviteMap(null);
      setInviteToast(`Joining room ${String(targetCode).toUpperCase()}...`);
      try {
        await multiplayerClient.leave(false);
        const room = await multiplayerClient.joinByCode(targetCode, {
          username: loadedProfile.username,
          characterId: loadedProfile.selectedCharacter,
          colorTheme: resolveProfileColorTheme(loadedProfile),
          skinId: loadedProfile.selectedSkin,
          shopUpgrades: loadedProfile.shopUpgrades,
          deathMessage: loadedProfile.deathMessage,
          publicKillAnnounce: loadedProfile.publicKillAnnounce,
          accountLevel: Math.max(
            1,
            Math.floor(Number(loadedProfile.accountLevel || 1)),
            computeLevelState(loadedProfile.xp || 0).level,
            accountLevelRef.current || 1
          ),
          mapId: requestedMap || loadedProfile.selectedMap || 'deep_moss',
        });
        if (!room) {
          clearBrowserRoomUrl();
          setExpiredInviteMap(requestedMap || loadedProfile.selectedMap || 'deep_moss');
          setInviteToast(multiplayerClient.lastError || 'Room is full or expired. Create a new room on this arena!');
          return false;
        }
        localSimRef.current = null;
        boostRef.current = false;
        matchEndedRef.current = false;
        sceneRef.current?.resetControls?.();
        cancelRespawnCountdown();
        clearDeathDelay();
        setMatchDeathCount(0);
        setDeathData(null);
        setPaused(false);
        setKillFeed([]);
        setActiveModal(null);
        setIsMultiplayer(true);
        const resolvedMap = room.state?.mapId || requestedMap || pickRandomMapId();
        setSelectedMap(resolvedMap);
        setScreen('playing');
        setInviteToast('');
        setExpiredInviteMap(null);
        syncRoomUrl();
        return true;
      } catch (err) {
        clearBrowserRoomUrl();
        setExpiredInviteMap(requestedMap || loadedProfile.selectedMap || 'deep_moss');
        setInviteToast(multiplayerClient.lastError || err?.message || 'Room is full or expired. Create a new room on this arena!');
        return false;
      }
    },
    [syncRoomUrl, cancelRespawnCountdown, clearDeathDelay]
  );

  // Init Profile, Boot Loader progress, ?room=&map= Auto-Join, and Firebase Auth Sync
  useEffect(() => {
    let mounted = true;
    window.__bfBootLoader?.setProgress?.(68, 'Loading player profile...');
    const bootSafetyTimer = setTimeout(() => {
      window.__bfBootLoader?.finish?.();
    }, 15000);

    (async () => {
      const [loaded] = await Promise.all([loadPlayerProfile(), soundEngine.restoreCustomMusic()]);
      if (!mounted) return;
      const invite = parseInviteFromLocation();
      const initialMap = invite?.mapId || loaded.selectedMap || 'deep_moss';
      const initialProfile = invite?.mapId ? { ...loaded, selectedMap: invite.mapId } : loaded;
      setProfile(initialProfile);
      profileRef.current = initialProfile;
      setNameInput(initialProfile.username);
      setSelectedMap(initialMap);
      soundEngine.applySettings(initialProfile.settings);
      window.__bfBootLoader?.setProgress?.(78, 'Preparing arena assets...');

      renderAndCacheCustomFaceDataUrl(initialProfile.customFace).then((url) => {
        if (!mounted) return;
        setCustomFacePreview(url);
        demoSceneRef.current?.setCustomFaceTexture?.(url, Boolean(initialProfile.customFace?.enabled));
      });

      if (invite?.roomCode) {
        window.__bfBootLoader?.setProgress?.(88, `Joining room ${invite.roomCode}...`);
        await joinFriendInvite(invite, initialProfile);
      }
    })();

    const unsubFirebaseAuth = initFirebaseAuthSession({
      onUserChanged: (user) => {
        if (!mounted) return;
        syncWithAuthenticatedUser(user);
      },
      onAuthError: (msg) => {
        if (!mounted || !msg) return;
        setInviteToast(msg);
      },
    });

    const unlockAudio = () => {
      soundEngine.unlock();
      if (screen === 'menu') soundEngine.setMusicTrack('lobby');
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    return () => {
      mounted = false;
      clearTimeout(bootSafetyTimer);
      unsubFirebaseAuth?.();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [joinFriendInvite, syncWithAuthenticatedUser]);

  // Sync lobby / battle music & lively match-entry cartoon phase banner
  useEffect(() => {
    if (screen === 'menu') {
      soundEngine.setMusicTrack('lobby');
      setEntryPhaseBanner(null);
    } else if (screen === 'playing') {
      const track = selectedMap === 'dark' || selectedMap === 'dungeon' ? 'dark' : 'battle';
      soundEngine.setMusicTrack(track);
      setEntryPhaseBanner({
        key: `${Date.now()}`,
        title: 'BLADES READY!',
        sub: 'FIGHT!',
      });
      const t = setTimeout(() => setEntryPhaseBanner(null), 1450);
      return () => clearTimeout(t);
    }
  }, [screen, selectedMap]);

  const handleKillFeed = useCallback((kf) => {
    const id = `${Date.now()}_${Math.random()}`;
    setKillFeed((prev) => [{ ...kf, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setKillFeed((prev) => prev.filter((item) => item.id !== id));
    }, 1000);
  }, []);

  const handleKillConfirm = useCallback((kc) => {
    if (killConfirmTimerRef.current) clearTimeout(killConfirmTimerRef.current);
    setKillConfirm({ ...kc, key: `${Date.now()}_${Math.random()}` });
    killConfirmTimerRef.current = setTimeout(() => {
      killConfirmTimerRef.current = null;
      setKillConfirm(null);
    }, 1000);
  }, []);

  const handleBanner = useCallback((text) => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setBanner(text);
    bannerTimerRef.current = setTimeout(() => {
      bannerTimerRef.current = null;
      setBanner('');
    }, 2400);
  }, []);

  const applyProgressionOutcome = useCallback(
    (result, defaultBanner = '') => {
      if (!result?.ok) {
        if (result?.error) handleBanner(result.error);
        return false;
      }
      const next = result.profile;
      profileRef.current = next;
      setProfile(next);
      setNameInput(next.username);
      if (result.leveledUp) {
        soundEngine.play('levelUp');
        handleBanner(`LEVEL UP! Lv.${result.newLevel} Reached!`);
      } else if (defaultBanner) {
        handleBanner(defaultBanner);
      }
      return true;
    },
    [handleBanner]
  );

  const submitMatchStats = useCallback(
    async (summary, { isVictory = false } = {}) => {
      const res = await executeVerifiedMatchSubmission({
        profile: profileRef.current,
        summary,
        isVictory,
      });
      if (res?.ok) {
        applyProgressionOutcome(res);
        recordLeaderboardResult({
          uid: res.profile.uid,
          name: res.profile.username,
          score: summary.score || 0,
          survivalTime: summary.survivalTime || 0,
          kills: summary.kills || 0,
          bossKills: summary.bossKills || 0,
          xp: res.profile.xp,
          accountLevel: res.profile.accountLevel,
          collectionValue: res.profile.collectionValue,
          isCurrentUser: true,
        });
      }
    },
    [applyProgressionOutcome]
  );

  const handleMatchEnded = useCallback(
    (payload) => {
      matchEndedRef.current = true;
      boostRef.current = false;
      sceneRef.current?.resetControls?.();
      if (localSimRef.current) {
        localSimRef.current.paused = true;
      }
      soundEngine.play('victory');
      cancelRespawnCountdown();
      clearDeathDelay();
      const isVictory = Boolean(payload?.isVictory);
      const winnerName = payload?.winnerName || 'Blade Champion';
      const scoreVal = payload?.score ?? 0;
      const killsVal = payload?.kills ?? 0;
      const coinsVal = payload?.coins ?? 0;
      const survVal = payload?.survivalTime ?? payload?.matchTime ?? 300;

      setDeathData({
        isMatchEnd: true,
        isVictory,
        winnerName,
        winnerCharacterId: payload?.winnerCharacterId || 'crimson_knight',
        killerName: winnerName,
        killerCharacterId: payload?.winnerCharacterId || 'crimson_knight',
        deathMessage: isVictory ? 'You are the #1 Arena Champion!' : `${winnerName} claimed #1 Victory!`,
        score: scoreVal,
        survivalTime: survVal,
        kills: killsVal,
        coins: coinsVal,
        standings: Array.isArray(payload?.standings) ? payload.standings : [],
        canRespawn: false,
      });

      void submitMatchStats(
        {
          score: scoreVal,
          survivalTime: survVal,
          kills: killsVal,
          bossKills: payload?.bossKills || 0,
          pvpKills: payload?.pvpKills || 0,
          coinsEarned: isVictory ? Math.max(40, coinsVal + 50) : Math.max(10, coinsVal),
          xpEarned: isVictory ? Math.max(60, Math.floor(scoreVal / 8)) : Math.max(20, Math.floor(scoreVal / 10)),
        },
        { isVictory }
      );
    },
    [cancelRespawnCountdown, clearDeathDelay, submitMatchStats]
  );

  // Subtle zone shrink (3:00) & final 30s announcements
  useEffect(() => {
    if (screen !== 'playing' || hud?.remainingTime == null) {
      announcedPhaseRef.current = 'safe';
      return;
    }
    const rem = hud.remainingTime;
    if (rem <= FINAL_SHOWDOWN_REMAINING_SECONDS && announcedPhaseRef.current !== 'final') {
      announcedPhaseRef.current = 'final';
      handleBanner('FINAL 30s · Only 1 Survivor Wins!');
    } else if (rem <= ZONE_SHRINK_AT_REMAINING_SECONDS && rem > FINAL_SHOWDOWN_REMAINING_SECONDS && announcedPhaseRef.current === 'safe') {
      announcedPhaseRef.current = 'shrinking';
      handleBanner('Zone Shrinking Started! Move Inside!');
    }
  }, [screen, hud?.remainingTime, handleBanner]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (killConfirmTimerRef.current) clearTimeout(killConfirmTimerRef.current);
      if (deathRevealTimerRef.current) clearTimeout(deathRevealTimerRef.current);
      respawnSeqRef.current += 1;
    };
  }, []);

  // Subscribe to Colyseus v0.18 room events
  useEffect(() => {
    const unsubState = multiplayerClient.on('state', (st) => {
      if (st.mapId) {
        setSelectedMap((prev) => (prev !== st.mapId ? st.mapId : prev));
      }
      const localSid = multiplayerClient.room?.sessionId;
      const netLocal = localSid ? st.players?.get?.(localSid) : null;
      if (netLocal && accountLevelRef.current > (netLocal.accountLevel || 1)) {
        multiplayerClient.updateAccountLevel?.(accountLevelRef.current);
      }
      syncRoomUrl();
      if (st.phase === 'playing') {
        setScreen((prev) => (prev === 'playing' ? prev : 'playing'));
      }
    });

    const unsubLevel = multiplayerClient.on('level_up', (payload) => {
      soundEngine.play('levelUp');
      if (payload?.level) handleBanner(`LEVEL ${payload.level}! +1 Blade & Power Surge`);
    });

    const unsubKilled = multiplayerClient.on('player_killed', (payload) => {
      soundEngine.play('playerDeath');
      triggerDelayedGameOver(payload, { isLocal: false });

      void submitMatchStats({
        score: payload.score,
        survivalTime: payload.survivalTime,
        kills: payload.kills,
        bossKills: payload.bossKills,
        pvpKills: payload.pvpKills,
        coinsEarned: Math.max(10, (payload.coins || 0) + Math.floor((payload.score || 0) / 40)),
        xpEarned: Math.max(20, Math.floor((payload.score || 0) / 10)),
      });
    });

    const unsubLeave = multiplayerClient.on('leave', () => {
      // Room connection closed
    });

    const unsubMatchEnded = multiplayerClient.on('match_ended', (payload) => {
      const latestHud = hudRef.current;
      handleMatchEnded({
        ...payload,
        score: payload?.score ?? latestHud?.score ?? 0,
        kills: payload?.kills ?? latestHud?.kills ?? 0,
        coins: payload?.coins ?? latestHud?.coins ?? 0,
      });
    });

    return () => {
      unsubState?.();
      unsubLevel?.();
      unsubKilled?.();
      unsubMatchEnded?.();
      unsubLeave?.();
    };
  }, [submitMatchStats, handleBanner, triggerDelayedGameOver, clearDeathDelay, handleMatchEnded, syncRoomUrl]);

  const getJoinOptions = (mapId, overrideName) => ({
    username: overrideName || profile.username,
    characterId: profile.selectedCharacter,
    colorTheme: activeColorTheme,
    skinId: profile.selectedSkin,
    shopUpgrades: profile.shopUpgrades,
    deathMessage: profile.deathMessage,
    publicKillAnnounce: profile.publicKillAnnounce,
    accountLevel: Math.max(
      1,
      Math.floor(Number(profileRef.current.accountLevel || 1)),
      computeLevelState(profileRef.current.xp || 0).level
    ),
    mode: 'battle_arena',
    mapId,
  });

  // Offline Solo simulation (runs locally at 60fps with zero server/network overhead)
  const startLocalOnlineFallback = useCallback(
    (mapId, overrideName) => {
      multiplayerClient.leave(true);
      boostRef.current = false;
      matchEndedRef.current = false;
      sceneRef.current?.resetControls?.();
      setIsMultiplayer(false);
      cancelRespawnCountdown();
      clearDeathDelay();
      setDeathData(null);
      setPaused(false);
      setKillFeed([]);
      setKillConfirm(null);
      setMatchDeathCount(0);

      localSimRef.current = new LocalSimulation({
        mode: 'solo',
        mapId,
        username: overrideName || profile.username,
        characterId: profile.selectedCharacter,
        colorTheme: activeColorTheme,
        skinId: profile.selectedSkin,
        shopUpgrades: profile.shopUpgrades,
        deathMessage: profile.deathMessage,
        publicKillAnnounce: profile.publicKillAnnounce,
        accountLevel: Math.max(
          1,
          Math.floor(Number(profileRef.current.accountLevel || 1)),
          computeLevelState(profileRef.current.xp || 0).level
        ),
        onFx: (batch) => sceneRef.current?.handleFxBatch(batch),
        onLevelUp: (payload) => {
          soundEngine.play('levelUp');
          if (payload?.level) handleBanner(`LEVEL ${payload.level}! +1 Blade & Power Surge`);
        },
        onKilled: (payload) => {
          soundEngine.play('playerDeath');
          triggerDelayedGameOver(payload, { isLocal: true });

          const pSnap = localSimRef.current?.players?.get(localSimRef.current.localId);
          void submitMatchStats({
            score: payload.score,
            survivalTime: payload.survivalTime,
            kills: payload.kills,
            bossKills: payload.bossKills,
            pvpKills: payload.pvpKills,
            maxBlades: pSnap?.swordCount || 2,
            coinsEarned: Math.max(12, (payload.coins || 0) + Math.floor((payload.score || 0) / 35)),
            xpEarned: Math.max(20, Math.floor((payload.score || 0) / 10)),
          });
        },
        onMatchEnded: (payload) => {
          handleMatchEnded(payload);
        },
      });

      announcedPhaseRef.current = 'safe';
      setActiveModal(null);
      setScreen('playing');
    },
    [profile, activeColorTheme, handleBanner, submitMatchStats, cancelRespawnCountdown, clearDeathDelay, triggerDelayedGameOver, handleMatchEnded]
  );

  // Instant Offline Solo Play (never forces a multiplayer server room unless user creates/joins one)
  const handlePlaySolo = () => {
    if (joiningOnline) return;
    enterMobileFullscreenOnPlay();
    soundEngine.unlock();
    soundEngine.play('roomJoin');
    cancelRespawnCountdown();
    const playerName = commitPlayerName(nameInput);
    const chosenMap = profileRef.current.selectedMap || selectedMap || 'deep_moss';
    setSelectedMap(chosenMap);
    startLocalOnlineFallback(chosenMap, playerName);
  };

  // Explicit Online Play (used only when rejoining/entering online multiplayer rooms)
  const handlePlayOnline = async () => {
    if (joiningOnline) return;
    enterMobileFullscreenOnPlay();
    soundEngine.unlock();
    soundEngine.play('roomJoin');
    cancelRespawnCountdown();
    setLoadingProgress(0);
    setCountdownLabel(null);
    setLoadingStage('Finding Match...');
    setJoiningOnline(true);

    const startedAt = performance.now();
    const progressTimer = setInterval(() => {
      const elapsed = performance.now() - startedAt;
      const pct = Math.min(92, Math.round((elapsed / 700) * 92));
      setLoadingProgress((prev) => (pct > prev ? pct : prev));
      if (elapsed > 250) {
        setLoadingStage('Matching Rivals...');
      }
    }, 35);

    const playerName = commitPlayerName(nameInput);
    const chosenMap = profileRef.current.selectedMap || selectedMap || 'deep_moss';
    setSelectedMap(chosenMap);

    let joinedRoom = null;
    try {
      await multiplayerClient.leave();
      joinedRoom = await multiplayerClient.playOnline(getJoinOptions(chosenMap, playerName));
    } catch {
      joinedRoom = null;
    }

    clearInterval(progressTimer);
    setLoadingProgress(100);
    setLoadingStage('Match Ready!');
    await new Promise((resolve) => setTimeout(resolve, 180));

    // Playful 3 -> 2 -> 1 -> GO! countdown before dropping into the arena
    const steps = [
      { label: '3', stage: 'Starting in 3...', ms: 340, sfx: 'countdown' },
      { label: '2', stage: 'Starting in 2...', ms: 340, sfx: 'countdown' },
      { label: '1', stage: 'Starting in 1...', ms: 340, sfx: 'countdown' },
      { label: 'GO!', stage: 'GO! Battle Ready!', ms: 260, sfx: 'levelUp' },
    ];
    for (const step of steps) {
      setCountdownLabel(step.label);
      setLoadingStage(step.stage);
      soundEngine.play(step.sfx);
      await new Promise((resolve) => setTimeout(resolve, step.ms));
    }

    setCountdownLabel(null);

    if (joinedRoom) {
      localSimRef.current = null;
      boostRef.current = false;
      matchEndedRef.current = false;
      sceneRef.current?.resetControls?.();
      clearDeathDelay();
      setIsMultiplayer(true);
      setSelectedMap(joinedRoom.state?.mapId || chosenMap);
      setDeathData(null);
      setPaused(false);
      setKillFeed([]);
      setKillConfirm(null);
      setMatchDeathCount(0);
      setActiveModal(null);
      setScreen('playing');
      syncRoomUrl();
      setJoiningOnline(false);
      return;
    }

    setJoiningOnline(false);
    startLocalOnlineFallback(chosenMap, playerName);
  };

  // Direct bonus reward claim (no external ad SDK required)
  const triggerRewardedAd = (_label, onSuccess, successBanner = 'Reward Claimed!') => {
    setAdNotice('');
    Promise.resolve(onSuccess?.()).then(() => {
      if (successBanner) handleBanner(successBanner);
    });
  };

  const handleTogglePause = useCallback(() => {
    soundEngine.play('click');
    boostRef.current = false;
    sceneRef.current?.resetControls?.();
    setPaused((prev) => {
      const next = !prev;
      if (localSimRef.current) localSimRef.current.paused = next;
      return next;
    });
  }, []);

  const handleSceneReady = useCallback((scene) => {
    sceneRef.current = scene;
  }, []);

  const handleDemoSceneReady = useCallback((scene) => {
    demoSceneRef.current = scene;
  }, []);

  const handleBoostChange = useCallback((active) => {
    boostRef.current = Boolean(active);
  }, []);

  const handleChoosePerk = useCallback((perkId) => {
    if (!perkId) return;
    if (localSimRef.current) {
      localSimRef.current.choosePerk?.(perkId);
    } else if (multiplayerClient.room) {
      multiplayerClient.choosePerk?.(perkId);
    }
  }, []);

  const handleTriggerDash = useCallback(() => {
    if (localSimRef.current) {
      localSimRef.current.triggerDash?.();
    } else if (multiplayerClient.room) {
      multiplayerClient.triggerDash?.();
    }
  }, []);

  // 1 / 2 / 3 instant keyboard shortcuts when a Mid-Run Perk choice tray is active
  useEffect(() => {
    const choices = screen === 'playing' && !paused && !deathData ? hud?.pendingPerkOffer?.choices : null;
    if (!Array.isArray(choices) || choices.length === 0) return undefined;
    const onKeyDown = (ev) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const idx = ev.code === 'Digit1' ? 0 : ev.code === 'Digit2' ? 1 : ev.code === 'Digit3' ? 2 : -1;
      if (idx >= 0 && choices[idx]?.id) {
        ev.preventDefault();
        handleChoosePerk(choices[idx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, paused, deathData, hud?.pendingPerkOffer, handleChoosePerk]);

  const finishLeaveToMenu = async () => {
    const curHud = hudRef.current;
    if (curHud && ((curHud.score || 0) > 0 || (curHud.kills || 0) > 0 || (curHud.matchTime || 0) > 0)) {
      await submitMatchStats({
        score: curHud.score || 0,
        survivalTime: curHud.matchTime || 0,
        kills: curHud.kills || 0,
        bossKills: curHud.bossKills || 0,
        pvpKills: curHud.pvpKills || 0,
        coinsEarned: Math.max(0, curHud.coins || 0),
        xpEarned: Math.max(0, Math.floor((curHud.score || 0) / 12)),
      });
    }
    boostRef.current = false;
    matchEndedRef.current = false;
    sceneRef.current?.resetControls?.();
    cancelRespawnCountdown();
    clearDeathDelay();
    localSimRef.current = null;
    await multiplayerClient.leave(true);
    setDeathData(null);
    setPaused(false);
    setKillConfirm(null);
    setAdNotice('');
    setMatchDeathCount(0);
    setScreen('menu');
  };

  const handleLeaveMatch = async () => {
    soundEngine.play('click');
    await finishLeaveToMenu();
  };

  const handleCreateFriendRoom = async (mapChoice) => {
    enterMobileFullscreenOnPlay();
    soundEngine.unlock();
    soundEngine.play('roomJoin');
    const playerName = commitPlayerName(nameInput);
    const chosenMap = mapChoice || pickRandomMapId();
    try {
      await multiplayerClient.leave();
      const room = await multiplayerClient.createPrivateRoom(getJoinOptions(chosenMap, playerName));
      if (!room) return false;
      localSimRef.current = null;
      boostRef.current = false;
      matchEndedRef.current = false;
      sceneRef.current?.resetControls?.();
      cancelRespawnCountdown();
      clearDeathDelay();
      setIsMultiplayer(true);
      setSelectedMap(room.state?.mapId || chosenMap);
      setDeathData(null);
      setPaused(false);
      setKillFeed([]);
      setKillConfirm(null);
      setMatchDeathCount(0);
      setActiveModal('room');
      setScreen('playing');
      setExpiredInviteMap(null);
      setInviteToast('');
      syncRoomUrl();
      const code = room.state?.roomCode || room.roomId;
      handleBanner(`Room ${code} Ready — Copy Link to Invite Friends!`);
      return true;
    } catch {
      return false;
    }
  };

  const handleJoinFriendCode = async (rawCode) => {
    enterMobileFullscreenOnPlay();
    soundEngine.unlock();
    soundEngine.play('roomJoin');
    const playerName = commitPlayerName(nameInput);
    const parsed = parseInviteInput(rawCode);
    const ok = await joinFriendInvite(
      {
        roomCode: parsed.roomCode || rawCode,
        roomId: parsed.roomCode || rawCode,
        mapId: parsed.mapId,
      },
      { ...profileRef.current, username: playerName }
    );
    if (ok) {
      setActiveModal(null);
    }
    return ok;
  };

  const handleJoinOpenRoom = async (roomId) => {
    enterMobileFullscreenOnPlay();
    soundEngine.unlock();
    soundEngine.play('roomJoin');
    const playerName = commitPlayerName(nameInput);
    const ok = await joinFriendInvite(
      { roomId },
      { ...profileRef.current, username: playerName }
    );
    if (ok) {
      setActiveModal(null);
    }
    return ok;
  };

  const handleCopyInvite = async () => {
    soundEngine.play('click');
    const share = multiplayerClient.getRoomShareInfo();
    const res = await shareOrCopyInviteLink({
      roomCode: share?.roomCode || share?.roomId,
      mapId: share?.mapId || selectedMap,
    });
    if (res.shared) {
      handleBanner(`Shared Room ${share?.roomCode || ''} Invite!`);
    } else if (res.copied) {
      handleBanner(share?.roomCode ? `Invite Link Copied! Room ${share.roomCode}` : 'Share Link Copied!');
    } else {
      handleBanner(share?.roomCode ? `Room Code: ${share.roomCode}` : res.url);
    }
  };

  const handleShareGame = async () => {
    soundEngine.play('click');
    const share = screen === 'playing' && isMultiplayer ? multiplayerClient.getRoomShareInfo() : null;
    const res = await shareOrCopyInviteLink({
      roomCode: share?.roomCode || share?.roomId,
      mapId: share?.mapId || selectedMap,
      title: 'Blade Fight.io — Endless Survival',
    });
    if (res.shared) {
      handleBanner('Shared Blade Fight link!');
    } else if (res.copied) {
      handleBanner(`Link Copied: ${res.url || SHARE_BASE_URL}`);
    } else {
      handleBanner(res.url || SHARE_BASE_URL);
    }
    return res;
  };

  const executeAutoRespawn = useCallback(async () => {
    // Never auto-respawn or auto-open a new game once the Arena Winner Panel has been triggered
    if (matchEndedRef.current || localSimRef.current?.phase === 'ended') {
      return;
    }
    enterMobileFullscreenOnPlay();
    boostRef.current = false;
    sceneRef.current?.resetControls?.();
    clearDeathDelay();
    setDeathData(null);
    setAdNotice('');
    setRespawnCountdown(null);
    soundEngine.play('levelUp');

    if (isMultiplayer) {
      if (multiplayerClient.room) {
        multiplayerClient.respawn();
        return;
      }
      const reconnected = await multiplayerClient.tryReconnect();
      if (reconnected) {
        multiplayerClient.respawn();
        return;
      }
    }
    if (localSimRef.current) {
      localSimRef.current.respawnLocal();
      localSimRef.current.paused = false;
      return;
    }
    const randomMap = pickRandomMapId();
    setSelectedMap(randomMap);
    startLocalOnlineFallback(randomMap);
  }, [clearDeathDelay, isMultiplayer, startLocalOnlineFallback]);

  const handleDeathOptionalAd = () => {
    soundEngine.play('click');
    triggerRewardedAd(
      '+250 Bonus Coins',
      async () => {
        const res = await executeVerifiedRewardClaim({
          profile: profileRef.current,
          rewardType: 'ad_coins_250',
        });
        if (applyProgressionOutcome(res, '+250 Bonus Coins!')) {
          soundEngine.play('coin');
        }
        await executeAutoRespawn();
      },
      '+250 Coins Added!'
    );
  };

  // Gamepad connection status + full controller support across Menu, In-Game Perks/Pause, and Death Screen
  const gpStateRef = useRef({});
  gpStateRef.current = {
    screen,
    paused,
    deathData,
    activeModal,
    joiningOnline,
    isMultiplayer,
    pendingPerkOffer: hud?.pendingPerkOffer || null,
    handlePlaySolo,
    handlePlayOnline,
    handleTogglePause,
    handleChoosePerk,
    executeAutoRespawn,
    handleLeaveMatch,
  };

  useEffect(() => {
    let firstSync = true;
    const unsub = gamepadManager.subscribe(({ connected }) => {
      setGamepadConnected(connected);
      if (!firstSync && connected) {
        handleBanner('Controller Connected!');
      }
      firstSync = false;
    });

    let rafId = 0;
    const tickGamepadUi = () => {
      const gp = gamepadManager.read('ui');
      const st = gpStateRef.current;

      if (gp.connected) {
        if (gp.anyActivity) {
          soundEngine.unlock();
        }
        // 1. Death / Match End screen: A / Start = Instant Respawn or New Match, B = Leave Arena
        if (st.deathData) {
          if (gp.confirmPressed) {
            if (st.deathData.isMatchEnd || st.deathData.canRespawn === false) {
              if (st.isMultiplayer) st.handlePlayOnline?.();
              else st.handlePlaySolo?.();
            } else {
              st.executeAutoRespawn?.();
            }
          } else if (gp.cancelPressed) {
            st.handleLeaveMatch?.();
          }
        } else if (st.screen === 'playing') {
          const inputFocused =
            document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA';
          // 2. Pause / Resume with Start (or B/A while paused, ignoring while typing name)
          if (!inputFocused && (gp.pausePressed || (st.paused && (gp.cancelPressed || gp.confirmPressed)))) {
            st.handleTogglePause?.();
          } else if (!st.paused && st.pendingPerkOffer?.choices?.length) {
            // 3. Mid-Run Perk Quick-Pick with D-Pad Left / Up / Right
            const choices = st.pendingPerkOffer.choices;
            if (gp.perkLeftPressed && choices[0]?.id) {
              st.handleChoosePerk?.(choices[0].id);
            } else if (gp.perkUpPressed && choices[1]?.id) {
              st.handleChoosePerk?.(choices[1].id);
            } else if (gp.perkRightPressed && choices[2]?.id) {
              st.handleChoosePerk?.(choices[2].id);
            }
          }
        } else if (st.screen === 'menu' && !st.activeModal && !st.joiningOnline) {
          // 4. Main Menu: Press A / Start to jump straight into Solo PLAY!
          if (gp.confirmPressed) {
            st.handlePlaySolo?.();
          }
        } else if (st.activeModal && gp.cancelPressed) {
          setActiveModal(null);
        }
      }
      rafId = requestAnimationFrame(tickGamepadUi);
    };
    rafId = requestAnimationFrame(tickGamepadUi);

    return () => {
      unsub?.();
      cancelAnimationFrame(rafId);
    };
  }, [handleBanner]);

  const isMuted = !profile.settings.musicEnabled && !profile.settings.sfxEnabled;

  return (
    <div className="relative w-full h-full bg-[#101826] text-[#FFFDF7] overflow-hidden select-none">
      {/* Main Menu with Live Interactive Arena Preview */}
      {screen === 'menu' && (
        <div className="relative w-full h-full overflow-hidden">
          {/* Live Phaser Game Running in Background */}
          <div className="fixed inset-0 z-0 isolate pointer-events-none">
            <GameCanvas
              key="menu_demo"
              mode="demo"
              mapId={activeMenuMapId}
              localSimRef={demoSimRef}
              colorThemeRef={colorThemeRef}
              accountLevelRef={accountLevelRef}
              customFaceEnabled={Boolean(profile.customFace?.enabled)}
              reducedParticles={profile.settings.reducedParticles}
              orientationPref="landscape"
              isDemo={true}
              onSceneReady={handleDemoSceneReady}
            />
            {/* Soft comic edge vignette keeping center live cartoon arena crisp */}
            <div className="pointer-events-none fixed inset-0 z-[1] bg-[radial-gradient(circle_at_50%_34%,rgba(16,24,38,0.01)_0%,rgba(16,24,38,0.22)_64%,rgba(9,13,22,0.82)_100%)]" />
          </div>

          {/* Dedicated Mobile Landscape Menu UI (Zero scrolling — PLAY! & all controls fit inside 100dvh) */}
          {(() => {
            const currentMap = ARENA_MAPS.find((m) => m.id === activeMenuMapId) || ARENA_MAPS[0];
            const currentSkin = SWORD_SKINS.find((s) => s.id === profile.selectedSkin) || SWORD_SKINS[0];
            const arenaPreviewUrl = getCartoonArenaPreviewUrl(currentMap.id);
            const swordPreviewUrl = getCartoonSwordPreviewUrl(currentSkin.id);
            const facePreviewUrl = getCharacterFacePreviewUrl(
              profile.selectedCharacter,
              customFacePreview,
              Boolean(profile.customFace?.enabled && customFacePreview)
            );
            const handleClaimAdCoins = () => {
              soundEngine.unlock();
              soundEngine.play('click');
              triggerRewardedAd(
                '+250 Free Coins',
                async () => {
                  const res = await executeVerifiedRewardClaim({
                    profile: profileRef.current,
                    rewardType: 'ad_coins_250',
                  });
                  if (applyProgressionOutcome(res, '+250 Coins & +15 XP!')) {
                    soundEngine.play('coin');
                  }
                },
                ''
              );
            };

            return (
              <>
                {/* MOBILE LANDSCAPE DEDICATED SHELL (max-height: 540px & landscape) */}
                <div className="hidden [@media(max-height:540px)_and_(orientation:landscape)]:flex relative z-20 isolate w-full h-[100dvh] overflow-hidden flex-col justify-between px-3 py-2 pointer-events-none">
                  {/* Compact Top Strip: Coins + Level | Compact Logo | Leaderboard + Audio */}
                  <div className="w-full flex items-center justify-between gap-2 shrink-0 pointer-events-auto">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CoinTreasuryBadge
                        coins={profile.coins}
                        size="sm"
                        showPlus
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.play('click');
                          setActiveModal('shop');
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.play('click');
                          setAuthModalError('');
                          setActiveModal('account');
                        }}
                        aria-label={`Player Level ${savedAccountLevel} Profile`}
                        className="cartoon-btn-sm h-8 px-2 rounded-xl bg-[#23304C] hover:bg-[#2F4168] text-[#FFFDF7] flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <span className="w-5 h-5 rounded-lg bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-2 border-[#101521] text-[#2E1900] font-mono-num text-[10px] font-black flex items-center justify-center shrink-0">
                          {savedAccountLevel}
                        </span>
                        <span className="text-[10px] font-black text-[#FFD426] font-mono-num">LV.{savedAccountLevel}</span>
                        {authUser && !authUser.isAnonymous && (
                          <User className="w-3.5 h-3.5 shrink-0 text-[#34D399]" />
                        )}
                      </button>
                      {(!authUser || authUser.isAnonymous) && (
                        <button
                          type="button"
                          onClick={handleDirectGoogleSignIn}
                          disabled={googleSignInBusy}
                          aria-label="Sign in with Google"
                          className="cartoon-btn-sm h-8 px-2 rounded-xl bg-[#FFFDF7] hover:bg-slate-100 text-[#101521] flex items-center gap-1 text-[10px] font-display font-bold cursor-pointer shrink-0 disabled:opacity-60"
                        >
                          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                          </svg>
                          <span>{googleSignInBusy ? '...' : 'Sign In'}</span>
                        </button>
                      )}
                    </div>

                    <div className="pointer-events-none shrink-0 scale-[0.72] origin-center -my-3">
                      <BladeFightLogo size="sm" />
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleShareGame}
                        aria-label="Share Game Link"
                        title={`Share ${SHARE_BASE_URL}`}
                        className="cartoon-btn-sm w-8 h-8 rounded-xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] flex items-center justify-center cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.play('click');
                          setActiveModal('leaderboard');
                        }}
                        aria-label="Leaderboard"
                        className="cartoon-btn-sm w-8 h-8 rounded-xl bg-[#253352] hover:bg-[#31446D] text-[#FFD426] flex items-center justify-center cursor-pointer"
                      >
                        <Trophy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          const nextMute = profile.settings.musicEnabled || profile.settings.sfxEnabled;
                          updateProfile({
                            ...profile,
                            settings: { ...profile.settings, musicEnabled: !nextMute, sfxEnabled: !nextMute },
                          });
                        }}
                        aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                        className="cartoon-btn-sm w-8 h-8 rounded-xl bg-[#253352] hover:bg-[#31446D] text-[#FFFDF7] flex items-center justify-center cursor-pointer"
                      >
                        {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#FF8A1E]" />}
                      </button>
                    </div>
                  </div>

                  {/* Open Center Live Arena Preview + Toast */}
                  <div className="flex-1 min-h-[16px] flex items-center justify-center pointer-events-none">
                    {inviteToast && (
                      <div className="pointer-events-auto cartoon-card text-[11px] font-extrabold text-[#34D399] bg-[#143025] px-3 py-1.5 rounded-xl text-center flex items-center gap-2">
                        <span>{inviteToast}</span>
                        {expiredInviteMap && (
                          <button
                            type="button"
                            onClick={() => handleCreateFriendRoom(expiredInviteMap)}
                            className="cartoon-btn-sm px-2.5 py-0.5 rounded-lg bg-[#34D399] text-[#052014] text-[10px] font-black cursor-pointer"
                          >
                            New Room
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom 2-Column Mobile Landscape Arcade Dock (Everything Above the Fold!) */}
                  <div className="cartoon-panel w-full max-w-3xl mx-auto rounded-2xl p-2 grid grid-cols-[1fr_1.35fr] gap-2 items-stretch shrink-0 pointer-events-auto">
                    {/* Left Column: Face / Arena / Sword + Compact Bonus Coins */}
                    <div className="flex flex-col justify-between gap-1.5">
                      <div className="grid grid-cols-3 gap-1.5 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setActiveModal('face');
                          }}
                          className="cartoon-card hover:bg-[#2F4168] rounded-xl py-1 px-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                        >
                          <span className="w-8 h-8 rounded-xl overflow-hidden border-2 border-[#101521] bg-[#141C2E] flex items-center justify-center p-0.5 shrink-0">
                            {facePreviewUrl ? (
                              <img src={facePreviewUrl} alt="" className="w-full h-full object-contain" />
                            ) : (
                              <Smile className="w-4 h-4 text-[#FFD426]" />
                            )}
                          </span>
                          <span className="text-[10px] font-bold text-[#FFFDF7] leading-none">Face</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setActiveModal('arenas');
                          }}
                          className="cartoon-card hover:bg-[#2F4168] rounded-xl py-1 px-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                        >
                          <span
                            className="relative w-8 h-8 rounded-xl overflow-hidden border-2 border-[#101521] bg-[#141C2E] flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: currentMap.bgPrimary,
                              backgroundImage: arenaPreviewUrl ? `url('${arenaPreviewUrl}')` : undefined,
                              backgroundSize: '36px 36px',
                            }}
                          >
                            <MapIcon className="relative w-3.5 h-3.5 text-[#FFFDF7] drop-shadow-[0_1px_0_#101521]" />
                          </span>
                          <span className="text-[10px] font-bold text-[#FFFDF7] leading-none">Arena</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setActiveModal('armory');
                          }}
                          className="cartoon-card hover:bg-[#2F4168] rounded-xl py-1 px-1 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                        >
                          <span className="w-8 h-8 rounded-xl overflow-hidden border-2 border-[#101521] bg-[#141C2E] flex items-center justify-center p-0.5 shrink-0">
                            {swordPreviewUrl ? (
                              <img src={swordPreviewUrl} alt="" className="h-6 w-4 object-contain" />
                            ) : (
                              <Swords className="w-4 h-4 text-[#FFD426]" />
                            )}
                          </span>
                          <span className="text-[10px] font-bold text-[#FFFDF7] leading-none">Sword</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleClaimAdCoins}
                        className="cartoon-btn-sm w-full h-9 px-2 rounded-xl bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B] text-[#2E1900] font-display text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <WatchAdIcon className="w-4 h-4 shrink-0" />
                        <GoldCoinIcon className="w-4 h-4 shrink-0" />
                        <span>+250 Free Coins</span>
                      </button>
                    </div>

                    {/* Right Column: Name + Prominent PLAY! Button + Friends / Join Code */}
                    <div className="flex flex-col justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          maxLength={16}
                          value={nameInput}
                          onChange={(e) => {
                            const val = e.target.value.slice(0, 16);
                            setNameInput(val);
                            if (val.trim().length > 0) {
                              const clean = sanitizeUsername(val);
                              const nextProfile = { ...profileRef.current, username: clean, customName: true };
                              profileRef.current = nextProfile;
                              setProfile(nextProfile);
                              savePlayerProfile(nextProfile);
                            }
                          }}
                          onBlur={() => commitPlayerName(nameInput)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                              handlePlaySolo();
                            }
                          }}
                          placeholder="Your Name"
                          className="cartoon-well flex-1 min-w-0 h-11 px-2.5 rounded-xl focus:border-[#FFD426] outline-none text-xs font-extrabold text-[#FFFDF7] text-center placeholder:text-slate-400"
                        />
                        <button
                          type="button"
                          onClick={handlePlaySolo}
                          disabled={joiningOnline}
                          className="cartoon-btn arcade-play-btn h-11 px-5 rounded-xl disabled:opacity-70 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Play className="relative z-10 w-4 h-4 fill-[#FEF08A] text-[#1A0B02] stroke-[2.2] drop-shadow-[0_1.5px_0_#090D16] shrink-0" />
                          <span className="relative z-10 arcade-play-text text-[17px] leading-none">
                            {joiningOnline ? '...' : 'PLAY!'}
                          </span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setRoomModalTab('create');
                            setActiveModal('room');
                          }}
                          className="cartoon-btn-sm arcade-room-btn h-9 px-1.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Users className="relative z-10 w-3.5 h-3.5 text-[#D1FAE5] drop-shadow-[0_1.5px_0_#05160E] shrink-0" />
                          <span className="relative z-10 arcade-room-text text-[10.5px] sm:text-[11px] leading-none">
                            Create Friend Room
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setRoomModalTab('join');
                            setActiveModal('room');
                          }}
                          className="cartoon-btn-sm h-9 px-1.5 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] font-display text-[11px] font-bold tracking-wide comic-stroke-sm flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <UserPlus className="w-3.5 h-3.5 shrink-0 text-[#E0F2FE]" />
                          <span>Join Code</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* PC / TABLET / PORTRAIT MENU SHELL (Original Layout Preserved) */}
                <div className="flex [@media(max-height:540px)_and_(orientation:landscape)]:hidden relative z-20 isolate w-full h-full overflow-y-auto overflow-x-hidden flex-col justify-between">
                  {/* Top Left Coins + Level Pill | Top Right Leaderboard, Account & Audio Controls */}
                  <div className="relative z-20 w-full flex items-center justify-between gap-2 px-3 sm:px-5 md:px-7 pt-2.5 sm:pt-3.5 [@media(max-height:680px)]:pt-2 shrink-0">
                    <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                      <CoinTreasuryBadge
                        coins={profile.coins}
                        size="sm"
                        showPlus
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.play('click');
                          setActiveModal('shop');
                        }}
                      />

                      {/* Dynamic Player Level & Account Sync Pill */}
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.play('click');
                          setAuthModalError('');
                          setActiveModal('account');
                        }}
                        title="Player Level, Account & Coin History"
                        aria-label={`Player Level ${savedAccountLevel} Profile`}
                        className="cartoon-btn-sm h-9 px-2.5 sm:px-3 rounded-2xl bg-[#23304C] hover:bg-[#2F4168] text-[#FFFDF7] flex items-center gap-2 cursor-pointer shrink-0"
                      >
                        <span className="w-6 h-6 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-2 border-[#101521] text-[#2E1900] font-mono-num text-[11px] font-black flex items-center justify-center shrink-0">
                          {savedAccountLevel}
                        </span>
                        <div className="hidden xs:flex sm:flex flex-col items-start min-w-[54px] sm:min-w-[74px]">
                          <div className="flex items-center justify-between w-full text-[10px] font-extrabold leading-none mb-1">
                            <span className="text-[#FFD426]">LV.{savedAccountLevel}</span>
                            <span className="text-slate-300 font-mono-num hidden sm:inline">
                              {levelState.progressPct}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#101521] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#34D399] to-[#FFD426] transition-all"
                              style={{ width: `${Math.max(8, levelState.progressPct)}%` }}
                            />
                          </div>
                        </div>
                        {authUser && !authUser.isAnonymous && (
                          <User className="w-4 h-4 shrink-0 text-[#34D399]" />
                        )}
                      </button>
                      {(!authUser || authUser.isAnonymous) && (
                        <button
                          type="button"
                          onClick={handleDirectGoogleSignIn}
                          disabled={googleSignInBusy}
                          title="Sign in directly with Google"
                          aria-label="Sign in with Google"
                          className="cartoon-btn-sm h-9 px-2.5 sm:px-3 rounded-2xl bg-[#FFFDF7] hover:bg-slate-100 text-[#101521] flex items-center gap-1.5 text-xs font-display font-bold cursor-pointer shrink-0 disabled:opacity-60"
                        >
                          <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                          </svg>
                          <span className="whitespace-nowrap">{googleSignInBusy ? 'Signing In...' : 'Sign In'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleShareGame}
                        aria-label="Share Game Link"
                        title={`Share ${SHARE_BASE_URL}`}
                        className="cartoon-btn-sm h-9 sm:h-10 md:h-11 px-2.5 sm:px-3 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold cursor-pointer"
                      >
                        <Share2 className="w-4 h-4 shrink-0" />
                        <span className="hidden sm:inline">Share</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.play('click');
                          setActiveModal('leaderboard');
                        }}
                        aria-label="Leaderboard"
                        title="Leaderboard"
                        className="cartoon-btn-sm w-9 h-9 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-[#FFD426] flex items-center justify-center cursor-pointer"
                      >
                        <Trophy className="w-4 h-4 sm:w-5 sm:h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          const nextMute = profile.settings.musicEnabled || profile.settings.sfxEnabled;
                          updateProfile({
                            ...profile,
                            settings: { ...profile.settings, musicEnabled: !nextMute, sfxEnabled: !nextMute },
                          });
                        }}
                        aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                        title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                        className="cartoon-btn-sm w-9 h-9 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-[#FFFDF7] flex items-center justify-center cursor-pointer"
                      >
                        {isMuted ? <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400" /> : <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 text-[#FF8A1E]" />}
                      </button>
                    </div>
                  </div>

                  {/* Main Menu Overlay: Clean Logo at Top, Unobstructed Live Arena Center, Dock at Bottom */}
                  <main className="relative z-10 w-full flex-1 max-w-xl md:max-w-2xl mx-auto px-3 sm:px-5 pb-3 sm:pb-5 [@media(max-height:680px)]:pb-2.5 flex flex-col justify-between items-center text-center pointer-events-none">
                    <div className="w-full flex flex-col items-center pt-1.5 sm:pt-2.5 [@media(max-height:680px)]:pt-1 shrink-0">
                      <div className="animate-cartoon-title relative inline-flex items-center justify-center rounded-[1.5rem] sm:rounded-[2rem] border-[3px] border-[#101521] bg-gradient-to-b from-[#2F4473] via-[#223257] to-[#16213B] px-5 py-2 sm:px-8 sm:py-3 [@media(max-height:660px)]:px-4 [@media(max-height:660px)]:py-1.5 shadow-[inset_0_3px_0_rgba(255,255,255,0.28),inset_0_-4px_0_rgba(9,13,22,0.55),0_7px_0_#090D16,0_14px_28px_rgba(0,0,0,0.55)] ring-2 ring-inset ring-[#FFD426]/25">
                        <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 sm:inset-x-8 top-1 h-1.5 rounded-full bg-white/15" />
                        <span aria-hidden="true" className="pointer-events-none absolute inset-1 rounded-[1.25rem] sm:rounded-[1.75rem] bg-[radial-gradient(ellipse_at_center,rgba(255,142,43,0.18)_0%,transparent_72%)]" />
                        <span aria-hidden="true" className="pointer-events-none absolute -left-2 sm:-left-2.5 top-1/2 -translate-y-1/2 w-2.5 sm:w-3 h-6 sm:h-8 rounded-lg bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#EA580C] border-[2.5px] border-[#101521] shadow-[0_2px_0_#090D16]" />
                        <span aria-hidden="true" className="pointer-events-none absolute -right-2 sm:-right-2.5 top-1/2 -translate-y-1/2 w-2.5 sm:w-3 h-6 sm:h-8 rounded-lg bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#EA580C] border-[2.5px] border-[#101521] shadow-[0_2px_0_#090D16]" />
                        <span aria-hidden="true" className="pointer-events-none absolute top-1.5 left-2 sm:top-2 sm:left-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]" />
                        <span aria-hidden="true" className="pointer-events-none absolute top-1.5 right-2 sm:top-2 sm:right-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]" />
                        <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 left-2 sm:bottom-2 sm:left-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]" />
                        <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 right-2 sm:bottom-2 sm:right-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]" />
                        <div className="relative z-10">
                          <BladeFightLogo />
                        </div>
                      </div>
                    </div>

                    {/* Center Viewing Window: Unobstructed Live Preview Arena */}
                    <div className="flex-1 min-h-[20px] sm:min-h-[36px] [@media(min-height:760px)]:min-h-[84px] w-full pointer-events-none" aria-hidden="true" />

                    {/* Bottom Control Dock */}
                    <div className="cartoon-panel animate-cartoon-dock w-full max-w-md md:max-w-lg rounded-3xl p-2.5 sm:p-3.5 md:p-4 [@media(max-height:680px)]:p-2.5 space-y-2 sm:space-y-2.5 [@media(max-height:680px)]:space-y-1.5 shrink-0 pointer-events-auto">
                      {/* Visual Icon Selectors Row: Face, Arena, Sword */}
                      <div className="w-full grid grid-cols-3 gap-2 md:gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setActiveModal('face');
                          }}
                          title="Customize Face"
                          aria-label="Choose Face"
                          className="cartoon-card group hover:bg-[#2F4168] rounded-2xl py-2 md:py-2.5 [@media(max-height:680px)]:py-1.5 px-2 flex flex-col items-center justify-center gap-1 cursor-pointer transition min-w-0"
                        >
                          <span className="w-11 h-11 md:w-12 md:h-12 [@media(max-height:680px)]:w-9 [@media(max-height:680px)]:h-9 rounded-2xl overflow-hidden border-[2.5px] border-[#101521] bg-[#141C2E] flex items-center justify-center p-1 shadow-[0_2px_0_#0A0E17] group-hover:scale-105 transition-transform shrink-0">
                            {facePreviewUrl ? (
                              <img src={facePreviewUrl} alt="" className="w-full h-full object-contain" />
                            ) : (
                              <Smile className="w-6 h-6 [@media(max-height:680px)]:w-5 [@media(max-height:680px)]:h-5 text-[#FFD426]" />
                            )}
                          </span>
                          <span className="font-sans text-xs md:text-[13px] font-semibold text-[#FFFDF7] whitespace-nowrap leading-none">
                            Face
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setActiveModal('arenas');
                          }}
                          title="Arena"
                          aria-label="Choose Arena"
                          className="cartoon-card group hover:bg-[#2F4168] rounded-2xl py-2 md:py-2.5 [@media(max-height:680px)]:py-1.5 px-2 flex flex-col items-center justify-center gap-1 cursor-pointer transition min-w-0"
                        >
                          <span
                            className="relative w-11 h-11 md:w-12 md:h-12 [@media(max-height:680px)]:w-9 [@media(max-height:680px)]:h-9 rounded-2xl overflow-hidden border-[2.5px] border-[#101521] bg-[#141C2E] flex items-center justify-center shadow-[0_2px_0_#0A0E17] group-hover:scale-105 transition-transform shrink-0"
                            style={{
                              backgroundColor: currentMap.bgPrimary,
                              backgroundImage: arenaPreviewUrl ? `url('${arenaPreviewUrl}')` : undefined,
                              backgroundSize: '48px 48px',
                            }}
                          >
                            <MapIcon className="relative w-4 h-4 text-[#FFFDF7] drop-shadow-[0_2px_0_#101521]" />
                          </span>
                          <span className="font-sans text-xs md:text-[13px] font-semibold text-[#FFFDF7] whitespace-nowrap leading-none">
                            Arena
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setActiveModal('armory');
                          }}
                          title="Sword"
                          aria-label="Choose Sword"
                          className="cartoon-card group hover:bg-[#2F4168] rounded-2xl py-2 md:py-2.5 [@media(max-height:680px)]:py-1.5 px-2 flex flex-col items-center justify-center gap-1 cursor-pointer transition min-w-0"
                        >
                          <span className="w-11 h-11 md:w-12 md:h-12 [@media(max-height:680px)]:w-9 [@media(max-height:680px)]:h-9 rounded-2xl overflow-hidden border-[2.5px] border-[#101521] bg-[#141C2E] flex items-center justify-center p-1 shadow-[0_2px_0_#0A0E17] group-hover:scale-105 transition-transform shrink-0">
                            {swordPreviewUrl ? (
                              <img
                                src={swordPreviewUrl}
                                alt=""
                                className="h-9 [@media(max-height:680px)]:h-7 w-6 object-contain drop-shadow-[0_2px_0_rgba(16,21,33,0.9)]"
                              />
                            ) : (
                              <Swords className="w-5 h-5 text-[#FFD426]" />
                            )}
                          </span>
                          <span className="font-sans text-xs md:text-[13px] font-semibold text-[#FFFDF7] whitespace-nowrap leading-none">
                            Sword
                          </span>
                        </button>
                      </div>

                      {/* Name Input + Play Button Side-by-Side */}
                      <div className="w-full flex items-center gap-2 md:gap-2.5">
                        <input
                          type="text"
                          maxLength={16}
                          value={nameInput}
                          onChange={(e) => {
                            const val = e.target.value.slice(0, 16);
                            setNameInput(val);
                            if (val.trim().length > 0) {
                              const clean = sanitizeUsername(val);
                              const nextProfile = { ...profileRef.current, username: clean, customName: true };
                              profileRef.current = nextProfile;
                              setProfile(nextProfile);
                              savePlayerProfile(nextProfile);
                            }
                          }}
                          onBlur={() => commitPlayerName(nameInput)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                              handlePlaySolo();
                            }
                          }}
                          placeholder="Your Name"
                          className="cartoon-well flex-1 min-w-0 h-11 md:h-12 [@media(max-height:680px)]:h-10 px-3 rounded-2xl focus:border-[#FFD426] outline-none text-sm md:text-base font-extrabold text-[#FFFDF7] text-center placeholder:text-slate-400 transition"
                        />
                        <button
                          type="button"
                          onClick={handlePlaySolo}
                          disabled={joiningOnline}
                          className="cartoon-btn arcade-play-btn h-11 md:h-12 [@media(max-height:680px)]:h-10 px-6 md:px-7 rounded-2xl disabled:opacity-70 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Play className="relative z-10 w-4 h-4 md:w-5 md:h-5 fill-[#FEF08A] text-[#1A0B02] stroke-[2.2] drop-shadow-[0_1.5px_0_#090D16] shrink-0" />
                          <span className="relative z-10 arcade-play-text text-lg md:text-[21px] leading-none">
                            {joiningOnline ? '...' : 'PLAY!'}
                          </span>
                        </button>
                      </div>

                      {/* Create Friend Room & Join Actions */}
                      <div className="grid grid-cols-2 gap-2 w-full">
                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setRoomModalTab('create');
                            setActiveModal('room');
                          }}
                          className="cartoon-btn-sm arcade-room-btn h-10 md:h-11 [@media(max-height:680px)]:h-9 px-2 rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Users className="relative z-10 w-4 h-4 text-[#D1FAE5] drop-shadow-[0_1.5px_0_#05160E] shrink-0" />
                          <span className="relative z-10 arcade-room-text text-[11.5px] sm:text-[13px] leading-none">
                            Create Friend Room
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.play('click');
                            setRoomModalTab('join');
                            setActiveModal('room');
                          }}
                          className="cartoon-btn-sm h-10 md:h-11 [@media(max-height:680px)]:h-9 px-2 rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] font-display text-xs sm:text-[13px] font-bold tracking-wide comic-stroke-sm flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_2px_0_#0369a1]"
                        >
                          <UserPlus className="w-4 h-4 shrink-0 text-[#E0F2FE]" />
                          <span>Join with Code</span>
                        </button>
                      </div>

                      {/* Compact Audio Controls Row */}
                      <div className="w-full pt-1.5 [@media(max-height:680px)]:pt-1 border-t-2 border-[#101521]/70 [@media(max-height:580px)]:hidden">
                        <div className="grid grid-cols-3 gap-2.5 md:gap-3.5 text-[11px] md:text-xs font-bold">
                          <div>
                            <div className="text-slate-200 flex justify-between mb-0.5">
                              <span>Master</span>
                              <span className="font-mono-num text-[#FFD426]">{Math.round((profile.settings.masterVolume ?? 1.0) * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.05"
                              value={profile.settings.masterVolume ?? 1.0}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                const nextProfile = {
                                  ...profile,
                                  settings: { ...profile.settings, masterVolume: val },
                                };
                                updateProfile(nextProfile);
                                soundEngine.applySettings(nextProfile.settings);
                              }}
                              className="w-full accent-[#FF8A1E] cursor-pointer h-1.5"
                            />
                          </div>
                          <div>
                            <div className="text-slate-200 flex justify-between mb-0.5">
                              <span>Music</span>
                              <span className="font-mono-num text-[#FFD426]">{Math.round((profile.settings.musicVolume ?? 0.55) * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.05"
                              value={profile.settings.musicVolume ?? 0.55}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                const nextProfile = {
                                  ...profile,
                                  settings: { ...profile.settings, musicVolume: val },
                                };
                                updateProfile(nextProfile);
                                soundEngine.applySettings(nextProfile.settings);
                              }}
                              className="w-full accent-[#FF8A1E] cursor-pointer h-1.5"
                            />
                          </div>
                          <div>
                            <div className="text-slate-200 flex justify-between mb-0.5">
                              <span>SFX</span>
                              <span className="font-mono-num text-[#FFD426]">{Math.round((profile.settings.sfxVolume ?? 0.75) * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.05"
                              value={profile.settings.sfxVolume ?? 0.75}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                const nextProfile = {
                                  ...profile,
                                  settings: { ...profile.settings, sfxVolume: val },
                                };
                                updateProfile(nextProfile);
                                soundEngine.applySettings(nextProfile.settings);
                              }}
                              className="w-full accent-[#FF8A1E] cursor-pointer h-1.5"
                            />
                          </div>
                        </div>
                      </div>

                      {inviteToast && (
                        <div className="cartoon-card text-xs font-extrabold text-[#34D399] bg-[#143025] px-3 py-2 rounded-xl text-center space-y-1.5">
                          <div>{inviteToast}</div>
                          {expiredInviteMap && (
                            <div className="flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleCreateFriendRoom(expiredInviteMap)}
                                className="cartoon-btn-sm px-3 py-1 rounded-xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] text-[11px] font-display font-black cursor-pointer"
                              >
                                Create New Room Here
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setInviteToast('');
                                  setExpiredInviteMap(null);
                                }}
                                className="px-2.5 py-1 rounded-xl bg-[#253352] text-slate-200 text-[11px] font-bold cursor-pointer"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {adNotice && !activeModal && (
                        <div className="cartoon-card text-xs font-extrabold text-amber-200 !bg-[#4A3012] px-3 py-1.5 rounded-xl text-center">
                          {adNotice}
                        </div>
                      )}

                      {/* Bottom Bonus Coins Button */}
                      <button
                        type="button"
                        onClick={handleClaimAdCoins}
                        className="cartoon-btn-sm w-full h-10 md:h-11 [@media(max-height:680px)]:h-9 px-3 rounded-2xl bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B] text-[#2E1900] font-display text-xs sm:text-sm md:text-base font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <WatchAdIcon className="w-5 h-5 shrink-0" />
                        <GoldCoinIcon className="w-5 h-5 shrink-0" />
                        <span>Watch Ad &amp; Earn 250 Coins</span>
                      </button>
                    </div>
                  </main>
                </div>

                {banner && (
                  <div className="pointer-events-none fixed top-12 sm:top-14 left-1/2 -translate-x-1/2 z-[62] cartoon-panel !bg-[#1E3B35] !border-[#34D399] rounded-2xl px-4 py-1.5 text-xs sm:text-sm font-display font-bold text-[#FFFDF7] comic-stroke-sm animate-cartoon-pop whitespace-nowrap">
                    {banner}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Active Gameplay Canvas + HUD */}
      {screen === 'playing' && (
        <>
          <div className="fixed inset-0 z-0 isolate">
            <GameCanvas
              key="battle_arena"
              mode="battle_arena"
              mapId={selectedMap}
              localSimRef={localSimRef}
              boostRef={boostRef}
              colorThemeRef={colorThemeRef}
              accountLevelRef={accountLevelRef}
              customFaceEnabled={Boolean(profile.customFace?.enabled)}
              reducedParticles={profile.settings.reducedParticles}
              orientationPref={profile.settings.orientationPref}
              onHudUpdate={setHud}
              onKillFeed={handleKillFeed}
              onKillConfirm={handleKillConfirm}
              onBanner={handleBanner}
              onTogglePause={handleTogglePause}
              onSceneReady={handleSceneReady}
            />
          </div>
          <InGameHUD
            hud={hud}
            profile={profile}
            customFacePreview={customFacePreview}
            killFeed={killFeed}
            killConfirm={killConfirm}
            killerSpotlight={killerSpotlight}
            banner={banner}
            paused={paused}
            muted={isMuted}
            canInvite={true}
            respawnCountdown={respawnCountdown}
            onCopyInvite={handleCopyInvite}
            onShareGame={handleShareGame}
            onOpenRoomModal={() => setActiveModal('room')}
            onBoostChange={handleBoostChange}
            onTogglePause={handleTogglePause}
            onToggleMute={() => {
              const nextMute = profile.settings.musicEnabled || profile.settings.sfxEnabled;
              updateProfile({
                ...profile,
                settings: { ...profile.settings, musicEnabled: !nextMute, sfxEnabled: !nextMute },
              });
            }}
            onLeaveMatch={handleLeaveMatch}
            onChoosePerk={handleChoosePerk}
            onTriggerDash={handleTriggerDash}
            onUpdatePlayerName={(nextName) => {
              soundEngine.play('click');
              return commitPlayerName(nextName);
            }}
            isFullscreen={isFullscreen}
            canToggleFullscreen={canToggleFullscreen}
            onToggleFullscreen={handleToggleFullscreen}
            gamepadConnected={gamepadConnected}
            onActivateNitro={() => localSimRef.current?.activateNitro?.()}
          />
        </>
      )}

      {/* Death Screen */}
      {deathData && (
        <DeathScreen
          deathData={deathData}
          bestScore={profile.bestScore}
          deathCount={matchDeathCount}
          autoRespawnPaused={false}
          adNotice={adNotice}
          onAutoRespawn={executeAutoRespawn}
          onPlayAgain={isMultiplayer ? handlePlayOnline : handlePlaySolo}
          onShareGame={handleShareGame}
          onLeaveArena={handleLeaveMatch}
          gamepadConnected={gamepadConnected}
        />
      )}

      {/* Modals */}

      {activeModal === 'face' && (
        <FaceCustomizerModal
          profile={profile}
          hasAdblock={false}
          adNotice={adNotice}
          onLivePreviewChange={(previewUrl, detectedTheme) => {
            demoSceneRef.current?.setCustomFaceTexture?.(previewUrl, true);
            if (detectedTheme) {
              demoSimRef.current?.updateDemoLoadout({ colorTheme: detectedTheme });
            }
          }}
          onPurchaseCustomization={async ({ faceIndex, eyeIndex, emojiIndex, totalCost, customFaceCfg }, previewDataUrl) => {
            const prev = profileRef.current;
            if ((prev.coins || 0) < totalCost) return;
            const bundleItems = [];
            if (faceIndex !== null && faceIndex !== undefined) bundleItems.push({ category: 'face', itemId: faceIndex });
            if (eyeIndex !== null && eyeIndex !== undefined) bundleItems.push({ category: 'eyes', itemId: eyeIndex });
            if (emojiIndex !== null && emojiIndex !== undefined) bundleItems.push({ category: 'emoji', itemId: emojiIndex });
            if (bundleItems.length === 0) return;

            const res = await executeVerifiedPurchase({
              profile: prev,
              kind: 'customization_bundle',
              items: bundleItems,
              customFaceCfg: customFaceCfg || prev.customFace,
            });
            if (!applyProgressionOutcome(res, `Unlocked! +${res.xpAwarded || 0} XP`)) return;
            soundEngine.play('levelUp');

            if (customFaceCfg?.enabled && previewDataUrl) {
              setCachedCustomFaceDataUrl(previewDataUrl);
              customFacePreviewRef.current = previewDataUrl;
              setCustomFacePreview(previewDataUrl);
              demoSceneRef.current?.setCustomFaceTexture?.(previewDataUrl, true);
            }
          }}
          onWatchAdForCoins={() => {
            triggerRewardedAd(
              '+250 Free Coins',
              async () => {
                const res = await executeVerifiedRewardClaim({
                  profile: profileRef.current,
                  rewardType: 'ad_coins_250',
                });
                if (applyProgressionOutcome(res, '+250 Coins & +15 XP!')) {
                  soundEngine.play('coin');
                }
              },
              ''
            );
          }}
          onSaveCustomFace={(nextCustomFace, previewDataUrl) => {
            soundEngine.play('levelUp');
            const nextProfile = { ...profileRef.current, customFace: nextCustomFace };
            updateProfile(nextProfile);
            if (nextCustomFace.enabled && previewDataUrl) {
              setCachedCustomFaceDataUrl(previewDataUrl);
              customFacePreviewRef.current = previewDataUrl;
              setCustomFacePreview(previewDataUrl);
              demoSceneRef.current?.setCustomFaceTexture?.(previewDataUrl, true);
              renderAndCacheCustomFaceDataUrl(nextCustomFace).then((url) => {
                if (url) {
                  customFacePreviewRef.current = url;
                  setCustomFacePreview(url);
                  demoSceneRef.current?.setCustomFaceTexture?.(url, true);
                }
              });
            } else {
              setCachedCustomFaceDataUrl(null);
              customFacePreviewRef.current = null;
              setCustomFacePreview(null);
              demoSceneRef.current?.setCustomFaceTexture?.(null, false);
              renderAndCacheCustomFaceDataUrl(nextCustomFace);
            }
          }}
          onSaveTaunt={(tauntText) => {
            const nextProfile = { ...profileRef.current, deathMessage: tauntText };
            updateProfile(nextProfile);
            localSimRef.current?.updatePlayerDeathMessage?.(localSimRef.current.localId, tauntText, false);
            multiplayerClient.updateDeathMessage(tauntText, false);
            soundEngine.play('click');
            handleBanner(`Equipped Taunt: "${tauntText}"`);
          }}
          onPurchaseTaunt={async (taunt) => {
            const prev = profileRef.current;
            if ((prev.coins || 0) < taunt.coinCost) return;
            const res = await executeVerifiedPurchase({
              profile: prev,
              kind: 'catalog_item',
              category: 'taunt',
              itemId: taunt.id,
            });
            if (applyProgressionOutcome(res, `Taunt Unlocked! +${res.xpAwarded || 0} XP`)) {
              soundEngine.play('levelUp');
              localSimRef.current?.updatePlayerDeathMessage?.(localSimRef.current.localId, taunt.text, false);
              multiplayerClient.updateDeathMessage(taunt.text, false);
            }
          }}
          onClose={() => {
            setAdNotice('');
            setActiveModal(null);
            const savedEnabled = Boolean(profileRef.current?.customFace?.enabled);
            demoSceneRef.current?.setCustomFaceTexture?.(
              savedEnabled ? customFacePreviewRef.current : null,
              savedEnabled
            );
            demoSimRef.current?.updateDemoLoadout({ colorTheme: resolveProfileColorTheme(profileRef.current) });
          }}
        />
      )}

      {activeModal === 'arenas' && (
        <ArenasModal
          profile={profile}
          hasAdblock={false}
          adNotice={adNotice}
          onSelectMap={(mapId) => {
            soundEngine.play('click');
            setSelectedMap(mapId);
            updateProfile({ ...profile, selectedMap: mapId });
            trackGameEvent('select_content', { content_type: 'arena', item_id: mapId });
          }}
          onUnlockMapWithCoins={async (map) => {
            if (profile.coins < map.unlockCoins) return;
            const res = await executeVerifiedPurchase({
              profile: profileRef.current,
              kind: 'catalog_item',
              category: 'map',
              itemId: map.id,
            });
            if (!applyProgressionOutcome(res, `Arena Unlocked! +${res.xpAwarded || 0} XP`)) return;
            soundEngine.play('coin');
            setSelectedMap(map.id);
          }}
          onUnlockMapWithAd={(map) => {
            const needed = Math.max(1, map.unlockAds || 1);
            const cur = Number(profileRef.current.adProgress?.[`map_${map.id}`] || 0);
            const nextCount = cur + 1;
            const unlockedNow = nextCount >= needed;
            triggerRewardedAd(
              `Unlock Arena (${nextCount}/${needed})`,
              async () => {
                const res = await executeVerifiedRewardClaim({
                  profile: profileRef.current,
                  rewardType: 'ad_unlock',
                  category: 'map',
                  itemId: map.id,
                  nextAdCount: nextCount,
                });
                if (applyProgressionOutcome(res, unlockedNow ? `Unlocked Arena! +${res.xpAwarded || 0} XP` : `Arena: ${nextCount}/${needed} Ads`)) {
                  if (unlockedNow) setSelectedMap(map.id);
                  soundEngine.play(unlockedNow ? 'levelUp' : 'coin');
                }
              },
              ''
            );
          }}
          onClose={() => {
            setAdNotice('');
            setActiveModal(null);
          }}
        />
      )}

      {activeModal === 'armory' && (
        <ArmoryAndTauntModal
          profile={profile}
          hasAdblock={false}
          adNotice={adNotice}
          onSelectSkin={(id) => {
            updateProfile({ ...profile, selectedSkin: id });
            trackGameEvent('select_content', { content_type: 'sword', item_id: id });
          }}
          onUnlockSkinWithCoins={async (skin) => {
            if (profile.coins < skin.unlockCoins) return;
            const res = await executeVerifiedPurchase({
              profile: profileRef.current,
              kind: 'catalog_item',
              category: 'skin',
              itemId: skin.id,
            });
            if (!applyProgressionOutcome(res, `Sword Unlocked! +${res.xpAwarded || 0} XP`)) return;
            soundEngine.play('coin');
          }}
          onUnlockSkinWithAd={(skin) => {
            const needed = Math.max(1, skin.unlockAds || 1);
            const cur = Number(profileRef.current.adProgress?.[`skin_${skin.id}`] || 0);
            const nextCount = cur + 1;
            const unlockedNow = nextCount >= needed;
            triggerRewardedAd(
              `Unlock Sword (${nextCount}/${needed})`,
              async () => {
                const res = await executeVerifiedRewardClaim({
                  profile: profileRef.current,
                  rewardType: 'ad_unlock',
                  category: 'skin',
                  itemId: skin.id,
                  nextAdCount: nextCount,
                });
                if (applyProgressionOutcome(res, unlockedNow ? `Unlocked Sword! +${res.xpAwarded || 0} XP` : `Sword: ${nextCount}/${needed} Ads`)) {
                  soundEngine.play(unlockedNow ? 'levelUp' : 'coin');
                }
              },
              ''
            );
          }}
          onOpenShop={() => {
            setAdNotice('');
            setActiveModal('shop');
          }}
          onClose={() => {
            setAdNotice('');
            setActiveModal(null);
          }}
        />
      )}

      {activeModal === 'shop' && (
        <ShopModal
          profile={profile}
          hasAdblock={false}
          adNotice={adNotice}
          onRewardCoins={() => {
            triggerRewardedAd(
              '+250 Coins',
              async () => {
                const res = await executeVerifiedRewardClaim({
                  profile: profileRef.current,
                  rewardType: 'ad_coins_250',
                });
                if (applyProgressionOutcome(res, '+250 Coins & +15 XP!')) {
                  soundEngine.play('coin');
                }
              },
              ''
            );
          }}
          onBuyUpgradeWithCoins={async (upg) => {
            const lv = Number(profile.shopUpgrades?.[upg.id] || 0);
            if (lv >= upg.maxLevel) return;
            const cost = upg.coinCosts[lv];
            if (profile.coins < cost) return;
            const res = await executeVerifiedPurchase({
              profile: profileRef.current,
              kind: 'catalog_item',
              category: 'upgrade',
              itemId: upg.id,
              currentUpgradeLevel: lv,
            });
            if (!applyProgressionOutcome(res, `${upg.name} Lv.${lv + 1}! +${res.xpAwarded || 0} XP`)) return;
            soundEngine.play('levelUp');
          }}
          onBuyUpgradeWithAd={(upg) => {
            const prevNow = profileRef.current;
            const lvNow = Number(prevNow.shopUpgrades?.[upg.id] || 0);
            if (lvNow >= upg.maxLevel) return;
            const needed = Math.max(1, upg.adCosts[lvNow] || 1);
            const cur = Number(prevNow.adProgress?.[`upg_${upg.id}`] || 0);
            const nextCount = cur + 1;
            const upgradedNow = nextCount >= needed;
            triggerRewardedAd(
              `${upg.name} (${nextCount}/${needed})`,
              async () => {
                const res = await executeVerifiedRewardClaim({
                  profile: profileRef.current,
                  rewardType: 'ad_unlock',
                  category: 'upgrade',
                  itemId: upg.id,
                  currentUpgradeLevel: lvNow,
                  nextAdCount: nextCount,
                });
                if (
                  applyProgressionOutcome(
                    res,
                    upgradedNow ? `${upg.name} Lv.${lvNow + 1}! +${res.xpAwarded || 0} XP` : `${upg.name}: ${nextCount}/${needed} Ads`
                  )
                ) {
                  soundEngine.play(upgradedNow ? 'levelUp' : 'coin');
                }
              },
              ''
            );
          }}
          onClose={() => {
            setAdNotice('');
            setActiveModal(null);
          }}
        />
      )}

      {activeModal === 'leaderboard' && <LeaderboardModal profile={profile} onClose={() => setActiveModal(null)} />}

      {activeModal === 'account' && (
        <AccountModal
          profile={profile}
          authUser={authUser}
          cloudStatus={cloudStatus}
          customFacePreview={customFacePreview}
          initialError={authModalError}
          onAuthSynced={syncWithAuthenticatedUser}
          onClose={() => {
            setAuthModalError('');
            setActiveModal(null);
          }}
        />
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          profile={profile}
          onUpdateProfile={updateProfile}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'room' && (
        <RoomModal
          inMatch={screen === 'playing'}
          initialTab={roomModalTab}
          selectedMap={selectedMap}
          onCreateFriendRoom={handleCreateFriendRoom}
          onJoinFriendCode={handleJoinFriendCode}
          onJoinOpenRoom={handleJoinOpenRoom}
          onClose={() => setActiveModal(null)}
        />
      )}

      {joiningOnline && (
        <div
          className="fixed inset-0 z-[65] bg-[#102318]/92 backdrop-blur-sm flex flex-col items-center justify-center p-4 select-none"
          role="status"
          aria-live="polite"
        >
          {/* Top Loading & Countdown Feedback Banner */}
          <div className="fixed top-3.5 sm:top-5 left-1/2 -translate-x-1/2 z-10 cartoon-panel rounded-2xl px-4 py-2 flex items-center gap-3 max-w-[92vw]">
            <Loader2 className="w-4 h-4 text-[#FFD426] animate-spin shrink-0" />
            <span className="font-display text-xs sm:text-sm font-bold text-[#FFFDF7] tracking-wide uppercase comic-stroke-sm whitespace-nowrap">
              {loadingStage}
            </span>
            <div className="cartoon-well w-20 sm:w-28 h-2.5 rounded-full overflow-hidden shrink-0">
              <div
                className="cartoon-stripes h-full rounded-full transition-[width] duration-75"
                style={{ width: `${Math.max(4, loadingProgress)}%` }}
              />
            </div>
            <span className="font-mono-num text-xs font-black text-[#FFD426] shrink-0">
              {countdownLabel || `${loadingProgress}%`}
            </span>
          </div>

          {/* Center Playful Cartoon Loader + 0%->100% + 3-2-1-GO Countdown */}
          <div className="cartoon-panel animate-cartoon-pop rounded-[2rem] px-7 py-5 sm:px-10 sm:py-7 [@media(max-height:520px)]:px-5 [@media(max-height:520px)]:py-3 flex flex-col items-center text-center max-w-sm w-full gap-3 [@media(max-height:520px)]:gap-2">
            <img
              src="./assets/aistudio/Gamezone_Dabhr__Logo_for_games_aed33f11.png"
              alt="Gamezone Dabhra"
              className="w-48 sm:w-56 [@media(max-height:520px)]:w-36 max-h-16 [@media(max-height:520px)]:max-h-10 object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] pointer-events-none select-none"
            />
            <div className="relative flex items-center justify-center">
              {countdownLabel ? (
                <div
                  key={countdownLabel}
                  className={`animate-cartoon-pop w-24 h-24 sm:w-28 sm:h-28 [@media(max-height:520px)]:w-16 [@media(max-height:520px)]:h-16 rounded-full border-[4px] border-[#101521] shadow-[inset_0_5px_0_rgba(255,255,255,0.42),0_7px_0_#090D16] flex items-center justify-center ${
                    countdownLabel === 'GO!'
                      ? 'bg-gradient-to-b from-[#4ADE80] via-[#22C55E] to-[#16A34A]'
                      : 'bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B]'
                  }`}
                >
                  <span
                    className={`font-display font-bold comic-stroke leading-none ${
                      countdownLabel === 'GO!'
                        ? 'text-3xl sm:text-4xl [@media(max-height:520px)]:text-2xl text-[#FFFDF7]'
                        : 'text-5xl sm:text-6xl [@media(max-height:520px)]:text-3xl text-[#FFFDF7]'
                    }`}
                  >
                    {countdownLabel}
                  </span>
                </div>
              ) : (
                <div className="animate-cartoon-wobble w-20 h-20 sm:w-24 sm:h-24 [@media(max-height:520px)]:w-14 [@media(max-height:520px)]:h-14 rounded-full bg-gradient-to-b from-[#FF8E2B] via-[#F97316] to-[#EA580C] border-[4px] border-[#101521] shadow-[inset_0_4px_0_rgba(255,255,255,0.4),0_6px_0_#090D16] flex items-center justify-center">
                  <Swords className="w-10 h-10 sm:w-12 sm:h-12 [@media(max-height:520px)]:w-7 [@media(max-height:520px)]:h-7 text-[#FFFDF7] drop-shadow-[0_3px_0_#101521]" />
                </div>
              )}
            </div>

            <div className="flex flex-col items-center">
              <BladeFightLogo size="sm" />
              <p className="mt-1.5 font-sans text-xs sm:text-sm font-semibold text-[#34D399]">
                {loadingStage}
              </p>
            </div>

            <div className="w-full space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold px-1">
                <span className="text-slate-300 uppercase tracking-wider">
                  {countdownLabel ? 'Arena Ready' : 'Loading Match'}
                </span>
                <span className="font-mono-num text-[#FFD426]">{loadingProgress}%</span>
              </div>
              <div className="cartoon-well w-full h-4 rounded-full p-0.5 overflow-hidden">
                <div
                  className="cartoon-stripes h-full rounded-full border border-[#101521] transition-[width] duration-75"
                  style={{ width: `${Math.max(4, loadingProgress)}%` }}
                />
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <span className="w-3 h-3 rounded-full bg-[#FFD426] border-2 border-[#101521] animate-bounce" />
                <span
                  className="w-3 h-3 rounded-full bg-[#FF8A1E] border-2 border-[#101521] animate-bounce"
                  style={{ animationDelay: '120ms' }}
                />
                <span
                  className="w-3 h-3 rounded-full bg-[#34D399] border-2 border-[#101521] animate-bounce"
                  style={{ animationDelay: '240ms' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
