import { useEffect, useState } from 'react';
import {
  ArrowUp,
  Award,
  Bot,
  Check,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  Globe,
  Layers,
  Lock,
  Medal,
  MessageSquareQuote,
  Music,
  Play,
  RefreshCw,
  Shield,
  ShoppingBag,
  Skull,
  Snowflake,
  Swords,
  Trash2,
  Trophy,
  Tv,
  Upload,
  Users,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  ARENA_MAPS,
  CHARACTERS,
  GAME_MODES,
  SHOP_UPGRADES,
  SWORD_SKINS,
  WEAPON_EVOLUTIONS,
  WEAPON_TYPES,
} from '../data/gameConfig.js';
import {
  DEFAULT_DEATH_MESSAGE,
  PRESET_DEATH_MESSAGES,
  sanitizeDeathMessage,
  sanitizeRoomLookup,
  sanitizeUsername,
} from '../utils/sanitize.js';
import { multiplayerClient } from '../multiplayer/MultiplayerClient.js';
import { crazyGames } from '../crazygames/CrazyGamesSDK.js';
import { soundEngine } from '../audio/SoundEngine.js';
import { cacheCloudLeaderboard, getLeaderboardEntries } from '../data/LocalLeaderboard.js';
import { computeLevelState, computePurchaseProgressionXp } from '../data/ProgressionSystem.js';
import { subscribeLeaderboard } from '../firebase/playerSync.js';
import { getCartoonArenaPreviewUrl, getCartoonSwordPreviewUrl } from '../systems/CartoonArt.js';
import { CoinTreasuryBadge, GoldCoinIcon, GoldCoinStackIcon } from './CoinUI.jsx';

const ICON_MAP = {
  Award,
  Clock,
  Coins: GoldCoinIcon,
  Crown,
  Flame,
  Layers,
  Medal,
  Shield,
  Skull,
  Snowflake,
  Swords,
  Trophy,
  Zap,
};

function GameIcon({ name, className = 'w-4 h-4', style }) {
  const Icon = ICON_MAP[name] || Swords;
  return <Icon className={className} style={style} />;
}

function formatCoins(n) {
  return Number(n || 0).toLocaleString();
}

function ModalFrame({ title, subtitle, headerRight, icon: Icon, onClose, children, maxW = 'max-w-3xl' }) {
  return (
    <div className="fixed inset-0 z-[55] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 md:p-5 [@media(max-height:520px)]:p-2">
      <div className={`cartoon-panel animate-cartoon-pop w-full ${maxW} max-h-[92dvh] rounded-3xl flex flex-col overflow-hidden`}>
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 sm:py-3.5 [@media(max-height:660px)]:py-2.5 border-b-[3px] border-[#101521] bg-[#243354] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {Icon && (
              <div className="cartoon-btn-sm w-10 h-10 rounded-2xl bg-[#FF8A1E] flex items-center justify-center text-[#FFFDF7] shrink-0">
                <Icon className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-2xl font-bold text-[#FFFDF7] leading-tight truncate comic-stroke-sm">
                {title}
              </h2>
              {subtitle && <p className="text-xs text-slate-300 font-bold truncate">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            <button
              onClick={onClose}
              aria-label="Close"
              className="cartoon-btn-sm w-10 h-10 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="p-4 sm:p-5 [@media(max-height:660px)]:p-3.5 overflow-y-auto custom-scroll flex-1">{children}</div>
      </div>
    </div>
  );
}

function BalanceBadges({ coins, onClickCoins }) {
  return (
    <div className="flex items-center gap-1.5">
      <CoinTreasuryBadge
        coins={coins}
        size="sm"
        onClick={onClickCoins}
        showPlus={Boolean(onClickCoins)}
      />
    </div>
  );
}

function SwordSpritePreview({ skin, className = 'w-14 h-20' }) {
  const swordUrl = getCartoonSwordPreviewUrl(skin?.id);
  const edgeHex = `#${(skin?.edgeColor || 0xf59e0b).toString(16).padStart(6, '0')}`;

  return (
    <div
      className={`cartoon-well relative rounded-2xl flex items-center justify-center p-1.5 overflow-hidden shrink-0 ${className}`}
      style={{ boxShadow: `inset 0 0 14px ${edgeHex}33` }}
    >
      {swordUrl ? (
        <img
          src={swordUrl}
          alt=""
          className="h-full w-full object-contain drop-shadow-[0_3px_0_rgba(16,21,33,0.9)]"
        />
      ) : (
        <Swords className="w-6 h-6 text-[#FFD426]" />
      )}
    </div>
  );
}

export function CharactersModal({ profile, hasAdblock = false, adNotice = '', onSelectChar, onUnlockCharWithCoins, onUnlockCharWithAd, onClose }) {
  const adProgress = profile.adProgress || {};

  return (
    <ModalFrame
      title="Warriors"
      icon={Shield}
      headerRight={<BalanceBadges coins={profile.coins} />}
      onClose={onClose}
    >
      {(hasAdblock || adNotice) && (
        <div className="cartoon-card !bg-[#4A3012] mb-3 px-3 py-2 rounded-2xl text-xs font-bold text-amber-200 flex items-center gap-2">
          <Tv className="w-4 h-4 shrink-0" />
          <span>{hasAdblock ? 'AdBlocker ON' : adNotice}</span>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {CHARACTERS.map((char) => {
          const unlocked = profile.unlockedCharacters.includes(char.id);
          const selected = profile.selectedCharacter === char.id;
          const colorHex = `#${char.primaryColor.toString(16).padStart(6, '0')}`;
          const adsNeeded = Math.max(1, char.unlockAds || 1);
          const adsWatched = Number(adProgress[`char_${char.id}`] || 0);
          const dmgPct = Math.round(char.bonuses.damageMult * 100);
          const critPct = Math.round(char.bonuses.critChance * 100);

          return (
            <div
              key={char.id}
              className={`cartoon-card rounded-2xl p-3.5 flex flex-col justify-between gap-3 transition ${
                selected ? '!bg-[#31436A] !border-[#FFD426]' : ''
              }`}
            >
              <div>
                <div className="flex items-center gap-3 mb-2.5">
                  {char.portrait ? (
                    <img
                      src={char.portrait}
                      alt={char.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-2xl object-cover border-[2.5px] border-[#101521] shrink-0"
                    />
                  ) : (
                    <div
                      className="w-12 h-12 rounded-2xl border-[2.5px] border-[#101521] flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${colorHex}33` }}
                    >
                      <GameIcon name={char.icon} className="w-6 h-6" style={{ color: colorHex }} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <GameIcon name={char.icon} className="w-4 h-4 shrink-0" style={{ color: colorHex }} />
                      <span className="font-display font-bold text-sm sm:text-base text-[#FFFDF7] truncate comic-stroke-sm">
                        {char.name}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Compact Icon + Number Stat Row */}
                <div className="grid grid-cols-4 gap-1.5 text-center">
                  <div className="cartoon-well rounded-xl py-1.5 px-1 flex flex-col items-center">
                    <Swords className="w-3.5 h-3.5 text-[#FF8A1E] mb-0.5" />
                    <span className="font-mono-num text-[11px] font-extrabold text-[#FFFDF7]">{char.bonuses.startingSwords}</span>
                  </div>
                  <div className="cartoon-well rounded-xl py-1.5 px-1 flex flex-col items-center">
                    <Flame className="w-3.5 h-3.5 text-rose-400 mb-0.5" />
                    <span className="font-mono-num text-[11px] font-extrabold text-[#FFFDF7]">{dmgPct}%</span>
                  </div>
                  <div className="cartoon-well rounded-xl py-1.5 px-1 flex flex-col items-center">
                    <Zap className="w-3.5 h-3.5 text-sky-400 mb-0.5" />
                    <span className="font-mono-num text-[11px] font-extrabold text-[#FFFDF7]">{char.bonuses.speed}</span>
                  </div>
                  <div className="cartoon-well rounded-xl py-1.5 px-1 flex flex-col items-center">
                    <Award className="w-3.5 h-3.5 text-purple-400 mb-0.5" />
                    <span className="font-mono-num text-[11px] font-extrabold text-[#FFFDF7]">{critPct}%</span>
                  </div>
                </div>
              </div>

              {unlocked ? (
                <button
                  onClick={() => onSelectChar(char.id)}
                  className={`cartoon-btn-sm w-full py-2 rounded-xl text-xs font-display font-bold cursor-pointer flex items-center justify-center gap-1.5 ${
                    selected
                      ? 'bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]'
                      : 'bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7]'
                  }`}
                >
                  {selected ? <Check className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{selected ? 'Equipped' : 'Equip'}</span>
                </button>
              ) : (
                <div className="flex gap-1.5">
                  {char.unlockCoins > 0 && (
                    <button
                      onClick={() => onUnlockCharWithCoins(char)}
                      disabled={profile.coins < char.unlockCoins}
                      className="cartoon-btn-sm flex-1 py-2 px-2 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] text-xs font-mono-num font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <GoldCoinIcon className="w-4 h-4" />
                      <span>{formatCoins(char.unlockCoins)}</span>
                    </button>
                  )}
                  {char.unlockAds > 0 && (
                    <button
                      onClick={() => onUnlockCharWithAd(char)}
                      disabled={hasAdblock}
                      className="cartoon-btn-sm flex-1 py-2 px-2 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1"
                    >
                      <Tv className="w-3.5 h-3.5 shrink-0" />
                      <span>{hasAdblock ? 'Off' : adsNeeded > 1 ? `${adsWatched}/${adsNeeded}` : 'Ad'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </ModalFrame>
  );
}

export function ArenasModal({
  profile,
  hasAdblock = false,
  adNotice = '',
  onSelectMap,
  onUnlockMapWithCoins,
  onUnlockMapWithAd,
  onClose,
}) {
  const unlockedMaps = profile.unlockedMaps || ['deep_moss'];
  const selectedMap = profile.selectedMap || 'deep_moss';
  const adProgress = profile.adProgress || {};

  return (
    <ModalFrame
      title="Arenas"
      icon={Layers}
      headerRight={<BalanceBadges coins={profile.coins} />}
      onClose={onClose}
    >
      {(hasAdblock || adNotice) && (
        <div className="cartoon-card !bg-[#4A3012] mb-3 px-3 py-2 rounded-2xl text-xs font-bold text-amber-200 flex items-center gap-2">
          <Tv className="w-4 h-4 shrink-0" />
          <span>{hasAdblock ? 'AdBlocker ON' : adNotice}</span>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {ARENA_MAPS.map((map) => {
          const unlocked = unlockedMaps.includes(map.id) || map.unlockType === 'free';
          const selected = selectedMap === map.id;
          const adsNeeded = Math.max(1, map.unlockAds || 1);
          const adsWatched = Number(adProgress[`map_${map.id}`] || 0);
          const previewUrl = getCartoonArenaPreviewUrl(map.id);

          return (
            <div
              key={map.id}
              className={`cartoon-card rounded-2xl p-3 flex items-center gap-3 transition ${
                selected ? '!bg-[#31436A] !border-[#FFD426]' : ''
              }`}
            >
              {/* Clean Visual Cartoon Arena Background Preview */}
              <div
                onClick={unlocked ? () => onSelectMap(map.id) : undefined}
                className={`cartoon-well relative w-28 h-24 sm:w-32 sm:h-24 rounded-2xl overflow-hidden shrink-0 ${
                  unlocked ? 'cursor-pointer' : ''
                }`}
              >
                {previewUrl ? (
                  <div
                    className="w-full h-full"
                    style={{
                      backgroundImage: `url(${previewUrl})`,
                      backgroundRepeat: 'repeat',
                      backgroundSize: '96px 96px',
                    }}
                  />
                ) : (
                  <div
                    className="w-full h-full"
                    style={{ backgroundColor: map.bgPrimary }}
                  />
                )}
              </div>

              {/* Unlock / Equip Controls */}
              <div className="flex-1 min-w-0 flex flex-col justify-center gap-2">

                {unlocked ? (
                  <button
                    type="button"
                    onClick={() => onSelectMap(map.id)}
                    className={`cartoon-btn-sm w-full py-2.5 px-3 rounded-xl text-xs font-display font-bold cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      selected
                        ? 'bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]'
                        : 'bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7]'
                    }`}
                  >
                    {selected ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Play className="w-3.5 h-3.5 shrink-0" />}
                    <span>{selected ? 'Equipped' : 'Equip'}</span>
                  </button>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {map.unlockCoins > 0 && (
                      <button
                        type="button"
                        onClick={() => onUnlockMapWithCoins(map)}
                        disabled={profile.coins < map.unlockCoins}
                        className="cartoon-btn-sm w-full py-2 px-2.5 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] text-xs font-mono-num font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <GoldCoinIcon className="w-4 h-4" />
                        <span>{formatCoins(map.unlockCoins)}</span>
                        <span className="text-[10px] font-extrabold opacity-80">
                          +{computePurchaseProgressionXp(map.unlockCoins)} XP
                        </span>
                      </button>
                    )}
                    {map.unlockAds > 0 && (
                      <button
                        type="button"
                        onClick={() => onUnlockMapWithAd(map)}
                        disabled={hasAdblock}
                        className="cartoon-btn-sm w-full py-2 px-2.5 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Tv className="w-3.5 h-3.5 shrink-0" />
                        <span>{hasAdblock ? 'Off' : adsNeeded > 1 ? `Watch Ad (${adsWatched}/${adsNeeded})` : 'Watch Ad'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </ModalFrame>
  );
}

export function ArmoryAndTauntModal({
  profile,
  hasAdblock = false,
  adNotice = '',
  onSelectSkin,
  onUnlockSkinWithCoins,
  onUnlockSkinWithAd,
  onSaveDeathMessage,
  onOpenShop,
  onClose,
}) {
  const [tab, setTab] = useState('skins'); // 'skins' | 'weapons' | 'taunt'
  const [draftMsg, setDraftMsg] = useState(profile.deathMessage || DEFAULT_DEATH_MESSAGE);
  const [publicAnnounce, setPublicAnnounce] = useState(Boolean(profile.publicKillAnnounce));
  const [savedNotice, setSavedNotice] = useState(false);

  const adProgress = profile.adProgress || {};

  const handleSaveTaunt = () => {
    const clean = sanitizeDeathMessage(draftMsg);
    setDraftMsg(clean);
    onSaveDeathMessage(clean, publicAnnounce);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <ModalFrame
      title="Swords"
      icon={Swords}
      headerRight={<BalanceBadges coins={profile.coins} onClickCoins={onOpenShop} />}
      onClose={onClose}
    >
      <div className="cartoon-well flex gap-1.5 p-1.5 rounded-2xl mb-4">
        {[
          { id: 'skins', label: 'Skins', icon: Swords },
          { id: 'weapons', label: 'Styles', icon: Flame },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-display font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                tab === t.id ? 'cartoon-btn-sm bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'skins' && (
        <>
          {(hasAdblock || adNotice) && (
            <div className="cartoon-card !bg-[#4A3012] mb-3 px-3 py-2 rounded-2xl text-xs font-bold text-amber-200 flex items-center gap-2">
              <Tv className="w-4 h-4 shrink-0" />
              <span>{hasAdblock ? 'AdBlocker ON' : adNotice}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {SWORD_SKINS.map((skin) => {
              const unlocked = profile.unlockedSkins.includes(skin.id);
              const selected = profile.selectedSkin === skin.id;
              const adsNeeded = Math.max(1, skin.unlockAds || 1);
              const adsWatched = Number(adProgress[`skin_${skin.id}`] || 0);
              const level = skin.tier || 1;
              const levelPct = Math.min(100, Math.round((level / 20) * 100));
              const powerPct = Math.round((skin.bonuses?.damageMult || 1) * 100);
              const powerBarPct = Math.min(100, Math.round((powerPct / 245) * 100));

              return (
                <div
                  key={skin.id}
                  className={`cartoon-card rounded-2xl p-3 flex flex-col justify-between gap-2.5 transition ${
                    selected ? '!bg-[#31436A] !border-[#FFD426]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <SwordSpritePreview skin={skin} className="w-14 h-20" />
                    <div className="min-w-0 flex-1 flex flex-col gap-2">
                      {/* Level Progression (Upward Arrow + Bar + Level Number) */}
                      <div className="flex items-center gap-2" aria-label={`Level ${level}`}>
                        <ArrowUp className="w-3.5 h-3.5 text-[#FFD426] shrink-0" />
                        <div className="cartoon-well flex-1 h-2.5 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#F59E0B] to-[#FEF08A] transition-all"
                            style={{ width: `${levelPct}%` }}
                          />
                        </div>
                        <span className="font-mono-num text-[11px] font-extrabold text-[#FEF08A] w-6 text-right shrink-0">
                          {level}
                        </span>
                      </div>

                      {/* Power Progression (Flame + Bar + Power Percentage) */}
                      <div className="flex items-center gap-2" aria-label={`Power ${powerPct}%`}>
                        <Flame className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <div className="cartoon-well flex-1 h-2.5 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#FF8A1E] to-[#FB7185] transition-all"
                            style={{ width: `${powerBarPct}%` }}
                          />
                        </div>
                        <span className="font-mono-num text-[11px] font-extrabold text-rose-300 w-9 text-right shrink-0">
                          {powerPct}%
                        </span>
                      </div>
                    </div>
                  </div>

                  {unlocked ? (
                    <button
                      type="button"
                      onClick={() => onSelectSkin(skin.id)}
                      className={`cartoon-btn-sm w-full py-2 rounded-xl text-xs font-display font-bold cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        selected ? 'bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]' : 'bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7]'
                      }`}
                    >
                      {selected ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Play className="w-3.5 h-3.5 shrink-0" />}
                      <span>{selected ? 'Equipped' : 'Equip'}</span>
                    </button>
                  ) : (
                    <div className="flex gap-1.5">
                      {skin.unlockCoins > 0 && (
                        <button
                          type="button"
                          onClick={() => onUnlockSkinWithCoins(skin)}
                          disabled={profile.coins < skin.unlockCoins}
                          title={`Unlocks sword and grants +${computePurchaseProgressionXp(skin.unlockCoins)} Progression XP`}
                          className="cartoon-btn-sm flex-1 py-1.5 px-2 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] text-xs font-mono-num font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <GoldCoinIcon className="w-4 h-4" />
                          <span>{formatCoins(skin.unlockCoins)}</span>
                          <span className="text-[9px] font-extrabold opacity-80">
                            +{computePurchaseProgressionXp(skin.unlockCoins)}XP
                          </span>
                        </button>
                      )}
                      {skin.unlockAds > 0 && (
                        <button
                          type="button"
                          onClick={() => onUnlockSkinWithAd(skin)}
                          disabled={hasAdblock}
                          className="cartoon-btn-sm flex-1 py-1.5 px-2 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Tv className="w-3.5 h-3.5 shrink-0" />
                          <span>{hasAdblock ? 'Off' : adsNeeded > 1 ? `${adsWatched}/${adsNeeded}` : 'Ad'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {tab === 'weapons' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {WEAPON_TYPES.map((w) => (
              <div key={w.id} className="cartoon-card rounded-2xl p-3 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border-2 border-[#101521]"
                    style={{ backgroundColor: `${w.color}33` }}
                  >
                    <GameIcon name={w.icon} className="w-4 h-4" style={{ color: w.color }} />
                  </div>
                  <div className="text-sm font-extrabold text-[#FFFDF7] truncate">{w.name}</div>
                </div>
                <span className="cartoon-well px-2 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold shrink-0" style={{ color: w.color }}>
                  {w.stat}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t-2 border-[#101521]">
            <h3 className="font-display text-sm font-bold text-[#FFD426] mb-2.5 flex items-center gap-1.5 comic-stroke-sm">
              <Zap className="w-4 h-4" />
              <span>Evolutions</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {WEAPON_EVOLUTIONS.map((ev) => (
                <div key={ev.id} className="cartoon-card rounded-2xl p-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border-2 border-[#101521]"
                      style={{ backgroundColor: `${ev.color}33` }}
                    >
                      <GameIcon name={ev.icon} className="w-4 h-4" style={{ color: ev.color }} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-[#FFFDF7] truncate">{ev.name}</div>
                      <div className="flex items-center gap-1 text-[11px] text-[#FFD426] font-extrabold">
                        <Swords className="w-3 h-3" />
                        <span>+</span>
                        <GameIcon name={ev.requires.includes('fire') ? 'Flame' : 'Zap'} className="w-3 h-3" />
                      </div>
                    </div>
                  </div>
                  <span className="cartoon-well px-2 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold text-[#FF8A1E] shrink-0">
                    {ev.stat}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}

const BOOST_ACCENTS = {
  forge: { bg: 'from-[#FF8A1E] to-[#DC2626]', text: 'text-[#FEF08A]', bar: 'bg-[#FF8A1E]' },
  blades: { bg: 'from-[#38BDF8] to-[#0284C7]', text: 'text-[#E0F2FE]', bar: 'bg-[#38BDF8]' },
  boots: { bg: 'from-[#34D399] to-[#059669]', text: 'text-[#D1FAE5]', bar: 'bg-[#34D399]' },
  crit: { bg: 'from-[#C084FC] to-[#7C3AED]', text: 'text-[#F3E8FF]', bar: 'bg-[#C084FC]' },
};

export function ShopModal({
  profile,
  hasAdblock = false,
  adNotice = '',
  onRewardCoins,
  onBuyUpgradeWithCoins,
  onBuyUpgradeWithAd,
  onClose,
}) {
  const upgrades = profile.shopUpgrades || {};
  const adProgress = profile.adProgress || {};

  return (
    <ModalFrame
      title="Coins & Power Boosts"
      icon={GoldCoinIcon}
      headerRight={<BalanceBadges coins={profile.coins} />}
      onClose={onClose}
      maxW="max-w-2xl"
    >
      {(hasAdblock || adNotice) && (
        <div className="cartoon-card !bg-[#4A3012] mb-4 px-3.5 py-2.5 rounded-2xl text-xs font-bold text-amber-200 flex items-center gap-2">
          <Tv className="w-4 h-4 shrink-0" />
          <span>{hasAdblock ? 'AdBlocker ON' : adNotice}</span>
        </div>
      )}

      {/* Add Coins Option (opened from + on coin counter) */}
      <div className="cartoon-card !bg-gradient-to-br !from-[#3B2E12] !to-[#251D0A] !border-[#101521] rounded-3xl p-4 sm:p-5 mb-5 flex flex-col sm:flex-row items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="cartoon-well w-14 h-14 rounded-2xl flex items-center justify-center shrink-0">
            <GoldCoinStackIcon className="w-11 h-11" />
          </div>
          <div className="min-w-0 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFD426]/20 border border-[#FFD426]/50 text-[#FEF08A] text-[10px] font-black uppercase tracking-wider mb-1">
              <span>Add Coins</span>
            </div>
            <div className="font-display font-bold text-xl sm:text-2xl text-[#FFFDF7] comic-stroke-sm">
              +250 Free Coins
            </div>
            <p className="text-xs text-amber-100/80 font-bold">
              Watch a short video to fill your coin stash
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRewardCoins}
          disabled={hasAdblock}
          className="cartoon-btn w-full sm:w-auto px-5 h-12 rounded-2xl bg-gradient-to-b from-[#FFD426] via-[#FBBF24] to-[#F59E0B] text-[#2E1900] font-display font-bold text-sm sm:text-base disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 shrink-0"
        >
          <Tv className="w-4 h-4 shrink-0" />
          <span>{hasAdblock ? 'AdBlocker ON' : 'Watch Ad & Earn 250 Coins'}</span>
        </button>
      </div>

      {/* Redesigned Cartoon Power Boosts */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-base sm:text-lg font-bold text-[#FFFDF7] flex items-center gap-2 comic-stroke-sm">
            <span className="cartoon-btn-sm w-7 h-7 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] flex items-center justify-center">
              <Zap className="w-4 h-4 fill-current" />
            </span>
            <span>Power Boosts</span>
          </h3>
          <span className="cartoon-well px-2.5 py-1 rounded-xl text-[11px] font-extrabold text-slate-300">
            Permanent Stats
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {SHOP_UPGRADES.map((upg) => {
            const lv = Math.min(upg.maxLevel, Number(upgrades[upg.id] || 0));
            const maxed = lv >= upg.maxLevel;
            const coinCost = maxed ? 0 : upg.coinCosts[lv];
            const adsNeeded = maxed ? 0 : upg.adCosts[lv];
            const adsWatched = Number(adProgress[`upg_${upg.id}`] || 0);
            const accent = BOOST_ACCENTS[upg.id] || BOOST_ACCENTS.forge;

            return (
              <div
                key={upg.id}
                className="cartoon-card rounded-3xl p-4 flex flex-col justify-between gap-3.5"
              >
                {/* Header: Icon + Name + Level + Stat Pill */}
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`cartoon-btn-sm w-11 h-11 rounded-2xl bg-gradient-to-b ${accent.bg} ${accent.text} flex items-center justify-center shrink-0`}
                    >
                      <GameIcon name={upg.icon} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-bold text-base text-[#FFFDF7] truncate comic-stroke-sm leading-tight">
                        {upg.name}
                      </div>
                      <div className="text-[11px] font-extrabold text-slate-300 font-mono-num mt-0.5">
                        {maxed ? 'MAX LEVEL' : `Lv. ${lv} / ${upg.maxLevel}`}
                      </div>
                    </div>
                  </div>
                  <div className="cartoon-well px-2.5 py-1 rounded-xl text-xs font-mono-num font-black text-[#34D399] shrink-0">
                    {upg.statBadge}
                  </div>
                </div>

                {/* Chunky Segmented Level Meter */}
                <div className="cartoon-well p-1.5 rounded-2xl grid gap-1.5" style={{ gridTemplateColumns: `repeat(${upg.maxLevel}, minmax(0, 1fr))` }}>
                  {Array.from({ length: upg.maxLevel }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-2.5 rounded-full border border-[#101521] transition-colors ${
                        i < lv ? `${accent.bar} shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]` : 'bg-[#0F1524]'
                      }`}
                    />
                  ))}
                </div>

                {/* Purchase / Watch Ad Action Row */}
                {maxed ? (
                  <div className="cartoon-btn-sm w-full h-10 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] text-[#072617] text-xs font-display font-bold flex items-center justify-center gap-1.5">
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>MAXED OUT</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onBuyUpgradeWithCoins(upg)}
                      disabled={profile.coins < coinCost}
                      title={`Grants +${computePurchaseProgressionXp(coinCost)} Progression XP`}
                      className="cartoon-btn-sm h-10 px-2 rounded-2xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] text-xs font-mono-num font-black disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                    >
                      <GoldCoinIcon className="w-4 h-4 shrink-0" />
                      <span>{formatCoins(coinCost)}</span>
                      <span className="text-[9px] font-extrabold opacity-80">
                        +{computePurchaseProgressionXp(coinCost)}XP
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onBuyUpgradeWithAd(upg)}
                      disabled={hasAdblock}
                      className="cartoon-btn-sm h-10 px-2.5 rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] text-xs font-display font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Tv className="w-3.5 h-3.5 shrink-0" />
                      <span>{hasAdblock ? 'Off' : adsNeeded > 1 ? `Ad ${adsWatched}/${adsNeeded}` : 'Watch Ad'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </ModalFrame>
  );
}

const LEADERBOARD_TABS = [
  { id: 'totalKills', label: 'Player Skill', short: 'Skill', icon: Swords },
  { id: 'accountLevel', label: 'Level', short: 'Level', icon: Award },
  { id: 'bestScore', label: 'Best Score', short: 'Score', icon: Trophy },
  { id: 'collectionValue', label: 'Collection', short: 'Vault', icon: ShoppingBag },
];

export function LeaderboardModal({ profile, onClose }) {
  const [metric, setMetric] = useState('totalKills');
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLiveCloud, setIsLiveCloud] = useState(false);

  useEffect(() => {
    setLoading(true);
    let active = true;

    const unsub = subscribeLeaderboard(
      metric,
      25,
      (cloudEntries) => {
        if (!active) return;
        setIsLiveCloud(true);
        cacheCloudLeaderboard(cloudEntries);
        setEntries(cloudEntries);
        setLoading(false);
      },
      () => {
        if (!active) return;
        setIsLiveCloud(false);
        setEntries(getLeaderboardEntries(metric, 25, profile));
        setLoading(false);
      }
    );

    return () => {
      active = false;
      unsub?.();
    };
  }, [metric, profile]);

  const userLevelState = computeLevelState(profile?.xp || 0);
  const userRankIdx = entries.findIndex((e) => e.isCurrentUser || (profile?.uid && e.uid === profile.uid));
  const userEntry = userRankIdx >= 0 ? entries[userRankIdx] : null;
  const userKills = Math.max(userEntry?.totalKills ?? 0, profile?.totalKills ?? 0);
  const userBestScore = Math.max(userEntry?.bestScore ?? 0, profile?.bestScore ?? 0);
  const userCollection = Math.max(userEntry?.collectionValue ?? 0, profile?.collectionValue ?? 0);

  const getMetricDisplay = (e) => {
    if (!e) return '0';
    if (metric === 'accountLevel') return `Lv.${e.accountLevel ?? 1}`;
    if (metric === 'totalKills') return `${formatCoins(e.totalKills ?? 0)}`;
    if (metric === 'bestScore') return formatCoins(e.bestScore ?? 0);
    if (metric === 'collectionValue') return formatCoins(e.collectionValue ?? 0);
    return formatCoins(e[metric] ?? 0);
  };

  const getFeaturedUserValue = () => {
    if (metric === 'accountLevel') return `Lv.${userLevelState.level}`;
    if (metric === 'totalKills') return formatCoins(userKills);
    if (metric === 'bestScore') return formatCoins(userBestScore);
    return formatCoins(userCollection);
  };

  const topThree = entries.slice(0, 3);
  const restEntries = entries.slice(3);

  const podiumConfigs = [
    {
      rank: 1,
      rankLabel: '1ST',
      entry: topThree[0] || null,
      orderClass: 'order-1 sm:order-2 sm:-mt-3',
      cardClass:
        'bg-gradient-to-b from-[#6B4E12] via-[#45310B] to-[#261B06] border-[3px] border-[#FFD426] shadow-[inset_0_2px_0_rgba(255,255,255,0.32),0_6px_0_#0A0E17,0_0_22px_rgba(255,212,38,0.28)]',
      badgeClass: 'bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900]',
      trophyClass: 'text-[#FFD426]',
      IconComp: Crown,
      minH: 'sm:min-h-[214px]',
    },
    {
      rank: 2,
      rankLabel: '2ND',
      entry: topThree[1] || null,
      orderClass: 'order-2 sm:order-1',
      cardClass:
        'bg-gradient-to-b from-[#43577A] via-[#2C3A56] to-[#1B2437] border-[2.5px] border-[#E2E8F0] shadow-[inset_0_2px_0_rgba(255,255,255,0.24),0_5px_0_#0A0E17,0_0_14px_rgba(226,232,240,0.16)]',
      badgeClass: 'bg-gradient-to-b from-[#F8FAFC] to-[#94A3B8] text-[#0F172A]',
      trophyClass: 'text-[#E2E8F0]',
      IconComp: Trophy,
      minH: 'sm:min-h-[196px]',
    },
    {
      rank: 3,
      rankLabel: '3RD',
      entry: topThree[2] || null,
      orderClass: 'order-3 sm:order-3',
      cardClass:
        'bg-gradient-to-b from-[#643A1F] via-[#412413] to-[#26140A] border-[2.5px] border-[#FB923C] shadow-[inset_0_2px_0_rgba(255,255,255,0.2),0_5px_0_#0A0E17,0_0_14px_rgba(251,146,60,0.18)]',
      badgeClass: 'bg-gradient-to-b from-[#FDBA74] to-[#C2410C] text-[#270E02]',
      trophyClass: 'text-[#FDBA74]',
      IconComp: Medal,
      minH: 'sm:min-h-[186px]',
    },
  ];

  const ActiveTabIcon = LEADERBOARD_TABS.find((t) => t.id === metric)?.icon || Trophy;

  return (
    <ModalFrame
      title="Global Leaderboard"
      subtitle={isLiveCloud ? 'Live Real-Time Player Rankings' : 'Local Rankings'}
      icon={Trophy}
      onClose={onClose}
      maxW="max-w-2xl"
    >
      {/* Dynamic Metric Filter Tabs */}
      <div className="cartoon-well grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-2xl mb-4">
        {LEADERBOARD_TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setMetric(t.id)}
              className={`py-2 px-2 rounded-xl text-[11px] sm:text-xs font-display font-bold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                metric === t.id
                  ? 'cartoon-btn-sm bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Current Player Rank & 4-Stat Summary Banner */}
      <div className="cartoon-card !bg-gradient-to-r !from-[#311F47] !to-[#221936] rounded-3xl px-4 sm:px-5 py-3.5 mb-5 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="cartoon-btn-sm w-11 h-11 rounded-2xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] flex items-center justify-center text-[#FFFDF7] shrink-0">
              <ActiveTabIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-200">
                {LEADERBOARD_TABS.find((t) => t.id === metric)?.label || 'Rank'}
              </div>
              <div className="text-sm font-bold text-[#FFD426] truncate">
                {userRankIdx >= 0 ? `Rank #${userRankIdx + 1} · ${profile?.username || 'You'}` : profile?.username || 'You'}
              </div>
            </div>
          </div>
          <div className="font-mono-num text-2xl sm:text-3xl font-black text-[#FFFDF7] comic-stroke-sm shrink-0">
            {getFeaturedUserValue()}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-white/10 text-center">
          <div className="cartoon-well rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold text-slate-300 truncate">Player Skill</div>
            <div className="font-mono-num text-xs font-black text-[#FFFDF7] truncate">{formatCoins(userKills)}</div>
          </div>
          <div className="cartoon-well rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold text-slate-300 truncate">Level</div>
            <div className="font-mono-num text-xs font-black text-[#38BDF8] truncate">Lv.{userLevelState.level}</div>
          </div>
          <div className="cartoon-well rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold text-slate-300 truncate">Best Score</div>
            <div className="font-mono-num text-xs font-black text-[#FF8A1E] truncate">{formatCoins(userBestScore)}</div>
          </div>
          <div className="cartoon-well rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold text-slate-300 truncate">Collection</div>
            <div className="font-mono-num text-xs font-black text-[#FFD426] truncate">{formatCoins(userCollection)}</div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm font-bold text-slate-300">Loading live rankings...</div>
      ) : entries.length === 0 ? (
        <div className="py-12 text-center text-sm font-bold text-slate-300 flex flex-col items-center gap-2">
          <Trophy className="w-8 h-8 text-slate-500" />
          <span>Be the first player on the live leaderboard!</span>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Highlighted Top 3 Champions Podium */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 items-end pt-1">
            {podiumConfigs.map(({ rank, rankLabel, entry, orderClass, cardClass, badgeClass, trophyClass, IconComp, minH }) => {
              if (!entry) return <div key={rank} className={`hidden sm:block ${orderClass}`} />;
              const isYou = Boolean(entry.isCurrentUser || (profile?.uid && entry.uid === profile.uid));
              const label = isYou ? `${entry.name} (You)` : entry.name;
              return (
                <div
                  key={`${rank}_${entry.uid || entry.name}`}
                  className={`${orderClass} ${cardClass} ${minH} rounded-3xl p-3 flex flex-col items-center justify-between gap-2 text-center transition ${
                    isYou ? 'ring-2 ring-[#34D399]' : ''
                  }`}
                >
                  <div className="flex flex-col items-center gap-1.5 w-full">
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg border-2 border-[#101521] font-mono-num text-[11px] font-black shadow-[0_2px_0_#0A0E17] ${badgeClass}`}
                      >
                        #{rank} {rankLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#101521]/85 font-mono-num text-[11px] font-extrabold text-[#38BDF8]">
                        Lv.{entry.accountLevel ?? 1}
                      </span>
                    </div>

                    <div className="flex items-center justify-center gap-2 w-full mt-0.5">
                      <div className="w-9 h-9 rounded-2xl bg-[#101521]/65 border-2 border-[#101521] flex items-center justify-center shrink-0">
                        <IconComp className={`w-5 h-5 ${trophyClass}`} />
                      </div>
                      <div className="min-w-0 text-left flex-1">
                        <div
                          className={`font-display text-sm font-bold truncate comic-stroke-sm ${
                            isYou ? 'text-[#34D399]' : 'text-[#FFFDF7]'
                          }`}
                        >
                          {label}
                        </div>
                        <div className="text-[10px] font-extrabold text-amber-200/90 truncate">
                          {entry.rankTitle || 'Recruit'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* All 4 Leaderboard Stats */}
                  <div className="w-full grid grid-cols-2 gap-1.5 text-left">
                    <div className="cartoon-well rounded-xl px-2 py-1">
                      <div className="text-[9px] font-bold text-slate-400">Player Skill</div>
                      <div className="font-mono-num text-xs font-black text-[#FFFDF7] truncate">
                        {formatCoins(entry.totalKills ?? 0)}
                      </div>
                    </div>
                    <div className="cartoon-well rounded-xl px-2 py-1">
                      <div className="text-[9px] font-bold text-slate-400">Level</div>
                      <div className="font-mono-num text-xs font-black text-[#38BDF8] truncate">
                        Lv.{entry.accountLevel ?? 1}
                      </div>
                    </div>
                    <div className="cartoon-well rounded-xl px-2 py-1">
                      <div className="text-[9px] font-bold text-slate-400">Best Score</div>
                      <div className="font-mono-num text-xs font-black text-[#FF8A1E] truncate">
                        {formatCoins(entry.bestScore ?? 0)}
                      </div>
                    </div>
                    <div className="cartoon-well rounded-xl px-2 py-1">
                      <div className="text-[9px] font-bold text-slate-400">Collection</div>
                      <div className="font-mono-num text-xs font-black text-[#FFD426] truncate">
                        {formatCoins(entry.collectionValue ?? 0)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Remaining Ranked Players (#4+) */}
          {restEntries.length > 0 && (
            <div className="space-y-2 pt-1">
              {restEntries.map((e, idx) => {
                const rank = idx + 4;
                const isYou = Boolean(e.isCurrentUser || (profile?.uid && e.uid === profile.uid));
                const label = isYou ? `${e.name} (You)` : e.name;
                return (
                  <div
                    key={`${e.uid || e.name}_${rank}`}
                    className={`cartoon-card flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl ${
                      isYou ? '!bg-[#1E3B35] !border-[#34D399]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between sm:justify-start gap-2.5 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num text-sm font-black text-slate-300 w-7 shrink-0">
                          #{rank}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`text-sm font-bold truncate ${
                              isYou ? 'text-[#34D399]' : 'text-[#FFFDF7]'
                            }`}
                          >
                            {label}
                          </div>
                          <div className="text-[10px] font-bold text-slate-400 truncate">
                            {e.rankTitle || 'Recruit'}
                          </div>
                        </div>
                      </div>
                      <div className="sm:hidden font-mono-num text-sm font-black text-[#FFD426] shrink-0">
                        {getMetricDisplay(e)}
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 sm:gap-2 text-center shrink-0">
                      <div className="cartoon-well rounded-lg px-2 py-1">
                        <div className="text-[9px] font-bold text-slate-400">Skill</div>
                        <div className="font-mono-num text-[11px] font-black text-[#FFFDF7]">{formatCoins(e.totalKills ?? 0)}</div>
                      </div>
                      <div className="cartoon-well rounded-lg px-2 py-1">
                        <div className="text-[9px] font-bold text-slate-400">Level</div>
                        <div className="font-mono-num text-[11px] font-black text-[#38BDF8]">Lv.{e.accountLevel ?? 1}</div>
                      </div>
                      <div className="cartoon-well rounded-lg px-2 py-1">
                        <div className="text-[9px] font-bold text-slate-400">Best</div>
                        <div className="font-mono-num text-[11px] font-black text-[#FF8A1E]">{formatCoins(e.bestScore ?? 0)}</div>
                      </div>
                      <div className="cartoon-well rounded-lg px-2 py-1">
                        <div className="text-[9px] font-bold text-slate-400">Collection</div>
                        <div className="font-mono-num text-[11px] font-black text-[#FFD426]">{formatCoins(e.collectionValue ?? 0)}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ModalFrame>
  );
}

export function SettingsModal({ profile, onUpdateProfile, onClose }) {
  const [nameInput, setNameInput] = useState(profile.username);
  const s = profile.settings;
  const musicMode = !s.musicEnabled ? 'off' : s.musicMode || 'game';
  const customTrackName = s.customMusicName || soundEngine.customTrackName || '';

  const updateSetting = (patch) => {
    onUpdateProfile({
      ...profile,
      settings: { ...s, ...patch },
    });
  };

  const handleUploadMusic = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    soundEngine.unlock();
    const savedName = await soundEngine.setCustomMusicFile(file);
    updateSetting({
      musicEnabled: true,
      musicMode: 'custom',
      customMusicName: savedName || file.name,
    });
  };

  return (
    <ModalFrame title="Settings" subtitle="Audio, performance, and player profile" icon={Volume2} onClose={onClose} maxW="max-w-lg">
      <div className="space-y-4">
        <div className="cartoon-card rounded-2xl p-4">
          <label className="block text-xs font-extrabold text-slate-200 mb-1.5">Warrior Name</label>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={16}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="cartoon-well flex-1 px-3 py-2 rounded-xl text-sm font-bold text-[#FFFDF7] outline-none focus:border-[#FFD426]"
            />
            <button
              onClick={() => onUpdateProfile({ ...profile, username: sanitizeUsername(nameInput), customName: true })}
              className="cartoon-btn-sm px-3.5 py-2 rounded-xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] text-xs font-display font-bold cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>

        <div className="cartoon-card rounded-2xl p-4 space-y-3">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-extrabold text-[#FFFDF7] flex items-center gap-1.5">
                <Music className="w-4 h-4 text-[#FF8A1E]" />
                <span>Gaming Music</span>
              </span>
              <span className="text-[11px] font-bold text-slate-300">
                {musicMode === 'custom' ? 'Playing Your Track' : musicMode === 'off' ? 'Muted (Own App Music)' : 'Built-in'}
              </span>
            </div>

            <div className="cartoon-well grid grid-cols-3 gap-1.5 p-1 rounded-xl">
              {[
                { id: 'game', label: 'Game' },
                { id: 'custom', label: 'My Music' },
                { id: 'off', label: 'Muted / App' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    if (opt.id === 'off') {
                      updateSetting({ musicEnabled: false, musicMode: 'off' });
                    } else if (opt.id === 'custom') {
                      updateSetting({ musicEnabled: true, musicMode: 'custom' });
                    } else {
                      updateSetting({ musicEnabled: true, musicMode: 'game' });
                    }
                  }}
                  className={`py-1.5 rounded-lg text-xs font-display font-bold transition cursor-pointer ${
                    musicMode === opt.id ? 'cartoon-btn-sm bg-[#FF8A1E] text-[#FFFDF7]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Upload Personal Gaming Music Track */}
          <div className="cartoon-well rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#FFFDF7] truncate">
                  {customTrackName || 'No custom track selected'}
                </div>
                <div className="text-[10px] text-slate-400">
                  Play your own MP3 / WAV / OGG music while playing
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <label className="cartoon-btn-sm px-2.5 py-1.5 rounded-xl bg-[#FF8A1E] text-[#FFFDF7] text-xs font-bold flex items-center gap-1 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{customTrackName ? 'Change' : 'Choose'}</span>
                  <input type="file" accept="audio/*" onChange={handleUploadMusic} className="hidden" />
                </label>
                {customTrackName && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.clearCustomMusic();
                      updateSetting({ customMusicName: '', musicMode: 'game' });
                    }}
                    aria-label="Remove custom music"
                    className="cartoon-btn-sm p-1.5 rounded-xl bg-[#4A1C28] text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Master Volume */}
          <div className="pt-1">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-bold text-[#FFFDF7]">Master Volume</span>
              <span className="text-xs font-mono-num font-bold text-[#FFD426]">{Math.round((s.masterVolume ?? 1.0) * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={s.masterVolume ?? 1.0}
              onChange={(e) => updateSetting({ masterVolume: Number(e.target.value) })}
              className="w-full accent-[#FF8A1E] cursor-pointer"
            />
          </div>

          {/* Game Music Volume */}
          <div className="pt-2 border-t-2 border-[#101521]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-bold text-[#FFFDF7]">Music Volume</span>
              <span className="text-xs font-mono-num font-bold text-[#FFD426]">{Math.round((s.musicVolume ?? 0.55) * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={s.musicVolume ?? 0.55}
              onChange={(e) => updateSetting({ musicVolume: Number(e.target.value) })}
              className="w-full accent-[#FF8A1E] cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t-2 border-[#101521]">
            <div>
              <div className="text-sm font-bold text-[#FFFDF7]">Only My Sounds</div>
              <div className="text-[11px] text-slate-300">Mute other players&apos; distant sword clashes &amp; hits</div>
            </div>
            <button
              onClick={() => updateSetting({ onlyMySounds: !(s.onlyMySounds ?? true) })}
              className={`cartoon-btn-sm px-3 py-1 rounded-xl text-xs font-display font-bold cursor-pointer ${
                (s.onlyMySounds ?? true) ? 'bg-[#10B981] text-[#072617]' : 'bg-[#34466E] text-slate-200'
              }`}
            >
              {(s.onlyMySounds ?? true) ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center justify-between pt-2 border-t-2 border-[#101521]">
            <span className="text-sm font-bold text-[#FFFDF7]">Sound Effects Volume</span>
            <span className="text-xs font-mono-num font-bold text-[#FFD426]">{Math.round((s.sfxVolume ?? 0.75) * 100)}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={s.sfxVolume ?? 0.75}
            onChange={(e) => updateSetting({ sfxVolume: Number(e.target.value) })}
            className="w-full accent-[#FF8A1E] cursor-pointer"
          />
        </div>

        <div className="cartoon-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-[#FFFDF7]">Reduced Particles</div>
              <div className="text-xs text-slate-300">Improves FPS on low-end mobile devices</div>
            </div>
            <button
              onClick={() => updateSetting({ reducedParticles: !s.reducedParticles })}
              className={`cartoon-btn-sm px-3 py-1 rounded-xl text-xs font-display font-bold cursor-pointer ${
                s.reducedParticles ? 'bg-[#FF8A1E] text-[#FFFDF7]' : 'bg-[#34466E] text-slate-200'
              }`}
            >
              {s.reducedParticles ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              <div className="text-sm font-bold text-[#FFFDF7]">Arena Layout</div>
              <div className="text-xs text-slate-300">Set before battle starts</div>
            </div>
            <div className="cartoon-well flex gap-1 p-1 rounded-xl">
              {['auto', 'landscape', 'portrait'].map((o) => (
                <button
                  key={o}
                  onClick={() => updateSetting({ orientationPref: o })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                    s.orientationPref === o ? 'bg-[#FF8A1E] text-[#FFFDF7]' : 'text-slate-300'
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="cartoon-well rounded-2xl p-3 text-xs font-bold text-slate-300 flex items-center justify-between">
          <span>CrazyGames Data Sync: {crazyGames.isDataModuleAvailable() ? 'Active' : 'Local Fallback'}</span>
          <span>WASD / Arrows / Touch</span>
        </div>
      </div>
    </ModalFrame>
  );
}

export function MultiplayerModal({
  selectedMode,
  selectedMap,
  onQuickPlay,
  onCreatePublic,
  onCreatePrivate,
  onJoinCode,
  onStartSolo,
  onClose,
}) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [privateSlots, setPrivateSlots] = useState(4);
  const [noRoomPrompt, setNoRoomPrompt] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshRooms = async () => {
    setLoading(true);
    const list = await multiplayerClient.fetchOpenRooms();
    setRooms(list);
    setLoading(false);
  };

  useEffect(() => {
    refreshRooms();
  }, []);

  const handleQuickPlayClick = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      const joined = await onQuickPlay();
      if (!joined) {
        setNoRoomPrompt(true);
      }
    } catch (e) {
      setErrorMsg(e.message || 'Matchmaking unavailable');
      setNoRoomPrompt(true);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinByCodeClick = async (overrideCode) => {
    const clean = sanitizeRoomLookup(overrideCode ?? codeInput);
    if (!clean) {
      setErrorMsg('Enter a valid room code');
      return;
    }
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await onJoinCode(clean);
      if (res && !res.ok) {
        setErrorMsg(res.error || 'Room not found or already closed');
        await refreshRooms();
      }
    } catch (e) {
      setErrorMsg(e?.message || 'Room not found');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePublicClick = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      await onCreatePublic();
    } catch (e) {
      setErrorMsg(e?.message || 'Unable to create public room');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePrivateClick = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      await onCreatePrivate(privateSlots);
    } catch (e) {
      setErrorMsg(e?.message || 'Unable to create private room');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      title="Multiplayer Arena"
      subtitle={`Mode: ${GAME_MODES.find((m) => m.id === selectedMode)?.name} · Map: ${ARENA_MAPS.find((m) => m.id === selectedMap)?.name}`}
      icon={Globe}
      onClose={onClose}
    >
      {errorMsg && (
        <div className="cartoon-card !bg-[#4A1C28] mb-3 px-3.5 py-2 rounded-2xl text-xs font-bold text-rose-200">
          {errorMsg}
        </div>
      )}

      {noRoomPrompt && (
        <div className="cartoon-card mb-4 rounded-2xl p-4">
          <div className="text-sm font-extrabold text-[#FFFDF7] mb-1">No Open Public Rooms Found</div>
          <p className="text-xs text-slate-300 mb-3">
            Create a new public room (15s wait timer then AI bots fill remaining slots) or jump straight into Solo Bot Mode.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleCreatePublicClick}
              disabled={busy}
              className="cartoon-btn-sm px-4 py-2 rounded-xl bg-[#FF8A1E] text-[#FFFDF7] text-xs font-display font-bold cursor-pointer"
            >
              Create Public Room
            </button>
            <button
              onClick={onStartSolo}
              className="cartoon-btn-sm px-4 py-2 rounded-xl bg-[#38BDF8] text-[#082032] text-xs font-display font-bold cursor-pointer"
            >
              Play Solo Bots
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
        <button
          onClick={handleQuickPlayClick}
          disabled={busy}
          className="cartoon-btn p-4 rounded-2xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] text-left cursor-pointer flex items-center justify-between"
        >
          <div>
            <div className="font-display text-base font-bold comic-stroke-sm">Quick Play</div>
            <div className="text-xs text-amber-100 font-bold">Join open match or auto-fill bots</div>
          </div>
          <Play className="w-6 h-6 shrink-0 fill-current" />
        </button>

        <button
          onClick={handleCreatePublicClick}
          disabled={busy}
          className="cartoon-card hover:bg-[#2F4168] p-4 rounded-2xl text-left transition cursor-pointer flex items-center justify-between"
        >
          <div>
            <div className="font-display text-base font-bold text-[#FFFDF7]">Create Public Room</div>
            <div className="text-xs text-slate-300 font-bold">Up to 10 warriors · 15s matchmaking</div>
          </div>
          <Users className="w-6 h-6 text-[#FF8A1E] shrink-0" />
        </button>

        <div className="cartoon-card p-4 rounded-2xl flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-display text-base font-bold text-[#FFFDF7]">Private Room</div>
              <div className="text-xs text-slate-300 font-bold">Invite friends by code or link</div>
            </div>
            <Lock className="w-5 h-5 text-[#FFD426]" />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={privateSlots}
              onChange={(e) => setPrivateSlots(Number(e.target.value))}
              className="cartoon-well px-2.5 py-2 rounded-xl text-xs font-bold text-[#FFFDF7]"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n} Players</option>
              ))}
            </select>
            <button
              onClick={handleCreatePrivateClick}
              disabled={busy}
              className="cartoon-btn-sm flex-1 py-2 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] font-display font-bold text-xs cursor-pointer"
            >
              Create Private
            </button>
          </div>
        </div>

        <div className="cartoon-card p-4 rounded-2xl flex flex-col justify-between gap-2.5">
          <div>
            <div className="font-display text-base font-bold text-[#FFFDF7]">Join by Room Code</div>
            <div className="text-xs text-slate-300 font-bold">Enter a friend's room code or ID</div>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !busy) handleJoinByCodeClick();
              }}
              placeholder="CODE"
              maxLength={24}
              className="cartoon-well flex-1 px-3 py-2 rounded-xl text-xs font-bold text-[#FFFDF7] font-mono-num uppercase outline-none focus:border-[#FFD426]"
            />
            <button
              onClick={() => handleJoinByCodeClick()}
              disabled={busy}
              className="cartoon-btn-sm px-4 py-2 rounded-xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] text-[#FFFDF7] font-display font-bold text-xs cursor-pointer"
            >
              Join
            </button>
          </div>
        </div>
      </div>

      {/* Active Public Rooms */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-display text-sm font-bold text-[#FFFDF7]">Open Public Rooms</h3>
          <button
            onClick={refreshRooms}
            className="text-xs font-bold text-[#38BDF8] hover:text-sky-300 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="text-xs text-slate-300 py-4 text-center">Scanning rooms...</div>
        ) : rooms.length === 0 ? (
          <div className="cartoon-well text-xs font-bold text-slate-400 py-4 text-center rounded-2xl">
            No active public rooms right now. Create one above!
          </div>
        ) : (
          <div className="space-y-2">
            {rooms.map((r) => (
              <div
                key={r.roomId}
                className="cartoon-card flex items-center justify-between rounded-2xl px-3.5 py-2.5"
              >
                <div>
                  <div className="text-sm font-extrabold text-[#FFFDF7] font-mono-num">
                    {r.roomCode || r.roomId} · <span className="text-[#FF8A1E] font-sans capitalize">{r.mode.replace('_', ' ')}</span>
                  </div>
                  <div className="text-[11px] text-slate-300 font-bold">
                    Map: {ARENA_MAPS.find((m) => m.id === r.mapId)?.name || r.mapId} · {r.phase}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono-num font-bold text-slate-200">{r.clients}/{r.maxClients}</span>
                  <button
                    onClick={() => handleJoinByCodeClick(r.roomCode || r.roomId)}
                    disabled={busy}
                    className="cartoon-btn-sm px-3 py-1.5 rounded-xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] text-xs font-display font-bold cursor-pointer"
                  >
                    Join
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

export function AdPreviewModal({ adState, onComplete, onCancel }) {
  const [secondsLeft, setSecondsLeft] = useState(3);

  useEffect(() => {
    if (!adState) return;
    setSecondsLeft(3);
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [adState]);

  if (!adState) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="cartoon-panel animate-cartoon-pop w-full max-w-sm rounded-3xl p-6 text-center">
        <Tv className="w-10 h-10 text-[#38BDF8] mx-auto mb-3" />
        <h3 className="font-display text-xl font-bold text-[#FFFDF7] mb-1 comic-stroke-sm">Rewarded Sponsor Preview</h3>
        <p className="text-xs text-slate-300 font-bold mb-4">
          {adState.label}
        </p>

        <div className="cartoon-well py-4 mb-4 rounded-2xl font-display text-3xl font-bold text-[#FFD426] comic-stroke-sm">
          {secondsLeft > 0 ? `${secondsLeft}s` : 'Reward Ready!'}
        </div>

        <div className="flex gap-2.5">
          <button
            onClick={onCancel}
            className="cartoon-btn-sm flex-1 py-2.5 rounded-2xl bg-[#34466E] text-[#FFFDF7] text-xs font-display font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            disabled={secondsLeft > 0}
            onClick={onComplete}
            className="cartoon-btn-sm flex-1 py-2.5 rounded-2xl bg-gradient-to-b from-[#34D399] to-[#10B981] disabled:opacity-40 text-[#082417] text-xs font-display font-bold cursor-pointer"
          >
            Claim Reward
          </button>
        </div>
      </div>
    </div>
  );
}

