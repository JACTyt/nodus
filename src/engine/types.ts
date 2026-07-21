export type ShapeType = 'circle' | 'square' | 'triangle' | 'pentagon' | 'hexagon' | 'star';
export type ShapeColor = 'red' | 'blue' | 'green' | 'purple' | 'gold';

export interface Vec2 { x: number; y: number; }
export interface Rect { x: number; y: number; w: number; h: number; }

export interface ShapeLike { type: ShapeType; color: ShapeColor; }

/** Shared by anything that drifts and wobbles across the canvas (flying shapes, chests). */
export interface Driftable {
  pos: Vec2;
  vel: Vec2;
  wobblePhase: number;
  wobbleAmp: number;
}

export interface FlyingShape extends ShapeLike, Driftable {
  id: number;
  expiresAt: number | null; // ms timestamp; stars only
}

/** What satisfies a chest (sacrifice N matching structure nodes) or an enemy (feed N matching flying shapes). */
export type MatchRequirement =
  | { kind: 'type'; value: ShapeType }
  | { kind: 'color'; value: ShapeColor };

export type ChestSize = 'small' | 'medium' | 'large';

export interface Chest extends Driftable {
  id: number;
  size: ChestSize;
  requirement: MatchRequirement;
  feedCount: number; // how many matching shapes must be sacrificed together to open it
  reward: number;    // shards awarded when opened
}

export interface StructureNode extends ShapeLike {
  id: number;
  pos: Vec2;
  connections: number[]; // ids of connected nodes
  value: number;         // payout earned when attached (seed: 0)
}

/** A drifting danger zone: any structure node that touches its core is stolen
 * instantly — no countdown, no warning. Never targets the seed, and never a
 * node whose removal would orphan any other node (it only ever takes exactly
 * the one node it touches). Eats up to `eatTarget` nodes (rolled once at
 * spawn) one at a time, hunting again after each, then collapses — as it also
 * does if its own lifetime runs out untriggered. */
export interface Wormhole extends Driftable {
  id: number;
  spawnedAt: number;
  eatTarget: number;
  eatenCount: number;
}

/** Drifts toward the structure's nearest safely-stealable non-seed node (never
 * one whose removal would orphan any other node). Feed it matching flying
 * shapes to repel it (reward on success); if it reaches the structure first,
 * it steals exactly the node it touches and keeps hunting until it reaches
 * `eatTarget` (rolled once at spawn, one node at a time), then flees. */
export interface Enemy extends Driftable {
  id: number;
  requirement: MatchRequirement;
  feedsReceived: number;
  expiresAt: number;
  hex: string; // varies per spawn so repeat encounters don't all look identical
  eatTarget: number;
  eatenCount: number;
}
