import { describe, expect, it } from 'vitest';
import { convexFaces } from '../../src/physics/core/convex';
import { dot, norm, normalize, type Vec3 } from '../../src/physics/core/vec3';
import { BRILLIANT, brilliantPlanes, LEAVE_STEPS, leaveStone, sectorPlanes } from '../../src/render/stone';
import { mulberry32 } from '../physics/helpers';

describe('the cut diamond', () => {
  const planes = brilliantPlanes();
  const faces = convexFaces(planes);
  const corners = faces.flatMap((f) => f.corners);

  it('has the 57 facets of a brilliant, and 16 round its waist', () => {
    expect(faces).toHaveLength(57 + 16);
    const up = faces.filter((f) => planes[f.plane]!.n[1] > 0.01);
    const down = faces.filter((f) => planes[f.plane]!.n[1] < -0.01);
    // table, 8 kites, 8 stars and 16 halves above; 8 mains and 16 halves below
    expect([up.length, down.length]).toEqual([33, 24]);
    // the table is an octagon, the kites have four corners, the stars three
    const sides = up.map((f) => f.corners.length).sort((a, b) => a - b);
    expect(sides).toEqual([...Array<number>(24).fill(3), ...Array<number>(8).fill(4), 8]);
  });

  it('is 1 wide, with the proportions that make it sparkle', () => {
    expect(Math.max(...corners.map((c) => Math.hypot(c[0], c[2])))).toBeCloseTo(0.5, 9);
    const [low, high] = [Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[1]))];
    // Tolkowsky: crown 16.2 %, pavilion 43.1 % of the width, and a thin waist between them
    expect(high - BRILLIANT.waist / 2).toBeCloseTo(0.162, 2);
    expect(-low - BRILLIANT.waist / 2).toBeCloseTo(0.431, 2);
    const table = corners.filter((c) => c[1] > high - 1e-9).map((c) => Math.hypot(c[0], c[2]));
    expect(2 * Math.max(...table)).toBeCloseTo(0.53, 2);
  });

  it('looks the same after an eighth of a turn', () => {
    const turned = (v: Vec3): Vec3 => [Math.SQRT1_2 * (v[0] - v[2]), v[1], Math.SQRT1_2 * (v[0] + v[2])];
    for (const p of planes) {
      const n = turned(p.n);
      expect(Math.abs(norm(p.n) - 1)).toBeLessThan(1e-12);
      expect(planes.some((q) => dot(q.n, n) > 1 - 1e-12 && Math.abs(q.w - p.w) < 1e-12)).toBe(true);
    }
  });

  it('is known from the 7 planes of one sixteenth', () => {
    const sector = sectorPlanes();
    expect(sector).toHaveLength(7);
    const images = sector.flatMap((p) => Array.from({ length: 16 }, (_, k): Vec3 => {
      const phi = (k % 2 ? -1 : 1) * Math.atan2(p.n[2], p.n[0]) + (Math.floor(k / 2) * Math.PI) / 4;
      const flat = Math.hypot(p.n[0], p.n[2]);
      return [flat * Math.cos(phi), p.n[1], flat * Math.sin(phi)];
    }));
    for (const p of planes) expect(images.some((n) => dot(n, p.n) > 1 - 1e-12)).toBe(true);
  });

  it('finds where a ray leaves it, and through which facet', () => {
    const roll = mulberry32(5);
    let [worst, wrong, rays] = [0, 0, 0];
    while (rays < 20000) {
      const p: Vec3 = [roll() - 0.5, 0.7 * roll() - 0.47, roll() - 0.5];
      if (planes.some((q) => dot(q.n, p) > q.w)) continue;
      const d = normalize([2 * roll() - 1, 2 * roll() - 1, 2 * roll() - 1]);
      rays++;
      // every plane one by one: the nearest one ahead
      let [way, facet]: [number, Vec3] = [Infinity, [0, 0, 0]];
      for (const q of planes) {
        const along = dot(q.n, d);
        const s = (q.w - dot(q.n, p)) / along;
        if (along > 0 && s < way) [way, facet] = [s, q.n];
      }
      const found = leaveStone(p, d);
      worst = Math.max(worst, Math.abs(found.way - way));
      if (dot(found.facet, facet) < 1 - 1e-9) wrong++;
    }
    // exact but for rounding: a root of a linear function, numbers of the order of 1
    expect(worst).toBeLessThan(1e-12);
    expect(wrong).toBe(0);
    expect(LEAVE_STEPS).toBeLessThanOrEqual(8);
  });
});
