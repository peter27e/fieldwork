/**
 * 3 × 3 matrices, row-major: A[3·i + j] is row i, column j. They act on column vectors from the
 * left, so column j of A is the image A·eⱼ. Contract: docs/contracts/milestone2-physics.md.
 */
import type { Vec3 } from '../core/vec3';

export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const identity3 = (): Mat3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function fromColumns(a: Vec3, b: Vec3, c: Vec3): Mat3 {
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
}

export function column(A: Mat3, j: 0 | 1 | 2, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = A[j];
  out[1] = A[j + 3];
  out[2] = A[j + 6];
  return out;
}

/** A·B. out must be distinct from both factors. */
export function mul3(A: Mat3, B: Mat3, out: Mat3 = identity3()): Mat3 {
  for (let i = 0; i < 9; i += 3) {
    for (let j = 0; j < 3; j++) {
      out[i + j] = A[i] * B[j] + A[i + 1] * B[3 + j] + A[i + 2] * B[6 + j];
    }
  }
  return out;
}

/** A·x. Safe when out aliases x. */
export function mulVec3(A: Mat3, x: Vec3, out: Vec3 = [0, 0, 0]): Vec3 {
  const x0 = x[0];
  const x1 = x[1];
  const x2 = x[2];
  out[0] = A[0] * x0 + A[1] * x1 + A[2] * x2;
  out[1] = A[3] * x0 + A[4] * x1 + A[5] * x2;
  out[2] = A[6] * x0 + A[7] * x1 + A[8] * x2;
  return out;
}

/** Aᵀ. Safe when out aliases A. */
export function transpose3(A: Mat3, out: Mat3 = identity3()): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = A;
  out[0] = a;
  out[1] = d;
  out[2] = g;
  out[3] = b;
  out[4] = e;
  out[5] = h;
  out[6] = c;
  out[7] = f;
  out[8] = i;
  return out;
}

export function add3(A: Mat3, B: Mat3, out: Mat3 = identity3()): Mat3 {
  for (let i = 0; i < 9; i++) out[i] = A[i] + B[i];
  return out;
}

export function scale3(A: Mat3, s: number, out: Mat3 = identity3()): Mat3 {
  for (let i = 0; i < 9; i++) out[i] = s * A[i];
  return out;
}

export function trace3(A: Mat3): number {
  return A[0] + A[4] + A[8];
}

/** a·(e·i − f·h) − b·(d·i − f·g) + c·(d·h − e·g) */
export function det3(A: Mat3): number {
  const [a, b, c, d, e, f, g, h, i] = A;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

/** √(Σ aᵢⱼ²), without overflow or underflow. */
export function frobenius3(A: Mat3): number {
  return Math.hypot(...A);
}

/** Coefficients of det(λ·I − A) = λ³ − c₂·λ² + c₁·λ − c₀: c₂ = tr A, c₁ = sum of principal 2 × 2 minors, c₀ = det A. */
export function charPoly3(A: Mat3): { c2: number; c1: number; c0: number } {
  const [a, b, c, d, e, f, g, h, i] = A;
  return { c2: trace3(A), c1: a * e - b * d + (a * i - c * g) + (e * i - f * h), c0: det3(A) };
}

/**
 * Check before a typed matrix reaches the solvers: eigen3's QR iteration cannot converge on NaN or
 * ±Infinity and throws, which would stop the game. Returns a short message for the player, or null
 * when every entry is a finite number. The mode refuses the input and shows the message.
 */
export function mat3InputProblem(A: readonly number[]): string | null {
  if (A.length !== 9) return 'A 3 × 3 matrix needs exactly 9 numbers.';
  for (let k = 0; k < 9; k++) {
    if (!Number.isFinite(A[k])) {
      const row = Math.floor(k / 3) + 1;
      const col = (k % 3) + 1;
      return `Row ${row}, column ${col} is not a finite number; the matrix was not changed.`;
    }
  }
  return null;
}
