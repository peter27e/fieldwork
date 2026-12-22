/**
 * What lies under a ray in Matrices mode, in the sim's local units. Worked out on the images of the
 * objects' own points, so it also works when the map flattens space (no inverse of it is needed, which
 * Three's raycaster would have to take).
 */
import * as THREE from 'three/webgpu';
import type { Vec3 } from '../../physics/core/vec3';
import { unitCubeMesh } from '../../physics/core/mesh';
import { column, mulVec3, type Mat3 } from '../../physics/matrices/mat3';
import type { MObject } from './sim/model';

export type MPick =
  /** The tip of the arrow A·eⱼ. */
  | { kind: 'basis'; j: 0 | 1 | 2; point: THREE.Vector3 }
  /** `image`: the object where the map has put it; `source`: the outline where it was placed. */
  | { kind: 'object'; id: string; part: 'image' | 'source'; point: THREE.Vector3 };

export interface PickScene {
  objects: readonly MObject[];
  /** The map as currently shown. */
  D: Mat3;
  /** The matrix whose columns the basis arrows show. */
  columns: Mat3;
  /** The outlines of the originals are shown. */
  ghosts: boolean;
}

/** Grab radius of a tip at distance t from the eye: its drawn size up close, about 0.7° farther away. */
export const handleRadius = (t: number): number => Math.max(0.14, 0.012 * t);
/** Half-width of a vector's shaft for picking, relative to the tip's grab radius. */
const SHAFT = 0.5;

interface Shape {
  positions: Vec3[];
  triangles: [number, number, number][];
}

/** Unit cube centred on the origin. */
const CUBE: Shape = (() => {
  const m = unitCubeMesh();
  return { positions: m.positions.map(([x, y, z]): Vec3 => [x - 0.5, y - 0.5, z - 0.5]), triangles: m.triangles };
})();

/** Unit sphere as 16 × 8 patches: within 2 % of the round one, fine for a pointer. */
const BALL: Shape = (() => {
  const nu = 16;
  const nv = 8;
  const positions: Vec3[] = [];
  const triangles: [number, number, number][] = [];
  for (let j = 0; j <= nv; j++) {
    const b = (Math.PI * j) / nv;
    for (let i = 0; i <= nu; i++) {
      const a = (2 * Math.PI * i) / nu;
      positions.push([Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]);
    }
  }
  const at = (i: number, j: number): number => j * (nu + 1) + i;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) triangles.push([at(i, j), at(i + 1, j), at(i, j + 1)], [at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
  }
  return { positions, triangles };
})();

const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const v3 = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);

/** Distance along the ray to the image under D of a body, or null. */
function bodyHit(ray: THREE.Ray, shape: Shape, center: Vec3, size: number, D: Mat3): THREE.Vector3 | null {
  const pts = shape.positions.map((p) => v3(mulVec3(D, [center[0] + size * p[0], center[1] + size * p[1], center[2] + size * p[2]])));
  const hit = new THREE.Vector3();
  let best: THREE.Vector3 | null = null;
  for (const [a, b, c] of shape.triangles) {
    if (!ray.intersectTriangle(pts[a]!, pts[b]!, pts[c]!, false, hit)) continue;
    if (!best || hit.distanceToSquared(ray.origin) < best.distanceToSquared(ray.origin)) best = hit.clone();
  }
  return best;
}

function tipHit(ray: THREE.Ray, tip: THREE.Vector3): boolean {
  const t = tip.clone().sub(ray.origin).dot(ray.direction);
  return t > 0 && ray.distanceToPoint(tip) <= handleRadius(t);
}

/** Tips come first (they are small and often lie inside a body), then the nearest body or shaft. */
export function pick(ray: THREE.Ray, s: PickScene): MPick | null {
  const candidates: MPick[] = [];
  for (const j of [0, 1, 2] as const) {
    const tip = v3(column(s.columns, j));
    if (tipHit(ray, tip)) candidates.push({ kind: 'basis', j, point: tip });
  }
  const parts: { part: 'image' | 'source'; D: Mat3 }[] = [{ part: 'image', D: s.D }];
  if (s.ghosts) parts.push({ part: 'source', D: IDENTITY });
  for (const o of s.objects) {
    if (o.kind !== 'vector') continue;
    for (const { part, D } of parts) {
      const tip = v3(mulVec3(D, o.v));
      if (tipHit(ray, tip)) candidates.push({ kind: 'object', id: o.id, part, point: tip });
    }
  }
  const nearest = (list: MPick[]): MPick | null =>
    list.reduce<MPick | null>((a, b) => (!a || b.point.distanceToSquared(ray.origin) < a.point.distanceToSquared(ray.origin) ? b : a), null);
  const tip = nearest(candidates);
  if (tip) return tip;

  const bodies: MPick[] = [];
  const origin = new THREE.Vector3();
  for (const o of s.objects) {
    for (const { part, D } of parts) {
      let point: THREE.Vector3 | null = null;
      if (o.kind === 'cube') point = bodyHit(ray, CUBE, o.center, o.size, D);
      else if (o.kind === 'sphere' || o.kind === 'cloud') point = bodyHit(ray, BALL, o.center, o.radius, D);
      else {
        const on = new THREE.Vector3();
        const along = new THREE.Vector3();
        const d2 = ray.distanceSqToSegment(origin, v3(mulVec3(D, o.v)), along, on);
        if (d2 <= (SHAFT * handleRadius(along.distanceTo(ray.origin))) ** 2) point = on;
      }
      if (point) bodies.push({ kind: 'object', id: o.id, part, point });
    }
  }
  return nearest(bodies);
}
