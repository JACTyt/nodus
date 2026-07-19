import { beforeEach, describe, expect, it } from 'vitest';
import { PERMANENT_BOOSTS, SNAP_RADIUS, STACKABLE_BOOSTS } from './config';
import { Game, GameEvent } from './game';
import { Chest, Rect } from './types';

const view: Rect = { x: -400, y: -300, w: 800, h: 600 };

describe('Game', () => {
  let g: Game;
  let events: GameEvent[];
  beforeEach(() => {
    g = new Game();
    events = [];
    g.on((e) => events.push(e));
  });

  it('spawns flying shapes over time up to the interval', () => {
    g.update(0.016, 16, view);
    expect(g.flying.length).toBe(1); // first spawn is immediate
    g.update(3, 3000, view);
    expect(g.flying.length).toBe(2);
  });

  it('grabs a flying shape and removes it from the pool', () => {
    g.update(0.016, 16, view);
    const s = g.flying[0];
    expect(g.pointerDown({ ...s.pos })).toBe(true);
    expect(g.flying.length).toBe(0);
    expect(g.drag?.shape.type).toBe(s.type);
  });

  it('shows a preview near a valid node and connects on release', () => {
    g.flying.push({ id: 999, type: 'circle', color: 'blue', pos: { x: 300, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 300, y: 0 });
    g.pointerMove({ x: SNAP_RADIUS - 5, y: 0 }); // seed is at origin
    expect(g.previews).toHaveLength(1);
    expect(g.previews[0].payout).toBe(10);
    g.pointerUp({ x: SNAP_RADIUS - 5, y: 0 }, 1000);
    expect(g.structure.size).toBe(2);
    expect(g.earnings).toBe(10);
    expect(events.some((e) => e.kind === 'connected')).toBe(true);
    expect(events.some((e) => e.kind === 'stats')).toBe(true);
  });

  it('returns the shape to the pool on release in empty space', () => {
    g.flying.push({ id: 999, type: 'circle', color: 'blue', pos: { x: 300, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 300, y: 0 });
    g.pointerMove({ x: 5000, y: 5000 });
    g.pointerUp({ x: 5000, y: 5000 }, 1000);
    expect(g.structure.size).toBe(1);
    expect(g.flying.length).toBe(1);
    expect(g.earnings).toBe(0);
  });

  it('detaches a leaf on grab and pays again on re-attach', () => {
    g.flying.push({ id: 999, type: 'circle', color: 'blue', pos: { x: 300, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 300, y: 0 });
    g.pointerMove({ x: 40, y: 0 });
    g.pointerUp({ x: 40, y: 0 }, 1000);
    const leaf = [...g.structure.nodes.values()].find((n) => n.id !== g.structure.seedId)!;
    expect(g.pointerDown({ ...leaf.pos })).toBe(true);
    expect(g.structure.size).toBe(1);
    g.pointerMove({ x: 0, y: 40 });
    g.pointerUp({ x: 0, y: 40 }, 2000);
    expect(g.earnings).toBe(20); // paid twice
  });

  it('drags the whole structure when grabbing the seed', () => {
    const before = { ...g.structure.node(g.structure.seedId).pos };
    expect(g.pointerDown({ x: before.x, y: before.y })).toBe(true);
    g.pointerMove({ x: before.x + 100, y: before.y + 50 });
    g.pointerUp({ x: before.x + 100, y: before.y + 50 }, 0);
    const after = g.structure.node(g.structure.seedId).pos;
    expect(after.x).toBeCloseTo(before.x + 100);
    expect(after.y).toBeCloseTo(before.y + 50);
  });

  it('repositions a non-seed hub node in place, without detaching it or dragging the whole structure', () => {
    g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 100, y: 0 }); g.pointerMove({ x: 40, y: 0 }); g.pointerUp({ x: 40, y: 0 }, 0);
    g.flying.push({ id: 2, type: 'circle', color: 'green', pos: { x: -100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: -100, y: 0 }); g.pointerMove({ x: -40, y: 0 }); g.pointerUp({ x: -40, y: 0 }, 0);
    const [leafA, leafB] = [...g.structure.nodes.values()].filter((n) => n.id !== g.structure.seedId);

    g.setLinkMode(true);
    g.linkClick({ ...leafA.pos });
    g.linkClick({ ...leafB.pos });
    g.setLinkMode(false);

    // leafA now has 2 connections (seed + leafB) -- a hub, not a detachable leaf.
    expect(g.structure.canDetach(leafA.id)).toBe(false);

    const before = { ...g.structure.node(leafA.id).pos };
    const seedBefore = { ...g.structure.node(g.structure.seedId).pos };
    expect(g.pointerDown({ ...before })).toBe(true);
    g.pointerMove({ x: before.x + 30, y: before.y + 20 });
    g.pointerUp({ x: before.x + 30, y: before.y + 20 }, 0);

    const after = g.structure.node(leafA.id).pos;
    expect(after.x).toBeCloseTo(before.x + 30);
    expect(after.y).toBeCloseTo(before.y + 20);
    expect(g.structure.node(leafA.id).connections.length).toBe(2); // edges untouched
    expect(g.structure.node(g.structure.seedId).pos).toEqual(seedBefore); // pinned, didn't move
  });

  it('dragging a hub pulls its other connected nodes along elastically (living-organism relax)', () => {
    g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 100, y: 0 }); g.pointerMove({ x: 40, y: 0 }); g.pointerUp({ x: 40, y: 0 }, 0);
    g.flying.push({ id: 2, type: 'circle', color: 'green', pos: { x: -100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: -100, y: 0 }); g.pointerMove({ x: -40, y: 0 }); g.pointerUp({ x: -40, y: 0 }, 0);
    const [leafA, leafB] = [...g.structure.nodes.values()].filter((n) => n.id !== g.structure.seedId);
    g.setLinkMode(true);
    g.linkClick({ ...leafA.pos });
    g.linkClick({ ...leafB.pos });
    g.setLinkMode(false);

    const leafBBefore = { ...g.structure.node(leafB.id).pos };
    g.pointerDown({ ...leafA.pos });
    g.pointerMove({ x: leafA.pos.x + 300, y: leafA.pos.y }); // drag leafA far away
    const leafBAfter = g.structure.node(leafB.id).pos;
    expect(leafBAfter).not.toEqual(leafBBefore); // pulled along, not left rigid
    g.pointerUp({ x: leafA.pos.x + 300, y: leafA.pos.y }, 0);
  });

  it('emits unlocked events when crossing milestones', () => {
    for (let i = 0; i < 5; i++) {
      g.flying.push({ id: 1000 + i, type: 'circle', color: 'blue', pos: { x: 300, y: 300 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
      g.pointerDown({ x: 300, y: 300 });
      const seedPos = g.structure.node(g.structure.seedId).pos;
      g.pointerMove({ x: seedPos.x + 30, y: seedPos.y });
      g.pointerUp({ x: seedPos.x + 30, y: seedPos.y }, i * 100);
    }
    expect(events.some((e) => e.kind === 'unlocked' && e.type === 'square')).toBe(true);
  });

  it('emits colorUnlocked events when crossing color milestones, and spawns only unlocked colors', () => {
    expect(g.unlockedColorList).toEqual(['red']);
    for (const s of g.flying) expect(s.color).toBe('red');

    for (let i = 0; i < 8; i++) {
      g.flying.push({ id: 2000 + i, type: 'circle', color: 'red', pos: { x: 300, y: 300 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
      g.pointerDown({ x: 300, y: 300 });
      const seedPos = g.structure.node(g.structure.seedId).pos;
      g.pointerMove({ x: seedPos.x + 30, y: seedPos.y });
      g.pointerUp({ x: seedPos.x + 30, y: seedPos.y }, i * 100);
    }
    expect(events.some((e) => e.kind === 'colorUnlocked' && e.color === 'blue')).toBe(true);
    expect(g.unlockedColorList).toContain('blue');
  });
});

describe('Game.customizeSeed', () => {
  it('relabels the seed when the shape and color are both currently unlocked', () => {
    const g = new Game();
    expect(g.customizeSeed('circle', 'red')).toBe(true); // circle+red are unlocked from the start
    expect(g.structure.node(g.structure.seedId).type).toBe('circle');
    expect(g.structure.node(g.structure.seedId).color).toBe('red');
  });

  it('refuses a shape or color that is not yet unlocked, leaving the seed unchanged', () => {
    const g = new Game();
    expect(g.customizeSeed('star', 'red')).toBe(false); // star locked at 0 connections
    expect(g.customizeSeed('circle', 'purple')).toBe(false); // purple locked at 0 connections
    expect(g.structure.node(g.structure.seedId).type).toBe('circle');
    expect(g.structure.node(g.structure.seedId).color).toBe('red');
  });
});

describe('Game.simplifyStructure', () => {
  it('spreads apart an overlapping layout without changing any connections', () => {
    const g = new Game();
    const a = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: 100, y: 0 });
    const b = g.structure.attach({ type: 'circle', color: 'green' }, g.structure.seedId, { x: -100, y: 0 });
    g.structure.node(b.node.id).pos = { ...g.structure.node(a.node.id).pos }; // force an overlap
    const connectionsBefore = [...g.structure.nodes.values()].map((n) => [n.id, [...n.connections].sort()]);

    g.simplifyStructure();

    const dist = Math.hypot(
      g.structure.node(a.node.id).pos.x - g.structure.node(b.node.id).pos.x,
      g.structure.node(a.node.id).pos.y - g.structure.node(b.node.id).pos.y,
    );
    expect(dist).toBeGreaterThan(20);
    const connectionsAfter = [...g.structure.nodes.values()].map((n) => [n.id, [...n.connections].sort()]);
    expect(connectionsAfter).toEqual(connectionsBefore);
  });
});

describe('Game shop', () => {
  it('earns shards as a fraction of each connection payout, alongside earnings', () => {
    const g = new Game();
    g.flying.push({ id: 999, type: 'circle', color: 'blue', pos: { x: 300, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 300, y: 0 });
    g.pointerMove({ x: 40, y: 0 });
    g.pointerUp({ x: 40, y: 0 }, 0);
    expect(g.earnings).toBe(10);
    expect(g.shards).toBe(2); // round(10 * 0.2)
  });

  it('buys a cosmetic once, then re-equipping it costs nothing further', () => {
    const g = new Game();
    g.shards = 500;
    expect(g.buyCosmetic('tether-aurora')).toBe(true);
    expect(g.shards).toBe(0);
    expect(g.equipped.tether).toBe('tether-aurora');
    g.equipped.tether = 'tether-classic';
    expect(g.buyCosmetic('tether-aurora')).toBe(true); // already owned, free to re-equip
    expect(g.shards).toBe(0);
    expect(g.equipped.tether).toBe('tether-aurora');
  });

  it('refuses to buy a cosmetic without enough shards', () => {
    const g = new Game();
    g.shards = 10;
    expect(g.buyCosmetic('tether-aurora')).toBe(false);
    expect(g.shards).toBe(10);
    expect(g.equipped.tether).toBe('tether-classic');
  });

  it('buys a permanent boost exactly once', () => {
    const g = new Game();
    g.shards = PERMANENT_BOOSTS.overflowPocket.cost;
    expect(g.buyPermanentBoost('overflowPocket')).toBe(true);
    expect(g.boosts.overflowPocket).toBe(true);
    expect(g.shards).toBe(0);
    g.shards = 1000;
    expect(g.buyPermanentBoost('overflowPocket')).toBe(false); // already owned
    expect(g.shards).toBe(1000);
  });

  it('early bloomer reduces whichever shape is currently next-to-unlock', () => {
    const g = new Game();
    g.shards = PERMANENT_BOOSTS.earlyBloomer.cost;
    expect(g.unlocked).not.toContain('square'); // 0 connections, square unlocks at 5
    expect(g.buyPermanentBoost('earlyBloomer')).toBe(true);
    expect(g.boosts.earlyBloomerType).toBe('square');
  });

  it('stacks a stackable boost with escalating cost, up to its max level', () => {
    const g = new Game();
    const def = STACKABLE_BOOSTS.magneticPull;
    g.shards = def.baseCost;
    expect(g.buyStackableBoost('magneticPull')).toBe(true);
    expect(g.boosts.magneticPullLevel).toBe(1);
    expect(g.shards).toBe(0);
    g.shards = def.baseCost + def.costPerLevel; // exact cost for level 2
    expect(g.buyStackableBoost('magneticPull')).toBe(true);
    expect(g.boosts.magneticPullLevel).toBe(2);
  });
});

describe('Game multi-connect', () => {
  it('connects a drop to every valid node within snap range, capped at MULTI_CONNECT_CAP', () => {
    const g = new Game();
    g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 60, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 60, y: 0 }); g.pointerMove({ x: 30, y: 0 }); g.pointerUp({ x: 30, y: 0 }, 0);
    g.flying.push({ id: 2, type: 'circle', color: 'green', pos: { x: -60, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: -60, y: 0 }); g.pointerMove({ x: -30, y: 0 }); g.pointerUp({ x: -30, y: 0 }, 0);

    const before = g.structure.connectionCount;
    g.flying.push({ id: 3, type: 'circle', color: 'purple', pos: { x: 0, y: 60 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 0, y: 60 });
    g.pointerMove({ x: 0, y: 5 }); // near the seed; seed + both leaves should all be within snap range
    expect(g.previews.length).toBeGreaterThan(1);
    g.pointerUp({ x: 0, y: 5 }, 0);
    expect(g.structure.connectionCount).toBeGreaterThan(before + 1);
    expect(g.structure.connectionCount - before).toBeLessThanOrEqual(3);
  });

  it('falls back to the single nearest node when only one is in range (unchanged v1 behavior)', () => {
    const g = new Game();
    g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 300, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 300, y: 0 });
    g.pointerMove({ x: 40, y: 0 });
    expect(g.previews).toHaveLength(1);
    g.pointerUp({ x: 40, y: 0 }, 0);
    expect(g.structure.connectionCount).toBe(1);
  });
});

describe('Game link mode', () => {
  it('does nothing when inactive', () => {
    const g = new Game();
    expect(g.linkClick({ x: 0, y: 0 })).toBe(false);
  });

  it('selects a node, then links it to a second valid node on the next click', () => {
    const g = new Game();
    // Two separate leaves attached to the seed in different directions: both are
    // connected to the seed, but NOT to each other, so linking them is a new edge.
    g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 100, y: 0 }); g.pointerMove({ x: 40, y: 0 }); g.pointerUp({ x: 40, y: 0 }, 0);
    g.flying.push({ id: 2, type: 'circle', color: 'green', pos: { x: -100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: -100, y: 0 }); g.pointerMove({ x: -40, y: 0 }); g.pointerUp({ x: -40, y: 0 }, 0);
    const [leafA, leafB] = [...g.structure.nodes.values()].filter((n) => n.id !== g.structure.seedId);

    g.setLinkMode(true);
    const before = g.structure.connectionCount;
    expect(g.linkClick({ ...leafA.pos })).toBe(true);
    expect(g.linkSelection).toBe(leafA.id);
    expect(g.linkClick({ ...leafB.pos })).toBe(true);
    expect(g.structure.connectionCount).toBe(before + 1);
    expect(g.linkSelection).toBeNull();
  });

  it('cancels selection when clicking empty space or the same node twice', () => {
    const g = new Game();
    g.setLinkMode(true);
    const seedPos = g.structure.node(g.structure.seedId).pos;
    g.linkClick({ ...seedPos });
    expect(g.linkSelection).toBe(g.structure.seedId);
    g.linkClick({ ...seedPos });
    expect(g.linkSelection).toBeNull();
  });
});

describe('Game chests', () => {
  const smallChest = (overrides: Partial<Chest> = {}): Chest => ({
    id: 999, size: 'small', pos: { x: 300, y: 300 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0,
    requirement: { kind: 'color', value: 'blue' }, feedCount: 1, reward: 150, ...overrides,
  });

  it('a small (feedCount 1) chest opens on a single matching leaf and awards shards', () => {
    const g = new Game();
    const events: GameEvent[] = [];
    g.on((e) => events.push(e));
    g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 100, y: 0 }); g.pointerMove({ x: 40, y: 0 }); g.pointerUp({ x: 40, y: 0 }, 0);
    const leaf = [...g.structure.nodes.values()].find((n) => n.id !== g.structure.seedId)!;

    g.chests.push(smallChest());
    expect(g.pointerDown({ x: 300, y: 300 })).toBe(true);
    expect(g.chests.length).toBe(0);
    g.pointerMove({ ...leaf.pos });
    expect(g.chestPreview?.nodeIds).toEqual([leaf.id]);
    expect(g.chestPreview?.ready).toBe(true);
    const shardsBefore = g.shards;
    g.pointerUp({ ...leaf.pos }, 0);
    expect(g.structure.nodes.has(leaf.id)).toBe(false); // consumed, not returned to the flying pool
    expect(g.shards).toBe(shardsBefore + 150);
    expect(events.some((e) => e.kind === 'chestOpened')).toBe(true);
  });

  it('drops the chest back into the pool if released away from a matching leaf', () => {
    const g = new Game();
    g.chests.push(smallChest());
    g.pointerDown({ x: 300, y: 300 });
    g.pointerMove({ x: 5000, y: 5000 });
    g.pointerUp({ x: 5000, y: 5000 }, 0);
    expect(g.chests.length).toBe(1);
    expect(g.shards).toBe(0);
  });

  it('does not consume a leaf that fails the chest\'s requirement', () => {
    const g = new Game();
    g.flying.push({ id: 1, type: 'circle', color: 'green', pos: { x: 100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
    g.pointerDown({ x: 100, y: 0 }); g.pointerMove({ x: 40, y: 0 }); g.pointerUp({ x: 40, y: 0 }, 0);
    const leaf = [...g.structure.nodes.values()].find((n) => n.id !== g.structure.seedId)!;

    g.chests.push(smallChest());
    g.pointerDown({ x: 300, y: 300 });
    g.pointerMove({ ...leaf.pos }); // leaf is green, chest wants blue
    expect(g.chestPreview).toBeNull();
    g.pointerUp({ ...leaf.pos }, 0);
    expect(g.structure.nodes.has(leaf.id)).toBe(true);
    expect(g.chests.length).toBe(1);
  });

  it('can match a hub, not just a true leaf, cascading to prune its dependent sub-branch on open', () => {
    const g = new Game();
    const a = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: 100, y: 0 });
    const b = g.structure.attach({ type: 'circle', color: 'green' }, a.node.id, { x: 200, y: 0 });
    g.chests.push(smallChest());
    g.pointerDown({ x: 300, y: 300 });
    g.pointerMove({ ...a.node.pos });
    expect(g.chestPreview?.nodeIds).toEqual([a.node.id]);
    expect(g.chestPreview?.group.sort()).toEqual([a.node.id, b.node.id].sort());
    g.pointerUp({ ...a.node.pos }, 0);
    expect(g.structure.nodes.has(a.node.id)).toBe(false);
    expect(g.structure.nodes.has(b.node.id)).toBe(false); // pruned along with it
    expect(g.shards).toBe(150);
  });

  it('a medium chest (feedCount 3) needs three matching shapes fed together to open', () => {
    const g = new Game();
    const a = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: 60, y: 0 });
    const b = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: -60, y: 0 });
    const c = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: 0, y: 60 });

    g.chests.push(smallChest({ size: 'medium', feedCount: 3, reward: 220 }));
    g.pointerDown({ x: 300, y: 300 });
    g.pointerMove({ x: 0, y: 5 }); // near the seed; all three leaves should be within snap range
    expect(g.chestPreview?.ready).toBe(true);
    expect(g.chestPreview?.nodeIds.sort()).toEqual([a.node.id, b.node.id, c.node.id].sort());

    const shardsBefore = g.shards;
    g.pointerUp({ x: 0, y: 5 }, 0);
    expect(g.structure.nodes.has(a.node.id)).toBe(false);
    expect(g.structure.nodes.has(b.node.id)).toBe(false);
    expect(g.structure.nodes.has(c.node.id)).toBe(false);
    expect(g.shards).toBe(shardsBefore + 220);
  });

  it('a medium chest is not ready and does not open with fewer than 3 matches nearby', () => {
    const g = new Game();
    const a = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: 60, y: 0 });
    const b = g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, { x: -60, y: 0 });

    g.chests.push(smallChest({ size: 'medium', feedCount: 3, reward: 220 }));
    g.pointerDown({ x: 300, y: 300 });
    g.pointerMove({ x: 0, y: 5 });
    expect(g.chestPreview?.ready).toBe(false);
    expect(g.chestPreview?.nodeIds.length).toBe(2);

    g.pointerUp({ x: 0, y: 5 }, 0);
    expect(g.structure.nodes.has(a.node.id)).toBe(true); // nothing consumed
    expect(g.structure.nodes.has(b.node.id)).toBe(true);
    expect(g.shards).toBe(0);
    expect(g.chests.length).toBe(1); // drifted back, unopened
  });

  it('a large chest (feedCount 5) needs five matching shapes fed together to open', () => {
    const g = new Game();
    const positions = [{ x: 60, y: 0 }, { x: -60, y: 0 }, { x: 0, y: 60 }, { x: 0, y: -60 }, { x: 42, y: 42 }];
    const nodes = positions.map((p) => g.structure.attach({ type: 'circle', color: 'blue' }, g.structure.seedId, p).node);

    g.chests.push(smallChest({ size: 'large', feedCount: 5, reward: 500 }));
    g.pointerDown({ x: 300, y: 300 });
    g.pointerMove({ x: 0, y: 5 });
    expect(g.chestPreview?.ready).toBe(true);
    expect(g.chestPreview?.nodeIds.length).toBe(5);

    g.pointerUp({ x: 0, y: 5 }, 0);
    for (const n of nodes) expect(g.structure.nodes.has(n.id)).toBe(false);
    expect(g.shards).toBe(500);
  });
});
