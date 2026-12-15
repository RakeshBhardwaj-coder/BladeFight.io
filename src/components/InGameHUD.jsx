import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Crosshair,
  Flame,
  LogOut,
  Magnet,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Shield,
  Skull,
  Sparkles,
  Swords,
  UserPlus,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import { GoldCoinIcon } from './CoinUI.jsx';
import {
  ARENA_RADIUS,
  CHARACTERS,
  FINAL_SHOWDOWN_REMAINING_SECONDS,
  MATCH_DURATION_SECONDS,
  ZONE_SHRINK_AT_REMAINING_SECONDS,
  resolvePlayerColorTheme,
} from '../data/gameConfig.js';
import { getCharacterFacePreviewUrl } from '../systems/CartoonArt.js';
import { RUN_PERKS } from '../../shared/retentionConfig.ts';

function formatTime(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = Math.floor((sec || 0) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function ArenaMinimap({ hud, isShrinking }) {
  const arenaR = Math.max(400, hud?.arenaRadius || ARENA_RADIUS);
  const safeR = Math.max(0, Math.min(arenaR, hud?.safeRadius ?? arenaR));
  const local = hud?.minimap?.local;
  const dots = Array.isArray(hud?.minimap?.dots) ? hud.minimap.dots : [];
  const enemyCount = hud?.enemyCount ?? dots.filter((d) => d.kind !== 'friend').length;
  const friendCount = hud?.friendCount ?? dots.filter((d) => d.kind === 'friend').length;

  // Map world coordinates [-arenaR, arenaR] to SVG circle center (50, 50), radius 44
  const mapR = 44;
  const toSvg = (v) => 50 + (Math.max(-arenaR, Math.min(arenaR, v || 0)) / arenaR) * mapR;
  const safeSvgR = (safeR / arenaR) * mapR;

  return (
    <div className="cartoon-card rounded-2xl p-1.5 sm:p-2 [@media(max-height:520px)]:p-1 flex flex-col items-center gap-1 select-none pointer-events-none">
      <div className="relative w-[84px] h-[84px] sm:w-[104px] sm:h-[104px] md:w-[116px] md:h-[116px] [@media(max-height:520px)]:w-[74px] [@media(max-height:520px)]:h-[74px]">
        <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible">
          <defs>
            <radialGradient id="bfMinimapBg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#142238" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#09101C" stopOpacity="0.98" />
            </radialGradient>
            <clipPath id="bfMinimapClip">
              <circle cx="50" cy="50" r={mapR} />
            </clipPath>
          </defs>

          {/* Outer radar bezel */}
          <circle cx="50" cy="50" r="47.5" fill="#0B111E" stroke="#1E2D47" strokeWidth="2.4" />
          <circle cx="50" cy="50" r={mapR} fill="url(#bfMinimapBg)" stroke="rgba(148,163,184,0.28)" strokeWidth="1.2" />

          {/* Subtle radar crosshairs and inner range ring */}
          <g clipPath="url(#bfMinimapClip)">
            <circle cx="50" cy="50" r={mapR * 0.5} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="0.8" />
            <line x1="50" y1="6" x2="50" y2="94" stroke="rgba(148,163,184,0.1)" strokeWidth="0.8" />
            <line x1="6" y1="50" x2="94" y2="50" stroke="rgba(148,163,184,0.1)" strokeWidth="0.8" />

            {/* Shrinking safe zone circle */}
            {safeSvgR < mapR - 0.6 && (
              <circle
                cx="50"
                cy="50"
                r={safeSvgR}
                fill="none"
                stroke={isShrinking ? '#FB7185' : '#FBBF24'}
                strokeWidth="1.5"
                strokeDasharray="3 2"
                strokeOpacity="0.85"
              />
            )}

            {/* Attackable enemies (yellow/amber), Stronger/Unbeatable threats (red), Friends (green) */}
            {dots.map((d, idx) => {
              const cx = toSvg(d.x);
              const cy = toSvg(d.y);
              if (d.kind === 'friend') {
                return (
                  <g key={`f_${idx}`}>
                    <circle cx={cx} cy={cy} r="4.6" fill="#22C55E" fillOpacity="0.28" />
                    <circle cx={cx} cy={cy} r="2.7" fill="#4ADE80" stroke="#052E16" strokeWidth="0.8" />
                  </g>
                );
              }
              if (d.kind === 'danger') {
                const rad = d.isBoss ? 3.5 : d.isKing ? 3.1 : 2.5;
                return (
                  <g key={`d_${idx}`}>
                    {(d.isBoss || d.isKing) && <circle cx={cx} cy={cy} r={rad + 2.2} fill="#EF4444" fillOpacity="0.3" />}
                    <circle cx={cx} cy={cy} r={rad} fill="#EF4444" stroke="#450A0A" strokeWidth="0.8" />
                  </g>
                );
              }
              return (
                <circle
                  key={`e_${idx}`}
                  cx={cx}
                  cy={cy}
                  r="2.2"
                  fill="#FACC15"
                  stroke="#422006"
                  strokeWidth="0.7"
                />
              );
            })}

            {/* Active Forge Surge Zone on Minimap */}
            {hud?.minimap?.forgeZone && (
              <g>
                <circle
                  cx={toSvg(hud.minimap.forgeZone.x)}
                  cy={toSvg(hud.minimap.forgeZone.y)}
                  r={Math.max(4.5, ((hud.minimap.forgeZone.radius || 210) / arenaR) * mapR)}
                  fill={hud.minimap.forgeZone.contested ? '#F43F5E' : '#38BDF8'}
                  fillOpacity="0.24"
                  stroke={hud.minimap.forgeZone.contested ? '#FB7185' : '#7DD3FC'}
                  strokeWidth="1.2"
                />
              </g>
            )}

            {/* Active Bounty Target on Minimap */}
            {hud?.minimap?.bounty && (
              <g>
                <circle
                  cx={toSvg(hud.minimap.bounty.x)}
                  cy={toSvg(hud.minimap.bounty.y)}
                  r="5.6"
                  fill="none"
                  stroke="#FBBF24"
                  strokeWidth="1.1"
                  strokeOpacity="0.85"
                />
                <circle
                  cx={toSvg(hud.minimap.bounty.x)}
                  cy={toSvg(hud.minimap.bounty.y)}
                  r="2.4"
                  fill="#FDE047"
                  stroke="#451A03"
                  strokeWidth="0.7"
                />
              </g>
            )}

            {/* Local player marker */}
            {local?.alive && (
              <g>
                <circle cx={toSvg(local.x)} cy={toSvg(local.y)} r="5.2" fill="#38BDF8" fillOpacity="0.3" />
                <circle
                  cx={toSvg(local.x)}
                  cy={toSvg(local.y)}
                  r="2.9"
                  fill="#FFFFFF"
                  stroke="#0284C7"
                  strokeWidth="1.1"
                />
              </g>
            )}
          </g>
        </svg>
      </div>

      {/* Compact dot-count legend strip */}
      <div className="flex items-center justify-center gap-2 text-[9.5px] sm:text-[10px] font-extrabold leading-none px-1">
        <span className="flex items-center gap-1 text-slate-200 font-mono-num">
          <span className="w-2 h-2 rounded-full bg-[#EF4444] inline-block" />
          <span>{enemyCount}</span>
        </span>
        {friendCount > 0 && (
          <span className="flex items-center gap-1 text-[#4ADE80] font-mono-num">
            <span className="w-2 h-2 rounded-full bg-[#22C55E] inline-block" />
            <span>{friendCount}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export default function InGameHUD({
  hud,
  profile,
  customFacePreview,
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
  onChoosePerk,
  onTriggerDash,
  onUpdatePlayerName,
  isFullscreen = false,
  canToggleFullscreen = false,
  onToggleFullscreen,
  gamepadConnected = false,
  respawnCountdown = null,
}) {
  const currentXp = Math.max(0, Math.floor(hud?.xp || 0));
  const xpToNext = Math.max(1, Math.floor(hud?.xpToNext || 1));
  const xpNeeded = Math.max(0, xpToNext - currentXp);
  const xpPct = Math.max(0, Math.min(100, (currentXp / xpToNext) * 100));
  const matchLevel = Math.max(1, Math.floor(hud?.level ?? 1));
  const savedAccountLevel = Math.max(
    1,
    Math.floor(Number(profile?.accountLevel || 1)),
    Math.floor(Number(hud?.accountLevel || 1))
  );

  const swordCount = Math.max(0, hud?.swordCount ?? 2);
  const lowBlades = swordCount <= 1;
  const remainingSec = hud?.remainingTime ?? Math.max(0, MATCH_DURATION_SECONDS - (hud?.matchTime || 0));
  const isFinalShowdown = remainingSec <= FINAL_SHOWDOWN_REMAINING_SECONDS;
  const isShrinking = remainingSec <= ZONE_SHRINK_AT_REMAINING_SECONDS;
  const shrinkInSec = Math.max(0, remainingSec - ZONE_SHRINK_AT_REMAINING_SECONDS);
  const aliveCount = hud?.aliveCount ?? 0;
  const nitroVal = Math.max(0, Math.min(100, hud?.nitro ?? 100));
  const isBoosting = Boolean(hud?.boosting);
  const vfxTheme = resolvePlayerColorTheme(hud?.characterId, hud?.colorTheme);

  const playerDisplayName = String(profile?.username || hud?.playerName || 'Warrior').trim() || 'Warrior';
  const [pauseNameDraft, setPauseNameDraft] = useState(playerDisplayName);
  const [pauseNameSaved, setPauseNameSaved] = useState(false);

  useEffect(() => {
    if (paused) {
      setPauseNameDraft(playerDisplayName);
      setPauseNameSaved(false);
    }
  }, [paused, playerDisplayName]);

  const handleSavePauseName = (ev) => {
    ev?.preventDefault?.();
    const trimmed = String(pauseNameDraft || '').trim().slice(0, 16);
    if (!trimmed) return;
    const saved = onUpdatePlayerName?.(trimmed) || trimmed;
    setPauseNameDraft(saved);
    setPauseNameSaved(true);
    setTimeout(() => setPauseNameSaved(false), 1600);
  };

  const playerFaceUrl =
    customFacePreview || getCharacterFacePreviewUrl(hud?.characterId || profile?.characterId || 'crimson_knight');

  const outsideZoneRemaining = Math.max(0, hud?.outsideZoneRemaining ?? 0);
  const outsideZoneElapsed = Math.max(0, hud?.outsideZoneTimer ?? 0);
  const isOutsideZone = Boolean(hud?.alive && outsideZoneElapsed > 0.01);
  const spawnProtectRemaining = Math.max(0, hud?.spawnProtectTimer ?? 0);
  const isSpawnProtected = Boolean(hud?.alive && spawnProtectRemaining > 0.05);

  const hasShield = (hud?.shieldCount ?? 0) > 0 && (hud?.shieldTimer ?? 0) > 0;
  const hasSpeed = (hud?.speedBoostTimer ?? 0) > 0;
  const hasMagnet = (hud?.magnetTimer ?? 0) > 0;
  const hasAnyBuff = hasShield || hasSpeed || hasMagnet;

  const bladeTier = hud?.bladeTier || null;
  const streakKills = hud?.streakKills || 0;
  const streakTier = hud?.streakTier || null;
  const forgeZone = hud?.forgeZone || null;
  const activeHook = hud?.activeHook || null;
  const pendingPerkOffer = hud?.alive ? hud?.pendingPerkOffer || null : null;
  const ownedPerkEntries = Object.entries(hud?.perks || {}).filter(([, ranks]) => Number(ranks) > 0);
  const dashCooldown = Math.max(0, Number(hud?.dashCooldown || 0));
  const dashMaxCooldown = Math.max(0.2, Number(hud?.dashMaxCooldown || 1.15));
  const dashReady = dashCooldown <= 0.05 && nitroVal >= 12;
  const dashFillPct = dashReady ? 100 : Math.max(0, Math.min(100, (1 - dashCooldown / dashMaxCooldown) * 100));
  const isDashing = Boolean(hud?.isDashing);

  return (
    <div className="pointer-events-none fixed inset-0 z-30 isolate flex flex-col justify-between p-2 sm:p-3 md:p-4 [@media(max-height:520px)]:p-1.5">
      {/* Top HUD Bar: 3-zone responsive layout */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 sm:gap-2.5 md:gap-3 w-full">
        {/* Top-left: Player Face, Name, Level Progress & Combined Nitro Meter */}
        <div className="flex flex-col gap-1.5 justify-self-start max-w-[178px] sm:max-w-[218px] md:max-w-[244px] [@media(max-height:520px)]:max-w-[168px] w-full">
          <div
            className={`cartoon-card w-full rounded-2xl p-2 sm:p-2.5 [@media(max-height:520px)]:p-1.5 flex flex-col gap-1.5 ${
              lowBlades ? '!bg-[#4C2217]' : ''
            }`}
          >
            {/* Row 1: Player Face + Name + Blades & Kills */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative shrink-0">
                <img
                  src={playerFaceUrl}
                  alt={playerDisplayName}
                  className="w-9 h-9 sm:w-11 sm:h-11 [@media(max-height:520px)]:w-8 [@media(max-height:520px)]:h-8 rounded-full object-cover border-[2.5px] border-[#101521] bg-[#141C2E] shadow-[0_2px_0_#090D16]"
                />
                <span className="absolute -bottom-1 -right-1 px-1 py-[1px] rounded-md bg-[#101521] border border-[#FFD426]/85 text-[8.5px] sm:text-[9.5px] font-black text-[#FFD426] font-mono-num leading-none">
                  Lv.{savedAccountLevel}
                </span>
              </div>

              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1 min-w-0">
                  <div className="text-[11px] sm:text-xs font-extrabold text-[#FFFDF7] truncate leading-tight">
                    {playerDisplayName}
                  </div>
                  {bladeTier && (
                    <span
                      className="text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider shrink-0 leading-none"
                      style={{ color: bladeTier.accentColor || '#38BDF8' }}
                    >
                      T{bladeTier.tier}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[10px] sm:text-[11px] font-extrabold leading-none">
                  <span className={`flex items-center gap-0.5 font-mono-num ${lowBlades ? 'text-rose-300' : 'text-[#FFD426]'}`}>
                    <Swords className="w-3 h-3 shrink-0" />
                    <span>{swordCount}</span>
                  </span>
                  <span className="flex items-center gap-0.5 text-rose-300 font-mono-num">
                    <Skull className="w-3 h-3 shrink-0" />
                    <span>{hud?.kills ?? 0}</span>
                  </span>
                  {streakKills >= 2 && streakTier && (
                    <span
                      className="font-mono-num text-[9.5px] font-black uppercase leading-none"
                      style={{ color: streakTier.color || '#FBBF24' }}
                    >
                      {streakKills}x
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: In-Match Run Power Progress Bar */}
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-extrabold leading-none text-slate-200">
                <span className="uppercase tracking-wide text-[#FFD426]">Run Lv.{matchLevel} → {matchLevel + 1}</span>
                <span className="font-mono-num text-slate-300">{xpNeeded} XP</span>
              </div>
              <div className="cartoon-well h-1.5 sm:h-2 w-full rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#FF9F1C] to-[#FFD426] transition-[width] duration-150"
                  style={{ width: `${xpPct}%` }}
                />
              </div>
            </div>

            {/* Row 3: Attached / Combined Nitro Meter */}
            <div className="flex flex-col gap-0.5 pt-0.5 border-t border-white/10">
              <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-extrabold leading-none">
                <span
                  className="flex items-center gap-1 uppercase tracking-wide"
                  style={{ color: isBoosting ? vfxTheme.brightCss : '#38BDF8' }}
                >
                  <Flame className="w-3 h-3 shrink-0" />
                  <span>Nitro</span>
                </span>
                <span className="font-mono-num text-[#FFFDF7]">{nitroVal}%</span>
              </div>
              <div className="cartoon-well h-1.5 sm:h-2 w-full rounded-full overflow-hidden">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${nitroVal}%`,
                    background:
                      nitroVal > 25 || isBoosting
                        ? `linear-gradient(90deg, ${vfxTheme.cssHex}, ${vfxTheme.brightCss})`
                        : '#EF4444',
                  }}
                />
              </div>
            </div>

            {/* Owned Mid-Run Perks compact strip */}
            {ownedPerkEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5 border-t border-white/10">
                {ownedPerkEntries.map(([pid, ranks]) => {
                  const meta = RUN_PERKS.find((pk) => pk.id === pid);
                  if (!meta) return null;
                  return (
                    <span
                      key={pid}
                      title={`${meta.name}: ${meta.shortDesc}`}
                      className="px-1.5 py-[2px] rounded-md bg-[#101521]/90 border text-[8.5px] font-extrabold leading-none font-mono-num"
                      style={{ borderColor: meta.accent, color: meta.accent }}
                    >
                      {meta.tag}
                      {ranks > 1 ? ` ×${ranks}` : ''}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Buffs (Shield, Speed, Magnet) */}
          {hasAnyBuff && (
            <div className="cartoon-card w-full rounded-2xl p-1.5 sm:p-2 flex flex-col gap-1 text-[10px] sm:text-xs">
              {hasShield && (
                <div className="flex items-center justify-between font-bold" style={{ color: vfxTheme.brightCss }}>
                  <span className="flex items-center gap-1">
                    <Shield className="w-3 h-3 sm:w-3.5 sm:h-3.5" style={{ color: vfxTheme.cssHex }} />
                    <span>Defense</span>
                  </span>
                  <span className="font-mono-num">{(hud.shieldTimer || 0).toFixed(1)}s</span>
                </div>
              )}
              {hasSpeed && (
                <div className="flex items-center justify-between text-emerald-300 font-bold">
                  <span className="flex items-center gap-1">
                    <Zap className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>Speed</span>
                  </span>
                  <span className="font-mono-num">{(hud.speedBoostTimer || 0).toFixed(0)}s</span>
                </div>
              )}
              {hasMagnet && (
                <div className="flex items-center justify-between text-sky-300 font-bold">
                  <span className="flex items-center gap-1">
                    <Magnet className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>Magnet</span>
                  </span>
                  <span className="font-mono-num">{(hud.magnetTimer || 0).toFixed(0)}s</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-Center: Match Countdown Timer + Safe Zone / Spawn Shield */}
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

          {/* Compact Next-Hook / Arena Objective Strip (Forge Surge, Bounty, or Streak Milestone) */}
          {!isOutsideZone && !isSpawnProtected && !respawnCountdown && (forgeZone || activeHook) && (
            <div className="cartoon-card rounded-2xl px-2.5 sm:px-3 py-1 flex flex-col gap-1 max-w-[230px] sm:max-w-[280px]">
              <div className="flex items-center justify-center gap-1.5 text-[9.5px] sm:text-[10.5px] font-extrabold leading-tight whitespace-nowrap truncate">
                <Crosshair
                  className="w-3 h-3 shrink-0"
                  style={{ color: forgeZone?.contested ? '#FB7185' : activeHook?.accent || '#38BDF8' }}
                />
                <span
                  className="truncate uppercase tracking-wide"
                  style={{ color: forgeZone?.contested ? '#FDA4AF' : activeHook?.accent || '#E0F2FE' }}
                >
                  {forgeZone?.contested
                    ? 'Forge Surge · Contested!'
                    : activeHook?.label || 'Forge Surge Active'}
                </span>
              </div>
              {forgeZone && (
                <div className="cartoon-well h-1.5 w-full rounded-full overflow-hidden">
                  <div
                    className="h-full transition-[width] duration-100"
                    style={{
                      width: `${Math.max(4, Math.round((forgeZone.progress || 0) * 100))}%`,
                      background: forgeZone.contested
                        ? '#F43F5E'
                        : 'linear-gradient(90deg, #38BDF8, #34D399)',
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-right: Controls + Minimap + Score & Coins Collected */}
        <div className="flex flex-col items-end gap-1.5 justify-self-end">
          <div className="flex items-center gap-1 sm:gap-1.5 md:gap-2 pointer-events-auto">
            {canInvite && (
              <button
                type="button"
                onClick={onOpenRoomModal || onCopyInvite}
                aria-label="Room & Invite"
                className="cartoon-btn-sm h-8 sm:h-9 md:h-10 [@media(max-height:520px)]:h-8 px-2 sm:px-2.5 md:px-3 rounded-xl sm:rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#072617] flex items-center gap-1 text-[11px] sm:text-xs font-black cursor-pointer shadow-[0_2px_0_#064e3b]"
              >
                <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#072617] shrink-0" />
                <span className="inline whitespace-nowrap">
                  {hud?.roomCode ? hud.roomCode : 'Invite'}
                </span>
              </button>
            )}

            {canToggleFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                className="cartoon-btn-sm w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 [@media(max-height:520px)]:w-8 [@media(max-height:520px)]:h-8 rounded-xl sm:rounded-2xl bg-[#253352] hover:bg-[#31446D] flex items-center justify-center text-[#FFFDF7] cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4 text-[#38BDF8]" />
                ) : (
                  <Maximize2 className="w-4 h-4 text-[#38BDF8]" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleMute}
              aria-label="Toggle Sound"
              className="cartoon-btn-sm w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 [@media(max-height:520px)]:w-8 [@media(max-height:520px)]:h-8 rounded-xl sm:rounded-2xl bg-[#253352] hover:bg-[#31446D] flex items-center justify-center text-[#FFFDF7] cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#FF8A1E]" />}
            </button>

            <button
              type="button"
              onClick={onTogglePause}
              aria-label="Pause"
              className="cartoon-btn-sm w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 [@media(max-height:520px)]:w-8 [@media(max-height:520px)]:h-8 rounded-xl sm:rounded-2xl bg-[#253352] hover:bg-[#31446D] flex items-center justify-center text-[#FFFDF7] cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          {/* Minimap Radar */}
          <ArenaMinimap hud={hud} isShrinking={isShrinking} />

          {/* Score & Coins Collected right underneath the minimap */}
          <div className="cartoon-card rounded-2xl px-2.5 sm:px-3 py-1.5 [@media(max-height:520px)]:py-1 flex flex-col gap-0.5 min-w-[96px] sm:min-w-[116px] md:min-w-[128px] pointer-events-none select-none">
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-extrabold">
              <span className="uppercase tracking-wider text-slate-300">Score</span>
              <span className="font-mono-num text-[#FFFDF7] font-black">{(hud?.score ?? 0).toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-extrabold">
              <span className="flex items-center gap-1 text-[#FEF08A]">
                <GoldCoinIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="uppercase tracking-wider">Coins</span>
              </span>
              <span className="font-mono-num text-[#FEF08A] font-black">{(hud?.coins ?? 0).toLocaleString()}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Kill Confirmation & Banners (no enemy names) */}
      {killConfirm && !isOutsideZone && (
        <div
          key={killConfirm.key || killConfirm.title}
          className="pointer-events-none fixed top-14 sm:top-16 [@media(max-height:520px)]:top-10 left-1/2 z-40 animate-kill-pop cartoon-card !bg-[#2A1D3D] rounded-2xl px-4 py-2 [@media(max-height:520px)]:px-3 [@media(max-height:520px)]:py-1 flex items-center gap-2.5 max-w-[90vw]"
        >
          <Skull className="w-4 h-4 text-[#FFD426] shrink-0" />
          <div className="text-left min-w-0">
            <div className="font-display text-xs sm:text-sm [@media(max-height:520px)]:text-[11px] font-bold text-[#FFFDF7] tracking-wide uppercase comic-stroke-sm">
              {killConfirm.title}
            </div>
            <div className="text-[11px] [@media(max-height:520px)]:text-[10px] text-slate-200 font-bold">
              Elimination · <span className="text-[#FFD426] font-mono-num font-extrabold">+{killConfirm.rewardScore}</span>
            </div>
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

      {/* Bottom Center: 2-Second Elimination Spotlight before Game Over UI opens */}
      {killerSpotlight && (() => {
        const killerChar = CHARACTERS.find((c) => c.id === killerSpotlight.killerCharacterId) || CHARACTERS[0];
        return (
          <div className="pointer-events-none fixed bottom-4 sm:bottom-6 [@media(max-height:520px)]:bottom-2 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-sm cartoon-panel !bg-[#2A1B2E] rounded-3xl p-3.5 [@media(max-height:520px)]:p-2.5 overflow-hidden">
            <div className="flex items-center gap-3">
              <img
                src={killerChar.portrait || getCharacterFacePreviewUrl(killerChar.id)}
                alt="Rival"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border-[2.5px] border-[#101521] bg-[#141C2E] shadow-[0_2px_0_#0A0E17] shrink-0"
              />
              <div className="min-w-0 flex-1 text-left">
                <div className="font-display font-bold text-base text-[#FFFDF7] truncate">
                  Eliminated!
                </div>
                {killerSpotlight.deathMessage && (
                  <div className="text-[11px] text-[#FFD426] font-semibold truncate">
                    "{killerSpotlight.deathMessage}"
                  </div>
                )}
              </div>
            </div>
            <div className="cartoon-well mt-2.5 h-2 w-full rounded-full overflow-hidden">
              <div key={killerSpotlight.key || 'killer'} className="h-full bg-gradient-to-r from-[#FB7185] to-[#FFD426] animate-killer-bar" />
            </div>
          </div>
        );
      })()}

      {/* Bottom-Center Mid-Run Tactical Perk Choice Tray (Non-blocking, 1/2/3 hotkeys or tap) */}
      {pendingPerkOffer && !killerSpotlight && !paused && Array.isArray(pendingPerkOffer.choices) && pendingPerkOffer.choices.length > 0 && (
        <div className="pointer-events-none fixed bottom-3 sm:bottom-5 [@media(max-height:520px)]:bottom-1.5 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,520px)] flex flex-col items-center gap-1.5">
          <div className="cartoon-card !bg-[#15243A]/95 !border-[#34D399] rounded-xl px-3 py-1 flex items-center gap-2 text-[10px] sm:text-xs font-extrabold text-[#A7F3D0] uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5 text-[#FFD426] shrink-0" />
            <span>Lv.{pendingPerkOffer.level} Run Perk — Pick 1</span>
            <span className="font-mono-num text-slate-300">
              {Math.max(1, Math.ceil(pendingPerkOffer.timeLeft ?? pendingPerkOffer.remainingSec ?? 1))}s
            </span>
          </div>
          <div className="pointer-events-auto grid grid-cols-3 gap-1.5 sm:gap-2 w-full">
            {pendingPerkOffer.choices.slice(0, 3).map((choice, idx) => (
              <button
                key={choice.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChoosePerk?.(choice.id);
                }}
                className="cartoon-btn-sm rounded-2xl bg-[#182438]/95 hover:bg-[#22334F] border-2 px-2 py-2 sm:px-2.5 sm:py-2.5 text-left flex flex-col justify-between gap-1 cursor-pointer transition-transform active:scale-95 min-h-[56px]"
                style={{ borderColor: choice.accent || '#38BDF8' }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="font-display font-bold text-[10.5px] sm:text-xs leading-tight truncate"
                    style={{ color: choice.accent || '#FFFDF7' }}
                  >
                    {choice.name}
                  </span>
                  <span className="hidden sm:inline-flex items-center justify-center w-4 h-4 rounded-md bg-[#0B101B] text-[9px] font-black text-slate-200 font-mono-num shrink-0">
                    {gamepadConnected ? (idx === 0 ? '◀' : idx === 1 ? '▲' : '▶') : idx + 1}
                  </span>
                </div>
                <div className="text-[9px] sm:text-[10px] font-bold text-slate-200 leading-snug line-clamp-2">
                  {choice.shortDesc}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Left: Nitro Boost Button + Compact Dash/Parry Trigger (data-nitro-btn="true" keeps bottom-right joystick aligned) */}
      <div className="pointer-events-auto fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-5 sm:bottom-7 sm:left-7 md:bottom-8 md:left-8 [@media(max-height:560px)]:bottom-4 [@media(max-height:560px)]:left-6 z-30 select-none touch-none flex items-end gap-2.5">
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
              ? 'rgba(11,15,23,0.42)'
              : 'rgba(11,15,23,0.22)',
            borderColor: isBoosting ? vfxTheme.brightCss : nitroVal > 15 ? vfxTheme.cssHex : 'rgba(255,255,255,0.18)',
            boxShadow: isBoosting ? `0 0 22px ${vfxTheme.glowRgba}` : 'none',
          }}
          className={`relative group touch-none w-[70px] h-[70px] sm:w-[76px] sm:h-[76px] md:w-[84px] md:h-[84px] [@media(max-height:560px)]:w-[64px] [@media(max-height:560px)]:h-[64px] rounded-full flex flex-col items-center justify-center border-2 transition-all transform active:scale-95 cursor-pointer ${
            isBoosting ? 'scale-105' : nitroVal > 15 ? '' : 'opacity-45'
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
              strokeWidth="3.2"
            />
            <circle
              cx="36"
              cy="36"
              r="32"
              fill="none"
              stroke={isBoosting ? vfxTheme.brightCss : nitroVal > 25 ? vfxTheme.cssHex : 'rgba(239,68,68,0.85)'}
              strokeWidth="3.2"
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
              isBoosting ? 'text-white' : 'text-white/80'
            }`}
          >
            NITRO
          </span>
          <span className="hidden lg:inline [@media(max-height:560px)]:hidden text-[7.5px] text-white/45 font-bold leading-none">
            {gamepadConnected ? 'RT / A' : 'SPACE'}
          </span>
        </button>

        {/* Tactile Dash & Parry Burst Button (E key, B/LB on Gamepad, or tap) */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (dashReady) onTriggerDash?.();
          }}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Dash Parry Burst"
          className={`relative touch-none w-[50px] h-[50px] sm:w-[54px] sm:h-[54px] [@media(max-height:560px)]:w-[46px] [@media(max-height:560px)]:h-[46px] rounded-full flex flex-col items-center justify-center border-2 transition-all transform active:scale-90 cursor-pointer ${
            isDashing
              ? 'bg-[#38BDF8]/40 border-[#BAE6FD] scale-105 shadow-[0_0_16px_rgba(56,189,248,0.6)]'
              : dashReady
              ? 'bg-[#0B0F17]/55 border-[#38BDF8] hover:bg-[#0E2238]/75'
              : 'bg-[#0B0F17]/30 border-white/15 opacity-55'
          }`}
        >
          <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 56 56">
            <circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="2.8" />
            <circle
              cx="28"
              cy="28"
              r="24"
              fill="none"
              stroke={dashReady ? '#38BDF8' : '#64748B'}
              strokeWidth="2.8"
              strokeDasharray={150.8}
              strokeDashoffset={150.8 * (1 - dashFillPct / 100)}
              strokeLinecap="round"
            />
          </svg>
          <Wind className={`w-4 h-4 sm:w-4.5 sm:h-4.5 ${dashReady ? 'text-[#7DD3FC]' : 'text-slate-400'}`} />
          <span className="text-[8px] font-black tracking-wider uppercase font-display text-white/90 leading-none mt-0.5">
            {dashReady ? 'DASH' : `${dashCooldown.toFixed(1)}s`}
          </span>
          <span className="hidden lg:inline [@media(max-height:560px)]:hidden text-[7px] text-white/45 font-bold leading-none">
            {gamepadConnected ? 'B / LB' : 'E'}
          </span>
        </button>
      </div>

      {/* Pause Menu Modal */}
      {paused && (
        <div className="pointer-events-auto fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="cartoon-panel animate-cartoon-pop my-auto w-full max-w-sm max-h-[92dvh] overflow-y-auto custom-scroll rounded-3xl p-5 sm:p-6 [@media(max-height:520px)]:p-4 text-center">
            <h2 className="font-display text-2xl [@media(max-height:520px)]:text-lg font-bold text-[#FFFDF7] comic-stroke-sm mb-1">
              Paused
            </h2>
            <p className="text-xs text-slate-300 font-bold mb-3.5 [@media(max-height:520px)]:mb-2 font-mono-num">
              Time: {formatTime(hud?.matchTime)} · Kills: {hud?.kills ?? 0} · Lv.{savedAccountLevel}
            </p>

            {/* Pause Menu Player Name Editor */}
            <form
              onSubmit={handleSavePauseName}
              className="cartoon-card rounded-2xl p-2.5 [@media(max-height:520px)]:p-2 mb-3 [@media(max-height:520px)]:mb-2 text-left"
            >
              <label className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-300 mb-1.5 [@media(max-height:520px)]:mb-1">
                <span className="flex items-center gap-1">
                  <Pencil className="w-3 h-3 text-[#FFD426]" />
                  <span>Player Name</span>
                </span>
                {pauseNameSaved && (
                  <span className="text-[#4ADE80] flex items-center gap-0.5 normal-case">
                    <Check className="w-3 h-3" />
                    Saved!
                  </span>
                )}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={16}
                  value={pauseNameDraft}
                  onChange={(e) => {
                    setPauseNameDraft(e.target.value.slice(0, 16));
                    if (pauseNameSaved) setPauseNameSaved(false);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                  }}
                  placeholder="Enter your name"
                  className="cartoon-well flex-1 min-w-0 h-9 [@media(max-height:520px)]:h-8 px-2.5 rounded-xl focus:border-[#FFD426] outline-none text-xs font-extrabold text-[#FFFDF7] placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  className="cartoon-btn-sm h-9 [@media(max-height:520px)]:h-8 px-3 rounded-xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#052014] font-display font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </form>

            <div className="flex flex-col gap-2.5 [@media(max-height:520px)]:gap-1.5">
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
