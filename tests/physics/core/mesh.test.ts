import { describe, expect, it } from 'vitest';
import { signedVolume, unitCubeMesh } from '../../../src/physics/core/mesh';
import { det3, type Mat3, mulVec3 } from '../../../src/physics/matrices/mat3';
import { cases, fro, near, U } from '../matrices/cases';

describe('mesh: outward cube winding and signed volume under linear maps', () => {
  const { positions, triangles } = unitCubeMesh();

  it('8 distinct corners, 12 triangles, all wound counter-clockwise seen from outside', () => {
    expect(new Set(positions.map((p) => p.join())).size).toBe(8);
    for (const p of positions) for (const x of p) expect(x === 0 || x === 1).toBe(true);
    expect(triangles.length).toBe(12);
    for (const [i, j, k] of triangles) {
      // Seen from the cube's centre, an outward counter-clockwise triangle has a positive triple product.
      const centred = [i, j, k].flatMap((n) => positions[n].map((x) => x - 0.5));
      expect(det3(centred as Mat3)).toBeGreaterThan(0);
    }
  });

  it('volume of the unit cube is exactly 1 (integer arithmetic)', () => {
    expect(signedVolume(positions, triangles)).toBe(1);
  });

  it('volume of the mapped cube equals det A, negative for a reflection', () => {
    for (const a of cases) {
      // Worst case, with |p| ≤ √3 and ‖A·p‖ ≤ √3·‖A‖_F: each mapped corner carries a relative
      // error ≤ 3u (3-term dot product), so a triple product p₀·(p₁ × p₂) of three of them moves by
      // ≤ 9u·(√3·‖A‖)³ and its own evaluation (cross, dot) adds ≤ 5u·(√3·‖A‖)³; (√3)³ ≈ 5.2.
      // 12 triangles: 12·14u·5.2·‖A‖³, plus the 12-term sum ≤ 11u·12·5.2·‖A‖³, divided by 6:
      // ≈ (146 + 114)·u·‖A‖³ = 260u·‖A‖³.
      const mapped = positions.map((p) => mulVec3(a, p));
      near(signedVolume(mapped, triangles), det3(a), 260 * U * fro(a) ** 3, 'signed volume');
    }
    const mirror: Mat3 = [-1, 0, 0, 0, 2, 0, 0, 0, 3];
    expect(signedVolume(positions.map((p) => mulVec3(mirror, p)), triangles)).toBe(-6);
  });
});
