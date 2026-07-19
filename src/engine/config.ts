import { ChestSize, ShapeColor, ShapeType } from './types';

export const BASE_VALUE: Record<ShapeType, number> = {
  circle: 10, square: 15, triangle: 20, pentagon: 35, hexagon: 50, star: 150,
};

export const UNLOCKS: ReadonlyArray<{ atConnections: number; type: ShapeType }> = [
  { atConnections: 0, type: 'circle' },
  { atConnections: 5, type: 'square' },
  { atConnections: 15, type: 'triangle' },
  { atConnections: 30, type: 'pentagon' },
  { atConnections: 50, type: 'hexagon' },
  { atConnections: 80, type: 'star' },
];

export function unlockedTypes(connectionCount: number): ShapeType[] {
  return UNLOCKS.filter((u) => connectionCount >= u.atConnections).map((u) => u.type);
}

export const STANDARD_COLORS: ReadonlyArray<ShapeColor> = ['red', 'blue', 'green', 'purple'];

// Colors unlock progressively too, alongside shapes — early play is deliberately
// near-monochrome (just red) and gradually diversifies. Gold is excluded; it's
// reserved for stars, which are already gated by the shape-unlock table.
export const COLOR_UNLOCKS: ReadonlyArray<{ atConnections: number; color: ShapeColor }> = [
  { atConnections: 0, color: 'red' },
  { atConnections: 8, color: 'blue' },
  { atConnections: 20, color: 'green' },
  { atConnections: 40, color: 'purple' },
];

export function unlockedColors(connectionCount: number): ShapeColor[] {
  return COLOR_UNLOCKS.filter((u) => connectionCount >= u.atConnections).map((u) => u.color);
}

export const COLOR_HEX: Record<ShapeColor, string> = {
  red: '#ff4d5e', blue: '#4aa8ff', green: '#3ce07d', purple: '#b06cff', gold: '#ffd34d',
};
export const BACKGROUND_HEX = '#0b0e17';

export const PERFECT_MULTIPLIER = 1.5;
export const HUB_BONUS_PER_CONNECTION = 0.25;
export const HUB_MULTIPLIER_CAP = 3.0;

export const SHAPE_RADIUS = 16;   // world px
export const NODE_SPACING = 50;   // distance between connected node centers
export const SNAP_RADIUS = 60;    // world px
export const MIN_NODE_SEPARATION = SHAPE_RADIUS * 2 + 6; // closest two node centers may sit without visually overlapping
export const CAMERA_FIT_PADDING = 110;    // world px kept around the structure when framing it

// Zoom also decays directly with connection count, independent of the structure's
// spatial bounding box. Bounding-box-only zoom is fragile: structures that grow by
// attaching to hubs/nearby nodes (which the hub-multiplier economy explicitly
// rewards) can stay spatially compact no matter how large they get, so a purely
// bounds-driven camera can fail to ever zoom out. This guarantees the "zooms out
// as the structure grows" feel regardless of layout geometry; the bounding-box
// term still applies on top (via min()) so nodes never fall out of frame.
//
// No threshold: it starts from the very first connection so the effect is
// visible during a short manual test, not just after a long play session.
export const CAMERA_GROWTH_ZOOM_RATE = 0.015;     // zoom lost per connection
export const CAMERA_GROWTH_ZOOM_FLOOR = 0.2;      // minimum zoom the growth term can reach

export const SPAWN_INTERVAL_MAX_S = 2.0;
export const SPAWN_INTERVAL_MIN_S = 0.4;
export const SPAWN_INTERVAL_DECAY_S = 0.02;

export const STAR_CHANCE = 0.08;
export const STAR_LIFETIME_S = 8;
export const MAX_FLYING = 40;

// --- Theming -----------------------------------------------------------------

export type ThemeName = 'dark' | 'light';

export interface Palette {
  background: string;
  colorHex: Record<ShapeColor, string>;
  text: string;
  glow: boolean; // true = colored shadow-blur glow (dark); false = neutral drop-shadow (light)
}

export const PALETTES: Record<ThemeName, Palette> = {
  dark: { background: BACKGROUND_HEX, colorHex: COLOR_HEX, text: '#e6e9f2', glow: true },
  light: {
    background: '#f4f1ea',
    colorHex: { red: '#c8394a', blue: '#2b74c9', green: '#1e8f52', purple: '#7d46bf', gold: '#b8860b' },
    text: '#20232b',
    glow: false,
  },
};

// --- Cosmetics -----------------------------------------------------------------

export type CosmeticSlot = 'tether' | 'glow' | 'particle';

export interface CosmeticOption { id: string; slot: CosmeticSlot; label: string; cost: number; }

export const COSMETICS: readonly CosmeticOption[] = [
  { id: 'tether-classic', slot: 'tether', label: 'Classic', cost: 0 },
  { id: 'tether-aurora', slot: 'tether', label: 'Aurora', cost: 500 },
  { id: 'glow-standard', slot: 'glow', label: 'Standard', cost: 0 },
  { id: 'glow-intense', slot: 'glow', label: 'Intense', cost: 400 },
  { id: 'particle-spark', slot: 'particle', label: 'Spark', cost: 0 },
  { id: 'particle-confetti', slot: 'particle', label: 'Confetti', cost: 450 },
];

export const DEFAULT_COSMETICS: Record<CosmeticSlot, string> = {
  tether: 'tether-classic', glow: 'glow-standard', particle: 'particle-spark',
};

// --- Shop: boosts ----------------------------------------------------------------

export type PermanentBoostId = 'overflowPocket' | 'earlyBloomer';
export type StackableBoostId = 'quickDraw' | 'magneticPull';

export const PERMANENT_BOOSTS: Record<PermanentBoostId, { label: string; cost: number }> = {
  overflowPocket: { label: 'Overflow Pocket (+20 max flying shapes)', cost: 600 },
  earlyBloomer: { label: 'Early Bloomer (next unlock is 10 connections sooner)', cost: 800 },
};

export const STACKABLE_BOOSTS: Record<StackableBoostId, { label: string; baseCost: number; costPerLevel: number; maxLevel: number }> = {
  quickDraw: { label: 'Quick Draw (spawn floor -0.05s per level)', baseCost: 400, costPerLevel: 150, maxLevel: 5 },
  magneticPull: { label: 'Magnetic Pull (+8 snap radius per level)', baseCost: 300, costPerLevel: 150, maxLevel: 5 },
};

export function stackableBoostCost(id: StackableBoostId, currentLevel: number): number {
  const def = STACKABLE_BOOSTS[id];
  return def.baseCost + def.costPerLevel * currentLevel;
}

export interface BoostState {
  overflowPocket: boolean;
  earlyBloomerType: ShapeType | null;
  quickDrawLevel: number;
  magneticPullLevel: number;
}

export function defaultBoostState(): BoostState {
  return { overflowPocket: false, earlyBloomerType: null, quickDrawLevel: 0, magneticPullLevel: 0 };
}

const OVERFLOW_POCKET_BONUS = 20;
const MAGNETIC_PULL_BONUS_PER_LEVEL = 8;
const QUICK_DRAW_REDUCTION_PER_LEVEL = 0.05;
const QUICK_DRAW_ABSOLUTE_FLOOR = 0.15;
export const EARLY_BLOOMER_REDUCTION = 10;

export function effectiveSnapRadius(boosts: BoostState): number {
  return SNAP_RADIUS + boosts.magneticPullLevel * MAGNETIC_PULL_BONUS_PER_LEVEL;
}

export function effectiveMaxFlying(boosts: BoostState): number {
  return MAX_FLYING + (boosts.overflowPocket ? OVERFLOW_POCKET_BONUS : 0);
}

export function effectiveSpawnFloor(boosts: BoostState): number {
  return Math.max(QUICK_DRAW_ABSOLUTE_FLOOR, SPAWN_INTERVAL_MIN_S - boosts.quickDrawLevel * QUICK_DRAW_REDUCTION_PER_LEVEL);
}

// --- Unlocks with Early Bloomer applied ----------------------------------------

export function unlockThreshold(type: ShapeType, earlyBloomerType: ShapeType | null): number {
  const base = UNLOCKS.find((u) => u.type === type)!.atConnections;
  return earlyBloomerType === type ? Math.max(0, base - EARLY_BLOOMER_REDUCTION) : base;
}

export function unlockedTypesWithBoost(connectionCount: number, earlyBloomerType: ShapeType | null): ShapeType[] {
  return UNLOCKS.filter((u) => connectionCount >= unlockThreshold(u.type, earlyBloomerType)).map((u) => u.type);
}

// --- Shards & multi-connect -------------------------------------------------------

export const SHARD_RATE = 0.2; // fraction of a connection's payout earned as shards
export const MULTI_CONNECT_CAP = 3;

// --- Chests --------------------------------------------------------------------

export const CHEST_SPAWN_MIN_S = 45;
export const CHEST_SPAWN_MAX_S = 75;
export const MAX_CHESTS = 2;

export interface ChestTierDef { feedCount: number; rewardMin: number; rewardMax: number; weight: number; }

// Bigger chests demand more of the structure to open, but pay out more —
// and spawn far less often. Weights sum to 100 for easy-to-reason-about odds.
export const CHEST_TIERS: Record<ChestSize, ChestTierDef> = {
  small: { feedCount: 1, rewardMin: 40, rewardMax: 90, weight: 60 },
  medium: { feedCount: 3, rewardMin: 150, rewardMax: 280, weight: 30 },
  large: { feedCount: 5, rewardMin: 350, rewardMax: 600, weight: 10 },
};
