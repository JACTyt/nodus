import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import {
  LucideGift, LucideLink2, LucideMagnet, LucidePackagePlus, LucideSparkles, LucideSprout, LucideStar, LucideX,
  LucideZap,
} from '@lucide/angular';
import {
  COSMETICS, PERMANENT_BOOSTS, PermanentBoostId, STACKABLE_BOOSTS, StackableBoostId, stackableBoostCost,
} from '../engine/config';
import { GameService } from './game.service';

const COSMETIC_BLURBS: Record<string, string> = {
  'tether-classic': 'The default connective look.',
  'tether-aurora': 'Tethers cycle through a shifting rainbow hue.',
  'tether-ember': 'Tethers pulse with a warm ember glow.',
  'glow-standard': 'The default glow intensity.',
  'glow-intense': 'Brighter, bolder glow on every shape.',
  'glow-prism': 'Glow cycles through the spectrum on every node.',
  'particle-spark': 'The default connection burst.',
  'particle-confetti': 'Multi-color confetti on every connection.',
  'particle-fireworks': 'Bigger bursts with trailing, falling sparks.',
};

const PERMANENT_BOOST_NAMES: Record<PermanentBoostId, string> = {
  overflowPocket: 'Overflow Pocket', earlyBloomer: 'Early Bloomer', chestMagnet: 'Chest Magnet',
};
const PERMANENT_BOOST_BLURBS: Record<PermanentBoostId, string> = {
  overflowPocket: '+20 max flying shapes on screen at once.',
  earlyBloomer: 'Your next locked shape unlocks 10 connections sooner.',
  chestMagnet: '+1 max chests drifting on screen at once.',
};

const STACKABLE_BOOST_NAMES: Record<StackableBoostId, string> = {
  quickDraw: 'Quick Draw', magneticPull: 'Magnetic Pull', starChance: 'Star Chance',
};
const STACKABLE_BOOST_BLURBS: Record<StackableBoostId, string> = {
  quickDraw: 'Shapes spawn faster with each level.',
  magneticPull: '+8 snap range with each level.',
  starChance: '+2% gold star spawn odds with each level.',
};

@Component({
  selector: 'nodus-shop',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LucideX, LucideLink2, LucideZap, LucideSparkles, LucidePackagePlus, LucideSprout, LucideMagnet, LucideGift, LucideStar,
  ],
  styles: [`
    .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; z-index: 20; padding: 24px; }
    .panel { background: #12172a; border: 1px solid rgba(230,233,242,.15); border-radius: 14px; padding: 24px 28px 28px; width: min(880px, 94vw); max-height: 86vh; overflow-y: auto; color: #e6e9f2; }

    .panel-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 20px; }
    h2 { margin: 0; font-size: 20px; letter-spacing: -.01em; }
    .balance { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; background: rgba(255,211,77,.12); border: 1px solid rgba(255,211,77,.4); color: #ffd34d; border-radius: 999px; padding: 3px 12px; font-size: 13px; font-variant-numeric: tabular-nums; }
    .close { background: none; border: none; color: rgba(230,233,242,.6); cursor: pointer; padding: 4px; border-radius: 6px; }
    .close:hover { color: #e6e9f2; background: rgba(230,233,242,.08); }

    section + section { margin-top: 26px; }
    h3 { display: flex; align-items: center; gap: 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .12em; opacity: .65; margin: 0 0 12px; }
    h3::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 8px var(--accent); }
    .cosmetics { --accent: #4aa8ff; }
    .permanent { --accent: #b06cff; }
    .stackable { --accent: #ffd34d; }

    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }

    .card { display: flex; flex-direction: column; gap: 10px; background: rgba(230,233,242,.03); border: 1px solid rgba(230,233,242,.1); border-radius: 10px; padding: 14px; transition: border-color .15s; }
    .card:hover { border-color: rgba(230,233,242,.22); }
    .card.equipped { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 0 16px -4px var(--accent); }

    .badge { width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); box-shadow: 0 0 10px -2px var(--accent); }

    .card-name { font-size: 14px; font-weight: 600; }
    .card-blurb { font-size: 12px; line-height: 1.4; opacity: .65; flex: 1; }
    .card-tag { font-size: 11px; opacity: .5; }

    .buy-btn { align-self: flex-start; background: color-mix(in srgb, var(--accent) 16%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); color: var(--accent); border-radius: 6px; padding: 5px 12px; font-size: 12px; cursor: pointer; white-space: nowrap; }
    .buy-btn:disabled { opacity: .35; cursor: default; }
    .buy-btn.owned { background: none; border-color: rgba(230,233,242,.2); color: rgba(230,233,242,.5); }

    .level-row { display: flex; justify-content: space-between; align-items: baseline; }
    .level-count { font-size: 11px; opacity: .6; font-variant-numeric: tabular-nums; }

    .charge-bar { position: relative; height: 6px; border-radius: 999px; }
    /* .charge-bar-input's actual appearance reset + thumb styling lives in the
       global stylesheet — Angular's emulated style encapsulation is unreliable
       for vendor-prefixed range-input pseudo-elements. */

    .cost-hint { font-size: 11px; opacity: .55; text-align: right; }
  `],
  template: `
    <div class="backdrop" (click)="close.emit()">
      <div class="panel themed-scroll" (click)="$event.stopPropagation()">
        <div class="panel-head">
          <div>
            <h2>Shop</h2>
            <div class="balance"><svg lucideSparkles [size]="13"></svg>{{ svc.shards() }} shards</div>
          </div>
          <button class="close" (click)="close.emit()"><svg lucideX [size]="20"></svg></button>
        </div>

        <section class="cosmetics">
          <h3>Cosmetics</h3>
          <div class="grid">
            @for (item of cosmetics(); track item.id) {
              <div class="card" [class.equipped]="item.equipped">
                <div class="badge">
                  @switch (item.slot) {
                    @case ('tether') { <svg lucideLink2 [size]="16"></svg> }
                    @case ('glow') { <svg lucideZap [size]="16"></svg> }
                    @case ('particle') { <svg lucideSparkles [size]="16"></svg> }
                  }
                </div>
                <div class="card-name">{{ item.label }}</div>
                <div class="card-blurb">{{ item.blurb }}</div>
                @if (item.equipped) {
                  <button class="buy-btn owned" disabled>Equipped</button>
                } @else {
                  <button class="buy-btn" [disabled]="!item.owned && svc.shards() < item.cost" (click)="buyCosmetic(item.id)">
                    {{ item.owned ? 'Equip' : item.cost + ' shards' }}
                  </button>
                }
              </div>
            }
          </div>
        </section>

        <section class="permanent">
          <h3>Permanent boosts</h3>
          <div class="grid">
            @for (item of permanentBoosts(); track item.id) {
              <div class="card">
                <div class="badge">
                  @switch (item.id) {
                    @case ('overflowPocket') { <svg lucidePackagePlus [size]="16"></svg> }
                    @case ('chestMagnet') { <svg lucideGift [size]="16"></svg> }
                    @default { <svg lucideSprout [size]="16"></svg> }
                  }
                </div>
                <div class="card-name">{{ item.name }}</div>
                <div class="card-blurb">{{ item.blurb }}</div>
                <button class="buy-btn" [class.owned]="item.owned" [disabled]="item.owned || svc.shards() < item.cost" (click)="buyPermanent(item.id)">
                  {{ item.owned ? 'Owned' : item.cost + ' shards' }}
                </button>
              </div>
            }
          </div>
        </section>

        <section class="stackable">
          <h3>Stackable boosts</h3>
          <div class="grid">
            @for (item of stackableBoosts(); track item.id) {
              <div class="card">
                <div class="badge">
                  @switch (item.id) {
                    @case ('quickDraw') { <svg lucideZap [size]="16"></svg> }
                    @case ('magneticPull') { <svg lucideMagnet [size]="16"></svg> }
                    @default { <svg lucideStar [size]="16"></svg> }
                  }
                </div>
                <div class="level-row">
                  <div class="card-name">{{ item.name }}</div>
                  <div class="level-count">{{ item.level }} / {{ item.maxLevel }}</div>
                </div>
                <div class="card-blurb">{{ item.blurb }}</div>
                <div class="charge-bar" [style.--pct]="(item.level / item.maxLevel * 100) + '%'">
                  <input class="charge-bar-input" type="range" min="0" [max]="item.maxLevel" [value]="item.level"
                    (input)="onSliderInput(item.id, item.level, $any($event.target).valueAsNumber)" />
                </div>
                <div class="cost-hint">{{ item.level >= item.maxLevel ? 'Maxed out' : 'next level: ' + item.cost + ' shards' }}</div>
              </div>
            }
          </div>
        </section>
      </div>
    </div>
  `,
})
export class ShopComponent {
  readonly svc = inject(GameService);
  readonly close = output<void>();

  readonly cosmetics = computed(() => {
    this.svc.equippedTick(); // re-evaluate on purchase
    return COSMETICS.map((c) => ({
      id: c.id, slot: c.slot, label: c.label, cost: c.cost, blurb: COSMETIC_BLURBS[c.id],
      owned: c.cost === 0 || this.svc.game.ownedCosmetics.has(c.id),
      equipped: this.svc.game.equipped[c.slot] === c.id,
    }));
  });

  private static readonly PERMANENT_OWNED_KEYS: Record<PermanentBoostId, 'overflowPocket' | 'chestMagnet' | null> = {
    overflowPocket: 'overflowPocket', chestMagnet: 'chestMagnet', earlyBloomer: null,
  };

  readonly permanentBoosts = computed(() => {
    this.svc.equippedTick();
    return (Object.keys(PERMANENT_BOOSTS) as PermanentBoostId[]).map((id) => {
      const key = ShopComponent.PERMANENT_OWNED_KEYS[id];
      return {
        id, name: PERMANENT_BOOST_NAMES[id], blurb: PERMANENT_BOOST_BLURBS[id], cost: PERMANENT_BOOSTS[id].cost,
        owned: key ? this.svc.game.boosts[key] : this.svc.game.boosts.earlyBloomerType !== null,
      };
    });
  });

  private static readonly STACKABLE_LEVEL_KEYS: Record<StackableBoostId, 'quickDrawLevel' | 'magneticPullLevel' | 'starChanceLevel'> = {
    quickDraw: 'quickDrawLevel', magneticPull: 'magneticPullLevel', starChance: 'starChanceLevel',
  };

  readonly stackableBoosts = computed(() => {
    this.svc.equippedTick();
    return (Object.keys(STACKABLE_BOOSTS) as StackableBoostId[]).map((id) => {
      const level = this.svc.game.boosts[ShopComponent.STACKABLE_LEVEL_KEYS[id]];
      return {
        id, name: STACKABLE_BOOST_NAMES[id], blurb: STACKABLE_BOOST_BLURBS[id],
        level, maxLevel: STACKABLE_BOOSTS[id].maxLevel, cost: stackableBoostCost(id, level),
      };
    });
  });

  buyCosmetic(id: string): void { this.svc.buyCosmetic(id); }
  buyPermanent(id: PermanentBoostId): void { this.svc.buyPermanentBoost(id); }
  buyStackable(id: StackableBoostId): void { this.svc.buyStackableBoost(id); }

  /** Dragging the slider forward buys levels one at a time up to the target; it can't sell levels back. */
  onSliderInput(id: StackableBoostId, currentLevel: number, targetLevel: number): void {
    for (let level = currentLevel; level < targetLevel; level++) {
      if (!this.svc.buyStackableBoost(id)) break;
    }
  }
}
