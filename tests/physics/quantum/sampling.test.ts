import { describe, expect, it } from 'vitest';
import { randomState } from '../../../src/physics/core/random';
import { detect, sampleIndex } from '../../../src/physics/quantum/sampling';
import { expectNear, mulberry32 } from '../helpers';

/** χ² quantile (Wilson–Hilferty) at z = 4.5 standard deviations, p ≈ 3e-6. */
const chi2Limit = (df: number) => df * (1 - 2 / (9 * df) + 4.5 * Math.sqrt(2 / (9 * df))) ** 3;

describe('sampleIndex', () => {
  it('inverts the cumulative sum', () => {
    const w = [1, 0, 3, 0, 0, 6]; // cumulative shares 0.1, 0.4, 1
    for (const [u, j] of [[0, 0], [0.0999, 0], [0.1001, 2], [0.3999, 2], [0.4001, 5], [0.999999, 5]]) {
      expect(sampleIndex(w, u), `u = ${u}`).toBe(j);
    }
    expect(sampleIndex(new Float32Array(w), 0.25)).toBe(2);
  });

  it('agrees with a direct search for random weights and random u', () => {
    const rand = mulberry32(11);
    for (let trial = 0; trial < 200; trial++) {
      const w = Array.from({ length: 1 + Math.floor(rand() * 40) }, () => (rand() < 0.3 ? 0 : rand()));
      const total = w.reduce((a, b) => a + b, 0);
      const u = rand();
      const j = sampleIndex(w, u);
      if (total === 0) {
        expect(j).toBe(-1);
        continue;
      }
      const before = w.slice(0, j).reduce((a, b) => a + b, 0);
      // 40 additions carry less than 1e-14 of round-off.
      expect(w[j]).toBeGreaterThan(0);
      expect(before).toBeLessThanOrEqual(u * total + 1e-14);
      expect(before + w[j]).toBeGreaterThanOrEqual(u * total - 1e-14);
    }
  });

  it('never returns an index of weight 0, also at the ends of [0, 1)', () => {
    expect(sampleIndex([0, 0, 2, 1], 0)).toBe(2);
    expect(sampleIndex([2, 1, 0, 0], 1 - 2 ** -53)).toBe(1);
    expect(sampleIndex([1, 0, 1], 0.5)).not.toBe(1);
    // Weights whose sum is not exact in float64.
    expect(sampleIndex([0.1, 0.2, 0.3, 0], 1 - 2 ** -53)).toBe(2);
  });

  it('returns −1 if there is no weight', () => {
    expect(sampleIndex([0, 0, 0], 0.3)).toBe(-1);
    expect(sampleIndex([], 0)).toBe(-1);
  });
});

const n = 16;
const L = 8;
const dx = L / n;
const centre = (i: number) => (i - n / 2) * dx;
/** Signed distance on the periodic line. */
const wrap = (d: number) => d - L * Math.round(d / L);
/** Cell column (or row) whose cell holds the coordinate. */
const cellOf = (x: number) => ((Math.round(x / dx) + n / 2) % n + n) % n;

/** ψ (re, im alternating) that is nonzero in one cell only. */
function oneCell(ix: number, iy: number): Float64Array {
  const psi = new Float64Array(2 * n * n);
  psi[2 * (iy * n + ix) + 1] = 0.7;
  return psi;
}

describe('detect', () => {
  it('returns null if there is no wave at all', () => {
    const r = randomState(1);
    expect(detect(new Float64Array(2 * n * n), null, n, L, 0.2, r)).toBeNull();
    expect(detect(new Float64Array(2 * n * n), new Float64Array(n * n), n, L, 0.2, r)).toBeNull();
  });

  it('places the hit uniformly inside the cell for s = 0', () => {
    const psi = oneCell(5, 12);
    const r = randomState(3);
    const N = 100000;
    const sum = [0, 0];
    const sq = [0, 0];
    let cross = 0;
    for (let i = 0; i < N; i++) {
      const d = detect(psi, null, n, L, 0, r)!;
      expect(d.where).toBe('sheet');
      const u = wrap(d.x - centre(5));
      const v = wrap(d.y - centre(12));
      // Half a cell, plus rounding of the coordinates.
      expect(Math.abs(u) <= dx / 2 + 1e-12 && Math.abs(v) <= dx / 2 + 1e-12).toBe(true);
      sum[0] += u;
      sum[1] += v;
      sq[0] += u * u;
      sq[1] += v * v;
      cross += u * v;
    }
    const var0 = (dx * dx) / 12;
    for (let c = 0; c < 2; c++) {
      // Five standard errors: the mean has √(var/N); u² of a uniform variable has variance (4/5)·var².
      expectNear(sum[c] / N, 0, 5 * Math.sqrt(var0 / N), `mean ${c}`);
      expectNear(sq[c] / N, var0, 5 * var0 * Math.sqrt(0.8 / N), `variance ${c}`);
    }
    expectNear(cross / N, 0, (5 * var0) / Math.sqrt(N), 'x and y independent');
  });

  it('adds a normal error of standard deviation s in x and in y', () => {
    const psi = oneCell(9, 6);
    const r = randomState(4);
    const N = 100000;
    const s = 0.3;
    const sum = [0, 0];
    const sq = [0, 0];
    let cross = 0;
    for (let i = 0; i < N; i++) {
      const d = detect(psi, null, n, L, s, r)!;
      // |error| is far below L/2 = 13·s, so the periodic difference is the error itself.
      const u = wrap(d.x - centre(9));
      const v = wrap(d.y - centre(6));
      sum[0] += u;
      sum[1] += v;
      sq[0] += u * u;
      sq[1] += v * v;
      cross += u * v;
    }
    const v0 = (dx * dx) / 12 + s * s;
    for (let c = 0; c < 2; c++) {
      expectNear(sum[c] / N, 0, 5 * Math.sqrt(v0 / N), `mean ${c}`);
      // Var(u²) ≤ 2·v0² (normal; the uniform part only lowers it).
      expectNear(sq[c] / N, v0, 5 * v0 * Math.sqrt(2 / N), `variance ${c}`);
    }
    expectNear(cross / N, 0, (5 * v0) / Math.sqrt(N), 'x and y independent');
  });

  it('wraps the hit back into the square', () => {
    const psi = oneCell(0, n - 1); // left edge, top edge
    const r = randomState(8);
    let high = 0;
    for (let i = 0; i < 5000; i++) {
      const d = detect(psi, null, n, L, 1, r)!;
      expect(Math.abs(d.x) <= L / 2 && Math.abs(d.y) <= L / 2).toBe(true);
      if (d.x > 0) high++;
    }
    // About half of the errors point across the left edge and must reappear on the right.
    expect(high).toBeGreaterThan(2000);
    expect(high).toBeLessThan(3000);
  });

  it('draws cells with probability ∝ |ψ|² (χ²)', () => {
    const psi = new Float32Array(2 * n * n);
    const p = new Float64Array(n * n);
    let total = 0;
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const j = iy * n + ix;
        if ((ix + 2 * iy) % 5 === 0) continue; // empty cells
        psi[2 * j] = (ix + 1) / 16; // not symmetric in x and y
        psi[2 * j + 1] = ((iy % 3) - 1) / 4;
        p[j] = psi[2 * j] ** 2 + psi[2 * j + 1] ** 2;
        total += p[j];
      }
    }
    const r = randomState(21);
    const N = 200000;
    const count = new Float64Array(n * n);
    for (let i = 0; i < N; i++) {
      const d = detect(psi, null, n, L, 0, r)!;
      count[cellOf(d.y) * n + cellOf(d.x)]++;
    }
    let chi2 = 0;
    let df = -1;
    for (let j = 0; j < n * n; j++) {
      if (p[j] === 0) {
        expect(count[j], `empty cell ${j}`).toBe(0);
        continue;
      }
      const e = (N * p[j]) / total;
      chi2 += (count[j] - e) ** 2 / e;
      df++;
    }
    expect(chi2).toBeLessThan(chi2Limit(df));
  });

  it('finds the electron at the edge with probability Σlost/(norm + Σlost), in the cells that took it', () => {
    // Norm 0.6 and lost 0.2: the edge share is 0.25, not 0.2.
    const psi = new Float64Array(2 * n * n);
    psi[2 * (3 * n + 10)] = Math.sqrt(0.6) / dx;
    const lost = new Float64Array(n * n);
    const cells = [
      [0, 7, 0.02],
      [15, 2, 0.06],
      [4, 0, 0.12],
    ];
    for (const [ix, iy, v] of cells) lost[iy * n + ix] = v;
    const r = randomState(77);
    const N = 100000;
    let edge = 0;
    const hits = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const d = detect(psi, lost, n, L, 0, r)!;
      if (d.where === 'edge') {
        edge++;
        const k = cells.findIndex(([ix, iy]) => cellOf(d.x) === ix && cellOf(d.y) === iy);
        expect(k, `edge hit at ${d.x}, ${d.y}`).toBeGreaterThanOrEqual(0);
        hits[k]++;
      } else {
        expect(cellOf(d.x)).toBe(10);
        expect(cellOf(d.y)).toBe(3);
      }
    }
    expectNear(edge / N, 0.25, 5 * Math.sqrt((0.25 * 0.75) / N), 'edge share');
    let chi2 = 0;
    for (let k = 0; k < 3; k++) {
      const e = (edge * cells[k][2]) / 0.2;
      chi2 += (hits[k] - e) ** 2 / e;
    }
    expect(chi2).toBeLessThan(chi2Limit(2));
  });

  it('still answers when the edge has taken everything', () => {
    const lost = new Float64Array(n * n);
    lost[13 * n + 1] = 1;
    const r = randomState(5);
    for (let i = 0; i < 100; i++) {
      const d = detect(new Float64Array(2 * n * n), lost, n, L, 0, r)!;
      expect(d.where).toBe('edge');
      expect(cellOf(d.x)).toBe(1);
      expect(cellOf(d.y)).toBe(13);
    }
  });

  it('gives the same outcomes from a copied state and advances the state', () => {
    const psi = new Float64Array(2 * n * n).fill(0.1);
    const lost = new Float64Array(n * n).fill(0.01);
    const a = randomState(123);
    for (let i = 0; i < 10; i++) detect(psi, lost, n, L, 0.4, a);
    expect(a.s).not.toBe(123);
    const b = { s: a.s };
    const first = Array.from({ length: 50 }, () => detect(psi, lost, n, L, 0.4, a));
    const second = Array.from({ length: 50 }, () => detect(psi, lost, n, L, 0.4, b));
    expect(second).toEqual(first);
    expect(b.s).toBe(a.s);
  });
});
