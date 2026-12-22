/**
 * Singular value decomposition A = U·Σ·Vᵀ with U, V ∈ SO(3) and σ₃ carrying the sign of det A, so
 * that it can be played as rotate, stretch, rotate. Contract: docs/contracts/milestone2-physics.md.
 */
import { cross, dot, norm, normalize, perpendicular, type Vec3 } from '../core/vec3';
import { column, fromColumns, identity3, type Mat3, mul3, transpose3 } from './mat3';
import { axisAngleFromRotation, rotationFromAxisAngle } from './rotation';

export interface Svd3 {
  U: Mat3;
  sigma: Vec3;
  V: Mat3;
  /** σ₃ < 0: A turns space inside out. */
  reflection: boolean;
}

function rotateColumns(M: Mat3, p: number, q: number, c: number, s: number): void {
  for (let i = 0; i < 9; i += 3) {
    const x = M[i + p];
    const y = M[i + q];
    M[i + p] = c * x - s * y;
    M[i + q] = s * x + c * y;
  }
}

const unit = (v: Vec3): Vec3 => normalize(v, v);

const PAIRS = [
  [0, 1],
  [0, 2],
  [1, 2],
] as const;

/** One-sided Jacobi: keep B = A·V and rotate V until the columns of B are orthogonal. Then
 *  σⱼ = |Bⱼ| and uⱼ = Bⱼ/σⱼ, accurate also for small σ (unlike the eigenvalues of AᵀA). */
export function svd3(A: Mat3): Svd3 {
  const B: Mat3 = [...A];
  const V = identity3();
  const x: Vec3 = [0, 0, 0];
  const y: Vec3 = [0, 0, 0];
  for (let sweep = 0; sweep < 32; sweep++) {
    let changed = false;
    for (const [p, q] of PAIRS) {
      column(B, p, x);
      column(B, q, y);
      const nx = norm(x);
      const ny = norm(y);
      if (nx === 0 || ny === 0) continue;
      const rho = dot(x, y) / nx / ny;
      if (Math.abs(rho) <= 2 * Number.EPSILON) continue;
      // The 2 × 2 Gram matrix divided by the larger squared norm; the small root of
      // t² + 2·(d/g)·t − 1 = 0 is the tangent of the rotation, taken without cancellation.
      const r = Math.min(nx, ny) / Math.max(nx, ny);
      const d = ((ny >= nx ? 1 : -1) * (1 - r) * (1 + r)) / 2;
      const g = r * rho;
      if (g === 0) continue;
      const t = g / (d + (d < 0 ? -1 : 1) * Math.hypot(d, g));
      const c = 1 / Math.hypot(1, t);
      const s = c * t;
      rotateColumns(B, p, q, c, s);
      rotateColumns(V, p, q, c, s);
      changed = true;
    }
    if (!changed) break;
  }

  const [a, b, c] = ([0, 1, 2] as const)
    .map((j) => {
      const u = column(B, j);
      return { u, v: column(V, j), n: norm(u) };
    })
    .sort((p, q) => q.n - p.n);
  if (a.n === 0) return { U: identity3(), V: identity3(), sigma: [0, 0, 0], reflection: false };

  // Complete both frames by cross products: this handles missing singular directions (rank < 3)
  // and makes both frames proper rotations after sorting.
  const v1 = unit([...a.v]);
  const v3 = unit(cross(v1, b.v));
  const v2 = unit(cross(v3, v1));
  const u1 = unit([...a.u]);
  const second = b.n > 0 ? unit([...b.u]) : perpendicular(u1);
  const normal = cross(u1, second);
  const u3 = norm(normal) > 0 ? unit(normal) : perpendicular(u1);
  const u2 = unit(cross(u3, u1));
  // c.v is a unit vector with A·c.v = c.u, and v3 = ±c.v, u3 = ±c.u/|c.u|; so
  // σ₃ = u3·A·v3 = (v3·c.v)·(u3·c.u) carries the sign of that product.
  let z = dot(u3, c.u) * dot(v3, c.v) < 0 ? -c.n : c.n;
  // At the noise floor the sign of σ₃ is decided by whether det A is resolved relative to its six
  // terms (columns normalized): this keeps tiny stretches of well-scaled independent columns and
  // avoids false reflections in a numerical nullspace.
  if (c.n <= 8 * Number.EPSILON * a.n && c.n !== 0) {
    const [p, q, w] = ([0, 1, 2] as const).map((j) => unit(column(A, j)));
    const terms = [
      p[0] * q[1] * w[2],
      p[1] * q[2] * w[0],
      p[2] * q[0] * w[1],
      -p[0] * q[2] * w[1],
      -p[1] * q[0] * w[2],
      -p[2] * q[1] * w[0],
    ];
    const det = terms.reduce((sum, t) => sum + t, 0);
    const magnitude = terms.reduce((sum, t) => sum + Math.abs(t), 0);
    if (Math.abs(det) <= 4 * Number.EPSILON * magnitude) z = 0;
    else z = det < 0 ? -c.n : c.n;
  }
  return {
    U: fromColumns(u1, u2, u3),
    V: fromColumns(v1, v2, v3),
    sigma: [a.n, b.n, z],
    reflection: z < 0,
  };
}

/** R(f) := rotation about R's axis by f times R's angle (uniform speed along the path). */
function partialRotation(R: Mat3, fraction: number, out: Mat3): Mat3 {
  const w = axisAngleFromRotation(R);
  w[0] *= fraction;
  w[1] *= fraction;
  w[2] *= fraction;
  return rotationFromAxisAngle(w, out);
}

/** The SVD played as a path, s ∈ [0, 3] (clamped): s ∈ [0, 1] rotates by Vᵀ, s ∈ [1, 2] stretches
 *  linearly from I to Σ, s ∈ [2, 3] rotates by U. svdPath(svd, 0) = I, svdPath(svd, 3) = A. */
export function svdPath(svd: Svd3, s: number, out: Mat3 = identity3()): Mat3 {
  const { U, sigma, V } = svd;
  const sc = Math.min(3, Math.max(0, s));
  const vt = transpose3(V);
  if (sc < 1) return partialRotation(vt, sc, out);
  const t = Math.min(sc - 1, 1);
  for (let i = 0; i < 3; i++) {
    const f = 1 - t + t * sigma[i];
    for (let j = 0; j < 3; j++) vt[3 * i + j] *= f;
  }
  if (sc <= 2) {
    for (let i = 0; i < 9; i++) out[i] = vt[i];
    return out;
  }
  return mul3(sc === 3 ? U : partialRotation(U, sc - 2, identity3()), vt, out);
}

/** A⁻¹ = V·Σ⁻¹·Uᵀ, or null when A flattens space: |σ₃| ≤ minRcond·σ₁ (the error of the inverse grows
 *  as u·σ₁/|σ₃|, so the caller picks how thin is still useful). */
export function inverse3(A: Mat3, minRcond = 1e-12): Mat3 | null {
  const { U, sigma, V } = svd3(A);
  if (Math.abs(sigma[2]) <= minRcond * sigma[0]) return null;
  const W: Mat3 = [...V];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) W[3 * i + j] /= sigma[j];
  return mul3(W, transpose3(U));
}
