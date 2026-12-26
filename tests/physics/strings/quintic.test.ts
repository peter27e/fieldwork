import { describe, expect, it } from 'vitest';
import { leftOut, quinticError, quinticNet, quinticPoint, quinticTangents, quinticTopology, shadow, type Vec4 } from '../../../src/physics/strings/quintic';
import { EPS, expectNear, expectVecNear, mulberry32, uniform } from '../helpers';

const TAU = 2 * Math.PI;
const K = [0, 1, 2, 3, 4];
const distance4 = (a: Vec4, b: Vec4): number => Math.hypot(...a.map((x, i) => x - b[i]!));
/** (a + ib)⁵ by multiplying, not with the polar form that the solver may use. */
function fifth([a, b]: [number, number]): [number, number] {
  let [x, y] = [a, b];
  for (let i = 0; i < 4; i++) [x, y] = [x * a - y * b, x * b + y * a];
  return [x, y];
}

describe('slice of the quintic', () => {
  it('z₁⁵ + z₂⁵ = 1 on all 25 pieces', () => {
    const rand = mulberry32(720);
    // z = (…)^(2/5) is right to about 6·EPS of itself (exponential, power, sine and cosine), five times as much for the fifth power and 4·EPS more for multiplying;
    // |z₁|⁵ and |z₂|⁵ are at most cosh²1 = 2.38: 2 · 2.38 · 34 EPS
    const tol = 170 * EPS;
    for (const k1 of K) {
      for (const k2 of K) {
        for (let i = 0; i < 200; i++) {
          const z = quinticPoint(uniform(rand, -1, 1), uniform(rand, 0, Math.PI / 2), k1, k2);
          const [a, b] = [fifth([z[0], z[1]]), fifth([z[2], z[3]])];
          expectNear(Math.hypot(a[0] + b[0] - 1, a[1] + b[1]), 0, tol, `piece ${k1}, ${k2}`);
          expectNear(quinticError(z), 0, tol, 'what the scene shows');
        }
      }
    }
  });

  it('tells how far a point is off the surface', () => {
    expect(quinticError([1, 0, 0, 0])).toBe(0);
    expect(quinticError([0, 0, 0, 0])).toBe(1);
    expectNear(quinticError([1, 0, 1, 0]), 1, 8 * EPS);
    expectNear(quinticError([0, 1, 0, 0]), Math.SQRT2, 8 * EPS, 'i⁵ = i'); // |i − 1|
  });

  it('five pieces meet at z₁ = 0 and five at z₂ = 0, the fifth roots of 1', () => {
    for (const k of K) {
      for (const j of K) {
        expectVecNear(quinticPoint(0, 0, k, j), [Math.cos((TAU * k) / 5), Math.sin((TAU * k) / 5), 0, 0], 4 * EPS, 'ζ = 0');
        expectVecNear(quinticPoint(0, Math.PI / 2, j, k), [0, 0, Math.cos((TAU * k) / 5), Math.sin((TAU * k) / 5)], 4 * EPS, 'ζ = iπ/2');
      }
    }
  });

  it('the pieces hang together along the edges y = 0 and y = π/2', () => {
    for (let i = 0; i <= 20; i++) {
      const x = i / 20;
      for (const k1 of K) {
        for (const k2 of K) {
          expectVecNear(quinticPoint(-x, 0, k1, k2), quinticPoint(x, 0, k1, (k2 + 1) % 5), 24 * EPS, `y = 0, x = ${x}`);
          expectVecNear(quinticPoint(x, Math.PI / 2, k1, k2), quinticPoint(-x, Math.PI / 2, (k1 + 1) % 5, k2), 24 * EPS, `y = π/2, x = ${x}`);
        }
      }
    }
  });

  it('has no tear inside a piece', () => {
    const n = 160;
    const h = Math.hypot(2 / n, Math.PI / 2 / n);
    // cosh and sinh grow by at most cosh 1 per unit, and |a^s − b^s| ≤ 2^(1+s)·|a − b|^s for a, b in the right half plane (s = 2/5): of both coordinates together at most √2 times that.
    // A wrong branch would jump by |1 − e^(4πi/5)| = 1.9 times |z|
    const most = Math.SQRT2 * 2 ** 1.4 * (Math.cosh(1) * h) ** 0.4;
    expect(most).toBeLessThan(0.9);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const [x, y] = [-1 + (2 * i) / n, (Math.PI / 2) * (j / n)];
        expect(distance4(quinticPoint(x, y, 1, 3), quinticPoint(x + 2 / n, y + Math.PI / 2 / n, 1, 3))).toBeLessThan(most);
      }
    }
  });
});

describe('directions along the surface', () => {
  const rand = mulberry32(722);
  const inner = (a: Vec4, b: Vec4): number => a.reduce((s, x, i) => s + x * b[i]!, 0);
  const some = (): Vec4 => quinticPoint(uniform(rand, -1, 1), uniform(rand, 0, Math.PI / 2), Math.floor(5 * rand()), Math.floor(5 * rand()));

  it('two of them, at right angles, of the same length and never zero', () => {
    const corners = K.flatMap((k): Vec4[] => [quinticPoint(0, 0, k, 0), quinticPoint(0, Math.PI / 2, 0, k)]);
    for (const z of [...Array.from({ length: 400 }, some), ...corners]) {
      const [a, b] = quinticTangents(z);
      const size = inner(a, a);
      // |z₁|⁵ + |z₂|⁵ ≥ 1, so the larger of both is at least 2^(−1/5) and its fourth power squared 2^(−8/5)
      expect(size).toBeGreaterThan(0.32);
      expectNear(inner(b, b), size, 8 * EPS * size, 'as long');
      expectNear(inner(a, b), 0, 8 * EPS * size, 'at right angles');
      // i times the first: (x + iy)·i = −y + ix
      expect(b).toEqual([-a[1], a[0], -a[3], a[2]]);
    }
  });

  it('a small step along them stays on the surface', () => {
    const h = 1e-4;
    for (let i = 0; i < 300; i++) {
      const z = some();
      for (const t of quinticTangents(z)) {
        const l = Math.hypot(...t);
        // of f = z₁⁵ + z₂⁵ − 1 only the terms from h² on are left: 10·|z|³·h² with |z|³ ≤ 1.19³ for each, and 10·|z|²·h³ far below that
        expect(quinticError(z.map((x, k) => x + (h * t[k]!) / l) as Vec4)).toBeLessThan(2 * 10 * 1.19 ** 3 * h * h * 1.01);
      }
    }
  });

  it('the pieces lie along them', () => {
    // central differences: the error is h²/6 times the third derivative of (cosh ζ)^0.4, (sinh ζ)^0.4. Away from the corners (|ζ| > 0.3) that is below 0.4·0.6·1.6·0.3^(−2.6)·2 < 20
    const h = 1e-4;
    for (let i = 0; i < 300; i++) {
      const [x, y, k1, k2] = [uniform(rand, 0.3, 0.95) * (rand() < 0.5 ? -1 : 1), uniform(rand, 0.1, 1.4), Math.floor(5 * rand()), Math.floor(5 * rand())];
      const [a, b] = quinticTangents(quinticPoint(x, y, k1, k2));
      for (const [dx, dy] of [[h, 0], [0, h]] as const) {
        const [p, q] = [quinticPoint(x + dx, y + dy, k1, k2), quinticPoint(x - dx, y - dy, k1, k2)];
        const d = p.map((v, k) => (v - q[k]!) / (2 * h)) as Vec4;
        const n = inner(a, a);
        const [u, v] = [inner(d, a) / n, inner(d, b) / n];
        const rest = Math.hypot(...d.map((w, k) => w - u * a[k]! - v * b[k]!));
        // rounding of the difference: 2·1.6·8 EPS / 2h
        expect(rest).toBeLessThan((20 * h * h) / 3 + (13 * EPS) / h);
      }
    }
  });
});

describe('a net over the pieces', () => {
  const net = quinticNet(8, 3);
  const point = (i: number): Vec4 => [...net.z.subarray(4 * i, 4 * i + 4)] as Vec4;

  it('has the points of the formula, piece after piece, and triangles only inside a piece', () => {
    expect([net.points, net.indices]).toEqual([9 * 4, 8 * 3 * 6]);
    expect([net.z.length, net.at.length, net.index.length]).toEqual([25 * 36 * 4, 25 * 36 * 2, 25 * 144]);
    for (let i = 0; i < 25 * 36; i++) {
      const [x, y] = [net.at[2 * i]!, net.at[2 * i + 1]!];
      const [piece, m] = [Math.floor(i / 36), i % 36];
      expect([x, y]).toEqual([-1 + (m % 9) / 4, (Math.PI / 2) * (Math.floor(m / 9) / 3)]);
      expect(point(i)).toEqual(quinticPoint(x, y, piece % 5, Math.floor(piece / 5)));
    }
    net.index.forEach((v, i) => expect(Math.floor(v / 36)).toBe(Math.floor(i / 144)));
  });

  it('covers every piece once, all triangles the same way round', () => {
    for (let t = 0; t < net.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [net.at[2 * net.index[t + k]!]!, net.at[2 * net.index[t + k]! + 1]!]) as [number[], number[], number[]];
      const area = ((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)) / 2;
      expectNear(area, (2 * (Math.PI / 2)) / (8 * 3 * 2), 8 * EPS);
    }
  });

  it('refuses a net without the points where pieces meet', () => {
    for (const [a, b] of [[7, 3], [0, 3], [8, 0], [8, 2.5], [NaN, 3]] as const) expect(() => quinticNet(a, b), `${a} × ${b}`).toThrow('whole numbers of cells');
  });

  it('ends exactly at the corners, however many cells it has', () => {
    for (let along = 1; along <= 30; along++) {
      const { z, at, points } = quinticNet(2, along);
      // the middle of the last row of the first piece
      const i = points - 2;
      expect([at[2 * i], at[2 * i + 1]]).toEqual([0, Math.PI / 2]);
      expect([z[4 * i], z[4 * i + 1]], `${along} cells`).toEqual([0, 0]);
    }
  });

  /** Counted on the net itself: points at the same place are one, an edge that belongs to one triangle is open. */
  function counted(pieces: number): { parts: number; holes: number; ends: number } {
    const n = pieces * net.points;
    const name: number[] = [];
    const places: Vec4[] = [];
    for (let i = 0; i < n; i++) {
      const z = point(i);
      // neighbouring points of this net are at least 0.05 apart
      let k = places.findIndex((p) => distance4(p, z) < 1e-9);
      if (k < 0) k = places.push(z) - 1;
      name.push(k);
    }
    const parent = places.map((_, i) => i);
    const top = (i: number): number => (parent[i] === i ? i : (parent[i] = top(parent[i]!)));
    const edges = new Map<string, [number, number, number]>();
    const triangles = (pieces * net.indices) / 3;
    for (let t = 0; t < triangles; t++) {
      const v = [0, 1, 2].map((k) => name[net.index[3 * t + k]!]!);
      for (let k = 0; k < 3; k++) {
        const [a, b] = [v[k]!, v[(k + 1) % 3]!].sort((p, q) => p - q) as [number, number];
        const e = edges.get(`${a} ${b}`) ?? [a, b, 0];
        e[2]++;
        edges.set(`${a} ${b}`, e);
        parent[top(a)] = top(b);
      }
    }
    const parts = new Set(places.map((_, i) => top(i))).size;
    // the open edges, joined to rings
    const ring = places.map((_, i) => i);
    const end = (i: number): number => (ring[i] === i ? i : (ring[i] = end(ring[i]!)));
    const open = [...edges.values()].filter((e) => e[2] === 1);
    for (const e of edges.values()) expect(e[2], 'never more than two triangles at an edge').toBeLessThanOrEqual(2);
    for (const [a, b] of open) ring[end(a)] = end(b);
    const ends = new Set(open.map(([a]) => end(a))).size;
    const euler = places.length - edges.size + triangles;
    return { parts, holes: (2 * parts - ends - euler) / 2, ends };
  }

  it('the whole slice: one part, six holes, five open ends', () => {
    // a smooth plane curve of degree 5 has (5 − 1)·(5 − 2)/2 = 6 holes and meets the line at infinity in 5 points
    expect(quinticTopology(25)).toEqual({ parts: 1, holes: 6, ends: 5 });
    expect(counted(25)).toEqual({ parts: 1, holes: 6, ends: 5 });
  });

  it('on the way there: the rule of the edges agrees with the net itself', () => {
    expect(quinticTopology(1)).toEqual({ parts: 1, holes: 0, ends: 1 });
    expect(quinticTopology(5), 'five pieces round a corner are a disc').toEqual({ parts: 1, holes: 0, ends: 1 });
    for (let n = 1; n <= 25; n++) expect(quinticTopology(n), `${n} pieces`).toEqual(counted(n));
    for (const n of [0, 26, 2.5, NaN]) expect(() => quinticTopology(n)).toThrow(RangeError);
  });
});

describe('its shadow in space', () => {
  it('and what it leaves out are together as long as the point is far', () => {
    const rand = mulberry32(723);
    for (let i = 0; i < 100; i++) {
      const [z, alpha] = [[1, 2, 3, 4].map(() => uniform(rand, -2, 2)) as Vec4, uniform(rand, -10, 10)];
      expectNear(Math.hypot(...shadow(z, alpha), leftOut(z, alpha)), Math.hypot(...z), 16 * EPS, 'length');
      // a quarter turn later the shadow shows what it left out
      expectNear(shadow(z, alpha + Math.PI / 2)[2], leftOut(z, alpha), 40 * EPS, 'a quarter turn');
    }
    expect(leftOut([1, 2, 3, 4], 0)).toBe(4);
  });

  it('turns the two imaginary directions into each other', () => {
    const z: Vec4 = [1, 2, 3, 4];
    expect(shadow(z, 0)).toEqual([1, 3, 2]);
    expectVecNear(shadow(z, Math.PI / 2), [1, 3, 4], 4 * EPS);
    expectVecNear(shadow(z, Math.PI / 6), [1, 3, Math.sqrt(3) + 2], 8 * EPS);
  });
});
