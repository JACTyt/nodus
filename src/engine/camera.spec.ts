import { describe, expect, it } from 'vitest';
import { Camera } from './camera';
import { Structure } from './structure';
import { Vec2 } from './types';

describe('Camera', () => {
  it('round-trips world<->screen', () => {
    const c = new Camera();
    c.viewport = { w: 800, h: 600 };
    c.center = { x: 50, y: -20 };
    c.zoom = 0.5;
    const p = { x: 123, y: -456 };
    const back = c.screenToWorld(c.worldToScreen(p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('maps center of view to world center', () => {
    const c = new Camera();
    c.viewport = { w: 800, h: 600 };
    c.center = { x: 10, y: 20 };
    expect(c.worldToScreen({ x: 10, y: 20 })).toEqual({ x: 400, y: 300 });
  });

  it('visibleWorldRect grows as zoom shrinks', () => {
    const c = new Camera();
    c.viewport = { w: 800, h: 600 };
    c.zoom = 0.5;
    const r = c.visibleWorldRect();
    expect(r.w).toBeCloseTo(1600);
    expect(r.h).toBeCloseTo(1200);
  });

  it('follow eases zoom out to fit large bounds but never above 1', () => {
    const c = new Camera();
    c.viewport = { w: 800, h: 600 };
    // tiny bounds, few connections: stays at 1x even after long settling
    for (let i = 0; i < 200; i++) c.follow({ min: { x: -10, y: -10 }, max: { x: 10, y: 10 } }, 2, 0.016);
    expect(c.zoom).toBeLessThanOrEqual(1);
    expect(c.zoom).toBeGreaterThan(0.9);
    // huge bounds: zooms out to fit, regardless of connection count
    for (let i = 0; i < 600; i++) c.follow({ min: { x: -2000, y: -2000 }, max: { x: 2000, y: 2000 } }, 2, 0.016);
    expect(c.zoom).toBeLessThan(0.25);
    expect(c.center.x).toBeCloseTo(0, 0);
  });

  it('zooms out as connection count grows, even when the structure stays spatially compact', () => {
    // Regression guard: the hub-multiplier economy rewards attaching many shapes to a
    // few existing nodes, which can keep a structure's bounding box small no matter how
    // many connections it has. Growth-driven zoom must still visibly engage in that case.
    const s = Structure.createWithSeed();
    const nearest = (from: Vec2): number => {
      let bestId = s.seedId, bestD = Infinity;
      for (const n of s.nodes.values()) {
        const d = Math.hypot(n.pos.x - from.x, n.pos.y - from.y);
        if (d < bestD) { bestD = d; bestId = n.id; }
      }
      return bestId;
    };
    // Every drop aims back at the seed's neighborhood, so the structure clusters
    // densely near the origin instead of spreading outward.
    let angleSeed = 1;
    for (let i = 0; i < 80; i++) {
      angleSeed = (angleSeed * 9301 + 49297) % 233280;
      const angle = (angleSeed / 233280) * Math.PI * 2;
      const approach = { x: Math.cos(angle) * 20, y: Math.sin(angle) * 20 };
      const targetId = nearest(approach);
      const dropPos = { x: s.node(targetId).pos.x + Math.cos(angle) * 30, y: s.node(targetId).pos.y + Math.sin(angle) * 30 };
      s.attach({ type: 'circle', color: 'blue' }, targetId, dropPos);
    }

    const c = new Camera();
    c.viewport = { w: 1200, h: 800 };
    for (let i = 0; i < 300; i++) c.follow(s.bounds(), s.connectionCount, 0.016);
    expect(c.zoom).toBeLessThan(0.4);
  });

  it('adjustZoom scales the settled zoom multiplicatively, on top of the auto-fit target', () => {
    const c = new Camera();
    c.viewport = { w: 800, h: 600 };
    const bounds = { min: { x: -10, y: -10 }, max: { x: 10, y: 10 } };
    for (let i = 0; i < 200; i++) c.follow(bounds, 2, 0.016);
    const baseline = c.zoom; // settles at 1x for a tiny structure with few connections

    c.adjustZoom(1.5); // zoom in
    for (let i = 0; i < 200; i++) c.follow(bounds, 2, 0.016);
    expect(c.zoom).toBeGreaterThan(baseline);

    c.adjustZoom(1 / 1.5 / 1.5); // net zoom out below baseline
    for (let i = 0; i < 200; i++) c.follow(bounds, 2, 0.016);
    expect(c.zoom).toBeLessThan(baseline);
  });

  it('adjustZoom clamps to a sane multiplier range so it cannot zoom to nothing or infinity', () => {
    const c = new Camera();
    c.viewport = { w: 800, h: 600 };
    for (let i = 0; i < 50; i++) c.adjustZoom(2); // repeatedly zoom in
    for (let i = 0; i < 200; i++) c.follow({ min: { x: -10, y: -10 }, max: { x: 10, y: 10 } }, 2, 0.016);
    expect(c.zoom).toBeLessThan(10); // clamped, not unbounded
    for (let i = 0; i < 50; i++) c.adjustZoom(0.1); // repeatedly zoom out
    for (let i = 0; i < 200; i++) c.follow({ min: { x: -10, y: -10 }, max: { x: 10, y: 10 } }, 2, 0.016);
    expect(c.zoom).toBeGreaterThan(0.01); // clamped, not zero
  });
});
