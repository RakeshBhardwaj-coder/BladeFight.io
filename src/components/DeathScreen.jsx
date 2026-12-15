import { useEffect, useRef, useState } from 'react';
import { Clock, Crosshair, Crown, Flame, LogOut, Play, Skull, Trophy, Zap } from 'lucide-react';
import { GoldCoinIcon, WatchAdIcon } from './CoinUI.jsx';
import { CHARACTERS } from '../data/gameConfig.js';
import { getCharacterFacePreviewUrl } from '../systems/CartoonArt.js';
import { DEFAULT_DEATH_MESSAGE } from '../utils/sanitize.js';
import { RESPAWN_TUNING } from '../../shared/retentionConfig.ts';

function formatTime(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = Math.floor((sec || 0) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function DeathScreen({
  deathData,
  bestScore,
  deathCount = 1,
  autoRespawnPaused = false,
  hasAdblock = false,
  adNotice = '',
  onAutoRespawn,
  onWatchAdForCoins,
  onPlayAgain,
  onLeaveArena,
}) {
  const autoRespawnSec = Math.max(1, RESPAWN_TUNING.AUTO_RESPAWN_COUNTDOWN_SEC || 3);
  const [secondsLeft, setSecondsLeft] = useState(autoRespawnSec);
  const respawnFiredRef = useRef(false);
  const onAutoRespawnRef = useRef(onAutoRespawn);
  onAutoRespawnRef.current = onAutoRespawn;

  const isMatchEnd = Boolean(deathData?.isMatchEnd);
  const isVictory = Boolean(deathData?.isVictory);
  const respawnLocked = !isMatchEnd && deathData?.canRespawn === false;
  const shouldAutoRespawn = Boolean(deathData && !isMatchEnd && !respawnLocked);

  const triggerInstantRespawn = () => {
    if (!shouldAutoRespawn || respawnFiredRef.current) return;
    respawnFiredRef.current = true;
    onAutoRespawnRef.current?.();
  };

  // Reset brisk automatic respawn countdown on each new death
  useEffect(() => {
    respawnFiredRef.current = false;
    setSecondsLeft(autoRespawnSec);
  }, [deathData, autoRespawnSec]);

  // Space / Enter keyboard shortcut for instant zero-friction respawn
  useEffect(() => {
    if (!shouldAutoRespawn || autoRespawnPaused || !RESPAWN_TUNING.INSTANT_RESPAWN_ENABLED) return undefined;
    const onKeyDown = (e) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (!respawnFiredRef.current) {
          respawnFiredRef.current = true;
          onAutoRespawnRef.current?.();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shouldAutoRespawn, autoRespawnPaused]);

  // Run brisk automatic respawn countdown (pauses only while an optional rewarded ad is open)
  useEffect(() => {
    if (!shouldAutoRespawn || autoRespawnPaused) return undefined;
    if (secondsLeft <= 0) {
      if (!respawnFiredRef.current) {
        respawnFiredRef.current = true;
        onAutoRespawnRef.current?.();
      }
      return undefined;
    }
    const timer = setTimeout(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [shouldAutoRespawn, autoRespawnPaused, secondsLeft]);

  if (!deathData) return null;

  const featuredCharId = isMatchEnd ? deathData.winnerCharacterId : deathData.killerCharacterId;
  const featuredChar = CHARACTERS.find((c) => c.id === featuredCharId) || CHARACTERS[0];
  const isNewRecord = (deathData.score || 0) > (bestScore || 0);

  // Offer optional rewarded ad only after every 2nd death (never on every death)
  const showOptionalAd = shouldAutoRespawn && deathCount >= 2 && deathCount % 2 === 0 && !hasAdblock;

  return (
    <div className="fixed inset-0 z-50 bg-[#090D16]/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        className={`cartoon-panel animate-cartoon-pop my-auto w-full max-w-md md:max-w-lg max-h-[94dvh] overflow-y-auto custom-scroll rounded-3xl p-5 sm:p-6 md:p-7 [@media(max-height:680px)]:p-4 text-center relative ${
          isVictory
            ? '!border-[#FFD426]'
            : isMatchEnd
            ? '!border-[#38BDF8]'
            : '!border-[#FB7185]'
        }`}
      >
        {/* Title Badge */}
        {isMatchEnd ? (
          <div
            className={`cartoon-btn-sm relative inline-flex items-center gap-2 px-4 py-1.5 rounded-full font-display font-bold text-xs uppercase tracking-wider mb-4 [@media(max-height:680px)]:mb-2.5 ${
              isVictory ? 'bg-[#FFD426] text-[#2E1900]' : 'bg-[#38BDF8] text-[#082032]'
            }`}
          >
            <Crown className={`w-4 h-4 ${isVictory ? 'animate-bounce' : ''}`} />
            <span>{isVictory ? '#1 Victory · Only One Winner' : 'Match Ended · 1 Winner'}</span>
          </div>
        ) : (
          <div className="cartoon-btn-sm relative inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#EF4444] text-[#FFFDF7] font-display font-bold text-xs uppercase tracking-wider mb-4 [@media(max-height:680px)]:mb-2.5 comic-stroke-sm">
            <Skull className="w-4 h-4 animate-pulse" />
            <span>{respawnLocked ? 'Eliminated · Final 30s' : 'Defeated'}</span>
          </div>
        )}

        {/* Spotlight Card */}
        <div className="cartoon-card rounded-3xl p-4 [@media(max-height:680px)]:p-3 mb-4 [@media(max-height:680px)]:mb-3 text-center">
          <div className="flex items-center justify-center gap-3.5 mb-3 [@media(max-height:680px)]:mb-2">
            <img
              src={featuredChar.portrait || getCharacterFacePreviewUrl(featuredChar.id)}
              alt={featuredChar.name}
              referrerPolicy="no-referrer"
              className="w-16 h-16 [@media(max-height:680px)]:w-12 [@media(max-height:680px)]:h-12 rounded-full object-cover border-[3px] border-[#101521] bg-[#141C2E] shadow-[0_3px_0_#0A0E17] shrink-0"
            />
            <div className="font-sans font-bold text-xl text-[#FFFDF7] text-left">
              {isMatchEnd ? deathData.winnerName || 'Blade Champion' : deathData.killerName}
            </div>
          </div>

          <div className="cartoon-well rounded-2xl px-4 py-2.5 [@media(max-height:680px)]:py-2">
            <p className="font-sans text-sm font-semibold text-[#FFD426]">
              "{deathData.deathMessage || (isVictory ? 'Undisputed Arena Champion!' : DEFAULT_DEATH_MESSAGE)}"
            </p>
          </div>
        </div>

        {isNewRecord && (
          <div className="cartoon-btn-sm mb-4 [@media(max-height:680px)]:mb-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl bg-[#FFD426] text-[#2E1900] text-xs font-extrabold animate-bounce">
            <Trophy className="w-4 h-4" />
            <span>New Personal Best Record!</span>
          </div>
        )}

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-3 [@media(max-height:680px)]:gap-2 mb-5 [@media(max-height:680px)]:mb-3">
          <div className="cartoon-card rounded-2xl p-3.5 text-center">
            <div className="text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1 flex items-center justify-center gap-1">
              <Clock className="w-3.5 h-3.5 text-sky-300" />
              <span>Match Time</span>
            </div>
            <div className="font-display text-xl font-bold text-[#FFFDF7] tracking-wide comic-stroke-sm">
              {formatTime(deathData.survivalTime)}
            </div>
          </div>

          <div className="cartoon-card rounded-2xl p-3.5 text-center">
            <div className="text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1 flex items-center justify-center gap-1">
              <Trophy className="w-3.5 h-3.5 text-[#FFD426]" />
              <span>Score</span>
            </div>
            <div className="font-display text-xl font-bold text-[#FF8A1E] tracking-wide comic-stroke-sm">
              {deathData.score || 0}
            </div>
          </div>

          <div className="cartoon-card rounded-2xl p-3.5 text-center">
            <div className="text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1 flex items-center justify-center gap-1">
              <Skull className="w-3.5 h-3.5 text-rose-400" />
              <span>Kills</span>
            </div>
            <div className="font-display text-xl font-bold text-rose-300 tracking-wide flex items-center justify-center gap-1 comic-stroke-sm">
              {deathData.kills || 0}
            </div>
          </div>

          <div className="cartoon-card !bg-[#3D2E14] rounded-2xl p-3.5 text-center">
            <div className="text-[11px] font-extrabold text-[#FEF08A] uppercase tracking-wider mb-1 flex items-center justify-center gap-1.5">
              <GoldCoinIcon className="w-4 h-4" />
              <span>Coins Earned</span>
            </div>
            <div className="font-display text-xl font-bold text-[#FFD426] tracking-wide flex items-center justify-center gap-1 comic-stroke-sm">
              +{deathData.coins || 0}
            </div>
          </div>
        </div>

        {/* Run Highlights (Streak / Clutch) & Next Arena Hook */}
        {((deathData.bestStreak || 0) >= 2 || (deathData.clutchKills || 0) > 0 || deathData.activeHookLabel) && (
          <div className="flex flex-wrap items-center justify-center gap-2 mb-4 [@media(max-height:680px)]:mb-2.5">
            {(deathData.bestStreak || 0) >= 2 && (
              <div className="cartoon-card rounded-xl px-2.5 py-1 flex items-center gap-1.5 text-[11px] font-extrabold text-amber-200">
                <Flame className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
                <span className="font-mono-num">Best Streak: {deathData.bestStreak}x</span>
              </div>
            )}
            {(deathData.clutchKills || 0) > 0 && (
              <div className="cartoon-card rounded-xl px-2.5 py-1 flex items-center gap-1.5 text-[11px] font-extrabold text-pink-200">
                <Zap className="w-3.5 h-3.5 text-[#F472B6] shrink-0" />
                <span className="font-mono-num">Clutch Outplays: {deathData.clutchKills}</span>
              </div>
            )}
            {shouldAutoRespawn && deathData.activeHookLabel && (
              <div className="cartoon-card !bg-[#12263C] !border-[#38BDF8]/70 rounded-xl px-3 py-1 flex items-center gap-1.5 text-[11px] font-extrabold text-sky-200 max-w-full">
                <Crosshair className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                <span className="truncate">Live Next: {deathData.activeHookLabel}</span>
              </div>
            )}
          </div>
        )}

        {adNotice && !isMatchEnd && !respawnLocked && (
          <div className="cartoon-card !bg-[#4A3012] mb-4 px-3.5 py-2.5 rounded-2xl text-xs font-bold text-amber-200">
            {adNotice}
          </div>
        )}

        {respawnLocked && (
          <div className="cartoon-card !bg-[#4A1C28] mb-4 px-3.5 py-2.5 rounded-2xl text-xs font-extrabold text-rose-200">
            Final 30 seconds — respawn is locked so only 1 survivor wins!
          </div>
        )}

        {/* Action / Fast Respawn Area */}
        {isMatchEnd || respawnLocked ? (
          <div className="flex flex-col gap-3">
            {onPlayAgain && (
              <button
                onClick={onPlayAgain}
                className="cartoon-btn w-full h-13 rounded-2xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer comic-stroke-sm"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Play New Match</span>
              </button>
            )}
            <button
              onClick={onLeaveArena}
              className="cartoon-btn-sm w-full h-12 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-slate-200 hover:text-white font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0 text-rose-400" />
              <span>Leave Arena</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {/* Instant Zero-Friction Respawn Primary Button + Brisk Auto-Respawn Counter */}
            {RESPAWN_TUNING.INSTANT_RESPAWN_ENABLED && !autoRespawnPaused ? (
              <button
                type="button"
                onClick={triggerInstantRespawn}
                className="cartoon-btn w-full py-3 px-4 rounded-2xl bg-gradient-to-b from-[#34D399] via-[#10B981] to-[#059669] text-[#052014] flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 text-left min-w-0">
                  <Play className="w-5 h-5 fill-current shrink-0" />
                  <div className="min-w-0">
                    <div className="font-display text-base font-black leading-tight">
                      Respawn Now
                    </div>
                    <div className="text-[11px] font-extrabold text-[#052E16]/85 leading-tight">
                      Tap or press Space · Auto-drop in {secondsLeft}s
                    </div>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-[2.5px] border-[#101521] shadow-[0_2px_0_#0A0E17] flex items-center justify-center shrink-0">
                  <span className="font-mono-num text-xl font-black text-[#2E1900]">
                    {secondsLeft}s
                  </span>
                </div>
              </button>
            ) : (
              <div className="cartoon-card !bg-gradient-to-b !from-[#1A3B31] !to-[#112620] !border-[#34D399] rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-left min-w-0">
                  <div className="font-display text-base font-bold text-[#FFFDF7] comic-stroke-sm">
                    {autoRespawnPaused ? 'Bonus Ad Active' : 'Respawning Automatically'}
                  </div>
                  <div className="text-xs font-bold text-[#A7F3D0]">
                    {autoRespawnPaused
                      ? 'You will respawn right after your reward'
                      : 'Get ready to jump back into battle'}
                  </div>
                </div>
                <div className="w-13 h-13 rounded-2xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-[3px] border-[#101521] shadow-[0_3px_0_#0A0E17] flex items-center justify-center shrink-0">
                  <span className="font-mono-num text-2xl font-black text-[#2E1900]">
                    {secondsLeft}s
                  </span>
                </div>
              </div>
            )}

            {/* Optional Rewarded Ad Offered Every 2 Deaths for Extra Coins */}
            {showOptionalAd && onWatchAdForCoins && (
              <button
                type="button"
                onClick={onWatchAdForCoins}
                className="cartoon-btn w-full py-3 px-4 rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <WatchAdIcon className="w-5 h-5 shrink-0" />
                <GoldCoinIcon className="w-5 h-5 shrink-0" />
                <span>Watch Ad &amp; Earn 250 Coins</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLeaveArena}
              className="cartoon-btn-sm w-full h-11 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-slate-200 hover:text-white font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0 text-rose-400" />
              <span>Leave Arena</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
