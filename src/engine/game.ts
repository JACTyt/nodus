import {
  BoostState, CHEST_SPAWN_MAX_S, CHEST_SPAWN_MIN_S, COSMETICS, CosmeticSlot, DEFAULT_COSMETICS, defaultBoostState,
  effectiveMaxChests, effectiveMaxFlying, effectiveSnapRadius, effectiveSpawnFloor, effectiveStarChance,
  ENEMY_LIFETIME_S, ENEMY_REPEL_REWARD, ENEMY_REPEL_THRESHOLD, ENEMY_SPAWN_MAX_S, ENEMY_SPAWN_MIN_S, ENEMY_SPEED,
  HAZARD_UNLOCK_THRESHOLD, MAX_ENEMIES, MAX_WORMHOLES, MULTI_CONNECT_CAP, PERMANENT_BOOSTS, PermanentBoostId,
  prestigeMultiplier, RESURRECT_THRESHOLD, SHAPE_RADIUS, SHARD_RATE, stackableBoostCost, STACKABLE_BOOSTS,
  StackableBoostId, unlockedColors, unlockedTypesWithBoost, WORMHOLE_CORE_RADIUS, WORMHOLE_LIFETIME_S,
  WORMHOLE_SPAWN_MAX_S, WORMHOLE_SPAWN_MIN_S,
} from './config';
import { connectionPayout, isPerfectMatch } from './rules';
import {
  createChest, createEnemy, createFlyingShape, createWormhole, driftChestFrom, driftFrom, isExpired, isFarOutside,
  Rng, spawnIntervalSeconds, updateFlying,
} from './spawner';
import { Structure } from './structure';
import { Chest, Enemy, FlyingShape, MatchRequirement, Rect, ShapeColor, ShapeLike, ShapeType, StructureNode, Vec2, Wormhole } from './types';

export type GameEvent =
  | { kind: 'connected'; nodeId: number; payout: number; perfect: boolean; at: Vec2; color: ShapeColor; targetColor: ShapeColor }
  | { kind: 'detached'; at: Vec2 }
  | { kind: 'unlocked'; type: ShapeType }
  | { kind: 'colorUnlocked'; color: ShapeColor }
  | { kind: 'purchased'; label: string }
  | { kind: 'chestOpened'; at: Vec2; reward: number }
  | { kind: 'nodeStolen'; at: Vec2; via: 'wormhole' | 'enemy'; hex?: string; vel?: Vec2 }
  | { kind: 'wormholeCollapsed'; at: Vec2 }
  | { kind: 'enemyFed'; at: Vec2 }
  | { kind: 'enemyRepelled'; at: Vec2; hex: string }
  | { kind: 'stats'; earnings: number; worth: number; connections: number; shards: number; resurrections: number; lifetimeConnectionCount: number };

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
  resurrections = 0;
  lifetimeConnectionCount = 0;
  wormholes: Wormhole[] = [];
  enemies: Enemy[] = [];
  enemyPreview: { enemyId: number } | null = null;

  private structureDragLast: Vec2 | null = null;
  private nodeDragId: number | null = null;
  private nodeDragLast: Vec2 | null = null;
  private spawnTimer = 0;
  private chestSpawnTimer = CHEST_SPAWN_MIN_S;
  private wormholeSpawnTimer = WORMHOLE_SPAWN_MIN_S;
  private enemySpawnTimer = ENEMY_SPAWN_MIN_S;
  private listeners: Array<(e: GameEvent) => void> = [];

  get unlocked(): ShapeType[] { return unlockedTypesWithBoost(this.lifetimeConnectionCount, this.boosts.earlyBloomerType); }
  get unlockedColorList(): ShapeColor[] { return unlockedColors(this.lifetimeConnectionCount); }
  get canResurrect(): boolean { return this.structure.connectionCount >= RESURRECT_THRESHOLD; }

  on(fn: (e: GameEvent) => void): void { this.listeners.push(fn); }
  private emit(e: GameEvent): void { for (const fn of this.listeners) fn(e); }
  private emitStats(): void {
    this.emit({
      kind: 'stats', earnings: this.earnings, worth: this.structure.worth, connections: this.structure.connectionCount,
      shards: this.shards, resurrections: this.resurrections, lifetimeConnectionCount: this.lifetimeConnectionCount,
    });
  }
  private bumpLifetimeConnectionCount(): void {
    this.lifetimeConnectionCount = Math.max(this.lifetimeConnectionCount, this.structure.connectionCount);
  }

  update(dtS: number, nowMs: number, view: Rect): void {
    this.spawnTimer -= dtS;
    if (this.spawnTimer <= 0 && this.flying.length < effectiveMaxFlying(this.boosts)) {
      this.flying.push(createFlyingShape(this.unlocked, this.unlockedColorList, view, nowMs, this.rng, effectiveStarChance(this.boosts)));
      this.spawnTimer = spawnIntervalSeconds(this.structure.size, effectiveSpawnFloor(this.boosts));
    }
    for (const s of this.flying) updateFlying(s, dtS, nowMs);
    this.flying = this.flying.filter((s) => !isExpired(s, nowMs) && !isFarOutside(s, view));

    this.chestSpawnTimer -= dtS;
    if (this.chestSpawnTimer <= 0 && this.chests.length < effectiveMaxChests(this.boosts)) {
      this.chests.push(createChest(this.unlocked, this.unlockedColorList, view, this.rng));
      this.chestSpawnTimer = CHEST_SPAWN_MIN_S + this.rng() * (CHEST_SPAWN_MAX_S - CHEST_SPAWN_MIN_S);
    }
    for (const c of this.chests) updateFlying(c, dtS, nowMs);
    this.chests = this.chests.filter((c) => !isFarOutside(c, view));

    if (this.lifetimeConnectionCount >= HAZARD_UNLOCK_THRESHOLD) {
      this.wormholeSpawnTimer -= dtS;
      if (this.wormholeSpawnTimer <= 0 && this.wormholes.length < MAX_WORMHOLES) {
        this.wormholes.push(createWormhole(view, nowMs, this.rng));
        this.wormholeSpawnTimer = WORMHOLE_SPAWN_MIN_S + this.rng() * (WORMHOLE_SPAWN_MAX_S - WORMHOLE_SPAWN_MIN_S);
      }
      this.enemySpawnTimer -= dtS;
      if (this.enemySpawnTimer <= 0 && this.enemies.length < MAX_ENEMIES) {
        this.enemies.push(createEnemy(this.unlocked, this.unlockedColorList, view, nowMs, this.rng));
        this.enemySpawnTimer = ENEMY_SPAWN_MIN_S + this.rng() * (ENEMY_SPAWN_MAX_S - ENEMY_SPAWN_MIN_S);
      }
    }
    this.updateWormholes(dtS, nowMs, view);
    this.updateEnemies(dtS, nowMs);
  }

  /** Nearest node a hazard could safely take — never the seed, and never a
   * node whose removal would orphan any other node (checked via the same
   * `sacrificeGroup` cascade a chest sacrifice uses). Candidates are checked
   * nearest-first so a hazard always goes for the closest node it can
   * actually take cleanly, skipping past any hub that would drag others
   * down with it. */
  private nearestStealableNode(pos: Vec2): { node: StructureNode; d: number } | null {
    const candidates = [...this.structure.nodes.values()]
      .filter((n) => n.id !== this.structure.seedId)
      .map((n) => ({ n, d: Math.hypot(n.pos.x - pos.x, n.pos.y - pos.y) }))
      .sort((a, b) => a.d - b.d);
    for (const { n, d } of candidates) {
      if (this.structure.sacrificeGroup([n.id]).length === 1) return { node: n, d };
    }
    return null;
  }

  private updateWormholes(dtS: number, nowMs: number, view: Rect): void {
    const toRemove = new Set<number>();
    for (const w of this.wormholes) {
      updateFlying(w, dtS, nowMs);
      if (nowMs - w.spawnedAt >= WORMHOLE_LIFETIME_S * 1000 || isFarOutside(w, view)) { toRemove.add(w.id); continue; }
      const nearest = this.nearestStealableNode(w.pos);
      if (!nearest || nearest.d > WORMHOLE_CORE_RADIUS) continue;
      // Reaching the vortex core is instant — no countdown, no warning.
      this.emit({ kind: 'nodeStolen', at: { ...w.pos }, via: 'wormhole' });
      this.structure.sacrifice([nearest.node.id]);
      w.eatenCount += 1;
      this.emitStats();
      if (w.eatenCount >= w.eatTarget) toRemove.add(w.id);
    }
    if (toRemove.size > 0) {
      for (const w of this.wormholes) if (toRemove.has(w.id)) this.emit({ kind: 'wormholeCollapsed', at: { ...w.pos } });
      this.wormholes = this.wormholes.filter((w) => !toRemove.has(w.id));
    }
  }

  private updateEnemies(dtS: number, nowMs: number): void {
    const toRemove = new Set<number>();
    for (const e of this.enemies) {
      if (nowMs >= e.expiresAt) { toRemove.add(e.id); continue; }
      const nearest = this.nearestStealableNode(e.pos);
      if (!nearest) {
        updateFlying(e, dtS, nowMs); // nothing safely stealable — drift passively until it expires
        continue;
      }
      const dx = nearest.node.pos.x - e.pos.x, dy = nearest.node.pos.y - e.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      e.vel.x = (dx / d) * ENEMY_SPEED;
      e.vel.y = (dy / d) * ENEMY_SPEED;
      if (nearest.d <= GRAB_RADIUS && e.eatenCount < e.eatTarget) {
        this.emit({ kind: 'nodeStolen', at: { ...nearest.node.pos }, via: 'enemy', hex: e.hex, vel: { ...e.vel } });
        this.structure.sacrifice([nearest.node.id]);
        e.eatenCount += 1;
        this.emitStats();
        if (e.eatenCount >= e.eatTarget) { toRemove.add(e.id); continue; }
      }
      updateFlying(e, dtS, nowMs); // keeps hunting for another node until its eatTarget is reached
    }
    if (toRemove.size > 0) this.enemies = this.enemies.filter((e) => !toRemove.has(e.id));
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
      this.updateEnemyPreview(world);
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
        this.updateEnemyPreview(world);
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
      this.updateEnemyPreview(world);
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
        this.shards += Math.round(reward * prestigeMultiplier(this.resurrections));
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
    this.updateEnemyPreview(world);
    if (this.enemyPreview) {
      const enemy = this.enemies.find((e) => e.id === this.enemyPreview!.enemyId)!;
      enemy.feedsReceived += 1;
      if (enemy.feedsReceived >= ENEMY_REPEL_THRESHOLD) {
        this.enemies = this.enemies.filter((e) => e.id !== enemy.id);
        this.shards += Math.round(ENEMY_REPEL_REWARD * prestigeMultiplier(this.resurrections));
        this.emit({ kind: 'enemyRepelled', at: { ...enemy.pos }, hex: enemy.hex });
        this.emitStats();
      } else {
        this.emit({ kind: 'enemyFed', at: { ...enemy.pos } });
      }
      this.enemyPreview = null;
    } else if (this.previews.length > 0 && shape.type === 'star') {
      const targetIds = this.previews.map((p) => p.targetId);
      const results = this.structure.burstStar(shape, targetIds);
      let totalPayout = 0, totalShards = 0;
      for (const r of results) {
        totalPayout += r.payout;
        totalShards += Math.round(r.payout * SHARD_RATE);
        const target = this.structure.node(r.targetId);
        this.emit({ kind: 'connected', nodeId: r.targetId, payout: r.payout, perfect: r.perfect, at: { ...target.pos }, color: shape.color, targetColor: target.color });
      }
      const mult = prestigeMultiplier(this.resurrections);
      this.earnings += Math.round(totalPayout * mult);
      this.shards += Math.round(totalShards * mult);
      this.emitStats();
    } else if (this.previews.length > 0) {
      const targetIds = this.previews.map((p) => p.targetId);
      const beforeLifetime = this.lifetimeConnectionCount;
      const { node, results } = this.structure.attachMulti(shape, targetIds, world);
      this.bumpLifetimeConnectionCount();
      let totalPayout = 0, totalShards = 0;
      for (const r of results) {
        totalPayout += r.payout;
        totalShards += Math.round(r.payout * SHARD_RATE);
        const target = this.structure.node(r.targetId);
        this.emit({ kind: 'connected', nodeId: node.id, payout: r.payout, perfect: r.perfect, at: { ...node.pos }, color: shape.color, targetColor: target.color });
      }
      const mult = prestigeMultiplier(this.resurrections);
      this.earnings += Math.round(totalPayout * mult);
      this.shards += Math.round(totalShards * mult);
      this.checkUnlocks(beforeLifetime);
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
      const beforeLifetime = this.lifetimeConnectionCount;
      const result = this.structure.link(this.linkSelection, node.id);
      this.bumpLifetimeConnectionCount();
      const mult = prestigeMultiplier(this.resurrections);
      this.earnings += Math.round(result.payout * mult);
      this.shards += Math.round(Math.round(result.payout * SHARD_RATE) * mult);
      this.emit({ kind: 'connected', nodeId: result.b.id, payout: result.payout, perfect: result.perfect, at: { ...result.b.pos }, color: result.b.color, targetColor: result.a.color });
      this.checkUnlocks(beforeLifetime);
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

  /** Wipes the structure back to a single seed for a permanent prestige bonus —
   * everything else (earnings, shards, cosmetics, boosts, lifetime unlocks) survives. */
  resurrect(): void {
    if (!this.canResurrect) return;
    this.structure = Structure.createWithSeed();
    this.flying = [];
    this.chests = [];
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
    this.resurrections += 1;
    this.emitStats();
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
    } else if (id === 'chestMagnet') {
      if (this.boosts.chestMagnet) return false;
      if (this.shards < def.cost) return false;
      this.shards -= def.cost;
      this.boosts.chestMagnet = true;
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

  private static readonly STACKABLE_LEVEL_KEYS: Record<StackableBoostId, 'quickDrawLevel' | 'magneticPullLevel' | 'starChanceLevel'> = {
    quickDraw: 'quickDrawLevel', magneticPull: 'magneticPullLevel', starChance: 'starChanceLevel',
  };

  buyStackableBoost(id: StackableBoostId): boolean {
    const def = STACKABLE_BOOSTS[id];
    const levelKey = Game.STACKABLE_LEVEL_KEYS[id];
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
    this.resurrections = 0;
    this.lifetimeConnectionCount = 0;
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

  /**
   * New tethers must never cross an already-drawn one. The first candidate
   * (nearest first) that can anchor a crossing-free tether decides the new
   * node's position; every other candidate is then only accepted if its
   * tether from that same anchor also stays crossing-free. If nothing
   * qualifies, there's no valid connection here at all.
   */
  private updatePreview(world: Vec2): void {
    this.previews = [];
    if (!this.drag) return;
    const { shape } = this.drag;
    const radius = effectiveSnapRadius(this.boosts);
    const candidates = this.structure.validTargets(shape)
      .map((n) => ({ n, d: Math.hypot(n.pos.x - world.x, n.pos.y - world.y) }))
      .filter((c) => c.d <= radius)
      .sort((a, b) => a.d - b.d);

    if (shape.type === 'star') {
      // Stars never become part of the structure — no anchor position or
      // crossing check applies, just "who's currently in range."
      for (const { n } of candidates.slice(0, MULTI_CONNECT_CAP)) {
        this.previews.push({
          targetId: n.id, pos: { ...world },
          payout: connectionPayout(shape, n, n.connections.length), perfect: isPerfectMatch(shape, n),
        });
      }
      return;
    }

    let anchorPos: Vec2 | null = null;
    const accepted: StructureNode[] = [];
    for (const { n } of candidates) {
      if (accepted.length >= MULTI_CONNECT_CAP) break;
      const pos: Vec2 = anchorPos ?? this.structure.attachPosition(n.id, world);
      if (this.structure.wouldCross(pos, n.pos)) continue;
      anchorPos ??= pos;
      accepted.push(n);
    }
    if (accepted.length === 0 || !anchorPos) return;
    for (const n of accepted) {
      this.previews.push({
        targetId: n.id,
        pos: anchorPos,
        payout: connectionPayout(shape, n, n.connections.length),
        perfect: isPerfectMatch(shape, n),
      });
    }
  }

  private updateChestPreview(world: Vec2): void {
    this.chestPreview = null;
    if (!this.chestDrag) return;
    const { requirement, feedCount } = this.chestDrag.chest;
    const radius = effectiveSnapRadius(this.boosts);
    const candidates = [...this.structure.nodes.values()]
      .filter((n) => this.structure.canSacrifice(n.id) && Game.matches(n, requirement))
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

  private static matches(shape: ShapeLike, requirement: MatchRequirement): boolean {
    return requirement.kind === 'type' ? shape.type === requirement.value : shape.color === requirement.value;
  }

  private updateEnemyPreview(world: Vec2): void {
    this.enemyPreview = null;
    if (!this.drag) return;
    const { shape } = this.drag;
    const radius = effectiveSnapRadius(this.boosts);
    const match = this.enemies.find((e) =>
      Game.matches(shape, e.requirement) && Math.hypot(e.pos.x - world.x, e.pos.y - world.y) <= radius);
    if (match) this.enemyPreview = { enemyId: match.id };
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
