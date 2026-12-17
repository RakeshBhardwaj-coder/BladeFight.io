// Core game definitions for BLADE Fight: ENDLESS SURVIVAL

export const ARENA_RADIUS = 4200;
export const MAX_ROOM_PARTICIPANTS = 10;
export const MATCHMAKING_WAIT_SECONDS = 15;
export const MATCH_DURATION_SECONDS = 480; // 8:00 countdown match
export const ZONE_SHRINK_AT_REMAINING_SECONDS = 240; // Safe zone begins shrinking at 4:00 left
export const FINAL_SHOWDOWN_REMAINING_SECONDS = 120; // Final 2 min: race gaming, intense attack & positioning

export const GAME_MODES = [
  {
    id: 'battle_arena',
    name: 'Online Arena',
    shortLabel: 'Online',
    description: 'Battle live players and rivals across random fantasy arenas.',
    pvp: true,
    coop: false,
    icon: 'Globe',
    accent: '#F97316',
  },
];

export const ARENA_MAPS = [
  {
    id: 'deep_moss',
    name: 'Deep Moss Sanctuary',
    theme: 'Default Green',
    bgPrimary: '#112218',
    bgSecondary: '#193322',
    tileLine: '#0B1710',
    accentHex: 0x10b981,
    glowHex: 0x34d399,
    groundColor: 0x14281c,
    borderColor: 0x34d399,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/moss_deep_s42_0d1b21ce.png',
    unlockType: 'free',
    unlockCoins: 0,
  },
  {
    id: 'soft_moss',
    name: 'Soft Velvet Grove',
    theme: 'Moss',
    bgPrimary: '#17261C',
    bgSecondary: '#213628',
    tileLine: '#0F1A13',
    accentHex: 0x6ee7b7,
    glowHex: 0x10b981,
    groundColor: 0x1a2b20,
    borderColor: 0x34d399,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/moss_soft_s42_c2099093.png',
    unlockType: 'coins',
    unlockCoins: 500,
  },
  {
    id: 'crimson_velvet',
    name: 'Crimson Velvet Arena',
    theme: 'Crimson',
    bgPrimary: '#2D0D15',
    bgSecondary: '#471521',
    tileLine: '#1A070C',
    accentHex: 0xf43f5e,
    glowHex: 0xfb7185,
    groundColor: 0x3a101b,
    borderColor: 0xf43f5e,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/arena_crimson_velvet.png',
    unlockType: 'coins',
    unlockCoins: 900,
  },
  {
    id: 'desert_sand',
    name: 'Golden Dune Arena',
    theme: 'Sand',
    bgPrimary: '#3D3124',
    bgSecondary: '#544331',
    tileLine: '#261D15',
    accentHex: 0xf59e0b,
    glowHex: 0xfbbf24,
    groundColor: 0x4a3b2a,
    borderColor: 0xfbbf24,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/arena_desert_sand.png',
    unlockType: 'coins',
    unlockCoins: 1400,
  },
  {
    id: 'storm_slate',
    name: 'Storm Slate Arena',
    theme: 'Slate',
    bgPrimary: '#1A2029',
    bgSecondary: '#27303D',
    tileLine: '#10141A',
    accentHex: 0x94a3b8,
    glowHex: 0xcbd5e1,
    groundColor: 0x222934,
    borderColor: 0x94a3b8,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/arena_storm_slate.png',
    unlockType: 'coins',
    unlockCoins: 2000,
  },
  {
    id: 'abyssal_teal',
    name: 'Abyssal Teal Arena',
    theme: 'Teal',
    bgPrimary: '#08262E',
    bgSecondary: '#0F3C47',
    tileLine: '#04161B',
    accentHex: 0x14b8a6,
    glowHex: 0x2dd4bf,
    groundColor: 0x0b333d,
    borderColor: 0x2dd4bf,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/arena_abyssal_teal.png',
    unlockType: 'coins',
    unlockCoins: 2800,
  },
  {
    id: 'mystic_violet',
    name: 'Mystic Violet Arena',
    theme: 'Violet',
    bgPrimary: '#221436',
    bgSecondary: '#342052',
    tileLine: '#140B21',
    accentHex: 0xa855f7,
    glowHex: 0xc084fc,
    groundColor: 0x2b1a44,
    borderColor: 0xc084fc,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/arena_mystic_violet.png',
    unlockType: 'coins',
    unlockCoins: 3800,
  },
  {
    id: 'midnight_cobalt',
    name: 'Midnight Cobalt Arena',
    theme: 'Cobalt',
    bgPrimary: '#0D1C36',
    bgSecondary: '#162D54',
    tileLine: '#071021',
    accentHex: 0x3b82f6,
    glowHex: 0x60a5fa,
    groundColor: 0x112445,
    borderColor: 0x60a5fa,
    ambientType: 'firefly',
    texturePath: './assets/aistudio/arena_midnight_cobalt.png',
    unlockType: 'coins',
    unlockCoins: 5000,
  },
];

export const CHARACTERS = [
  {
    id: 'crimson_knight',
    name: 'Crimson Devil',
    icon: 'Flame',
    colorTheme: 'crimson',
    portrait: null,
    sprite: null,
    primaryColor: 0xdc2626,
    secondaryColor: 0x94a3b8,
    visorColor: 0xfbbf24,
    unlockType: 'free',
    unlockScore: 0,
    unlockCoins: 0,
    bonuses: { maxHp: 130, speed: 500, damageMult: 1.0, startingSwords: 2, critChance: 0.1 },
  },
  {
    id: 'frost_warden',
    name: 'Frost Warden',
    icon: 'Snowflake',
    colorTheme: 'sky',
    portrait: './src/assets/images/char_frost_warden_1795857455185.jpg',
    primaryColor: 0x0284c7,
    secondaryColor: 0xe0f2fe,
    visorColor: 0x38bdf8,
    unlockType: 'coins',
    unlockScore: 1500,
    unlockCoins: 300,
    bonuses: { maxHp: 135, speed: 540, damageMult: 1.12, startingSwords: 2, critChance: 0.14 },
  },
  {
    id: 'pyro_templar',
    name: 'Pyro Templar',
    icon: 'Flame',
    colorTheme: 'amber',
    portrait: null,
    primaryColor: 0xea580c,
    secondaryColor: 0xfef3c7,
    visorColor: 0xf97316,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 900,
    bonuses: { maxHp: 155, speed: 515, damageMult: 1.24, startingSwords: 3, critChance: 0.16 },
  },
  {
    id: 'shadow_reaper',
    name: 'Shadow Reaper',
    icon: 'Skull',
    colorTheme: 'violet',
    portrait: './src/assets/images/char_shadow_reaper_1795857455087.jpg',
    primaryColor: 0x6d28d9,
    secondaryColor: 0x1e293b,
    visorColor: 0xc084fc,
    unlockType: 'coins',
    unlockScore: 4500,
    unlockCoins: 2200,
    bonuses: { maxHp: 145, speed: 535, damageMult: 1.38, startingSwords: 3, critChance: 0.28 },
  },
  {
    id: 'storm_valkyrie',
    name: 'Storm Valkyrie',
    icon: 'Zap',
    colorTheme: 'cyan',
    portrait: null,
    primaryColor: 0x0891b2,
    secondaryColor: 0xf8fafc,
    visorColor: 0x22d3ee,
    unlockType: 'coins',
    unlockScore: 8000,
    unlockCoins: 5000,
    bonuses: { maxHp: 165, speed: 555, damageMult: 1.52, startingSwords: 4, critChance: 0.24 },
  },
  {
    id: 'void_warlord',
    name: 'Void Warlord',
    icon: 'Crown',
    colorTheme: 'rose',
    portrait: null,
    primaryColor: 0xbe123c,
    secondaryColor: 0x0f172a,
    visorColor: 0xf43f5e,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 10000,
    bonuses: { maxHp: 190, speed: 575, damageMult: 1.7, startingSwords: 5, critChance: 0.34 },
  },
];

export const CHARACTER_VFX_THEMES = {
  crimson: {
    id: 'crimson',
    primaryHex: 0xef4444,
    brightHex: 0xfca5a5,
    deepHex: 0x7f1d1d,
    cssHex: '#EF4444',
    brightCss: '#FCA5A5',
    glowRgba: 'rgba(239, 68, 68, 0.42)',
    nitroStyle: 'trident',
    shieldStyle: 'spiked_demon',
  },
  sky: {
    id: 'sky',
    primaryHex: 0x38bdf8,
    brightHex: 0xe0f2fe,
    deepHex: 0x0369a1,
    cssHex: '#38BDF8',
    brightCss: '#E0F2FE',
    glowRgba: 'rgba(56, 189, 248, 0.42)',
    nitroStyle: 'frost_shard',
    shieldStyle: 'crystal_prism',
  },
  amber: {
    id: 'amber',
    primaryHex: 0xf97316,
    brightHex: 0xfde68a,
    deepHex: 0x9a3412,
    cssHex: '#F97316',
    brightCss: '#FDE68A',
    glowRgba: 'rgba(249, 115, 22, 0.44)',
    nitroStyle: 'twin_forge',
    shieldStyle: 'templar_bastion',
  },
  violet: {
    id: 'violet',
    primaryHex: 0xa855f7,
    brightHex: 0xe9d5ff,
    deepHex: 0x581c87,
    cssHex: '#A855F7',
    brightCss: '#E9D5FF',
    glowRgba: 'rgba(168, 85, 247, 0.42)',
    nitroStyle: 'void_wings',
    shieldStyle: 'lunar_rune',
  },
  cyan: {
    id: 'cyan',
    primaryHex: 0x06b6d4,
    brightHex: 0xcffafe,
    deepHex: 0x0e7490,
    cssHex: '#06B6D4',
    brightCss: '#CFFAFE',
    glowRgba: 'rgba(6, 182, 212, 0.42)',
    nitroStyle: 'storm_chevron',
    shieldStyle: 'valkyrie_wings',
  },
  rose: {
    id: 'rose',
    primaryHex: 0xf43f5e,
    brightHex: 0xfecdd3,
    deepHex: 0x881337,
    cssHex: '#F43F5E',
    brightCss: '#FECDD3',
    glowRgba: 'rgba(244, 63, 94, 0.42)',
    nitroStyle: 'nova_flare',
    shieldStyle: 'warlord_star',
  },
  emerald: {
    id: 'emerald',
    primaryHex: 0x10b981,
    brightHex: 0xa7f3d0,
    deepHex: 0x065f46,
    cssHex: '#10B981',
    brightCss: '#A7F3D0',
    glowRgba: 'rgba(16, 185, 129, 0.42)',
    nitroStyle: 'cyclone_spiral',
    shieldStyle: 'emerald_turbine',
  },
  yellow: {
    id: 'yellow',
    primaryHex: 0xfacc15,
    brightHex: 0xfef9c3,
    deepHex: 0xa16207,
    cssHex: '#FACC15',
    brightCss: '#FEF9C3',
    glowRgba: 'rgba(250, 204, 21, 0.48)',
    nitroStyle: 'solar_bolt',
    shieldStyle: 'sunburst_hex',
  },
  gold: {
    id: 'gold',
    primaryHex: 0xfde047,
    brightHex: 0xfefce8,
    deepHex: 0xca8a04,
    cssHex: '#FDE047',
    brightCss: '#FEFCE8',
    glowRgba: 'rgba(253, 224, 71, 0.48)',
    nitroStyle: 'solar_bolt',
    shieldStyle: 'sunburst_hex',
  },
};

export function resolvePlayerColorTheme(characterId, colorThemeOverride = '') {
  const overrideKey = String(colorThemeOverride || '').trim().toLowerCase();
  if (overrideKey && CHARACTER_VFX_THEMES[overrideKey]) {
    return CHARACTER_VFX_THEMES[overrideKey];
  }
  const ch = CHARACTERS.find((c) => c.id === characterId);
  if (ch?.colorTheme && CHARACTER_VFX_THEMES[ch.colorTheme]) {
    return CHARACTER_VFX_THEMES[ch.colorTheme];
  }
  return CHARACTER_VFX_THEMES.crimson;
}

export const SWORD_SPRITE_SHEET_PATH = './assets/aistudio/Swards_Sprite_Sheet_f98d866b.png';
export const SWORD_SHEET_COLS = 5;
export const SWORD_SHEET_ROWS = 4;

export const SWORD_SKINS = [
  {
    id: 'molten_edge',
    tier: 1,
    name: 'Bronze Broadsword',
    icon: 'Swords',
    spriteCell: { row: 1, col: 0 },
    bladeColor: 0xd6b08c,
    edgeColor: 0xf59e0b,
    coreColor: 0x38bdf8,
    unlockType: 'free',
    unlockScore: 0,
    unlockCoins: 0,
    bonuses: { damageMult: 1.0, sizeMult: 1.0, rangeBonus: 0, spinBonus: 0, critBonus: 0 },
  },
  {
    id: 'silver_cutlass',
    tier: 2,
    name: 'Silver Cutlass',
    icon: 'Swords',
    spriteCell: { row: 1, col: 1 },
    bladeColor: 0xe2e8f0,
    edgeColor: 0x94a3b8,
    coreColor: 0xfbbf24,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 150,
    bonuses: { damageMult: 1.07, sizeMult: 1.04, rangeBonus: 2, spinBonus: 0.2, critBonus: 0.02 },
  },
  {
    id: 'glacial_fang',
    tier: 3,
    name: 'Glacier Tooth',
    icon: 'Snowflake',
    spriteCell: { row: 1, col: 3 },
    bladeColor: 0xbae6fd,
    edgeColor: 0x38bdf8,
    coreColor: 0x0284c7,
    unlockType: 'coins',
    unlockScore: 1000,
    unlockCoins: 300,
    bonuses: { damageMult: 1.14, sizeMult: 1.08, rangeBonus: 4, spinBonus: 0.3, critBonus: 0.04 },
  },
  {
    id: 'venom_fang',
    tier: 4,
    name: 'Venom Fang',
    icon: 'Skull',
    spriteCell: { row: 1, col: 4 },
    bladeColor: 0x86efac,
    edgeColor: 0x22c55e,
    coreColor: 0x15803d,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 500,
    bonuses: { damageMult: 1.2, sizeMult: 1.11, rangeBonus: 5, spinBonus: 0.4, critBonus: 0.05 },
  },
  {
    id: 'ember_serpent',
    tier: 5,
    name: 'Obsidian Ripper',
    icon: 'Skull',
    spriteCell: { row: 1, col: 2 },
    bladeColor: 0x475569,
    edgeColor: 0xa855f7,
    coreColor: 0x3b0764,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 750,
    bonuses: { damageMult: 1.26, sizeMult: 1.14, rangeBonus: 7, spinBonus: 0.5, critBonus: 0.06 },
  },
  {
    id: 'gilded_steel',
    tier: 6,
    name: 'Gilded Steel Edge',
    icon: 'Shield',
    spriteCell: { row: 3, col: 1 },
    bladeColor: 0xcbd5e1,
    edgeColor: 0xfbbf24,
    coreColor: 0x38bdf8,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 1050,
    bonuses: { damageMult: 1.33, sizeMult: 1.17, rangeBonus: 8, spinBonus: 0.6, critBonus: 0.07 },
  },
  {
    id: 'seafoam_rune',
    tier: 7,
    name: 'Seafoam Rune Edge',
    icon: 'Zap',
    spriteCell: { row: 2, col: 3 },
    bladeColor: 0x5eead4,
    edgeColor: 0x2dd4bf,
    coreColor: 0x0f766e,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 1400,
    bonuses: { damageMult: 1.4, sizeMult: 1.2, rangeBonus: 10, spinBonus: 0.65, critBonus: 0.08 },
  },
  {
    id: 'aquamarine_guard',
    tier: 8,
    name: 'Aqua Guardian',
    icon: 'Shield',
    spriteCell: { row: 3, col: 3 },
    bladeColor: 0x67e8f9,
    edgeColor: 0x06b6d4,
    coreColor: 0xfbbf24,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 1800,
    bonuses: { damageMult: 1.46, sizeMult: 1.23, rangeBonus: 11, spinBonus: 0.72, critBonus: 0.09 },
  },
  {
    id: 'storm_caller',
    tier: 9,
    name: 'Crystal Azure',
    icon: 'Snowflake',
    spriteCell: { row: 3, col: 0 },
    bladeColor: 0xe0f2fe,
    edgeColor: 0x38bdf8,
    coreColor: 0x1d4ed8,
    unlockType: 'coins',
    unlockScore: 3000,
    unlockCoins: 2250,
    bonuses: { damageMult: 1.53, sizeMult: 1.26, rangeBonus: 13, spinBonus: 0.8, critBonus: 0.1 },
  },
  {
    id: 'emerald_gale',
    tier: 10,
    name: 'Emerald Gale',
    icon: 'Zap',
    spriteCell: { row: 2, col: 4 },
    bladeColor: 0x86efac,
    edgeColor: 0x10b981,
    coreColor: 0x047857,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 2750,
    bonuses: { damageMult: 1.6, sizeMult: 1.29, rangeBonus: 14, spinBonus: 0.9, critBonus: 0.11 },
  },
  {
    id: 'royal_gold',
    tier: 11,
    name: 'Royal Gold Blade',
    icon: 'Crown',
    spriteCell: { row: 2, col: 0 },
    bladeColor: 0xfef08a,
    edgeColor: 0xf59e0b,
    coreColor: 0x10b981,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 3300,
    bonuses: { damageMult: 1.67, sizeMult: 1.32, rangeBonus: 16, spinBonus: 0.95, critBonus: 0.12 },
  },
  {
    id: 'shadow_great',
    tier: 12,
    name: 'Shadow Greatsword',
    icon: 'Skull',
    spriteCell: { row: 2, col: 2 },
    bladeColor: 0x334155,
    edgeColor: 0x9333ea,
    coreColor: 0x0f172a,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 4000,
    bonuses: { damageMult: 1.74, sizeMult: 1.35, rangeBonus: 17, spinBonus: 1.02, critBonus: 0.13 },
  },
  {
    id: 'void_cleaver',
    tier: 13,
    name: 'Amethyst Rune',
    icon: 'Award',
    spriteCell: { row: 0, col: 3 },
    bladeColor: 0xd8b4fe,
    edgeColor: 0xa855f7,
    coreColor: 0x6b21a8,
    unlockType: 'coins',
    unlockScore: 6000,
    unlockCoins: 4800,
    bonuses: { damageMult: 1.82, sizeMult: 1.38, rangeBonus: 19, spinBonus: 1.1, critBonus: 0.14 },
  },
  {
    id: 'ice_rune',
    tier: 14,
    name: 'Frost Rune Claymore',
    icon: 'Snowflake',
    spriteCell: { row: 0, col: 0 },
    bladeColor: 0xbae6fd,
    edgeColor: 0x60a5fa,
    coreColor: 0x0369a1,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 5600,
    bonuses: { damageMult: 1.9, sizeMult: 1.41, rangeBonus: 20, spinBonus: 1.18, critBonus: 0.15 },
  },
  {
    id: 'storm_lightning',
    tier: 15,
    name: 'Storm Lightning',
    icon: 'Zap',
    spriteCell: { row: 2, col: 1 },
    bladeColor: 0xe2e8f0,
    edgeColor: 0xc084fc,
    coreColor: 0x7e22ce,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 6500,
    bonuses: { damageMult: 1.98, sizeMult: 1.44, rangeBonus: 22, spinBonus: 1.26, critBonus: 0.16 },
  },
  {
    id: 'voidflare_scimitar',
    tier: 16,
    name: 'Voidflare Scimitar',
    icon: 'Flame',
    spriteCell: { row: 0, col: 4 },
    bladeColor: 0xc084fc,
    edgeColor: 0x9333ea,
    coreColor: 0x3b0764,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 7500,
    bonuses: { damageMult: 2.06, sizeMult: 1.47, rangeBonus: 23, spinBonus: 1.35, critBonus: 0.17 },
  },
  {
    id: 'astral_nova',
    tier: 17,
    name: 'Astral Nova Blade',
    icon: 'Flame',
    spriteCell: { row: 3, col: 2 },
    bladeColor: 0xe9d5ff,
    edgeColor: 0x818cf8,
    coreColor: 0x38bdf8,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 8500,
    bonuses: { damageMult: 2.15, sizeMult: 1.5, rangeBonus: 25, spinBonus: 1.45, critBonus: 0.18 },
  },
  {
    id: 'celestial_gold',
    tier: 18,
    name: 'Solar Winged Claymore',
    icon: 'Crown',
    spriteCell: { row: 0, col: 2 },
    bladeColor: 0xfef08a,
    edgeColor: 0xf59e0b,
    coreColor: 0xffffff,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 9600,
    bonuses: { damageMult: 2.24, sizeMult: 1.53, rangeBonus: 26, spinBonus: 1.55, critBonus: 0.2 },
  },
  {
    id: 'blazing_inferno',
    tier: 19,
    name: 'Blazing Fire Sword',
    icon: 'Flame',
    spriteCell: { row: 0, col: 1 },
    bladeColor: 0xfef08a,
    edgeColor: 0xf97316,
    coreColor: 0xdc2626,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 11000,
    bonuses: { damageMult: 2.34, sizeMult: 1.56, rangeBonus: 28, spinBonus: 1.65, critBonus: 0.22 },
  },
  {
    id: 'magma_doomblade',
    tier: 20,
    name: 'Magma Doomblade',
    icon: 'Crown',
    spriteCell: { row: 3, col: 4 },
    bladeColor: 0xfdba74,
    edgeColor: 0xef4444,
    coreColor: 0x7f1d1d,
    unlockType: 'coins',
    unlockScore: 0,
    unlockCoins: 13000,
    bonuses: { damageMult: 2.45, sizeMult: 1.62, rangeBonus: 30, spinBonus: 1.8, critBonus: 0.25 },
  },
];

export const SHOP_UPGRADES = [
  {
    id: 'forge',
    name: 'Blade DMG',
    icon: 'Flame',
    maxLevel: 5,
    statBadge: '+15%',
    coinCosts: [200, 650, 1600, 3800, 8000],
  },
  {
    id: 'blades',
    name: 'Start Blades',
    icon: 'Swords',
    maxLevel: 3,
    statBadge: '+1',
    coinCosts: [400, 1800, 6500],
  },
  {
    id: 'boots',
    name: 'Move Speed',
    icon: 'Zap',
    maxLevel: 5,
    statBadge: '+20',
    coinCosts: [180, 550, 1400, 3200, 7000],
  },
  {
    id: 'crit',
    name: 'Crit Power',
    icon: 'Zap',
    maxLevel: 5,
    statBadge: '+6%',
    coinCosts: [220, 700, 1700, 4000, 8500],
  },
];

export function computeLoadoutBonuses(characterId, skinId, shopUpgrades = {}) {
  const charCfg = CHARACTERS.find((c) => c.id === characterId) || CHARACTERS[0];
  const skinCfg = SWORD_SKINS.find((s) => s.id === skinId) || SWORD_SKINS[0];
  const forgeLv = Math.max(0, Math.min(5, Math.floor(Number(shopUpgrades?.forge) || 0)));
  const bladesLv = Math.max(0, Math.min(3, Math.floor(Number(shopUpgrades?.blades) || 0)));
  const bootsLv = Math.max(0, Math.min(5, Math.floor(Number(shopUpgrades?.boots) || 0)));
  const critLv = Math.max(0, Math.min(5, Math.floor(Number(shopUpgrades?.crit) || 0)));

  return {
    charCfg,
    skinCfg,
    startingSwords: charCfg.bonuses.startingSwords + bladesLv,
    speed: charCfg.bonuses.speed + bootsLv * 20,
    damageMult: charCfg.bonuses.damageMult * (skinCfg.bonuses?.damageMult || 1) * (1 + forgeLv * 0.15),
    swordSizeMult: skinCfg.bonuses?.sizeMult || 1.0,
    swordRangeBonus: skinCfg.bonuses?.rangeBonus || 0,
    spinBonus: skinCfg.bonuses?.spinBonus || 0,
    critChance: Math.min(0.75, charCfg.bonuses.critChance + (skinCfg.bonuses?.critBonus || 0) + critLv * 0.06),
  };
}

export const WEAPON_TYPES = [
  { id: 'orbit', name: 'Orbiting Blades', short: 'Orbit', icon: 'Swords', color: '#F97316', stat: '360° Ring' },
  { id: 'fire', name: 'Fire Blades', short: 'Burn', icon: 'Flame', color: '#EF4444', stat: '+Burn DoT' },
  { id: 'shadow', name: 'Shadow Blades', short: 'Shadow', icon: 'Zap', color: '#A855F7', stat: '+Crit Blink' },
];

export const WEAPON_EVOLUTIONS = [
  { id: 'inferno_halo', name: 'Inferno Halo', requires: ['orbit', 'fire'], icon: 'Flame', color: '#FB923C', stat: '+25% DMG' },
  { id: 'phantom_tempest', name: 'Phantom Tempest', requires: ['orbit', 'shadow'], icon: 'Zap', color: '#C084FC', stat: '+Crit' },
];

export const UPGRADE_POOL = [
  { id: 'add_orbit', category: 'weapon', weaponId: 'orbit', title: '+1 Orbiting Sword', desc: 'Adds a razor blade & grows blade size.', rarity: 'common', color: '#F97316' },
  { id: 'unlock_fire', category: 'weapon', weaponId: 'fire', title: 'Fire Blades', desc: 'Ignites enemies for burning damage.', rarity: 'rare', color: '#EF4444' },
  { id: 'unlock_shadow', category: 'weapon', weaponId: 'shadow', title: 'Shadow Blades', desc: 'Blinks behind enemies for lethal crits.', rarity: 'epic', color: '#A855F7' },
  { id: 'stat_damage', category: 'stat', stat: 'damage', title: 'Forged Edge (+18% DMG)', desc: 'Increases all sword & skill damage.', rarity: 'common', color: '#F97316' },
  { id: 'stat_spin', category: 'stat', stat: 'orbitSpeed', title: 'Whirlwind Spin (+20%)', desc: 'Boosts blade rotation & attack cadence.', rarity: 'common', color: '#FBBF24' },
  { id: 'stat_range', category: 'stat', stat: 'range', title: 'Extended Reach (+15%)', desc: 'Expands orbit radius & blade size.', rarity: 'common', color: '#38BDF8' },
  { id: 'stat_speed', category: 'stat', stat: 'speed', title: 'Windstep (+12% Speed)', desc: 'Move faster to collect blades and dodge swarms.', rarity: 'common', color: '#60A5FA' },
];

export const ACHIEVEMENTS = [
  { id: 'first_blood', name: 'Slayer', icon: 'Skull', target: 25, metric: 'bestKills', rewardCoins: 100 },
  { id: 'blade_collector', name: 'Armory', icon: 'Swords', target: 8, metric: 'maxBlades', rewardCoins: 200 },
  { id: 'boss_slayer', name: 'Titan', icon: 'Crown', target: 3, metric: 'totalBossKills', rewardCoins: 350 },
  { id: 'survivor_3m', name: 'Survivor', icon: 'Clock', target: 180, unit: 's', metric: 'bestTime', rewardCoins: 300 },
  { id: 'endless_legend', name: 'Legend', icon: 'Trophy', target: 5000, metric: 'bestScore', rewardCoins: 600 },
  { id: 'arena_champion', name: 'Champion', icon: 'Shield', target: 10, metric: 'totalPvpKills', rewardCoins: 450 },
];

export const BOT_NAMES = [
  'Kaelen', 'Vexx99', 'RivenBlade', 'NovaStrike', 'Mira_K',
  'Thorne', 'Zeph7', 'KiraX', 'DanteV', 'LyraMoon',
  'Soren_X', 'AshValk', 'Draven9', 'NyxShadow', 'OrionBlade',
  'ShadowFox', 'Blaze_07', 'AlexPlayz', 'Kairo24', 'Samurai77',
  'Phoenix_99', 'GhostRider', 'CyberWolf', 'ViperX', 'DragonSlayer',
  'Striker7', 'NeonKnight', 'Ronin42', 'ThunderFox', 'FrostBite',
  'BladeMaster', 'TitanV', 'Eclipse9', 'ValkyrieX', 'StormRider',
];

export const KILL_GRATITUDE_CALLOUTS = [
  'WOW! AWESOME!',
  'FANTASTIC SLAY!',
  'BRILLIANT BLADE!',
  'INCREDIBLE!',
  'UNSTOPPABLE!',
  'LEGENDARY!',
];

export function getKillGratitude(kills = 1) {
  if (kills >= 10) return 'GODLIKE! UNSTOPPABLE!';
  if (kills === 5) return 'RAMPAGE! AWESOME!';
  if (kills === 3) return 'TRIPLE SLAY! WOW!';
  if (kills === 2) return 'DOUBLE KILL! AWESOME!';
  return KILL_GRATITUDE_CALLOUTS[(Math.max(1, kills) - 1) % KILL_GRATITUDE_CALLOUTS.length];
}

export function getKillStreakMeta({ combo = 1, totalKills = 1, isFirstBlood = false, isKing = false, isBoss = false } = {}) {
  if (isKing) return { title: 'KING SLAIN!', tier: 'king' };
  if (isBoss) return { title: 'BOSS ELIMINATED!', tier: 'boss' };
  if (combo >= 6) return { title: 'SAVAGE STREAK!', tier: 'legendary' };
  if (combo === 5) return { title: 'MEGA KILL!', tier: 'legendary' };
  if (combo === 4) return { title: 'QUADRA KILL!', tier: 'epic' };
  if (combo === 3) return { title: 'TRIPLE KILL!', tier: 'epic' };
  if (combo === 2) return { title: 'DOUBLE KILL!', tier: 'rare' };
  if (isFirstBlood) return { title: 'FIRST BLOOD!', tier: 'first' };
  if (totalKills >= 10) return { title: 'GODLIKE!', tier: 'legendary' };
  if (totalKills >= 7) return { title: 'UNSTOPPABLE!', tier: 'epic' };
  if (totalKills >= 5) return { title: 'RAMPAGE!', tier: 'rare' };
  return { title: 'ELIMINATED!', tier: 'kill' };
}

export function getRankMeta(score = 0, bossKills = 0) {
  if (score >= 10000 || bossKills >= 10) return { name: 'Immortal', icon: 'Crown', color: '#F59E0B' };
  if (score >= 6000 || bossKills >= 5) return { name: 'Master', icon: 'Flame', color: '#FB7185' };
  if (score >= 3000 || bossKills >= 2) return { name: 'Knight', icon: 'Swords', color: '#38BDF8' };
  if (score >= 1200) return { name: 'Sentinel', icon: 'Shield', color: '#34D399' };
  return { name: 'Recruit', icon: 'Award', color: '#94A3B8' };
}

export function getGratitudeTitle(score, bossKills = 0) {
  return getRankMeta(score, bossKills).name;
}

export const TAUNT_OPTIONS = [
  { id: 'better_luck', text: 'Better luck next time!', coinCost: 0 },
  { id: 'too_slow', text: 'Too slow!', coinCost: 0 },
  { id: 'blade_win', text: 'Blade Win!', coinCost: 0 },
  { id: 'see_you', text: 'See you again!', coinCost: 150 },
  { id: 'skill_issue', text: 'Skill issue!', coinCost: 300 },
  { id: 'try_harder', text: 'Try harder!', coinCost: 500 },
  { id: 'your_turn', text: 'Your turn to die!', coinCost: 750 },
];

