/** Symmetric 3 × 3 tensors: components in turned axes, invariants, principal values. Contract: docs/contracts/milestone5-physics.md. */
import { addScaled, cross, dot, normalize, type Vec3 } from '../core/vec3';
import { det3, identity3, type Mat3, mul3, transpose3 } from '../matrices/mat3';

/** xx, yy, zz, yz, zx, xy. */
export type Sym3 = [number, number, number, number, number, number];

export const symToMat = ([xx, yy, zz, yz, zx, xy]: Sym3): Mat3 => [xx, xy, zx, xy, yy, yz, zx, yz, zz];

/** The symmetric part of A. */
export const matToSym = (A: Mat3): Sym3 => [A[0], A[4], A[8], (A[5] + A[7]) / 2, (A[2] + A[6]) / 2, (A[1] + A[3]) / 2];

/** S·n. */
export const apply = ([xx, yy, zz, yz, zx, xy]: Sym3, [x, y, z]: Vec3): Vec3 => [xx * x + xy * y + zx * z, xy * x + yy * y + yz * z, zx * x + yz * y + zz * z];

/** Components in axes whose unit vectors are the rows of R: S′ = R·S·Rᵀ. */
export const inAxes = (s: Sym3, R: Mat3): Sym3 => matToSym(mul3(mul3(R, symToMat(s)), transpose3(R)));

/** The way back: S = Rᵀ·S′·R. */
export const fromAxes = (s: Sym3, R: Mat3): Sym3 => inAxes(s, transpose3(R));

/** I₁ = tr S, I₂ = ½·((tr S)² − tr S²), I₃ = det S. */
export function invariants(s: Sym3): { I1: number; I2: number; I3: number } {
  const [xx, yy, zz, yz, zx, xy] = s;
  return { I1: xx + yy + zz, I2: xx * yy + yy * zz + zz * xx - yz * yz - zx * zx - xy * xy, I3: det3(symToMat(s)) };
}

export interface Principal {
  /** Eigenvalues, the largest first. */
  values: Vec3;
  /** Rows: the unit eigenvectors in the same order, right-handed. */
  axes: Mat3;
}

const PAIRS = [[0, 1], [0, 2], [1, 2]] as const;

/** Jacobi's method: turn away one off-diagonal element after the other. The axes are a product of rotations, so they are orthonormal also where values are equal. */
export function principal(s: Sym3): Principal {
  const size = Math.max(...s.map(Math.abs));
  const A = symToMat(size > 0 ? (s.map((x) => x / size) as Sym3) : s);
  const V = identity3(); // rows: axes
  for (let sweep = 0; sweep < 40; sweep++) {
    // converges quadratically: below ε² of the largest element the next sweep would change nothing
    if (Math.hypot(A[1], A[2], A[5]) < 1e-40) break;
    for (const [p, q] of PAIRS) {
      const apq = A[3 * p + q]!;
      if (apq === 0) continue;
      const theta = (A[4 * q]! - A[4 * p]!) / (2 * apq);
      const t = Math.abs(theta) > 1e150 ? 1 / (2 * theta) : (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const sn = t * c;
      A[4 * p] = A[4 * p]! - t * apq;
      A[4 * q] = A[4 * q]! + t * apq;
      A[3 * p + q] = A[3 * q + p] = 0;
      const r = 3 - p - q;
      const arp = A[3 * r + p]!;
      const arq = A[3 * r + q]!;
      A[3 * r + p] = A[3 * p + r] = c * arp - sn * arq;
      A[3 * r + q] = A[3 * q + r] = sn * arp + c * arq;
      for (let k = 0; k < 3; k++) {
        const vp = V[3 * p + k]!;
        const vq = V[3 * q + k]!;
        V[3 * p + k] = c * vp - sn * vq;
        V[3 * q + k] = sn * vp + c * vq;
      }
    }
  }
  const order = [0, 1, 2].sort((a, b) => A[4 * b]! - A[4 * a]!);
  // many small rotations add up their rounding: straighten the axes once, the third one from the other two (right-handed)
  const [p, q] = order.map((i) => V.slice(3 * i, 3 * i + 3) as Vec3) as [Vec3, Vec3];
  normalize(p, p);
  normalize(addScaled(q, p, -dot(p, q), q), q);
  const axes: Mat3 = [...p, ...q, ...cross(p, q)];
  return { values: order.map((i) => A[4 * i]! * (size > 0 ? size : 1)) as Vec3, axes };
}
