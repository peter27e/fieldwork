/**
 * Matrix exponential e^(A·t) and the flow ẋ = A·x. Contract: docs/contracts/milestone2-physics.md.
 */
import type { Vec3 } from '../core/vec3';
import { eigen3 } from './eigen';
import { add3, identity3, type Mat3, mul3, mulVec3, scale3 } from './mat3';

// [13/13] Padé coefficients and the float64 scaling threshold θ₁₃ (Higham 2005, table 2.3).
const PADE = [
  64764752532480000, 32382376266240000, 7771770303897600, 1187353796428800, 129060195264000,
  10559470521600, 670442572800, 33522128640, 1323241920, 40840800, 960960, 16380, 182, 1,
];
const THETA13 = 5.371920351148152;

/** Solves D·X = N in place (N becomes X) by Gaussian elimination with partial pivoting. */
function solve(D: Mat3, N: Mat3): Mat3 {
  for (let k = 0; k < 3; k++) {
    let p = k;
    for (let i = k + 1; i < 3; i++) {
      if (Math.abs(D[3 * i + k]) > Math.abs(D[3 * p + k])) p = i;
    }
    if (p !== k) {
      for (const M of [D, N]) {
        for (let j = 0; j < 3; j++) {
          const t = M[3 * k + j];
          M[3 * k + j] = M[3 * p + j];
          M[3 * p + j] = t;
        }
      }
    }
    for (let i = k + 1; i < 3; i++) {
      const f = D[3 * i + k] / D[3 * k + k];
      for (let j = k + 1; j < 3; j++) D[3 * i + j] -= f * D[3 * k + j];
      for (let j = 0; j < 3; j++) N[3 * i + j] -= f * N[3 * k + j];
    }
  }
  for (let i = 2; i >= 0; i--) {
    for (let j = 0; j < 3; j++) {
      for (let k = i + 1; k < 3; k++) N[3 * i + j] -= D[3 * i + k] * N[3 * k + j];
      N[3 * i + j] /= D[3 * i + i];
    }
  }
  return N;
}

/** e^(A·t), scaling and squaring with the [13/13] Padé approximant (Higham 2005), valid for every
 *  real A (defective, rotations, large ‖A·t‖). t may be negative: e^(−A·t) is the inverse of e^(A·t). */
export function expm3(A: Mat3, t: number, out: Mat3 = identity3()): Mat3 {
  if (t === 0) {
    for (let i = 0; i < 9; i++) out[i] = i % 4 === 0 ? 1 : 0;
    return out;
  }
  const M = scale3(A, t);
  let norm1 = 0;
  for (let j = 0; j < 3; j++) {
    norm1 = Math.max(norm1, Math.abs(M[j]) + Math.abs(M[j + 3]) + Math.abs(M[j + 6]));
  }
  const s = Math.max(0, Math.ceil(Math.log2(norm1 / THETA13)));
  if (!Number.isFinite(s)) throw new RangeError('expm3: argument exceeds the finite range');
  scale3(M, 2 ** -s, M);
  const M2 = mul3(M, M);
  const M4 = mul3(M2, M2);
  const M6 = mul3(M4, M2);

  // Even and odd parts of the Padé numerator, six matrix products in all.
  const polynomial = (k: number): Mat3 => {
    const high = add3(add3(scale3(M6, PADE[k + 12]), scale3(M4, PADE[k + 10])), scale3(M2, PADE[k + 8]));
    const low = add3(add3(scale3(M6, PADE[k + 6]), scale3(M4, PADE[k + 4])), scale3(M2, PADE[k + 2]));
    return add3(add3(mul3(M6, high), low), scale3(identity3(), PADE[k]));
  };
  const V = polynomial(0);
  const U = mul3(M, polynomial(1));
  let R = solve(add3(V, scale3(U, -1)), add3(V, U));
  const triangular =
    (M[1] === 0 && M[2] === 0 && M[5] === 0) || (M[3] === 0 && M[6] === 0 && M[7] === 0);
  // Repeated squaring can erase a small diagonal exponent when another entry dominates the norm.
  // A triangular matrix has a known diagonal, e^(aᵢᵢ·t), so it is restored after every squaring.
  for (let i = 0; i <= s; i++) {
    if (i > 0) R = mul3(R, R);
    if (triangular) {
      for (const j of [0, 4, 8]) R[j] = Math.exp(M[j] * 2 ** i);
    }
  }
  for (let i = 0; i < 9; i++) out[i] = R[i];
  return out;
}

/** x(t) = e^(A·t)·x₀, the exact solution of ẋ = A·x. */
export function flow3(A: Mat3, x0: Vec3, t: number, out?: Vec3): Vec3 {
  return mulVec3(expm3(A, t), x0, out);
}

export interface FlowKind {
  /** max Re λ: < 0 every trajectory goes to the origin, > 0 some leave. */
  growth: number;
  /** b of a complex pair a ± i·b, 0 when all eigenvalues are real: trajectories turn about the real eigenvector at angular speed b. */
  rotation: number;
  /** growth < 0 and rotation > 0: every particle that does not start exactly on the real eigenvector line spirals into the origin. */
  spiralsIn: boolean;
}

export function flowKind(A: Mat3): FlowKind {
  const { values, complex } = eigen3(A);
  const growth = Math.max(values[0].re, values[1].re, values[2].re);
  const rotation = complex?.lambda.im ?? 0;
  return { growth, rotation, spiralsIn: growth < 0 && rotation > 0 };
}
