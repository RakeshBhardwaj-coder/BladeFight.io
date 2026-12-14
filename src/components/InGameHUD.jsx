import { Clock, Crown, Flame, Pause, Play, Shield, Skull, Swords, Volume2, VolumeX, LogOut, UserPlus, Users, Zap } from 'lucide-react';
import { GoldCoinIcon } from './CoinUI.jsx';
import {
  CHARACTERS,
  FINAL_SHOWDOWN_REMAINING_SECONDS,
  MATCH_DURATION_SECONDS,
  ZONE_SHRINK_AT_REMAINING_SECONDS,
  resolvePlayerColorTheme,
} from '../data/gameConfig.js';
import { getCharacterFacePreviewUrl } from '../systems/CartoonArt.js';

function formatTime(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = Math.floor((sec || 0) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function InGameHUD({
  hud,
  killFeed,
  killConfirm,
  killerSpotlight,
  banner,
  paused,
  muted,
  canInvite,
  onCopyInvite,
  onOpenRoomModal,
  onBoostChange,
  onTogglePause,
  onToggleMute,
  onLeaveMatch,
  respawnCountdown = null,
}) {
  const xpPct = Math.max(0, Math.min(100, ((hud?.xp || 0) / Math.max(1, hud?.xpToNext || 1)) * 100));
  const swordCount = Math.max(0, hud?.swordCount ?? 2);
  const lowBlades = swordCount <= 1;
  const remainingSec = hud?.remainingTime ?? Math.max(0, MATCH_DURATION_SECONDS - (hud?.matchTime || 0));
  const isFinalShowdown = remainingSec <= FINAL_SHOWDOWN_REMAINING_SECONDS;
  const isShrinking = remainingSec <= ZONE_SHRINK_AT_REMAINING_SECONDS;
  const shrinkInSec = Math.max(0, remainingSec - ZONE_SHRINK_AT_REMAINING_SECONDS);
  const aliveCount = hud?.aliveCount ?? (Array.isArray(hud?.players) ? hud.players.filter((p) => p.alive).length : 0);
  const nitroVal = Math.max(0, Math.min(100, hud?.nitro ?? 100));
  const isBoosting = Boolean(hud?.boosting);
  const vfxTheme = resolvePlayerColorTheme(hud?.characterId, hud?.colorTheme);

  const outsideZoneRemaining = Math.max(0, hud?.outsideZoneRemaining ?? 0);
  const outsideZoneElapsed = Math.max(0, hud?.outsideZoneTimer ?? 0);
  const isOutsideZone = Boolean(hud?.alive && outsideZoneElapsed > 0.01);
  const spawnProtectRemaining = Math.max(0, hud?.spawnProtectTimer ?? 0);
  const isSpawnProtected = Boolean(hud?.alive && spawnProtectRemaining > 0.05);

  return (
    <div className="pointer-events-none fixed inset-0 z-30 isolate flex flex-col justify-between p-2 sm:p-3 md:p-4 [@media(max-height:520px)]:p-1.5">
      {/* Top HUD Bar: Non-overlapping 3-zone responsive layout */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 sm:gap-2.5 md:gap-3 w-full">
        {/* Top-left: Blades & Compact Mobile Kills/Coins */}
        <div className="flex flex-col gap-1.5 justify-self-start">
          <div
            className={`cartoon-card w-28 sm:w-32 md:w-40 lg:w-44 [@media(max-height:520px)]:w-24 rounded-2xl p-2 sm:p-2 md:p-2.5 [@media(max-height:520px)]:p-1.5 ${
              lowBlades ? '!bg-[#4C2217]' : ''
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-bold flex items-center gap-1 text-[#FFD426] comic-stroke-sm">
                <Swords className="w-4 h-4 shrink-0" />
                <span className="font-display font-bold text-sm sm:text-sm md:text-base [@media(max-height:520px)]:text-xs">{swordCount}</span>
              </span>
              <span className={`text-[10px] font-extrabold uppercase tracking-wide ${lowBlades ? 'text-rose-300' : 'text-slate-300'}`}>
                {lowBlades ? 'Low!' : 'Blades'}
              </span>
            </div>
            <div className="cartoon-well h-1.5 sm:h-2 w-full rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#FF9F1C] to-[#FFD426] transition-[width] duration-150"
                style={{ width: `${xpPct}%` }}
              />
            </div>
          </div>

          {/* Mobile Compact Kills & Coins (shown below Blades on < sm screens) */}
          <div className="cartoon-card flex sm:hidden items-center justify-between gap-2 w-28 rounded-xl px-2.5 py-1 text-[11px] font-extrabold">
            <span className="flex items-center gap-1 text-[#FFFDF7] font-mono-num">
              <Skull className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>{hud?.kills ?? 0}</span>
            </span>
            <span className="flex items-center gap-1 text-[#FEF08A] font-mono-num">
              <GoldCoinIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{(hud?.coins ?? 0).toLocaleString()}</span>
            </span>
          </div>

          {/* Active Buffs (Compact) */}
          {(((hud?.shieldCount ?? 0) > 0 && (hud?.shieldTimer ?? 0) > 0) || (hud?.speedBoostTimer ?? 0) > 0) && (
            <div className="cartoon-card w-28 sm:w-32 md:w-40 lg:w-44 [@media(max-height:520px)]:w-28 rounded-2xl p-1.5 sm:p-2 flex flex-col gap-1 text-[10px] sm:text-xs">
              {(hud?.shieldCount ?? 0) > 0 && (hud?.shieldTimer ?? 0) > 0 && (
                <div className="flex items-center justify-between font-bold" style={{ color: vfxTheme.brightCss }}>
                  <span className="flex items-center gap-1">
                    <Shield className="w-3 h-3 sm:w-3.5 sm:h-3.5" style={{ color: vfxTheme.cssHex }} />
                    <span>Shield ({hud.shieldCount})</span>
                  </span>
                  <span className="font-mono-num">{(hud.shieldTimer || 0).toFixed(0)}s</span>
                </div>
              )}
              {(hud?.speedBoostTimer ?? 0) > 0 && (
                <div className="flex items-center justify-between text-emerald-300 font-bold">
                  <span className="flex items-center gap-1">
                    <Zap className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>Speed</span>
                  </span>
                  <span className="font-mono-num">{(hud.speedBoostTimer || 0).toFixed(0)}s</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-Center: Compact Cartoon Match Countdown Timer + Safe Zone / Spawn Shield */}
        <div className="flex flex-col items-center gap-1.5 justify-self-center">
          <div
            className={`cartoon-card rounded-2xl px-2.5 sm:px-3 md:px-4 py-1 sm:py-1.5 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:py-1 flex items-center gap-1.5 sm:gap-2 md:gap-2.5 transition-colors ${
              isFinalShowdown
                ? '!bg-[#5C1A29] !border-rose-400'
                : isShrinking
                ? '!bg-[#4A3012] !border-amber-400'
                : ''
            }`}
          >
            <Clock
              className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                isFinalShowdown ? 'text-rose-300' : isShrinking ? 'text-amber-300' : 'text-sky-300'
              }`}
            />
            <span
              className={`font-display font-bold text-xs sm:text-sm md:text-base [@media(max-height:520px)]:text-xs tracking-wide comic-stroke-sm ${
                isFinalShowdown ? 'text-rose-200' : isShrinking ? 'text-amber-200' : 'text-[#FFFDF7]'
              }`}
            >
              {formatTime(remainingSec)}
            </span>
            <span className="text-slate-600 hidden md:inline font-black">|</span>
            {isFinalShowdown ? (
              <span className="hidden md:inline text-[10px] lg:text-xs font-extrabold uppercase tracking-wider text-rose-200 whitespace-nowrap">
                1 Winner · {aliveCount}
              </span>
            ) : isShrinking ? (
              <span className="hidden md:inline text-[10px] lg:text-xs font-extrabold uppercase tracking-wider text-amber-200 whitespace-nowrap">
                Shrinking
              </span>
            ) : (
              <span className="hidden md:inline [@media(max-height:520px)]:hidden text-[10px] font-extrabold uppercase tracking-wider text-slate-300 whitespace-nowrap">
                Shrink {formatTime(shrinkInSec)}
              </span>
            )}
          </div>

          {isOutsideZone && (
            <div className="cartoon-card !bg-[#4A2511] rounded-2xl px-3 py-1 flex flex-col gap-1 min-w-[156px] sm:min-w-[186px]">
              <div className="flex items-center justify-between gap-2 text-[10px] sm:text-xs font-extrabold text-amber-200">
                <span className="uppercase tracking-wider">Return to Zone</span>
                <span className="font-mono-num text-[#FFFDF7]">{outsideZoneRemaining.toFixed(1)}s</span>
              </div>
              <div className="cartoon-well h-1.5 sm:h-2 w-full rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#FFD426] to-[#FF6B1A] transition-[width] duration-75"
                  style={{ width: `${Math.max(0, Math.min(100, (outsideZoneRemaining / 5) * 100))}%` }}
                />
              </div>
            </div>
          )}

          {isSpawnProtected && !respawnCountdown && (
            <div className="cartoon-card !bg-[#11314A] !border-[#38BDF8] rounded-2xl px-3 py-1 flex items-center gap-1.5 text-[11px] sm:text-xs font-extrabold text-sky-200">
              <Shield className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span>Invulnerable</span>
              <span className="font-mono-num text-[#FFFDF7]">{spawnProtectRemaining.toFixed(1)}s</span>
            </div>
          )}
        </div>

        {/* Top-right: Kills, Coins, Friends, Mute, Pause */}
        <div className="flex items-center gap-1 sm:gap-1.5 md:gap-2 pointer-events-auto justify-self-end">
          <div className="cartoon-card hidden sm:flex [@media(max-height:520px)]:py-1 [@media(max-height:520px)]:px-2.5 items-center gap-2 md:gap-2.5 rounded-2xl px-2.5 md:px-3.5 py-1 md:py-1.5 text-xs font-extrabold">
            <span className="flex items-center gap-1 text-[#FFFDF7] font-mono-num">
              <Skull className="w-3.5 h-3.5 md:w-4 md:h-4 text-rose-400" />
              {hud?.kills ?? 0}
            </span>
            <span className="text-slate-600">|</span>
            <span className="flex items-center gap-1 md:gap-1.5 text-[#FEF08A] font-display font-bold text-xs md:text-sm comic-stroke-sm">
              <GoldCoinIcon className="w-4 h-4 md:w-5 md:h-5" />
              <span>{(hud?.coins ?? 0).toLocaleString()}</span>
            </span>
          </div>

          {canInvite && (
            <button
              type="button"
              onClick={onOpenRoomModal || onCopyInvite}
              aria-label="Room & Invite"
              className="cartoon-btn-sm h-9 md:h-10 [@media(max-height:520px)]:h-8 px-2.5 md:px-3 [@media(max-height:520px)]:px-2 rounded-xl sm:rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#072617] flex items-center gap-1.5 text-xs font-black cursor-pointer shadow-[0_2px_0_#064e3b]"
            >
              <UserPlus className="w-4 h-4 text-[#072617] shrink-0" />
              <span className="inline whitespace-nowrap">
                {hud?.roomCode ? `Room: ${hud.roomCode}` : 'Invite Friends'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            aria-label="Toggle Sound"
            className="cartoon-btn-sm w-9 h-9 md:w-10 md:h-10 [@media(max-height:520px)]:w-8 [@media(max-height:520px)]:h-8 rounded-xl sm:rounded-2xl bg-[#253352] hover:bg-[#31446D] flex items-center justify-center text-[#FFFDF7] cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#FF8A1E]" />}
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            aria-label="Pause"
            className="cartoon-btn-sm w-9 h-9 md:w-10 md:h-10 [@media(max-height:520px)]:w-8 [@media(max-height:520px)]:h-8 rounded-xl sm:rounded-2xl bg-[#253352] hover:bg-[#31446D] flex items-center justify-center text-[#FFFDF7] cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Right side live Kills leaderboard: crisp & friend-aware */}
      <div className="fixed right-2 sm:right-3 md:right-4 [@media(max-height:520px)]:right-2 top-12 sm:top-14 md:top-16 [@media(max-height:520px)]:top-11 flex flex-col items-end pointer-events-none select-none z-20">
        {Array.isArray(hud?.players) && hud.players.length > 0 && (() => {
          const topList = hud.players.slice(0, 8);
          const extraFriends = hud.players.slice(8).filter((p) => !p.isBot || p.isLocal);
          const visibleRows = [...topList.slice(0, Math.max(0, 8 - extraFriends.length)), ...extraFriends].slice(0, 8);
          return (
            <div className="bg-[#0B0F17]/55 sm:bg-[#0B0F17]/60 border border-slate-700/50 rounded-xl px-2 py-1.5 sm:p-2 flex flex-col gap-0.5 w-36 sm:w-44 md:w-52 [@media(max-height:520px)]:w-36 [@media(max-height:520px)]:p-1.5 backdrop-blur-[2px]">
              <div className="flex items-center justify-between text-[10.5px] sm:text-xs font-extrabold text-slate-100 border-b border-slate-700/50 pb-0.5 px-0.5 drop-shadow-[0_1px_1px_rgba(0,0,0,0.95)]">
                <span className="flex items-center gap-1 uppercase tracking-wider text-rose-300">
                  <Skull className="w-3.5 h-3.5" />
                  <span>Kills</span>
                </span>
                <span className="font-mono-num text-[11px] sm:text-xs font-black text-[#FFD426]">
                  {hud.players[0]?.kills ?? 0}
                </span>
              </div>
              <div className="flex flex-col gap-[2px] max-h-36 sm:max-h-[min(12.5rem,36dvh)] [@media(max-height:520px)]:max-h-[calc(100dvh-165px)] overflow-hidden">
                {visibleRows.map((pl) => {
                  const idx = hud.players.indexOf(pl);
                  const isYou = Boolean(pl.isLocal);
                  const isFriend = !isYou && !pl.isBot;
                  const rankTone =
                    idx === 0
                      ? 'text-[#FFD426]'
                      : idx === 1
                      ? 'text-slate-100'
                      : idx === 2
                      ? 'text-amber-300'
                      : 'text-slate-200';
                  return (
                    <div
                      key={pl.id}
                      className={`flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] [@media(max-height:520px)]:text-[9.5px] font-sans font-bold leading-tight px-1.5 py-[2px] rounded drop-shadow-[0_1px_1px_rgba(0,0,0,0.95)] ${
                        isYou
                          ? 'bg-amber-400/20 text-[#FDE047] font-extrabold'
                          : isFriend
                          ? 'bg-emerald-500/20 text-[#34D399] font-extrabold'
                          : rankTone
                      }`}
                    >
                      <span className="truncate min-w-0 flex-1">
                        {idx + 1}. {isYou ? `${pl.name || 'You'}` : pl.name}
                      </span>
                      <span className="font-mono-num text-[9px] sm:text-[10px] font-extrabold text-[#38BDF8] shrink-0">
                        Lv.{pl.accountLevel ?? 1}
                      </span>
                      <span className="font-mono-num font-black text-[#FFFDF7] shrink-0 min-w-[14px] text-right">
                        {pl.kills ?? 0}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Kill Confirmation & Banners (Cartoon Pop Just Below Timer) */}
      {killConfirm && !isOutsideZone && (
        <div
          key={killConfirm.key || killConfirm.victimName}
          className="pointer-events-none fixed top-14 sm:top-16 [@media(max-height:520px)]:top-10 left-1/2 z-40 animate-kill-pop cartoon-card !bg-[#2A1D3D] rounded-2xl px-4 py-2 [@media(max-height:520px)]:px-3 [@media(max-height:520px)]:py-1 flex items-center gap-2.5 max-w-[90vw]"
        >
          <Skull className="w-4 h-4 text-[#FFD426] shrink-0" />
          <div className="text-left min-w-0">
            <div className="font-display text-xs sm:text-sm [@media(max-height:520px)]:text-[11px] font-bold text-[#FFFDF7] tracking-wide uppercase comic-stroke-sm">
              {killConfirm.title}
            </div>
            <div className="text-[11px] [@media(max-height:520px)]:text-[10px] text-slate-200 font-bold">
              Eliminated <span className="text-[#FFFDF7] font-extrabold">{killConfirm.victimName}</span> · <span className="text-[#FFD426] font-mono-num font-extrabold">+{killConfirm.rewardScore}</span>
            </div>
            {killConfirm.taunt && (
              <div className="text-[11px] [@media(max-height:520px)]:text-[10px] text-[#FFD426] font-extrabold truncate">
                "{killConfirm.taunt}"
              </div>
            )}
          </div>
        </div>
      )}

      {banner && !killConfirm && !isOutsideZone && (
        <div className="pointer-events-none fixed top-14 sm:top-16 [@media(max-height:520px)]:top-10 left-1/2 -translate-x-1/2 z-40 cartoon-card rounded-2xl px-4 py-1.5 [@media(max-height:520px)]:px-3 [@media(max-height:520px)]:py-1 font-display font-bold text-xs sm:text-sm [@media(max-height:520px)]:text-[11px] text-[#FFFDF7] flex items-center gap-2 comic-stroke-sm">
          <span>{banner}</span>
        </div>
      )}

      {/* Center In-Game 3, 2, 1 Respawn Countdown */}
      {respawnCountdown !== null && respawnCountdown !== undefined && (
        <div
          key={`respawn_cd_${respawnCountdown}`}
          className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-4"
        >
          <div className="cartoon-panel animate-cartoon-pop rounded-[2rem] px-8 py-6 flex flex-col items-center text-center gap-3">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#38BDF8]">
              <Shield className="w-4 h-4" />
              <span>Invulnerable · Respawning</span>
            </div>
            <div className="w-24 h-24 rounded-full bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B] border-[4px] border-[#101521] shadow-[inset_0_5px_0_rgba(255,255,255,0.42),0_7px_0_#090D16] flex items-center justify-center">
              <span className="font-display font-bold text-6xl text-[#FFFDF7] comic-stroke leading-none">
                {respawnCountdown}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Center: 2-Second Killer Spotlight ("under who killed") before Game Over UI opens */}
      {killerSpotlight && (() => {
        const killerChar = CHARACTERS.find((c) => c.id === killerSpotlight.killerCharacterId) || CHARACTERS[0];
        return (
          <div className="pointer-events-none fixed bottom-4 sm:bottom-6 [@media(max-height:520px)]:bottom-2 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-sm cartoon-panel !bg-[#2A1B2E] rounded-3xl p-3.5 [@media(max-height:520px)]:p-2.5 overflow-hidden">
            <div className="flex items-center gap-3">
              <img
                src={killerChar.portrait || getCharacterFacePreviewUrl(killerChar.id)}
                alt={killerChar.name}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border-[2.5px] border-[#101521] bg-[#141C2E] shadow-[0_2px_0_#0A0E17] shrink-0"
              />
              <div className="min-w-0 flex-1 text-left">
                <div className="font-sans font-bold text-base text-[#FFFDF7] truncate">
                  {killerSpotlight.killerName || 'Blade Rival'}
                </div>
                {killerSpotlight.deathMessage && (
                  <div className="text-[11px] text-[#FFD426] font-semibold truncate">
                    "{killerSpotlight.deathMessage}"
                  </div>
                )}
              </div>
            </div>
            <div className="cartoon-well mt-2.5 h-2 w-full rounded-full overflow-hidden">
              <div key={killerSpotlight.key || killerSpotlight.killerName} className="h-full bg-gradient-to-r from-[#FB7185] to-[#FFD426] animate-killer-bar" />
            </div>
          </div>
        );
      })()}

      {/* Bottom Left: Left-Hand Transparent Nitro Boost Button (Thumb-Positioned, safe-area aware) */}
      <div className="pointer-events-auto fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-5 sm:bottom-7 sm:left-7 md:bottom-8 md:left-8 [@media(max-height:560px)]:bottom-4 [@media(max-height:560px)]:left-6 z-30 select-none touch-none flex flex-col items-center gap-1.5 [@media(max-height:560px)]:gap-1">
        <button
          type="button"
          data-nitro-btn="true"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {}
            onBoostChange?.(true);
          }}
          onPointerUp={(e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
              if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                e.currentTarget.releasePointerCapture?.(e.pointerId);
              }
            } catch {}
            onBoostChange?.(false);
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            onBoostChange?.(false);
          }}
          onPointerLeave={(e) => {
            if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              onBoostChange?.(false);
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Nitro Speed Boost"
          style={{
            backgroundColor: isBoosting
              ? vfxTheme.glowRgba
              : nitroVal > 15
              ? 'rgba(255,255,255,0.04)'
              : 'rgba(255,255,255,0.02)',
            borderColor: isBoosting ? vfxTheme.brightCss : nitroVal > 15 ? vfxTheme.cssHex : 'rgba(255,255,255,0.15)',
            boxShadow: isBoosting ? `0 0 22px ${vfxTheme.glowRgba}` : 'none',
          }}
          className={`relative group touch-none w-[68px] h-[68px] sm:w-[74px] sm:h-[74px] md:w-[82px] md:h-[82px] [@media(max-height:560px)]:w-[64px] [@media(max-height:560px)]:h-[64px] rounded-full flex flex-col items-center justify-center border transition-all transform active:scale-95 cursor-pointer ${
            isBoosting ? 'border-2 scale-105' : nitroVal > 15 ? '' : 'opacity-40'
          }`}
        >
          {/* Circular SVG Stamina Meter Ring */}
          <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 72 72">
            <circle
              cx="36"
              cy="36"
              r="32"
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="3"
            />
            <circle
              cx="36"
              cy="36"
              r="32"
              fill="none"
              stroke={isBoosting ? vfxTheme.brightCss : nitroVal > 25 ? vfxTheme.cssHex : 'rgba(239,68,68,0.85)'}
              strokeWidth="3"
              strokeDasharray={201.06}
              strokeDashoffset={201.06 * (1 - nitroVal / 100)}
              strokeLinecap="round"
              className="transition-[stroke-dashoffset] duration-75"
            />
          </svg>

          <Flame
            style={{
              color: isBoosting ? vfxTheme.brightCss : nitroVal > 15 ? vfxTheme.cssHex : 'rgba(148,163,184,0.5)',
            }}
            className="w-6 h-6 sm:w-7 sm:h-7 [@media(max-height:560px)]:w-5 [@media(max-height:560px)]:h-5 transition-colors"
          />
          <span
            className={`text-[10px] [@media(max-height:560px)]:text-[9px] font-black tracking-wider uppercase font-display leading-tight ${
              isBoosting ? 'text-white' : 'text-white/75'
            }`}
          >
            NITRO
          </span>
          <span className="hidden lg:inline [@media(max-height:560px)]:hidden text-[7.5px] text-white/45 font-bold leading-none">
            SPACE
          </span>
        </button>

        {/* Transparent Linear Mini Stamina Meter */}
        <div className="w-16 sm:w-[72px] [@media(max-height:560px)]:w-14 bg-white/10 border border-white/15 rounded-full h-1.5 overflow-hidden flex">
          <div
            className="h-full transition-[width] duration-75"
            style={{
              width: `${nitroVal}%`,
              background:
                nitroVal > 30 || isBoosting
                  ? `linear-gradient(90deg, ${vfxTheme.cssHex}, ${vfxTheme.brightCss})`
                  : '#ef4444',
            }}
          />
        </div>
      </div>

      {/* Pause Menu Modal */}
      {paused && (
        <div className="pointer-events-auto fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="cartoon-panel animate-cartoon-pop my-auto w-full max-w-sm max-h-[92dvh] overflow-y-auto custom-scroll rounded-3xl p-5 sm:p-6 [@media(max-height:520px)]:p-4 text-center">
            <h2 className="font-display text-2xl [@media(max-height:520px)]:text-lg font-bold text-[#FFFDF7] comic-stroke-sm mb-1">
              Paused
            </h2>
            <p className="text-xs text-slate-300 font-bold mb-5 [@media(max-height:520px)]:mb-3 font-mono-num">
              Time: {formatTime(hud?.matchTime)} · Kills: {hud?.kills ?? 0}
            </p>
            <div className="flex flex-col gap-2.5 [@media(max-height:520px)]:gap-2">
              <button
                onClick={onTogglePause}
                className="cartoon-btn w-full h-11 [@media(max-height:520px)]:h-9 rounded-2xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer comic-stroke-sm"
              >
                <Play className="w-4 h-4 fill-current" />
                Resume Game
              </button>
              <button
                onClick={() => {
                  onTogglePause?.();
                  onOpenRoomModal?.();
                }}
                className="cartoon-btn-sm w-full h-11 [@media(max-height:520px)]:h-9 rounded-2xl bg-[#273859] hover:bg-[#324770] text-[#FFFDF7] font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-[#34D399]" />
                {hud?.roomCode ? `Room Code: ${hud.roomCode}` : 'Room & Invite'}
              </button>
              <button
                onClick={onToggleMute}
                className="cartoon-btn-sm w-full h-11 [@media(max-height:520px)]:h-9 rounded-2xl bg-[#253352] hover:bg-[#31446D] text-[#FFFDF7] font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#FF8A1E]" />}
                {muted ? 'Unmute Audio' : 'Mute Audio'}
              </button>
              <button
                onClick={onLeaveMatch}
                className="cartoon-btn-sm w-full h-11 [@media(max-height:520px)]:h-9 rounded-2xl bg-[#4A1C28] hover:bg-[#612334] text-rose-200 font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Leave Arena
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
