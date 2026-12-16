import { useEffect, useRef, useState } from 'react';
import { Check, Clock, Crosshair, Crown, Flame, LogOut, Play, Share2, Skull, Trophy, Zap } from 'lucide-react';
import { GoldCoinIcon } from './CoinUI.jsx';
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
  adNotice = '',
  onAutoRespawn,
  onPlayAgain,
  onShareGame,
  onLeaveArena,
  gamepadConnected = false,
}) {
  const autoRespawnSec = Math.max(1, RESPAWN_TUNING.AUTO_RESPAWN_COUNTDOWN_SEC || 3);
  const [secondsLeft, setSecondsLeft] = useState(autoRespawnSec);
  const [shareCopied, setShareCopied] = useState(false);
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

  useEffect(() => {
    respawnFiredRef.current = false;
    setSecondsLeft(autoRespawnSec);
  }, [deathData, autoRespawnSec]);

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
  const topStandings = Array.isArray(deathData.standings) ? deathData.standings.slice(0, 3) : [];
  const winnerDisplayName = deathData.winnerName || 'Blade Champion';

  return (
    <div className="fixed inset-0 z-50 bg-[#090D16]/88 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div
        className={`cartoon-panel animate-cartoon-pop my-auto w-full max-w-md md:max-w-lg [@media(max-height:560px)]:max-w-2xl max-h-[96dvh] overflow-y-auto custom-scroll rounded-3xl p-4 sm:p-6 [@media(max-height:560px)]:p-3 text-center relative ${
          isVictory
            ? '!border-[#FFD426]'
            : isMatchEnd
            ? '!border-[#38BDF8]'
            : '!border-[#FB7185]'
        }`}
      >
        {/* Adaptive Grid: Single column on Desktop/Portrait, Side-by-Side 2-Column on Mobile Landscape (Zero Scrolling!) */}
        <div className="flex flex-col [@media(max-height:560px)]:grid [@media(max-height:560px)]:grid-cols-[1.15fr_0.95fr] [@media(max-height:560px)]:gap-3 [@media(max-height:560px)]:items-center">
          {/* LEFT / TOP COLUMN: Winner Announcement or Killer Spotlight + Stats */}
          <div className="flex flex-col items-center w-full">
            {/* Title Badge */}
            {isMatchEnd ? (
              <div
                className={`cartoon-btn-sm relative inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full font-display font-bold text-xs uppercase tracking-wider mb-2.5 [@media(max-height:560px)]:mb-1.5 ${
                  isVictory ? 'bg-[#FFD426] text-[#2E1900]' : 'bg-[#38BDF8] text-[#082032]'
                }`}
              >
                <Crown className={`w-4 h-4 shrink-0 ${isVictory ? 'animate-bounce' : ''}`} />
                <span>{isVictory ? '#1 Victory · Arena Champion!' : 'Arena Winner Announced'}</span>
              </div>
            ) : (
              <div className="cartoon-btn-sm relative inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#EF4444] text-[#FFFDF7] font-display font-bold text-xs uppercase tracking-wider mb-2.5 [@media(max-height:560px)]:mb-1.5 comic-stroke-sm">
                <Skull className="w-4 h-4 animate-pulse shrink-0" />
                <span>{respawnLocked ? 'Eliminated · Final 30s' : 'Defeated'}</span>
              </div>
            )}

            {/* Spotlight Card (Clearly announces Arena Winner Name on Match End) */}
            <div
              className={`cartoon-card w-full rounded-2xl sm:rounded-3xl p-3 sm:p-4 [@media(max-height:560px)]:p-2.5 mb-3 [@media(max-height:560px)]:mb-2 text-center ${
                isMatchEnd ? '!bg-gradient-to-b !from-[#223254] !to-[#141E36] !border-[#FFD426]/70' : ''
              }`}
            >
              <div className="flex items-center justify-center gap-3 mb-2 [@media(max-height:560px)]:mb-1.5">
                <div className="relative shrink-0">
                  <img
                    src={featuredChar.portrait || getCharacterFacePreviewUrl(featuredChar.id)}
                    alt={featuredChar.name}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 sm:w-16 sm:h-16 [@media(max-height:560px)]:w-11 [@media(max-height:560px)]:h-11 rounded-full object-cover border-[3px] border-[#101521] bg-[#141C2E] shadow-[0_3px_0_#0A0E17]"
                  />
                  {isMatchEnd && (
                    <span className="absolute -top-2 -right-1.5 w-6 h-6 rounded-full bg-[#FFD426] border-2 border-[#101521] flex items-center justify-center shadow">
                      <Crown className="w-3.5 h-3.5 text-[#2E1900]" />
                    </span>
                  )}
                </div>
                <div className="text-left min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-wider text-[#FFD426] leading-none mb-0.5">
                    {isMatchEnd ? (isVictory ? 'You Won The Arena!' : 'Arena Winner') : 'Eliminated By'}
                  </div>
                  <div className="font-display font-bold text-lg sm:text-xl [@media(max-height:560px)]:text-base text-[#FFFDF7] truncate comic-stroke-sm leading-tight">
                    {isMatchEnd ? winnerDisplayName : deathData.killerName || 'Rival'}
                  </div>
                </div>
              </div>

              <div className="cartoon-well rounded-xl sm:rounded-2xl px-3 py-1.5 sm:py-2 [@media(max-height:560px)]:py-1">
                <p className="font-sans text-xs sm:text-sm [@media(max-height:560px)]:text-[11px] font-semibold text-[#FFD426] truncate">
                  &ldquo;{deathData.deathMessage || (isVictory ? 'Undisputed Arena Champion!' : isMatchEnd ? `${winnerDisplayName} won the arena!` : DEFAULT_DEATH_MESSAGE)}&rdquo;
                </p>
              </div>
            </div>

            {isNewRecord && (
              <div className="cartoon-btn-sm mb-2.5 [@media(max-height:560px)]:mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FFD426] text-[#2E1900] text-[11px] font-extrabold">
                <Trophy className="w-3.5 h-3.5 shrink-0" />
                <span>New Personal Best!</span>
              </div>
            )}

            {/* Compact Stats Grid (4-across in mobile landscape, 2x2 in portrait/desktop) */}
            <div className="w-full grid grid-cols-2 [@media(max-height:560px)]:grid-cols-4 gap-2 sm:gap-2.5 [@media(max-height:560px)]:gap-1.5 mb-3 [@media(max-height:560px)]:mb-0">
              <div className="cartoon-card rounded-xl sm:rounded-2xl p-2 sm:p-3 [@media(max-height:560px)]:p-1.5 text-center">
                <div className="text-[9.5px] sm:text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wider flex items-center justify-center gap-1">
                  <Clock className="w-3 h-3 text-sky-300 shrink-0" />
                  <span>Time</span>
                </div>
                <div className="font-display text-base sm:text-xl [@media(max-height:560px)]:text-sm font-bold text-[#FFFDF7] font-mono-num comic-stroke-sm">
                  {formatTime(deathData.survivalTime)}
                </div>
              </div>

              <div className="cartoon-card rounded-xl sm:rounded-2xl p-2 sm:p-3 [@media(max-height:560px)]:p-1.5 text-center">
                <div className="text-[9.5px] sm:text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wider flex items-center justify-center gap-1">
                  <Trophy className="w-3 h-3 text-[#FFD426] shrink-0" />
                  <span>Score</span>
                </div>
                <div className="font-display text-base sm:text-xl [@media(max-height:560px)]:text-sm font-bold text-[#FF8A1E] font-mono-num comic-stroke-sm">
                  {deathData.score || 0}
                </div>
              </div>

              <div className="cartoon-card rounded-xl sm:rounded-2xl p-2 sm:p-3 [@media(max-height:560px)]:p-1.5 text-center">
                <div className="text-[9.5px] sm:text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wider flex items-center justify-center gap-1">
                  <Skull className="w-3 h-3 text-rose-400 shrink-0" />
                  <span>Kills</span>
                </div>
                <div className="font-display text-base sm:text-xl [@media(max-height:560px)]:text-sm font-bold text-rose-300 font-mono-num comic-stroke-sm">
                  {deathData.kills || 0}
                </div>
              </div>

              <div className="cartoon-card !bg-[#3D2E14] rounded-xl sm:rounded-2xl p-2 sm:p-3 [@media(max-height:560px)]:p-1.5 text-center">
                <div className="text-[9.5px] sm:text-[10.5px] font-extrabold text-[#FEF08A] uppercase tracking-wider flex items-center justify-center gap-1">
                  <GoldCoinIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Coins</span>
                </div>
                <div className="font-display text-base sm:text-xl [@media(max-height:560px)]:text-sm font-bold text-[#FFD426] font-mono-num comic-stroke-sm">
                  +{deathData.coins || 0}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT / BOTTOM COLUMN: Immediately Visible Respawn / Play Again Controls + Standings */}
          <div className="flex flex-col gap-2 w-full">
            {/* Top-3 Arena Podium Standings on Match End */}
            {isMatchEnd && topStandings.length > 0 && (
              <div className="cartoon-well rounded-2xl p-2 text-left space-y-1">
                <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-400 px-1">
                  Top Arena Standings
                </div>
                {topStandings.map((entry, idx) => (
                  <div
                    key={entry.id || `${entry.name}_${idx}`}
                    className={`flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-xs font-extrabold ${
                      idx === 0 ? 'bg-[#FFD426]/15 text-[#FEF08A]' : 'text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="font-mono-num text-[10px] w-4 text-center text-[#FFD426]">#{idx + 1}</span>
                      <span className="truncate">{entry.name}</span>
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-300 shrink-0">
                      {entry.kills || 0}K · {entry.score || 0}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Run Highlights (Streak / Clutch) & Next Arena Hook */}
            {!isMatchEnd && ((deathData.bestStreak || 0) >= 2 || (deathData.clutchKills || 0) > 0 || deathData.activeHookLabel) && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {(deathData.bestStreak || 0) >= 2 && (
                  <div className="cartoon-card rounded-xl px-2 py-0.5 flex items-center gap-1 text-[10.5px] font-extrabold text-amber-200">
                    <Flame className="w-3 h-3 text-[#FBBF24] shrink-0" />
                    <span className="font-mono-num">Streak: {deathData.bestStreak}x</span>
                  </div>
                )}
                {(deathData.clutchKills || 0) > 0 && (
                  <div className="cartoon-card rounded-xl px-2 py-0.5 flex items-center gap-1 text-[10.5px] font-extrabold text-pink-200">
                    <Zap className="w-3 h-3 text-[#F472B6] shrink-0" />
                    <span className="font-mono-num">Clutch: {deathData.clutchKills}</span>
                  </div>
                )}
                {shouldAutoRespawn && deathData.activeHookLabel && (
                  <div className="cartoon-card !bg-[#12263C] !border-[#38BDF8]/70 rounded-xl px-2.5 py-0.5 flex items-center gap-1 text-[10.5px] font-extrabold text-sky-200 max-w-full">
                    <Crosshair className="w-3 h-3 text-[#38BDF8] shrink-0" />
                    <span className="truncate">{deathData.activeHookLabel}</span>
                  </div>
                )}
              </div>
            )}

            {adNotice && !isMatchEnd && !respawnLocked && (
              <div className="cartoon-card !bg-[#4A3012] px-3 py-1.5 rounded-xl text-[11px] font-bold text-amber-200">
                {adNotice}
              </div>
            )}

            {respawnLocked && (
              <div className="cartoon-card !bg-[#4A1C28] px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-rose-200">
                Final 30s — respawn locked until 1 survivor wins!
              </div>
            )}

            {/* Action / Fast Respawn Area (Always Above the Fold — Zero Scrolling!) */}
            {isMatchEnd || respawnLocked ? (
              <div className="flex flex-col gap-2">
                {onPlayAgain && (
                  <button
                    type="button"
                    onClick={onPlayAgain}
                    className="cartoon-btn arcade-play-btn w-full h-12 [@media(max-height:560px)]:h-11 rounded-2xl flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="relative z-10 w-5 h-5 fill-[#FEF08A] text-[#1A0B02] stroke-[2.2] drop-shadow-[0_1.5px_0_#090D16] shrink-0" />
                    <span className="relative z-10 arcade-play-text text-base sm:text-lg leading-none">
                      Play New Match
                    </span>
                  </button>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onLeaveArena}
                    className="cartoon-btn-sm flex-1 h-11 [@media(max-height:560px)]:h-10 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-slate-200 hover:text-white font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>Leave Arena</span>
                  </button>
                  {onShareGame && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onShareGame();
                        setShareCopied(true);
                        setTimeout(() => setShareCopied(false), 2000);
                      }}
                      className="cartoon-btn-sm px-4 h-11 [@media(max-height:560px)]:h-10 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] font-display font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {shareCopied ? <Check className="w-4 h-4 shrink-0" /> : <Share2 className="w-4 h-4 shrink-0" />}
                      <span>{shareCopied ? 'Copied!' : 'Share'}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {RESPAWN_TUNING.INSTANT_RESPAWN_ENABLED && !autoRespawnPaused ? (
                  <button
                    type="button"
                    onClick={triggerInstantRespawn}
                    className="cartoon-btn w-full py-2.5 px-3.5 [@media(max-height:560px)]:py-2 rounded-2xl bg-gradient-to-b from-[#34D399] via-[#10B981] to-[#059669] text-[#052014] flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-left min-w-0">
                      <Play className="w-5 h-5 fill-current shrink-0" />
                      <div className="min-w-0">
                        <div className="font-display text-base [@media(max-height:560px)]:text-sm font-black leading-tight">
                          Respawn Now
                        </div>
                        <div className="text-[10.5px] font-extrabold text-[#052E16]/85 leading-tight truncate">
                          {gamepadConnected
                            ? `Press A · Auto in ${secondsLeft}s`
                            : `Tap or Space · Auto in ${secondsLeft}s`}
                        </div>
                      </div>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-[2.5px] border-[#101521] shadow-[0_2px_0_#0A0E17] flex items-center justify-center shrink-0">
                      <span className="font-mono-num text-lg font-black text-[#2E1900]">
                        {secondsLeft}s
                      </span>
                    </div>
                  </button>
                ) : (
                  <div className="cartoon-card !bg-gradient-to-b !from-[#1A3B31] !to-[#112620] !border-[#34D399] rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                    <div className="text-left min-w-0">
                      <div className="font-display text-sm font-bold text-[#FFFDF7] comic-stroke-sm">
                        Respawning Automatically
                      </div>
                      <div className="text-[11px] font-bold text-[#A7F3D0]">
                        Jumping back into battle
                      </div>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-[2.5px] border-[#101521] flex items-center justify-center shrink-0">
                      <span className="font-mono-num text-lg font-black text-[#2E1900]">
                        {secondsLeft}s
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onLeaveArena}
                    className="cartoon-btn-sm flex-1 h-10 [@media(max-height:560px)]:h-9 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-slate-200 hover:text-white font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>Leave Arena</span>
                  </button>
                  {onShareGame && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onShareGame();
                        setShareCopied(true);
                        setTimeout(() => setShareCopied(false), 2000);
                      }}
                      className="cartoon-btn-sm px-3.5 h-10 [@media(max-height:560px)]:h-9 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {shareCopied ? <Check className="w-4 h-4 shrink-0" /> : <Share2 className="w-4 h-4 shrink-0" />}
                      <span>{shareCopied ? 'Copied!' : 'Share'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
