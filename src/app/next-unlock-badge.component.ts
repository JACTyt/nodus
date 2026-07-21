import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnChanges, input, viewChild } from '@angular/core';
import { COLOR_HEX, UnlockEvent } from '../engine/config';
import { traceShape } from '../render/shapes';
import { ShapeType } from '../engine/types';

export type NextUnlockInfo = UnlockEvent & { remaining: number };

const SIZE = 26;
const NEUTRAL_HEX = '#e6e9f2'; // shape unlocks aren't tied to a color, so the outline stays neutral

@Component({
  selector: 'nodus-next-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: inline-flex; align-items: center; gap: 6px; }
    canvas { display: block; }
    b { font-size: 16px; font-variant-numeric: tabular-nums; }
  `],
  template: `
    <canvas #canvas [width]="size" [height]="size"></canvas>
    <b>{{ next().remaining }}</b>
  `,
})
export class NextUnlockBadgeComponent implements AfterViewInit, OnChanges {
  readonly next = input.required<NextUnlockInfo>();
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  readonly size = SIZE;
  private viewReady = false;

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.draw();
  }

  ngOnChanges(): void {
    if (this.viewReady) this.draw();
  }

  private draw(): void {
    const canvas = this.canvasRef().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    const n = this.next();
    const hex = n.kind === 'color' ? COLOR_HEX[n.color] : NEUTRAL_HEX;
    const shapeType: ShapeType = n.kind === 'shape' ? n.type : 'circle';
    ctx.fillStyle = hex + '30';
    ctx.strokeStyle = hex;
    ctx.lineWidth = 2;
    traceShape(ctx, shapeType, SIZE / 2, SIZE / 2, 9);
    ctx.fill();
    ctx.stroke();
  }
}
