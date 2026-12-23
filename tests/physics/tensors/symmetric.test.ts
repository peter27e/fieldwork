import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import type { Mat3 } from '../../../src/physics/matrices/mat3';
import { nextNormalPair, nextRandom, randomState, type RandomState } from '../../../src/physics/core/random';
import { apply, fromAxes, inAxes, invariants, matToSym, principal, symToMat, type Sym3 } from '../../../src/physics/tensors/symmetric';
import { EPS, expectNear, expectVecNear } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

/** Rows of a uniformly random rotation, from a normalised Gaussian quaternion. */
function randomRotation(r: RandomState): Mat3 {
  const q = [...nextNormalPair(r), ...nextNormalPair(r)];
  const l = Math.hypot(...q);
  const [w, x, y, z] = q.map((v) => v / l);
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

const row = (R: Mat3, i: number): Vec3 => [R[3 * i], R[3 * i + 1], R[3 * i + 2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = ([xx, yy, zz, yz, zx, xy]: Sym3, n: Vec3): Vec3 => [
  xx * n[0] + xy * n[1] + zx * n[2],
  xy * n[0] + yy * n[1] + yz * n[2],
  zx * n[0] + yz * n[1] + zz * n[2],
];
/** Frobenius norm: off-diagonal entries count twice. */
const norm = (s: Sym3): number => Math.hypot(s[0], s[1], s[2], Math.SQRT2 * s[3], Math.SQRT2 * s[4], Math.SQRT2 * s[5]);
const det = (R: Mat3): number =>
  R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);

/** Σ λₖ·aₖ⊗aₖ with aₖ the rows of R. */
function fromSpectrum(l: Vec3, R: Mat3): Sym3 {
  const e = (i: number, j: number): number => l[0] * R[i] * R[j] + l[1] * R[3 + i] * R[3 + j] + l[2] * R[6 + i] * R[6 + j];
  return [e(0, 0), e(1, 1), e(2, 2), e(1, 2), e(2, 0), e(0, 1)];
}

function randomSym(r: RandomState, size = 1): Sym3 {
  const u = (): number => size * (2 * nextRandom(r) - 1);
  return [u(), u(), u(), u(), u(), u()];
}

/** One change of axes is a few dozen operations on entries of size ≤ ‖S‖, and the rotation itself is orthonormal to a few ε. */
const ROT = 32 * EPS;

/**
 * The axes are "orthonormal to rounding": a component of a straightened unit vector carries about ε, and a product of two of them sums three such terms: 8ε. This
 * must not grow with the number of rotations an iterative method needs.
 */
const ORTHO = 8 * EPS;

/** Everything the contract promises about principal(), for any input. Residuals: an iterative method does about 30 rotations, each at most 4ε: 128ε·‖S‖. */
function checkPrincipal(s: Sym3, what: string): { values: Vec3; axes: Mat3 } {
  const copy = [...s];
  const p = principal(s);
  expect(s, `${what}: argument unchanged`).toEqual(copy);
  const n = norm(s);
  const tol = 128 * EPS * n;
  const [a, b, c] = p.values;
  expect(a >= b && b >= c, `${what}: descending, got ${p.values}`).toBe(true);
  for (let i = 0; i < 3; i++) {
    const v = row(p.axes, i);
    expectVecNear(times(s, v), v.map((x) => p.values[i] * x), tol, `${what}: S·a${i} = λ·a${i}`);
    for (let j = 0; j < 3; j++) expectNear(dot(v, row(p.axes, j)), i === j ? 1 : 0, ORTHO, `${what}: a${i}·a${j}`);
  }
  expectNear(det(p.axes), 1, ORTHO, `${what}: det of axes`);
  expectNear(a + b + c, s[0] + s[1] + s[2], tol, `${what}: trace`);
  const back = fromSpectrum(p.values, p.axes);
  expectVecNear(back, s, tol, `${what}: Σ λ a⊗a`);
  return p;
}

// ---------------------------------------------------------------- tests

describe('symmetric: components', () => {
  it('symToMat is the row-major symmetric matrix in the order xx, yy, zz, yz, zx, xy', () => {
    expect(symToMat([1, 2, 3, 4, 5, 6])).toEqual([1, 6, 5, 6, 2, 4, 5, 4, 3]);
    expect(matToSym([1, 6, 5, 6, 2, 4, 5, 4, 3])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('matToSym takes the symmetric part and leaves the argument alone', () => {
    const A: Mat3 = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    // (A + Aᵀ)/2 = [[1, 3, 5], [3, 5, 7], [5, 7, 9]]
    expect(matToSym(A)).toEqual([1, 5, 9, 7, 5, 3]);
    expect(A).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(matToSym([0, 2, -4, -2, 0, 6, 4, -6, 0])).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('apply is S·n', () => {
    expect(apply([1, 2, 3, 4, 5, 6], [1, 10, 100])).toEqual([561, 426, 345]);
  });
});

describe('symmetric: change of axes', () => {
  it('a quarter turn of the axes about z, by hand', () => {
    // New axes x′ = y, y′ = −x, z′ = z: xx′ = yy, yy′ = xx, yz′ = −zx, zx′ = yz, xy′ = −xy.
    expectVecNear(inAxes([1, 2, 3, 4, 5, 6], [0, 1, 0, -1, 0, 0, 0, 0, 1]), [2, 1, 3, -5, 4, -6], ROT * 12, 'S′');
  });

  it('S′ij = rᵢ·S·rⱼ, and fromAxes is the way back', () => {
    const r = randomState(1);
    for (let k = 0; k < 100; k++) {
      const s = randomSym(r, 5);
      const R = randomRotation(r);
      const tol = ROT * norm(s);
      const want: number[] = ([[0, 0], [1, 1], [2, 2], [1, 2], [2, 0], [0, 1]] as const).map(([i, j]) => dot(row(R, i), times(s, row(R, j))));
      const moved = inAxes(s, R);
      expectVecNear(moved, want, tol, 'inAxes');
      expectVecNear(fromAxes(moved, R), s, 2 * tol, 'back');
      expectVecNear(inAxes(fromAxes(s, R), R), s, 2 * tol, 'the other order');
    }
  });

  it('invariants are tr S, ½((tr S)² − tr S²), det S', () => {
    // [[1, 6, 5], [6, 2, 4], [5, 4, 3]]: tr = 6, the principal 2×2 minors sum to −34 − 22 − 10 = −66, det = 1·(−10) − 6·(−2) + 5·14 = 72.
    const v = invariants([1, 2, 3, 4, 5, 6]);
    expect([v.I1, v.I2, v.I3]).toEqual([6, -66, 72]);
  });

  it('invariants stay under rotations while the components change', () => {
    const r = randomState(2);
    for (let k = 0; k < 200; k++) {
      const s = randomSym(r, 3);
      const R = randomRotation(r);
      const n = norm(s);
      const a = invariants(s);
      const moved = inAxes(s, R);
      const b = invariants(moved);
      // Components carry ≤ 32ε‖S‖ each; an invariant of degree d is a sum of a few products of d of them: 256ε‖S‖ᵈ.
      expectNear(b.I1, a.I1, 256 * EPS * n, 'I1');
      expectNear(b.I2, a.I2, 256 * EPS * n * n, 'I2');
      expectNear(b.I3, a.I3, 256 * EPS * n ** 3, 'I3');
      expect(Math.max(...moved.map((x, i) => Math.abs(x - s[i]))), 'components change').toBeGreaterThan(1e-3);
    }
  });
});

describe('symmetric: principal axes', () => {
  it('finds a known spectrum in random axes', () => {
    const r = randomState(3);
    for (let k = 0; k < 200; k++) {
      const l = [4 * nextRandom(r) - 2, 4 * nextRandom(r) - 2, 4 * nextRandom(r) - 2] as Vec3;
      const s = fromSpectrum(l, randomRotation(r));
      const p = checkPrincipal(s, `case ${k}`);
      // Weyl: the eigenvalues move no more than the matrix, which was built to a few dozen ε.
      expectVecNear(p.values, [...l].sort((a, b) => b - a), 128 * EPS * norm(s), 'values');
    }
  });

  it('works for general components', () => {
    const r = randomState(4);
    for (let k = 0; k < 300; k++) checkPrincipal(randomSym(r, 10), `case ${k}`);
  });

  it('keeps orthonormal right-handed axes for equal and nearly equal values', () => {
    const r = randomState(5);
    const spectra: Vec3[] = [[1, 1, 1], [-7, -7, -7], [2, 2, -1], [2, -1, -1], [1, 1, 0], [1, 0, 0], [0, 0, -1]];
    for (const g of [1e-6, 1e-12]) spectra.push([1 + g, 1, -2], [3, 1 + g, 1], [1 + g, 1, 1 - g], [1 + g, 1, 1]);
    for (const l of spectra) {
      for (let k = 0; k < 20; k++) {
        const s = fromSpectrum(l, randomRotation(r));
        const p = checkPrincipal(s, `values ${l}`);
        expectVecNear(p.values, [...l].sort((a, b) => b - a), 128 * EPS * norm(s), `values ${l}`);
      }
      checkPrincipal([l[0], l[1], l[2], 0, 0, 0], `diagonal ${l}`);
    }
    checkPrincipal([1, 1, 1, 1e-300, 0, 0], 'tiny off-diagonal');
    checkPrincipal([2, 1, 1, 0, 0, 1e-17], 'off-diagonal below rounding');
  });

  it('handles the zero tensor and diagonal tensors in any order', () => {
    const z = checkPrincipal([0, 0, 0, 0, 0, 0], 'zero');
    expectVecNear(z.values, [0, 0, 0], 0, 'zero values');
    for (const [a, b, c] of [[3, 2, 1], [1, 2, 3], [2, 3, 1], [3, 1, 2], [1, 3, 2], [2, 1, 3]]) {
      const p = checkPrincipal([a, b, c, 0, 0, 0], `diag ${a},${b},${c}`);
      expectVecNear(p.values, [3, 2, 1], 128 * EPS * 4, 'sorted');
    }
  });

  it('handles very small, very large and very different values', () => {
    const r = randomState(6);
    for (const k of [1e-9, 1, 1e9]) {
      for (let i = 0; i < 30; i++) {
        const s = fromSpectrum([3 * k, k, -2 * k], randomRotation(r));
        const p = checkPrincipal(s, `scale ${k}`);
        expectVecNear(p.values, [3 * k, k, -2 * k], 128 * EPS * 4 * k, `values at ${k}`);
      }
    }
    for (let i = 0; i < 50; i++) {
      const s = fromSpectrum([1e9, 1, 1e-9], randomRotation(r));
      // Small values are only known to ε of the largest one.
      expectVecNear(checkPrincipal(s, 'mixed').values, [1e9, 1, 1e-9], 128 * EPS * 1e9, 'mixed values');
    }
  });
});
