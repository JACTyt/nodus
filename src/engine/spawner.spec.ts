import { describe, expect, it } from 'vitest';
import {
  CHEST_TIERS, ENEMY_HEXES, ENEMY_LIFETIME_S, ENEMY_MAX_EAT_TARGET, ENEMY_MIN_EAT_TARGET, STAR_LIFETIME_S,
  WORMHOLE_MAX_EAT_TARGET, WORMHOLE_MIN_EAT_TARGET,
} from './config';
import {
  createChest, createEnemy, createFlyingShape, createWormhole, driftChestFrom, driftFrom, isExpired, isFarOutside,
  pickChestSize, pickType, spawnIntervalSeconds, updateFlying,
} from './spawner';
import { Rect } from './types';

const view: Rect = { x: -400, y: -300, w: 800, h: 600 };
const rngOf = (...vals: number[]) => { let i = 0; return () => vals[Math.min(i++, vals.length - 1)]; };

describe('spawnIntervalSeconds', () => {
  it('starts at 2s and decays 0.02s per node with a 0.4s floor', () => {
    expect(spawnIntervalSeconds(1)).toBeCloseTo(1.98);
    expect(spawnIntervalSeconds(50)).toBeCloseTo(1.0);
    expect(spawnIntervalSeconds(500)).toBeCloseTo(0.4);
  });
});

describe('pickType', () => {
  it('never returns a locked type', () => {
    for (let i = 0; i < 50; i++) {
      expect(pickType(['circle'], Math.random)).toBe('circle');
    }
  });
  it('returns star when unlocked and roll is under STAR_CHANCE', () => {
    expect(pickType(['circle', 'star'], rngOf(0.0))).toBe('star');
    expect(pickType(['circle', 'star'], rngOf(0.99, 0.5))).toBe('circle');
  });
  it('accepts an overridden star chance (e.g. from the Star Chance boost)', () => {
    expect(pickType(['circle', 'star'], rngOf(0.15), 0.2)).toBe('star'); // under the boosted 0.2, above default 0.08
    expect(pickType(['circle', 'star'], rngOf(0.15))).not.toBe('star'); // same roll, default chance -> not a star
  });
});

describe('createFlyingShape', () => {
  it('spawns outside the view moving with nonzero velocity', () => {
    const s = createFlyingShape(['circle'], ['red'], view, 0, Math.random);
    const inside = s.pos.x > view.x && s.pos.x < view.x + view.w && s.pos.y > view.y && s.pos.y < view.y + view.h;
    expect(inside).toBe(false);
    expect(Math.hypot(s.vel.x, s.vel.y)).toBeGreaterThan(0);
    expect(s.expiresAt).toBeNull();
  });
  it('gives stars gold color and an expiry', () => {
    const s = createFlyingShape(['circle', 'star'], ['red'], view, 1000, rngOf(0.0, 0.5, 0.5, 0.5, 0.5, 0.5));
    expect(s.type).toBe('star');
    expect(s.color).toBe('gold');
    expect(s.expiresAt).toBe(1000 + STAR_LIFETIME_S * 1000);
  });
  it('only picks a color that is currently unlocked', () => {
    for (let i = 0; i < 30; i++) {
      const s = createFlyingShape(['circle'], ['red'], view, 0, Math.random);
      expect(s.color).toBe('red');
    }
  });
});

describe('pickChestSize', () => {
  it('picks small/medium/large according to the configured weights (they sum to 100)', () => {
    expect(pickChestSize(rngOf(0))).toBe('small');
    expect(pickChestSize(rngOf(0.95))).toBe('large'); // past small(60)+medium(30) = 90
    expect(pickChestSize(rngOf(0.7))).toBe('medium'); // past small(60), before 90
  });
});

describe('createChest / driftChestFrom', () => {
  it('spawns outside the view with a requirement drawn from the unlocked pools and a reward matching its tier', () => {
    const c = createChest(['circle'], ['red'], view, Math.random);
    const inside = c.pos.x > view.x && c.pos.x < view.x + view.w && c.pos.y > view.y && c.pos.y < view.y + view.h;
    expect(inside).toBe(false);
    expect(c.requirement.kind === 'type' ? c.requirement.value === 'circle' : c.requirement.value === 'red').toBe(true);
    const tier = CHEST_TIERS[c.size];
    expect(c.feedCount).toBe(tier.feedCount);
    expect(c.reward).toBeGreaterThanOrEqual(tier.rewardMin);
    expect(c.reward).toBeLessThan(tier.rewardMax);
  });

  it('a small chest needs only 1 shape; a large chest needs 5', () => {
    expect(CHEST_TIERS.small.feedCount).toBe(1);
    expect(CHEST_TIERS.medium.feedCount).toBe(3);
    expect(CHEST_TIERS.large.feedCount).toBe(5);
  });

  it('never requires a star, even when star is in the unlocked pool (a burst star can never sit in a structure to feed one)', () => {
    for (let i = 0; i < 50; i++) {
      const c = createChest(['circle', 'star'], ['red'], view, Math.random);
      if (c.requirement.kind === 'type') expect(c.requirement.value).not.toBe('star');
    }
  });

  it('driftChestFrom keeps the same id/size/requirement/feedCount/reward but gives fresh motion', () => {
    const c = createChest(['circle'], ['red'], view, Math.random);
    const moved = driftChestFrom({ x: 10, y: 20 }, c, Math.random);
    expect(moved.id).toBe(c.id);
    expect(moved.size).toBe(c.size);
    expect(moved.requirement).toEqual(c.requirement);
    expect(moved.feedCount).toBe(c.feedCount);
    expect(moved.reward).toBe(c.reward);
    expect(moved.pos).toEqual({ x: 10, y: 20 });
    expect(Math.hypot(moved.vel.x, moved.vel.y)).toBeGreaterThan(0);
  });
});

describe('flight update and lifecycle', () => {
  it('moves by velocity over time', () => {
    const s = driftFrom({ x: 0, y: 0 }, { type: 'circle', color: 'red' }, 0, rngOf(0.0, 0.5, 0.5));
    const x0 = s.pos.x, y0 = s.pos.y;
    updateFlying(s, 1, 0);
    expect(Math.hypot(s.pos.x - x0, s.pos.y - y0)).toBeGreaterThan(10);
  });
  it('expires stars after their window', () => {
    const s = driftFrom({ x: 0, y: 0 }, { type: 'star', color: 'gold' }, 0, Math.random);
    expect(isExpired(s, 1000)).toBe(false);
    expect(isExpired(s, STAR_LIFETIME_S * 1000 + 1)).toBe(true);
  });
  it('detects shapes far outside the view', () => {
    const s = driftFrom({ x: 0, y: 0 }, { type: 'circle', color: 'red' }, 0, Math.random);
    expect(isFarOutside(s, view)).toBe(false);
    s.pos.x = view.x + view.w + 200;
    expect(isFarOutside(s, view)).toBe(true);
  });
});

describe('createWormhole', () => {
  it('spawns inside the visible view (unlike off-screen chests/shapes), with a nonzero drift velocity', () => {
    const w = createWormhole(view, 1000, Math.random);
    expect(w.pos.x).toBeGreaterThanOrEqual(view.x);
    expect(w.pos.x).toBeLessThanOrEqual(view.x + view.w);
    expect(w.pos.y).toBeGreaterThanOrEqual(view.y);
    expect(w.pos.y).toBeLessThanOrEqual(view.y + view.h);
    expect(w.spawnedAt).toBe(1000);
    expect(Math.hypot(w.vel.x, w.vel.y)).toBeGreaterThan(0);
  });

  it('rolls an eatTarget within [WORMHOLE_MIN_EAT_TARGET, WORMHOLE_MAX_EAT_TARGET], eatenCount starting at 0', () => {
    for (let i = 0; i < 30; i++) {
      const w = createWormhole(view, 0, Math.random);
      expect(w.eatTarget).toBeGreaterThanOrEqual(WORMHOLE_MIN_EAT_TARGET);
      expect(w.eatTarget).toBeLessThanOrEqual(WORMHOLE_MAX_EAT_TARGET);
      expect(w.eatenCount).toBe(0);
    }
  });
});

describe('createEnemy', () => {
  it('spawns outside the view with a matching requirement drawn from the unlocked pool, and a color from ENEMY_HEXES', () => {
    const e = createEnemy(['circle'], ['red'], view, 1000, Math.random);
    const inside = e.pos.x > view.x && e.pos.x < view.x + view.w && e.pos.y > view.y && e.pos.y < view.y + view.h;
    expect(inside).toBe(false);
    expect(e.feedsReceived).toBe(0);
    expect(e.expiresAt).toBe(1000 + ENEMY_LIFETIME_S * 1000);
    expect(['type', 'color']).toContain(e.requirement.kind);
    expect(ENEMY_HEXES).toContain(e.hex);
  });

  it('rolls an eatTarget within [ENEMY_MIN_EAT_TARGET, ENEMY_MAX_EAT_TARGET], eatenCount starting at 0', () => {
    for (let i = 0; i < 30; i++) {
      const e = createEnemy(['circle'], ['red'], view, 0, Math.random);
      expect(e.eatTarget).toBeGreaterThanOrEqual(ENEMY_MIN_EAT_TARGET);
      expect(e.eatTarget).toBeLessThanOrEqual(ENEMY_MAX_EAT_TARGET);
      expect(e.eatenCount).toBe(0);
    }
  });
});
