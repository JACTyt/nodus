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

export type ChestRequirement =
  | { kind: 'type'; value: ShapeType }
  | { kind: 'color'; value: ShapeColor };

export type ChestSize = 'small' | 'medium' | 'large';

export interface Chest extends Driftable {
  id: number;
  size: ChestSize;
  requirement: ChestRequirement;
  feedCount: number; // how many matching shapes must be sacrificed together to open it
  reward: number;    // shards awarded when opened
}

export interface StructureNode extends ShapeLike {
  id: number;
  pos: Vec2;
  connections: number[]; // ids of connected nodes
  value: number;         // payout earned when attached (seed: 0)
}
