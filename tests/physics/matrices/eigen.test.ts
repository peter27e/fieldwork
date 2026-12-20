import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { det3, type Mat3, mul3, mulVec3, scale3, trace3, transpose3 } from '../../../src/physics/matrices/mat3';
import { eigen3 } from '../../../src/physics/matrices/eigen';
import { rotationFromAxisAngle } from '../../../src/physics/matrices/rotation';
import { A, cases, close, denseJordan, diag, dot, fro, I, jordan, near, rankOne, shear, skew, spiral, U, zero } from './cases';

describe('eigen: backward-stable eigenvalues and eigenvectors', () => {
  it('counts independent eigendirections (geometric multiplicity)', () => {
    const expected: [Mat3, number][] = [
      [zero, 3],
      [I, 3],
      [shear, 2],
      [jordan, 1],
      [denseJordan, 1],
      [rankOne, 3], // λ = −12 and a two-dimensional null space
      [spiral, 1], // one real eigenvalue, one complex pair
      [transpose3(jordan), 1],
    ];
    for (const [a, count] of expected) expect(eigen3(a).real.length, String(a)).toBe(count);
  });

  it('repeated roots of defective integer matrices come out as the exact value', () => {
    for (const a of [jordan, denseJordan, shear]) {
      // The repeated root is recognised and set to tr/3 = 1: one division, ≤ 1 ulp ≈ 2u (3u margin).
      for (const v of eigen3(a).values) {
        near(v.re, 1, 3 * U, 'repeated root');
        expect(v.im).toBe(0);
      }
    }
  });

  it('residuals, trace and determinant on every case (real and complex)', () => {
    for (const a of cases) {
      const { real, complex, values } = eigen3(a);
      // Hessenberg step plus ≲ 10 Francis steps, each 3 Givens similarities (≲ 6u·‖A‖ each):
      // ≲ 200u·‖A‖ backward error; the null vectors and the 3-term residual add ≲ 20u. 256u.
      // Trace is linear in the eigenvalues, the determinant cubic (σ-like scaling ‖A‖³).
      const tol = 256 * U;
      const err = tol * fro(a);
      const [p, q, r] = values;
      near(p.re + q.re + r.re, trace3(a), err, 'Σλ = tr A');
      near(p.re * (q.re * r.re - q.im * r.im), det3(a), tol * fro(a) ** 3, 'Πλ = det A');
      expect(p.im).toBe(0);
      if (complex) {
        expect(q.im > 0 && r.im === -q.im && r.re === q.re).toBe(true);
        expect(complex.lambda).toEqual(q);
        const { re, im } = complex;
        near(dot(re, re) + dot(im, im), 1, tol, '|re|² + |im|² = 1');
        // A·(re + i·im) = (a + i·b)·(re + i·im) ⇔ A·re = a·re − b·im and A·im = a·im + b·re.
        const residual = (u: Vec3, v: Vec3, b: number): number[] =>
          mulVec3(a, u).map((x, i) => x - q.re * u[i] + b * v[i]);
        near(Math.hypot(...residual(re, im, q.im), ...residual(im, re, -q.im)), 0, err, 'complex residual');
      } else {
        expect(q.im === 0 && r.im === 0 && p.re >= q.re && q.re >= r.re).toBe(true);
      }
      for (const val of values.filter((x) => x.im === 0)) {
        expect(real.some((x) => x.lambda === val.re)).toBe(true);
      }
      for (const { lambda, v } of real) {
        near(dot(v, v), 1, tol, '|v| = 1');
        close(mulVec3(a, v), v.map((x) => lambda * x), err, 'A·v = λ·v');
        for (const other of real) {
          if (other.lambda === lambda && other.v !== v) near(dot(v, other.v), 0, tol, 'eigenspace orthonormal');
        }
      }
    }
  });

  it('known spectra: diagonal, rotation generator, spiral block', () => {
    // Diagonal input is already triangular: eigenvalues are the entries, exact, sorted descending.
    expect(eigen3(diag(1, -4, 2)).values.map((v) => v.re)).toEqual([2, 1, -4]);
    // skew·x = (1, 2, 3) × x has λ = 0 and ±i·|(1, 2, 3)| = ±i·√14; exact common real part 0 (skew
    // special case), im = hypot of three entries, ≤ 2u relative.
    const [p, q, r] = eigen3(skew).values;
    expect([p.re, p.im, q.re, r.re, r.im]).toEqual([0, 0, 0, 0, -q.im]);
    near(q.im, Math.sqrt(14), 4 * U * Math.sqrt(14), 'rotation angular speed');
    // spiral = block triangular with λ = −1 and −2 ± 2i: arithmetic on small integers is exact.
    expect(eigen3(spiral).values).toEqual([
      { re: -1, im: 0 },
      { re: -2, im: 2 },
      { re: -2, im: -2 },
    ]);
  });

  it('rotated Jordan blocks and rank loss', () => {
    const Q = rotationFromAxisAngle([0.6, -0.4, 1.2]);
    // Q·J·Qᵀ with a 2 × 2 Jordan block (λ = 1 twice, one vector) and λ = 3; and a dense matrix with
    // characteristic polynomial (λ − 1)²·(λ − 2) (a companion matrix, so λ = 1 has one eigenvector).
    const rotated = mul3(mul3(Q, [1, 1, 0, 0, 1, 0, 0, 0, 3]), transpose3(Q));
    for (const m of [rotated, [0, 0, 2, 1, 0, -5, 0, 1, 4] as Mat3]) {
      const result = eigen3(m);
      expect(result.real.length).toBe(2);
      expect(result.complex).toBeNull();
      for (const { v, lambda } of result.real) {
        // Basis rotation (≲ 12u·‖m‖), the QR reduction and the null-space solve (≲ 50u each): 128u.
        close(mulVec3(m, v), v.map((x) => lambda * x), 128 * U * fro(m), 'rotated Jordan residual');
      }
    }
    const rankLoss = mul3(mul3(Q, diag(3, 0, 0)), transpose3(Q));
    expect(eigen3(rankLoss).real.length).toBe(3);
  });

  it('keeps relative accuracy at extreme scales', () => {
    for (const s of [1e-150, 1e150]) {
      const m = scale3(A, s);
      // Power-of-two normalization is exact; rescaling adds one rounding per component (≤ u).
      // Same 256u budget as the residual test above.
      const err = 256 * U * fro(m);
      for (const { v, lambda } of eigen3(m).real) {
        close(mulVec3(m, v), v.map((x) => lambda * x), err, `residual at scale ${s}`);
      }
    }
  });
});
