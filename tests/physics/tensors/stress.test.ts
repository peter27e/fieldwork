import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import type { Mat3 } from '../../../src/physics/matrices/mat3';
import { nextNormalPair, nextRandom, randomState, type RandomState } from '../../../src/physics/core/random';
import type { Sym3 } from '../../../src/physics/tensors/symmetric';
import { maxShear, strain, stressOf, traction, vonMises, type Elastic } from '../../../src/physics/tensors/stress';
import { EPS, expectNear, expectVecNear } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

function unit3(r: RandomState): Vec3 {
  const [a, b] = nextNormalPair(r);
  const [c] = nextNormalPair(r);
  const l = Math.hypot(a, b, c);
  return [a / l, b / l, c / l];
}

/** Rows: a random right-handed orthonormal triple. */
function randomRotation(r: RandomState): Mat3 {
  const a = unit3(r);
  const v = unit3(r);
  const d = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  let b: Vec3 = [v[0] - d * a[0], v[1] - d * a[1], v[2] - d * a[2]];
  const l = Math.hypot(...b);
  b = [b[0] / l, b[1] / l, b[2] / l];
  return [...a, ...b, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

const PAIRS = [[0, 0], [1, 1], [2, 2], [1, 2], [2, 0], [0, 1]] as const;

/** Σ λₖ·aₖ⊗aₖ with aₖ the rows of R. */
const fromSpectrum = (l: Vec3, R: Mat3): Sym3 =>
  PAIRS.map(([i, j]) => l[0] * R[i] * R[j] + l[1] * R[3 + i] * R[3 + j] + l[2] * R[6 + i] * R[6 + j]) as Sym3;

/** R·S·Rᵀ. */
function rotated(s: Sym3, R: Mat3): Sym3 {
  const [xx, yy, zz, yz, zx, xy] = s;
  const M = [[xx, xy, zx], [xy, yy, yz], [zx, yz, zz]];
  return PAIRS.map(([i, j]) => {
    let t = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) t += R[3 * i + a] * M[a][b] * R[3 * j + b];
    return t;
  }) as Sym3;
}

const norm = (s: Sym3): number => Math.hypot(s[0], s[1], s[2], Math.SQRT2 * s[3], Math.SQRT2 * s[4], Math.SQRT2 * s[5]);
const uni = (r: RandomState, a: number, b: number): number => a + (b - a) * nextRandom(r);
const randomSym = (r: RandomState, size: number): Sym3 => PAIRS.map(() => uni(r, -size, size)) as Sym3;
const spectrum = (r: RandomState): Vec3 => [uni(r, -100, 100), uni(r, -100, 100), uni(r, -100, 100)].sort((a, b) => b - a) as Vec3;

/** A few dozen operations on numbers of size ≤ ‖S‖. */
const TOL = 64 * EPS;

// ---------------------------------------------------------------- tests

describe('stress: traction on a cut', () => {
  it('uniaxial pull, cut at 45°: normal = shear = σ/2', () => {
    const h = Math.SQRT1_2;
    const r = traction([100, 0, 0, 0, 0, 0], [h, h, 0]);
    expectVecNear(r.t, [100 * h, 0, 0], 100 * TOL, 't');
    expectNear(r.normal, 50, 100 * TOL, 'normal');
    expectVecNear(r.shear, [50 * h, -50 * h, 0], 100 * TOL, 'shear');
    expectNear(r.tau, 50, 100 * TOL, 'tau');
  });

  it('pure shear: only shear on the x cut, only pull or push on the diagonal cuts', () => {
    const s: Sym3 = [0, 0, 0, 0, 0, 30];
    const x = traction(s, [1, 0, 0]);
    expectVecNear(x.t, [0, 30, 0], 30 * TOL, 't on x');
    expectNear(x.normal, 0, 30 * TOL, 'normal on x');
    expectNear(x.tau, 30, 30 * TOL, 'tau on x');
    const h = Math.SQRT1_2;
    for (const [n, want] of [[[h, h, 0], 30], [[h, -h, 0], -30]] as [Vec3, number][]) {
      const d = traction(s, n);
      expectNear(d.normal, want, 30 * TOL, 'normal on the diagonal');
      expectNear(d.tau, 0, 30 * TOL, 'tau on the diagonal');
    }
  });

  it('equal pressure from all sides: push −p and no shear on any cut', () => {
    const r = randomState(1);
    for (let i = 0; i < 100; i++) {
      const n = unit3(r);
      const c = traction([-7, -7, -7, 0, 0, 0], n);
      expectNear(c.normal, -7, 7 * TOL, 'normal');
      expectNear(c.tau, 0, 7 * TOL, 'tau');
    }
  });

  it('t = normal·n + shear, shear lies in the cut, tau is its length', () => {
    const r = randomState(2);
    for (let i = 0; i < 200; i++) {
      const s = randomSym(r, 50);
      const n = unit3(r);
      const c = traction(s, n);
      const tol = TOL * norm(s);
      expectVecNear(c.t, [s[0] * n[0] + s[5] * n[1] + s[4] * n[2], s[5] * n[0] + s[1] * n[1] + s[3] * n[2], s[4] * n[0] + s[3] * n[1] + s[2] * n[2]], tol, 't = S·n');
      expectVecNear(c.t, c.shear.map((v, k) => v + c.normal * n[k]), tol, 'split');
      expectNear(c.shear[0] * n[0] + c.shear[1] * n[1] + c.shear[2] * n[2], 0, tol, 'shear·n');
      expectNear(c.tau, Math.hypot(...c.shear), tol, 'tau');
    }
  });

  it('no shear on the principal cuts', () => {
    const r = randomState(3);
    for (let i = 0; i < 100; i++) {
      const l = spectrum(r);
      const R = randomRotation(r);
      const s = fromSpectrum(l, R);
      for (let k = 0; k < 3; k++) {
        const c = traction(s, [R[3 * k], R[3 * k + 1], R[3 * k + 2]]);
        expectNear(c.normal, l[k], 2 * TOL * norm(s), 'normal');
        expectNear(c.tau, 0, 2 * TOL * norm(s), 'tau');
      }
    }
  });
});

describe('stress: Mohr', () => {
  it('every cut lies between the three circles, so normal ∈ [σ3, σ1] and tau ≤ maxShear', () => {
    const r = randomState(4);
    for (let i = 0; i < 40; i++) {
      const [a, b, c] = spectrum(r);
      const s = fromSpectrum([a, b, c], randomRotation(r));
      const n2 = norm(s) ** 2;
      const tol = 2 * TOL * norm(s);
      const big = maxShear(s);
      expectNear(big, (a - c) / 2, tol, 'maxShear = (σ1 − σ3)/2');
      for (let k = 0; k < 200; k++) {
        const { normal, tau } = traction(s, unit3(r));
        expect(normal <= a + tol && normal >= c - tol, `normal ${normal} in [${c}, ${a}]`).toBe(true);
        expect(tau).toBeLessThanOrEqual(big + tol);
        // Squared distance to a circle's centre minus its radius squared.
        const power = (p: number, q: number): number => (normal - (p + q) / 2) ** 2 + tau ** 2 - ((p - q) / 2) ** 2;
        expect(power(a, c), 'inside the large circle').toBeLessThanOrEqual(4 * TOL * n2);
        expect(power(a, b), 'outside circle 1–2').toBeGreaterThanOrEqual(-4 * TOL * n2);
        expect(power(b, c), 'outside circle 2–3').toBeGreaterThanOrEqual(-4 * TOL * n2);
      }
    }
  });

  it('the largest shear is on the cut half way between axes 1 and 3', () => {
    const r = randomState(5);
    for (let i = 0; i < 100; i++) {
      const l = spectrum(r);
      const R = randomRotation(r);
      const s = fromSpectrum(l, R);
      const h = Math.SQRT1_2;
      const c = traction(s, [h * (R[0] + R[6]), h * (R[1] + R[7]), h * (R[2] + R[8])]);
      expectNear(c.tau, maxShear(s), 2 * TOL * norm(s), 'tau');
      expectNear(c.normal, (l[0] + l[2]) / 2, 2 * TOL * norm(s), 'normal');
    }
  });
});

describe('stress: von Mises and maxShear', () => {
  it('uniaxial gives |σ|, pure shear √3·|τ|, pressure 0', () => {
    for (const v of [200, -200]) {
      for (let k = 0; k < 3; k++) {
        const s: Sym3 = [0, 0, 0, 0, 0, 0];
        s[k] = v;
        expectNear(vonMises(s), 200, 200 * TOL, `uniaxial ${k}`);
        expectNear(maxShear(s), 100, 200 * TOL, `maxShear ${k}`);
        const t: Sym3 = [0, 0, 0, 0, 0, 0];
        t[3 + k] = v;
        expectNear(vonMises(t), Math.sqrt(3) * 200, 400 * TOL, `shear ${k}`);
        expectNear(maxShear(t), 200, 400 * TOL, `maxShear of shear ${k}`);
      }
    }
    expect(vonMises([-5, -5, -5, 0, 0, 0])).toBe(0);
    expectNear(maxShear([-5, -5, -5, 0, 0, 0]), 0, 5 * TOL, 'maxShear of pressure');
  });

  it('is √(½·Σ(σi − σj)²), whatever the axes and whatever pressure is added', () => {
    const r = randomState(6);
    for (let i = 0; i < 200; i++) {
      const [a, b, c] = spectrum(r);
      const want = Math.sqrt(((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2) / 2);
      const s = fromSpectrum([a, b, c], randomRotation(r));
      const tol = 2 * TOL * norm(s);
      expectNear(vonMises(s), want, tol, 'principal values');
      const moved = rotated(s, randomRotation(r));
      expectNear(vonMises(moved), want, 2 * tol, 'rotated');
      expectNear(maxShear(moved), (a - c) / 2, 2 * tol, 'maxShear rotated');
      const p = uni(r, -500, 500);
      const pressed: Sym3 = [s[0] - p, s[1] - p, s[2] - p, s[3], s[4], s[5]];
      expectNear(vonMises(pressed), want, tol + 2 * TOL * Math.abs(p), 'with pressure');
      expectNear(maxShear(pressed), (a - c) / 2, tol + 4 * TOL * Math.abs(p), 'maxShear with pressure');
    }
  });
});

describe('stress: Hooke', () => {
  const steel: Elastic = { E: 210000, nu: 0.3 };

  it('a bar pulled along x stretches by σ/E and thins by ν·σ/E', () => {
    const e = strain([210, 0, 0, 0, 0, 0], steel);
    expectVecNear(e, [1e-3, -3e-4, -3e-4, 0, 0, 0], 1e-3 * TOL, 'strain');
  });

  it('shear strain is the tensor component (1 + ν)·τ/E', () => {
    const e = strain([0, 0, 0, 210, 0, -420], steel);
    expectVecNear(e, [0, 0, 0, 1.3e-3, 0, -2.6e-3], 3e-3 * TOL, 'strain');
  });

  it('the change of volume is (1 − 2ν)/E·tr σ, strain commutes with rotation, stressOf undoes strain', () => {
    const r = randomState(7);
    for (let i = 0; i < 200; i++) {
      const m: Elastic = { E: uni(r, 100, 3e5), nu: uni(r, -0.3, 0.49) };
      const s = randomSym(r, 300);
      const e = strain(s, m);
      const size = norm(s) / m.E;
      expectNear(e[0] + e[1] + e[2], ((1 - 2 * m.nu) / m.E) * (s[0] + s[1] + s[2]), 2 * TOL * size, 'volume');
      const R = randomRotation(r);
      expectVecNear(strain(rotated(s, R), m), rotated(e, R), 4 * TOL * size, 'rotation');
      // The way back divides by 1 − 2ν: rounding grows by that factor.
      const k = TOL / (1 - 2 * m.nu);
      expectVecNear(stressOf(e, m), s, 4 * k * norm(s), 'stressOf(strain)');
      expectVecNear(strain(stressOf(e, m), m), e, 8 * k * size, 'strain(stressOf)');
    }
  });

  it('stressOf of a pure volume strain is pressure with the bulk modulus E/(3(1 − 2ν))', () => {
    const s = stressOf([1e-3, 1e-3, 1e-3, 0, 0, 0], steel);
    const want = (steel.E / (3 * (1 - 2 * steel.nu))) * 3e-3;
    expectVecNear(s, [want, want, want, 0, 0, 0], 8 * want * TOL, 'bulk');
  });
});
