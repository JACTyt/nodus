import { Camera } from '../engine/camera';
import { PALETTES, SHAPE_RADIUS, ThemeName } from '../engine/config';
import { Game } from '../engine/game';
import { hubMultiplier } from '../engine/rules';
import { Chest, FlyingShape, StructureNode, Vec2 } from '../engine/types';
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

  attach(game: Game): void {
    game.on((e) => {
      const palette = PALETTES[this.theme];
      if (e.kind === 'connected') {
        const hex = palette.colorHex[e.color];
        const style = game.equipped.particle === 'particle-confetti' ? 'confetti' : 'default';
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

    this.updateNodeVisuals(game, dtS);
    this.drawTethers(game, nowMs);
    for (const n of game.structure.nodes.values()) this.drawNode(n, nowMs, glowMultiplier);
    this.drawSeedMarker(game, nowMs);
    for (const fs of game.flying) this.drawFlying(fs, nowMs, glowMultiplier);
    for (const c of game.chests) this.drawChest(c, nowMs);
    this.drawLinkSelection(game, nowMs);
    this.drawChestPreview(game, nowMs);
    this.drawPreview(game);
    this.drawDrag(game, glowMultiplier, dtS);
    this.drawChestDrag(game, dtS);

    this.particles.update(dtS);
    this.particles.draw(ctx);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.shadowBlur = 0;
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
        } else {
          const grad = ctx.createLinearGradient(nPos.x, nPos.y, oPos.x, oPos.y);
          grad.addColorStop(0, palette.colorHex[n.color]);
          grad.addColorStop(1, palette.colorHex[o.color]);
          strokeStyle = grad;
        }
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.7;
        if (palette.glow) {
          ctx.shadowColor = palette.colorHex[n.color];
          ctx.shadowBlur = 8;
        } else {
          ctx.shadowColor = 'rgba(0,0,0,.18)';
          ctx.shadowBlur = 3;
        }
        ctx.beginPath();
        ctx.moveTo(nPos.x, nPos.y);
        ctx.lineTo(oPos.x, oPos.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  private drawShape(type: FlyingShape['type'], color: FlyingShape['color'], x: number, y: number, r: number, glow: number, alpha = 1, glowMultiplier = 1): void {
    const { ctx } = this;
    const palette = PALETTES[this.theme];
    const hex = palette.colorHex[color];
    ctx.globalAlpha = alpha;
    if (palette.glow) {
      ctx.shadowColor = hex;
      ctx.shadowBlur = glow * glowMultiplier;
      ctx.fillStyle = hex + '38';
    } else {
      ctx.shadowColor = 'rgba(0,0,0,.18)';
      ctx.shadowBlur = Math.min(8, glow * 0.4);
      ctx.fillStyle = hex + 'cc';
    }
    traceShape(ctx, type, x, y, r);
    ctx.fill();
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  private drawNode(n: StructureNode, nowMs: number, glowMultiplier: number): void {
    const mult = hubMultiplier(n.connections.length);
    const pulse = mult > 1 ? 1 + 0.15 * (mult - 1) * Math.sin(nowMs / (500 / mult)) : 1;
    const glow = (8 + (mult - 1) * 14) * pulse;
    const pop = this.popScaleFor(n.id, nowMs);
    const pos = this.visualPosFor(n, nowMs);
    this.drawShape(n.type, n.color, pos.x, pos.y, SHAPE_RADIUS * pop, glow, 1, glowMultiplier);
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

  private drawFlying(s: FlyingShape, nowMs: number, glowMultiplier: number): void {
    let alpha = 0.9;
    if (s.expiresAt !== null) {
      const left = s.expiresAt - nowMs;
      if (left < 2000) alpha = 0.25 + 0.65 * Math.abs(Math.sin(nowMs / 120)); // blink out
    }
    const glow = s.type === 'star' ? 22 : 10;
    this.drawShape(s.type, s.color, s.pos.x, s.pos.y, SHAPE_RADIUS, glow, alpha, glowMultiplier);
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
    if (palette.glow) { ctx.shadowColor = gold; ctx.shadowBlur = 16; } else { ctx.shadowColor = 'rgba(0,0,0,.2)'; ctx.shadowBlur = 6; }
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
    ctx.shadowBlur = 0;
    if (c.requirement.kind === 'color') {
      ctx.fillStyle = palette.colorHex[c.requirement.value];
      ctx.beginPath();
      ctx.arc(0, r * 0.15, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = palette.text;
      ctx.lineWidth = 1.5;
      traceShape(ctx, c.requirement.value, 0, r * 0.15, 6);
      ctx.stroke();
    }
    if (c.feedCount > 1) {
      ctx.fillStyle = palette.text;
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`×${c.feedCount}`, 0, r * 0.8);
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
