import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  LucideBookOpenText, LucideCoins, LucideFlame, LucideGem, LucideLink2, LucideMoon, LucideRotateCcw,
  LucideSparkles, LucideStore, LucideSun, LucideWandSparkles,
} from '@lucide/angular';
import { prestigeMultiplier } from '../engine/config';
import { GameService } from './game.service';
import { NextUnlockBadgeComponent } from './next-unlock-badge.component';
import { RulesComponent } from './rules.component';
import { SeedCustomizerComponent } from './seed-customizer.component';
import { ShopComponent } from './shop.component';

@Component({
  selector: 'nodus-hud',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ShopComponent, RulesComponent, SeedCustomizerComponent, NextUnlockBadgeComponent, LucideCoins, LucideGem, LucideLink2,
    LucideSparkles, LucideSun, LucideMoon, LucideBookOpenText, LucideStore, LucideRotateCcw, LucideWandSparkles, LucideFlame,
  ],
  styles: [`
    :host { display: contents; }
    .hud { position: fixed; top: 12px; left: 16px; right: 16px; display: flex; justify-content: space-between; pointer-events: none; font-variant-numeric: tabular-nums; color: #e6e9f2; }
    .stats { display: flex; gap: 24px; }
    .stat { display: flex; align-items: center; gap: 6px; }
    .stat svg { opacity: .7; flex-shrink: 0; }
    .stat b { display: block; font-size: 22px; color: #fff; text-shadow: 0 0 12px rgba(74,168,255,.8); }
    .stat span { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; opacity: .7; }
    .next { display: flex; align-items: center; gap: 6px; justify-content: flex-end; opacity: .9; }
    .toasts { position: fixed; top: 72px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
    .toast { background: rgba(255,211,77,.12); border: 1px solid rgba(255,211,77,.5); color: #ffd34d; padding: 6px 18px; border-radius: 999px; font-size: 13px; animation: pop .25s ease-out; }
    @keyframes pop { from { transform: scale(.7); opacity: 0; } }
    .toolbar { position: fixed; bottom: 14px; right: 16px; display: flex; gap: 8px; pointer-events: auto; color: #e6e9f2; }
    .toolbar button { display: flex; align-items: center; gap: 6px; background: none; border: 1px solid rgba(230,233,242,.25); color: inherit; border-radius: 6px; padding: 4px 12px; font-size: 12px; cursor: pointer; }
    .toolbar button:hover { border-color: #4aa8ff; color: #4aa8ff; }
    .toolbar button.active { border-color: #ffd34d; color: #ffd34d; }
    .toolbar button.reset:hover { border-color: #ff4d5e; color: #ff4d5e; }
    .toolbar button.resurrect { border-color: rgba(255,211,77,.5); color: #ffd34d; }
    .toolbar button.resurrect:hover { border-color: #ffd34d; background: rgba(255,211,77,.12); }
    :host-context([data-theme='light']) .hud,
    :host-context([data-theme='light']) .toolbar { color: #20232b; }
    :host-context([data-theme='light']) .stat b { color: #20232b; text-shadow: none; }
    :host-context([data-theme='light']) .toolbar button { border-color: rgba(32,35,43,.25); }
  `],
  template: `
    <div class="hud">
      <div class="stats">
        <div class="stat"><svg lucideCoins [size]="16"></svg><b>{{ svc.earnings() }}</b><span>earned</span></div>
        <div class="stat"><svg lucideGem [size]="16"></svg><b>{{ svc.worth() }}</b><span>structure worth</span></div>
        <div class="stat"><svg lucideLink2 [size]="16"></svg><b>{{ svc.connections() }}</b><span>connections</span></div>
        <div class="stat"><svg lucideSparkles [size]="16"></svg><b>{{ svc.shards() }}</b><span>shards</span></div>
      </div>
      @if (svc.nextUnlock(); as next) {
        <div class="next"><nodus-next-badge [next]="next" /></div>
      }
    </div>
    <div class="toasts">
      @for (t of svc.toasts(); track t) { <div class="toast">{{ t }}</div> }
    </div>
    <div class="toolbar">
      <button [class.active]="svc.linkModeActive()" (click)="svc.toggleLinkMode()">
        <svg lucideLink2 [size]="14"></svg>Link
      </button>
      <button (click)="svc.setTheme(svc.theme() === 'dark' ? 'light' : 'dark')">
        @if (svc.theme() === 'dark') { <svg lucideSun [size]="14"></svg> } @else { <svg lucideMoon [size]="14"></svg> }
        {{ svc.theme() === 'dark' ? 'Light' : 'Dark' }} mode
      </button>
      <button (click)="svc.simplifyStructure()"><svg lucideWandSparkles [size]="14"></svg>Simplify</button>
      <button (click)="rulesOpen.set(true)"><svg lucideBookOpenText [size]="14"></svg>Rules</button>
      <button (click)="shopOpen.set(true)"><svg lucideStore [size]="14"></svg>Shop</button>
      @if (svc.canResurrect()) {
        <button class="resurrect" (click)="resurrect()"><svg lucideFlame [size]="14"></svg>Resurrect</button>
      }
      <button class="reset" (click)="reset()"><svg lucideRotateCcw [size]="14"></svg>Reset</button>
    </div>
    @if (shopOpen()) { <nodus-shop (close)="shopOpen.set(false)" /> }
    @if (rulesOpen()) { <nodus-rules (close)="rulesOpen.set(false)" /> }
    @if (svc.seedCustomizerOpen()) { <nodus-seed-customizer /> }
  `,
})
export class HudComponent {
  readonly svc = inject(GameService);
  readonly shopOpen = signal(false);
  readonly rulesOpen = signal(false);

  reset(): void {
    if (confirm('Start over? Your structure, earnings, and shards will be cleared.')) this.svc.resetGame();
  }

  resurrect(): void {
    const pct = Math.round((prestigeMultiplier(this.svc.resurrections() + 1) - 1) * 100);
    if (confirm(`Resurrect? Your structure resets to a single seed. Shards, cosmetics, boosts, and unlocked shapes/colors carry over — plus a permanent earnings & shard bonus (would become +${pct}%).`)) {
      this.svc.resurrectGame();
    }
  }
}
