import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { det3, identity3, mul3, transpose3 } from '../../../src/physics/matrices/mat3';
import { axisAngleFromRotation, rotationFromAxisAngle } from '../../../src/physics/matrices/rotation';
import { close, I, near, U } from './cases';

describe('rotation: Rodrigues and its inverse, including the zero and half-turn limits', () => {
  it('quarter turn about z', () => {
    const out = identity3();
    expect(rotationFromAxisAngle([0, 0, Math.PI / 2], out)).toBe(out);
    // cos(π/2) evaluates to 6.1e-17 ≈ 0.55u, sin to 1: two diagonal entries off by < u each.
    close(out, [0, -1, 0, 1, 0, 0, 0, 0, 1], 4 * U);
  });

  it('w = 0 gives I exactly', () => {
    expect(rotationFromAxisAngle([0, 0, 0])).toEqual(I);
  });

  it('round trip, orthogonality and det = 1 from 0 to past π', () => {
    const v: Vec3 = [0, 0, 0];
    for (const t of [0, 1e-14, 0.5, 2, Math.PI - 1e-9, Math.PI, 4, 6.2]) {
      const R = rotationFromAxisAngle([t / 3, (-2 * t) / 3, (2 * t) / 3]); // unit axis (1, −2, 2)/3
      expect(axisAngleFromRotation(R, v)).toBe(v);
      // Each Rodrigues entry is c + d·xᵢ·xⱼ ± s·x_k with |entry terms| ≤ 2: ≤ 4 roundings, ≲ 8u
      // per entry, ≲ 3·8u = 24u in the Frobenius norm over 9 entries. The inverse adds the
      // normalization and atan2 (a few u in the angle, i.e. ≲ 2u in the matrix). Two Rodrigues
      // evaluations plus the inverse: ≲ 2·24u ≈ 48u.
      const tol = 48 * U;
      expect(Math.hypot(...v)).toBeLessThanOrEqual(Math.PI + tol);
      close(rotationFromAxisAngle(v), R, tol, `round trip at angle ${t}`);
      close(mul3(transpose3(R), R), I, tol, 'RᵀR = I');
      near(det3(R), 1, tol, 'det R');
    }
  });
});
