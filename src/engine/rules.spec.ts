import { describe, expect, it } from 'vitest';
import { unlockedTypes } from './config';
import { canConnect, connectionPayout, hubMultiplier, isPerfectMatch } from './rules';

describe('connection rules', () => {
  it('allows same type, different color', () => {
    expect(canConnect({ type: 'circle', color: 'red' }, { type: 'circle', color: 'blue' })).toBe(true);
  });
  it('allows same color, different type', () => {
    expect(canConnect({ type: 'square', color: 'green' }, { type: 'circle', color: 'green' })).toBe(true);
  });
  it('rejects when neither matches', () => {
    expect(canConnect({ type: 'square', color: 'red' }, { type: 'circle', color: 'blue' })).toBe(false);
  });
  it('detects perfect match', () => {
    expect(isPerfectMatch({ type: 'circle', color: 'red' }, { type: 'circle', color: 'red' })).toBe(true);
    expect(isPerfectMatch({ type: 'circle', color: 'red' }, { type: 'circle', color: 'blue' })).toBe(false);
  });
  it('a star can connect to any node regardless of type or color', () => {
    expect(canConnect({ type: 'star', color: 'gold' }, { type: 'square', color: 'red' })).toBe(true);
    expect(canConnect({ type: 'hexagon', color: 'purple' }, { type: 'star', color: 'gold' })).toBe(true);
  });
});

describe('hubMultiplier', () => {
  it('gives no bonus for 0 or 1 existing connections', () => {
    expect(hubMultiplier(0)).toBe(1);
    expect(hubMultiplier(1)).toBe(1);
  });
  it('adds 0.25 per connection past the first', () => {
    expect(hubMultiplier(2)).toBe(1.25);
    expect(hubMultiplier(5)).toBe(2.0);
  });
  it('caps at 3.0', () => {
    expect(hubMultiplier(50)).toBe(3.0);
  });
});

describe('connectionPayout', () => {
  it('pays base value for a partial match on a 1-connection node', () => {
    expect(connectionPayout({ type: 'circle', color: 'red' }, { type: 'circle', color: 'blue' }, 1)).toBe(10);
  });
  it('pays 1.5x for perfect match', () => {
    expect(connectionPayout({ type: 'square', color: 'red' }, { type: 'square', color: 'red' }, 1)).toBe(23); // round(15*1.5)
  });
  it('applies hub multiplier', () => {
    expect(connectionPayout({ type: 'hexagon', color: 'red' }, { type: 'hexagon', color: 'red' }, 5)).toBe(150); // 50*1.5*2.0
  });
});

describe('unlockedTypes', () => {
  it('starts with circle only', () => {
    expect(unlockedTypes(0)).toEqual(['circle']);
  });
  it('unlocks star at 80', () => {
    expect(unlockedTypes(80)).toContain('star');
    expect(unlockedTypes(79)).not.toContain('star');
  });
});
