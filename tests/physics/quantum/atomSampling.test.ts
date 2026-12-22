import { describe, expect, it } from 'vitest';
import { randomState } from '../../../src/physics/core/random';
import { PositionSampler, profile, radiusHolding } from '../../../src/physics/quantum/atomSampling';
import { meanPosition, normaliseComponents, orbital, superposition, type Component } from '../../../src/physics/quantum/hydrogen';

const one = (n: number, l: number, m: number, re = 1, im = 0): Component => ({ n, l, m, re, im });
const N = 20000;
const draw = (cs: Component[], t = 0, seed = 5, count = N) => {
  const s = new PositionSampler(cs);
  const rng = randomState(seed);
  return Array.from({ length: count }, () => s.draw(t, rng));
};
/** Largest distance between the sampled and the exact distribution. For N points it stays below 1.95/√N with probability 99.9 % (Kolmogorov). */
const ks = (values: number[], cdf: (x: number) => number): number => {
  const v = [...values].sort((a, b) => a - b);
  return v.reduce((d, x, i) => Math.max(d, Math.abs(cdf(x) - i / v.length), Math.abs(cdf(x) - (i + 1) / v.length)), 0);
};
const KS = 1.95 / Math.sqrt(N);

describe('profile', () => {
  it('times e^(imφ) is the orbital', () => {
    for (const [n, l, m] of [[1, 0, 0], [3, 2, 1], [4, 3, -2], [7, 6, 6]] as const) {
      for (const [r, th, ph] of [[0.7, 0.4, 1], [9, 2.2, -2.5]] as const) {
        const f = profile({ n, l, m }, r, th);
        const v = orbital(n, l, m, [r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph), r * Math.cos(th)]);
        // rounding of a few dozen operations on numbers of size |ψ| ≤ 1
        expect(Math.abs(v[0] - f * Math.cos(m * ph))).toBeLessThan(1e-14);
        expect(Math.abs(v[1] - f * Math.sin(m * ph))).toBeLessThan(1e-14);
      }
    }
  });
});

describe('PositionSampler', () => {
  it('1s: the distance follows 1 − e^(−2r)·(1 + 2r + 2r²), the direction is uniform', () => {
    const p = draw([one(1, 0, 0)]);
    expect(ks(p.map((q) => Math.hypot(...q)), (r) => 1 - Math.exp(-2 * r) * (1 + 2 * r + 2 * r * r))).toBeLessThan(KS);
    expect(ks(p.map((q) => q[2] / Math.hypot(...q)), (c) => (1 + c) / 2)).toBeLessThan(KS);
    expect(ks(p.map((q) => Math.atan2(q[1], q[0])), (a) => 0.5 + a / (2 * Math.PI))).toBeLessThan(KS);
  });

  it('2p, m = 0: cosθ follows (1 + c³)/2', () => {
    expect(ks(draw([one(2, 1, 0)]).map((q) => q[2] / Math.hypot(...q)), (c) => (1 + c ** 3) / 2)).toBeLessThan(KS);
  });

  it('m = +1 and m = −1 together: φ follows the interference (1 + sin 2φ/2φ …)', () => {
    // (Y₁₋₁ − Y₁₁)/√2 is the 2p_x orbital: density ∝ cos²φ, so the distribution is ½ + φ/2π + sin 2φ/4π
    const p = draw(normaliseComponents([one(2, 1, -1), one(2, 1, 1, -1)]));
    expect(ks(p.map((q) => Math.atan2(q[1], q[0])), (a) => 0.5 + a / (2 * Math.PI) + Math.sin(2 * a) / (4 * Math.PI))).toBeLessThan(KS);
  });

  it('a beating mixture: the mean of the points is ⟨r⟩ at that moment', () => {
    const cs = normaliseComponents([one(1, 0, 0), one(2, 1, 0, 0.8, 0.3), one(2, 1, 1, 0, 0.6)]);
    for (const t of [0, 3.1, 9]) {
      const p = draw(cs, t, 11);
      const want = meanPosition(cs, t);
      for (const k of [0, 1, 2] as const) {
        const mean = p.reduce((s, q) => s + q[k], 0) / N;
        const sd = Math.sqrt(p.reduce((s, q) => s + (q[k] - mean) ** 2, 0) / N);
        expect(Math.abs(mean - want[k]), `t = ${t}, axis ${k}`).toBeLessThan((4 * sd) / Math.sqrt(N)); // four standard errors
      }
    }
  });

  it('nothing is found where parts cancel', () => {
    // 2s and 2p₀ of equal size: compare the shares above and below the nucleus with the integral of |ψ|²
    const cs = normaliseComponents([one(2, 0, 0), one(2, 1, 0)]);
    let up = 0;
    let all = 0;
    const h = 0.25;
    for (let x = h / 2; x < 25; x += h) {
      for (let z = -25 + h / 2; z < 25; z += h) {
        const v = superposition(cs, 0, [x, 0, z]);
        const w = (v[0] ** 2 + v[1] ** 2) * x;
        all += w;
        if (z > 0) up += w;
      }
    }
    const share = draw(cs).filter((q) => q[2] > 0).length / N;
    // four standard errors of a share, 0.5/√N each, plus 1e-3 for the midpoint sum
    expect(Math.abs(share - up / all)).toBeLessThan(2 / Math.sqrt(N) + 1e-3);
  });

  it('is repeatable and refuses an empty state', () => {
    expect(draw([one(3, 1, 0)], 0, 9, 5)).toEqual(draw([one(3, 1, 0)], 0, 9, 5));
    expect(() => new PositionSampler([])).toThrow(RangeError);
  });
});

describe('radiusHolding', () => {
  it('1s: the closed form; more probability needs a larger ball', () => {
    const r = radiusHolding([one(1, 0, 0)], 0.999);
    // the piecewise linear table is off by the density's slope times bin²/8: (30/2048)²/8 ≈ 3e-5 in probability at most
    expect(Math.abs(1 - Math.exp(-2 * r) * (1 + 2 * r + 2 * r * r) - 0.999)).toBeLessThan(3e-5);
    expect(radiusHolding([one(5, 0, 0)], 0.9)).toBeLessThan(radiusHolding([one(5, 0, 0)], 0.99));
  });
});
