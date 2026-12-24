import { describe, expect, it } from 'vitest';
import { computeField, uniformSeeds, type FieldRequest } from '../../src/modes/vectors/sim/fieldCompute';
import { cross, norm, normalize, sub, type Vec3 } from '../../src/physics/core/vec3';
import type { FieldSources, Wire } from '../../src/physics/vectors/types';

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

describe('magnetic field lines in work-plane mode', () => {
  const request = (src: Partial<FieldSources>): FieldRequest => ({
    seq: 1, src: { charges: [], wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0], ...src }, k: { eps0: 1, c: 1 }, bounds: 12, eLines: false, bLines: true,
    lineMode: 'plane', lineDensity: 8, equipotentials: false, isoResolution: 8, surfaces: [], loops: [],
  });
  const wire = (dir: Vec3, point: Vec3, current = 1): Wire => ({ point, dir: normalize(dir), current, radius: 0.12 });

  for (const [name, dir] of [['along x', [1, 0, 0]], ['along z', [0, 0, 1]], ['level and askew', [1, 0, -2]], ['nearly level', [1, 0.1, 0]]] as [string, Vec3][]) {
    it(`a wire ${name} has circles around it, as many as an upright one`, () => {
      const w = wire(dir, [1, 2, -1]);
      const b = computeField(request({ wires: [w] })).b;
      expect(b).not.toBeNull();
      expect(b!.lines).toBe(computeField(request({ wires: [wire([0, 1, 0], [1, 2, -1])] })).b!.lines);
      // each line keeps its distance to the wire: the tracer works to a relative 10⁻⁶ per step, a few hundred steps per circle, stored in float32
      let from = 0;
      const rho = (i: number): number => norm(cross(sub([b!.positions[i]!, b!.positions[i + 1]!, b!.positions[i + 2]!], w.point), w.dir));
      const radii = new Set<string>();
      for (let i = 0; i < b!.positions.length; i += 6) {
        const linked = i > 0 && [0, 1, 2].every((q) => b!.positions[i + q] === b!.positions[i - 3 + q]);
        if (!linked) from = rho(i);
        radii.add(from.toFixed(4));
        expect(Math.abs(rho(i + 3) - from)).toBeLessThan(1e-3 * from);
      }
      expect(radii.size).toBe(b!.lines);
    });
  }

  it('a wire without a current does not hide the lines of a uniform field', () => {
    const uniformB: Vec3 = [0, 0.5, 0];
    const alone = computeField(request({ uniformB })).b!.lines;
    expect(alone).toBeGreaterThan(0);
    expect(computeField(request({ uniformB, wires: [wire([0, 1, 0], [0, 0, 0], 0)] })).b!.lines).toBeGreaterThanOrEqual(alone);
  });
});
