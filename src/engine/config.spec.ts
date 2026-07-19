import { describe, expect, it } from 'vitest';
import {
  defaultBoostState, effectiveMaxFlying, effectiveSnapRadius, effectiveSpawnFloor,
  MAX_FLYING, SNAP_RADIUS, stackableBoostCost, STACKABLE_BOOSTS, unlockedColors, unlockedTypesWithBoost, unlockThreshold,
} from './config';

describe('boost effective values', () => {
  it('defaults to no boosts', () => {
    const b = defaultBoostState();
    expect(effectiveSnapRadius(b)).toBe(SNAP_RADIUS);
    expect(effectiveMaxFlying(b)).toBe(MAX_FLYING);
    expect(effectiveSpawnFloor(b)).toBe(0.4);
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
