import { BoostState, CosmeticSlot, DEFAULT_COSMETICS, defaultBoostState } from './config';
import { Game } from './game';
import { Structure } from './structure';
import { StructureNode } from './types';

export const SAVE_KEY = 'nodus-save-v1';

interface SaveDataV1 {
  version: 1;
  earnings: number;
  connectionCount: number;
  seedId: number;
  nextId: number;
  nodes: StructureNode[];
}

interface SaveDataV2 {
  version: 2;
  earnings: number;
  shards: number;
  connectionCount: number;
  seedId: number;
  nextId: number;
  nodes: StructureNode[];
  ownedCosmetics: string[];
  equipped: Record<CosmeticSlot, string>;
  boosts: BoostState;
}

interface SaveDataV3 {
  version: 3;
  earnings: number;
  shards: number;
  connectionCount: number;
  seedId: number;
  nextId: number;
  nodes: StructureNode[];
  ownedCosmetics: string[];
  equipped: Record<CosmeticSlot, string>;
  boosts: BoostState;
  resurrections: number;
  lifetimeConnectionCount: number;
}

type SaveData = SaveDataV1 | SaveDataV2 | SaveDataV3;

export function serializeGame(game: Game): string {
  const data: SaveDataV3 = {
    version: 3,
    earnings: game.earnings,
    shards: game.shards,
    connectionCount: game.structure.connectionCount,
    seedId: game.structure.seedId,
    nextId: game.structure.nextIdValue,
    nodes: [...game.structure.nodes.values()].map((n) => ({ ...n, pos: { ...n.pos }, connections: [...n.connections] })),
    ownedCosmetics: [...game.ownedCosmetics],
    equipped: { ...game.equipped },
    boosts: { ...game.boosts },
    resurrections: game.resurrections,
    lifetimeConnectionCount: game.lifetimeConnectionCount,
  };
  return JSON.stringify(data);
}

export function applySave(game: Game, json: string): boolean {
  let data: SaveData;
  try {
    data = JSON.parse(json);
  } catch {
    return false;
  }
  if (!data || (data.version !== 1 && data.version !== 2 && data.version !== 3) || !Array.isArray(data.nodes) || typeof data.earnings !== 'number') return false;

  game.structure = Structure.restore({
    nodes: data.nodes, seedId: data.seedId, nextId: data.nextId, connectionCount: data.connectionCount,
  });
  game.earnings = data.earnings;

  if (data.version === 2 || data.version === 3) {
    game.shards = data.shards;
    game.ownedCosmetics = new Set(data.ownedCosmetics);
    game.equipped = { ...data.equipped };
    // Spread onto defaultBoostState() first so any boost field added after this
    // save was written (e.g. chestMagnet, starChanceLevel) gets a safe default
    // instead of `undefined`, which would otherwise poison arithmetic like
    // `starChanceLevel * STAR_CHANCE_BONUS_PER_LEVEL` into NaN.
    game.boosts = { ...defaultBoostState(), ...data.boosts };
  } else {
    game.shards = 0;
    game.ownedCosmetics = new Set();
    game.equipped = { ...DEFAULT_COSMETICS };
    game.boosts = defaultBoostState();
  }

  if (data.version === 3) {
    game.resurrections = data.resurrections;
    game.lifetimeConnectionCount = data.lifetimeConnectionCount;
  } else {
    game.resurrections = 0;
    game.lifetimeConnectionCount = data.connectionCount; // backfill so already-unlocked shapes/colors aren't lost
  }
  return true;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function saveToStorage(game: Game, storage: StorageLike): void {
  storage.setItem(SAVE_KEY, serializeGame(game));
}

export function loadFromStorage(game: Game, storage: StorageLike): boolean {
  const json = storage.getItem(SAVE_KEY);
  return json !== null && applySave(game, json);
}
