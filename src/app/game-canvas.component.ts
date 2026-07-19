import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, inject, viewChild } from '@angular/core';
import { GRAB_RADIUS } from '../engine/game';
import { Renderer } from '../render/renderer';
import { Sound } from '../render/sound';
import { GameService } from './game.service';

const TAP_THRESHOLD_PX = 6; // pointer movement under this counts as a tap, not a drag

@Component({
  selector: 'nodus-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas style="display:block; width:100vw; height:100vh; touch-action:none;"></canvas>`,
})
export class GameCanvasComponent implements AfterViewInit, OnDestroy {
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly svc = inject(GameService);
  private readonly zone = inject(NgZone);
  private rafId = 0;
  private lastMs = 0;

  ngAfterViewInit(): void {
    const canvas = this.canvasRef().nativeElement;
    const ctx = canvas.getContext('2d')!;
    const renderer = new Renderer(ctx);
    const sound = new Sound();
    const { game, camera } = this.svc;
    renderer.attach(game);
    game.on((e) => { if (e.kind === 'connected') sound.chime(e.payout, e.perfect); });

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      camera.viewport = { w: canvas.clientWidth, h: canvas.clientHeight };
      renderer.dpr = dpr;
    };
    resize();
    window.addEventListener('resize', resize);

    const toWorld = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return camera.screenToWorld({ x: ev.clientX - rect.left, y: ev.clientY - rect.top });
    };
    const toScreen = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    };

    let downScreen: { x: number; y: number } | null = null;
    let downWasSeed = false;

    canvas.addEventListener('pointerdown', (ev) => {
      sound.unlock();
      canvas.setPointerCapture(ev.pointerId);
      const world = toWorld(ev);
      downScreen = toScreen(ev);
      const seedPos = game.structure.node(game.structure.seedId).pos;
      downWasSeed = Math.hypot(world.x - seedPos.x, world.y - seedPos.y) <= GRAB_RADIUS;
      if (!game.linkClick(world)) game.pointerDown(world);
    });
    canvas.addEventListener('pointermove', (ev) => game.pointerMove(toWorld(ev)));
    canvas.addEventListener('pointerup', (ev) => {
      game.pointerUp(toWorld(ev), performance.now());
      if (downWasSeed && downScreen) {
        const up = toScreen(ev);
        if (Math.hypot(up.x - downScreen.x, up.y - downScreen.y) < TAP_THRESHOLD_PX) {
          this.svc.openSeedCustomizer();
        }
      }
      downScreen = null;
      downWasSeed = false;
    });
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      camera.adjustZoom(ev.deltaY < 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });

    this.zone.runOutsideAngular(() => {
      const frame = (nowMs: number) => {
        const dtS = Math.min(0.05, (nowMs - this.lastMs) / 1000 || 0.016);
        this.lastMs = nowMs;
        renderer.theme = this.svc.theme();
        game.update(dtS, nowMs, camera.visibleWorldRect());
        camera.follow(game.structure.bounds(), game.structure.connectionCount, dtS);
        renderer.draw(game, camera, nowMs, dtS);
        this.rafId = requestAnimationFrame(frame);
      };
      this.rafId = requestAnimationFrame(frame);
    });
  }

  ngOnDestroy(): void { cancelAnimationFrame(this.rafId); }
}
