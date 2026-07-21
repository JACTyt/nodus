import { MIN_NODE_SEPARATION, NODE_SPACING } from './config';
import { segmentsProperlyIntersect } from './geometry';
import { canConnect, connectionPayout, isPerfectMatch } from './rules';
import { ShapeColor, ShapeLike, ShapeType, StructureNode, Vec2 } from './types';

export interface AttachResult { node: StructureNode; payout: number; perfect: boolean; }
export interface RestoreData { nodes: StructureNode[]; seedId: number; nextId: number; connectionCount: number; }
export interface LinkResult { a: StructureNode; b: StructureNode; payout: number; perfect: boolean; }
export interface MultiAttachResult {
  node: StructureNode;
  results: Array<{ targetId: number; payout: number; perfect: boolean }>;
}

function normalize(v: Vec2, fallback: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  return len < 1e-3 ? fallback : { x: v.x / len, y: v.y / len };
}

export class Structure {
  readonly nodes = new Map<number, StructureNode>();
  seedId = 0;
  // High-water mark of live edge count, used for unlock progression. It is
  // NOT incremented per attach() call — that would let a player farm it by
  // repeatedly detaching and reattaching the same shape (which detaches and
  // recreates an edge without any net growth). It only rises when the
  // structure's *current* edge count exceeds any it has had before.
  connectionCount = 0;
  private nextId = 1;

  /** Number of live edges right now (each connection counted once, not per endpoint). */
  get liveEdgeCount(): number {
    let sum = 0;
    for (const n of this.nodes.values()) sum += n.connections.length;
    return sum / 2;
  }

  private bumpConnectionCount(): void {
    this.connectionCount = Math.max(this.connectionCount, this.liveEdgeCount);
  }

  static createWithSeed(pos: Vec2 = { x: 0, y: 0 }): Structure {
    const s = new Structure();
    const seed: StructureNode = { id: s.nextId++, type: 'circle', color: 'red', pos: { ...pos }, connections: [], value: 0 };
    s.nodes.set(seed.id, seed);
    s.seedId = seed.id;
    return s;
  }

  static restore(data: RestoreData): Structure {
    const s = new Structure();
    for (const n of data.nodes) s.nodes.set(n.id, n);
    s.seedId = data.seedId;
    s.nextId = data.nextId;
    s.connectionCount = data.connectionCount;
    return s;
  }

  get size(): number { return this.nodes.size; }
  get nextIdValue(): number { return this.nextId; }

  get worth(): number {
    let sum = 0;
    for (const n of this.nodes.values()) sum += n.value;
    return sum;
  }

  node(id: number): StructureNode {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`no node ${id}`);
    return n;
  }

  /** Relabels the seed's shape/color. Purely cosmetic identity — no payout, no connection changes. */
  customizeSeed(type: ShapeType, color: ShapeColor): void {
    const seed = this.node(this.seedId);
    seed.type = type;
    seed.color = color;
  }

  canAttach(shape: ShapeLike, targetId: number): boolean {
    const t = this.nodes.get(targetId);
    return !!t && canConnect(shape, t);
  }

  /**
   * New nodes are placed NODE_SPACING away from the target, toward the drop
   * point. If that exact spot would overlap an already-placed node, the
   * angle is nudged left/right in steps until a clear spot is found, so
   * shapes never render on top of each other.
   */
  attachPosition(targetId: number, dropPos: Vec2): Vec2 {
    const t = this.node(targetId);
    const drop = normalize({ x: dropPos.x - t.pos.x, y: dropPos.y - t.pos.y }, { x: 1, y: 0 });
    const baseAngle = Math.atan2(drop.y, drop.x);
    const step = (20 * Math.PI) / 180;
    const maxOffset = (160 * Math.PI) / 180;
    for (let offset = 0; offset <= maxOffset; offset += step) {
      const signs = offset === 0 ? [1] : [1, -1];
      for (const sign of signs) {
        const angle = baseAngle + sign * offset;
        const candidate = { x: t.pos.x + Math.cos(angle) * NODE_SPACING, y: t.pos.y + Math.sin(angle) * NODE_SPACING };
        if (this.clearsAllNodes(candidate)) return candidate;
      }
    }
    return { x: t.pos.x + drop.x * NODE_SPACING, y: t.pos.y + drop.y * NODE_SPACING };
  }

  private clearsAllNodes(pos: Vec2): boolean {
    for (const n of this.nodes.values()) {
      if (Math.hypot(n.pos.x - pos.x, n.pos.y - pos.y) < MIN_NODE_SEPARATION) return false;
    }
    return true;
  }

  attachMulti(shape: ShapeLike, targetIds: number[], dropPos: Vec2): MultiAttachResult {
    if (targetIds.length === 0) throw new Error('attachMulti requires at least one target');
    for (const id of targetIds) {
      if (!canConnect(shape, this.node(id))) throw new Error(`invalid connection to ${id}`);
    }
    const beforeCount = this.connectionCount;
    const node: StructureNode = {
      id: this.nextId++, type: shape.type, color: shape.color,
      pos: this.attachPosition(targetIds[0], dropPos), connections: [], value: 0,
    };
    const rawResults: MultiAttachResult['results'] = [];
    let totalValue = 0;
    for (const targetId of targetIds) {
      const target = this.node(targetId);
      const payout = connectionPayout(shape, target, target.connections.length);
      node.connections.push(target.id);
      target.connections.push(node.id);
      totalValue += payout;
      rawResults.push({ targetId, payout, perfect: isPerfectMatch(shape, target) });
    }
    this.nodes.set(node.id, node);
    this.bumpConnectionCount();
    // Only pays out if this action pushes live edges past their all-time high-water
    // mark. Re-dropping a shape back onto the structure without net growth (e.g. a
    // detach+reattach cycle) forms the edge but earns nothing — otherwise earnings,
    // shards and worth could all be farmed for free by cycling the same shape.
    const genuineGrowth = this.connectionCount > beforeCount;
    node.value = genuineGrowth ? totalValue : 0;
    const results = genuineGrowth ? rawResults : rawResults.map((r) => ({ ...r, payout: 0 }));
    return { node, results };
  }

  /**
   * A star doesn't join the structure — it bursts against whichever nearby nodes
   * it touches (any type/color, no match required) and vanishes, so it never
   * becomes a node, an edge, or lasting worth. Payout still scales with each
   * target's current hub level, same formula as a normal attach.
   */
  burstStar(shape: ShapeLike, targetIds: number[]): Array<{ targetId: number; payout: number; perfect: boolean }> {
    return targetIds.map((targetId) => {
      const target = this.node(targetId);
      return {
        targetId,
        payout: connectionPayout(shape, target, target.connections.length),
        perfect: isPerfectMatch(shape, target),
      };
    });
  }

  attach(shape: ShapeLike, targetId: number, dropPos: Vec2): AttachResult {
    const { node, results } = this.attachMulti(shape, [targetId], dropPos);
    const [r] = results;
    return { node, payout: r.payout, perfect: r.perfect };
  }

  canLink(idA: number, idB: number): boolean {
    if (idA === idB) return false;
    const a = this.nodes.get(idA);
    const b = this.nodes.get(idB);
    if (!a || !b) return false;
    if (!canConnect(a, b)) return false;
    if (a.connections.includes(idB)) return false;
    return !this.wouldCross(a.pos, b.pos);
  }

  /** True if the segment p1-p2 would visually cross an already-drawn tether (sharing an endpoint doesn't count). */
  wouldCross(p1: Vec2, p2: Vec2): boolean {
    for (const n of this.nodes.values()) {
      for (const otherId of n.connections) {
        if (otherId < n.id) continue; // each edge once
        const o = this.node(otherId);
        if (segmentsProperlyIntersect(p1, p2, n.pos, o.pos)) return true;
      }
    }
    return false;
  }

  link(idA: number, idB: number): LinkResult {
    if (!this.canLink(idA, idB)) throw new Error(`cannot link ${idA} and ${idB}`);
    const beforeCount = this.connectionCount;
    const a = this.node(idA);
    const b = this.node(idB);
    const rawPayout = connectionPayout(b, a, a.connections.length);
    a.connections.push(idB);
    b.connections.push(idA);
    this.bumpConnectionCount();
    const genuineGrowth = this.connectionCount > beforeCount;
    const payout = genuineGrowth ? rawPayout : 0;
    b.value += payout;
    return { a, b, payout, perfect: isPerfectMatch(a, b) };
  }

  canDetach(id: number): boolean {
    const n = this.nodes.get(id);
    return !!n && n.id !== this.seedId && n.connections.length === 1;
  }

  detach(id: number): ShapeLike {
    if (!this.canDetach(id)) throw new Error(`cannot detach node ${id}`);
    const n = this.node(id);
    for (const otherId of n.connections) {
      const other = this.node(otherId);
      other.connections = other.connections.filter((c) => c !== id);
    }
    this.nodes.delete(id);
    return { type: n.type, color: n.color };
  }

  /** Any real, non-seed node can be sacrificed (e.g. fed to a chest). */
  canSacrifice(id: number): boolean {
    return id !== this.seedId && this.nodes.has(id);
  }

  /**
   * Every node that would become unreachable from the seed if all of `ids`
   * were removed together — `ids` themselves, plus anything solely dependent
   * on any of them (a BFS from the seed with `ids` excluded; anything not
   * reached gets pruned along with them). A node with another path back to
   * the seed (e.g. via a link-mode edge) survives. Read-only — use
   * `sacrifice()` to actually remove them.
   */
  sacrificeGroup(ids: number[]): number[] {
    const idSet = new Set(ids);
    const visited = new Set<number>([this.seedId]);
    const queue = [this.seedId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const neighborId of this.node(current).connections) {
        if (idSet.has(neighborId) || visited.has(neighborId)) continue;
        visited.add(neighborId);
        queue.push(neighborId);
      }
    }
    return [...this.nodes.keys()].filter((otherId) => idSet.has(otherId) || !visited.has(otherId));
  }

  /** Removes every node in `ids` and cascades to prune anything that becomes unreachable as a result. */
  sacrifice(ids: number[]): ShapeLike[] {
    if (!ids.every((id) => this.canSacrifice(id))) throw new Error(`cannot sacrifice node ${ids.join(',')}`);
    const shapes = ids.map((id) => {
      const n = this.node(id);
      return { type: n.type, color: n.color };
    });
    for (const removedId of this.sacrificeGroup(ids)) {
      const removed = this.node(removedId);
      for (const otherId of removed.connections) {
        const other = this.nodes.get(otherId);
        if (other) other.connections = other.connections.filter((c) => c !== removedId);
      }
      this.nodes.delete(removedId);
    }
    return shapes;
  }

  validTargets(shape: ShapeLike): StructureNode[] {
    return [...this.nodes.values()].filter((n) => canConnect(shape, n));
  }

  bounds(): { min: Vec2; max: Vec2 } {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of this.nodes.values()) {
      minX = Math.min(minX, n.pos.x); minY = Math.min(minY, n.pos.y);
      maxX = Math.max(maxX, n.pos.x); maxY = Math.max(maxY, n.pos.y);
    }
    return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
  }

  translate(delta: Vec2): void {
    for (const n of this.nodes.values()) { n.pos.x += delta.x; n.pos.y += delta.y; }
  }

  /** How much of a pairwise correction each side absorbs, given who's pinned. */
  private static shares(pinnedIds: ReadonlySet<number>, aId: number, bId: number): [number, number] {
    const aPinned = pinnedIds.has(aId), bPinned = pinnedIds.has(bId);
    if (aPinned && bPinned) return [0, 0];
    return [aPinned ? 0 : bPinned ? 1 : 0.5, bPinned ? 0 : aPinned ? 1 : 0.5];
  }

  /**
   * Force-directed layout pass, like a physical molecule: edges act as
   * springs pulling connected nodes toward NODE_SPACING apart, and every
   * nearby pair (connected or not) repels the other, like charged particles.
   * Together this keeps nodes from ever sitting on top of one another and
   * naturally untangles crossed tethers — the same technique used by
   * standard "spring embedder" graph-layout algorithms. Never changes any
   * connection, only positions. `pinnedIds` never move (e.g. the node under
   * the pointer, and the seed, so the structure doesn't drift off-screen).
   */
  relax(pinnedIds: ReadonlySet<number>, iterations: number, strength: number): void {
    const nodeList = [...this.nodes.values()];
    const repelRange = NODE_SPACING * 0.95; // stays under NODE_SPACING so it never fights the springs on real edges

    for (let iter = 0; iter < iterations; iter++) {
      for (let i = 0; i < nodeList.length; i++) {
        for (let j = i + 1; j < nodeList.length; j++) {
          const n = nodeList[i], o = nodeList[j];
          if (n.connections.includes(o.id)) continue; // springs already govern connected pairs
          let dx = o.pos.x - n.pos.x, dy = o.pos.y - n.pos.y;
          let dist = Math.hypot(dx, dy);
          if (dist >= repelRange) continue;
          if (dist < 1e-3) {
            // Exactly (or nearly) overlapping: there's no direction to push apart in,
            // so pick a deterministic one from the two ids instead of a zero vector.
            const angle = ((n.id * 37 + o.id * 53) % 360) * (Math.PI / 180);
            dx = Math.cos(angle); dy = Math.sin(angle); dist = 1;
          }
          const [nShare, oShare] = Structure.shares(pinnedIds, n.id, o.id);
          if (nShare === 0 && oShare === 0) continue;
          const push = ((repelRange - dist) / dist) * strength * 0.6;
          n.pos.x -= dx * push * nShare;
          n.pos.y -= dy * push * nShare;
          o.pos.x += dx * push * oShare;
          o.pos.y += dy * push * oShare;
        }
      }
      for (const n of nodeList) {
        for (const otherId of n.connections) {
          if (otherId < n.id) continue; // process each edge once
          const o = this.node(otherId);
          const dx = o.pos.x - n.pos.x, dy = o.pos.y - n.pos.y;
          const dist = Math.hypot(dx, dy) || 1e-3;
          const [nShare, oShare] = Structure.shares(pinnedIds, n.id, otherId);
          if (nShare === 0 && oShare === 0) continue;
          const diff = ((dist - NODE_SPACING) / dist) * strength;
          n.pos.x += dx * diff * nShare;
          n.pos.y += dy * diff * nShare;
          o.pos.x -= dx * diff * oShare;
          o.pos.y -= dy * diff * oShare;
        }
      }
    }
  }
}
