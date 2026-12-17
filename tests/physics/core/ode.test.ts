import { describe, expect, it } from 'vitest';
import { dopri5Step, rk4Step, type Deriv } from '../../../src/physics/core/ode';
import { EPS, expectNear, observedOrder } from '../helpers';

/** Test problems with closed-form solutions. All are non-autonomous or nonlinear on purpose. */
interface Problem {
  name: string;
  f: Deriv;
  t0: number;
  y0: number[];
  T: number;
  exact: (t: number) => number[];
}

const problems: Problem[] = [
  {
    // y′ = cos(t)·y  ⇒  y = y₀·exp(sin t − sin t₀). Non-autonomous: catches wrong stage times.
    name: 'y′ = cos(t)·y',
    f: (t: number, y: Float64Array, d: Float64Array) => {
      d[0] = Math.cos(t) * y[0];
    },
    t0: 0.3,
    y0: [1.5],
    T: 2,
    exact: (t) => [1.5 * Math.exp(Math.sin(t) - Math.sin(0.3))],
  },
  {
    // Logistic y′ = y·(1 − y) from y(0) = 0.1  ⇒  y = 1/(1 + 9·e^(−t)). Nonlinear.
    // (Not Riccati y′ = 1 + y² on [0, 1]: there the leading global error constant nearly
    // vanishes and the observed order is meaningless.)
    name: 'y′ = y·(1 − y)',
    f: (_t: number, y: Float64Array, d: Float64Array) => {
      d[0] = y[0] * (1 - y[0]);
    },
    t0: 0,
    y0: [0.1],
    T: 4,
    exact: (t) => [1 / (1 + 9 * Math.exp(-t))],
  },
  {
    // Forced oscillator x″ = −x + cos(2t), x(0) = 1, x′(0) = 0
    // ⇒ x = (4/3)·cos t − (1/3)·cos 2t. Two components, non-autonomous.
    name: 'x″ = −x + cos 2t',
    f: (t: number, y: Float64Array, d: Float64Array) => {
      d[0] = y[1];
      d[1] = -y[0] + Math.cos(2 * t);
    },
    t0: 0,
    y0: [1, 0],
    T: 3,
    exact: (t) => [
      (4 / 3) * Math.cos(t) - (1 / 3) * Math.cos(2 * t),
      -(4 / 3) * Math.sin(t) + (2 / 3) * Math.sin(2 * t),
    ],
  },
];

type Stepper = (f: Deriv, t: number, y: Float64Array, h: number, out: Float64Array) => void;

const rk4: Stepper = rk4Step;
const dp5: Stepper = (f, t, y, h, out) => dopri5Step(f, t, y, h, out, new Float64Array(y.length));

/** Integrate with N equal steps and return the max-norm global error at t₀ + T. */
function globalError(step: Stepper, p: Problem, N: number): number {
  const h = p.T / N;
  let y = Float64Array.from(p.y0);
  let out = new Float64Array(y.length);
  for (let i = 0; i < N; i++) {
    step(p.f, p.t0 + i * h, y, h, out);
    [y, out] = [out, y];
  }
  const ex = p.exact(p.t0 + p.T);
  return Math.max(...ex.map((v, i) => Math.abs(y[i] - v)));
}

describe('rk4Step', () => {
  it('integrates y′ = 4t³ exactly in one step (RK4 reduces to Simpson’s rule, exact for cubics)', () => {
    const f: Deriv = (t: number, _y: Float64Array, d: Float64Array) => {
      d[0] = 4 * t ** 3;
    };
    const t0 = 0.7;
    const h = 0.9;
    const out = new Float64Array(1);
    rk4Step(f, t0, Float64Array.of(2), h, out);
    const exact = 2 + (t0 + h) ** 4 - t0 ** 4;
    // Only round-off: a handful of operations on numbers of size ~ 10.
    expectNear(out[0], exact, 16 * EPS * 10, 'RK4 on a cubic');
  });

  it('leaves the input state untouched and writes the result into out', () => {
    const p = problems[2];
    const y = Float64Array.from(p.y0);
    const out = new Float64Array(2);
    rk4Step(p.f, 0, y, 0.1, out);
    expect(Array.from(y)).toEqual(p.y0);
    expect(out[0]).not.toBe(0);
  });

  for (const p of problems) {
    it(`shows 4th-order convergence on ${p.name} (halving h cuts the error ~16×)`, () => {
      const e1 = globalError(rk4, p, 20);
      const e2 = globalError(rk4, p, 40);
      const e3 = globalError(rk4, p, 80);
      // Global error = C·h⁴ + O(h⁵): the observed order between successive halvings must be 4
      // up to the O(h) correction, which is < 5 % of the order at these step sizes.
      expect(observedOrder(e1, e2)).toBeGreaterThan(3.8);
      expect(observedOrder(e1, e2)).toBeLessThan(4.2);
      expect(observedOrder(e2, e3)).toBeGreaterThan(3.85);
      expect(observedOrder(e2, e3)).toBeLessThan(4.15);
      // Sanity: the errors are far above round-off, so the orders are meaningful.
      expect(e3).toBeGreaterThan(1e-12);
    });
  }
});

describe('dopri5Step', () => {
  it('integrates y′ = 5t⁴ exactly in one step (5th-order weights are exact for quartic quadrature)', () => {
    const f: Deriv = (t: number, _y: Float64Array, d: Float64Array) => {
      d[0] = 5 * t ** 4;
    };
    const t0 = 0.4;
    const h = 0.8;
    const out = new Float64Array(1);
    const err = new Float64Array(1);
    dopri5Step(f, t0, Float64Array.of(-1), h, out, err);
    const exact = -1 + (t0 + h) ** 5 - t0 ** 5;
    // Round-off only: 7 stages, terms of size ≲ 10.
    expectNear(out[0], exact, 32 * EPS * 10, 'DOPRI5 on a quartic');
  });

  it('reports zero error on y′ = 4t³, where the 4th- and 5th-order solutions are both exact', () => {
    const f: Deriv = (t: number, _y: Float64Array, d: Float64Array) => {
      d[0] = 4 * t ** 3;
    };
    const out = new Float64Array(1);
    const err = new Float64Array(1);
    dopri5Step(f, 0.2, Float64Array.of(3), 0.7, out, err);
    // Both embedded solutions are exact for a cubic integrand; their difference is round-off.
    expect(Math.abs(err[0])).toBeLessThan(32 * EPS * 10);
    expectNear(out[0], 3 + 0.9 ** 4 - 0.2 ** 4, 32 * EPS * 10, 'DOPRI5 on a cubic');
  });

  for (const p of problems) {
    it(`shows 5th-order global convergence on ${p.name} (halving h cuts the error ~32×)`, () => {
      const e1 = globalError(dp5, p, 20);
      const e2 = globalError(dp5, p, 40);
      const e3 = globalError(dp5, p, 80);
      // Global error = C₅·h⁵ + C₆·h⁶. DOPRI5's 5th-order error constants are deliberately tiny,
      // so the h⁶ term still lifts the observed order noticeably above 5 at these step sizes
      // (it approaches 5 from above as h → 0). The window [4.7, 5.5] excludes 4 (wrong weights
      // or returning the embedded solution) and 6.
      expect(observedOrder(e1, e2)).toBeGreaterThan(4.7);
      expect(observedOrder(e1, e2)).toBeLessThan(5.5);
      expect(observedOrder(e2, e3)).toBeGreaterThan(4.7);
      expect(observedOrder(e2, e3)).toBeLessThan(5.5);
      // Errors well above round-off (~N·ε), so the orders are meaningful.
      expect(e3).toBeGreaterThan(1e-13);
    });
  }

  for (const p of problems) {
    it(`returns an honest local error estimate of order h⁵ on ${p.name}`, () => {
      // One step from the exact state at t₁ = t₀ + T/3.
      const t1 = p.t0 + p.T / 3;
      const y1 = Float64Array.from(p.exact(t1));
      const local = (h: number) => {
        const out = new Float64Array(y1.length);
        const err = new Float64Array(y1.length);
        dopri5Step(p.f, t1, y1, h, out, err);
        const ex = p.exact(t1 + h);
        return {
          est: Math.max(...Array.from(err, Math.abs)),
          act: Math.max(...ex.map((v, i) => Math.abs(out[i] - v))),
        };
      };
      const a = local(0.2);
      const b = local(0.1);
      const c = local(0.05);
      // err = y₅ − y₄ is the local error of the embedded 4th-order solution: C·h⁵ + O(h⁶).
      expect(observedOrder(a.est, b.est)).toBeGreaterThan(4.5);
      expect(observedOrder(a.est, b.est)).toBeLessThan(5.5);
      expect(observedOrder(b.est, c.est)).toBeGreaterThan(4.7);
      expect(observedOrder(b.est, c.est)).toBeLessThan(5.3);
      // The returned 5th-order solution has local error O(h⁶), so for small h it is more accurate
      // than the estimate claims (the estimate is conservative, i.e. honest).
      for (const r of [b, c]) {
        expect(r.act).toBeLessThan(r.est);
      }
    });
  }
});
