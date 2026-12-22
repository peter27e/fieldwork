import { describe, expect, it } from 'vitest';
import { add3, det3, identity3, mul3, scale3, transpose3 } from '../../../src/physics/matrices/mat3';
import { inverse3, svd3, svdPath } from '../../../src/physics/matrices/svd';
import { A, cases, close, diag, fro, I, near, rankOne, U } from './cases';

describe('svd: rotations-only SVD (σ₃ carries det A) and its rotate–stretch–rotate path', () => {
  it('decomposition, ordering, orthogonality and every stage of the path', () => {
    for (const a of cases) {
      const svd = svd3(a);
      const { U: Uq, V, reflection } = svd;
      const [x, y, z] = svd.sigma;
      const vt = transpose3(V);
      const stretch = mul3(diag(x, y, z), vt);
      expect(x >= y && y >= Math.abs(z)).toBe(true);
      expect(reflection).toBe(z < 0);
      // One-sided Jacobi: each plane rotation costs ≲ 4u per touched column; convergence takes
      // ≤ ~6 sweeps of 3 rotations on 3 × 3 (quadratic convergence), ≲ 72u; frame completion by
      // two cross products and normalizations adds ≲ 10u, the 3-term check products ≲ 6u each.
      // Rounded up to 128u (relative to ‖A‖ for A, absolute for the orthogonal factors).
      const tol = 128 * U;
      for (const Q of [Uq, V]) {
        near(det3(Q), 1, tol, 'det of a rotation factor');
        close(mul3(transpose3(Q), Q), I, tol, 'QᵀQ = I');
      }
      // σ₁·σ₂·σ₃ is trilinear with σᵢ ≤ ‖A‖: each σ is a column norm of A·V, off by ≲ 40u·‖A‖
      // (the Jacobi part of the budget above), so the product is off by ≤ 3·40u·‖A‖³ < tol·‖A‖³.
      near(x * y * z, det3(a), tol * fro(a) ** 3, 'σ₁·σ₂·σ₃ = det A');
      close(mul3(Uq, stretch), a, tol * fro(a), 'U·Σ·Vᵀ = A');
      const out = identity3();
      expect(svdPath(svd, 0, out)).toBe(out);
      close(out, I, 0, 'path(0) = I');
      close(svdPath(svd, 1), vt, tol, 'path(1) = Vᵀ');
      close(svdPath(svd, 1.5), mul3(scale3(add3(I, diag(x, y, z)), 0.5), vt), tol * (1 + fro(a)), 'path(1.5)');
      close(svdPath(svd, 2), stretch, tol * fro(a), 'path(2) = Σ·Vᵀ');
      close(svdPath(svd, 3), a, tol * fro(a), 'path(3) = A');
      // Uniform speed: half the first rotation, applied twice, is Vᵀ.
      const first = svdPath(svd, 0.5);
      close(mul3(first, first), vt, tol, 'path(0.5)² = Vᵀ');
      if (a === A) {
        // Undo the stretch and Vᵀ to isolate U(1/2); the division by σ amplifies the product
        // error by the stretch's condition number σ₁/|σ₃|.
        const last = mul3(mul3(svdPath(svd, 2.5), V), diag(1 / x, 1 / y, 1 / z));
        close(mul3(last, last), Uq, (tol * x) / Math.abs(z), 'U(½)² = U');
      }
    }
  });

  it('sign(σ₃) = sign(det A) whenever det A is resolved', () => {
    for (const a of cases) {
      const d = det3(a);
      // det A is computed with ≲ 6 roundings of terms ≤ ‖A‖³: only |det A| above 64u·‖A‖³ is a safe sign.
      if (Math.abs(d) <= 64 * U * fro(a) ** 3) continue;
      const svd = svd3(a);
      expect(Math.sign(svd.sigma[2]), `det ${d}`).toBe(Math.sign(d));
      expect(svd.reflection).toBe(d < 0);
    }
  });

  it('the path is clamped to s ∈ [0, 3]', () => {
    const svd = svd3(A);
    expect(svdPath(svd, -1)).toEqual(svdPath(svd, 0));
    expect(svdPath(svd, 4)).toEqual(svdPath(svd, 3));
  });

  it('tiny stretches survive exactly; a rank-one matrix is no reflection', () => {
    // Diagonal input: Jacobi does no rotation, the norms of the columns are exact.
    expect(svd3(diag(1, 1e-9, -1e-22)).sigma).toEqual([1, 1e-9, -1e-22]);
    expect(svd3(rankOne).reflection).toBe(false);
    expect(svd3(diag(1, 2, -3)).reflection).toBe(true);
  });

  it('inverse3: A·A⁻¹ = A⁻¹·A = I, or null when A is singular to working precision', () => {
    for (const a of cases) {
      const x = inverse3(a);
      const { sigma } = svd3(a);
      const rcond = sigma[0] === 0 ? 0 : Math.abs(sigma[2]) / sigma[0];
      expect(x === null, `rcond ${rcond}`).toBe(rcond <= 1e-12);
      if (!x) continue;
      // X = V·Σ⁻¹·Uᵀ and A = U·Σ·Vᵀ + E with ‖E‖ ≤ 128u·‖A‖ (above). A·X − I collects E·X, the
      // orthogonality errors of U and V (128u each, amplified by κ) and ≲ 20u·κ of product rounding:
      // ≤ (3·128 + 20)u·κ < 512u·κ, with κ = ‖A‖_F·‖X‖_F.
      const tol = 512 * U * fro(a) * fro(x);
      close(mul3(a, x), I, tol, 'A·A⁻¹');
      close(mul3(x, a), I, tol, 'A⁻¹·A');
    }
    expect(inverse3(diag(1, 1, 1e-4), 1e-3)).toBe(null); // the caller chooses what counts as flat
    expect(inverse3(diag(2, 4, -8))).toEqual(diag(0.5, 0.25, -0.125)); // powers of two: exact
  });
});
