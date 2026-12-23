import { describe, expect, it } from 'vitest';
import { dot, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { advanceLight, lightEnergy, lightMomentum, shootLight } from '../../../src/physics/relativity/fall';
import { celerity, gammaOf } from '../../../src/physics/relativity/lorentz';
import { restBeta, seenLight, seenMap } from '../../../src/physics/relativity/photon';
import { CRITICAL_IMPACT, deflection } from '../../../src/physics/relativity/schwarzschild';

const EPS = 2 ** -52;

describe('a flash of light, forwards in time', () => {
  it('starts with |k| = 1, at the speed of light for whoever sent it', () => {
    const x: Vec3 = [3, 4, 0];
    const l = shootLight(x, normalize([1, -2, 0.5]));
    expect(Math.abs(norm(l.k) - 1)).toBeLessThan(8 * EPS);
    expect(l.x).toEqual(x);
    expect(l.T).toBe(0);
    expect(() => shootLight([2, 0, 0], [1, 0, 0])).toThrow(RangeError);
  });

  it('sent sideways at r = 3 it circles: one turn takes 2π·3√3', () => {
    // At rest at r = 3, sideways for the sender. dφ/dT = 1/b = 1/(3√3) on the circle, where T and the far clock run alike.
    const l = shootLight([3, 0, 0], [0, 1, 0]);
    const turn = 2 * Math.PI * CRITICAL_IMPACT;
    for (let i = 0; i < 100; i++) advanceLight(l, turn / 100);
    // The circle is unstable: an error grows by e^φ, 535 in a turn. 1e-10 per step, a few hundred steps, most of them made early count most: 1e-10·535·10.
    const tol = 5.4e-7;
    expect(Math.abs(norm(l.x) - 3)).toBeLessThan(3 * tol);
    expect(norm(sub(l.x, [3, 0, 0]))).toBeLessThan(10 * tol);
  });

  it('is bent as the closed form says', () => {
    for (const b of [6, 10, 40]) {
      // Start far away with impact parameter b. At rest there: sin α = b·√(1 − 2/r)/r between the ray and the inward radius.
      const R = 1e6;
      const s = (b * Math.sqrt(1 - 2 / R)) / R;
      const l = shootLight([-R, 0, 0], [Math.sqrt(1 - s * s), s, 0]);
      const E = lightEnergy(l);
      expect(Math.abs(norm(lightMomentum(l)) / E / b - 1)).toBeLessThan(1e-12);
      const start = Math.atan2(l.x[1], l.x[0]);
      expect(Math.abs(start)).toBeCloseTo(Math.PI, 12);
      advanceLight(l, 2 * R);
      // Angle swept between two far points: π + α − b/R₁ − b/R₂ (straight parts, up to 1/R²·b³ and M/R² terms).
      const r = norm(l.x);
      let swept = Math.PI - Math.atan2(l.x[1], l.x[0]); // passes above the hole, so the angle falls from π
      if (swept < 0) swept += 2 * Math.PI;
      // tolerance: 1e-10 per step with some 200 steps, and 4·M·b/R² from the bending outside
      expect(Math.abs(swept - (Math.PI + deflection(b) - b / R - b / r))).toBeLessThan(3e-8);
    }
  });

  it('keeps H and x × k, also through the horizon', () => {
    const l = shootLight([5, 0, 1], normalize([-1, 0.4, 0.2]));
    const E = lightEnergy(l);
    const L = lightMomentum(l);
    for (let i = 0; i < 40 && advanceLight(l, 0.25) === 'moving'; i++) {
      // 1e-10 per step relative to |k|, which grows like r^(−3/2) on the way in
      const tol = 1e-8 * Math.max(1, norm(l.k));
      expect(Math.abs(lightEnergy(l) - E)).toBeLessThan(tol);
      expect(norm(sub(lightMomentum(l), L))).toBeLessThan(tol * 5);
    }
    expect(norm(l.x)).toBeLessThan(2);
  });

  it('arrives as seenLight says: from there, after that time, in that direction', () => {
    // seenLight follows the orbit backwards over the angle, this one runs forwards in T: two different equations.
    const cases: [Vec3, Vec3, number][] = [
      [[8, 1, -2], normalize([-0.4, 0.8, 0.3]), 12],
      [[4, 0, 0], normalize([0.2, 1, 0]), 9],
      [[2.5, 0.3, 0], normalize([1, 0.2, 0.1]), 15],
      [[5, 0, 0], normalize([-1, 0.7, 0]), 4],
    ];
    for (const [from, dir, T] of cases) {
      const l = shootLight(from, dir);
      expect(advanceLight(l, T)).toBe('moving');
      const seen = seenLight(seenMap(norm(l.x)), l.x, from)[0]!;
      // both at 1e-10 per step or unit of angle, some hundred steps; near r = 3 errors grow by up to e^3
      expect(Math.abs(seen.delay - T)).toBeLessThan(2e-7);
      expect(norm(sub(seen.n, scale(l.k, -1 / norm(l.k))))).toBeLessThan(2e-7);
    }
  });

  it('has the momentum at its source that seenLight gives', () => {
    // A flash forwards in time: k at the start, and |k| at the arrival. Scaled to |k| = 1 at the eye this is `sent`.
    const cases: [Vec3, Vec3, number][] = [
      [[8, 1, -2], normalize([-0.4, 0.8, 0.3]), 12],
      [[4, 0, 0], normalize([0.2, 1, 0]), 9],
      [[2.5, 0.3, 0], normalize([1, 0.2, 0.1]), 15],
      [[5, 0, 0], normalize([-1, 0.7, 0]), 4],
      [[4, 0, 0], [1, 0, 0], 6],
      [[7, 0, 0], [-1, 0, 0], 2.5],
    ];
    for (const [from, dir, T] of cases) {
      const l = shootLight(from, dir);
      const k = l.k;
      expect(advanceLight(l, T)).toBe('moving');
      const { sent } = seenLight(seenMap(norm(l.x)), l.x, from)[0]!;
      // as for the direction above; |k| at the source is of order 1
      expect(norm(sub(sent, scale(k, 1 / norm(l.k)))) / norm(sent)).toBeLessThan(5e-7);
    }
  });

  it('shifts frequencies as clocks at rest demand: √((1 − 2/r₁)/(1 − 2/r₂))', () => {
    const eye: Vec3 = [0, 5, 15];
    const p: Vec3 = [3, 0, -1];
    const { n, sent } = seenLight(seenMap(norm(eye)), eye, p)[0]!;
    const P = celerity(restBeta(p));
    const beta = restBeta(eye);
    const D = (gammaOf(beta) * (1 + dot(beta, n))) / (Math.hypot(1, ...P) * norm(sent) - dot(P, sent));
    // 1e-10 per step over some hundred steps, times the shift's own sensitivity (order 1)
    expect(Math.abs(D - Math.sqrt((1 - 2 / norm(p)) / (1 - 2 / norm(eye))))).toBeLessThan(1e-7);
  });

  it('ends at the centre', () => {
    const l = shootLight([4, 0, 0], [-1, 0, 0]);
    expect(advanceLight(l, 50)).toBe('centre');
    // Straight in: dr/dT = −1 − √(2/r), so T = ∫ dr/(1 + √(2/r)) from 0.02 to 4 with s = √r: [r − 2√2·s + 4·ln(s + √2)].
    const F = (r: number): number => r - 2 * Math.SQRT2 * Math.sqrt(r) + 4 * Math.log(Math.sqrt(r) + Math.SQRT2);
    expect(Math.abs(l.T - (F(4) - F(0.02)))).toBeLessThan(1e-8);
    const T = l.T;
    expect(advanceLight(l, 1)).toBe('centre');
    expect(l.T).toBe(T);
  });
});
