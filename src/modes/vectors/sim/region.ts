import type { Vec3 } from '../../../physics/core/vec3';

/**
 * Where a simulation sits in the world. The sim works in local cm: a cube of ±halfSize around its own
 * origin. `center` places that origin in world units; `worldPerCm` is a named visual scale (world units
 * per physical cm, e.g. to make a 1 cm field big enough to walk through). Solvers never see it.
 */
export interface Region {
  center: Vec3;
  /** Half the edge of the sim's cube, in cm. */
  halfSize: number;
  worldPerCm: number;
}

/** The sandbox: a 24 cm cube at the world origin, 1 world unit = 1 cm. */
export const SANDBOX_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 12, worldPerCm: 1 };

export function toLocal(r: Region, world: Vec3): Vec3 {
  return [(world[0] - r.center[0]) / r.worldPerCm, (world[1] - r.center[1]) / r.worldPerCm, (world[2] - r.center[2]) / r.worldPerCm];
}

export function toWorld(r: Region, local: Vec3): Vec3 {
  return [r.center[0] + local[0] * r.worldPerCm, r.center[1] + local[1] * r.worldPerCm, r.center[2] + local[2] * r.worldPerCm];
}

/** Keep a local coordinate 0.2 cm inside the region's cube. */
export function clampToRegion(r: Region, x: number): number {
  return Math.max(-r.halfSize + 0.2, Math.min(r.halfSize - 0.2, x));
}
