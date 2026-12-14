import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Map as MapIcon,
  Play,
  Smile,
  Swords,
  Trophy,
  Tv,
  User,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from './audio/SoundEngine.js';
import AccountModal from './components/AccountModal.jsx';
import BladeFightLogo from './components/BladeFightLogo.jsx';
import { CoinTreasuryBadge, GoldCoinIcon } from './components/CoinUI.jsx';
import DeathScreen from './components/DeathScreen.jsx';
import FaceCustomizerModal from './components/FaceCustomizerModal.jsx';
import GameCanvas from './components/GameCanvas.jsx';
import InGameHUD from './components/InGameHUD.jsx';
import RoomModal from './components/RoomModal.jsx';
import {
  AdPreviewModal,
  ArenasModal,
  ArmoryAndTauntModal,
  LeaderboardModal,
  SettingsModal,
  ShopModal,
} from './components/Modals.jsx';
import { crazyGames } from './crazygames/CrazyGamesSDK.js';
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
import { trackGameEvent } from './firebase/config.js';
import {
  executeVerifiedMatchSubmission,
  executeVerifiedPurchase,
  executeVerifiedRewardClaim,
  initFirebaseAuthSession,
  loadAndMergeCloudProfile,
  scheduleCloudProfileSync,
  subscribeCloudPlayerLevel,
} from './firebase/playerSync.js';
import { multiplayerClient } from './multiplayer/MultiplayerClient.js';
import {
  getCartoonArenaPreviewUrl,
  getCartoonSwordPreviewUrl,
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
  const [hud, setHud] = useState(null);
  const [deathData, setDeathData] = useState(null);
  const [killerSpotlight, setKillerSpotlight] = useState(null);
  const [paused, setPaused] = useState(false);
  const [killFeed, setKillFeed] = useState([]);
  const [killConfirm, setKillConfirm] = useState(null);
  const [banner, setBanner] = useState('');
  const [adPreview, setAdPreview] = useState(null);
  const [adLoading, setAdLoading] = useState(false);
  const [adNotice, setAdNotice] = useState('');
  const [hasAdblock, setHasAdblock] = useState(false);
  const [sdkMuted, setSdkMuted] = useState(false);
  const [inviteToast, setInviteToast] = useState('');
  const [matchDeathCount, setMatchDeathCount] = useState(0);
  const [nameInput, setNameInput] = useState(() => createDefaultProfile().username);
  const [entryPhaseBanner, setEntryPhaseBanner] = useState(null);
  const [loadingStage, setLoadingStage] = useState('Connecting to Arena...');
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [countdownLabel, setCountdownLabel] = useState(null);
  const [respawnCountdown, setRespawnCountdown] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [cloudStatus, setCloudStatus] = useState('syncing');

  const localSimRef = useRef(null);
  const sceneRef = useRef(null);
  const demoSimRef = useRef(null);
  const demoSceneRef = useRef(null);
  const bannerTimerRef = useRef(null);
  const killConfirmTimerRef = useRef(null);
  const deathRevealTimerRef = useRef(null);
  const respawnSeqRef = useRef(0);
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

  const activeMenuMapId = profile.selectedMap || selectedMap || 'deep_moss';

  // Keep live menu background simulation running smoothly while customizing Face, Arena, or Sword
  useEffect(() => {
    if (screen !== 'menu') {
      demoSimRef.current = null;
      demoSceneRef.current = null;
      return;
    }

    const startMap = profileRef.current.selectedMap || selectedMap || 'deep_moss';
    const startAccountLevel = computeLevelState(profileRef.current.xp || 0).level;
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
      accountLevel: levelState.level,
    });
    demoSceneRef.current?.setMap?.(activeMenuMapId);
  }, [screen, profile.username, profile.selectedCharacter, activeColorTheme, profile.selectedSkin, activeMenuMapId, levelState.level]);

  // Automatically update displayed level in gameplay & multiplayer whenever saved level updates
  useEffect(() => {
    const savedLevel = levelState.level;
    demoSimRef.current?.updatePlayerAccountLevel?.(demoSimRef.current.localId, savedLevel);
    localSimRef.current?.updatePlayerAccountLevel?.(localSimRef.current.localId, savedLevel);
    if (screen === 'playing' && isMultiplayer) {
      multiplayerClient.updateAccountLevel?.(savedLevel);
    }
  }, [levelState.level, screen, isMultiplayer]);

  // Keep saved level synchronized with Firebase in real time
  useEffect(() => {
    const uid = authUser?.uid;
    if (!uid) return undefined;
    return subscribeCloudPlayerLevel(uid, ({ xp: cloudXp }) => {
      const cur = profileRef.current;
      if (!cur || cur.uid !== uid) return;
      if (cloudXp > (cur.xp || 0)) {
        const nextLevel = computeLevelState(cloudXp).level;
        const nextProfile = { ...cur, xp: cloudXp, accountLevel: nextLevel };
        profileRef.current = nextProfile;
        setProfile(nextProfile);
        savePlayerProfile(nextProfile);
      }
    });
  }, [authUser?.uid]);

  useEffect(() => {
    if (demoSimRef.current) {
      demoSimRef.current.paused = Boolean(adLoading);
    }
  }, [adLoading]);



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
        setKillerSpotlight(null);
        sceneRef.current?.setSpectateTarget?.(null);
        if (isLocal && payload?.canRespawn !== false && localSimRef.current) {
          localSimRef.current.paused = true;
        }
        setDeathData(payload);
      }, 2000);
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
    setCloudStatus(status);
    profileRef.current = merged;
    setProfile(merged);
    setNameInput(merged.username);
    setSelectedMap(merged.selectedMap || 'deep_moss');
    soundEngine.applySettings(merged.settings);
    renderAndCacheCustomFaceDataUrl(merged.customFace).then((url) => {
      setCustomFacePreview(url);
      customFacePreviewRef.current = url;
      demoSceneRef.current?.setCustomFaceTexture?.(url, Boolean(merged.customFace?.enabled));
    });
  }, []);

  const commitPlayerName = useCallback(
    (rawName) => {
      const clean = sanitizeUsername(typeof rawName === 'string' ? rawName : nameInput);
      setNameInput(clean);
      if (clean !== profileRef.current.username || !profileRef.current.customName) {
        updateProfile({ ...profileRef.current, username: clean, customName: true });
      }
      return clean;
    },
    [nameInput, updateProfile]
  );

  const syncRoomToSdk = useCallback(() => {
    const share = multiplayerClient.getRoomShareInfo();
    if (!share) return;
    crazyGames.updateRoom({
      roomId: share.roomId,
      isJoinable: share.isJoinable,
      inviteParams: {
        roomId: share.roomId,
        roomCode: share.roomCode,
        mapId: share.mapId,
      },
    });
  }, []);

  const joinFriendInvite = useCallback(
    async (invite, loadedProfile = profileRef.current) => {
      const targetCode = invite?.roomId || invite?.roomCode;
      if (!targetCode) return false;
      setInviteToast(`Joining friend's arena...`);
      try {
        await multiplayerClient.leave();
        const room = await multiplayerClient.joinByCode(targetCode, {
          username: loadedProfile.username,
          characterId: loadedProfile.selectedCharacter,
          colorTheme: resolveProfileColorTheme(loadedProfile),
          skinId: loadedProfile.selectedSkin,
          shopUpgrades: loadedProfile.shopUpgrades,
          deathMessage: loadedProfile.deathMessage,
          publicKillAnnounce: loadedProfile.publicKillAnnounce,
          accountLevel: computeLevelState(loadedProfile.xp || 0).level,
        });
        if (!room) {
          setInviteToast(multiplayerClient.lastError || 'Friend room is full or no longer available.');
          setTimeout(() => setInviteToast(''), 3500);
          return false;
        }
        localSimRef.current = null;
        boostRef.current = false;
        cancelRespawnCountdown();
        clearDeathDelay();
        setMatchDeathCount(0);
        setDeathData(null);
        setPaused(false);
        setKillFeed([]);
        setActiveModal(null);
        setIsMultiplayer(true);
        setSelectedMap(room.state?.mapId || invite.mapId || pickRandomMapId());
        setScreen('playing');
        setInviteToast('');
        syncRoomToSdk();
        crazyGames.gameplayStart();
        return true;
      } catch (err) {
        setInviteToast(multiplayerClient.lastError || err?.message || 'Friend room is full or no longer available.');
        setTimeout(() => setInviteToast(''), 3500);
        return false;
      }
    },
    [syncRoomToSdk, cancelRespawnCountdown, clearDeathDelay]
  );

  // Init CrazyGames SDK, Profile, Invite Link Auto-Join, Instant Multiplayer, and Runtime JoinRoom/Auth Listeners
  useEffect(() => {
    let mounted = true;

    (async () => {
      await crazyGames.init();
      crazyGames.loadingStart();
      const [loaded] = await Promise.all([loadPlayerProfile(), soundEngine.restoreCustomMusic()]);
      if (!mounted) return;
      setProfile(loaded);
      setNameInput(loaded.username);
      setSelectedMap(loaded.selectedMap || 'deep_moss');
      soundEngine.applySettings(loaded.settings);
      setSdkMuted(Boolean(crazyGames.muteAudio));
      renderAndCacheCustomFaceDataUrl(loaded.customFace).then((url) => {
        if (!mounted) return;
        setCustomFacePreview(url);
        demoSceneRef.current?.setCustomFaceTexture?.(url, Boolean(loaded.customFace?.enabled));
      });
      crazyGames.loadingStop();

      const invite = crazyGames.getInviteParams();
      if (invite.roomId) {
        await joinFriendInvite(invite, loaded);
      } else if (crazyGames.isInstantMultiplayer) {
        // Instant Multiplayer: immediately enter a joinable party arena without extra menus
        const randomMap = pickRandomMapId();
        setSelectedMap(randomMap);
        try {
          const room = await multiplayerClient.createInstantFriendsRoom({
            username: loaded.username,
            characterId: loaded.selectedCharacter,
            colorTheme: resolveProfileColorTheme(loaded),
            skinId: loaded.selectedSkin,
            shopUpgrades: loaded.shopUpgrades,
            deathMessage: loaded.deathMessage,
            publicKillAnnounce: loaded.publicKillAnnounce,
            accountLevel: computeLevelState(loaded.xp || 0).level,
            mode: 'battle_arena',
            mapId: randomMap,
          });
          if (mounted && room) {
            localSimRef.current = null;
            setIsMultiplayer(true);
            setSelectedMap(room.state?.mapId || randomMap);
            setScreen('playing');
            syncRoomToSdk();
            crazyGames.gameplayStart();
          }
        } catch {
          // Stay on menu if room server unavailable
        }
      }
    })();

    const unsubSettings = crazyGames.onSettingsChange((s) => {
      setSdkMuted(Boolean(s.muteAudio));
      soundEngine.setSdkMuted(Boolean(s.muteAudio));
    });

    const unsubJoinRoom = crazyGames.onJoinRoom((invite) => {
      if (invite?.roomId) {
        joinFriendInvite(invite, profileRef.current);
      }
    });

    const unsubAuth = crazyGames.onAuthChange((user) => {
      if (user?.username && !profileRef.current.customName && /^Blade\d{3}$/.test(profileRef.current.username)) {
        const clean = sanitizeUsername(user.username);
        setNameInput(clean);
        updateProfile({ ...profileRef.current, username: clean });
      }
    });

    const unsubFirebaseAuth = initFirebaseAuthSession({
      onUserChanged: (user) => {
        if (!mounted) return;
        syncWithAuthenticatedUser(user);
      },
      onAuthNotice: (msg) => {
        if (mounted && msg) setInviteToast(msg);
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
      unsubSettings?.();
      unsubJoinRoom?.();
      unsubAuth?.();
      unsubFirebaseAuth?.();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [joinFriendInvite, syncRoomToSdk, syncWithAuthenticatedUser, updateProfile]);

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
      } else if (result.newlyUnlocked?.length > 0) {
        soundEngine.play('levelUp');
        const ach = result.newlyUnlocked[0];
        handleBanner(`Achievement: ${ach.name} (+${ach.rewardCoins} Coins)`);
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
      soundEngine.play('victory');
      crazyGames.gameplayStop();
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

  // Subscribe to Photon Realtime room events
  useEffect(() => {
    const unsubState = multiplayerClient.on('state', (st) => {
      if (st.mapId) {
        setSelectedMap((prev) => (prev !== st.mapId ? st.mapId : prev));
      }
      syncRoomToSdk();
      if (st.phase === 'playing') {
        setScreen((prev) => {
          if (prev !== 'playing') {
            crazyGames.gameplayStart();
          }
          return prev === 'playing' ? prev : 'playing';
        });
      }
    });

    const unsubLevel = multiplayerClient.on('level_up', (payload) => {
      soundEngine.play('levelUp');
      if (payload?.level) handleBanner(`LEVEL ${payload.level}! +1 Blade & Power Surge`);
    });

    const unsubKilled = multiplayerClient.on('player_killed', (payload) => {
      soundEngine.play('playerDeath');
      crazyGames.gameplayStop();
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
  }, [submitMatchStats, handleBanner, triggerDelayedGameOver, clearDeathDelay, handleMatchEnded]);

  const getJoinOptions = (mapId, overrideName) => ({
    username: overrideName || profile.username,
    characterId: profile.selectedCharacter,
    colorTheme: activeColorTheme,
    skinId: profile.selectedSkin,
    shopUpgrades: profile.shopUpgrades,
    deathMessage: profile.deathMessage,
    publicKillAnnounce: profile.publicKillAnnounce,
    accountLevel: computeLevelState(profileRef.current.xp || 0).level,
    mode: 'battle_arena',
    mapId,
  });

  // Fallback simulation with fake online players if WebSocket room fails
  const startLocalOnlineFallback = useCallback(
    (mapId, overrideName) => {
      multiplayerClient.leave();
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
        accountLevel: computeLevelState(profileRef.current.xp || 0).level,
        onFx: (batch) => sceneRef.current?.handleFxBatch(batch),
        onLevelUp: (payload) => {
          soundEngine.play('levelUp');
          if (payload?.level) handleBanner(`LEVEL ${payload.level}! +1 Blade & Power Surge`);
        },
        onKilled: (payload) => {
          soundEngine.play('playerDeath');
          crazyGames.gameplayStop();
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
      crazyGames.gameplayStart();
    },
    [profile, activeColorTheme, handleBanner, submitMatchStats, cancelRespawnCountdown, clearDeathDelay, triggerDelayedGameOver, handleMatchEnded]
  );

  // Single-click Online Play (joins open online room or creates one filled with fake online players)
  const handlePlayOnline = async () => {
    if (joiningOnline) return;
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
      syncRoomToSdk();
      crazyGames.gameplayStart();
      setJoiningOnline(false);
      return;
    }

    setJoiningOnline(false);
    startLocalOnlineFallback(chosenMap, playerName);
  };

  // Rewarded Ad handler: mutes ONLY when ad actually starts, blocks UI while loading, never rewards on adError
  const triggerRewardedAd = (label, onSuccess, successBanner = 'Reward Claimed!') => {
    setAdNotice('');
    if (crazyGames.isAdBlocked()) {
      setHasAdblock(true);
      setAdNotice('Ads are unavailable while AdBlocker is active.');
      return;
    }

    const wasPaused = Boolean(localSimRef.current?.paused);
    if (localSimRef.current) localSimRef.current.paused = true;
    setAdLoading(true);

    crazyGames.requestAd('rewarded', {
      onStarted: (meta) => {
        setAdLoading(false);
        // Only mute game audio when the video advertisement actually starts playing
        soundEngine.setSdkMuted(true);
        if (meta?.fallbackPreview) {
          setAdPreview({ label, onSuccess, successBanner });
        }
      },
      onFinished: () => {
        setAdLoading(false);
        soundEngine.setSdkMuted(Boolean(crazyGames.muteAudio));
        if (localSimRef.current) localSimRef.current.paused = wasPaused;
        onSuccess();
        handleBanner(successBanner);
      },
      onError: (err) => {
        setAdLoading(false);
        soundEngine.setSdkMuted(Boolean(crazyGames.muteAudio));
        if (localSimRef.current) localSimRef.current.paused = wasPaused;
        if (!err?.fallbackPreview) {
          if (err?.code === 'adblock' || err?.adBlocked) {
            setHasAdblock(true);
            setAdNotice('Ads are unavailable while AdBlocker is enabled.');
          } else {
            setAdNotice('No video ad available right now. Try again later or use Coins.');
          }
        }
      },
    });
  };

  const handleTogglePause = useCallback(() => {
    soundEngine.play('click');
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
    cancelRespawnCountdown();
    clearDeathDelay();
    crazyGames.gameplayStop();
    crazyGames.leftRoom();
    localSimRef.current = null;
    await multiplayerClient.leave();
    setDeathData(null);
    setPaused(false);
    setKillConfirm(null);
    setAdNotice('');
    setMatchDeathCount(0);
    setScreen('menu');
  };

  const handleLeaveMatch = async () => {
    soundEngine.play('click');
    const playedSec = Math.max(hud?.matchTime || 0, deathData?.survivalTime || 0);
    // Opportune post-match midgame transition only after meaningful gameplay (>= 25s)
    if (playedSec >= 25 && crazyGames.isPortalActive() && !crazyGames.isAdBlocked()) {
      if (localSimRef.current) localSimRef.current.paused = true;
      setAdLoading(true);
      crazyGames.requestAd('midgame', {
        onStarted: () => {
          setAdLoading(false);
          soundEngine.setSdkMuted(true);
        },
        onFinished: () => {
          setAdLoading(false);
          soundEngine.setSdkMuted(Boolean(crazyGames.muteAudio));
          finishLeaveToMenu();
        },
        onError: () => {
          setAdLoading(false);
          soundEngine.setSdkMuted(Boolean(crazyGames.muteAudio));
          finishLeaveToMenu();
        },
      });
      return;
    }
    await finishLeaveToMenu();
  };

  const handleCreateFriendRoom = async (mapChoice) => {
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
      syncRoomToSdk();
      crazyGames.gameplayStart();
      const code = room.state?.roomCode || room.roomId;
      handleBanner(`Room ${code} Ready — Copy Link to Add Friends!`);
      return true;
    } catch {
      return false;
    }
  };

  const handleJoinFriendCode = async (rawCode) => {
    soundEngine.unlock();
    soundEngine.play('roomJoin');
    const playerName = commitPlayerName(nameInput);
    const ok = await joinFriendInvite(
      { roomCode: rawCode, roomId: rawCode },
      { ...profileRef.current, username: playerName }
    );
    if (ok) {
      setActiveModal(null);
    }
    return ok;
  };

  const handleJoinOpenRoom = async (roomId) => {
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
    const link = share
      ? crazyGames.createInviteLink({
          roomId: share.roomCode || share.roomId,
          mapId: share.mapId,
        })
      : 'https://rakeshbhardwaj.itch.io/bladefight';
    try {
      await navigator.clipboard?.writeText?.(link);
      handleBanner(share ? `Invite Link Copied! Room ${share.roomCode}` : 'Share Link Copied!');
    } catch {
      handleBanner(share ? `Room Code: ${share.roomCode}` : link);
    }
  };

  const executeAutoRespawn = useCallback(async () => {
    clearDeathDelay();
    setDeathData(null);
    setAdNotice('');
    setRespawnCountdown(null);
    soundEngine.play('levelUp');

    if (isMultiplayer) {
      if (multiplayerClient.room) {
        multiplayerClient.respawn();
        crazyGames.gameplayStart();
        return;
      }
      const reconnected = await multiplayerClient.tryReconnect();
      if (reconnected) {
        multiplayerClient.respawn();
        crazyGames.gameplayStart();
        return;
      }
    }
    if (localSimRef.current) {
      localSimRef.current.respawnLocal();
      localSimRef.current.paused = false;
      crazyGames.gameplayStart();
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

  const isMuted = sdkMuted || (!profile.settings.musicEnabled && !profile.settings.sfxEnabled);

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
              customFaceEnabled={Boolean(profile.customFace?.enabled)}
              reducedParticles={profile.settings.reducedParticles}
              orientationPref="landscape"
              isDemo={true}
              onSceneReady={handleDemoSceneReady}
            />
            {/* Soft comic edge vignette keeping center live cartoon arena crisp */}
            <div className="pointer-events-none fixed inset-0 z-[1] bg-[radial-gradient(circle_at_50%_34%,rgba(16,24,38,0.01)_0%,rgba(16,24,38,0.22)_64%,rgba(9,13,22,0.82)_100%)]" />
          </div>

          {/* Scrollable Foreground Menu UI Layer so no buttons ever vanish on compact/mobile viewports */}
          <div className="relative z-20 isolate w-full h-full overflow-y-auto overflow-x-hidden flex flex-col justify-between">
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
                    setActiveModal('account');
                  }}
                  title="Player Level, Account Sign-In & Coin History"
                  aria-label={`Player Level ${levelState.level} Profile & Account`}
                  className="cartoon-btn-sm h-9 px-2.5 sm:px-3 rounded-2xl bg-[#23304C] hover:bg-[#2F4168] text-[#FFFDF7] flex items-center gap-2 cursor-pointer shrink-0"
                >
                  <span className="w-6 h-6 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-2 border-[#101521] text-[#2E1900] font-mono-num text-[11px] font-black flex items-center justify-center shrink-0">
                    {levelState.level}
                  </span>
                  <div className="hidden xs:flex sm:flex flex-col items-start min-w-[54px] sm:min-w-[74px]">
                    <div className="flex items-center justify-between w-full text-[10px] font-extrabold leading-none mb-1">
                      <span className="text-[#FFD426]">LV.{levelState.level}</span>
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
                  <User className={`w-4 h-4 shrink-0 ${authUser && !authUser.isAnonymous ? 'text-[#34D399]' : 'text-[#38BDF8]'}`} />
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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

            {banner && (
              <div className="pointer-events-none fixed top-14 left-1/2 -translate-x-1/2 z-[62] cartoon-panel !bg-[#1E3B35] !border-[#34D399] rounded-2xl px-4 py-2 text-xs sm:text-sm font-display font-bold text-[#FFFDF7] comic-stroke-sm animate-cartoon-pop whitespace-nowrap">
                {banner}
              </div>
            )}

            {/* Main Menu Overlay: Clean Logo at Top, Unobstructed Live Arena Center, Dock at Bottom */}
            <main className="relative z-10 w-full flex-1 max-w-xl md:max-w-2xl mx-auto px-3 sm:px-5 pb-3 sm:pb-5 [@media(max-height:680px)]:pb-2.5 flex flex-col justify-between items-center text-center pointer-events-none">
              <div className="w-full flex flex-col items-center pt-1.5 sm:pt-2.5 [@media(max-height:680px)]:pt-1 shrink-0">
                <div className="animate-cartoon-title relative inline-flex items-center justify-center rounded-[1.5rem] sm:rounded-[2rem] border-[3px] border-[#101521] bg-gradient-to-b from-[#2F4473] via-[#223257] to-[#16213B] px-5 py-2 sm:px-8 sm:py-3 [@media(max-height:660px)]:px-4 [@media(max-height:660px)]:py-1.5 shadow-[inset_0_3px_0_rgba(255,255,255,0.28),inset_0_-4px_0_rgba(9,13,22,0.55),0_7px_0_#090D16,0_14px_28px_rgba(0,0,0,0.55)] ring-2 ring-inset ring-[#FFD426]/25">
                  {/* Top glossy comic highlight */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-6 sm:inset-x-8 top-1 h-1.5 rounded-full bg-white/15"
                  />
                  {/* Subtle warm center glow behind title */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-1 rounded-[1.25rem] sm:rounded-[1.75rem] bg-[radial-gradient(ellipse_at_center,rgba(255,142,43,0.18)_0%,transparent_72%)]"
                  />
                  {/* Left & right arcade side bumper accents */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-2 sm:-left-2.5 top-1/2 -translate-y-1/2 w-2.5 sm:w-3 h-6 sm:h-8 rounded-lg bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#EA580C] border-[2.5px] border-[#101521] shadow-[0_2px_0_#090D16]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-2 sm:-right-2.5 top-1/2 -translate-y-1/2 w-2.5 sm:w-3 h-6 sm:h-8 rounded-lg bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#EA580C] border-[2.5px] border-[#101521] shadow-[0_2px_0_#090D16]"
                  />
                  {/* 4 corner cartoon brass rivets */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1.5 left-2 sm:top-2 sm:left-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1.5 right-2 sm:top-2 sm:right-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-1.5 left-2 sm:bottom-2 sm:left-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-1.5 right-2 sm:bottom-2 sm:right-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-b from-[#FFF59D] to-[#F59E0B] border border-[#101521]"
                  />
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
                {(() => {
                  const currentMap = ARENA_MAPS.find((m) => m.id === activeMenuMapId) || ARENA_MAPS[0];
                  const currentSkin = SWORD_SKINS.find((s) => s.id === profile.selectedSkin) || SWORD_SKINS[0];
                  const arenaPreviewUrl = getCartoonArenaPreviewUrl(currentMap.id);
                  const swordPreviewUrl = getCartoonSwordPreviewUrl(currentSkin.id);

                  return (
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
                        <span className="w-11 h-11 md:w-12 md:h-12 [@media(max-height:680px)]:w-9 [@media(max-height:680px)]:h-9 rounded-2xl overflow-hidden border-[2.5px] border-[#101521] bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] flex items-center justify-center shadow-[0_2px_0_#0A0E17] group-hover:scale-105 transition-transform shrink-0">
                          <Smile className="w-6 h-6 [@media(max-height:680px)]:w-5 [@media(max-height:680px)]:h-5 text-[#FFFDF7]" />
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
                );
              })()}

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
                      handlePlayOnline();
                    }
                  }}
                  placeholder="Your Name"
                  className="cartoon-well flex-1 min-w-0 h-11 md:h-12 [@media(max-height:680px)]:h-10 px-3 rounded-2xl focus:border-[#FFD426] outline-none text-sm md:text-base font-extrabold text-[#FFFDF7] text-center placeholder:text-slate-400 transition"
                />
                <button
                  type="button"
                  onClick={handlePlayOnline}
                  disabled={joiningOnline}
                  className="cartoon-btn h-11 md:h-12 [@media(max-height:680px)]:h-10 px-6 md:px-7 rounded-2xl bg-gradient-to-b from-[#FF8E2B] via-[#F97316] to-[#EA580C] text-[#FFFDF7] font-display font-bold text-base md:text-lg disabled:opacity-70 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 comic-stroke-sm"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{joiningOnline ? '...' : 'PLAY!'}</span>
                </button>
              </div>

              {/* Play with Friends & Join Actions */}
              <div className="grid grid-cols-2 gap-2 w-full">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.play('click');
                    setRoomModalTab('create');
                    setActiveModal('room');
                  }}
                  className="cartoon-btn-sm h-10 md:h-11 [@media(max-height:680px)]:h-9 px-2 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#082417] font-display text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_2px_0_#064e3b]"
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Play with Friends</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.play('click');
                    setRoomModalTab('join');
                    setActiveModal('room');
                  }}
                  className="cartoon-btn-sm h-10 md:h-11 [@media(max-height:680px)]:h-9 px-2 rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] font-display text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_2px_0_#0369a1]"
                >
                  <UserPlus className="w-4 h-4 shrink-0 text-[#E0F2FE]" />
                  <span>Join with Code</span>
                </button>
              </div>

              {/* Compact Audio Controls Row */}
              <div className="w-full pt-1.5 [@media(max-height:680px)]:pt-1 border-t-2 border-[#101521]/70 [@media(max-height:480px)]:hidden">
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
                <div className="cartoon-card text-xs font-extrabold text-[#34D399] bg-[#143025] px-3 py-1.5 rounded-xl text-center">
                  {inviteToast}
                </div>
              )}

              {adNotice && !activeModal && (
                <div className="cartoon-card text-xs font-extrabold text-amber-200 !bg-[#4A3012] px-3 py-1.5 rounded-xl text-center">
                  {adNotice}
                </div>
              )}

              {/* Bottom Watch Ad Reward Button */}
              <button
                type="button"
                disabled={hasAdblock}
                onClick={() => {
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
                }}
                className="cartoon-btn-sm w-full h-10 md:h-11 [@media(max-height:680px)]:h-9 px-3 rounded-2xl bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B] disabled:opacity-45 disabled:cursor-not-allowed text-[#2E1900] font-display text-xs sm:text-sm md:text-base font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Tv className="w-4 h-4 shrink-0" />
                {!hasAdblock && <GoldCoinIcon className="w-4 h-4 shrink-0" />}
                <span>{hasAdblock ? 'AdBlocker ON' : 'Watch Ad & Earn 250 Coins'}</span>
              </button>
            </div>
          </main>
          </div>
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
            killFeed={killFeed}
            killConfirm={killConfirm}
            killerSpotlight={killerSpotlight}
            banner={banner}
            paused={paused}
            muted={isMuted}
            canInvite={true}
            respawnCountdown={respawnCountdown}
            onCopyInvite={handleCopyInvite}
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
            onActivateNitro={() => localSimRef.current?.activateNitro?.()}
          />

          {/* Lively Cartoon Phase Entry Slam Banner */}
          {entryPhaseBanner && (
            <div
              key={entryPhaseBanner.key}
              className="pointer-events-none fixed left-1/2 top-[30%] z-40 animate-phase-slam flex flex-col items-center text-center select-none"
            >
              <div className="cartoon-panel bg-gradient-to-b from-[#FF8A1E] to-[#EA580C] rounded-3xl px-6 py-2.5 -rotate-2">
                <div className="font-display text-xs sm:text-sm font-bold tracking-widest uppercase text-[#FEF08A] comic-stroke-sm">
                  {entryPhaseBanner.title}
                </div>
                <div className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#FFFDF7] comic-stroke leading-none">
                  {entryPhaseBanner.sub}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Death Screen */}
      {deathData && (
        <DeathScreen
          deathData={deathData}
          bestScore={profile.bestScore}
          deathCount={matchDeathCount}
          autoRespawnPaused={adLoading || Boolean(adPreview)}
          hasAdblock={hasAdblock}
          adNotice={adNotice}
          onAutoRespawn={executeAutoRespawn}
          onWatchAdForCoins={handleDeathOptionalAd}
          onPlayAgain={handlePlayOnline}
          onLeaveArena={handleLeaveMatch}
        />
      )}

      {/* Modals */}

      {activeModal === 'face' && (
        <FaceCustomizerModal
          profile={profile}
          hasAdblock={hasAdblock}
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
          hasAdblock={hasAdblock}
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
          hasAdblock={hasAdblock}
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
          hasAdblock={hasAdblock}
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
          onAuthSynced={syncWithAuthenticatedUser}
          onClose={() => setActiveModal(null)}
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

      <AdPreviewModal
        adState={adPreview}
        onComplete={() => {
          const cb = adPreview?.onSuccess;
          const successText = adPreview?.successBanner;
          setAdPreview(null);
          soundEngine.setSdkMuted(Boolean(crazyGames.muteAudio));
          if (localSimRef.current && screen === 'playing') localSimRef.current.paused = paused;
          cb?.();
          if (successText) handleBanner(successText);
        }}
        onCancel={() => {
          setAdPreview(null);
          soundEngine.setSdkMuted(Boolean(crazyGames.muteAudio));
          if (localSimRef.current && screen === 'playing') localSimRef.current.paused = paused;
        }}
      />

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
          <div className="cartoon-panel animate-cartoon-pop rounded-[2rem] px-7 py-6 sm:px-10 sm:py-8 flex flex-col items-center text-center max-w-sm w-full gap-4">
            <div className="relative flex items-center justify-center">
              {countdownLabel ? (
                <div
                  key={countdownLabel}
                  className={`animate-cartoon-pop w-28 h-28 rounded-full border-[4px] border-[#101521] shadow-[inset_0_5px_0_rgba(255,255,255,0.42),0_7px_0_#090D16] flex items-center justify-center ${
                    countdownLabel === 'GO!'
                      ? 'bg-gradient-to-b from-[#4ADE80] via-[#22C55E] to-[#16A34A]'
                      : 'bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B]'
                  }`}
                >
                  <span
                    className={`font-display font-bold comic-stroke leading-none ${
                      countdownLabel === 'GO!' ? 'text-4xl text-[#FFFDF7]' : 'text-6xl text-[#FFFDF7]'
                    }`}
                  >
                    {countdownLabel}
                  </span>
                </div>
              ) : (
                <div className="animate-cartoon-wobble w-24 h-24 rounded-full bg-gradient-to-b from-[#FF8E2B] via-[#F97316] to-[#EA580C] border-[4px] border-[#101521] shadow-[inset_0_4px_0_rgba(255,255,255,0.4),0_6px_0_#090D16] flex items-center justify-center">
                  <Swords className="w-12 h-12 text-[#FFFDF7] drop-shadow-[0_3px_0_#101521]" />
                </div>
              )}
            </div>

            <div className="flex flex-col items-center">
              <BladeFightLogo size="sm" />
              <p className="mt-2 font-sans text-sm font-semibold text-[#34D399]">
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

      {adLoading && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="cartoon-panel animate-cartoon-pop rounded-3xl px-6 py-5 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-[#FFD426] animate-spin" />
            <div className="font-display text-base font-bold text-[#FFFDF7] comic-stroke-sm">Loading advertisement...</div>
          </div>
        </div>
      )}
    </div>
  );
}
