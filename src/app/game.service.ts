import { Injectable, computed, signal } from '@angular/core';
import { Camera } from '../engine/camera';
import {
  nextUnlockEvent, PermanentBoostId, prestigeMultiplier as calcPrestigeMultiplier, RESURRECT_THRESHOLD,
  StackableBoostId, ThemeName,
} from '../engine/config';
import { Game } from '../engine/game';
import { SAVE_KEY, loadFromStorage, saveToStorage } from '../engine/persistence';
import { ShapeColor, ShapeType } from '../engine/types';

const THEME_KEY = 'nodus-theme';

@Injectable({ providedIn: 'root' })
export class GameService {
  readonly game = new Game();
  readonly camera = new Camera();
  readonly earnings = signal(0);
  readonly worth = signal(0);
  readonly connections = signal(0);
  readonly shards = signal(0);
  readonly resurrections = signal(0);
  readonly lifetimeConnections = signal(0);
  readonly toasts = signal<string[]>([]);
  readonly theme = signal<ThemeName>(this.loadTheme());
  readonly linkModeActive = signal(false);
  readonly seedCustomizerOpen = signal(false);
  readonly equippedTick = signal(0); // bumped on every purchase/customization so components re-read game state

  // Driven by lifetimeConnections (not the current structure's connections) so
  // this stays accurate across a resurrection — unlocks persist even though the
  // structure itself resets, so there's nothing new to show right after one.
  readonly nextUnlock = computed(() => nextUnlockEvent(this.lifetimeConnections()));
  readonly canResurrect = computed(() => this.connections() >= RESURRECT_THRESHOLD);
  readonly prestigeMultiplier = computed(() => calcPrestigeMultiplier(this.resurrections()));

  constructor() {
    this.game.on((e) => {
      if (e.kind === 'stats') {
        this.earnings.set(e.earnings);
        this.worth.set(e.worth);
        this.connections.set(e.connections);
        this.shards.set(e.shards);
        this.resurrections.set(e.resurrections);
        this.lifetimeConnections.set(e.lifetimeConnectionCount);
      } else if (e.kind === 'unlocked' && e.type !== 'circle') {
        const msg = `${e.type[0].toUpperCase()}${e.type.slice(1)} unlocked!`;
        this.toasts.update((t) => [...t, msg]);
        setTimeout(() => this.toasts.update((t) => t.filter((m) => m !== msg)), 3000);
      } else if (e.kind === 'colorUnlocked') {
        const msg = `${e.color[0].toUpperCase()}${e.color.slice(1)} unlocked!`;
        this.toasts.update((t) => [...t, msg]);
        setTimeout(() => this.toasts.update((t) => t.filter((m) => m !== msg)), 3000);
      } else if (e.kind === 'purchased') {
        this.toasts.update((t) => [...t, e.label]);
        setTimeout(() => this.toasts.update((t) => t.filter((m) => m !== e.label)), 3000);
      } else if (e.kind === 'chestOpened') {
        const msg = `Chest opened: +${e.reward} shards`;
        this.toasts.update((t) => [...t, msg]);
        setTimeout(() => this.toasts.update((t) => t.filter((m) => m !== msg)), 3000);
      }
    });

    if (typeof localStorage !== 'undefined') {
      if (loadFromStorage(this.game, localStorage)) {
        this.earnings.set(this.game.earnings);
        this.worth.set(this.game.structure.worth);
        this.connections.set(this.game.structure.connectionCount);
        this.shards.set(this.game.shards);
        this.resurrections.set(this.game.resurrections);
        this.lifetimeConnections.set(this.game.lifetimeConnectionCount);
      }
      setInterval(() => saveToStorage(this.game, localStorage), 5000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') saveToStorage(this.game, localStorage);
      });
    }
  }

  private loadTheme(): ThemeName {
    if (typeof localStorage === 'undefined') return 'dark';
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  }

  setTheme(t: ThemeName): void {
    this.theme.set(t);
    if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_KEY, t);
  }

  toggleLinkMode(): void {
    const next = !this.linkModeActive();
    this.game.setLinkMode(next);
    this.linkModeActive.set(next);
  }

  openSeedCustomizer(): void { this.seedCustomizerOpen.set(true); }
  closeSeedCustomizer(): void { this.seedCustomizerOpen.set(false); }

  simplifyStructure(): void { this.game.simplifyStructure(); }

  customizeSeed(type: ShapeType, color: ShapeColor): boolean {
    const ok = this.game.customizeSeed(type, color);
    if (ok) this.equippedTick.update((n) => n + 1);
    return ok;
  }

  buyCosmetic(id: string): boolean {
    const ok = this.game.buyCosmetic(id);
    if (ok) this.equippedTick.update((n) => n + 1);
    return ok;
  }

  buyPermanentBoost(id: PermanentBoostId): boolean {
    const ok = this.game.buyPermanentBoost(id);
    if (ok) this.equippedTick.update((n) => n + 1);
    return ok;
  }

  buyStackableBoost(id: StackableBoostId): boolean {
    const ok = this.game.buyStackableBoost(id);
    if (ok) this.equippedTick.update((n) => n + 1);
    return ok;
  }

  resurrectGame(): void {
    this.game.resurrect();
    if (typeof localStorage !== 'undefined') saveToStorage(this.game, localStorage);
  }

  resetGame(): void {
    this.game.reset();
    this.equippedTick.update((n) => n + 1);
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SAVE_KEY);
  }
}
