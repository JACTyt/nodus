import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, output, viewChild } from '@angular/core';
import { LucideX } from '@lucide/angular';
import { COLOR_HEX } from '../engine/config';
import { traceShape } from '../render/shapes';
import { GameService } from './game.service';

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
  imports: [LucideX],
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
        <p>Drop a shape near several eligible nodes at once and it connects to all of them (up to 3).</p>
        <p>Use <b>Link mode</b> (button below the structure) to wire two already-placed nodes together directly, anywhere in the structure — this is how you close a loop.</p>
        <p>Drag a leaf shape off the structure to reclaim and reposition it. Grab a hub (2+ connections) to reposition it in place without breaking its connections — the rest of the structure isn't rigid, it stretches and settles elastically like a real physical mesh. Every genuinely new connection pays out again — but re-dropping the very same shape back where it came from doesn't advance your unlock progress, so there's no point farming it.</p>
        <p>Hit <b>Simplify</b> (button below the structure) any time to re-lay out the whole structure — untangling crossed tethers and spreading out overlapping shapes — without changing a single connection.</p>
        <p>Earnings never go down. <b>Shards</b> are a separate currency you can spend in the Shop on cosmetics and permanent boosts.</p>

        <h3>The core</h3>
        <p>The <b>dashed ring</b> always marks your seed/core, whatever shape or color it is — tap it (a quick tap, not a drag) to open a picker and give it a unique look. This also changes what attaches to it easily.</p>

        <h3>Progression</h3>
        <p>New shapes <i>and</i> colors unlock as your connection count grows — early on you'll only see red circles; more colors and shapes join in as you build.</p>
        <p>Next unlock: {{ svc.nextUnlock()?.type ?? 'everything unlocked!' }}
          @if (svc.nextUnlock(); as n) { ({{ n.remaining }} connections to go) }
        </p>

        <h3>Chests</h3>
        <p>Rare gold chests drift in occasionally, in three sizes: <b>small</b> (feed it 1 matching shape), <b>medium</b> (3), <b>large</b> (5) — bigger chests demand more of your structure but pay out far more shards. Drag a chest near matching shapes; a dashed ring and a count show your progress, turning solid gold once you have enough. Drop it there and every shape shown is permanently consumed.</p>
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
