/**
 * Signed volume of a closed triangle mesh: the independent measurement behind "det A is the signed
 * volume of the transformed unit cube". Contract: docs/contracts/milestone2-physics.md.
 */
import { cross, dot, type Vec3 } from './vec3';

type Triangle = [number, number, number];

/** Unit cube [0, 1]³: 8 vertices, 12 triangles, counter-clockwise seen from outside (normals point out). */
export function unitCubeMesh(): { positions: Vec3[]; triangles: Triangle[] } {
  // Bottom ring (z = 0) is vertices 0–3, top ring (z = 1) is 4–7, both counter-clockwise seen from +z.
  const positions: Vec3[] = [0, 1].flatMap((z): Vec3[] => [
    [0, 0, z],
    [1, 0, z],
    [1, 1, z],
    [0, 1, z],
  ]);
  const triangles: Triangle[] = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    triangles.push([i, j, j + 4], [i, j + 4, i + 4]);
  }
  return { positions, triangles };
}

/** Divergence theorem: V = (1/6)·Σ p₀·(p₁ × p₂) over the triangles. Positive for outward winding;
 *  a map with det < 0 turns the winding inside out, so the result is negative. */
export function signedVolume(positions: Vec3[], triangles: Triangle[]): number {
  const c: Vec3 = [0, 0, 0];
  let sum = 0;
  for (const [a, b, d] of triangles) {
    sum += dot(positions[a], cross(positions[b], positions[d], c));
  }
  return sum / 6;
}
