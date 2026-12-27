/**
 * Shared helpers for the physics tests. Everything here is independent of the solvers under
 * test: reference integrals, fits and random numbers are computed from first principles so the
 * tests never compare an implementation with itself.
 */
import { expect } from 'vitest';
import type { Vec3 } from '../../src/physics/core/vec3';

/** Unit round-off of float64 (2⁻⁵², the gap between 1 and the next double). */
export const EPS = Number.EPSILON;

/** Small, fast, seeded PRNG (mulberry32) so every test run sees the same "random" data. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rounding in a sum of n terms, relative to all their sizes together: each addition is off by up to EPS/2 of what has been added up by then, on average half of the whole.
 * The terms themselves, a few products and roots each, are off by up to 32·EPS.
 */
export const sumError = (n: number): number => (n / 4 + 32) * EPS;

export const uniform = (rand: () => number, a: number, b: number): number => a + (b - a) * rand();

/** Uniformly distributed unit vector (Archimedes: z uniform in [−1, 1]). */
export function randomUnitVector(rand: () => number): Vec3 {
  const z = 2 * rand() - 1;
  const phi = 2 * Math.PI * rand();
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(phi), s * Math.sin(phi), z];
}

/** Asserts |actual − expected| ≤ tol with a readable message. NaN always fails. */
export function expectNear(actual: number, expected: number, tol: number, what = 'value'): void {
  const err = Math.abs(actual - expected);
  expect(
    err <= tol,
    `${what}: got ${actual}, expected ${expected}, |error| = ${err} > tol ${tol}`,
  ).toBe(true);
}

/** Asserts |actual − expected| ≤ rel·|expected|. */
export function expectRel(actual: number, expected: number, rel: number, what = 'value'): void {
  expectNear(actual, expected, rel * Math.abs(expected), what);
}

/** Asserts the Euclidean distance between two vectors is ≤ tol. */
export function expectVecNear(actual: ArrayLike<number>, expected: ArrayLike<number>, tol: number, what = 'vector'): void {
  expect(actual.length, `${what}: length`).toBe(expected.length);
  let s = 0;
  for (let i = 0; i < expected.length; i++) s += (actual[i] - expected[i]) ** 2;
  const err = Math.sqrt(s);
  expect(
    err <= tol,
    `${what}: got [${Array.from(actual).join(', ')}], expected [${Array.from(expected).join(', ')}], |error| = ${err} > tol ${tol}`,
  ).toBe(true);
}

/** Observed convergence order from errors at step h and h/ratio. */
export const observedOrder = (eCoarse: number, eFine: number, ratio = 2): number =>
  Math.log(eCoarse / eFine) / Math.log(ratio);

/**
 * Composite Simpson rule with n (even) intervals. Used only as an independent reference for smooth
 * integrands; its error is (b − a)·h⁴·max|f⁗|/180.
 */
export function simpson(f: (x: number) => number, a: number, b: number, n: number): number {
  if (n % 2 !== 0) throw new Error('simpson: n must be even');
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += (i % 2 === 1 ? 4 : 2) * f(a + i * h);
  return (s * h) / 3;
}

/**
 * Algebraic least-squares circle fit (Kåsa): minimises Σ (x² + y² + D·x + E·y + F)².
 * Exact (to round-off) when the points lie on a circle, which is all the tests need.
 */
export function fitCircle(xs: ArrayLike<number>, ys: ArrayLike<number>): { cx: number; cy: number; r: number } {
  const n = xs.length;
  // Centre the data first for conditioning.
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  // Normal equations for [D, E, F] in u = x − mx, v = y − my.
  let suu = 0, suv = 0, svv = 0, su = 0, sv = 0, sz = 0, szu = 0, szv = 0;
  for (let i = 0; i < n; i++) {
    const u = xs[i] - mx;
    const v = ys[i] - my;
    const z = u * u + v * v;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    su += u;
    sv += v;
    sz += z;
    szu += z * u;
    szv += z * v;
  }
  // Solve [[suu, suv, su], [suv, svv, sv], [su, sv, n]]·[D, E, F] = −[szu, szv, sz].
  const M = [
    [suu, suv, su, -szu],
    [suv, svv, sv, -szv],
    [su, sv, n, -sz],
  ];
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
    }
  }
  const D = M[0][3] / M[0][0];
  const E = M[1][3] / M[1][1];
  const F = M[2][3] / M[2][2];
  const cu = -D / 2;
  const cv = -E / 2;
  return { cx: cu + mx, cy: cv + my, r: Math.sqrt(cu * cu + cv * cv - F) };
}

/** Fourth-order central difference of a scalar function of one variable. Error h⁴·|f⁽⁵⁾|/30. */
export const diff4 = (f: (x: number) => number, x: number, h: number): number =>
  (-f(x + 2 * h) + 8 * f(x + h) - 8 * f(x - h) + f(x - 2 * h)) / (12 * h);

/** Fourth-order central difference of a vector-valued function of one variable. */
export function diff4Vec(f: (x: number) => ArrayLike<number>, x: number, h: number): number[] {
  const a = Array.from(f(x + 2 * h));
  const b = Array.from(f(x + h));
  const c = Array.from(f(x - h));
  const d = Array.from(f(x - 2 * h));
  return a.map((_, i) => (-a[i] + 8 * b[i] - 8 * c[i] + d[i]) / (12 * h));
}

/** Fibonacci-sphere directions, used to sample ball surfaces when checking test preconditions. */
export function fibonacciDirections(n: number): Vec3[] {
  const out: Vec3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n;
    const s = Math.sqrt(1 - z * z);
    out.push([s * Math.cos(golden * i), s * Math.sin(golden * i), z]);
  }
  return out;
}
