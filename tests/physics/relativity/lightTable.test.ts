import { describe, expect, it } from 'vitest';
import { cross, dot, norm, normalize, scale, type Vec3 } from '../../../src/physics/core/vec3';
import { LightTable, lookUp } from '../../../src/physics/relativity/lightTable';
import { traceSight } from '../../../src/physics/relativity/photon';
import { EPS, mulberry32, randomUnitVector } from '../helpers';

/**
 * The table against `traceSight` (adaptive, followed for every ray). Its errors: the cubic between columns, whose remainder is 3/128·Δs⁴·max|f⁗| with f = f(s) and
 * Δs = 30.6/319 = 0.096, so 2.0e-6·max|f⁗|, where f changes over Δs ~ 1 and f⁗ is a few times f: below the 1e-5 of the contract. The first test checks the order instead of
 * trusting that estimate. Then the one step of RK4 from a row (h ≤ 0.1: h⁵/120 = 8e-8 times the fifth derivative) and the float32 of the table (6e-8 relative).
 */
const LIMIT = 1e-5;
const RADII = [0.3, 1, 1.9, 2.05, 2.5, 3, 4, 6, 10, 25, 60];
const RING = { inner: 6, outer: 18 };
const SHADOW = 3 * Math.sqrt(3);
const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));

interface Ray { r: number; out: Vec3; n: Vec3; normal: Vec3; edge: number }
/** Directions all around, half of them close to the edge of the shadow: b/(3√3) − 1 from 1e-1 down to 1e-5. */
function rays(r: number, count: number, seed: number): Ray[] {
  const random = mulberry32(seed);
  const list: Ray[] = [];
  const V = Math.sqrt(2 / r);
  while (list.length < count) {
    const out = randomUnitVector(random);
    const normal = randomUnitVector(random);
    const side = normalize(cross(out, randomUnitVector(random)));
    let theta = Math.acos(1 - 2 * random());
    if (list.length % 2) {
      const b = SHADOW * (1 + (random() < 0.5 ? -1 : 1) * 10 ** (-1 - 4 * random()));
      const s = b / Math.hypot(r, b * V);
      if (s > 1) continue;
      theta = Math.atan2(b * V, r) + (random() < 0.5 ? Math.asin(s) : Math.PI - Math.asin(s));
      if (!(theta > 0 && theta < Math.PI)) continue;
    }
    const n = normalize([0, 1, 2].map((k) => out[k]! * Math.cos(theta) + side[k]! * Math.sin(theta)) as Vec3);
    const E = 1 + V * dot(n, out);
    list.push({ r, out, n, normal, edge: Math.abs((r * norm(cross(n, out))) / E / SHADOW - 1) });
  }
  return list;
}

/** Largest errors of the table over the rays: of the direction on the sky, and of the radius (relative) and the place of the crossings. */
function errors(table: LightTable, list: Ray[]): { sky: number; radius: number; place: number; crossings: number; skies: number } {
  const worst = { sky: 0, radius: 0, place: 0, crossings: 0, skies: 0 };
  for (const { r, out, n, normal } of list) {
    table.set(r);
    const exact = traceSight(scale(out, r), n, normal, 1e-12);
    const got = lookUp(table, out, n, { normal, ...RING });
    expect(got.seen, `r = ${r}, n·out = ${dot(n, out)}`).toBe(exact.fate === 'sky');
    if (exact.sky) {
      worst.sky = Math.max(worst.sky, angle(got.sky, exact.sky));
      worst.skies++;
    }
    // `traceSight` lists four crossings, all outside r = 2. For an eye inside the first pass may be missing there, and the fourth one listed is then the fifth: beyond the 4π of the table.
    const late = r < 2 && exact.crossings.length === 4;
    const want = exact.crossings.slice(0, late ? 3 : 4).filter((p) => norm(p) >= RING.inner && norm(p) <= RING.outer);
    // a crossing at the very rim may fall on either side
    if (exact.crossings.some((p) => Math.min(Math.abs(norm(p) / RING.inner - 1), Math.abs(norm(p) / RING.outer - 1)) < 1e-4)) continue;
    if (!late) expect(got.crossings.length, `r = ${r}, n·out = ${dot(n, out)}`).toBe(want.length);
    want.forEach((p, k) => {
      worst.radius = Math.max(worst.radius, Math.abs(norm(got.crossings[k]!) / norm(p) - 1));
      worst.place = Math.max(worst.place, angle(got.crossings[k]!, p));
      worst.crossings++;
    });
  }
  return worst;
}

describe('table of light paths', () => {
  it('has the order of a cubic: twice the columns, a sixteenth of the error', () => {
    const list = [4, 10, 25].flatMap((r, k) => rays(r, 400, 50 + k));
    const coarse = errors(new LightTable(64), list);
    const fine = errors(new LightTable(128), list);
    // 2⁴ with a factor 2 of slack: the largest error of either table sits at another ray, and the terms of the next order still count at Δs = 0.4
    for (const k of ['sky', 'radius'] as const) expect(coarse[k] / fine[k], `${k}: ${coarse[k]} → ${fine[k]}`).toBeGreaterThan(8);
  });

  it.each(RADII)('agrees with every path followed on its own, eye at r = %s', (r) => {
    const e = errors(new LightTable(), rays(r, 1200, Math.round(100 * r)));
    expect(e.skies).toBeGreaterThan(50);
    if (r >= 6) expect(e.crossings).toBeGreaterThan(50);
    expect(e.sky).toBeLessThan(LIMIT);
    expect(e.radius).toBeLessThan(LIMIT);
    expect(e.place).toBeLessThan(1e-12); // the crossing lies in the plane at an angle that needs no table; float64 rounding of a few steps
  });

  it('second and third images of the ring are among them', () => {
    const table = new LightTable();
    table.set(25);
    const counts = rays(25, 4000, 9).map((x) => lookUp(table, x.out, x.n, { normal: x.normal, ...RING }).crossings.length);
    expect(Math.max(...counts)).toBeGreaterThanOrEqual(2);
  });

  it('without bending light goes straight along n + √(2/r)·out, and what is seen stays physical', () => {
    const table = new LightTable();
    for (const r of RADII) {
      table.set(r, 0);
      for (const x of rays(r, 200, 7)) {
        const got = lookUp(table, x.out, x.n);
        expect(got.seen).toBe(traceSight(scale(x.out, r), x.n).fate === 'sky');
        if (!got.seen) continue;
        const v = [0, 1, 2].map((k) => x.n[k]! + Math.sqrt(2 / r) * x.out[k]!) as Vec3;
        // the bend is 0 but for the first term the series leaves out, (π/32)¹³/13! per row, and rounding: float64 along some 100 rows, on ψ of either side
        expect(angle(got.sky, v)).toBeLessThan(1000 * EPS);
      }
    }
  });

  it('exactly outwards and exactly at the hole nothing breaks', () => {
    const table = new LightTable();
    for (const r of RADII) {
      table.set(r);
      const out: Vec3 = [0, 0, 1];
      const away = lookUp(table, out, out, { normal: [0, 1, 0], ...RING });
      expect(away.seen).toBe(true);
      expect(angle(away.sky, out)).toBeLessThan(1e-9);
      const at = lookUp(table, out, [0, 0, -1], { normal: [0, 1, 0], ...RING });
      expect(at.seen).toBe(false);
      expect([...at.sky, ...at.crossings.flat()].every(Number.isFinite)).toBe(true);
      expect([...table.bend, ...table.nodes].every(Number.isFinite)).toBe(true);
    }
  });

  it('computes again only if something changed', () => {
    const table = new LightTable(64);
    expect(table.set(10)).toBe(true);
    expect(table.set(10)).toBe(false);
    expect(table.set(10, 0.5)).toBe(true);
    expect(table.set(10.001, 0.5)).toBe(true);
    expect(table.set(10.001, 0.5)).toBe(false);
  });
});
