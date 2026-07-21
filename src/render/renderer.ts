import { Camera } from '../engine/camera';
import {
  ENEMY_REPEL_REWARD, ENEMY_REPEL_THRESHOLD, PALETTES, SHAPE_RADIUS, ThemeName, WORMHOLE_CORE_RADIUS,
  WORMHOLE_GLOW_RADIUS, WORMHOLE_LIFETIME_S,
} from '../engine/config';
import { Game } from '../engine/game';
import { hubMultiplier } from '../engine/rules';
import { Chest, Enemy, FlyingShape, StructureNode, Vec2, Wormhole } from '../engine/types';
import { Particles } from './particles';
import { traceShape } from './shapes';

const POP_DURATION_MS = 220;
const DRAG_SPRING_RATE = 16; // higher = tighter trailing lag
const DRAG_BASE_SCALE = 1.1;

// "Living organism" feel: structure nodes ease toward their logical position via a
// damped spring (under-damped on purpose, so drags overshoot and settle bouncily)
// plus a small continuous per-node sway so the whole thing looks like it's breathing,
// even at rest. Hit-testing and snap logic in Game are unaffected — this is decorative.
//
// Stiffness is deliberately low: logical positions update in many small steps while
// dragging (one per pointermove), not a single jump. A stiff spring tracks each of
// those small steps almost perfectly, leaving no visible lag until the drag stops —
// this keeps enough tracking error built up throughout the drag for the lag and the
// post-release overshoot to both read clearly.
const NODE_SPRING_STIFFNESS = 50;
const NODE_SPRING_DAMPING = 4;
const NODE_SWAY_AMPLITUDE = 2.5;

/** '38' etc. — a 2-digit hex alpha suffix, the same trick already used elsewhere in this file (`hex + '38'`). */
function toAlphaHex(alpha: number): string {
  return Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
}

export class Renderer {
  readonly particles = new Particles();
  dpr = 1;
  theme: ThemeName = 'dark';

  private popStarts = new Map<number, number>();
  private dragVisual: Vec2 | null = null;
  private dragVisualVel: Vec2 = { x: 0, y: 0 };
  private chestDragVisual: Vec2 | null = null;
  private nodeVisuals = new Map<number, { pos: Vec2; vel: Vec2 }>();

  constructor(private ctx: CanvasRenderingContext2D) {}

  /** Cheap glow: a radial gradient fill instead of a live shadowBlur (which forces
   * a real blur convolution on every draw call — expensive at scale). Visually a
   * soft colored halo fading to transparent, drawn *before* the shape/line so the
   * shape's own fill/stroke sits on top of it. */
  private drawGlow(cx: number, cy: number, radius: number, centerColor: string, edgeColor: string): void {
    if (radius <= 0.5) return;
    const { ctx } = this;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    grad.addColorStop(0, centerColor);
    grad.addColorStop(1, edgeColor);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Center/edge color stops for a glow: either the shape's own hue (default),
   * or — with the Prism cosmetic equipped — a hue that cycles continuously,
   * offset per-instance (via `prismSeed`) so nearby shapes don't sync up. */
  private glowStops(hex: string, alpha: number, prismSeed?: number): [string, string] {
    if (prismSeed === undefined) return [hex + toAlphaHex(0.55 * alpha), hex + '00'];
    const hue = (performance.now() / 20 + prismSeed * 61) % 360;
    return [`hsla(${hue}, 90%, 60%, ${0.55 * alpha})`, `hsla(${hue}, 90%, 60%, 0)`];
  }

  attach(game: Game): void {
    game.on((e) => {
      const palette = PALETTES[this.theme];
      if (e.kind === 'connected') {
        const hex = palette.colorHex[e.color];
        const style = game.equipped.particle === 'particle-confetti' ? 'confetti'
          : game.equipped.particle === 'particle-fireworks' ? 'fireworks' : 'default';
        this.particles.burst(e.at, hex, e.perfect ? 28 : 18, e.perfect ? 180 : 120, style);
        this.particles.pulse(e.at, e.perfect ? palette.colorHex.gold : hex, e.perfect ? 90 : 60);
        this.particles.float(e.at, `+${e.payout}${e.perfect ? ' ★' : ''}`, e.perfect ? palette.colorHex.gold : palette.text);
        this.popStarts.set(e.nodeId, performance.now());
      } else if (e.kind === 'detached') {
        this.particles.pulse(e.at, palette.text, 40);
      } else if (e.kind === 'chestOpened') {
        this.particles.burst(e.at, palette.colorHex.gold, 32, 200);
        this.particles.pulse(e.at, palette.colorHex.gold, 90);
        this.particles.float(e.at, `+${e.reward} ◆`, palette.colorHex.gold);
      } else if (e.kind === 'nodeStolen') {
        if (e.via === 'wormhole') {
          this.particles.implode(e.at, '#c98bff', 20, WORMHOLE_GLOW_RADIUS * 0.6, 90);
          this.particles.pulse(e.at, '#8b3fd6', 50);
          this.particles.float(e.at, 'stolen!', '#c98bff');
        } else {
          const hex = e.hex ?? '#ff4d5e';
          this.particles.implode(e.at, hex, 14, SHAPE_RADIUS * 2, 70);
          if (e.vel) {
            const fleeAngle = Math.atan2(-e.vel.y, -e.vel.x); // it doubles back the way it came
            this.particles.flee(e.at, hex, fleeAngle, 12, 110);
          }
          this.particles.float(e.at, 'stolen!', hex);
        }
      } else if (e.kind === 'wormholeCollapsed') {
        this.particles.implode(e.at, '#c98bff', 30, WORMHOLE_GLOW_RADIUS, 110);
        this.particles.pulse(e.at, '#8b3fd6', 90);
      } else if (e.kind === 'enemyFed') {
        this.particles.pulse(e.at, palette.text, 30);
      } else if (e.kind === 'enemyRepelled') {
        this.particles.burst(e.at, palette.colorHex.gold, 20, 130);
        this.particles.flee(e.at, e.hex, Math.random() * Math.PI * 2, 10, 100);
        this.particles.float(e.at, `+${ENEMY_REPEL_REWARD} ◆ repelled!`, palette.colorHex.gold);
      }
    });
  }

  draw(game: Game, camera: Camera, nowMs: number, dtS: number): void {
    const { ctx, dpr } = this;
    const { w, h } = camera.viewport;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTES[this.theme].background;
    ctx.fillRect(0, 0, w * dpr, h * dpr);

    // world transform (device pixel ratio * camera zoom)
    const s = camera.zoom * dpr;
    ctx.setTransform(s, 0, 0, s,
      dpr * (w / 2 - camera.center.x * camera.zoom), dpr * (h / 2 - camera.center.y * camera.zoom));

    const glowMultiplier = game.equipped.glow === 'glow-intense' ? 1.6 : 1;
    const prism = game.equipped.glow === 'glow-prism';

    this.updateNodeVisuals(game, dtS);
    for (const w of game.wormholes) this.drawWormhole(w, nowMs);
    this.drawTethers(game, nowMs);
    for (const n of game.structure.nodes.values()) this.drawNode(n, nowMs, glowMultiplier, prism);
    this.drawSeedMarker(game, nowMs);
    for (const fs of game.flying) this.drawFlying(fs, nowMs, glowMultiplier, prism);
    for (const c of game.chests) this.drawChest(c, nowMs);
    for (const en of game.enemies) this.drawEnemy(en, nowMs);
    this.drawEnemyPreview(game, nowMs);
    this.drawLinkSelection(game, nowMs);
    this.drawChestPreview(game, nowMs);
    this.drawPreview(game);
    this.drawDrag(game, glowMultiplier, dtS);
    this.drawChestDrag(game, dtS);

    this.particles.update(dtS);
    this.particles.draw(ctx);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  private updateNodeVisuals(game: Game, dtS: number): void {
    for (const n of game.structure.nodes.values()) {
      let v = this.nodeVisuals.get(n.id);
      if (!v) { v = { pos: { ...n.pos }, vel: { x: 0, y: 0 } }; this.nodeVisuals.set(n.id, v); }
      const dx = n.pos.x - v.pos.x, dy = n.pos.y - v.pos.y;
      v.vel.x += (dx * NODE_SPRING_STIFFNESS - v.vel.x * NODE_SPRING_DAMPING) * dtS;
      v.vel.y += (dy * NODE_SPRING_STIFFNESS - v.vel.y * NODE_SPRING_DAMPING) * dtS;
      v.pos.x += v.vel.x * dtS;
      v.pos.y += v.vel.y * dtS;
    }
    for (const id of [...this.nodeVisuals.keys()]) {
      if (!game.structure.nodes.has(id)) this.nodeVisuals.delete(id);
    }
  }

  /** The node's spring-settled position, plus a small continuous idle sway. */
  private visualPosFor(n: StructureNode, nowMs: number): Vec2 {
    const v = this.nodeVisuals.get(n.id);
    const base = v ? v.pos : n.pos;
    return {
      x: base.x + Math.sin(nowMs / 2000 + n.id * 1.7) * NODE_SWAY_AMPLITUDE,
      y: base.y + Math.cos(nowMs / 2300 + n.id * 2.3) * NODE_SWAY_AMPLITUDE,
    };
  }

  private drawTethers(game: Game, nowMs: number): void {
    const { ctx } = this;
    const palette = PALETTES[this.theme];
    const aurora = game.equipped.tether === 'tether-aurora';
    const ember = game.equipped.tether === 'tether-ember';
    const seen = new Set<string>();
    for (const n of game.structure.nodes.values()) {
      const nPos = this.visualPosFor(n, nowMs);
      for (const otherId of n.connections) {
        const key = n.id < otherId ? `${n.id}-${otherId}` : `${otherId}-${n.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const o = game.structure.node(otherId);
        const oPos = this.visualPosFor(o, nowMs);
        let strokeStyle: string | CanvasGradient;
        if (aurora) {
          const hue = (performance.now() / 30 + (n.id * 47) % 360) % 360;
          strokeStyle = `hsl(${hue}, 80%, 60%)`;
        } else if (ember) {
          // A warm, slowly pulsing red-orange glow along every tether, independent of each node's own color.
          const pulse = 0.5 + 0.5 * Math.sin(nowMs / 260 + (n.id * 31 + otherId * 17) % 360);
          strokeStyle = `hsl(${12 + pulse * 18}, 90%, ${48 + pulse * 14}%)`;
        } else {
          const grad = ctx.createLinearGradient(nPos.x, nPos.y, oPos.x, oPos.y);
          grad.addColorStop(0, palette.colorHex[n.color]);
          grad.addColorStop(1, palette.colorHex[o.color]);
          strokeStyle = grad;
        }
        ctx.beginPath();
        ctx.moveTo(nPos.x, nPos.y);
        ctx.lineTo(oPos.x, oPos.y);
        if (palette.glow) {
          // Soft halo: a wider, low-alpha stroke underneath the sharp line — cheap
          // (still just a vector stroke), unlike a live shadowBlur recomputed per edge.
          ctx.strokeStyle = ember ? strokeStyle : palette.colorHex[n.color];
          ctx.lineWidth = 9;
          ctx.globalAlpha = 0.25;
          ctx.stroke();
        }
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.7;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawShape(
    type: FlyingShape['type'], color: FlyingShape['color'], x: number, y: number, r: number, glow: number,
    alpha = 1, glowMultiplier = 1, prismSeed?: number,
  ): void {
    const { ctx } = this;
    const palette = PALETTES[this.theme];
    const hex = palette.colorHex[color];
    ctx.globalAlpha = alpha;
    if (palette.glow) {
      const [c0, c1] = this.glowStops(hex, 1, prismSeed);
      this.drawGlow(x, y, glow * glowMultiplier, c0, c1);
      ctx.fillStyle = hex + '38';
    } else {
      const [c0, c1] = this.glowStops('#000000', 0.3);
      this.drawGlow(x, y, Math.min(8, glow * 0.4), c0, c1);
      ctx.fillStyle = hex + 'cc';
    }
    traceShape(ctx, type, x, y, r);
    ctx.fill();
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawNode(n: StructureNode, nowMs: number, glowMultiplier: number, prism: boolean): void {
    const mult = hubMultiplier(n.connections.length);
    const pulse = mult > 1 ? 1 + 0.15 * (mult - 1) * Math.sin(nowMs / (500 / mult)) : 1;
    const glow = (8 + (mult - 1) * 14) * pulse;
    const pop = this.popScaleFor(n.id, nowMs);
    const pos = this.visualPosFor(n, nowMs);
    this.drawShape(n.type, n.color, pos.x, pos.y, SHAPE_RADIUS * pop, glow, 1, glowMultiplier, prism ? n.id : undefined);
  }

  /** Always-visible marker so the seed/core stays identifiable no matter what shape or color it's customized to. */
  private drawSeedMarker(game: Game, nowMs: number): void {
    const seed = game.structure.node(game.structure.seedId);
    const pos = this.visualPosFor(seed, nowMs);
    const { ctx } = this;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(nowMs / 4000);
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = PALETTES[this.theme].text;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, SHAPE_RADIUS + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** A brief overshoot-then-settle scale for a node that was just placed. */
  private popScaleFor(nodeId: number, nowMs: number): number {
    const start = this.popStarts.get(nodeId);
    if (start === undefined) return 1;
    const elapsed = nowMs - start;
    if (elapsed >= POP_DURATION_MS) { this.popStarts.delete(nodeId); return 1; }
    const t = elapsed / POP_DURATION_MS;
    if (t < 0.7) return 0.4 + (t / 0.7) * 0.85; // grow from 0.4 up past full size to ~1.15
    return 1.15 - ((t - 0.7) / 0.3) * 0.15; // settle back down to 1.0
  }

  private drawFlying(s: FlyingShape, nowMs: number, glowMultiplier: number, prism: boolean): void {
    let alpha = 0.9;
    if (s.expiresAt !== null) {
      const left = s.expiresAt - nowMs;
      if (left < 2000) alpha = 0.25 + 0.65 * Math.abs(Math.sin(nowMs / 120)); // blink out
    }
    const glow = s.type === 'star' ? 22 : 10;
    this.drawShape(s.type, s.color, s.pos.x, s.pos.y, SHAPE_RADIUS, glow, alpha, glowMultiplier, prism ? s.id : undefined);
  }

  private static readonly CHEST_SIZE_SCALE: Record<Chest['size'], number> = { small: 1.3, medium: 1.6, large: 2.0 };

  private drawChest(c: Chest, nowMs: number): void {
    const { ctx } = this;
    const palette = PALETTES[this.theme];
    const gold = palette.colorHex.gold;
    const pulse = 1 + 0.08 * Math.sin(nowMs / 300);
    const r = SHAPE_RADIUS * Renderer.CHEST_SIZE_SCALE[c.size] * pulse;
    ctx.save();
    ctx.translate(c.pos.x, c.pos.y);
    if (palette.glow) {
      this.drawGlow(0, 0, 16, ...this.glowStops(gold, 1));
    } else {
      this.drawGlow(0, 0, 6, ...this.glowStops('#000000', 0.35));
    }
    ctx.fillStyle = gold + '30';
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(-r, -r * 0.8, r * 2, r * 1.6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.8 + r * 0.55);
    ctx.lineTo(r, -r * 0.8 + r * 0.55);
    ctx.stroke();
    // Requirement glyph and the ×N count sit on one horizontal line, not stacked —
    // the glyph shifts left to make room for the count when there is one.
    const glyphY = r * 0.15;
    const glyphX = c.feedCount > 1 ? -r * 0.32 : 0;
    if (c.requirement.kind === 'color') {
      ctx.fillStyle = palette.colorHex[c.requirement.value];
      ctx.beginPath();
      ctx.arc(glyphX, glyphY, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = palette.text;
      ctx.lineWidth = 1.5;
      traceShape(ctx, c.requirement.value, glyphX, glyphY, 6);
      ctx.stroke();
    }
    if (c.feedCount > 1) {
      ctx.fillStyle = palette.text;
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`×${c.feedCount}`, glyphX + 9, glyphY);
    }
    ctx.restore();
  }

  /**
   * Rings every node currently found nearby. When enough have been found to
   * satisfy the chest's feedCount ("ready"), rings go solid gold and include
   * the whole cascade group that would be pruned — so a hub sacrifice is
   * never a surprise. Below that count, rings are dim and a "found/needed"
   * label shows progress instead.
   */
  private drawChestPreview(game: Game, nowMs: number): void {
    if (!game.chestPreview) return;
    const { ctx } = this;
    const preview = game.chestPreview;
    const palette = PALETTES[this.theme];
    const pulse = 1 + 0.25 * Math.sin(nowMs / 200);
    const feedCount = game.chestDrag?.chest.feedCount ?? preview.nodeIds.length;

    const ringIds = preview.ready ? preview.group : preview.nodeIds;
    ctx.globalAlpha = preview.ready ? 0.85 : 0.5;
    ctx.strokeStyle = preview.ready ? palette.colorHex.gold : palette.text;
    ctx.lineWidth = 2;
    if (!preview.ready) ctx.setLineDash([4, 4]);
    for (const nodeId of ringIds) {
      const n = game.structure.nodes.get(nodeId);
      if (!n) continue;
      ctx.beginPath();
      ctx.arc(n.pos.x, n.pos.y, (SHAPE_RADIUS + 10) * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    if (!preview.ready) {
      ctx.fillStyle = palette.text;
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${preview.nodeIds.length} / ${feedCount}`, preview.pos.x, preview.pos.y - SHAPE_RADIUS - 14);
    }
  }

  /**
   * A dark swirling vortex with a pulsing danger ring. While a node is inside
   * range, the ring fills clockwise as the capture timer progresses, and the
   * threatened node itself flashes — the clearest signal to drag the structure
   * away is watching that ring close.
   */
  private drawWormhole(w: Wormhole, nowMs: number): void {
    const { ctx } = this;
    const hex = '#8b3fd6';
    const spin = nowMs / 260;

    // Fades out as its own lifetime runs low, so a wormhole about to fizzle
    // out on its own reads as less urgent than one that just appeared.
    const age = nowMs - w.spawnedAt;
    const lifeFrac = Math.min(1, age / (WORMHOLE_LIFETIME_S * 1000));
    const lifeAlpha = 1 - lifeFrac * 0.5;

    this.drawGlow(w.pos.x, w.pos.y, WORMHOLE_GLOW_RADIUS * 0.7, ...this.glowStops(hex, 0.9 * lifeAlpha));
    ctx.save();
    ctx.translate(w.pos.x, w.pos.y);
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.8 * lifeAlpha;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const a = spin + arm * ((Math.PI * 2) / 3) + t * Math.PI * 1.5;
        const r = t * WORMHOLE_CORE_RADIUS;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // A plain solid ring right at the instant-steal boundary — no countdown,
    // just marking exactly how close is too close.
    ctx.globalAlpha = 0.6 * lifeAlpha;
    ctx.strokeStyle = hex;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(w.pos.x, w.pos.y, WORMHOLE_CORE_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** A jagged, hostile silhouette — deliberately not one of the six normal
   * shape outlines, so it reads as a threat rather than another resource. */
  private drawEnemy(e: Enemy, nowMs: number): void {
    const { ctx } = this;
    const hex = e.hex;
    const pulse = 1 + 0.1 * Math.sin(nowMs / 180);
    const r = SHAPE_RADIUS * pulse;

    this.drawGlow(e.pos.x, e.pos.y, r * 1.3, ...this.glowStops(hex, 0.8));
    ctx.save();
    ctx.translate(e.pos.x, e.pos.y);
    ctx.rotate(Math.atan2(e.vel.y, e.vel.x));
    ctx.fillStyle = hex + '48';
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const spikes = 7;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const rad = i % 2 === 0 ? r : r * 0.45;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const palette = PALETTES[this.theme];
    ctx.fillStyle = palette.text;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${e.feedsReceived} / ${ENEMY_REPEL_THRESHOLD}`, e.pos.x, e.pos.y - r - 10);
  }

  /** Highlights whichever enemy the currently-dragged shape would feed on release. */
  private drawEnemyPreview(game: Game, nowMs: number): void {
    if (!game.enemyPreview) return;
    const enemy = game.enemies.find((e) => e.id === game.enemyPreview!.enemyId);
    if (!enemy) return;
    const { ctx } = this;
    const pulse = 1 + 0.25 * Math.sin(nowMs / 200);
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = PALETTES[this.theme].colorHex.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(enemy.pos.x, enemy.pos.y, (SHAPE_RADIUS + 12) * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawLinkSelection(game: Game, nowMs: number): void {
    if (game.linkSelection === null) return;
    const n = game.structure.nodes.get(game.linkSelection);
    if (!n) return;
    const { ctx } = this;
    const pulse = 1 + 0.25 * Math.sin(nowMs / 200);
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = PALETTES[this.theme].colorHex.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(n.pos.x, n.pos.y, (SHAPE_RADIUS + 10) * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawPreview(game: Game): void {
    if (game.previews.length === 0 || !game.drag) return;
    const { ctx } = this;
    const palette = PALETTES[this.theme];
    const anchor = game.previews[0].pos;
    const hex = palette.colorHex[game.drag.shape.color];
    let total = 0, anyPerfect = false;
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = hex;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2;
    for (const p of game.previews) {
      const target = game.structure.node(p.targetId);
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(target.pos.x, target.pos.y);
      ctx.stroke();
      total += p.payout;
      anyPerfect = anyPerfect || p.perfect;
    }
    traceShape(ctx, game.drag.shape.type, anchor.x, anchor.y, SHAPE_RADIUS);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = anyPerfect ? palette.colorHex.gold : palette.text;
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`+${total}${anyPerfect ? ' ★' : ''}`, anchor.x, anchor.y - SHAPE_RADIUS - 8);
  }

  /**
   * The dragged shape trails slightly behind the real pointer position (a spring)
   * and leans/grows with its own visual velocity, for a bit of "weight" on pickup.
   * Hit-testing and snap previews stay driven by the exact pointer position in
   * Game — this lag is purely decorative.
   */
  private drawDrag(game: Game, glowMultiplier: number, dtS: number): void {
    if (!game.drag) {
      this.dragVisual = null;
      this.dragVisualVel = { x: 0, y: 0 };
      return;
    }
    if (!this.dragVisual) this.dragVisual = { ...game.drag.pos };

    const k = 1 - Math.exp(-dtS * DRAG_SPRING_RATE);
    const dx = game.drag.pos.x - this.dragVisual.x;
    const dy = game.drag.pos.y - this.dragVisual.y;
    if (dtS > 1e-4) this.dragVisualVel = { x: dx / dtS, y: dy / dtS };
    this.dragVisual.x += dx * k;
    this.dragVisual.y += dy * k;

    const speed = Math.hypot(this.dragVisualVel.x, this.dragVisualVel.y);
    const wobble = Math.max(-0.25, Math.min(0.25, this.dragVisualVel.x / 2000));
    const scale = DRAG_BASE_SCALE + Math.min(0.15, speed / 3000);

    const { ctx } = this;
    ctx.save();
    ctx.translate(this.dragVisual.x, this.dragVisual.y);
    ctx.rotate(wobble);
    ctx.scale(scale, scale);
    this.drawShape(game.drag.shape.type, game.drag.shape.color, 0, 0, SHAPE_RADIUS, 18, 1, glowMultiplier);
    ctx.restore();
  }

  private drawChestDrag(game: Game, dtS: number): void {
    if (!game.chestDrag) { this.chestDragVisual = null; return; }
    if (!this.chestDragVisual) this.chestDragVisual = { ...game.chestDrag.pos };
    const k = 1 - Math.exp(-dtS * DRAG_SPRING_RATE);
    this.chestDragVisual.x += (game.chestDrag.pos.x - this.chestDragVisual.x) * k;
    this.chestDragVisual.y += (game.chestDrag.pos.y - this.chestDragVisual.y) * k;
    const fauxChest: Chest = { ...game.chestDrag.chest, pos: this.chestDragVisual };
    this.drawChest(fauxChest, performance.now());
  }
}
