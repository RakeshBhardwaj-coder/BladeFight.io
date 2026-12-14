import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Eye,
  Lock,
  MessageSquareQuote,
  Play,
  RotateCcw,
  ShoppingBag,
  Shuffle,
  Smile,
  Tv,
  User,
  X,
} from 'lucide-react';
import { CoinTreasuryBadge, GoldCoinIcon, WatchAdIcon } from './CoinUI.jsx';
import { computePurchaseProgressionXp } from '../data/ProgressionSystem.js';
import { TAUNT_OPTIONS } from '../data/gameConfig.js';
import {
  DEFAULT_CUSTOM_FACE_CONFIG,
  EYE_SHEET_SPEC,
  FACE_SHAPES_META,
  FACE_SHEET_SPEC,
  FACE_TINT_OPTIONS,
  MOUTH_SHEET_SPEC,
  STARTER_UNLOCKED_EMOJIS,
  STARTER_UNLOCKED_EYES,
  STARTER_UNLOCKED_FACES,
  calculateTotalCustomizationValue,
  composeCustomFaceCanvas,
  detectCanvasColorTheme,
  getEmojiCoinPrice,
  getEyeCoinPrice,
  getFaceCoinPrice,
  loadAllCustomizerSheets,
  setCachedCustomFaceTheme,
} from '../systems/FaceCustomizer.js';

export default function FaceCustomizerModal({
  profile,
  hasAdblock = false,
  adNotice = '',
  onLivePreviewChange,
  onPurchaseCustomization,
  onWatchAdForCoins,
  onSaveCustomFace,
  onSaveTaunt,
  onPurchaseTaunt,
  onClose,
}) {
  const unlockedFaces = useMemo(
    () => Array.from(new Set([...STARTER_UNLOCKED_FACES, ...(profile?.unlockedFaces || [])])),
    [profile?.unlockedFaces]
  );
  const unlockedEyes = useMemo(
    () => Array.from(new Set([...STARTER_UNLOCKED_EYES, ...(profile?.unlockedEyes || [])])),
    [profile?.unlockedEyes]
  );
  const unlockedEmojis = useMemo(
    () => Array.from(new Set([...STARTER_UNLOCKED_EMOJIS, ...(profile?.unlockedEmojis || [])])),
    [profile?.unlockedEmojis]
  );
  const unlockedTaunts = useMemo(
    () => Array.from(new Set(['better_luck', 'too_slow', 'blade_win', ...(profile?.unlockedTaunts || [])])),
    [profile?.unlockedTaunts]
  );
  const [selectedTaunt, setSelectedTaunt] = useState(() => profile?.deathMessage || 'Better luck next time!');

  const [draft, setDraft] = useState(() => {
    const saved = { ...DEFAULT_CUSTOM_FACE_CONFIG, ...(profile?.customFace || {}) };
    if (!unlockedFaces.includes(saved.faceIndex)) {
      saved.faceIndex = STARTER_UNLOCKED_FACES[0];
    }
    if (!unlockedEyes.includes(saved.eyeIndex)) {
      saved.eyeIndex = STARTER_UNLOCKED_EYES[0];
    }
    if (!unlockedEmojis.includes(saved.mouthIndex)) {
      saved.mouthIndex = STARTER_UNLOCKED_EMOJIS[0];
    }
    return saved;
  });
  const [activeTab, setActiveTab] = useState('faces'); // 'faces' | 'eyes' | 'mouths'
  const [sheets, setSheets] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    loadAllCustomizerSheets()
      .then((loaded) => {
        if (!mounted) return;
        setSheets(loaded);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const previewResult = useMemo(() => {
    if (!sheets) return { dataUrl: null, detectedTheme: '' };
    const canvas = composeCustomFaceCanvas(sheets, draft, 160);
    const explicitTint = draft.faceTint && draft.faceTint !== 'none' ? draft.faceTint : '';
    const detectedTheme = explicitTint === 'gold' ? 'yellow' : explicitTint || detectCanvasColorTheme(canvas);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      detectedTheme,
    };
  }, [sheets, draft]);
  const previewDataUrl = previewResult.dataUrl;

  const isFaceUnlocked = unlockedFaces.includes(draft.faceIndex);
  const isEyeUnlocked = unlockedEyes.includes(draft.eyeIndex);
  const isEmojiUnlocked = unlockedEmojis.includes(draft.mouthIndex);
  const allSelectedUnlocked = isFaceUnlocked && isEyeUnlocked && isEmojiUnlocked;

  const selectedFacePrice = getFaceCoinPrice(draft.faceIndex);
  const selectedEyePrice = getEyeCoinPrice(draft.eyeIndex);
  const selectedEmojiPrice = getEmojiCoinPrice(draft.mouthIndex);

  const pendingItems = useMemo(() => {
    const items = [];
    if (!isEmojiUnlocked && selectedEmojiPrice > 0) {
      items.push({
        key: 'emoji',
        label: `Emoji #${draft.mouthIndex + 1}`,
        index: draft.mouthIndex,
        price: selectedEmojiPrice,
      });
    }
    if (!isEyeUnlocked && selectedEyePrice > 0) {
      items.push({
        key: 'eyes',
        label: `Eyes #${draft.eyeIndex + 1}`,
        index: draft.eyeIndex,
        price: selectedEyePrice,
      });
    }
    if (!isFaceUnlocked && selectedFacePrice > 0) {
      items.push({
        key: 'face',
        label: FACE_SHAPES_META[draft.faceIndex]?.name || `Face #${draft.faceIndex + 1}`,
        index: draft.faceIndex,
        price: selectedFacePrice,
      });
    }
    return items;
  }, [
    isEmojiUnlocked,
    isEyeUnlocked,
    isFaceUnlocked,
    draft.mouthIndex,
    draft.eyeIndex,
    draft.faceIndex,
    selectedEmojiPrice,
    selectedEyePrice,
    selectedFacePrice,
  ]);

  const totalPurchasePrice = useMemo(
    () => pendingItems.reduce((sum, item) => sum + item.price, 0),
    [pendingItems]
  );

  const totalCustomizationValue = useMemo(() => calculateTotalCustomizationValue(profile), [profile]);
  const canAfford = (profile?.coins || 0) >= totalPurchasePrice;

  useEffect(() => {
    if (previewDataUrl && allSelectedUnlocked) {
      onLivePreviewChange?.(previewDataUrl, previewResult.detectedTheme);
    }
  }, [previewDataUrl, previewResult.detectedTheme, allSelectedUnlocked, onLivePreviewChange]);

  const activeSheet = sheets?.[activeTab];

  const handleShufflePreview = () => {
    setDraft((prev) => ({
      ...prev,
      enabled: true,
      faceIndex: Math.floor(Math.random() * FACE_SHEET_SPEC.count),
      eyeIndex: Math.floor(Math.random() * EYE_SHEET_SPEC.count),
      mouthIndex: Math.floor(Math.random() * MOUTH_SHEET_SPEC.count),
    }));
  };

  const handleSaveAndEquip = (enableFace = true) => {
    if (enableFace && !allSelectedUnlocked) return;
    const detectedTheme = enableFace ? previewResult.detectedTheme || '' : '';
    if (enableFace) {
      setCachedCustomFaceTheme(detectedTheme);
    } else {
      setCachedCustomFaceTheme('');
    }
    const nextCfg = { ...draft, enabled: enableFace, detectedTheme };
    onSaveCustomFace(nextCfg, previewDataUrl);
    onClose();
  };

  const handleBuySelected = () => {
    if (totalPurchasePrice <= 0 || !canAfford) return;
    const detectedTheme = previewResult.detectedTheme || '';
    setCachedCustomFaceTheme(detectedTheme);
    const nextCfg = { ...draft, enabled: true, detectedTheme };
    onPurchaseCustomization?.(
      {
        faceIndex: isFaceUnlocked ? null : draft.faceIndex,
        eyeIndex: isEyeUnlocked ? null : draft.eyeIndex,
        emojiIndex: isEmojiUnlocked ? null : draft.mouthIndex,
        totalCost: totalPurchasePrice,
        customFaceCfg: nextCfg,
      },
      previewDataUrl
    );
  };

  return (
    <div className="fixed inset-0 z-[55] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 md:p-5 [@media(max-height:520px)]:p-2">
      <div className="cartoon-panel animate-cartoon-pop w-full max-w-4xl max-h-[92dvh] rounded-3xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 sm:px-5 py-2.5 sm:py-3 [@media(max-height:660px)]:py-2 border-b-[3px] border-[#101521] bg-[#243354] shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="cartoon-btn-sm w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-[#FF8A1E] flex items-center justify-center text-[#FFFDF7] shrink-0">
              <Smile className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-[#FFFDF7] leading-tight comic-stroke-sm truncate">
              Customize
            </h2>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              className="cartoon-card h-9 px-2.5 sm:px-3 rounded-2xl !bg-[#1A2942] flex items-center gap-1.5 text-xs font-extrabold"
              title="Total coin value of all purchased customizations"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span className="text-slate-300 hidden md:inline">Total Value:</span>
              <GoldCoinIcon className="w-4 h-4 shrink-0" />
              <span className="font-mono-num text-[#FFD426]">{totalCustomizationValue.toLocaleString()}</span>
            </div>
            <CoinTreasuryBadge coins={profile?.coins || 0} size="sm" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="cartoon-btn-sm w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scroll p-3.5 sm:p-4 md:p-5 [@media(max-height:660px)]:p-3.5">
          {(hasAdblock || adNotice) && (
            <div className="cartoon-card !bg-[#4A3012] mb-3 px-3 py-2 rounded-2xl text-xs text-amber-200 font-bold flex items-center gap-2">
              <Tv className="w-4 h-4 shrink-0" />
              <span>{hasAdblock ? 'AdBlocker ON' : adNotice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-4 md:gap-5">
            {/* Left Column: Preview, Shuffle, Swatches, Eye Size, Total Checkout / Equip */}
            <div className="md:col-span-5 flex flex-col gap-3">
              <div className="cartoon-card rounded-3xl p-3.5 sm:p-4 flex flex-col items-center gap-3">
                {/* Checkered transparent preview canvas */}
                <div
                  className="cartoon-well relative w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 [@media(max-height:660px)]:w-28 [@media(max-height:660px)]:h-28 rounded-3xl flex items-center justify-center overflow-hidden"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #1E2942 25%, transparent 25%), linear-gradient(-45deg, #1E2942 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1E2942 75%), linear-gradient(-45deg, transparent 75%, #1E2942 75%)',
                    backgroundSize: '20px 20px',
                    backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                    backgroundColor: '#141C2E',
                  }}
                >
                  {loading ? (
                    <div className="w-6 h-6 rounded-full border-2 border-[#FF8A1E] border-t-transparent animate-spin" />
                  ) : previewDataUrl ? (
                    <img
                      src={previewDataUrl}
                      alt="Face Preview"
                      className="w-32 h-32 object-contain drop-shadow-[0_4px_0_rgba(16,21,33,0.65)]"
                    />
                  ) : null}
                  {!allSelectedUnlocked && (
                    <span className="cartoon-btn-sm absolute top-2 right-2 w-7 h-7 rounded-xl bg-[#141C2E] flex items-center justify-center text-[#FFD426]">
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>

                {/* Randomize Preview + Watch Ad & Earn 250 Coins */}
                <div className="w-full flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleShufflePreview}
                    disabled={loading}
                    className="cartoon-btn-sm w-full py-2 px-3 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Random</span>
                  </button>
                  <button
                    type="button"
                    onClick={onWatchAdForCoins}
                    disabled={hasAdblock || loading}
                    className="cartoon-btn-sm w-full py-2 px-3 rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] disabled:opacity-40 disabled:cursor-not-allowed text-[#FFFDF7] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <WatchAdIcon className="w-4 h-4 shrink-0" />
                    <GoldCoinIcon className="w-4 h-4 shrink-0" />
                    <span>{hasAdblock ? 'AdBlocker ON' : 'Watch Ad & Earn 250 Coins'}</span>
                  </button>
                </div>
              </div>

              {/* Pure Circular Color Swatches */}
              <div className="cartoon-card rounded-2xl p-3 flex flex-wrap items-center justify-center gap-2">
                {FACE_TINT_OPTIONS.map((t) => {
                  const active = (draft.faceTint || 'none') === t.id;
                  const isOriginal = t.id === 'none';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, faceTint: t.id }))}
                      aria-label={t.label}
                      className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition border-[2.5px] border-[#101521] ${
                        active
                          ? 'ring-2 ring-[#FFD426] ring-offset-2 ring-offset-[#253352] scale-115 shadow-[0_2px_0_#0A0E17]'
                          : 'hover:scale-105'
                      }`}
                      style={isOriginal ? { backgroundColor: '#141C2E' } : { backgroundColor: t.hex }}
                    >
                      {isOriginal && <Ban className="w-4 h-4 text-slate-200" />}
                    </button>
                  );
                })}
              </div>

              {/* Eye Size Slider */}
              <div className="cartoon-card rounded-2xl px-3.5 py-2.5 flex items-center gap-3">
                <Eye className="w-4 h-4 text-[#FFD426] shrink-0" />
                <input
                  type="range"
                  min="0.65"
                  max="1.35"
                  step="0.05"
                  aria-label="Eye Size"
                  value={draft.eyeScale ?? 1}
                  onChange={(e) => setDraft((p) => ({ ...p, eyeScale: Number(e.target.value) }))}
                  className="flex-1 accent-[#FF8A1E] cursor-pointer"
                />
              </div>

              {/* Combined Purchase Price Breakdown OR Equip CTA */}
              {totalPurchasePrice > 0 ? (
                <div className="cartoon-card rounded-2xl p-3.5 space-y-2.5">
                  <div className="space-y-1.5 text-sm font-bold">
                    {pendingItems.map((item) => (
                      <div key={item.key} className="flex items-center justify-between text-slate-200">
                        <span>{item.label}</span>
                        <span className="inline-flex items-center gap-1.5 font-mono-num text-[#FFD426]">
                          <GoldCoinIcon className="w-4 h-4 shrink-0" />
                          <span>{item.price} Coins</span>
                        </span>
                      </div>
                    ))}
                    <div className="pt-1.5 border-t-2 border-[#101521] flex items-center justify-between text-base font-extrabold text-[#FFFDF7]">
                      <span>Total</span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono-num font-black text-[#38BDF8]">
                          +{computePurchaseProgressionXp(totalPurchasePrice)} XP
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono-num text-[#34D399]">
                          <GoldCoinIcon className="w-4 h-4 shrink-0" />
                          <span>{totalPurchasePrice} Coins</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleBuySelected}
                    disabled={!canAfford || loading}
                    className="cartoon-btn w-full py-2.5 px-4 rounded-2xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] disabled:opacity-45 disabled:cursor-not-allowed text-[#2E1900] font-sans font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <GoldCoinIcon className="w-4 h-4 shrink-0" />
                    <span>
                      {canAfford
                        ? `Buy · ${totalPurchasePrice} Coins (+${computePurchaseProgressionXp(totalPurchasePrice)} XP)`
                        : `Need ${totalPurchasePrice} Coins`}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {profile?.customFace?.enabled && (
                    <button
                      type="button"
                      onClick={() => handleSaveAndEquip(false)}
                      aria-label="Reset to Default Warrior"
                      className="cartoon-btn-sm px-3.5 py-2.5 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] text-xs font-bold flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveAndEquip(true)}
                    disabled={loading}
                    className="cartoon-btn flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] font-sans font-bold text-base flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>Equip</span>
                  </button>
                </div>
              )}

              {/* Player's Total Purchased Customization Coin Value */}
              <div className="cartoon-well rounded-2xl px-3.5 py-2 flex items-center justify-between text-xs font-bold">
                <span className="text-slate-300">Total Coin Value</span>
                <span className="inline-flex items-center gap-1.5 font-mono-num text-sm font-extrabold text-[#FFD426]">
                  <GoldCoinIcon className="w-4 h-4 shrink-0" />
                  <span>{totalCustomizationValue.toLocaleString()} Coins</span>
                </span>
              </div>
            </div>

            {/* Right Column: Separate Category Pickers with Individual Item Coin Prices */}
            <div className="md:col-span-7 flex flex-col gap-3">
              <div className="cartoon-well flex gap-1.5 p-1.5 rounded-2xl">
                {[
                  { id: 'faces', icon: User, label: 'Face', selectedPrice: selectedFacePrice, unlocked: isFaceUnlocked },
                  { id: 'eyes', icon: Eye, label: 'Eyes', selectedPrice: selectedEyePrice, unlocked: isEyeUnlocked },
                  { id: 'mouths', icon: Smile, label: 'Emoji', selectedPrice: selectedEmojiPrice, unlocked: isEmojiUnlocked },
                  { id: 'taunts', icon: MessageSquareQuote, label: 'Taunts', selectedPrice: 0, unlocked: true },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={t.label}
                      onClick={() => setActiveTab(t.id)}
                      className={`flex-1 py-2 px-1.5 sm:px-2.5 rounded-xl cursor-pointer transition flex items-center justify-center gap-1 sm:gap-1.5 text-xs font-bold whitespace-nowrap min-w-0 ${
                        activeTab === t.id
                          ? 'cartoon-btn-sm bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{t.label}</span>
                      {!t.unlocked && t.selectedPrice > 0 && (
                        <span className="inline-flex items-center gap-0.5 font-mono-num opacity-95">
                          <GoldCoinIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{t.selectedPrice}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Visual Sprite Grid / Taunts List */}
              <div className="cartoon-well rounded-2xl p-2.5 max-h-[300px] sm:max-h-[340px] md:max-h-[min(430px,52dvh)] overflow-y-auto custom-scroll">
                {activeTab === 'taunts' ? (
                  <div className="space-y-2.5">
                    {TAUNT_OPTIONS.map((taunt) => {
                      const isUnlocked = unlockedTaunts.includes(taunt.id) || taunt.coinCost === 0;
                      const isEquipped = selectedTaunt === taunt.text;
                      const canAfford = (profile?.coins || 0) >= taunt.coinCost;

                      return (
                        <div
                          key={taunt.id}
                          className={`cartoon-card rounded-2xl p-3 sm:p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition ${
                            isEquipped ? '!bg-[#31436A] !border-[#FFD426]' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="cartoon-btn-sm w-9 h-9 rounded-xl bg-[#2A3B5E] text-[#FF8A1E] flex items-center justify-center shrink-0">
                              <MessageSquareQuote className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="font-sans font-bold text-sm sm:text-base text-[#FFFDF7] break-words">
                                "{taunt.text}"
                              </div>
                            </div>
                          </div>

                          {isUnlocked ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTaunt(taunt.text);
                                onSaveTaunt?.(taunt.text);
                              }}
                              className={`cartoon-btn-sm w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-display font-bold cursor-pointer flex items-center justify-center gap-1.5 shrink-0 ${
                                isEquipped
                                  ? 'bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7]'
                                  : 'bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7]'
                              }`}
                            >
                              {isEquipped ? <Check className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              <span>{isEquipped ? 'Equipped' : 'Equip'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onPurchaseTaunt?.(taunt)}
                              disabled={!canAfford}
                              className="cartoon-btn-sm w-full sm:w-auto px-4 py-2 rounded-xl bg-gradient-to-b from-[#FFD426] to-[#F59E0B] text-[#2E1900] text-xs font-mono-num font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
                            >
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <GoldCoinIcon className="w-4 h-4 shrink-0" />
                              <span>Buy · {taunt.coinCost.toLocaleString()} Coins</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : loading || !activeSheet ? (
                  <div className="py-16 flex items-center justify-center">
                    <div className="w-7 h-7 rounded-full border-2 border-[#FF8A1E] border-t-transparent animate-spin" />
                  </div>
                ) : (
                  <div
                    className={`grid gap-2 ${
                      activeTab === 'faces' ? 'grid-cols-5 sm:grid-cols-6 md:grid-cols-5 lg:grid-cols-7' : 'grid-cols-4 sm:grid-cols-5 md:grid-cols-4 lg:grid-cols-5'
                    }`}
                  >
                    {activeSheet.cells.map((cell) => {
                      const isSelected =
                        (activeTab === 'faces' && draft.faceIndex === cell.index) ||
                        (activeTab === 'eyes' && draft.eyeIndex === cell.index) ||
                        (activeTab === 'mouths' && draft.mouthIndex === cell.index);
                      const isLocked =
                        (activeTab === 'faces' && !unlockedFaces.includes(cell.index)) ||
                        (activeTab === 'eyes' && !unlockedEyes.includes(cell.index)) ||
                        (activeTab === 'mouths' && !unlockedEmojis.includes(cell.index));
                      const itemPrice =
                        activeTab === 'faces'
                          ? getFaceCoinPrice(cell.index)
                          : activeTab === 'eyes'
                          ? getEyeCoinPrice(cell.index)
                          : getEmojiCoinPrice(cell.index);

                      return (
                        <button
                          key={cell.index}
                          type="button"
                          onClick={() => {
                            if (activeTab === 'faces') {
                              setDraft((p) => ({ ...p, enabled: true, faceIndex: cell.index }));
                            } else if (activeTab === 'eyes') {
                              setDraft((p) => ({ ...p, enabled: true, eyeIndex: cell.index }));
                            } else {
                              setDraft((p) => ({ ...p, enabled: true, mouthIndex: cell.index }));
                            }
                          }}
                          className={`relative aspect-square rounded-2xl p-1.5 flex items-center justify-center cursor-pointer transition overflow-hidden border-[2.5px] ${
                            isSelected
                              ? 'bg-[#364973] border-[#FFD426] shadow-[0_3px_0_#0A0E17] scale-105'
                              : 'bg-[#222F4D] border-[#101521] hover:bg-[#2C3D63]'
                          }`}
                        >
                          <img
                            src={cell.dataUrl}
                            alt=""
                            className={`w-full h-full object-contain pointer-events-none ${
                              isLocked ? 'opacity-65' : ''
                            }`}
                          />
                          {isLocked && (
                            <>
                              <span className="absolute top-1 right-1 w-4 h-4 rounded-md bg-[#101521]/90 flex items-center justify-center text-[#FFD426]">
                                <Lock className="w-2.5 h-2.5" />
                              </span>
                              <span className="absolute bottom-0.5 inset-x-0.5 rounded-md bg-[#101521]/95 border border-[#FFD426]/40 py-0.5 flex items-center justify-center gap-0.5 text-[9px] font-mono-num font-extrabold text-[#FEF08A]">
                                <GoldCoinIcon className="w-2.5 h-2.5 shrink-0" />
                                <span>{itemPrice}</span>
                              </span>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
