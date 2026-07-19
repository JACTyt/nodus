import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LucideX } from '@lucide/angular';
import { COLOR_HEX } from '../engine/config';
import { ShapeColor, ShapeType } from '../engine/types';
import { GameService } from './game.service';

const ALL_SHAPES: ShapeType[] = ['circle', 'square', 'triangle', 'pentagon', 'hexagon', 'star'];
const ALL_COLORS: ShapeColor[] = ['red', 'blue', 'green', 'purple']; // gold is reserved for stars, not a customization choice

@Component({
  selector: 'nodus-seed-customizer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideX],
  styles: [`
    .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; z-index: 20; }
    .panel { background: #12172a; border: 1px solid rgba(230,233,242,.15); border-radius: 14px; padding: 20px 24px; width: min(360px, 90vw); color: #e6e9f2; }
    h2 { margin: 0 0 4px; font-size: 17px; }
    .hint { font-size: 12px; opacity: .6; line-height: 1.4; margin: 0 0 16px; }
    .close { position: sticky; top: 0; float: right; display: flex; background: none; border: none; color: #e6e9f2; cursor: pointer; }
    h3 { font-size: 12px; text-transform: uppercase; letter-spacing: .1em; opacity: .6; margin: 14px 0 8px; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; }
    .shape-btn { background: rgba(230,233,242,.05); border: 1px solid rgba(230,233,242,.15); color: #e6e9f2; border-radius: 8px; padding: 6px 12px; font-size: 12px; text-transform: capitalize; cursor: pointer; }
    .shape-btn.active { border-color: #4aa8ff; color: #4aa8ff; background: rgba(74,168,255,.1); }
    .shape-btn:disabled { opacity: .25; cursor: default; }
    .swatch { width: 28px; height: 28px; border-radius: 50%; border: 2px solid transparent; background: var(--swatch); cursor: pointer; box-shadow: 0 0 6px -1px var(--swatch); }
    .swatch.active { border-color: #fff; }
  `],
  template: `
    <div class="backdrop" (click)="svc.closeSeedCustomizer()">
      <div class="panel" (click)="$event.stopPropagation()">
        <button class="close" (click)="svc.closeSeedCustomizer()"><svg lucideX [size]="18"></svg></button>
        <h2>Customize your core</h2>
        <p class="hint">Give your seed a unique shape and color so it stands out. This also changes what connects to it easily — matching shapes/colors will attach more readily.</p>

        <h3>Shape</h3>
        <div class="row">
          @for (t of shapes; track t) {
            <button class="shape-btn" [class.active]="t === currentType()" [disabled]="!unlockedShapes().includes(t)" (click)="pickType(t)">{{ t }}</button>
          }
        </div>

        <h3>Color</h3>
        <div class="row">
          @for (c of colors; track c) {
            <button class="swatch" [class.active]="c === currentColor()" [style.--swatch]="colorHex[c]" [disabled]="!unlockedColorsList().includes(c)" (click)="pickColor(c)"></button>
          }
        </div>
      </div>
    </div>
  `,
})
export class SeedCustomizerComponent {
  readonly svc = inject(GameService);

  readonly shapes = ALL_SHAPES;
  readonly colors = ALL_COLORS;
  readonly colorHex = COLOR_HEX;

  readonly currentType = computed(() => {
    this.svc.equippedTick();
    return this.svc.game.structure.node(this.svc.game.structure.seedId).type;
  });

  readonly currentColor = computed(() => {
    this.svc.equippedTick();
    return this.svc.game.structure.node(this.svc.game.structure.seedId).color;
  });

  readonly unlockedShapes = computed(() => {
    this.svc.connections();
    return this.svc.game.unlocked;
  });

  readonly unlockedColorsList = computed(() => {
    this.svc.connections();
    return this.svc.game.unlockedColorList;
  });

  pickType(type: ShapeType): void { this.svc.customizeSeed(type, this.currentColor()); }
  pickColor(color: ShapeColor): void { this.svc.customizeSeed(this.currentType(), color); }
}
