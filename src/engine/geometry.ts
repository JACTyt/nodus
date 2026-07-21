import { Vec2 } from './types';

function cross(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * True if segment a1-a2 properly crosses segment b1-b2 — a real X, not just
 * touching. Segments that share an endpoint (two tethers meeting at the same
 * node) are never considered crossing, since that's normal, not a tangle.
 * Collinear-touch edge cases (an endpoint landing exactly on the other
 * segment) are treated as non-crossing too — an accepted simplification,
 * since real node positions essentially never align that precisely.
 */
export function segmentsProperlyIntersect(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): boolean {
  const shares = (p: Vec2, q: Vec2) => p.x === q.x && p.y === q.y;
  if (shares(a1, b1) || shares(a1, b2) || shares(a2, b1) || shares(a2, b2)) return false;

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
