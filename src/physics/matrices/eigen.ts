/**
 * Eigenvalues and eigenvectors of a real 3 × 3 matrix: Hessenberg reduction and the implicit
 * Francis double-shift QR iteration (backward stable, not the roots of the cubic), eigenvectors as
 * null vectors of A − λ·I. Contract: docs/contracts/milestone2-physics.md.
 */
import { cross, norm, type Vec3 } from '../core/vec3';
import { charPoly3, column, frobenius3, type Mat3, trace3 } from './mat3';
import { svd3 } from './svd';

export interface Complex {
  re: number;
  im: number;
}
type Spectrum = [Complex, Complex, Complex];
export interface Eigen3 {
  /** All three eigenvalues; real ones first in descending order, then a complex pair (im > 0 first). */
  values: Spectrum;
  /** Unit eigenvectors of the real eigenvalues, one per independent direction: A·v = λ·v.
   *  Fewer entries than real eigenvalues when A is defective (e.g. a shear); vectors of one
   *  eigenspace (e.g. λ·I) are orthonormal. */
  real: { lambda: number; v: Vec3 }[];
  /** For a complex pair λ = a + i·b: A·(re + i·im) = λ·(re + i·im), with |re|² + |im|² = 1. null when all are real. */
  complex: { lambda: Complex; re: Vec3; im: Vec3 } | null;
}

function shifted(A: Mat3, lambda: number): Mat3 {
  const B: Mat3 = [...A];
  B[0] -= lambda;
  B[4] -= lambda;
  B[8] -= lambda;
  return B;
}

/** H := G·H·Gᵀ with the Givens rotation G in rows/columns i, j that maps (x, y) to (r, 0). */
function givens(H: Mat3, i: number, j: number, x: number, y: number): void {
  if (y === 0) return;
  const r = Math.hypot(x, y);
  const c = x / r;
  const s = y / r;
  for (let k = 0; k < 3; k++) {
    const a = H[3 * i + k];
    const b = H[3 * j + k];
    H[3 * i + k] = c * a + s * b;
    H[3 * j + k] = c * b - s * a;
  }
  for (let k = 0; k < 9; k += 3) {
    const a = H[k + i];
    const b = H[k + j];
    H[k + i] = c * a + s * b;
    H[k + j] = c * b - s * a;
  }
}

function sorted(a: number, b: number, c: number): Spectrum {
  return [a, b, c].sort((x, y) => y - x).map((re) => ({ re, im: 0 })) as Spectrum;
}

/** Spectrum of a deflated matrix: the isolated eigenvalue `single` and the 2 × 2 block [[a, b], [c, d]]. */
function finish(single: number, a: number, b: number, c: number, d: number): Spectrum {
  if (b === 0 || c === 0) return sorted(single, a, d);
  const mean = (a + d) / 2;
  const half = (a - d) / 2;
  const delta = half * half + b * c;
  if (delta < 0) {
    const im = Math.sqrt(-delta);
    return [
      { re: single, im: 0 },
      { re: mean, im },
      { re: mean, im: -im },
    ];
  }
  // λ = a + b·c/t and d − b·c/t with t := half + sign(half)·√delta (a root of t² − 2·half·t − b·c = 0):
  // keeps the small correction accurate when the two diagonal entries are well separated.
  const t = half + (half < 0 ? -1 : 1) * Math.sqrt(delta);
  const correction = t === 0 ? 0 : (b * c) / t;
  return sorted(single, a + correction, d - correction);
}

function spectrum(A: Mat3): Spectrum {
  // A scalar plus a skew matrix has the exact common real part A₀₀: keep it exact, it is the
  // boundary between neutral and attracting flows (flowKind).
  if (A[0] === A[4] && A[4] === A[8] && A[1] === -A[3] && A[2] === -A[6] && A[5] === -A[7]) {
    const re = A[0];
    const im = Math.hypot(A[1], A[2], A[5]);
    if (im > 0) {
      return [
        { re, im: 0 },
        { re, im },
        { re, im: -im },
      ];
    }
  }
  // Already block triangular: one eigenvalue sits isolated on the diagonal.
  if (A[6] === 0 && A[7] === 0) return finish(A[8], A[0], A[1], A[3], A[4]);
  if (A[6] === 0 && A[3] === 0) return finish(A[0], A[4], A[5], A[7], A[8]);
  if (A[1] === 0 && A[2] === 0) return finish(A[0], A[4], A[5], A[7], A[8]);
  if (A[2] === 0 && A[5] === 0) return finish(A[8], A[0], A[1], A[3], A[4]);
  return repeated(A, schur(A));
}

function schur(A: Mat3): Spectrum {
  const H: Mat3 = [...A];
  givens(H, 1, 2, H[3], H[6]);
  H[6] = 0;
  const tol = Number.EPSILON * frobenius3(A);
  for (let step = 0; step < 128; step++) {
    const [a, b, , d, e, f, , h, i] = H;
    if (Math.abs(h) <= tol) return finish(i, a, b, d, e);
    if (Math.abs(d) <= tol) return finish(a, e, f, h, i);

    // Implicit Francis double shift: the first column of H² − tr(T)·H + det(T)·I for the
    // trailing 2 × 2 block T.
    const z = d * h;
    let x = (a - e) * (a - i) + b * d - f * h;
    let y = d * (a - i);
    if (step % 12 === 11) {
      // An exceptional repeated real shift breaks cycles (e.g. a permutation matrix).
      const shift = i + 0.75 * (Math.abs(d) + Math.abs(h));
      x = (a - shift) ** 2 + b * d;
      y = d * (a + e - 2 * shift);
    }
    givens(H, 1, 2, y, z);
    givens(H, 0, 1, x, Math.hypot(y, z));
    givens(H, 1, 2, H[3], H[6]);
    H[6] = 0;
  }
  throw new Error('eigen3: real Schur iteration did not converge');
}

/**
 * A Jordan block of size m splits by O(ε^(1/m)) in a backward-stable QR step. A suspected repeated
 * root is checked against the original shifted matrix B = A − λ·I: det B (through its smallest
 * singular value) and the sum of its principal minors must both vanish to roundoff.
 */
function repeated(A: Mat3, roots: Spectrum): Spectrum {
  const [p, q, r] = roots;
  const scale = frobenius3(A);
  const tol = 8 * Number.EPSILON * scale;
  // A perturbation of size tol changes a minor by O(tol·‖B‖); σ₃ measures the distance to det B = 0.
  const isRepeated = (center: number): boolean => {
    const B = shifted(A, center);
    return Math.abs(charPoly3(B).c1) <= tol * frobenius3(B) && Math.abs(svd3(B).sigma[2]) <= tol;
  };
  const spread = Math.max(Math.abs(p.re - q.re), Math.abs(r.re - q.re), q.im);
  // Numerical rank ≤ 1: the eigenvalues are tr A, 0, 0 (A = u·vᵀ has the eigenvalue v·u = tr A).
  if (Math.min(Math.abs(p.re), Math.abs(q.re)) <= Math.sqrt(tol * scale) && svd3(A).sigma[1] <= tol) {
    const tr = trace3(A);
    return sorted(Math.abs(tr) <= tol ? 0 : tr, 0, 0);
  }
  // A triple root splits by O(ε^(1/3)).
  if (spread <= 8 * Math.cbrt(Number.EPSILON) * scale) {
    const center = trace3(A) / 3;
    if (isRepeated(center)) return sorted(center, center, center);
  }
  // A double root splits by O(ε^(1/2)), possibly into a complex pair.
  const [a, b, single] = q.im > 0 || q.re - r.re < p.re - q.re ? [q, r, p] : [p, q, r];
  const gap = Math.hypot(a.re - b.re, a.im - b.im);
  const center = (a.re + b.re) / 2;
  if (gap <= 8 * Math.sqrt(Number.EPSILON) * scale && Math.abs(single.re - center) > gap) {
    if (isRepeated(center)) return sorted(single.re, center, center);
  }
  return roots;
}

/**
 * Null vector of the complex matrix A − λ·I (rank 2) as the bilinear (unconjugated) cross product
 * of two independent complex rows. The row with the largest pivot is eliminated from the others
 * first, so nearly parallel rows do not cancel; the stronger of the two candidates is kept.
 */
function complexVector(A: Mat3, lambda: Complex): { re: Vec3; im: Vec3 } {
  const { re, im } = lambda;
  const B = shifted(A, re);
  let pivot = 0;
  for (let i = 1; i < 9; i++) if (Math.abs(B[i]) > Math.abs(B[pivot])) pivot = i;
  const row = Math.floor(pivot / 3);
  const col = pivot % 3;
  // Row `row` of A − λ·I is u + i·v.
  const u = B.slice(3 * row, 3 * row + 3) as Vec3;
  const v: Vec3 = [0, 0, 0];
  v[row] = -im;
  const denom = u[col] ** 2 + v[col] ** 2;
  let best = 0;
  let real: Vec3 = [0, 0, 0];
  let imag: Vec3 = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    if (j === row) continue;
    const a = B.slice(3 * j, 3 * j + 3) as Vec3;
    const b: Vec3 = [0, 0, 0];
    b[j] = -im;
    // (a + i·b) −= (x + i·y)·(u + i·v) with x + i·y := (a + i·b)[col] / (u + i·v)[col].
    const x = (a[col] * u[col] + b[col] * v[col]) / denom;
    const y = (b[col] * u[col] - a[col] * v[col]) / denom;
    for (let k = 0; k < 3; k++) {
      const ak = a[k] - (x * u[k] - y * v[k]);
      const bk = b[k] - (x * v[k] + y * u[k]);
      a[k] = ak;
      b[k] = bk;
    }
    a[col] = 0;
    b[col] = 0;
    const strength = Math.hypot(...a, ...b);
    if (strength <= best) continue;
    best = strength;
    // (u + i·v) × (a + i·b) = (u × a − v × b) + i·(u × b + v × a)
    const ua = cross(u, a);
    const vb = cross(v, b);
    const ub = cross(u, b);
    const va = cross(v, a);
    real = [ua[0] - vb[0], ua[1] - vb[1], ua[2] - vb[2]];
    imag = [ub[0] + va[0], ub[1] + va[1], ub[2] + va[2]];
  }
  const n = Math.hypot(norm(real), norm(imag));
  return {
    re: [real[0] / n, real[1] / n, real[2] / n],
    im: [imag[0] / n, imag[1] / n, imag[2] / n],
  };
}

export function eigen3(A: Mat3): Eigen3 {
  // Power-of-two scaling keeps the QR products bounded without rounding the input.
  const max = Math.max(...A.map(Math.abs));
  const scale = max > 0 ? 2 ** Math.min(1023, Math.floor(Math.log2(max))) : 1;
  const B = A.map((x) => x / scale) as Mat3;
  const roots = spectrum(B);
  const values = roots.map(({ re, im }) => ({ re: re * scale, im: im * scale })) as Spectrum;
  const real: Eigen3['real'] = [];
  const tol = 16 * Number.EPSILON * frobenius3(B);
  for (let i = 0; i < 3 && roots[i].im === 0; ) {
    // Equal eigenvalues share a null space. The right singular vectors of B − λ·I belonging to the
    // vanishing σ give an orthonormal basis of it, also when B is defective (fewer vectors).
    let end = i + 1;
    while (end < 3 && roots[end].im === 0 && roots[i].re === roots[end].re) end++;
    const lambda = roots[i].re;
    const { V, sigma } = svd3(shifted(B, lambda));
    const count = Math.min(end - i, sigma[0] <= tol ? 3 : sigma[1] <= tol ? 2 : 1);
    for (let j = 0; j < count; j++) {
      real.push({ lambda: values[i].re, v: column(V, ([2, 1, 0] as const)[j]) });
    }
    i = end;
  }
  const complex = roots[1].im > 0 ? { lambda: values[1], ...complexVector(B, roots[1]) } : null;
  return { values, real, complex };
}
