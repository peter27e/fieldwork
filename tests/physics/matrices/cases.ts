/**
 * Shared test matrices for the Matrices physics tests (docs/contracts/milestone2-physics.md).
 * Written independently of the solvers: every special case has a known closed-form answer.
 */
import { expect } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { add3, identity3, type Mat3, scale3, transpose3 } from '../../../src/physics/matrices/mat3';

/** Unit roundoff u = 2⁻⁵³ (half of Number.EPSILON). */
export const U = 2 ** -53;

export const I = identity3();
export const zero: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
export const diag = (x: number, y: number, z: number): Mat3 => [x, 0, 0, 0, y, 0, 0, 0, z];
export const fro = (M: Mat3 | number[]): number => Math.hypot(...M);
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** det = −3, tr = 16, c₁ = −12. */
export const A: Mat3 = [1, 2, 3, 4, 5, 6, 7, 8, 10];
/** Shear: λ = 1 three times, two independent eigenvectors. */
export const shear: Mat3 = [1, 2, 0, 0, 1, 0, 0, 0, 1];
/** Single 3 × 3 Jordan block: λ = 1 three times, one eigenvector. */
export const jordan: Mat3 = [1, 2, 0, 0, 1, 3, 0, 0, 1];
/** jordan − I is nilpotent: (jordan − I)³ = 0. */
export const nil = add3(jordan, scale3(I, -1));
/** Generator of the rotation about (1, 2, 3): skew·x = (1, 2, 3) × x. */
export const skew: Mat3 = [0, -3, 2, 3, 0, -1, -2, 1, 0];
/** Block upper triangular: λ = −1 and the block [[−2, −4], [1, −2]] with λ = −2 ± 2i. */
export const spiral: Mat3 = [-2, -4, 2, 1, -2, 5, 0, 0, -1];
/** Companion matrix of (λ − 1)³, dense and defective: λ = 1 three times, one eigenvector. */
export const denseJordan: Mat3 = [0, 1, 0, 0, 0, 1, 1, -3, 3];
/** Rank one (u·vᵀ with u = (1, 2, −3), v = (1, −2, 3)): λ = tr = −12, 0, 0; two null vectors. */
export const rankOne: Mat3 = [1, -2, 3, 2, -4, 6, -3, 6, -9];

export const cases: Mat3[] = [
  zero,
  I,
  A,
  shear,
  jordan,
  nil,
  skew,
  spiral,
  denseJordan,
  rankOne,
  diag(1, -4, 2),
  diag(2, 2, 0),
  diag(1, 1e-9, -1e-22),
  transpose3(jordan),
];
// Reproducible nonsymmetric inputs with entries in [−1, 1) (linear congruential generator).
let seed = 47;
for (let i = 0; i < 256; i++) {
  cases.push(
    I.map(() => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31 - 1) as Mat3,
  );
}

export function near(actual: number, expected: number, tol: number, what = 'value'): void {
  const err = Math.abs(actual - expected);
  expect(err <= tol, `${what}: ${actual} vs ${expected}, |error| ${err} > bound ${tol}`).toBe(true);
}

/** Euclidean distance of two flat arrays (Frobenius norm for matrices) within tol. */
export function close(a: readonly number[], b: readonly number[], tol: number, what = 'value'): void {
  near(Math.hypot(...a.map((x, i) => x - b[i])), 0, tol, what);
}
