import { describe, expect, it } from 'vitest';
import { defaultBoostState, DEFAULT_COSMETICS } from './config';
import { Game } from './game';
import { applySave, loadFromStorage, SAVE_KEY, saveToStorage, serializeGame } from './persistence';

function playedGame(): Game {
  const g = new Game();
  g.flying.push({ id: 1, type: 'circle', color: 'blue', pos: { x: 100, y: 0 }, vel: { x: 0, y: 0 }, wobblePhase: 0, wobbleAmp: 0, expiresAt: null });
  g.pointerDown({ x: 100, y: 0 });
  g.pointerMove({ x: 30, y: 0 });
  g.pointerUp({ x: 30, y: 0 }, 0);
  return g;
}

describe('persistence', () => {
  it('round-trips earnings, connections and nodes', () => {
    const g = playedGame();
    const json = serializeGame(g);
    const g2 = new Game();
    expect(applySave(g2, json)).toBe(true);
    expect(g2.earnings).toBe(g.earnings);
    expect(g2.structure.size).toBe(2);
    expect(g2.structure.connectionCount).toBe(1);
    expect(g2.structure.worth).toBe(g.structure.worth);
    // ids keep advancing without collision
    const r = g2.structure.attach({ type: 'circle', color: 'green' }, g2.structure.seedId, { x: 0, y: 100 });
    expect(g2.structure.nodes.has(r.node.id)).toBe(true);
  });

  it('rejects garbage without touching the game', () => {
    const g = new Game();
    expect(applySave(g, 'not json')).toBe(false);
    expect(applySave(g, JSON.stringify({ version: 999 }))).toBe(false);
    expect(g.structure.size).toBe(1);
  });

  it('saves to and loads from a storage object', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const g = playedGame();
    saveToStorage(g, storage);
    expect(store.has(SAVE_KEY)).toBe(true);
    const g2 = new Game();
    expect(loadFromStorage(g2, storage)).toBe(true);
    expect(g2.earnings).toBe(g.earnings);
  });
});

describe('persistence v2', () => {
  it('round-trips shards, cosmetics and boosts', () => {
    const g = playedGame();
    g.shards = 250;
    g.ownedCosmetics.add('tether-aurora');
    g.equipped.tether = 'tether-aurora';
    g.boosts.overflowPocket = true;
    g.boosts.magneticPullLevel = 2;

    const json = serializeGame(g);
    const g2 = new Game();
    expect(applySave(g2, json)).toBe(true);
    expect(g2.shards).toBe(g.shards);
    expect(g2.ownedCosmetics.has('tether-aurora')).toBe(true);
    expect(g2.equipped.tether).toBe('tether-aurora');
    expect(g2.boosts.overflowPocket).toBe(true);
    expect(g2.boosts.magneticPullLevel).toBe(2);
  });

  it('loads a v1 save (no shards/cosmetics/boosts fields) with sensible defaults', () => {
    const v1Json = JSON.stringify({
      version: 1, earnings: 42, connectionCount: 1, seedId: 1, nextId: 3,
      nodes: [
        { id: 1, type: 'circle', color: 'red', pos: { x: 0, y: 0 }, connections: [2], value: 0 },
        { id: 2, type: 'circle', color: 'blue', pos: { x: 50, y: 0 }, connections: [1], value: 42 },
      ],
    });
    const g = new Game();
    expect(applySave(g, v1Json)).toBe(true);
    expect(g.earnings).toBe(42);
    expect(g.shards).toBe(0);
    expect(g.ownedCosmetics.size).toBe(0);
    expect(g.equipped).toEqual(DEFAULT_COSMETICS);
    expect(g.boosts).toEqual(defaultBoostState());
  });
});

describe('persistence v3', () => {
  it('round-trips resurrections and lifetimeConnectionCount', () => {
    const g = playedGame();
    g.resurrections = 2;
    g.lifetimeConnectionCount = 300;

    const json = serializeGame(g);
    const g2 = new Game();
    expect(applySave(g2, json)).toBe(true);
    expect(g2.resurrections).toBe(2);
    expect(g2.lifetimeConnectionCount).toBe(300);
  });

  it('migrates a v2 save (no resurrection fields) with resurrections=0 and lifetimeConnectionCount backfilled from connectionCount', () => {
    const v2Json = JSON.stringify({
      version: 2, earnings: 80, shards: 40, connectionCount: 12, seedId: 1, nextId: 3,
      nodes: [
        { id: 1, type: 'circle', color: 'red', pos: { x: 0, y: 0 }, connections: [2], value: 0 },
        { id: 2, type: 'circle', color: 'blue', pos: { x: 50, y: 0 }, connections: [1], value: 80 },
      ],
      ownedCosmetics: [], equipped: DEFAULT_COSMETICS, boosts: defaultBoostState(),
    });
    const g = new Game();
    expect(applySave(g, v2Json)).toBe(true);
    expect(g.resurrections).toBe(0);
    expect(g.lifetimeConnectionCount).toBe(12); // backfilled so already-unlocked shapes/colors aren't lost
  });

  it('fills in newly-added boost fields with safe defaults for a save serialized before they existed', () => {
    // Simulates a real save from before chestMagnet/starChanceLevel were added to BoostState:
    // the stored `boosts` object simply doesn't have those keys at all.
    const oldShapedBoosts = { overflowPocket: true, earlyBloomerType: null, quickDrawLevel: 2, magneticPullLevel: 0 };
    const v3Json = JSON.stringify({
      version: 3, earnings: 80, shards: 40, connectionCount: 12, seedId: 1, nextId: 3,
      nodes: [
        { id: 1, type: 'circle', color: 'red', pos: { x: 0, y: 0 }, connections: [2], value: 0 },
        { id: 2, type: 'circle', color: 'blue', pos: { x: 50, y: 0 }, connections: [1], value: 80 },
      ],
      ownedCosmetics: [], equipped: DEFAULT_COSMETICS, boosts: oldShapedBoosts,
      resurrections: 0, lifetimeConnectionCount: 12,
    });
    const g = new Game();
    expect(applySave(g, v3Json)).toBe(true);
    expect(g.boosts.chestMagnet).toBe(false);
    expect(g.boosts.starChanceLevel).toBe(0);
    expect(g.boosts.overflowPocket).toBe(true); // fields that WERE present still load correctly
    expect(g.boosts.quickDrawLevel).toBe(2);
  });
});
