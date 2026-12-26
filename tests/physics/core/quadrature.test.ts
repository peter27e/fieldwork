import { describe, expect, it } from 'vitest';
import { adaptiveCells, adaptiveGK, gaussLegendre, integrateGL, integratePieces } from '../../../src/physics/core/quadrature';
import { EPS, expectNear, expectRel, mulberry32 } from '../helpers';

/** Legendre P_n(x) and P_n′(x) by the three-term recurrence (independent of the module). */
function legendre(n: number, x: number): { p: number; dp: number } {
  let p0 = 1;
  let p1 = x;
  if (n === 0) return { p: 1, dp: 0 };
  for (let k = 1; k < n; k++) {
    const p2 = ((2 * k + 1) * x * p1 - k * p0) / (k + 1);
    p0 = p1;
    p1 = p2;
  }
  // P_n′ = n·(x·P_n − P_{n−1})/(x² − 1), valid for |x| < 1.
  return { p: p1, dp: (n * (x * p1 - p0)) / (x * x - 1) };
}

const factorial = (n: number): number => (n <= 1 ? 1 : n * factorial(n - 1));

describe('gaussLegendre', () => {
  const sizes = [1, 2, 3, 4, 5, 8, 13, 16, 20, 32, 64];

  it('matches the textbook rules for n = 1, 2, 3', () => {
    const g1 = gaussLegendre(1);
    // The single node is 0 (the root of P₁ = x); any sane algorithm gives it to ~ε.
    expectNear(g1.nodes[0], 0, 1e-15, 'n=1 node');
    expectNear(g1.weights[0], 2, 4 * EPS, 'n=1 weight');

    const g2 = gaussLegendre(2);
    const n2 = Array.from(g2.nodes as Float64Array).sort((a: number, b: number) => a - b);
    // Nodes ±1/√3, weights 1 (round-off only).
    expectNear(n2[0], -1 / Math.sqrt(3), 4 * EPS, 'n=2 node');
    expectNear(n2[1], 1 / Math.sqrt(3), 4 * EPS, 'n=2 node');
    for (const w of g2.weights) expectNear(w, 1, 4 * EPS, 'n=2 weight');

    const g3 = gaussLegendre(3);
    const idx = [0, 1, 2].sort((a: number, b: number) => g3.nodes[a] - g3.nodes[b]);
    const x = idx.map((i) => g3.nodes[i]);
    const w = idx.map((i) => g3.weights[i]);
    // Nodes 0, ±√(3/5); weights 8/9, 5/9.
    expectNear(x[0], -Math.sqrt(0.6), 4 * EPS, 'n=3 node');
    expectNear(x[1], 0, 4 * EPS, 'n=3 node');
    expectNear(x[2], Math.sqrt(0.6), 4 * EPS, 'n=3 node');
    expectNear(w[0], 5 / 9, 4 * EPS, 'n=3 weight');
    expectNear(w[1], 8 / 9, 4 * EPS, 'n=3 weight');
    expectNear(w[2], 5 / 9, 4 * EPS, 'n=3 weight');
  });

  for (const n of sizes) {
    it(`n = ${n}: nodes are the roots of P_n, weights follow 2/((1 − x²)·P_n′²), sum 2, symmetric`, () => {
      const { nodes, weights } = gaussLegendre(n);
      expect(nodes.length).toBe(n);
      expect(weights.length).toBe(n);
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const x = nodes[i];
        expect(Math.abs(x)).toBeLessThan(1);
        const { p, dp } = legendre(n, x);
        // A node accurate to ~ε moves P_n by |P_n′|·ε ≤ n(n+1)/2·ε; the recurrence adds ~n·ε.
        expect(Math.abs(p)).toBeLessThanOrEqual(8 * EPS * n * (n + 1));
        if (n > 1) {
          const wExact = 2 / ((1 - x * x) * dp * dp);
          // Weight formula evaluated with P_n′ that carries ~n·ε relative error.
          expectRel(weights[i], wExact, 16 * n * EPS, `weight ${i}`);
        }
        expect(weights[i]).toBeGreaterThan(0);
        sum += weights[i];
      }
      expectNear(sum, 2, 4 * n * EPS, 'Σ weights');
      // Symmetry: the sorted nodes satisfy x_i = −x_{n−1−i} with equal weights.
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => nodes[a] - nodes[b]);
      for (let i = 0; i < n; i++) {
        const a = order[i];
        const b = order[n - 1 - i];
        expectNear(nodes[a], -nodes[b], 8 * EPS, 'node symmetry');
        expectRel(weights[a], weights[b], 16 * n * EPS, 'weight symmetry');
      }
    });

    it(`n = ${n}: exact for monomials up to degree 2n − 1`, () => {
      const { nodes, weights } = gaussLegendre(n);
      for (let k = 0; k <= 2 * n - 1; k++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += weights[i] * nodes[i] ** k;
        const exact = k % 2 === 0 ? 2 / (k + 1) : 0;
        // n positive terms bounded by the weights (Σw = 2): round-off ≲ 2·n·ε.
        expectNear(s, exact, 4 * n * EPS, `∫x^${k}`);
      }
    });
  }

  for (const n of [2, 3, 4, 6]) {
    it(`n = ${n}: misses ∫x^(2n) by exactly the Gauss error term (so it really is an n-point rule)`, () => {
      const { nodes, weights } = gaussLegendre(n);
      let s = 0;
      for (let i = 0; i < n; i++) s += weights[i] * nodes[i] ** (2 * n);
      // E_n[f] = 2^(2n+1)·(n!)⁴ / ((2n+1)·((2n)!)³) · f^(2n)(ξ), and f^(2n) = (2n)! for f = x^(2n).
      const errTerm = (2 ** (2 * n + 1) * factorial(n) ** 4) / ((2 * n + 1) * factorial(2 * n) ** 2);
      // errTerm is 0.18, 0.023, 1.9e-3, 7e-6 for n = 2, 3, 4, 6; the quadrature sum and 2/(2n + 1) carry
      // round-off of a few ε each (Σw = 2, |x| < 1), so 1e-14 absolute still resolves errTerm at n = 6
      // to ~1e-9 relative and rejects a rule with any other number of points.
      expectNear(2 / (2 * n + 1) - s, errTerm, 1e-14, 'Gauss error term');
    });
  }
});

describe('integrateGL', () => {
  it('is exact for a random polynomial of degree 2n − 1 on an arbitrary interval', () => {
    const rand = mulberry32(7);
    for (const n of [3, 5, 10]) {
      const deg = 2 * n - 1;
      const c = Array.from({ length: deg + 1 }, () => rand() * 2 - 1);
      const f = (x: number) => c.reduce((acc, ck, k) => acc + ck * x ** k, 0);
      const F = (x: number) => c.reduce((acc, ck, k) => acc + (ck * x ** (k + 1)) / (k + 1), 0);
      const a = -0.5;
      const b = 1.3;
      // Terms reach |x|^(2n) ≤ 1.3^20 ≈ 190; round-off ~ n·ε times that scale.
      const scale = c.reduce((acc, ck, k) => acc + Math.abs(ck) * 1.3 ** (k + 1), 0);
      expectNear(integrateGL(f, a, b, n), F(b) - F(a), 16 * n * EPS * scale, `degree ${deg}`);
    }
  });

  it('integrates sin over [0, π] to 2 with 10 points', () => {
    // GL error ~ (b−a)^(2n+1)·(n!)⁴/((2n+1)·((2n)!)³)·max|f^(2n)| ≈ 1e-19 for n = 10: round-off only.
    expectNear(integrateGL(Math.sin, 0, Math.PI, 10), 2, 1e-14, '∫ sin');
  });
});

describe('adaptiveGK', () => {
  interface Case {
    name: string;
    f: (x: number) => number;
    a: number;
    b: number;
    exact: number;
    /** ∫|f|, sets the unavoidable round-off floor. */
    absIntegral: number;
    tol: number;
  }
  const eps = 1e-4; // Lorentzian half-width², peak height 1/eps = 1e4
  const cases: Case[] = [
    { name: 'smooth e^x', f: Math.exp, a: 0, b: 1, exact: Math.E - 1, absIntegral: Math.E - 1, tol: 1e-12 },
    {
      name: 'sharp Lorentzian peak 1/(1e-4 + (x − 0.3)²)',
      f: (x) => 1 / (eps + (x - 0.3) ** 2),
      a: 0,
      b: 1,
      exact: (Math.atan(0.7 / Math.sqrt(eps)) + Math.atan(0.3 / Math.sqrt(eps))) / Math.sqrt(eps),
      absIntegral: 310,
      tol: 1e-8,
    },
    {
      name: 'endpoint singularity √x',
      f: Math.sqrt,
      a: 0,
      b: 1,
      exact: 2 / 3,
      absIntegral: 2 / 3,
      tol: 1e-10,
    },
    {
      name: 'kink |x − 1/3|',
      f: (x) => Math.abs(x - 1 / 3),
      a: 0,
      b: 1,
      exact: 5 / 18,
      absIntegral: 5 / 18,
      tol: 1e-10,
    },
    {
      // ∫₀^b e^(−x)·cos(kx) dx = Re[(1 − e^(−(1−ik)·b))/(1 − ik)]
      name: 'oscillatory e^(−x)·cos(25x) on [0, 6]',
      f: (x) => Math.exp(-x) * Math.cos(25 * x),
      a: 0,
      b: 6,
      exact: (() => {
        const k = 25;
        const b = 6;
        // (A + i·B)/(1 − ik) with A = 1 − e^(−b)·cos kb, B = −e^(−b)·sin kb; Re = (A − k·B)/(1 + k²)
        const A = 1 - Math.exp(-b) * Math.cos(k * b);
        const B = -Math.exp(-b) * Math.sin(k * b);
        return (A - k * B) / (1 + k * k);
      })(),
      absIntegral: 0.64,
      tol: 1e-11,
    },
  ];

  for (const c of cases) {
    it(`${c.name}: reaches tol ${c.tol} with an honest error estimate`, () => {
      let calls = 0;
      const f = (x: number) => {
        calls++;
        return c.f(x);
      };
      const r = adaptiveGK(f, c.a, c.b, c.tol);
      const actual = Math.abs(r.value - c.exact);
      // Round-off floor of summing ~evaluations terms: a few ε times ∫|f| (times a margin of 64).
      const floor = 64 * EPS * c.absIntegral;
      expect(actual, `actual error ${actual} above tol ${c.tol}`).toBeLessThanOrEqual(c.tol);
      expect(r.error, `claimed error ${r.error} above tol`).toBeLessThanOrEqual(c.tol);
      expect(actual, `actual error ${actual} > claimed ${r.error}: dishonest estimate`).toBeLessThanOrEqual(
        r.error + floor,
      );
      expect(r.error).toBeGreaterThanOrEqual(0);
      expect(r.evaluations).toBe(calls);
    });
  }

  it('does not waste work on a smooth integrand (one or a few K15 panels)', () => {
    const r = adaptiveGK(Math.cos, 0, 1, 1e-10);
    expectNear(r.value, Math.sin(1), 1e-10, '∫ cos');
    // G7/K15 on a single panel already resolves cos to ~1e-16; allow a few panels of slack.
    expect(r.evaluations).toBeLessThanOrEqual(5 * 15);
  });

  it('subdivides where needed: the Lorentzian needs more evaluations than e^x', () => {
    const smooth = adaptiveGK(Math.exp, 0, 1, 1e-8).evaluations;
    const peaked = adaptiveGK((x: number) => 1 / (eps + (x - 0.3) ** 2), 0, 1, 1e-8).evaluations;
    expect(peaked).toBeGreaterThan(3 * smooth);
  });

  it('never claims far less than it is off by, wherever a kink or a weaker singularity lies', () => {
    // f = max(0, x − s)^p, looked at with a single panel (no tolerance asks for more). As s moves, the difference of two rules passes zero more
    // than ten times, and a panel that is judged by it alone is then taken for finished: off by up to 4e-4 for p = 1.5. One panel cannot tell where
    // within a gap between its nodes s lies, so the claim may fall short a little: 3.8 times at most in steps of 1e-5, for p = 1.
    for (const p of [1, 1.5, 2.5]) {
      let worst = { ratio: 0, s: 0 };
      for (let i = 0; i <= 20_000; i++) {
        const s = 0.95 * (i / 10_000 - 1);
        const r = adaptiveGK((x) => (x > s ? (x - s) ** p : 0), -1, 1, Infinity);
        const ratio = Math.abs(r.value - (1 - s) ** (p + 1) / (p + 1)) / r.error;
        if (ratio > worst.ratio) worst = { ratio, s };
      }
      expect(worst.ratio, `p = ${p}, s = ${worst.s}: true error over claimed error`).toBeLessThan(5);
    }
  });

  it('begins with as many panels as asked for: one alone cannot see what lies between its nodes', () => {
    // A bump from 0.014 to 0.194 on [−1, 1]; the nodes of a single panel next to it are 0 and 0.208. ∫(1 − (x/w)²)² dx = 16/15·w.
    const f = (x: number) => Math.max(0, 1 - ((x - 0.104) / 0.09) ** 2) ** 2;
    expect(adaptiveGK(f, -1, 1, 1e-9)).toEqual({ value: 0, error: 0, evaluations: 15 });
    const r = adaptiveGK(f, -1, 1, 1e-9, 16);
    expectNear(r.value, (16 / 15) * 0.09, 1e-9, 'with 16 panels');
    expect(r.error).toBeLessThanOrEqual(1e-9);
  });

  it('stops where rounding sets the limit, however little is asked for', () => {
    // 1000·cos x is known to about 1e-13. Halving does not make that better: the estimates of the two halves add up to the same again, so it went on to 2000 panels.
    const r = adaptiveGK((x) => 1000 * Math.cos(x), 0, 2 * Math.PI, 1e-15);
    expect(r.evaluations).toBeLessThan(1000);
    // 50ε of ∫|f| dx = 4000, the limit that QUADPACK sets as well
    expect(r.error).toBeLessThanOrEqual(50 * EPS * 4000);
    expectNear(r.value, 0, 50 * EPS * 4000, 'whole turn');
  });
});

describe('adaptiveCells', () => {
  /** ∫₀¹ exp(−(x − c)²/(2w²)) dx. */
  const bell = (c: number, w: number): number => integrateGL((x) => Math.exp(-((x - c) ** 2) / (2 * w * w)), Math.max(0, c - 9 * w), Math.min(1, c + 9 * w), 60);

  it('is exact for polynomials up to degree 11 in each direction', () => {
    // six Gauss points a side; 1e-15 per term, 36 terms
    expectNear(adaptiveCells((x) => (y) => x ** 11 * y ** 11, 1, 1, 1e-12), 1 / 144, 1e-14, 'x¹¹·y¹¹');
    expectNear(adaptiveCells((x) => (y) => 1 + x * y ** 2, 3, 2, 1e-12), 1 + 1 / 6, 1e-14, '1 + x·y²');
  });

  it.each([[0.5, 0.5, 0.1], [0.5, 0.5, 0.02], [0.31, 0.77, 0.02], [0.25, 0.125, 0.03], [0.999, 0.4, 0.02]])('finds a narrow bell at (%f, %f) of width %f', (cx, cy, w) => {
    let calls = 0;
    const got = adaptiveCells((x) => (y) => (calls++, Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * w * w))), 8, 8, 1e-10);
    // each cell is good to its tolerance; about a hundred cells hold something
    expectNear(got, bell(cx, w) * bell(cy, w), 1e-8, 'bell');
    // a uniform grid as fine as the bell needs would take (6/(3·w))² ≥ 10 000 points for w = 0.02
    expect(calls).toBeLessThan(40_000);
  });

  it('a function that changes in one direction only is refined in that direction only', () => {
    let calls = 0;
    const got = adaptiveCells((x) => () => (calls++, Math.exp(-((x - 0.4) ** 2) / (2 * 0.01 ** 2))), 4, 1, 1e-10);
    expectNear(got, bell(0.4, 0.01), 1e-8, 'ridge');
    expect(calls).toBeLessThan(36 * 60);
  });

  it('ends also for a function no refinement can resolve', () => {
    let calls = 0;
    const got = adaptiveCells((x) => (y) => (calls++, Math.sin(1e9 * x + 1e8 * y)), 1, 1, 1e-14, 500);
    expect(Number.isFinite(got)).toBe(true);
    expect(calls).toBeLessThanOrEqual(36 * 2000); // each of 500 divisions makes at most four cells
  });
});

describe('integratePieces', () => {
  it('is exact to the tolerance where f has kinks and square-root ends at the points, with few evaluations', () => {
    // ∫₋₁¹ √(1 − x²) dx = π/2, plus |x − 0.3| from −1 to 1: (1.3² + 0.7²)/2
    const f = (x: number) => Math.sqrt(Math.max(0, 1 - x * x)) + Math.abs(x - 0.3);
    const exact = Math.PI / 2 + (1.3 ** 2 + 0.7 ** 2) / 2;
    const r = integratePieces(f, [-1, 0.3, 1], 1e-12);
    expectNear(r.value, exact, 1e-12, 'half disc and kink');
    // an honest estimate; the sum itself rounds at a few ε
    expect(Math.abs(r.value - exact)).toBeLessThanOrEqual(r.error + 8 * EPS * exact);
    // Smooth in the variable of the pieces, so a few panels do; adaptiveGK alone halves its way to each end and to the kink.
    expect(r.evaluations).toBeLessThanOrEqual(2 * 7 * 15);
    expect(adaptiveGK(f, -1, 1, 1e-12).evaluations).toBeGreaterThan(5 * r.evaluations);
  });

  it('leaves the tolerance to the pieces that need it', () => {
    // only the first of 20 pieces needs more than one panel
    const f = (x: number) => (x < 1 ? Math.abs(x - 0.37) ** 1.5 : 0);
    const alone = integratePieces(f, [0, 1], 1e-9);
    const all = integratePieces(f, Array.from({ length: 21 }, (_, i) => i), 1e-9);
    expectNear(all.value, (0.37 ** 2.5 + 0.63 ** 2.5) / 2.5, 1e-9, 'sum of the pieces');
    expect(all.evaluations).toBe(alone.evaluations + 19 * 15);
  });

  it('a single point or an empty piece costs nothing and gives 0', () => {
    for (const points of [[2], [2, 2]]) expect(integratePieces(Math.exp, points, 1e-12)).toEqual({ value: 0, error: 0, evaluations: 0 });
  });
});
