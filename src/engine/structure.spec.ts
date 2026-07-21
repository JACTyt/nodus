import { describe, expect, it } from 'vitest';
import { MIN_NODE_SEPARATION, NODE_SPACING } from './config';
import { Structure } from './structure';

const at = (x: number, y: number) => ({ x, y });

describe('Structure', () => {
  it('creates with a red circle seed at origin', () => {
    const s = Structure.createWithSeed();
    expect(s.size).toBe(1);
    const seed = s.node(s.seedId);
    expect(seed.type).toBe('circle');
    expect(seed.color).toBe('red');
    expect(seed.value).toBe(0);
  });

  it('customizeSeed relabels the seed with no side effects on payouts or connections', () => {
    const s = Structure.createWithSeed();
    const before = s.connectionCount;
    s.customizeSeed('hexagon', 'purple');
    const seed = s.node(s.seedId);
    expect(seed.type).toBe('hexagon');
    expect(seed.color).toBe('purple');
    expect(seed.value).toBe(0);
    expect(s.connectionCount).toBe(before);
    expect(s.size).toBe(1);
  });

  it('attaches a valid shape, pays out, links both nodes', () => {
    const s = Structure.createWithSeed();
    const r = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(r.payout).toBe(10);
    expect(r.perfect).toBe(false);
    expect(s.size).toBe(2);
    expect(s.connectionCount).toBe(1);
    expect(s.node(s.seedId).connections).toContain(r.node.id);
    expect(r.node.connections).toEqual([s.seedId]);
  });

  it('places the new node NODE_SPACING away toward the drop point', () => {
    const s = Structure.createWithSeed();
    const r = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(200, 0));
    expect(r.node.pos.x).toBeCloseTo(NODE_SPACING);
    expect(r.node.pos.y).toBeCloseTo(0);
  });

  it('rejects invalid attach', () => {
    const s = Structure.createWithSeed();
    expect(s.canAttach({ type: 'square', color: 'blue' }, s.seedId)).toBe(false);
    expect(() => s.attach({ type: 'square', color: 'blue' }, s.seedId, at(0, 0))).toThrow();
  });

  it('applies hub multiplier based on pre-attach connection count', () => {
    const s = Structure.createWithSeed();
    // give the seed 2 connections first
    s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
    // third attach: seed has 2 existing connections -> hub 1.25
    const r = s.attach({ type: 'circle', color: 'red' }, s.seedId, at(0, 100));
    expect(r.payout).toBe(Math.round(10 * 1.5 * 1.25)); // perfect + hub = 19
    expect(r.perfect).toBe(true);
  });

  it('does not let repeated detach+reattach of the same shape inflate connectionCount (anti-farming)', () => {
    const s = Structure.createWithSeed();
    s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(s.connectionCount).toBe(1);
    for (let i = 0; i < 5; i++) {
      const leaf = [...s.nodes.values()].find((n) => n.id !== s.seedId)!;
      const shape = s.detach(leaf.id);
      s.attach(shape, s.seedId, at(100, 0));
    }
    expect(s.connectionCount).toBe(1); // still worth exactly one real edge, despite 6 attach() calls total
  });

  it('still credits genuinely new growth after a farming attempt', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    s.detach(a.node.id);
    s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0)); // back to 1 real edge
    const before = s.connectionCount;
    s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0)); // genuinely new leaf
    expect(s.connectionCount).toBe(before + 1);
  });

  it('tracks worth as sum of live node values, and connectionCount never decreases', () => {
    const s = Structure.createWithSeed();
    const r = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(s.worth).toBe(r.payout);
    s.detach(r.node.id);
    expect(s.worth).toBe(0);
    expect(s.connectionCount).toBe(1);
  });

  it('pays nothing for a reattach that does not represent genuine growth (anti-farming for earnings/worth)', () => {
    const s = Structure.createWithSeed();
    const first = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(first.payout).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) {
      const leaf = [...s.nodes.values()].find((n) => n.id !== s.seedId)!;
      const shape = s.detach(leaf.id);
      const r = s.attach(shape, s.seedId, at(100, 0));
      expect(r.payout).toBe(0);
      expect(r.node.value).toBe(0);
    }
    expect(s.worth).toBe(0); // no accumulated worth from repeated no-op reconnects
  });

  it('still pays out genuinely new growth after a no-op reattach cycle', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    s.detach(a.node.id);
    const noop = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(noop.payout).toBe(0);
    const fresh = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
    expect(fresh.payout).toBeGreaterThan(0);
    expect(s.worth).toBe(fresh.payout);
  });

  it('pays nothing via link() for a reconnect that does not exceed the connectionCount high-water mark', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    const b = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
    s.detach(b.node.id);
    // reattach as a plain attach (edge count back to 2, still <= high-water mark of 2) — no payout
    const reattached = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
    expect(reattached.payout).toBe(0);
    // genuinely growing beyond the high-water mark of 2 still pays, regardless of target
    const c = s.attach({ type: 'circle', color: 'purple' }, a.node.id, at(150, 50));
    expect(c.payout).toBeGreaterThan(0);
    expect(s.connectionCount).toBe(3);
  });

  it('only detaches leaves, never the seed', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    const b = s.attach({ type: 'circle', color: 'blue' }, a.node.id, at(200, 0));
    expect(s.canDetach(s.seedId)).toBe(false);
    expect(s.canDetach(a.node.id)).toBe(false); // has 2 connections
    expect(s.canDetach(b.node.id)).toBe(true);
    const shape = s.detach(b.node.id);
    expect(shape).toEqual({ type: 'circle', color: 'blue' });
    expect(s.node(a.node.id).connections).toEqual([s.seedId]);
  });

  describe('canSacrifice / sacrifice', () => {
    it('allows sacrificing any non-seed node', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      expect(s.canSacrifice(a.node.id)).toBe(true);
      expect(s.canSacrifice(s.seedId)).toBe(false);
    });

    it('sacrificing a leaf just removes that one node', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const shapes = s.sacrifice([a.node.id]);
      expect(shapes).toEqual([{ type: 'circle', color: 'blue' }]);
      expect(s.size).toBe(1);
    });

    it('sacrificing a hub cascades to prune its now-unreachable sub-branch too', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const b = s.attach({ type: 'circle', color: 'green' }, a.node.id, at(200, 0));
      s.sacrifice([a.node.id]);
      expect(s.nodes.has(a.node.id)).toBe(false);
      expect(s.nodes.has(b.node.id)).toBe(false); // orphaned, pruned along with it
      expect(s.size).toBe(1); // only the seed remains
    });

    it('does not prune a node that still has another path back to the seed', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const b = s.attach({ type: 'circle', color: 'blue' }, a.node.id, at(200, 0));
      s.link(s.seedId, b.node.id); // `b` now has a second path to the seed, not through `a`
      s.sacrifice([a.node.id]);
      expect(s.nodes.has(a.node.id)).toBe(false);
      expect(s.nodes.has(b.node.id)).toBe(true); // survives via the direct link
      expect(s.node(b.node.id).connections).not.toContain(a.node.id);
    });

    it('sacrificeGroup previews exactly which nodes would be removed, without mutating anything', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const b = s.attach({ type: 'circle', color: 'green' }, a.node.id, at(200, 0));
      const before = s.size;
      const group = s.sacrificeGroup([a.node.id]);
      expect(group.slice().sort()).toEqual([a.node.id, b.node.id].sort());
      expect(s.size).toBe(before); // preview only, nothing removed yet
    });

    it('can sacrifice several nodes at once, in a single call (for multi-shape chests)', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const b = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(-100, 0));
      const c = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(0, 100));
      const shapes = s.sacrifice([a.node.id, b.node.id, c.node.id]);
      expect(shapes).toEqual([
        { type: 'circle', color: 'blue' },
        { type: 'circle', color: 'blue' },
        { type: 'circle', color: 'blue' },
      ]);
      expect(s.size).toBe(1); // only the seed remains
    });

    it('sacrificing several nodes at once still cascades correctly for each one\'s dependents', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const aChild = s.attach({ type: 'circle', color: 'green' }, a.node.id, at(200, 0));
      const b = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(-100, 0));
      s.sacrifice([a.node.id, b.node.id]);
      expect(s.nodes.has(a.node.id)).toBe(false);
      expect(s.nodes.has(aChild.node.id)).toBe(false); // cascaded with `a`
      expect(s.nodes.has(b.node.id)).toBe(false);
      expect(s.size).toBe(1);
    });
  });

  describe('relax', () => {
    it('pulls connected nodes toward maintaining NODE_SPACING when an edge gets stretched', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const b = s.attach({ type: 'circle', color: 'green' }, a.node.id, at(200, 0));
      // Simulate dragging `a` far away; `b` stays put, stretching the a--b edge.
      s.node(a.node.id).pos.x += 300;
      const distBefore = Math.hypot(
        s.node(b.node.id).pos.x - s.node(a.node.id).pos.x,
        s.node(b.node.id).pos.y - s.node(a.node.id).pos.y,
      );
      expect(distBefore).toBeGreaterThan(NODE_SPACING * 2);

      s.relax(new Set([a.node.id, s.seedId]), 10, 0.5);
      const distAfter = Math.hypot(
        s.node(b.node.id).pos.x - s.node(a.node.id).pos.x,
        s.node(b.node.id).pos.y - s.node(a.node.id).pos.y,
      );
      expect(distAfter).toBeLessThan(distBefore);
      expect(distAfter).toBeCloseTo(NODE_SPACING, 0);
    });

    it('never moves pinned nodes', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const seedBefore = { ...s.node(s.seedId).pos };
      s.node(a.node.id).pos.x += 300;
      s.relax(new Set([a.node.id, s.seedId]), 10, 0.5);
      expect(s.node(s.seedId).pos).toEqual(seedBefore);
    });

    it('also repels unconnected nodes that end up overlapping, without touching connections', () => {
      const s = Structure.createWithSeed();
      const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
      const b = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
      // Force `b` directly on top of `a` (simulating some pathological overlap).
      s.node(b.node.id).pos = { ...s.node(a.node.id).pos };
      s.relax(new Set([s.seedId]), 30, 0.5);
      const dist = Math.hypot(
        s.node(a.node.id).pos.x - s.node(b.node.id).pos.x,
        s.node(a.node.id).pos.y - s.node(b.node.id).pos.y,
      );
      expect(dist).toBeGreaterThan(MIN_NODE_SEPARATION);
      expect(s.node(a.node.id).connections).toEqual([s.seedId]);
      expect(s.node(b.node.id).connections).toEqual([s.seedId]);
    });
  });

  it('lists valid targets and computes bounds and translate', () => {
    const s = Structure.createWithSeed();
    s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(s.validTargets({ type: 'square', color: 'blue' }).length).toBe(1);
    const b = s.bounds();
    expect(b.max.x).toBeCloseTo(NODE_SPACING);
    s.translate({ x: 10, y: 5 });
    expect(s.node(s.seedId).pos).toEqual({ x: 10, y: 5 });
  });

  it('places straight toward the drop point with no bias when there is room', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(a.node.pos.x).toBeCloseTo(NODE_SPACING);
    expect(a.node.pos.y).toBeCloseTo(0);
    // A second, unrelated drop straight "up" should land straight up too — no pull
    // toward or away from the first node's direction.
    const b = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(0, 100));
    expect(b.node.pos.x).toBeCloseTo(0);
    expect(b.node.pos.y).toBeCloseTo(NODE_SPACING);
  });

  it('nudges placement to avoid overlapping an existing node in roughly the same direction', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    // Drop nearly on top of `a`'s direction from the seed.
    const b = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(100, 10));
    const dist = Math.hypot(b.node.pos.x - a.node.pos.x, b.node.pos.y - a.node.pos.y);
    expect(dist).toBeGreaterThanOrEqual(MIN_NODE_SEPARATION);
    // Still NODE_SPACING away from the seed itself.
    expect(Math.hypot(b.node.pos.x, b.node.pos.y)).toBeCloseTo(NODE_SPACING, 0);
  });

  it('restores from saved data', () => {
    const s = Structure.createWithSeed();
    s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    const copy = Structure.restore({
      nodes: [...s.nodes.values()].map((n) => ({ ...n, pos: { ...n.pos }, connections: [...n.connections] })),
      seedId: s.seedId, nextId: 99, connectionCount: s.connectionCount,
    });
    expect(copy.size).toBe(2);
    expect(copy.worth).toBe(s.worth);
    const r = copy.attach({ type: 'circle', color: 'green' }, copy.seedId, at(0, 100));
    expect(r.node.id).toBe(99);
  });
});

describe('Structure.attachMulti', () => {
  it('connects one new node to several targets at once and sums their payouts', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    const b = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
    const before = s.connectionCount;
    const { node, results } = s.attachMulti({ type: 'circle', color: 'red' }, [s.seedId, a.node.id, b.node.id], at(0, 100));
    expect(results).toHaveLength(3);
    expect(node.connections.sort()).toEqual([s.seedId, a.node.id, b.node.id].sort());
    expect(node.value).toBe(results.reduce((sum, r) => sum + r.payout, 0));
    expect(s.connectionCount).toBe(before + 3);
    expect(s.node(s.seedId).connections).toContain(node.id);
  });

  it('throws if any target is invalid, and commits nothing', () => {
    const s = Structure.createWithSeed();
    const before = s.connectionCount;
    expect(() => s.attachMulti({ type: 'square', color: 'blue' }, [s.seedId], at(0, 0))).toThrow();
    expect(s.connectionCount).toBe(before);
    expect(s.size).toBe(1);
  });

  it('attach() still behaves exactly as a single-target attachMulti', () => {
    const s = Structure.createWithSeed();
    const r = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(r.node.connections).toEqual([s.seedId]);
    expect(r.payout).toBe(10);
  });
});

describe('Structure.burstStar', () => {
  it('pays out against each target based on their current hub level, without creating a node or an edge', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0)).node;
    const before = s.size;
    const beforeCount = s.connectionCount;
    const beforeWorth = s.worth;

    const results = s.burstStar({ type: 'star', color: 'gold' }, [s.seedId, a.id]);

    expect(results).toHaveLength(2);
    expect(results.every((r) => r.payout > 0)).toBe(true);
    expect(s.size).toBe(before); // no new node
    expect(s.connectionCount).toBe(beforeCount); // no new edge
    expect(s.worth).toBe(beforeWorth); // no lasting value added
    expect(s.node(s.seedId).connections).not.toContain(a.id + 1000); // sanity: nothing bogus got linked
  });

  it('can burst against a node of any type/color, unlike a normal attach', () => {
    const s = Structure.createWithSeed(); // seed is circle/red
    const results = s.burstStar({ type: 'star', color: 'gold' }, [s.seedId]);
    expect(results[0].payout).toBeGreaterThan(0);
  });
});

describe('Structure.link', () => {
  it('wires two existing nodes together and pays out based on the target\'s pre-link connections', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    const b = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(-100, 0));
    const before = s.connectionCount;
    const result = s.link(a.node.id, b.node.id);
    expect(result.payout).toBe(10); // circle base 10, partial match, target `a` had 1 connection -> hub 1.0
    expect(s.node(a.node.id).connections).toContain(b.node.id);
    expect(s.node(b.node.id).connections).toContain(a.node.id);
    expect(s.connectionCount).toBe(before + 1);
  });

  it('rejects self-links, invalid-type links, and duplicate links', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    // Shares color (red) with the seed, so it's a valid attach, but shares neither
    // type nor color with `a` (circle/blue), so it can't be linked to `a`.
    const b = s.attach({ type: 'square', color: 'red' }, s.seedId, at(-100, 0));
    expect(() => s.link(a.node.id, a.node.id)).toThrow();
    expect(s.canLink(a.node.id, b.node.id)).toBe(false); // circle/blue vs square/red: no shared type or color
    expect(() => s.link(a.node.id, b.node.id)).toThrow();
  });

  it('canLink is false for two nodes that are already directly linked', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0));
    expect(s.canLink(s.seedId, a.node.id)).toBe(false); // already connected via the original attach
  });

  it('rejects a link whose tether would cross an existing one', () => {
    const s = Structure.createWithSeed();
    const a = s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0)); // seed(0,0)--a(50,0)
    const c = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(0, -100));
    const d = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(0, 100));
    // Force c/d into a vertical line that crosses the horizontal seed--a tether.
    s.node(c.node.id).pos = { x: 25, y: -50 };
    s.node(d.node.id).pos = { x: 25, y: 50 };
    expect(s.wouldCross({ x: 25, y: -50 }, { x: 25, y: 50 })).toBe(true);
    expect(s.canLink(c.node.id, d.node.id)).toBe(false);
    expect(() => s.link(c.node.id, d.node.id)).toThrow();
    void a; // referenced only to document why the crossing exists
  });

  it('allows a link whose tether does not cross anything', () => {
    const s = Structure.createWithSeed();
    s.attach({ type: 'circle', color: 'blue' }, s.seedId, at(100, 0)); // seed(0,0)--a(50,0)
    const c = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(0, -100));
    const d = s.attach({ type: 'circle', color: 'green' }, s.seedId, at(0, 100));
    // Place c/d well off to one side, clear of the seed and the seed--a tether,
    // rather than directly above/below the seed (which would put the c--d line
    // through the seed itself — a real intersection, just not one this test means to check).
    s.node(c.node.id).pos = { x: 300, y: -50 };
    s.node(d.node.id).pos = { x: 300, y: 50 };
    expect(s.wouldCross(c.node.pos, d.node.pos)).toBe(false);
    expect(s.canLink(c.node.id, d.node.id)).toBe(true);
  });
});
