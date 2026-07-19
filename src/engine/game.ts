import {
  BoostState, CHEST_SPAWN_MAX_S, CHEST_SPAWN_MIN_S, COSMETICS, CosmeticSlot, DEFAULT_COSMETICS, defaultBoostState,
  effectiveMaxFlying, effectiveSnapRadius, effectiveSpawnFloor, MAX_CHESTS, MULTI_CONNECT_CAP, PERMANENT_BOOSTS,
  PermanentBoostId, SHAPE_RADIUS, SHARD_RATE, stackableBoostCost, STACKABLE_BOOSTS, StackableBoostId,
  unlockedColors, unlockedTypesWithBoost,
} from './config';
import { connectionPayout, isPerfectMatch } from './rules';
import {
  createChest, createFlyingShape, driftChestFrom, driftFrom, isExpired, isFarOutside, Rng, spawnIntervalSeconds,
  updateFlying,
} from './spawner';
import { Structure } from './structure';
import { Chest, FlyingShape, Rect, ShapeColor, ShapeLike, ShapeType, Vec2 } from './types';

export type GameEvent =
  | { kind: 'connected'; nodeId: number; payout: number; perfect: boolean; at: Vec2; color: ShapeColor; targetColor: ShapeColor }
  | { kind: 'detached'; at: Vec2 }
  | { kind: 'unlocked'; type: ShapeType }
  | { kind: 'colorUnlocked'; color: ShapeColor }
  | { kind: 'purchased'; label: string }
  | { kind: 'chestOpened'; at: Vec2; reward: number }
  | { kind: 'stats'; earnings: number; worth: number; connections: number; shards: number };

export interface SnapPreview { targetId: number; pos: Vec2; payout: number; perfect: boolean; }
export interface ChestPreview { nodeIds: number[]; pos: Vec2; group: number[]; ready: boolean; }

export const GRAB_RADIUS = SHAPE_RADIUS * 1.6;

export class Game {
  structure = Structure.createWithSeed();
  flying: FlyingShape[] = [];
  chests: Chest[] = [];
  earnings = 0;
  shards = 0;
  boosts: BoostState = defaultBoostState();
  ownedCosmetics = new Set<string>();
  equipped: Record<CosmeticSlot, string> = { ...DEFAULT_COSMETICS };
  drag: { shape: ShapeLike; pos: Vec2 } | null = null;
  previews: SnapPreview[] = [];
  chestDrag: { chest: Chest; pos: Vec2 } | null = null;
  chestPreview: ChestPreview | null = null;
  linkModeActive = false;
  linkSelection: number | null = null;
  rng: Rng = Math.random;

  private structureDragLast: Vec2 | null = null;
  private nodeDragId: number | null = null;
  private nodeDragLast: Vec2 | null = null;
  private spawnTimer = 0;
  private chestSpawnTimer = CHEST_SPAWN_MIN_S;
  private listeners: Array<(e: GameEvent) => void> = [];

  get unlocked(): ShapeType[] { return unlockedTypesWithBoost(this.structure.connectionCount, this.boosts.earlyBloomerType); }
  get unlockedColorList(): ShapeColor[] { return unlockedColors(this.structure.connectionCount); }

  on(fn: (e: GameEvent) => void): void { this.listeners.push(fn); }
  private emit(e: GameEvent): void { for (const fn of this.listeners) fn(e); }
  private emitStats(): void {
    this.emit({ kind: 'stats', earnings: this.earnings, worth: this.structure.worth, connections: this.structure.connectionCount, shards: this.shards });
  }

  update(dtS: number, nowMs: number, view: Rect): void {
    this.spawnTimer -= dtS;
    if (this.spawnTimer <= 0 && this.flying.length < effectiveMaxFlying(this.boosts)) {
      this.flying.push(createFlyingShape(this.unlocked, this.unlockedColorList, view, nowMs, this.rng));
      this.spawnTimer = spawnIntervalSeconds(this.structure.size, effectiveSpawnFloor(this.boosts));
    }
    for (const s of this.flying) updateFlying(s, dtS, nowMs);
    this.flying = this.flying.filter((s) => !isExpired(s, nowMs) && !isFarOutside(s, view));

    this.chestSpawnTimer -= dtS;
    if (this.chestSpawnTimer <= 0 && this.chests.length < MAX_CHESTS) {
      this.chests.push(createChest(this.unlocked, this.unlockedColorList, view, this.rng));
      this.chestSpawnTimer = CHEST_SPAWN_MIN_S + this.rng() * (CHEST_SPAWN_MAX_S - CHEST_SPAWN_MIN_S);
    }
    for (const c of this.chests) updateFlying(c, dtS, nowMs);
    this.chests = this.chests.filter((c) => !isFarOutside(c, view));
  }

  /** Returns true if the pointer grabbed a chest, a shape, or the structure. */
  pointerDown(world: Vec2): boolean {
    const chest = this.nearest(this.chests, world, GRAB_RADIUS, (c) => c.pos);
    if (chest) {
      this.chests = this.chests.filter((c) => c !== chest);
      this.chestDrag = { chest, pos: { ...world } };
      this.updateChestPreview(world);
      return true;
    }
    const flying = this.nearest(this.flying, world, GRAB_RADIUS, (s) => s.pos);
    if (flying) {
      this.flying = this.flying.filter((s) => s !== flying);
      this.drag = { shape: { type: flying.type, color: flying.color }, pos: { ...world } };
      this.updatePreview(world);
      return true;
    }
    const nodes = [...this.structure.nodes.values()];
    const node = this.nearest(nodes, world, GRAB_RADIUS, (n) => n.pos);
    if (node) {
      if (node.id === this.structure.seedId) {
        this.structureDragLast = { ...world };
      } else if (this.structure.canDetach(node.id)) {
        const shape = this.structure.detach(node.id);
        this.drag = { shape, pos: { ...world } };
        this.emit({ kind: 'detached', at: { ...node.pos } });
        this.emitStats();
        this.updatePreview(world);
      } else {
        // A hub (2+ connections): reposition it in place, keeping its edges.
        this.nodeDragId = node.id;
        this.nodeDragLast = { ...world };
      }
      return true;
    }
    return false;
  }

  pointerMove(world: Vec2): void {
    if (this.chestDrag) {
      this.chestDrag.pos = { ...world };
      this.updateChestPreview(world);
    } else if (this.drag) {
      this.drag.pos = { ...world };
      this.updatePreview(world);
    } else if (this.nodeDragId !== null && this.nodeDragLast) {
      const n = this.structure.node(this.nodeDragId);
      n.pos.x += world.x - this.nodeDragLast.x;
      n.pos.y += world.y - this.nodeDragLast.y;
      this.nodeDragLast = { ...world };
      // Pull connected nodes along elastically instead of leaving them rigid
      // while only the dragged node moves.
      this.structure.relax(new Set([this.nodeDragId, this.structure.seedId]), 3, 0.3);
    } else if (this.structureDragLast) {
      this.structure.translate({ x: world.x - this.structureDragLast.x, y: world.y - this.structureDragLast.y });
      this.structureDragLast = { ...world };
      // Even dragging the whole structure by its base is a chance to simplify:
      // the seed is the anchor, but everything else can settle/untangle around it.
      this.structure.relax(new Set([this.structure.seedId]), 3, 0.3);
    }
  }

  pointerUp(world: Vec2, nowMs: number): void {
    if (this.chestDrag) {
      this.updateChestPreview(world);
      if (this.chestPreview?.ready) {
        const { nodeIds } = this.chestPreview;
        const { reward } = this.chestDrag.chest;
        const at = { ...this.structure.node(nodeIds[0]).pos };
        this.structure.sacrifice(nodeIds); // consumed — never returned to the flying pool
        this.shards += reward;
        this.emit({ kind: 'chestOpened', at, reward });
        this.emitStats();
      } else {
        this.chests.push(driftChestFrom(world, this.chestDrag.chest, this.rng));
      }
      this.chestDrag = null;
      this.chestPreview = null;
      return;
    }
    if (this.nodeDragId !== null) {
      // A settle burst after release, so the structure finishes tidying itself up.
      this.structure.relax(new Set([this.nodeDragId, this.structure.seedId]), 20, 0.3);
      this.nodeDragId = null;
      this.nodeDragLast = null;
      return;
    }
    if (this.structureDragLast) {
      this.structure.relax(new Set([this.structure.seedId]), 20, 0.3);
      this.structureDragLast = null;
      return;
    }
    if (!this.drag) return;
    const { shape } = this.drag;
    this.updatePreview(world);
    if (this.previews.length > 0) {
      const targetIds = this.previews.map((p) => p.targetId);
      const beforeCount = this.structure.connectionCount;
      const { node, results } = this.structure.attachMulti(shape, targetIds, world);
      let totalPayout = 0, totalShards = 0;
      for (const r of results) {
        totalPayout += r.payout;
        totalShards += Math.round(r.payout * SHARD_RATE);
        const target = this.structure.node(r.targetId);
        this.emit({ kind: 'connected', nodeId: node.id, payout: r.payout, perfect: r.perfect, at: { ...node.pos }, color: shape.color, targetColor: target.color });
      }
      this.earnings += totalPayout;
      this.shards += totalShards;
      this.checkUnlocks(beforeCount);
      this.emitStats();
    } else {
      this.flying.push(driftFrom(world, shape, nowMs, this.rng));
    }
    this.drag = null;
    this.previews = [];
  }

  setLinkMode(active: boolean): void {
    this.linkModeActive = active;
    this.linkSelection = null;
  }

  /** Returns true if link mode handled the click (whether or not it resulted in a link). */
  linkClick(world: Vec2): boolean {
    if (!this.linkModeActive) return false;
    const nodes = [...this.structure.nodes.values()];
    const node = this.nearest(nodes, world, GRAB_RADIUS, (n) => n.pos);
    if (!node) {
      this.linkSelection = null;
      return true;
    }
    if (this.linkSelection === null) {
      this.linkSelection = node.id;
      return true;
    }
    if (this.linkSelection === node.id) {
      this.linkSelection = null;
      return true;
    }
    if (this.structure.canLink(this.linkSelection, node.id)) {
      const beforeCount = this.structure.connectionCount;
      const result = this.structure.link(this.linkSelection, node.id);
      this.earnings += result.payout;
      this.shards += Math.round(result.payout * SHARD_RATE);
      this.emit({ kind: 'connected', nodeId: result.b.id, payout: result.payout, perfect: result.perfect, at: { ...result.b.pos }, color: result.b.color, targetColor: result.a.color });
      this.checkUnlocks(beforeCount);
      this.emitStats();
    }
    this.linkSelection = null;
    return true;
  }

  /** Free personalization of the seed's identity — restricted to whatever is currently unlocked. */
  customizeSeed(type: ShapeType, color: ShapeColor): boolean {
    if (!this.unlocked.includes(type) || !this.unlockedColorList.includes(color)) return false;
    this.structure.customizeSeed(type, color);
    return true;
  }

  /** One-shot "tidy up" pass: re-lays out the whole structure without changing any connections. */
  simplifyStructure(): void {
    this.structure.relax(new Set([this.structure.seedId]), 80, 0.4);
  }

  buyCosmetic(id: string): boolean {
    const opt = COSMETICS.find((c) => c.id === id);
    if (!opt) return false;
    if (opt.cost === 0 || this.ownedCosmetics.has(id)) {
      this.equipped[opt.slot] = id;
      return true;
    }
    if (this.shards < opt.cost) return false;
    this.shards -= opt.cost;
    this.ownedCosmetics.add(id);
    this.equipped[opt.slot] = id;
    this.emit({ kind: 'purchased', label: opt.label });
    this.emitStats();
    return true;
  }

  buyPermanentBoost(id: PermanentBoostId): boolean {
    const def = PERMANENT_BOOSTS[id];
    if (id === 'overflowPocket') {
      if (this.boosts.overflowPocket) return false;
      if (this.shards < def.cost) return false;
      this.shards -= def.cost;
      this.boosts.overflowPocket = true;
    } else {
      if (this.boosts.earlyBloomerType !== null) return false;
      const nextType = this.nextLockedType();
      if (!nextType) return false;
      if (this.shards < def.cost) return false;
      this.shards -= def.cost;
      this.boosts.earlyBloomerType = nextType;
    }
    this.emit({ kind: 'purchased', label: def.label });
    this.emitStats();
    return true;
  }

  buyStackableBoost(id: StackableBoostId): boolean {
    const def = STACKABLE_BOOSTS[id];
    const levelKey = id === 'quickDraw' ? 'quickDrawLevel' : 'magneticPullLevel';
    const level = this.boosts[levelKey];
    if (level >= def.maxLevel) return false;
    const cost = stackableBoostCost(id, level);
    if (this.shards < cost) return false;
    this.shards -= cost;
    this.boosts[levelKey] = level + 1;
    this.emit({ kind: 'purchased', label: `${def.label} (level ${level + 1})` });
    this.emitStats();
    return true;
  }

  reset(): void {
    this.structure = Structure.createWithSeed();
    this.flying = [];
    this.chests = [];
    this.earnings = 0;
    this.shards = 0;
    this.boosts = defaultBoostState();
    this.ownedCosmetics = new Set();
    this.equipped = { ...DEFAULT_COSMETICS };
    this.drag = null;
    this.previews = [];
    this.chestDrag = null;
    this.chestPreview = null;
    this.linkModeActive = false;
    this.linkSelection = null;
    this.structureDragLast = null;
    this.nodeDragId = null;
    this.nodeDragLast = null;
    this.chestSpawnTimer = CHEST_SPAWN_MIN_S;
    this.emitStats();
  }

  private nextLockedType(): ShapeType | null {
    const unlocked = this.unlocked;
    const order: ShapeType[] = ['circle', 'square', 'triangle', 'pentagon', 'hexagon', 'star'];
    return order.find((t) => !unlocked.includes(t)) ?? null;
  }

  private checkUnlocks(beforeCount: number): void {
    const beforeTypes = unlockedTypesWithBoost(beforeCount, this.boosts.earlyBloomerType);
    for (const t of this.unlocked) if (!beforeTypes.includes(t)) this.emit({ kind: 'unlocked', type: t });
    const beforeColors = unlockedColors(beforeCount);
    for (const c of this.unlockedColorList) if (!beforeColors.includes(c)) this.emit({ kind: 'colorUnlocked', color: c });
  }

  private updatePreview(world: Vec2): void {
    this.previews = [];
    if (!this.drag) return;
    const radius = effectiveSnapRadius(this.boosts);
    const candidates = this.structure.validTargets(this.drag.shape)
      .map((n) => ({ n, d: Math.hypot(n.pos.x - world.x, n.pos.y - world.y) }))
      .filter((c) => c.d <= radius)
      .sort((a, b) => a.d - b.d)
      .slice(0, MULTI_CONNECT_CAP);
    if (candidates.length === 0) return;
    const anchorPos = this.structure.attachPosition(candidates[0].n.id, world);
    for (const { n } of candidates) {
      this.previews.push({
        targetId: n.id,
        pos: anchorPos,
        payout: connectionPayout(this.drag.shape, n, n.connections.length),
        perfect: isPerfectMatch(this.drag.shape, n),
      });
    }
  }

  private updateChestPreview(world: Vec2): void {
    this.chestPreview = null;
    if (!this.chestDrag) return;
    const { requirement, feedCount } = this.chestDrag.chest;
    const radius = effectiveSnapRadius(this.boosts);
    const candidates = [...this.structure.nodes.values()]
      .filter((n) => this.structure.canSacrifice(n.id)
        && (requirement.kind === 'type' ? n.type === requirement.value : n.color === requirement.value))
      .map((n) => ({ n, d: Math.hypot(n.pos.x - world.x, n.pos.y - world.y) }))
      .filter((c) => c.d <= radius)
      .sort((a, b) => a.d - b.d)
      .slice(0, feedCount);
    if (candidates.length === 0) return;
    const nodeIds = candidates.map((c) => c.n.id);
    this.chestPreview = {
      nodeIds,
      pos: { ...candidates[0].n.pos },
      group: this.structure.sacrificeGroup(nodeIds),
      ready: nodeIds.length >= feedCount,
    };
  }

  private nearest<T>(items: T[], world: Vec2, radius: number, posOf: (t: T) => Vec2): T | null {
    let best: T | null = null;
    let bestD = radius;
    for (const it of items) {
      const p = posOf(it);
      const d = Math.hypot(p.x - world.x, p.y - world.y);
      if (d <= bestD) { best = it; bestD = d; }
    }
    return best;
  }
}
