/** A slice of the quintic Calabi–Yau space: the surface z₁⁵ + z₂⁵ = 1 in four dimensions, in 25 pieces (docs/contracts/milestone6-physics.md). */
import type { Vec3 } from '../core/vec3';

/** [Re z₁, Im z₁, Re z₂, Im z₂] */
export type Vec4 = [number, number, number, number];

/** (a + ib)^(2/5) for a ≥ 0, turned by k fifths of a circle. */
function root(a: number, b: number, k: number): [number, number] {
  const r = Math.hypot(a, b) ** 0.4;
  const angle = 0.4 * Math.atan2(b, a) + (2 * Math.PI * k) / 5;
  return [r * Math.cos(angle), r * Math.sin(angle)];
}

export function quinticPoint(x: number, y: number, k1: number, k2: number): Vec4 {
  const [ch, sh] = [Math.cosh(x), Math.sinh(x)];
  // as a sine it is exactly 0 at the edge y = π/2, where five pieces meet
  const [cos, sin] = [Math.sin(Math.PI / 2 - y), Math.sin(y)];
  // cosh ζ = ch·cos y + i·sh·sin y and −i·sinh ζ = ch·sin y − i·sh·cos y: neither leaves the right half plane, so the roots have no jump
  return [...root(ch * cos, sh * sin, k1), ...root(ch * sin, -sh * cos, k2)];
}

export function quinticError([a, b, c, d]: Vec4): number {
  const fifth = (x: number, y: number): [number, number] => {
    const [u, v] = [x * x - y * y, 2 * x * y];
    const [p, q] = [u * u - v * v, 2 * u * v];
    return [p * x - q * y, p * y + q * x];
  };
  const [p, q] = [fifth(a, b), fifth(c, d)];
  return Math.hypot(p[0] + q[0] - 1, p[1] + q[1]);
}

export const shadow = (z: Vec4, alpha: number): Vec3 => [z[0], z[2], Math.cos(alpha) * z[1] + Math.sin(alpha) * z[3]];
