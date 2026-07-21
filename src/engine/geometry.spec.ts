import { describe, expect, it } from 'vitest';
import { segmentsProperlyIntersect } from './geometry';

describe('segmentsProperlyIntersect', () => {
  it('detects a classic X crossing', () => {
    const a1 = { x: 0, y: 0 }, a2 = { x: 10, y: 10 };
    const b1 = { x: 0, y: 10 }, b2 = { x: 10, y: 0 };
    expect(segmentsProperlyIntersect(a1, a2, b1, b2)).toBe(true);
  });

  it('returns false for parallel, non-crossing segments', () => {
    const a1 = { x: 0, y: 0 }, a2 = { x: 10, y: 0 };
    const b1 = { x: 0, y: 5 }, b2 = { x: 10, y: 5 };
    expect(segmentsProperlyIntersect(a1, a2, b1, b2)).toBe(false);
  });

  it('returns false for two segments that are far apart', () => {
    const a1 = { x: 0, y: 0 }, a2 = { x: 10, y: 10 };
    const b1 = { x: 100, y: 100 }, b2 = { x: 110, y: 110 };
    expect(segmentsProperlyIntersect(a1, a2, b1, b2)).toBe(false);
  });

  it('does not count sharing an endpoint as a crossing (two tethers meeting at a node)', () => {
    const shared = { x: 0, y: 0 };
    const a2 = { x: 10, y: 10 };
    const b2 = { x: 10, y: -10 };
    expect(segmentsProperlyIntersect(shared, a2, shared, b2)).toBe(false);
  });

  it('returns false when segments touch only at an endpoint that lies on the other segment', () => {
    const a1 = { x: 0, y: 0 }, a2 = { x: 10, y: 0 };
    const b1 = { x: 5, y: 0 }, b2 = { x: 5, y: 10 }; // b1 sits exactly on segment a, but doesn't share a coded endpoint
    // This is a degenerate/collinear-touch case; the simple orientation test treats
    // it as non-crossing (d-values include a zero), which is an acceptable, documented
    // simplification for this feature (real node placements essentially never align this exactly).
    expect(segmentsProperlyIntersect(a1, a2, b1, b2)).toBe(false);
  });
});
