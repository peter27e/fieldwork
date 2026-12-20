import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import {
  add3,
  charPoly3,
  column,
  det3,
  fromColumns,
  identity3,
  mat3InputProblem,
  mul3,
  mulVec3,
  scale3,
  trace3,
  transpose3,
} from '../../../src/physics/matrices/mat3';
import { A, fro, near, shear, U } from './cases';

describe('mat3: row-major maps, minors, products and output buffers', () => {
  it('column, fromColumns, products and out arguments (integers: exact)', () => {
    const v: Vec3 = [0, 0, 0];
    const M = identity3();
    expect(column(A, 1, v)).toBe(v);
    expect(v).toEqual([2, 5, 8]);
    expect(fromColumns(column(A, 0), v, column(A, 2))).toEqual(A);
    expect(mulVec3(A, v, v)).toBe(v); // out aliases x
    expect(v).toEqual([36, 81, 134]);
    expect(mul3(A, shear, M)).toBe(M);
    expect(M).toEqual([1, 4, 3, 4, 13, 6, 7, 22, 10]);
    expect(transpose3(A, M)).toBe(M);
    expect(M).toEqual([1, 4, 7, 2, 5, 8, 3, 6, 10]);
    expect(add3(M, A, M)).toBe(M);
    expect(scale3(M, 2, M)).toBe(M);
    expect(M).toEqual([4, 12, 20, 12, 20, 28, 20, 28, 40]);
    const T: typeof A = [...A];
    expect(transpose3(T, T)).toEqual([1, 4, 7, 2, 5, 8, 3, 6, 10]); // in place
  });

  it('trace, determinant and characteristic polynomial (integers: exact)', () => {
    expect(trace3(A)).toBe(16);
    expect(det3(A)).toBe(-3);
    expect(charPoly3(A)).toEqual({ c2: 16, c1: -12, c0: -3 });
    // λ = 1 three times: (λ − 1)³ = λ³ − 3λ² + 3λ − 1.
    expect(charPoly3(shear)).toEqual({ c2: 3, c1: 3, c0: 1 });
  });

  it('Frobenius norm', () => {
    // Math.hypot and Math.sqrt each round once (≤ u relative), plus hypot's internal sum of
    // 9 squares (≤ 9u relative before the root, halved by it): ≤ 3u·‖A‖ with margin.
    near(fro(A), Math.sqrt(304), 3 * U * fro(A));
  });

  it('input check: finite matrices pass, NaN, ±Infinity and wrong sizes are refused with a message', () => {
    expect(mat3InputProblem(A)).toBeNull();
    expect(mat3InputProblem([1e300, 0, 0, 0, -1e-300, 0, 0, 0, 0])).toBeNull();
    const bad = [...A];
    bad[5] = Number.NaN;
    expect(mat3InputProblem(bad)).toContain('Row 2, column 3');
    bad[5] = Number.POSITIVE_INFINITY;
    expect(mat3InputProblem(bad)).toContain('Row 2, column 3');
    bad[5] = 6;
    bad[0] = Number.NEGATIVE_INFINITY;
    expect(mat3InputProblem(bad)).toContain('Row 1, column 1');
    expect(mat3InputProblem([1, 2, 3])).not.toBeNull();
  });
});
