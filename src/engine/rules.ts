import { BASE_VALUE, HUB_BONUS_PER_CONNECTION, HUB_MULTIPLIER_CAP, PERFECT_MULTIPLIER } from './config';
import { ShapeLike } from './types';

export function canConnect(a: ShapeLike, b: ShapeLike): boolean {
  if (a.type === 'star' || b.type === 'star') return true; // stars burst against anything, no match required
  return a.type === b.type || a.color === b.color;
}

export function isPerfectMatch(a: ShapeLike, b: ShapeLike): boolean {
  return a.type === b.type && a.color === b.color;
}

export function hubMultiplier(existingConnections: number): number {
  return Math.min(HUB_MULTIPLIER_CAP, 1 + HUB_BONUS_PER_CONNECTION * Math.max(0, existingConnections - 1));
}

export function connectionPayout(shape: ShapeLike, target: ShapeLike, targetExistingConnections: number): number {
  const match = isPerfectMatch(shape, target) ? PERFECT_MULTIPLIER : 1.0;
  return Math.round(BASE_VALUE[shape.type] * match * hubMultiplier(targetExistingConnections));
}
