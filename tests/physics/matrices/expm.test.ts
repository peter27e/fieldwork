import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { add3, det3, identity3, type Mat3, mul3, mulVec3, scale3, trace3 } from '../../../src/physics/matrices/mat3';
import { expm3, flow3, flowKind } from '../../../src/physics/matrices/expm';
import { rotationFromAxisAngle } from '../../../src/physics/matrices/rotation';
import { svd3 } from '../../../src/physics/matrices/svd';
import { expm2 } from '../../../src/physics/previews/linear2d';
import { cases, close, diag, dot, fro, I, near, nil, skew, spiral, U } from './cases';

describe('expm: e^(A·t) by Padé scaling and squaring, the flow ẋ = A·x and its classification', () => {
  it('closed forms: diagonal, rotation generator (Rodrigues), nilpotent, and expm2 on blocks diag(B, −1)', () => {
    for (const t of [-4, -0.25, 0, 0.5, 3, 32]) {
      // After scaling ‖A·t/2ˢ‖₁ ≤ θ₁₃ the Padé truncation is below u (Higham 2005). Evaluating the
      // degree-13 polynomials and the 3 × 3 solve costs ≲ 50u; each of the s squarings can double the
      // relative error: ≲ 80u·2ˢ with s = ⌈lb(‖A·t‖₁/θ₁₃)⌉, ‖A‖₁ ≤ 5 for every matrix here.
      const tol = 80 * U * Math.max(1, 2 ** Math.ceil(Math.log2((5 * Math.abs(t)) / 5.37)));
      const D = diag(Math.exp(t), Math.exp(-2 * t), Math.exp(0.125 * t));
      close(expm3(diag(1, -2, 0.125), t), D, tol * fro(D), 'diagonal');
      // skew·x = (1, 2, 3) × x, so e^(skew·t) is the rotation by t·(1, 2, 3); ‖R‖_F = √3.
      close(expm3(skew, t), rotationFromAxisAngle([t, 2 * t, 3 * t]), tol * Math.sqrt(3), 'rotation');
      const N = add3(add3(I, scale3(nil, t)), scale3(mul3(nil, nil), (t * t) / 2));
      close(expm3(nil, t), N, tol * fro(N), 'nilpotent');
      for (const B of [
        [1, 2, 0, 1], // defective
        [-1, 2, -3, 0], // complex pair
        [1, 2, 2, -1], // real distinct
      ] as [number, number, number, number][]) {
        const [w, x, y, z] = expm2(B, t);
        const E: Mat3 = [w, x, 0, y, z, 0, 0, 0, Math.exp(-t)];
        // expm2's own error is a few u·e^(‖B‖·|t|) (linear2d contract), inside the same budget.
        close(expm3([B[0], B[1], 0, B[2], B[3], 0, 0, 0, -1], t), E, tol * fro(E), `block ${B}`);
      }
    }
  });

  it('semigroup, inverse, Liouville, flow and the central derivative on every case', () => {
    const v: Vec3 = [1, 2, 3];
    const out: Vec3 = [0, 0, 0];
    for (const a of cases) {
      const t = 0.15;
      const s = -0.08;
      const E = identity3();
      expect(expm3(a, t, E)).toBe(E);
      close(expm3(a, 0), I, 0, 'e^0 = I exactly');
      // ‖t·A‖ < 3 (entries in [−1, 1], ‖A‖_F ≤ 3): no squaring beyond s = 0, so each exponential is
      // accurate to ≲ 50u·‖E‖; three of them and one 3-term product: ≲ 192u·‖E‖·‖F‖.
      const tol = 192 * U;
      for (const w of [s, -t]) {
        const F = expm3(a, w);
        close(mul3(E, F), expm3(a, t + w), tol * fro(E) * fro(F), `e^(A·${t})·e^(A·${w})`);
      }
      // det is trilinear in the columns: an error ≤ tol·‖E‖ moves det E by ≤ tol·‖E‖³.
      near(det3(E), Math.exp(t * trace3(a)), tol * fro(E) ** 3, 'Liouville det e^(At) = e^(t·tr A)');
      expect(flow3(a, v, t, out)).toBe(out);
      close(out, mulVec3(E, v), tol * fro(E) * Math.sqrt(dot(v, v)), 'flow3 = e^(At)·x₀');
      // Central difference: truncation h²·‖A‖³·‖E‖/6, roundoff ≲ 80u·‖E‖/h; h = ∛u/‖A‖ balances them.
      const h = Math.cbrt(U) / Math.max(1, fro(a));
      const diff = scale3(add3(expm3(a, t + h), scale3(expm3(a, t - h), -1)), 1 / (2 * h));
      close(diff, mul3(a, E), fro(E) * ((h * h * fro(a) ** 3) / 6 + (80 * U) / h), 'd/dt e^(At) = A·e^(At)');
    }
  });

  it('flowKind classifies spirals, nodes, centres and sources', () => {
    // spiral is block triangular: λ = −1 and −2 ± 2i, exact in floating point.
    expect(flowKind(spiral)).toEqual({ growth: -1, rotation: 2, spiralsIn: true });
    expect(flowKind(diag(-1, -2, -3)).spiralsIn).toBe(false); // node: no rotation
    expect(flowKind(skew).spiralsIn).toBe(false); // centre: growth 0
    expect(flowKind(add3(spiral, I)).spiralsIn).toBe(false); // growth 0
    expect(flowKind(diag(-1, -2, -3))).toEqual({ growth: -1, rotation: 0, spiralsIn: false });
    expect(flowKind(diag(1, -2, 3)).growth).toBe(3); // source: some trajectories leave
    // unstable spiral: spiral + 3·I has λ = 2 and 1 ± 2i, so growth 2 and rotation 2.
    expect(flowKind(add3(spiral, scale3(I, 3)))).toEqual({ growth: 2, rotation: 2, spiralsIn: false });
  });

  it('a skew generator is exactly neutral, not a slow spiral', () => {
    const spin: Mat3 = [
      0, 0.2319534821435809, 0.4585937764495611, -0.2319534821435809, 0, 1.1933471215888858,
      -0.4585937764495611, -1.1933471215888858, 0,
    ];
    expect(flowKind(spin).growth).toBe(0);
    expect(flowKind(spin).spiralsIn).toBe(false);
    expect(svd3(spin).reflection).toBe(false);
  });

  it('an isolated diagonal entry survives a huge neighbouring exponent', () => {
    // Triangular input: the diagonal is e^(aᵢᵢ·t) by Math.exp, ≤ 1 ulp ≈ 2u·e.
    near(expm3(diag(-1e16, 1, 0), 1)[4], Math.E, 2 * U * Math.E);
  });
});
