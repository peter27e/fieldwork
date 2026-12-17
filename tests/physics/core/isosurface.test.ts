import { describe, expect, it } from 'vitest';
import { extractIsosurface, sampleGrid } from '../../../src/physics/core/isosurface';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { expectNear, observedOrder } from '../helpers';

interface Mesh {
  positions: Float64Array;
  indices: Uint32Array;
}

/** Area, signed volume (divergence theorem, V = Σ v₀·(v₁ × v₂)/6) and topology of a mesh. */
function analyse(m: Mesh) {
  const P = m.positions;
  const I = m.indices;
  let area = 0;
  let volume = 0;
  const directed = new Map<string, number>();
  const used = new Set<number>();
  const nVert = P.length / 3;
  let degenerateIndex = 0;
  let outOfRange = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t];
    const b = I[t + 1];
    const c = I[t + 2];
    if (a === b || b === c || a === c) degenerateIndex++;
    if (a >= nVert || b >= nVert || c >= nVert) outOfRange++;
    used.add(a).add(b).add(c);
    const ax = P[3 * a], ay = P[3 * a + 1], az = P[3 * a + 2];
    const bx = P[3 * b], by = P[3 * b + 1], bz = P[3 * b + 2];
    const cx = P[3 * c], cy = P[3 * c + 1], cz = P[3 * c + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    area += 0.5 * Math.hypot(nx, ny, nz);
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = `${p},${q}`;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    }
  }
  // Watertight and consistently oriented: each directed edge once, and its reverse exactly once.
  let badEdges = 0;
  for (const [key, count] of directed) {
    const [p, q] = key.split(',');
    if (count !== 1 || directed.get(`${q},${p}`) !== 1) badEdges++;
  }
  const V = used.size;
  const E = directed.size / 2;
  const F = I.length / 3;
  return { area, volume, badEdges, euler: V - E + F, degenerateIndex, outOfRange, triangles: F };
}

/** Sample f on a cube [−half, half]³ (shifted by `shift`) with spacing h. */
function cubeGrid(f: (p: Vec3) => number, half: number, h: number, shift: Vec3 = [0, 0, 0]) {
  const n = Math.ceil((2 * half) / h) + 1;
  return sampleGrid(f, [-half + shift[0], -half + shift[1], -half + shift[2]], h, [n, n, n]);
}

describe('sampleGrid', () => {
  it('stores fn(origin + spacing·(i, j, k)) at index i + nx·(j + ny·k)', () => {
    const origin: Vec3 = [0.5, -1, 2];
    const h = 0.25;
    const g = sampleGrid((p: Vec3) => p[0] + 10 * p[1] + 100 * p[2], origin, h, [3, 4, 5]);
    expect([g.nx, g.ny, g.nz]).toEqual([3, 4, 5]);
    expect(g.spacing).toBe(h);
    expect(Array.from(g.origin)).toEqual(origin);
    expect(g.values.length).toBe(60);
    for (let k = 0; k < 5; k++)
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 3; i++) {
          const x = origin[0] + i * h;
          const y = origin[1] + j * h;
          const z = origin[2] + k * h;
          // Coordinates are exact binary fractions here, so the values are exact.
          expectNear(g.values[i + 3 * (j + 4 * k)], x + 10 * y + 100 * z, 1e-12, `value(${i},${j},${k})`);
        }
  });
});

describe('extractIsosurface', () => {
  const R = 1;
  // Generic centre offsets, so no grid value equals the level exactly.
  const centres: Vec3[] = [
    [0.0137, -0.0213, 0.0071],
    [-0.0311, 0.0179, 0.0242],
    [0.0254, 0.0331, -0.0187],
  ];
  const dist = (c: Vec3) => (p: Vec3) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);

  it('returns an empty mesh when the level is never crossed', () => {
    const g = cubeGrid(dist([0, 0, 0]), 1, 0.25);
    const m = extractIsosurface(g, 10);
    expect(m.positions.length).toBe(0);
    expect(m.indices.length).toBe(0);
  });

  it('sphere: watertight, consistently oriented, genus 0 (V − E + F = 2), no repeated corners', () => {
    for (const c of centres) {
      for (const h of [0.2, 0.1]) {
        const s = analyse(extractIsosurface(cubeGrid(dist(c), 1.3, h), R));
        expect(s.triangles).toBeGreaterThan(0);
        expect(s.badEdges).toBe(0);
        expect(s.euler).toBe(2);
        expect(s.degenerateIndex).toBe(0);
        expect(s.outOfRange).toBe(0);
      }
    }
  });

  it('winding gives normals towards increasing values: outward for |p − c|, inward for R² − |p − c|²', () => {
    const c = centres[0];
    const h = 0.1;
    const out = extractIsosurface(cubeGrid(dist(c), 1.3, h), R);
    const inn = extractIsosurface(
      cubeGrid((p) => R * R - ((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2), 1.3, h),
      0,
    );
    const vExact = (4 / 3) * Math.PI * R ** 3;
    const vo = analyse(out).volume;
    const vi = analyse(inn).volume;
    // Signed volume ≈ ±4π/3 up to the O(h²) discretisation error (< 5 % at h = R/10).
    expect(vo).toBeGreaterThan(0.95 * vExact);
    expect(vi).toBeLessThan(-0.95 * vExact);

    // Per triangle: normal · (centroid − c) > 0 for the outward mesh.
    const P = out.positions;
    const I = out.indices;
    let wrong = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, d] = [I[t], I[t + 1], I[t + 2]];
      const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]];
      const v = [P[3 * d] - P[3 * a], P[3 * d + 1] - P[3 * a + 1], P[3 * d + 2] - P[3 * a + 2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const nn = Math.hypot(n[0], n[1], n[2]);
      if (nn < 1e-9 * h * h) continue; // sliver with no meaningful normal
      const cen = [0, 1, 2].map((k) => (P[3 * a + k] + P[3 * b + k] + P[3 * d + k]) / 3 - c[k]);
      if (n[0] * cen[0] + n[1] * cen[1] + n[2] * cen[2] <= 0) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('places every vertex on the level set within the linear-interpolation error', () => {
    for (const h of [0.2, 0.1, 0.05]) {
      const c = centres[1];
      const m = extractIsosurface(cubeGrid(dist(c), 1.3, h), R);
      // Vertices come from linear interpolation along cell edges of length ℓ ≤ √3·h (edges of
      // cubes or of a tetrahedral split). Along an edge, |p − c| has second derivative ≤ 1/r_min,
      // so interpolation error ≤ ℓ²/(8·r_min) with r_min ≥ R − ℓ.
      const l = Math.sqrt(3) * h;
      const bound = (l * l) / (8 * (R - l)) + 1e-12;
      let worst = 0;
      for (let i = 0; i < m.positions.length; i += 3) {
        const r = Math.hypot(m.positions[i] - c[0], m.positions[i + 1] - c[1], m.positions[i + 2] - c[2]);
        worst = Math.max(worst, Math.abs(r - R));
      }
      expect(worst, `h = ${h}`).toBeLessThanOrEqual(bound);
    }
  });

  it('area and volume of a sphere converge at O(h²)', () => {
    const A = 4 * Math.PI * R * R;
    const V = (4 / 3) * Math.PI * R ** 3;
    const hs = [0.2, 0.1, 0.05];
    // Average |error| over three generic centre offsets to wash out grid-alignment noise.
    const errs = hs.map((h) => {
      let eA = 0;
      let eV = 0;
      for (const c of centres) {
        const s = analyse(extractIsosurface(cubeGrid(dist(c), 1.3, h), R));
        eA += Math.abs(s.area - A) / centres.length;
        eV += Math.abs(s.volume - V) / centres.length;
      }
      return { eA, eV };
    });
    for (let i = 0; i + 1 < hs.length; i++) {
      // Linear interpolation of a smooth level set: leading error C·h², grid-alignment noise is
      // of higher order once averaged. Observed order 2 ± 0.5 per halving.
      const pA = observedOrder(errs[i].eA, errs[i + 1].eA);
      const pV = observedOrder(errs[i].eV, errs[i + 1].eV);
      expect(pA, `area order between h = ${hs[i]} and ${hs[i + 1]}`).toBeGreaterThan(1.5);
      expect(pA).toBeLessThan(2.5);
      expect(pV, `volume order between h = ${hs[i]} and ${hs[i + 1]}`).toBeGreaterThan(1.5);
      expect(pV).toBeLessThan(2.5);
    }
    // And absolute size: inscribed facets with vertices ≤ ℓ²/(8R) inside give relative errors
    // of order (ℓ/R)²; at h = 0.05 (ℓ = √3·h) that is ≲ 1 %.
    expect(errs[2].eA / A).toBeLessThan(0.0075);
    expect(errs[2].eV / V).toBeLessThan(0.0075);
  });

  it('torus: watertight genus 1 (V − E + F = 0) with area 4π²·R·r and volume 2π²·R·r²', () => {
    const Rt = 1;
    const rt = 0.4;
    const f = (p: Vec3) => Math.hypot(Math.hypot(p[0], p[1]) - Rt, p[2]);
    const shift: Vec3 = [0.0123, -0.0097, 0.0211];
    const results = [0.1, 0.05].map((h) => {
      const n = Math.ceil(3 / h) + 1;
      const nz = Math.ceil(1.2 / h) + 1;
      const g = sampleGrid(f, [-1.5 + shift[0], -1.5 + shift[1], -0.6 + shift[2]], h, [n, n, nz]);
      return analyse(extractIsosurface(g, rt));
    });
    for (const s of results) {
      expect(s.badEdges).toBe(0);
      expect(s.euler).toBe(0);
    }
    const A = 4 * Math.PI ** 2 * Rt * rt;
    const V = 2 * Math.PI ** 2 * Rt * rt * rt;
    // O(h²) with curvature scale r = 0.4: (ℓ/r)² ≈ 5 % at h = 0.05; the error must also shrink.
    const eA = results.map((s) => Math.abs(s.area - A) / A);
    const eV = results.map((s) => Math.abs(s.volume - V) / V);
    expect(eA[1]).toBeLessThan(0.05);
    expect(eV[1]).toBeLessThan(0.05);
    expect(eA[1]).toBeLessThan(eA[0]);
    expect(eV[1]).toBeLessThan(eV[0]);
  });

  it('two separate spheres give two closed components (V − E + F = 4)', () => {
    const f = (p: Vec3) =>
      Math.min(Math.hypot(p[0] + 0.7, p[1] - 0.013, p[2] + 0.021), Math.hypot(p[0] - 0.7, p[1] + 0.017, p[2] - 0.009));
    const s = analyse(extractIsosurface(cubeGrid(f, 1.4, 0.08), 0.45));
    expect(s.badEdges).toBe(0);
    expect(s.euler).toBe(4);
    // Total volume ≈ 2·(4/3)π·0.45³ within the O(h²) error (h/r ≈ 0.18 ⇒ a few %).
    const V = 2 * (4 / 3) * Math.PI * 0.45 ** 3;
    expect(Math.abs(s.volume - V) / V).toBeLessThan(0.08);
  });
});
