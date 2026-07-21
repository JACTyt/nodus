import { describe, expect, it } from 'vitest';
import {
  defaultBoostState, effectiveMaxChests, effectiveMaxFlying, effectiveSnapRadius, effectiveSpawnFloor,
  effectiveStarChance, MAX_CHESTS, MAX_FLYING, nextUnlockEvent, prestigeMultiplier, SNAP_RADIUS, stackableBoostCost,
  STACKABLE_BOOSTS, STAR_CHANCE, unlockedColors, unlockedTypesWithBoost, unlockThreshold,
} from './config';

describe('boost effective values', () => {
  it('defaults to no boosts', () => {
    const b = defaultBoostState();
    expect(effectiveSnapRadius(b)).toBe(SNAP_RADIUS);
    expect(effectiveMaxFlying(b)).toBe(MAX_FLYING);
    expect(effectiveSpawnFloor(b)).toBe(0.4);
    expect(effectiveMaxChests(b)).toBe(MAX_CHESTS);
    expect(effectiveStarChance(b)).toBe(STAR_CHANCE);
  });

  it('overflow pocket adds to max flying', () => {
    const b = { ...defaultBoostState(), overflowPocket: true };
    expect(effectiveMaxFlying(b)).toBe(MAX_FLYING + 20);
  });

  it('magnetic pull stacks snap radius per level', () => {
    const b = { ...defaultBoostState(), magneticPullLevel: 3 };
    expect(effectiveSnapRadius(b)).toBe(SNAP_RADIUS + 3 * 8);
  });

  it('quick draw lowers the spawn floor down to an absolute minimum', () => {
    expect(effectiveSpawnFloor({ ...defaultBoostState(), quickDrawLevel: 1 })).toBeCloseTo(0.35);
    expect(effectiveSpawnFloor({ ...defaultBoostState(), quickDrawLevel: 5 })).toBeCloseTo(0.15);
  });

  it('chest magnet adds one to max chests on screen', () => {
    const b = { ...defaultBoostState(), chestMagnet: true };
    expect(effectiveMaxChests(b)).toBe(MAX_CHESTS + 1);
  });

  it('star chance stacks spawn odds per level', () => {
    const b = { ...defaultBoostState(), starChanceLevel: 4 };
    expect(effectiveStarChance(b)).toBeCloseTo(STAR_CHANCE + 4 * 0.02);
  });
});

describe('stackableBoostCost', () => {
  it('escalates by costPerLevel for each level already owned', () => {
    const def = STACKABLE_BOOSTS.quickDraw;
    expect(stackableBoostCost('quickDraw', 0)).toBe(def.baseCost);
    expect(stackableBoostCost('quickDraw', 2)).toBe(def.baseCost + def.costPerLevel * 2);
  });
});

describe('unlockThreshold / unlockedTypesWithBoost', () => {
  it('matches the base threshold when no Early Bloomer is applied', () => {
    expect(unlockThreshold('triangle', null)).toBe(15);
    expect(unlockedTypesWithBoost(15, null)).toContain('triangle');
    expect(unlockedTypesWithBoost(14, null)).not.toContain('triangle');
  });

  it('reduces only the boosted type\'s threshold by 10', () => {
    expect(unlockThreshold('triangle', 'triangle')).toBe(5);
    expect(unlockThreshold('pentagon', 'triangle')).toBe(30); // unaffected
    expect(unlockedTypesWithBoost(5, 'triangle')).toContain('triangle');
    expect(unlockedTypesWithBoost(4, 'triangle')).not.toContain('triangle');
  });

  it('never goes below zero connections required', () => {
    expect(unlockThreshold('square', 'square')).toBe(0); // 5 - 10 floored at 0
  });
});

describe('unlockedColors', () => {
  it('starts with only red', () => {
    expect(unlockedColors(0)).toEqual(['red']);
  });

  it('unlocks the rest progressively, gold never included (reserved for stars)', () => {
    const all = unlockedColors(10000);
    expect(all).toContain('blue');
    expect(all).toContain('green');
    expect(all).toContain('purple');
    expect(all).not.toContain('gold');
  });

  it('is monotonic: a color unlocked at N connections stays unlocked at N+1', () => {
    for (let n = 0; n < 100; n++) {
      const before = unlockedColors(n);
      const after = unlockedColors(n + 1);
      for (const c of before) expect(after).toContain(c);
    }
  });
});

describe('nextUnlockEvent', () => {
  it('picks whichever of shape or color unlocks comes next, not just shapes', () => {
    // at 0 connections, color unlocks at 8 (blue) comes before shape unlocks at 15 (triangle, square already unlocked at 5... wait square is 5)
    const n0 = nextUnlockEvent(0);
    expect(n0).toEqual({ kind: 'shape', type: 'square', atConnections: 5, remaining: 5 });
  });

  it('surfaces a color unlock when it is closer than the next shape unlock', () => {
    // after square (5), next shape is triangle at 15; next color is blue at 8 -> color should win
    const n = nextUnlockEvent(5);
    expect(n).toEqual({ kind: 'color', color: 'blue', atConnections: 8, remaining: 3 });
  });

  it('returns null once every shape and color is unlocked', () => {
    expect(nextUnlockEvent(10000)).toBeNull();
  });
});

describe('prestigeMultiplier', () => {
  it('is 1 with no resurrections, and grows 10% per resurrection', () => {
    expect(prestigeMultiplier(0)).toBe(1);
    expect(prestigeMultiplier(1)).toBeCloseTo(1.1);
    expect(prestigeMultiplier(3)).toBeCloseTo(1.3);
  });
});
