import { describe, expect, it } from 'vitest';
import { expm2, flow2, type Mat2 } from '../../../src/physics/previews/linear2d';
import { EPS, expectNear, expectRel, mulberry32, uniform } from '../helpers';

const mul = (A: Mat2, B: Mat2): Mat2 => [
  A[0] * B[0] + A[1] * B[2],
  A[0] * B[1] + A[1] * B[3],
  A[2] * B[0] + A[3] * B[2],
  A[2] * B[1] + A[3] * B[3],
];
const normInf = (A: Mat2) => Math.max(Math.abs(A[0]) + Math.abs(A[1]), Math.abs(A[2]) + Math.abs(A[3]));

/**
 * Reference e^(A·t) by its Taylor series Σ (At)ⁿ/n! (80 terms). Its own round-off is
 * ≲ 4ε·Σ‖At‖ⁿ/n! = 4ε·e^‖At‖ in the ∞-norm; tests keep ‖At‖ ≤ 3.
 */
function taylorExp(A: Mat2, t: number): { E: Mat2; err: number } {
  const At: Mat2 = [A[0] * t, A[1] * t, A[2] * t, A[3] * t];
  let term: Mat2 = [1, 0, 0, 1];
  const sum: Mat2 = [1, 0, 0, 1];
  for (let n = 1; n < 80; n++) {
    term = mul(term, At).map((v: number) => v / n) as Mat2;
    for (let i = 0; i < 4; i++) sum[i] += term[i];
  }
  return { E: sum, err: 16 * EPS * Math.exp(normInf(At)) };
}

function expectMatNear(actual: Mat2, expected: Mat2, tol: number, what: string) {
  for (let i = 0; i < 4; i++) expectNear(actual[i], expected[i], tol, `${what}[${i}]`);
}

describe('expm2', () => {
  const cases: { name: string; A: Mat2; t: number }[] = [
    { name: 'distinct real eigenvalues ±√7', A: [1, 2, 3, -1], t: 0.7 },
    { name: 'distinct real, both negative', A: [-2, 0.5, 0.3, -1], t: 1.2 },
    { name: 'complex pair (spiral)', A: [0.3, -2, 1, -0.2], t: 1.1 },
    { name: 'scalar 2·I', A: [2, 0, 0, 2], t: 0.6 },
    { name: 'defective [[1,1],[0,1]]', A: [1, 1, 0, 1], t: 1.3 },
    { name: 'defective, not triangular (λ = 2 double)', A: [3, -1, 1, 1], t: 0.5 },
    { name: 'nilpotent', A: [0, 1, 0, 0], t: 2.5 },
    { name: 'zero matrix', A: [0, 0, 0, 0], t: 3 },
  ];
  for (const c of cases) {
    it(`${c.name}: matches the Taylor series`, () => {
      const ref = taylorExp(c.A, c.t);
      // Closed forms use exp/cosh/sinh/cos/sin of O(1) arguments: a few ε times e^‖At‖ as well.
      expectMatNear(expm2(c.A, c.t), ref.E, 2 * ref.err, c.name);
    });
  }

  it('nearly defective matrices do not lose accuracy to (e^(λ₁t) − e^(λ₂t))/(λ₁ − λ₂) cancellation', () => {
    // Eigenvalues 1 ± 1e-7 (real) and 1 ± 1e-7·i (complex): the eigen-decomposition formula
    // cancels catastrophically here (error ~ ε/1e-7 ≈ 2e-9); a stable closed form, e.g.
    // e^(μt)·[cosh(δt)·I + (sinh(δt)/δ)·(A − μI)], is accurate to round-off. The matrix exponential
    // is well conditioned here, so the bound is the Taylor reference’s own round-off.
    for (const A of [
      [1, 1, 1e-14, 1],
      [1, 1, -1e-14, 1],
      [0.5, 2, 1e-15, 0.5 + 2e-8],
    ] as Mat2[]) {
      const ref = taylorExp(A, 1.5);
      expectMatNear(expm2(A, 1.5), ref.E, 2 * ref.err, `near-defective ${A}`);
    }
  });

  it('closed forms: defective e^t·[[1, t], [0, 1]], rotation generator → rotation, scalar → e^(at)·I', () => {
    const t = 0.9;
    expectMatNear(expm2([1, 1, 0, 1], t), [Math.exp(t), t * Math.exp(t), 0, Math.exp(t)], 8 * EPS * 3, 'Jordan block');
    const w = 1.3;
    const T = 2;
    const R = expm2([0, -w, w, 0], T);
    expectMatNear(R, [Math.cos(w * T), -Math.sin(w * T), Math.sin(w * T), Math.cos(w * T)], 8 * EPS, 'rotation');
    // A rotation: orthogonal with determinant 1.
    const RtR = mul([R[0], R[2], R[1], R[3]], R);
    expectMatNear(RtR, [1, 0, 0, 1], 8 * EPS, 'RᵀR = I');
    expectMatNear(expm2([-0.4, 0, 0, -0.4], 5), [Math.exp(-2), 0, 0, Math.exp(-2)], 4 * EPS, 'scalar');
    expectMatNear(expm2([1, 2, 3, 4], 0), [1, 0, 0, 1], 0, 't = 0');
  });

  it('is accurate for widely separated decay rates and never returns NaN at long times', () => {
    const E = expm2([-1, 0, 0, -2], 30);
    // Normwise relative accuracy (the standard for matrix functions): errors ≲ few ε·‖e^(At)‖.
    const nrm = Math.exp(-30);
    expectNear(E[0], Math.exp(-30), 8 * EPS * nrm, 'e^(−30)');
    expectNear(E[3], Math.exp(-60), 8 * EPS * nrm, 'e^(−60)');
    expectNear(E[1], 0, 8 * EPS * nrm, 'off-diagonal');
    expectNear(E[2], 0, 8 * EPS * nrm, 'off-diagonal');
    // A portal preview runs for ever. For stable matrices the true e^(At) underflows to 0, but a
    // careless closed form computes e^(μt)·cosh(δt) = 0·∞ = NaN once δ·t > 710.
    for (const A of [
      [-1, 0, 0, -2],
      [-1, 0.3, 0.2, -2],
      [-0.5, -5, 5, -0.5],
    ] as Mat2[]) {
      for (const v of expm2(A, 1500)) {
        expect(Number.isFinite(v), `entry of e^(A·1500) for ${A}`).toBe(true);
        expect(Math.abs(v)).toBeLessThan(1e-200);
      }
    }
  });

  it('e^(A(s+t)) = e^(As)·e^(At), e^(At)·e^(−At) = I, det e^(At) = e^(t·tr A)', () => {
    const rand = mulberry32(31);
    for (let i = 0; i < 200; i++) {
      const A: Mat2 = [uniform(rand, -2, 2), uniform(rand, -2, 2), uniform(rand, -2, 2), uniform(rand, -2, 2)];
      const s = uniform(rand, -0.8, 0.8);
      const t = uniform(rand, -0.8, 0.8);
      const lhs = expm2(A, s + t);
      const rhs = mul(expm2(A, s), expm2(A, t));
      // Each factor is accurate to ~4ε·e^‖A·τ‖; the product compounds them.
      const scale = Math.exp(normInf(A) * (Math.abs(s) + Math.abs(t)));
      expectMatNear(lhs, rhs, 64 * EPS * scale, 'semigroup');
      expectMatNear(mul(expm2(A, t), expm2(A, -t)), [1, 0, 0, 1], 64 * EPS * Math.exp(2 * normInf(A) * Math.abs(t)), 'inverse');
      const E = expm2(A, t);
      const det = E[0] * E[3] - E[1] * E[2];
      expectRel(det, Math.exp(t * (A[0] + A[3])), 64 * EPS * Math.exp(2 * normInf(A) * Math.abs(t)) * Math.exp(-t * (A[0] + A[3])), 'Liouville');
    }
  });

  it('solves ẋ = A·x: d/dt e^(At) = A·e^(At)', () => {
    const A: Mat2 = [0.3, -2, 1, -0.2];
    const t = 0.8;
    const h = 1e-4;
    const p = expm2(A, t + h);
    const m = expm2(A, t - h);
    const d = [0, 1, 2, 3].map((i) => (p[i] - m[i]) / (2 * h));
    const AE = mul(A, expm2(A, t));
    // Central difference: h²/6·‖A³e^(At)‖ ≈ 2e-9·8 plus round-off ε/h ≈ 2e-12.
    for (let i = 0; i < 4; i++) expectNear(d[i], AE[i], 1e-7, `derivative [${i}]`);
  });
});

describe('flow2', () => {
  it('equals e^(At)·x₀', () => {
    const A: Mat2 = [1, 2, 3, -1];
    const x0: [number, number] = [0.4, -1.1];
    for (const t of [0, 0.3, -0.7, 1.5]) {
      const E = expm2(A, t);
      const x = flow2(A, x0, t);
      expect(x.length).toBe(2);
      expectNear(x[0], E[0] * x0[0] + E[1] * x0[1], 16 * EPS * Math.exp(4 * Math.abs(t)), 'x');
      expectNear(x[1], E[2] * x0[0] + E[3] * x0[1], 16 * EPS * Math.exp(4 * Math.abs(t)), 'y');
    }
  });

  it('spirals into the origin for a stable focus and keeps |x| on a centre', () => {
    const spiral = flow2([-0.2, -1, 1, -0.2], [1, 0], 20);
    expectNear(Math.hypot(...spiral), Math.exp(-4), 1e-14, '|x| decays as e^(−0.2·t)');
    const centre = flow2([0, -3, 3, 0], [0.6, 0.8], 7.7);
    expectNear(Math.hypot(...centre), 1, 1e-14, '|x| conserved by a rotation');
  });
});
