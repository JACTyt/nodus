import { ShapeType } from '../engine/types';

export function traceShape(ctx: CanvasRenderingContext2D, type: ShapeType, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  switch (type) {
    case 'circle':
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    case 'square': {
      const s = r * 1.6;
      ctx.rect(cx - s / 2, cy - s / 2, s, s);
      break;
    }
    case 'triangle': tracePolygon(ctx, cx, cy, r * 1.15, 3); break;
    case 'pentagon': tracePolygon(ctx, cx, cy, r * 1.05, 5); break;
    case 'hexagon': tracePolygon(ctx, cx, cy, r, 6); break;
    case 'star': traceStar(ctx, cx, cy, r * 1.2); break;
  }
  ctx.closePath();
}

function tracePolygon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, sides: number): void {
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
}

function traceStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const rad = i % 2 === 0 ? r : r * 0.45;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
}
