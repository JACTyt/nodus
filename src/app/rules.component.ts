import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, output, viewChild } from '@angular/core';
import { LucideX } from '@lucide/angular';
import { COLOR_HEX, HAZARD_UNLOCK_THRESHOLD } from '../engine/config';
import { traceShape } from '../render/shapes';
import { GameService } from './game.service';
import { NextUnlockBadgeComponent } from './next-unlock-badge.component';

interface ExampleRow {
  left: { type: 'circle' | 'square' | 'triangle' | 'pentagon' | 'hexagon' | 'star'; color: keyof typeof COLOR_HEX };
  right: { type: 'circle' | 'square' | 'triangle' | 'pentagon' | 'hexagon' | 'star'; color: keyof typeof COLOR_HEX };
  connects: boolean;
  caption: string;
}

const ROWS: ExampleRow[] = [
  { left: { type: 'circle', color: 'red' }, right: { type: 'circle', color: 'blue' }, connects: true, caption: 'Same shape, different color' },
  { left: { type: 'square', color: 'green' }, right: { type: 'triangle', color: 'green' }, connects: true, caption: 'Same color, different shape' },
  { left: { type: 'circle', color: 'red' }, right: { type: 'circle', color: 'red' }, connects: true, caption: 'Both match — perfect (×1.5 payout)' },
  { left: { type: 'square', color: 'purple' }, right: { type: 'triangle', color: 'blue' }, connects: false, caption: 'Neither shape nor color matches' },
];

const ROW_H = 60;
const CANVAS_W = 340;

@Component({
  selector: 'nodus-rules',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideX, NextUnlockBadgeComponent],
  styles: [`
    .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; z-index: 20; }
    .panel { background: #12172a; border: 1px solid rgba(230,233,242,.15); border-radius: 12px; padding: 20px 24px; width: min(480px, 90vw); max-height: 85vh; overflow-y: auto; color: #e6e9f2; line-height: 1.5; }
    h2 { margin-top: 0; }
    h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .1em; opacity: .6; margin: 18px 0 6px; }
    .close { position: sticky; top: 0; float: right; display: flex; background: none; border: none; color: #e6e9f2; cursor: pointer; }
    canvas { display: block; margin: 8px auto; max-width: 100%; }
  `],
  template: `
    <div class="backdrop" (click)="close.emit()">
      <div class="panel themed-scroll" (click)="$event.stopPropagation()">
        <button class="close" (click)="close.emit()"><svg lucideX [size]="18"></svg></button>
        <h2>How to play</h2>
        <p>Drag a drifting shape onto your structure. It connects to any node that shares its <b>shape or color</b>.</p>

        <h3>What connects</h3>
        <canvas #canvas [width]="canvasW" [height]="canvasH"></canvas>

        <h3>More rules</h3>
        <p>Nodes with several connections become <b>hubs</b>: attaching to a hub pays more, up to 3&times;.</p>
        <p>Drop a shape near several eligible nodes at once and it connects to all of them (up to 3) — but a tether never crosses one that's already there. If the only nearby match would tangle with an existing tether, it's skipped rather than drawn over it.</p>
        <p>Use <b>Link mode</b> (button below the structure) to wire two already-placed nodes together directly, anywhere in the structure — this is how you close a loop. The same no-crossing rule applies here too.</p>
        <p>Drag a leaf shape off the structure to reclaim and reposition it. Grab a hub (2+ connections) to reposition it in place without breaking its connections — the rest of the structure isn't rigid, it stretches and settles elastically like a real physical mesh. Every genuinely new connection pays out — but re-dropping a shape back onto the structure without growing past your best-ever connection count earns nothing, so there's no point farming it by cycling the same shape.</p>
        <p>Hit <b>Simplify</b> (button below the structure) any time to re-lay out the whole structure — untangling crossed tethers and spreading out overlapping shapes — without changing a single connection.</p>
        <p>Earnings never go down. <b>Shards</b> are a separate currency you can spend in the Shop on cosmetics and permanent boosts.</p>

        <h3>The core</h3>
        <p>The <b>dashed ring</b> always marks your seed/core, whatever shape or color it is — tap it (a quick tap, not a drag) to open a picker and give it a unique look. This also changes what attaches to it easily.</p>
        <p>Gold stars (unlocked at 80 connections) don't follow the shape/color match rule — drop one on <b>any</b> node and it bursts against it for a big payout, then vanishes. It never becomes part of your structure, so it doesn't add worth, connections, or a new tether — just a one-time reward wherever you land it.</p>

        <h3>Progression</h3>
        <p>New shapes <i>and</i> colors unlock as your connection count grows — early on you'll only see red circles; more colors and shapes join in as you build.</p>
        <p>
          @if (svc.nextUnlock(); as n) {
            Next unlock: <nodus-next-badge [next]="n" /> connections to go
          } @else {
            Everything unlocked!
          }
        </p>

        <h3>Chests</h3>
        <p>Rare gold chests drift in occasionally, in three sizes: <b>small</b> (feed it 1 matching shape), <b>medium</b> (3), <b>large</b> (5) — bigger chests demand more of your structure but pay out far more shards. Drag a chest near matching shapes; a dashed ring and a count show your progress, turning solid gold once you have enough. Drop it there and every shape shown is permanently consumed.</p>

        <h3>Hazards</h3>
        <p>Once your structure has ever reached {{ hazardThreshold }} connections, two threats start appearing — both can permanently remove nodes if you don't react. Neither will ever orphan the rest of your structure: they only ever take a node whose loss doesn't strand anything else, so a hub with dependents is safe until its dependents are gone.</p>
        <p>A <b>wormhole</b> is a slowly drifting purple vortex. Any node that touches its core is stolen instantly — no warning, no countdown — so grab your <b>seed</b> and drag the whole structure clear before it gets close. It eats 1–3 nodes total before it collapses, hunting for another once it's taken one — so don't relax the moment it takes its first. It collapses on its own after a while if it never catches anything.</p>
        <p>An <b>enemy</b> is a spiky red creature that drifts in and hunts your nearest node. Drag matching flying shapes onto it (same shape-or-color rule as normal connecting) to drive it off — a ring above it shows how many hits it's taken. Repel it fully and it flees, paying you shards for the trouble. Let it reach your structure first and it steals a node — then keeps hunting for more (up to a random handful, sometimes none at all) before it flees on its own.</p>
      </div>
    </div>
  `,
})
export class RulesComponent implements AfterViewInit {
  readonly svc = inject(GameService);
  readonly close = output<void>();
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  readonly canvasW = CANVAS_W;
  readonly canvasH = ROW_H * ROWS.length;
  readonly hazardThreshold = HAZARD_UNLOCK_THRESHOLD;

  ngAfterViewInit(): void {
    const canvas = this.canvasRef().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = CANVAS_W * dpr;
    canvas.height = this.canvasH * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';

    ROWS.forEach((row, i) => {
      const cy = ROW_H * i + ROW_H / 2 - 6;
      const leftX = CANVAS_W * 0.32;
      const rightX = CANVAS_W * 0.68;
      const r = 14;

      ctx.strokeStyle = row.connects ? '#3ce07d' : '#ff4d5e';
      ctx.lineWidth = 2;
      ctx.setLineDash(row.connects ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(leftX + r, cy);
      ctx.lineTo(rightX - r, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!row.connects) {
        const mx = (leftX + rightX) / 2;
        ctx.strokeStyle = '#ff4d5e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(mx - 6, cy - 6); ctx.lineTo(mx + 6, cy + 6);
        ctx.moveTo(mx + 6, cy - 6); ctx.lineTo(mx - 6, cy + 6);
        ctx.stroke();
      }

      this.drawShape(ctx, row.left, leftX, cy, r);
      this.drawShape(ctx, row.right, rightX, cy, r);

      ctx.fillStyle = '#e6e9f2';
      ctx.fillText(row.caption, CANVAS_W / 2, ROW_H * i + ROW_H - 8);
    });
  }

  private drawShape(ctx: CanvasRenderingContext2D, shape: ExampleRow['left'], x: number, y: number, r: number): void {
    const hex = COLOR_HEX[shape.color];
    ctx.fillStyle = hex + '38';
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    traceShape(ctx, shape.type, x, y, r);
    ctx.fill();
    ctx.stroke();
  }
}
