import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { add, cross, dot, norm, normalize, scale, sub } from '../../../src/physics/core/vec3';
import { nextRandom, randomState } from '../../../src/physics/core/random';
import { changeCoords, Surface, type Hill, type Shape } from '../../../src/physics/tensors/surface';
import { EPS, diff4, diff4Vec, expectNear, expectRel, expectVecNear, randomUnitVector, simpson, uniform } from '../helpers';

// ---------------------------------------------------------------- independent reference

const PI = Math.PI;
const PLANE: Shape = { kind: 'plane', half: 4 };
const SADDLE: Shape = { kind: 'saddle', half: 4, a: 3 };
const SPHERE: Shape = { kind: 'sphere', R: 2 };
const TORUS: Shape = { kind: 'torus', R: 2.5, r: 0.9 };
const SHAPES: Shape[] = [PLANE, SADDLE, SPHERE, TORUS];

const rng = (seed: number): (() => number) => {
  const s = randomState(seed);
  return () => nextRandom(s);
};

const torusPoint = (R: number, r: number, u: number, v: number): Vec3 => [(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), -(R + r * Math.cos(v)) * Math.sin(u)];
const spherePoint = (R: number, u: number, v: number): Vec3 => [R * Math.cos(v) * Math.cos(u), R * Math.sin(v), -R * Math.cos(v) * Math.sin(u)];

/** A random base point, away from the edge of the square. */
function basePoint(s: Shape, rand: () => number): Vec3 {
  if (s.kind === 'sphere') return scale(randomUnitVector(rand), s.R);
  if (s.kind === 'torus') return torusPoint(s.R, s.r, uniform(rand, -PI, PI), uniform(rand, -PI, PI));
  return [uniform(rand, -0.7, 0.7) * s.half, 0, uniform(rand, -0.7, 0.7) * s.half];
}

function normalOfBase(s: Shape, b: Vec3): Vec3 {
  if (s.kind === 'sphere') return scale(b, 1 / s.R);
  if (s.kind === 'torus') {
    const rho = Math.hypot(b[0], b[2]);
    return scale([b[0] - (s.R * b[0]) / rho, b[1], b[2] - (s.R * b[2]) / rho], 1 / s.r);
  }
  return [0, 1, 0];
}

const f0 = (s: Shape, b: Vec3): number => (s.kind === 'saddle' ? (b[0] * b[0] - b[2] * b[2]) / (2 * s.a) : 0);

function heightByHand(s: Shape, hills: readonly Hill[], b: Vec3): number {
  let f = f0(s, b);
  for (const h of hills) f += h.height * Math.exp(-(norm(sub(b, h.at)) ** 2) / (2 * h.width * h.width));
  return f;
}

/** Hills and dents: |height| ≤ 0.35, width 0.7 to 1.2, so the surface does not fold. */
function hillsFor(s: Shape, seed: number, n = 4): Hill[] {
  const rand = rng(seed);
  return Array.from({ length: n }, (_, i) => ({ at: basePoint(s, rand), height: (i % 2 === 0 ? 1 : -1) * uniform(rand, 0.15, 0.35), width: uniform(rand, 0.7, 1.2) }));
}

const variants = (seed: number): { name: string; s: Shape; surf: Surface }[] =>
  SHAPES.flatMap((s, i) => [
    { name: `bare ${s.kind}`, s, surf: new Surface(s) },
    { name: `${s.kind} with hills`, s, surf: new Surface(s, hillsFor(s, seed + i)) },
  ]);

/** Second derivative, five points: truncation h⁴·|f⁽⁶⁾|/90, round-off about 6·ε·|f|/h². */
const second = (f: (x: number) => Vec3, h: number): Vec3 => {
  const [a, b, c, d, e] = [f(2 * h), f(h), f(0), f(-h), f(-2 * h)];
  return [0, 1, 2].map((i) => (-a[i] + 16 * b[i] - 30 * c[i] + 16 * d[i] - e[i]) / (12 * h * h)) as Vec3;
};

/** K from the metric alone (Brioschi). d/du, d/dv of E, F, G by differences. */
function brioschi(surf: Surface, u: number, v: number, h: number): number {
  const g = (du: number, dv: number): number[] => surf.metric(u + du, v + dv).g;
  const [E, F, G] = g(0, 0);
  const du = diff4Vec((x) => g(x, 0), 0, h);
  const dv = diff4Vec((x) => g(0, x), 0, h);
  const uu = second((x) => g(x, 0) as Vec3, h);
  const vv = second((x) => g(0, x) as Vec3, h);
  const Fuv = diff4((x) => diff4((y) => g(x, y)[1], 0, h), 0, h);
  const [Eu, Fu, Gu] = du;
  const [Ev, Fv, Gv] = dv;
  const det = (m: number[][]): number => dot(m[0] as Vec3, cross(m[1] as Vec3, m[2] as Vec3));
  const m1 = det([
    [-vv[0] / 2 + Fuv - uu[2] / 2, Eu / 2, Fu - Ev / 2],
    [Fv - Gu / 2, E, F],
    [Gv / 2, F, G],
  ]);
  const m2 = det([
    [0, Ev / 2, Gu / 2],
    [Ev / 2, E, F],
    [Gu / 2, F, G],
  ]);
  return (m1 - m2) / (E * G - F * F) ** 2;
}

/** Γ from a metric g(u, v) by differences: Γᵏᵢⱼ = ½·gᵏˡ(∂ᵢg_lj + ∂ⱼg_li − ∂ˡg_ij), in the contract's order. */
function christoffel(g: (u: number, v: number) => number[], u: number, v: number, h: number): number[] {
  const [E, F, G] = g(u, v);
  const d = [diff4Vec((x) => g(u + x, v), 0, h), diff4Vec((x) => g(u, v + x), 0, h)];
  const det = E * G - F * F;
  const inv = [
    [G / det, -F / det],
    [-F / det, E / det],
  ];
  const at = (i: number, j: number): number => i + j; // index of g_ij in [uu, uv, vv]
  const out: number[] = [];
  for (let k = 0; k < 2; k++) {
    for (const [i, j] of [
      [0, 0],
      [0, 1],
      [1, 1],
    ]) {
      let s = 0;
      for (let l = 0; l < 2; l++) s += inv[k][l] * (d[i][at(l, j)] + d[j][at(l, i)] - d[l][at(i, j)]);
      out.push(s / 2);
    }
  }
  return out;
}

/** Coordinate points away from the poles of the sphere. */
function coordPoint(s: Shape, rand: () => number): [number, number] {
  if (s.kind === 'sphere') return [uniform(rand, -PI, PI), uniform(rand, -1.1, 1.1)];
  if (s.kind === 'torus') return [uniform(rand, -PI, PI), uniform(rand, -PI, PI)];
  return [uniform(rand, -2.5, 2.5), uniform(rand, -2.5, 2.5)];
}

// ---------------------------------------------------------------- tests

describe('Surface: points and jets', () => {
  it('X = b + f·N with f = f₀ + Σ hills', () => {
    for (const { name, s, surf } of variants(11)) {
      const rand = rng(21);
      for (let k = 0; k < 20; k++) {
        const b = basePoint(s, rand);
        const f = heightByHand(s, surf.hills, b);
        // Fewer than 100 operations on numbers below 10.
        expectNear(surf.height(b), f, 1000 * EPS, `${name}: f`);
        expectVecNear(surf.point(b), add(b, scale(normalOfBase(s, b), f)), 1000 * EPS, `${name}: X`);
        const j = surf.jet(b);
        expectVecNear(j.b, b, 100 * EPS, `${name}: j.b`);
        expectVecNear(j.X, surf.point(b), 100 * EPS, `${name}: j.X`);
      }
    }
  });

  it('t1, t2 orthonormal base tangents with t1 × t2 = N; n unit, normal to X1, X2, on the side of N; g and K from X1, X2, h', () => {
    for (const { name, s, surf } of variants(12)) {
      const rand = rng(22);
      for (let k = 0; k < 20; k++) {
        const j = surf.jet(basePoint(s, rand));
        const N = normalOfBase(s, j.b);
        const tol = 1000 * EPS; // round-off of a few dozen operations on numbers below 10
        expectNear(norm(j.t1), 1, tol, `${name}: |t1|`);
        expectNear(norm(j.t2), 1, tol, `${name}: |t2|`);
        expectNear(dot(j.t1, j.t2), 0, tol, `${name}: t1·t2`);
        expectVecNear(cross(j.t1, j.t2), N, tol, `${name}: t1×t2`);
        expectNear(norm(j.n), 1, tol, `${name}: |n|`);
        expectVecNear(j.n, normalize(cross(j.X1, j.X2)), tol, `${name}: n = X1×X2 normalised`);
        expect(dot(j.n, N)).toBeGreaterThan(0);
        expectVecNear(j.g, [dot(j.X1, j.X1), dot(j.X1, j.X2), dot(j.X2, j.X2)], tol, `${name}: g`);
        const detg = j.g[0] * j.g[2] - j.g[1] ** 2;
        expectNear(j.K, (j.h[0] * j.h[2] - j.h[1] ** 2) / detg, tol, `${name}: K = det h/det g`);
      }
    }
  });

  it('X1, X2 and h agree with differences of point along curves on the base', () => {
    for (const { name, s, surf } of variants(13)) {
      const rand = rng(23);
      for (let k = 0; k < 8; k++) {
        const j = surf.jet(basePoint(s, rand));
        // c(s1, s2) = onBase(b + s1·t1 + s2·t2) has ∂c = t1, t2 at 0; the tangential part of its second derivative is killed by n.
        const along = (c1: number, c2: number) => (x: number) => surf.point(surf.onBase(add(j.b, add(scale(j.t1, c1 * x), scale(j.t2, c2 * x)))));
        // First derivative, h = 1e-3: truncation h⁴·|f⁽⁵⁾|/30 with |f⁽⁵⁾| < 10³ is 3·10⁻¹¹; round-off ε·5/h = 10⁻¹².
        expectVecNear(diff4Vec(along(1, 0), 0, 1e-3), j.X1, 2e-10, `${name}: X1`);
        expectVecNear(diff4Vec(along(0, 1), 0, 1e-3), j.X2, 2e-10, `${name}: X2`);
        // Second derivative, h = 3e-3: truncation h⁴·|f⁽⁶⁾|/90 with |f⁽⁶⁾| < 10⁴ is 10⁻⁸; round-off 6·ε·5/h² = 7·10⁻¹⁰.
        const h = 3e-3;
        const h11 = dot(j.n, second(along(1, 0), h));
        const h22 = dot(j.n, second(along(0, 1), h));
        const h12 = dot(j.n, sub(second(along(1, 1), h), second(along(1, -1), h))) / 4;
        expectVecNear(j.h, [h11, h12, h22], 5e-8, `${name}: h`);
      }
    }
  });
});

describe('Surface: curvature', () => {
  it('bare shapes: plane 0, saddle −1/a²/(1 + (x² + z²)/a²)², sphere 1/R², torus cos v/(r(R + r cos v))', () => {
    for (const s of SHAPES) {
      const surf = new Surface(s);
      const rand = rng(31);
      for (let k = 0; k < 30; k++) {
        const b = basePoint(s, rand);
        let want = 0;
        if (s.kind === 'saddle') want = -1 / (s.a * s.a) / (1 + (b[0] ** 2 + b[2] ** 2) / (s.a * s.a)) ** 2;
        if (s.kind === 'sphere') want = 1 / (s.R * s.R);
        if (s.kind === 'torus') {
          const v = Math.atan2(b[1], Math.hypot(b[0], b[2]) - s.R);
          want = Math.cos(v) / (s.r * (s.R + s.r * Math.cos(v)));
        }
        expectNear(surf.jet(b).K, want, 1000 * EPS, `${s.kind}: K`); // closed form; K is at most 1 in size
      }
    }
  });

  it('top of a hill: (height/width²)² on the plane; (1/(R+h) + h·R²/(w²(R+h)²))² on the sphere', () => {
    for (const height of [0.4, -0.3]) {
      const width = 0.7;
      const at: Vec3 = [0.5, 0, -0.2];
      const flat = new Surface(PLANE, [{ at, height, width }]);
      expectRel(flat.jet(at).K, (height / width ** 2) ** 2, 1000 * EPS, 'plane hill top');
      // Surface of revolution r(θ) = R + h − h·R²θ²/(2w²) + …: meridian curvature at θ = 0 is 1/r − r″/r², and K is its square.
      const R = 2;
      const p: Vec3 = scale(normalize([1, 2, -0.5]), R);
      const ball = new Surface(SPHERE, [{ at: p, height, width }]);
      const kappa = 1 / (R + height) + (height * R * R) / (width ** 2 * (R + height) ** 2);
      expectRel(ball.jet(p).K, kappa * kappa, 1000 * EPS, 'sphere hill top');
    }
  });

  it('K from g alone (Brioschi) equals the jet K, and metric(u, v).K = jet(b).K', () => {
    for (const { name, s, surf } of variants(14)) {
      const rand = rng(24);
      for (let k = 0; k < 6; k++) {
        const [u, v] = coordPoint(s, rand);
        const K = surf.jet(surf.fromCoords(u, v)).K;
        // Two bases for the same number; conditioning at most 1/cos²v < 5.
        expectNear(surf.metric(u, v).K, K, 1e-11, `${name}: metric K`);
        // h = 1e-3: truncation h⁴·10⁶/90 ≈ 10⁻⁸ and round-off 6·ε·15/h² ≈ 2·10⁻⁸ in the second derivatives of g; det g > 1 keeps it below 10⁻⁶ in K.
        expectNear(brioschi(surf, u, v, 1e-3), K, 1e-6, `${name}: Brioschi`);
      }
    }
  });

  it('Gauss–Bonnet for jet K: ∬K √det g over a torus with hills is 0', () => {
    const surf = new Surface(TORUS, hillsFor(TORUS, 51));
    const nu = 160;
    const nv = 64;
    let sum = 0;
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const m = surf.metric((2 * PI * i) / nu, (2 * PI * j) / nv);
        sum += m.K * Math.sqrt(m.g[0] * m.g[2] - m.g[1] ** 2);
      }
    }
    // Trapezoid rule on a smooth periodic integrand: spacing < 0.14 for features of width ≥ 0.7, so the error is far below 10⁻⁸.
    expectNear((sum * 4 * PI * PI) / (nu * nv), 0, 1e-8, '∬K dA');
  });
});

describe('Surface: coordinates and the metric', () => {
  it('coords and fromCoords follow the contract formulas and are inverse', () => {
    const rand = rng(41);
    for (const s of SHAPES) {
      const surf = new Surface(s);
      for (let k = 0; k < 20; k++) {
        const [u, v] = coordPoint(s, rand);
        const b: Vec3 = s.kind === 'sphere' ? spherePoint(s.R, u, v) : s.kind === 'torus' ? torusPoint(s.R, s.r, u, v) : [u, 0, -v];
        expectVecNear(surf.fromCoords(u, v), b, 100 * EPS, `${s.kind}: fromCoords`);
        expectVecNear(surf.coords(b), [u, v], 1000 * EPS, `${s.kind}: coords`);
      }
    }
    // u ∈ (−π, π]: the date line of the sphere is +π.
    expectNear(new Surface(SPHERE).coords([-2, 0, -0])[0], PI, 100 * EPS, 'u on the date line');
  });

  it('∂b/∂u × ∂b/∂v points along +N', () => {
    const rand = rng(42);
    for (const s of SHAPES) {
      const surf = new Surface(s);
      for (let k = 0; k < 10; k++) {
        const [u, v] = coordPoint(s, rand);
        const bu = diff4Vec((x) => surf.fromCoords(x, v), u, 1e-3) as Vec3;
        const bv = diff4Vec((x) => surf.fromCoords(u, x), v, 1e-3) as Vec3;
        expect(dot(cross(bu, bv), normalOfBase(s, surf.fromCoords(u, v)))).toBeGreaterThan(0.1);
      }
    }
  });

  it('g = X_u·X_v from differences of point, and Γ from differences of g', () => {
    for (const { name, s, surf } of variants(15)) {
      const rand = rng(43);
      for (let k = 0; k < 6; k++) {
        const [u, v] = coordPoint(s, rand);
        const Xu = diff4Vec((x) => surf.point(surf.fromCoords(x, v)), u, 1e-3) as Vec3;
        const Xv = diff4Vec((x) => surf.point(surf.fromCoords(u, x)), v, 1e-3) as Vec3;
        const m = surf.metric(u, v);
        // h = 1e-3: truncation h⁴·10⁴/30 ≈ 3·10⁻¹⁰ in X_u (length ≤ 5), so below 5·10⁻⁹ in g.
        expectVecNear(m.g, [dot(Xu, Xu), dot(Xu, Xv), dot(Xv, Xv)], 5e-9, `${name}: g`);
        // h = 1e-3: truncation of ∂g below 5·10⁻⁹, round-off ε·15/h = 3·10⁻¹²; g⁻¹ ≤ 5.
        expectVecNear(m.gamma, christoffel((a, c) => surf.metric(a, c).g, u, v, 1e-3), 5e-8, `${name}: Γ`);
      }
    }
  });

  it('bare sphere: g = R²·(cos² v, 0, 1), Γᵘ_uv = −tan v, Γᵛ_uu = sin v·cos v, the rest 0', () => {
    const surf = new Surface(SPHERE);
    for (const v of [-1.3, -0.4, 0, 0.7, 1.2]) {
      const m = surf.metric(2.1, v);
      const tol = 1000 * EPS * (1 + Math.tan(v) ** 2); // cancellation grows like 1/cos² v
      expectVecNear(m.g, [4 * Math.cos(v) ** 2, 0, 4], 4 * tol, 'g');
      expectVecNear(m.gamma, [0, -Math.tan(v), 0, Math.sin(v) * Math.cos(v), 0, 0], tol, 'Γ');
    }
  });
});

describe('changeCoords', () => {
  const J: [number, number, number, number] = [1.3, 0.4, -0.7, 0.9];
  const det = J[0] * J[3] - J[1] * J[2];
  const times = (a: number[]): number[] => [J[0] * a[0] + J[1] * a[1], J[2] * a[0] + J[3] * a[1]];
  const back = (a: number[]): number[] => [(J[3] * a[0] - J[1] * a[1]) / det, (-J[2] * a[0] + J[0] * a[1]) / det];
  const form = (g: number[], a: number[], b: number[]): number => g[0] * a[0] * b[0] + g[1] * (a[0] * b[1] + a[1] * b[0]) + g[2] * a[1] * b[1];
  const gam = (G: number[], a: number[], b: number[]): number[] => [0, 3].map((o) => G[o] * a[0] * b[0] + G[o + 1] * (a[0] * b[1] + a[1] * b[0]) + G[o + 2] * a[1] * b[1]);

  it('K stays; lengths and angles of the same arrows stay; Γ′(a′, b′) = J⁻¹·Γ(a, b)', () => {
    const surf = new Surface(TORUS, hillsFor(TORUS, 61));
    const rand = rng(62);
    for (let k = 0; k < 20; k++) {
      const [u, v] = coordPoint(TORUS, rand);
      const m = surf.metric(u, v);
      const n = changeCoords(m, J);
      const a = [uniform(rand, -1, 1), uniform(rand, -1, 1)];
      const b = [uniform(rand, -1, 1), uniform(rand, -1, 1)];
      const tol = 1e-12; // a few dozen operations on numbers below 30
      expectNear(n.K, m.K, tol, 'K');
      expectNear(form(n.g, back(a), back(b)), form(m.g, a, b), tol, 'g_ij aⁱ bʲ');
      expectVecNear(times(gam(n.gamma, back(a), back(b))), gam(m.gamma, a, b), tol, 'Γ');
    }
  });

  it('Γ′ is the Christoffel symbol of g′ in the new coordinates', () => {
    const surf = new Surface(SADDLE, hillsFor(SADDLE, 63));
    const u0 = 0.4;
    const v0 = -0.6;
    const g = (a: number, b: number): number[] => {
      const d = times([a, b]);
      return changeCoords(surf.metric(u0 + d[0], v0 + d[1]), J).g;
    };
    // Same bound as for Γ above, with |J| < 2.
    expectVecNear(changeCoords(surf.metric(u0, v0), J).gamma, christoffel(g, 0, 0, 1e-3), 2e-7, 'Γ′');
  });
});

describe('Surface: base points', () => {
  it('onBase: the closest base point; on plane and saddle straight below, not clipped', () => {
    const rand = rng(71);
    for (const s of SHAPES) {
      const surf = new Surface(s);
      for (let k = 0; k < 20; k++) {
        const b = basePoint(s, rand);
        const p = add(b, scale(normalOfBase(s, b), uniform(rand, -0.6, 0.6)));
        expectVecNear(surf.onBase(p), b, 1000 * EPS, `${s.kind}: onBase`);
      }
    }
    for (const s of [PLANE, SADDLE]) expectVecNear(new Surface(s).onBase([9, 2, -7]), [9, 0, -7], 100 * EPS, 'beyond the edge');
  });

  it('inside: false only beyond the edge of a plane or saddle', () => {
    for (const s of [PLANE, SADDLE]) {
      const surf = new Surface(s);
      expect(surf.inside([3.9, 0, -3.9])).toBe(true);
      expect(surf.inside([4.1, 0, 0])).toBe(false);
      expect(surf.inside([0, 0, -4.1])).toBe(false);
    }
    expect(new Surface(SPHERE).inside([0, -2, 0])).toBe(true);
    expect(new Surface(TORUS).inside(torusPoint(2.5, 0.9, 3, -2))).toBe(true);
  });

  it('push is the derivative of point, linear in X1, X2; pull undoes it', () => {
    for (const { name, s, surf } of variants(16)) {
      const rand = rng(72);
      for (let k = 0; k < 8; k++) {
        const j = surf.jet(basePoint(s, rand));
        const a = uniform(rand, -1, 1);
        const c = uniform(rand, -1, 1);
        const db = add(scale(j.t1, a), scale(j.t2, c));
        const v = surf.push(j, db);
        expectVecNear(v, add(scale(j.X1, a), scale(j.X2, c)), 1000 * EPS, `${name}: linear`);
        // As for X1 above.
        expectVecNear(diff4Vec((x) => surf.point(surf.onBase(add(j.b, scale(db, x)))), 0, 1e-3), v, 5e-10, `${name}: push`);
        expectVecNear(surf.pull(j, v), db, 1000 * EPS, `${name}: pull`);
      }
    }
  });

  it('between: ends, db = derivative by t', () => {
    const rand = rng(73);
    for (const s of SHAPES) {
      const surf = new Surface(s);
      for (let k = 0; k < 10; k++) {
        const a = basePoint(s, rand);
        let c = basePoint(s, rand);
        // Away from the cut: not nearly opposite on the sphere, not nearly half a turn apart on the torus.
        while (s.kind === 'sphere' && dot(a, c) < -0.8 * s.R * s.R) c = basePoint(s, rand);
        if (s.kind === 'torus') {
          const [u, v] = surf.coords(a);
          c = torusPoint(s.R, s.r, u + uniform(rand, -2.8, 2.8), v + uniform(rand, -2.8, 2.8));
        }
        expectVecNear(surf.between(a, c, 0).b, a, 1e-12, `${s.kind}: start`); // angles to rounding, sizes below 10
        expectVecNear(surf.between(a, c, 1).b, c, 1e-12, `${s.kind}: end`);
        for (const t of [0.2, 0.5, 0.9]) {
          // h = 1e-3 in t, turning angle ≤ 4: truncation h⁴·4⁵·5/30 ≈ 2·10⁻¹⁰.
          expectVecNear(surf.between(a, c, t).db, diff4Vec((x) => surf.between(a, c, x).b, t, 1e-3), 1e-9, `${s.kind}: db`);
        }
      }
    }
  });

  it('between: straight line on the plane, great circle at constant speed on the sphere, the short way on the torus', () => {
    const a: Vec3 = [1, 0, 2];
    const c: Vec3 = [-2, 0, 0.5];
    for (const s of [PLANE, SADDLE]) {
      const got = new Surface(s).between(a, c, 0.3);
      expectVecNear(got.b, [0.1, 0, 1.55], 100 * EPS, 'b');
      expectVecNear(got.db, [-3, 0, -1.5], 100 * EPS, 'db');
    }
    const p = spherePoint(2, 0.3, 0.2);
    const q = spherePoint(2, 2.1, 0.9);
    const angle = Math.acos(dot(p, q) / 4);
    for (const t of [0.1, 0.5, 0.8]) {
      const got = new Surface(SPHERE).between(p, q, t);
      const want = add(scale(p, Math.sin((1 - t) * angle) / Math.sin(angle)), scale(q, Math.sin(t * angle) / Math.sin(angle)));
      expectVecNear(got.b, want, 1000 * EPS, 'slerp');
      expectRel(norm(got.db), 2 * angle, 1000 * EPS, 'speed');
    }
    // u from 3 to −3 and v from −3 to 3 both cross ±π.
    const got = new Surface(TORUS).between(torusPoint(2.5, 0.9, 3, -3), torusPoint(2.5, 0.9, -3, 3), 0.25);
    const d = 2 * PI - 6;
    expectVecNear(got.b, torusPoint(2.5, 0.9, 3 + 0.25 * d, -3 - 0.25 * d), 1000 * EPS, 'torus');
  });
});

describe('Surface.hit', () => {
  // The contract names no accuracy; a root of a smooth function can be found to far better than 10⁻⁸.
  const HIT = 1e-8;

  it('a ray aimed at a surface point from 0.2 away finds it, straight or at a slant', () => {
    for (const { name, s, surf } of variants(17)) {
      const rand = rng(81);
      for (let k = 0; k < 8; k++) {
        const j = surf.jet(basePoint(s, rand));
        const along = normalize(j.X1);
        for (const slant of [0, 0.5]) {
          const dir = add(scale(j.n, -Math.cos(slant)), scale(along, Math.sin(slant)));
          const origin = sub(j.X, scale(dir, 0.2));
          const got = surf.hit(origin, dir);
          expect(got, name).not.toBeNull();
          expectNear(got!.distance, 0.2, HIT, `${name}: distance`);
          expectVecNear(surf.point(got!.b), j.X, HIT, `${name}: point`);
          expect(surf.hit(origin, dir, 0.1), `${name}: max`).toBeNull();
          expect(surf.hit(origin, dir, 0.3), `${name}: within max`).not.toBeNull();
        }
      }
    }
  });

  it('misses give null', () => {
    expect(new Surface(SPHERE).hit([0, 0, 5], [0, 0, 1])).toBeNull();
    expect(new Surface(SPHERE).hit([2.5, 0, 5], [0, 0, -1])).toBeNull();
    expect(new Surface(PLANE).hit([0, 1, 0], [0, 1, 0])).toBeNull();
    // Down the axis of the torus: through the hole.
    expect(new Surface(TORUS).hit([0, 5, 0], [0, -1, 0])).toBeNull();
  });

  it('first point: sphere and torus from outside and inside', () => {
    const ball = new Surface(SPHERE);
    expectNear(ball.hit([-7, 0, 0], [1, 0, 0])!.distance, 5, HIT, 'sphere from outside');
    expectNear(ball.hit([0, 0, 0], [0, 0.6, 0.8])!.distance, 2, HIT, 'sphere from the centre');
    const ring = new Surface(TORUS);
    expectNear(ring.hit([-10, 0, 0], [1, 0, 0])!.distance, 10 - 3.4, HIT, 'torus, outer side');
    const inner = ring.hit([0, 0, 0], [1, 0, 0])!;
    expectNear(inner.distance, 1.6, HIT, 'torus, from the middle of the hole');
    expectVecNear(inner.b, [1.6, 0, 0], HIT, 'inner equator');
  });

  it('a hill: from above its top, and level at half its height', () => {
    const surf = new Surface(PLANE, [{ at: [0, 0, 0], height: 1, width: 0.8 }]);
    expectNear(surf.hit([0, 3, 0], [0, -1, 0])!.distance, 2, HIT, 'top');
    const got = surf.hit([-3.5, 0.5, 0], [1, 0, 0])!;
    expectNear(got.distance, 3.5 - 0.8 * Math.sqrt(2 * Math.LN2), HIT, 'flank');
  });
});

describe('Surface.totalCurvature', () => {
  // The contract names no accuracy. A fourth-order rule with spacing w/20 is good to (1/20)⁴ ≈ 6·10⁻⁶.
  const TOL = 1e-5;

  it('4π for the sphere and 0 for the torus, also with hills', () => {
    for (const hills of [[], hillsFor(SPHERE, 91, 5)]) expectNear(new Surface(SPHERE, hills).totalCurvature(), 4 * PI, 4 * PI * TOL, 'sphere');
    for (const hills of [[], hillsFor(TORUS, 92, 5)]) expectNear(new Surface(TORUS, hills).totalCurvature(), 0, 4 * PI * TOL, 'torus');
  });

  it('bare plane 0; bare saddle −4·atan(l²/√(1 + 2l²)) with l = half/a', () => {
    expectNear(new Surface(PLANE).totalCurvature(), 0, 1000 * EPS, 'plane');
    const l = 4 / 3;
    expectNear(new Surface(SADDLE).totalCurvature(), -4 * Math.atan((l * l) / Math.sqrt(1 + 2 * l * l)), TOL, 'saddle');
  });

  it('plane with one hill well inside: nothing in total, because the edge is flat', () => {
    // f′ at the edge is below 10⁻⁶, so 2π(1 − 1/√(1 + f′²)) < 10⁻¹¹.
    const surf = new Surface(PLANE, [{ at: [0, 0, 0], height: 0.8, width: 0.7 }]);
    expectNear(surf.totalCurvature(), 0, TOL, 'total');
  });

  it('plane with hills near the edge: Simpson sum of K·√det g over the square', () => {
    const shape: Shape = { kind: 'plane', half: 2 };
    const surf = new Surface(shape, [
      { at: [1.6, 0, 0.3], height: 0.7, width: 0.8 },
      { at: [-0.5, 0, -1.5], height: -0.5, width: 0.9 },
    ]);
    const density = (x: number, z: number): number => {
      const j = surf.jet([x, 0, z]);
      return j.K * Math.sqrt(j.g[0] * j.g[2] - j.g[1] ** 2);
    };
    // Spacing 0.04 = w/20: Simpson error (h/w)⁴/180 ≈ 4·10⁻⁸.
    const want = simpson((x) => simpson((z) => density(x, z), -2, 2, 100), -2, 2, 100);
    expect(Math.abs(want)).toBeGreaterThan(0.01);
    expectNear(surf.totalCurvature(), want, TOL, 'total');
  });
});
