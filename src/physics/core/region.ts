import type { Vec3 } from './vec3';

/**
 * Where a simulation sits in the world (shared by every mode; docs/plans/game-engine-blueprint.md 3.2).
 * The sim works in its own local length unit (Vectors: cm; Matrices: dimensionless): a cube of
 * ±halfSize around its own origin. `center` places that origin in world units; `worldPerUnit` is a
 * named visual scale (world units per local length unit, e.g. to make a 1 cm field big enough to walk
 * through). Solvers never see it. Not saved: the host places a sim, the sim does not store where.
 */
export interface Region {
  center: Vec3;
  /** Half the edge of the sim's cube, in the sim's local length unit. */
  halfSize: number;
  worldPerUnit: number;
}

export function toLocal(r: Readonly<Region>, world: Vec3): Vec3 {
  const s = r.worldPerUnit;
  return [(world[0] - r.center[0]) / s, (world[1] - r.center[1]) / s, (world[2] - r.center[2]) / s];
}

export function toWorld(r: Readonly<Region>, local: Vec3): Vec3 {
  const s = r.worldPerUnit;
  return [r.center[0] + local[0] * s, r.center[1] + local[1] * s, r.center[2] + local[2] * s];
}

/** Keep a local coordinate `margin` local units inside the region's cube. */
export function clampToRegion(r: Readonly<Region>, x: number, margin: number): number {
  return Math.max(-r.halfSize + margin, Math.min(r.halfSize - margin, x));
}
