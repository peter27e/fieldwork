import { describe, expect, it } from 'vitest';
import { uniformSeeds } from '../../src/modes/vectors/sim/fieldCompute';
import type { Vec3 } from '../../src/physics/core/vec3';

/**
 * Seeds for the field lines of a uniform field without sources. In work-plane mode they form one row
 * through the origin in the horizontal plane y = 0, across the field and inside the box.
 */
describe('uniformSeeds (work plane)', () => {
  const BOUNDS = 12;
  const dirs: [string, Vec3][] = [
    ['horizontal', [1, 0, 0]],
    ['tilted', [0.6, 0.6, 0.53]],
    ['nearly vertical (|n_y| = 0.995)', [0.0999, 0.995, 0]],
    ['vertical', [0, 1, 0]],
  ];
  for (const [name, F] of dirs) {
    it(`${name}: nine seeds in y = 0, inside the box, spread across it`, () => {
      const seeds = uniformSeeds(F, BOUNDS, true);
      expect(seeds.length).toBe(9);
      for (const p of seeds) {
        expect(p[1]).toBe(0);
        expect(Math.max(Math.abs(p[0]), Math.abs(p[2]))).toBeLessThanOrEqual(BOUNDS);
      }
      // the outermost seeds are 0.8·BOUNDS from the origin (row spans ±0.8·BOUNDS); toBeCloseTo(…, 12)
      // allows 5e-13, against float64 rounding of a few products of size ~10 (~1e-14)
      const r = seeds.map((p) => Math.hypot(p[0], p[2]));
      expect(Math.max(...r)).toBeCloseTo(0.8 * BOUNDS, 12);
    });
  }
});

describe('uniformSeeds (3D)', () => {
  it('a 5 × 5 grid on the plane through the origin perpendicular to the field', () => {
    const F: [number, number, number] = [0.3, -0.5, 0.8];
    const f = Math.hypot(...F);
    const seeds = uniformSeeds(F, 12, false);
    expect(seeds.length).toBe(25);
    // distance from the plane: float64 rounding of a dot product of size ~10, ~1e-14 ≪ 1e-12
    for (const p of seeds) expect(Math.abs((p[0] * F[0] + p[1] * F[1] + p[2] * F[2]) / f)).toBeLessThan(1e-12);
    // corners at √2·0.8·12 from the origin
    expect(Math.max(...seeds.map((p) => Math.hypot(...p)))).toBeCloseTo(Math.SQRT2 * 0.8 * 12, 12);
  });
});
