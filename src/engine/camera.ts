import { CAMERA_FIT_PADDING, CAMERA_GROWTH_ZOOM_FLOOR, CAMERA_GROWTH_ZOOM_RATE } from './config';
import { Rect, Vec2 } from './types';

const EASE_RATE = 2; // higher = snappier settle
const ZOOM_MULTIPLIER_MIN = 0.15;
const ZOOM_MULTIPLIER_MAX = 6;

export class Camera {
  center: Vec2 = { x: 0, y: 0 };
  zoom = 1;
  viewport = { w: 800, h: 600 };
  private zoomMultiplier = 1;

  /** Scroll-wheel zoom: multiplies the auto-fit target zoom, clamped to a sane range. */
  adjustZoom(factor: number): void {
    this.zoomMultiplier = Math.min(ZOOM_MULTIPLIER_MAX, Math.max(ZOOM_MULTIPLIER_MIN, this.zoomMultiplier * factor));
  }

  worldToScreen(p: Vec2): Vec2 {
    return {
      x: (p.x - this.center.x) * this.zoom + this.viewport.w / 2,
      y: (p.y - this.center.y) * this.zoom + this.viewport.h / 2,
    };
  }

  screenToWorld(p: Vec2): Vec2 {
    return {
      x: (p.x - this.viewport.w / 2) / this.zoom + this.center.x,
      y: (p.y - this.viewport.h / 2) / this.zoom + this.center.y,
    };
  }

  visibleWorldRect(): Rect {
    const w = this.viewport.w / this.zoom;
    const h = this.viewport.h / this.zoom;
    return { x: this.center.x - w / 2, y: this.center.y - h / 2, w, h };
  }

  follow(bounds: { min: Vec2; max: Vec2 }, connectionCount: number, dtS: number): void {
    const w = bounds.max.x - bounds.min.x + CAMERA_FIT_PADDING * 2;
    const h = bounds.max.y - bounds.min.y + CAMERA_FIT_PADDING * 2;
    const boundsZoom = Math.min(1, this.viewport.w / w, this.viewport.h / h);
    const growthZoom = Math.max(CAMERA_GROWTH_ZOOM_FLOOR, 1 - connectionCount * CAMERA_GROWTH_ZOOM_RATE);
    const targetZoom = Math.min(boundsZoom, growthZoom) * this.zoomMultiplier;
    const targetCenter = { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 };
    const k = 1 - Math.exp(-dtS * EASE_RATE);
    this.zoom += (targetZoom - this.zoom) * k;
    this.center.x += (targetCenter.x - this.center.x) * k;
    this.center.y += (targetCenter.y - this.center.y) * k;
  }
}
