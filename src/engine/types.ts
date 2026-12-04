export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export interface Transform {
  p: Vec3; // position
  q: Quat; // rotation quaternion
  s: number; // uniform scale
}

export type ShapeKind = 'cube' | 'sphere' | 'cylinder';

interface ItemBase {
  id: string;
  color: string;
  transform: Transform;
}

/** A freehand stroke. Points are local (relative to transform), flat xyz. */
export interface StrokeItem extends ItemBase {
  kind: 'stroke';
  width: number; // tube radius in world units
  points: number[];
}

export interface ShapeItem extends ItemBase {
  kind: 'shape';
  shape: ShapeKind;
  /** Size along x/y/z before uniform transform scale. */
  size: Vec3;
}

export type Item = StrokeItem | ShapeItem;

export type Tool = 'draw' | 'erase' | 'select' | 'shape';
export type ViewMode = '2d' | '3d';

export const IDENTITY: Transform = { p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 };

let counter = 0;
export function uid(): string {
  counter = (counter + 1) % 1e6;
  return Date.now().toString(36) + '-' + counter.toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}
