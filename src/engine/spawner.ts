import {
  CHEST_TIERS, ENEMY_HEXES, ENEMY_LIFETIME_S, ENEMY_MAX_EAT_TARGET, ENEMY_MIN_EAT_TARGET, ENEMY_SPEED,
  SPAWN_INTERVAL_DECAY_S, SPAWN_INTERVAL_MAX_S, SPAWN_INTERVAL_MIN_S, STAR_CHANCE, STAR_LIFETIME_S,
  WORMHOLE_MAX_EAT_TARGET, WORMHOLE_MIN_EAT_TARGET, WORMHOLE_SPEED,
} from './config';
import {
  Chest, ChestSize, Driftable, Enemy, FlyingShape, MatchRequirement, Rect, ShapeColor, ShapeLike, ShapeType, Vec2,
  Wormhole,
} from './types';

export type Rng = () => number; // [0, 1)

let nextFlyingId = 1;
let nextChestId = 1;
let nextWormholeId = 1;
let nextEnemyId = 1;

export function spawnIntervalSeconds(structureSize: number, floor: number = SPAWN_INTERVAL_MIN_S): number {
  return Math.max(floor, SPAWN_INTERVAL_MAX_S - structureSize * SPAWN_INTERVAL_DECAY_S);
}

const TYPE_WEIGHTS: Record<Exclude<ShapeType, 'star'>, number> = {
  circle: 30, square: 25, triangle: 20, pentagon: 12, hexagon: 8,
};

export function pickType(unlocked: ShapeType[], rng: Rng, starChance: number = STAR_CHANCE): ShapeType {
  if (unlocked.includes('star') && rng() < starChance) return 'star';
  const pool = unlocked.filter((t): t is Exclude<ShapeType, 'star'> => t !== 'star');
  const total = pool.reduce((sum, t) => sum + TYPE_WEIGHTS[t], 0);
  let r = rng() * total;
  for (const t of pool) {
    r -= TYPE_WEIGHTS[t];
    if (r <= 0) return t;
  }
  return pool[pool.length - 1];
}

/** A position just outside the view, on a random edge, plus a velocity aimed back into it. */
function spawnFromEdge(view: Rect, speed: number, rng: Rng): { pos: Vec2; vel: Vec2 } {
  const margin = 40;
  const edge = Math.floor(rng() * 4); // 0 top, 1 right, 2 bottom, 3 left
  let pos: Vec2;
  if (edge === 0) pos = { x: view.x + rng() * view.w, y: view.y - margin };
  else if (edge === 1) pos = { x: view.x + view.w + margin, y: view.y + rng() * view.h };
  else if (edge === 2) pos = { x: view.x + rng() * view.w, y: view.y + view.h + margin };
  else pos = { x: view.x - margin, y: view.y + rng() * view.h };
  const target: Vec2 = { x: view.x + view.w * (0.25 + rng() * 0.5), y: view.y + view.h * (0.25 + rng() * 0.5) };
  const d = Math.hypot(target.x - pos.x, target.y - pos.y) || 1;
  const vel = { x: ((target.x - pos.x) / d) * speed, y: ((target.y - pos.y) / d) * speed };
  return { pos, vel };
}

function baseDrift(pos: Vec2, vel: Vec2, rng: Rng): Driftable {
  return { pos, vel, wobblePhase: rng() * Math.PI * 2, wobbleAmp: 6 + rng() * 10 };
}

function baseShape(shape: ShapeLike, pos: Vec2, vel: Vec2, nowMs: number, rng: Rng): FlyingShape {
  return {
    id: nextFlyingId++, type: shape.type, color: shape.color,
    ...baseDrift(pos, vel, rng),
    expiresAt: shape.type === 'star' ? nowMs + STAR_LIFETIME_S * 1000 : null,
  };
}

export function createFlyingShape(
  unlocked: ShapeType[], unlockedColorList: ShapeColor[], view: Rect, nowMs: number, rng: Rng,
  starChance: number = STAR_CHANCE,
): FlyingShape {
  const type = pickType(unlocked, rng, starChance);
  const color = type === 'star' ? 'gold' as const : unlockedColorList[Math.floor(rng() * unlockedColorList.length)];
  const speed = type === 'star' ? 25 + rng() * 10 : 40 + rng() * 40;
  const { pos, vel } = spawnFromEdge(view, speed, rng);
  return baseShape({ type, color }, pos, vel, nowMs, rng);
}

/** Re-release a held shape into the pool from its current position. */
export function driftFrom(pos: Vec2, shape: ShapeLike, nowMs: number, rng: Rng): FlyingShape {
  const ang = rng() * Math.PI * 2;
  const speed = 30 + rng() * 20;
  return baseShape(shape, { ...pos }, { x: Math.cos(ang) * speed, y: Math.sin(ang) * speed }, nowMs, rng);
}

const CHEST_SIZE_ORDER: ChestSize[] = ['small', 'medium', 'large'];

export function pickChestSize(rng: Rng): ChestSize {
  const total = CHEST_SIZE_ORDER.reduce((sum, size) => sum + CHEST_TIERS[size].weight, 0);
  let r = rng() * total;
  for (const size of CHEST_SIZE_ORDER) {
    r -= CHEST_TIERS[size].weight;
    if (r <= 0) return size;
  }
  return CHEST_SIZE_ORDER[CHEST_SIZE_ORDER.length - 1];
}

function pickRequirement(unlockedTypes: ShapeType[], unlockedColorList: ShapeColor[], rng: Rng): MatchRequirement {
  return rng() < 0.5
    ? { kind: 'type', value: unlockedTypes[Math.floor(rng() * unlockedTypes.length)] }
    : { kind: 'color', value: unlockedColorList[Math.floor(rng() * unlockedColorList.length)] };
}

export function createChest(unlockedTypes: ShapeType[], unlockedColorList: ShapeColor[], view: Rect, rng: Rng): Chest {
  const size = pickChestSize(rng);
  const tier = CHEST_TIERS[size];
  // A star never becomes a structure node (it bursts and vanishes on contact),
  // so it could never satisfy a chest that required one — exclude it here.
  const requirement = pickRequirement(unlockedTypes.filter((t) => t !== 'star'), unlockedColorList, rng);
  const reward = tier.rewardMin + Math.floor(rng() * (tier.rewardMax - tier.rewardMin));
  const { pos, vel } = spawnFromEdge(view, 20 + rng() * 10, rng);
  return { id: nextChestId++, size, requirement, feedCount: tier.feedCount, reward, ...baseDrift(pos, vel, rng) };
}

/** Re-release a held-but-unopened chest into the pool from its current position. */
export function driftChestFrom(pos: Vec2, chest: Chest, rng: Rng): Chest {
  const ang = rng() * Math.PI * 2;
  const speed = 20 + rng() * 10;
  return {
    id: chest.id, size: chest.size, requirement: chest.requirement, feedCount: chest.feedCount, reward: chest.reward,
    ...baseDrift({ ...pos }, { x: Math.cos(ang) * speed, y: Math.sin(ang) * speed }, rng),
  };
}

/** Spawns visibly inside the current view (unlike off-screen chests/shapes) —
 * a threat should give the player fair warning, not ambush them. Drifts slowly
 * afterward, and rolls how many nodes it'll eat (1-3) before it collapses. */
export function createWormhole(view: Rect, nowMs: number, rng: Rng): Wormhole {
  const pos = { x: view.x + rng() * view.w, y: view.y + rng() * view.h };
  const ang = rng() * Math.PI * 2;
  const vel = { x: Math.cos(ang) * WORMHOLE_SPEED, y: Math.sin(ang) * WORMHOLE_SPEED };
  const eatTarget = WORMHOLE_MIN_EAT_TARGET + Math.floor(rng() * (WORMHOLE_MAX_EAT_TARGET - WORMHOLE_MIN_EAT_TARGET + 1));
  return {
    id: nextWormholeId++,
    spawnedAt: nowMs,
    eatTarget,
    eatenCount: 0,
    ...baseDrift(pos, vel, rng),
  };
}

/** Initial position/heading only — Game.update() re-steers its velocity toward
 * the structure's nearest non-seed node every frame after this. */
export function createEnemy(unlockedTypes: ShapeType[], unlockedColorList: ShapeColor[], view: Rect, nowMs: number, rng: Rng): Enemy {
  const requirement = pickRequirement(unlockedTypes, unlockedColorList, rng);
  const { pos, vel } = spawnFromEdge(view, ENEMY_SPEED, rng);
  const hex = ENEMY_HEXES[Math.floor(rng() * ENEMY_HEXES.length)];
  const eatTarget = ENEMY_MIN_EAT_TARGET + Math.floor(rng() * (ENEMY_MAX_EAT_TARGET - ENEMY_MIN_EAT_TARGET + 1));
  return {
    id: nextEnemyId++, requirement, feedsReceived: 0, expiresAt: nowMs + ENEMY_LIFETIME_S * 1000, hex,
    eatTarget, eatenCount: 0,
    ...baseDrift(pos, vel, rng),
  };
}

export function updateFlying(s: Driftable, dtS: number, nowMs: number): void {
  s.pos.x += s.vel.x * dtS;
  s.pos.y += s.vel.y * dtS;
  const speed = Math.hypot(s.vel.x, s.vel.y) || 1;
  const px = -s.vel.y / speed, py = s.vel.x / speed; // perpendicular drift wobble
  const w = Math.sin(s.wobblePhase + nowMs / 700) * s.wobbleAmp * dtS;
  s.pos.x += px * w;
  s.pos.y += py * w;
}

export function isExpired(s: FlyingShape, nowMs: number): boolean {
  return s.expiresAt !== null && nowMs > s.expiresAt;
}

export function isFarOutside(s: { pos: Vec2 }, view: Rect, margin = 150): boolean {
  return s.pos.x < view.x - margin || s.pos.x > view.x + view.w + margin
    || s.pos.y < view.y - margin || s.pos.y > view.y + view.h + margin;
}
