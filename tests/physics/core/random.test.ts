import { describe, expect, it } from 'vitest';
import { nextNormalPair, nextRandom, randomState, type RandomState } from '../../../src/physics/core/random';
import { expectNear, mulberry32 } from '../helpers';

/**
 * The state whose next draw is exactly 0. Mulberry32 first adds 0x6d2b79f5 to the state; if the sum is 0 (mod 2³²),
 * every product in the output function is 0. So s = 2³² − 0x6d2b79f5.
 */
const ZERO_NEXT = (0x100000000 - 0x6d2b79f5) >>> 0;

describe('randomState', () => {
  it('is the seed as an unsigned 32-bit integer', () => {
    for (const seed of [0, 1, 12345, -1, -7, 0xffffffff, 2 ** 32 + 5]) {
      expect(randomState(seed).s).toBe(seed >>> 0);
    }
  });
});

describe('nextRandom', () => {
  it('gives the same sequence as the mulberry32 of the test helpers', () => {
    for (const seed of [0, 1, 42, 0xdeadbeef, -5, ZERO_NEXT]) {
      const r = randomState(seed);
      const ref = mulberry32(seed);
      for (let i = 0; i < 1000; i++) expect(nextRandom(r)).toBe(ref());
    }
  });

  it('returns multiples of 2⁻³² in [0, 1) and keeps the state an unsigned 32-bit integer', () => {
    const r = randomState(7);
    for (let i = 0; i < 10000; i++) {
      const u = nextRandom(r);
      expect(u >= 0 && u < 1).toBe(true);
      expect(Number.isInteger(u * 4294967296)).toBe(true);
      expect(r.s).toBe(r.s >>> 0);
    }
  });

  it('continues from a copied state', () => {
    const r = randomState(2024);
    for (let i = 0; i < 137; i++) nextRandom(r);
    const copy: RandomState = JSON.parse(JSON.stringify(r)) as RandomState;
    for (let i = 0; i < 100; i++) expect(nextRandom(copy)).toBe(nextRandom(r));
    expect(copy.s).toBe(r.s);
  });

  it('is uniform (mean and χ² over 64 bins)', () => {
    const r = randomState(99);
    const N = 640000;
    const bins = new Float64Array(64);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const u = nextRandom(r);
      sum += u;
      bins[Math.floor(u * 64)]++;
    }
    // Mean of N uniforms: standard error 1/√(12N). Five standard errors.
    expectNear(sum / N, 0.5, 5 / Math.sqrt(12 * N), 'mean');
    let chi2 = 0;
    for (const b of bins) chi2 += (b - N / 64) ** 2 / (N / 64);
    // χ² with 63 degrees of freedom. Wilson–Hilferty quantile at 4.5 standard deviations (p ≈ 3e-6).
    const d = 63;
    expect(chi2).toBeLessThan(d * (1 - 2 / (9 * d) + 4.5 * Math.sqrt(2 / (9 * d))) ** 3);
  });
});

describe('nextNormalPair', () => {
  it('uses exactly two draws and continues from a copied state', () => {
    const r = randomState(5);
    const ref = randomState(5);
    for (let i = 0; i < 100; i++) {
      const copy = { s: r.s };
      const pair = nextNormalPair(r);
      expect(nextNormalPair(copy)).toEqual(pair);
      nextRandom(ref);
      nextRandom(ref);
      expect(r.s).toBe(ref.s);
    }
  });

  it('is finite also when either draw is exactly 0', () => {
    expect(mulberry32(ZERO_NEXT)()).toBe(0); // precondition
    // The first draw is 0, then the second draw is 0.
    for (const s of [ZERO_NEXT, (ZERO_NEXT - 0x6d2b79f5) >>> 0]) {
      const [a, b] = nextNormalPair({ s });
      expect(Number.isFinite(a) && Number.isFinite(b), `state ${s}: [${a}, ${b}]`).toBe(true);
    }
  });

  it('has the moments of two independent standard normals', () => {
    const r = randomState(31415);
    const N = 200000;
    const m1 = [0, 0];
    const m2 = [0, 0];
    const m4 = [0, 0];
    const within = [0, 0];
    let xy = 0;
    let x2y2 = 0;
    for (let i = 0; i < N; i++) {
      const p = nextNormalPair(r);
      for (let c = 0; c < 2; c++) {
        expect(Number.isFinite(p[c])).toBe(true);
        m1[c] += p[c];
        m2[c] += p[c] ** 2;
        m4[c] += p[c] ** 4;
        if (Math.abs(p[c]) < 1) within[c]++;
      }
      xy += p[0] * p[1];
      x2y2 += p[0] ** 2 * p[1] ** 2;
    }
    // Standard errors for N samples, each allowed five of them: Var x = 1, Var x² = 3 − 1 = 2,
    // Var x⁴ = E x⁸ − 9 = 105 − 9 = 96, Var xy = 1, Var x²y² = 3·3 − 1 = 8.
    const se = (v: number) => 5 * Math.sqrt(v / N);
    const q = 0.6826894921370859; // P(|x| < 1)
    for (let c = 0; c < 2; c++) {
      expectNear(m1[c] / N, 0, se(1), `mean ${c}`);
      expectNear(m2[c] / N, 1, se(2), `variance ${c}`);
      expectNear(m4[c] / N, 3, se(96), `fourth moment ${c}`);
      expectNear(within[c] / N, q, se(q * (1 - q)), `share within one standard deviation ${c}`);
    }
    expectNear(xy / N, 0, se(1), 'correlation');
    expectNear(x2y2 / N, 1, se(8), 'correlation of the squares');
  });
});
