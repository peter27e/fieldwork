import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { add, cross, dot, norm, normalize, scale, sub } from '../../../src/physics/core/vec3';
import { nextRandom, randomState } from '../../../src/physics/core/random';
import { Surface, type Hill, type Shape } from '../../../src/physics/tensors/surface';
import { angleFrom, carry, enclosedCurvature, turn, walk, type Walker } from '../../../src/physics/tensors/geodesic';
import { EPS, diff4Vec, expectNear, expectVecNear, observedOrder, randomUnitVector, uniform } from '../helpers';

// ---------------------------------------------------------------- independent reference

const PI = Math.PI;
const PLANE: Shape = { kind: 'plane', half: 5 };
const SADDLE: Shape = { kind: 'saddle', half: 5, a: 3 };
const R = 2;
const SPHERE: Shape = { kind: 'sphere', R };
const TORUS: Shape = { kind: 'torus', R: 2.5, r: 0.9 };

const rng = (seed: number): (() => number) => {
  const s = randomState(seed);
  return () => nextRandom(s);
};
const torusPoint = (u: number, v: number): Vec3 => [(2.5 + 0.9 * Math.cos(v)) * Math.cos(u), 0.9 * Math.sin(v), -(2.5 + 0.9 * Math.cos(v)) * Math.sin(u)];
const spherePoint = (u: number, v: number): Vec3 => [R * Math.cos(v) * Math.cos(u), R * Math.sin(v), -R * Math.cos(v) * Math.sin(u)];
const wrap = (a: number): number => a - 2 * PI * Math.round(a / (2 * PI));

/** Hills and dents near the middle: |height| ≤ 0.35, width ≥ 0.7. The smallest length in the surface is taken as ℓ = 0.35. */
function hillsFor(s: Shape, seed: number): Hill[] {
  const rand = rng(seed);
  const at = (): Vec3 =>
    s.kind === 'sphere' ? scale(randomUnitVector(rand), s.R) : s.kind === 'torus' ? torusPoint(uniform(rand, -PI, PI), uniform(rand, -PI, PI)) : [uniform(rand, -2, 2), 0, uniform(rand, -2, 2)];
  return [1, -1, 1].map((sign) => ({ at: at(), height: sign * uniform(rand, 0.15, 0.35), width: uniform(rand, 0.7, 1.2) }));
}
const ELL = 0.35;

/** A walker at b with unit speed at the angle φ from t1, and an arrow of length 0.8 at 1.1 from the velocity. */
function walker(s: Surface, b: Vec3, phi: number): Walker {
  const j = s.jet(b);
  const e1 = normalize(j.X1);
  const e2 = cross(j.n, e1);
  const at = (p: number, len: number): Vec3 => add(scale(e1, len * Math.cos(p)), scale(e2, len * Math.sin(p)));
  return { b: [...b], v: at(phi, 1), a: at(phi + 1.1, 0.8) };
}

const clone = (w: Walker): Walker => ({ b: [...w.b], v: [...w.v], a: w.a ? [...w.a] : null });
function run(s: Surface, w: Walker, T: number, n: number): Walker {
  const out = clone(w);
  for (let i = 0; i < n; i++) walk(s, out, T / n);
  return out;
}
const state = (w: Walker): number[] => [...w.b, ...w.v, ...(w.a ?? [])];
const distanceOf = (a: number[], b: number[]): number => Math.hypot(...a.map((x, i) => x - b[i]));

/** Solid angle of the spherical polygon (Van Oosterom and Strackee, a fan from `c`), positive anticlockwise seen from outside. */
function solidAngle(points: readonly Vec3[], c: Vec3): number {
  const o = normalize(c);
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = normalize(points[i]);
    const b = normalize(points[(i + 1) % points.length]);
    sum += 2 * Math.atan2(dot(o, cross(a, b)), 1 + dot(o, a) + dot(a, b) + dot(b, o));
  }
  return sum;
}

/** n points at the angular distance ρ from the direction c, anticlockwise seen from outside at c. */
function circleOnSphere(c: Vec3, rho: number, n: number): Vec3[] {
  const axis = normalize(c);
  const e1 = normalize(cross(axis, Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const e2 = cross(axis, e1);
  return Array.from({ length: n }, (_, i) => {
    const p = (2 * PI * i) / n;
    return scale(add(scale(axis, Math.cos(rho)), scale(add(scale(e1, Math.cos(p)), scale(e2, Math.sin(p))), Math.sin(rho))), R);
  });
}

/** The turning of an arrow carried once round the loop. */
function holonomy(s: Surface, loop: readonly Vec3[], step?: number): number {
  const j = s.jet(loop[0]);
  const a = normalize(j.X1);
  const arrows = carry(s, [...loop, loop[0]], a, step);
  return angleFrom(j, a, arrows[arrows.length - 1]);
}

// ---------------------------------------------------------------- walk

describe('walk', () => {
  // Sphere, 0.01 rad per step: the textbook phase error of RK4 is θ·dθ⁴/120; R·θ·dθ⁴ leaves a factor of 120.
  const sphereTol = (theta: number): number => R * theta * 1e-8;
  const arc = (theta: number): { T: number; n: number } => ({ T: R * theta, n: Math.round(theta / 0.01) });

  it('sphere: great circles, the arrow keeps its angle with the path, back at the start after 2πR', () => {
    const s = new Surface(SPHERE);
    const rand = rng(1);
    const starts: Walker[] = [0, 1, 2].map(() => walker(s, scale(randomUnitVector(rand), R), uniform(rand, -PI, PI)));
    starts.push({ b: [R, 0, 0], v: [0, 1, 0], a: [0, 0, 1] }); // over both poles
    for (const w of starts) {
      const e = scale(w.b, 1 / R);
      for (const theta of [PI / 2, 2.5, 2 * PI]) {
        const { T, n } = arc(theta);
        const got = run(s, w, T, n);
        const angle = T / R;
        const want = add(scale(e, R * Math.cos(angle)), scale(w.v, R * Math.sin(angle)));
        expectVecNear(got.b, want, sphereTol(angle), 'position');
        const v = add(scale(e, -Math.sin(angle)), scale(w.v, Math.cos(angle)));
        expectVecNear(got.v, v, sphereTol(angle), 'velocity');
        // Components along the velocity and across it (n × v) stay.
        const j = s.jet(got.b);
        expectNear(dot(got.a!, v), dot(w.a!, w.v), sphereTol(angle), 'arrow along');
        expectNear(dot(got.a!, cross(j.n, v)), dot(w.a!, cross(e, w.v)), sphereTol(angle), 'arrow across');
      }
    }
  });

  it('plane: straight lines, the arrow does not change; no arrow stays none', () => {
    const s = new Surface(PLANE);
    const w: Walker = { b: [1, 0, -2], v: [0.6, 0, 0.8], a: null };
    const got = run(s, w, 3, 300);
    expectVecNear(got.b, [2.8, 0, 0.4], 3000 * EPS, 'position'); // RK4 is exact here; 300 steps of rounding
    expectVecNear(got.v, w.v, 3000 * EPS, 'velocity');
    expect(got.a).toBeNull();
    const withArrow = run(s, { ...clone(w), a: [1, 0, 1] }, -3, 300);
    expectVecNear(withArrow.b, [-0.8, 0, -4.4], 3000 * EPS, 'backwards');
    expectVecNear(withArrow.a!, [1, 0, 1], 3000 * EPS, 'arrow');
  });

  it('fourth order: halving dt divides the error by about 16', () => {
    for (const [i, shape] of [SADDLE, SPHERE, TORUS].entries()) {
      const s = new Surface(shape, hillsFor(shape, 10 + i));
      const w = walker(s, shape.kind === 'torus' ? torusPoint(0.3, 0.5) : shape.kind === 'sphere' ? spherePoint(0.3, 0.5) : [0.4, 0, -0.3], 0.7);
      // dt = 0.05 is ℓ/7: in the asymptotic range.
      const [a, b, c] = [60, 120, 240].map((n) => state(run(s, w, 3, n)));
      const order = observedOrder(distanceOf(a, b), distanceOf(b, c));
      // 4 up to the next term of the error series, which is O(dt/ℓ) relative; between 2^3.5 ≈ 11 and 2^4.7 ≈ 26.
      expect(order).toBeGreaterThan(3.5);
      expect(order).toBeLessThan(4.7);
    }
  });

  // Global error of RK4 over the length T: (T/ℓ)·(dt/ℓ)⁴.
  const bound = (T: number, dt: number): number => (T / ELL) * (dt / ELL) ** 4;

  it('|v|, |a|, the angle between them and tangency are kept to the order of the method', () => {
    for (const [i, shape] of [PLANE, SADDLE, SPHERE, TORUS].entries()) {
      const s = new Surface(shape, hillsFor(shape, 20 + i));
      const w = walker(s, shape.kind === 'torus' ? torusPoint(-1, 2) : shape.kind === 'sphere' ? spherePoint(-1, 0.2) : [-0.5, 0, 0.6], 2);
      const got = run(s, w, 6, 600);
      const tol = bound(6, 0.01);
      const n = s.jet(got.b).n;
      expectNear(norm(got.v), 1, tol, `${shape.kind}: |v|`);
      expectNear(norm(got.a!), 0.8, tol, `${shape.kind}: |a|`);
      expectNear(dot(got.v, got.a!), dot(w.v, w.a!), tol, `${shape.kind}: v·a`);
      expectNear(dot(got.v, n), 0, tol, `${shape.kind}: v tangent`);
      expectNear(dot(got.a!, n), 0, tol, `${shape.kind}: a tangent`);
      expectVecNear(s.onBase(got.b), got.b, tol, `${shape.kind}: b on the base`);
    }
  });

  it('running backwards returns to the start', () => {
    for (const [i, shape] of [SADDLE, SPHERE, TORUS].entries()) {
      const s = new Surface(shape, hillsFor(shape, 30 + i));
      const w = walker(s, shape.kind === 'torus' ? torusPoint(2, -1) : shape.kind === 'sphere' ? spherePoint(2, -0.4) : [0.2, 0, 0.9], -1);
      const there = run(s, w, 4, 400);
      const back = run(s, there, -4, 400);
      expectVecNear(state(back), state(w), 2 * bound(4, 0.01), shape.kind);
    }
  });

  it('obeys ẍ + Γ·ẋ·ẋ = 0 and ȧ + Γ·ẋ·a = 0 in coordinates', () => {
    for (const [i, shape] of [SADDLE, SPHERE, TORUS].entries()) {
      const s = new Surface(shape, hillsFor(shape, 40 + i));
      const w = walker(s, shape.kind === 'torus' ? torusPoint(0.8, 2.2) : shape.kind === 'sphere' ? spherePoint(0.8, 0.6) : [0.7, 0, 0.2], 0.4);
      const at = (t: number): Walker => run(s, w, t, 20);
      const components = (p: Walker, x: Vec3): number[] => {
        const [u, v] = s.coords(p.b);
        const Xu = diff4Vec((q) => s.point(s.fromCoords(q, v)), u, 1e-3) as Vec3;
        const Xv = diff4Vec((q) => s.point(s.fromCoords(u, q)), v, 1e-3) as Vec3;
        const [E, F, G] = [dot(Xu, Xu), dot(Xu, Xv), dot(Xv, Xv)];
        const [p1, p2] = [dot(Xu, x), dot(Xv, x)];
        return [(G * p1 - F * p2) / (E * G - F * F), (E * p2 - F * p1) / (E * G - F * F)];
      };
      const [u, v] = s.coords(w.b);
      const G = s.metric(u, v).gamma;
      const gam = (p: number[], q: number[]): number[] => [0, 3].map((o) => G[o] * p[0] * q[0] + G[o + 1] * (p[0] * q[1] + p[1] * q[0]) + G[o + 2] * p[1] * q[1]);
      const vel = components(w, w.v);
      const acc = diff4Vec((t) => components(at(t), at(t).v), 0, 5e-3);
      const da = diff4Vec((t) => components(at(t), at(t).a!), 0, 5e-3);
      // h = 5e-3: truncation h⁴·10³/30 ≈ 2·10⁻⁸; the differences of point add 10⁻¹⁰/h ≈ 2·10⁻⁸.
      expectVecNear(add([acc[0], acc[1], 0], [...gam(vel, vel), 0] as Vec3), [0, 0, 0], 5e-7, `${shape.kind}: path`);
      expectVecNear(add([da[0], da[1], 0], [...gam(vel, components(w, w.a!)), 0] as Vec3), [0, 0, 0], 5e-7, `${shape.kind}: arrow`);
    }
  });

  it('Clairaut: distance from the axis times the velocity around it is kept', () => {
    const clairaut = (s: Surface, w: Walker): number => {
      const X = s.point(w.b);
      return X[2] * w.v[0] - X[0] * w.v[2];
    };
    const cap = new Surface(SPHERE, [{ at: [0, R, 0], height: 0.5, width: 0.8 }]);
    const ring = new Surface(TORUS);
    for (const [s, b] of [
      [cap, spherePoint(0.2, 0.7)],
      [ring, torusPoint(0.5, 1)],
    ] as const) {
      const w = walker(s, b, 0.9);
      let p = clone(w);
      for (let k = 0; k < 6; k++) {
        p = run(s, p, 1, 100);
        // The invariant is (length)×(speed) with the length below 4.
        expectNear(clairaut(s, p), clairaut(s, w), 4 * bound(6, 0.01), 'Clairaut');
      }
    }
  });

  it('the outer and the inner equator of the torus are straightest paths', () => {
    const s = new Surface(TORUS);
    for (const rho of [3.4, 1.6]) {
      const got = run(s, { b: [rho, 0, 0], v: [0, 0, -1], a: [0, 1, 0] }, 5, 500);
      const t = 5 / rho;
      expectVecNear(got.b, [rho * Math.cos(t), 0, -rho * Math.sin(t)], bound(5, 0.01), 'position');
      expectVecNear(got.a!, [0, 1, 0], bound(5, 0.01), 'arrow across the equator');
    }
  });
});

// ---------------------------------------------------------------- turn, angleFrom

describe('turn and angleFrom', () => {
  it('turn is anticlockwise about n; angleFrom undoes it, whatever the lengths', () => {
    const s = new Surface(TORUS, hillsFor(TORUS, 50));
    const rand = rng(51);
    for (let k = 0; k < 20; k++) {
      const j = s.jet(torusPoint(uniform(rand, -PI, PI), uniform(rand, -PI, PI)));
      const v = add(scale(j.X1, uniform(rand, 0.5, 1)), scale(j.X2, uniform(rand, -1, 1)));
      const angle = uniform(rand, -3.1, 3.1);
      const want = add(scale(v, Math.cos(angle)), scale(cross(j.n, v), Math.sin(angle)));
      const got = turn(j, v, angle);
      expectVecNear(got, want, 1000 * EPS, 'turn'); // a few operations on numbers below 3
      expectNear(angleFrom(j, v, got), angle, 1000 * EPS, 'angleFrom');
      expectNear(angleFrom(j, v, scale(got, 3)), angle, 1000 * EPS, 'angleFrom, longer arrow');
      expectNear(angleFrom(j, got, v), -angle, 1000 * EPS, 'the other way');
    }
    const flat = new Surface(PLANE).jet([0, 0, 0]);
    expectVecNear(turn(flat, [1, 0, 0], PI / 2), [0, 0, -1], 10 * EPS, 'seen from above');
    expectNear(Math.abs(angleFrom(flat, [1, 0, 0], [-1, 0, 0])), PI, 10 * EPS, 'half turn');
  });
});

// ---------------------------------------------------------------- carry

describe('carry', () => {
  // Default step 0.02 on a sphere of radius 2 (0.01 rad), length ≤ 4π: (4π/2)·0.01⁴ ≈ 6·10⁻⁸ for a fourth-order method.
  const SPHERE_TOL = 1e-7;

  it('round a polygon on a circle of latitude: turned by its solid angle, near 2π(1 − sin latitude)', () => {
    const s = new Surface(SPHERE);
    for (const lat of [0.3, 0.9, -0.5]) {
      const loop = Array.from({ length: 90 }, (_, i) => spherePoint((2 * PI * i) / 90, lat));
      // Eastward is anticlockwise about the north pole.
      const north = solidAngle(loop, [0, 1, 0]);
      expectNear(wrap(holonomy(s, loop) - north), 0, SPHERE_TOL, `latitude ${lat}`);
      // The polygon differs from the circle by O(1/n²): 2π·(π/90)² < 0.01.
      expectNear(wrap(holonomy(s, loop) - 2 * PI * (1 - Math.sin(lat))), 0, 0.01, 'cap');
    }
  });

  it('round the triangle with three right angles: exactly 90°', () => {
    const s = new Surface(SPHERE);
    const tri: Vec3[] = [
      [R, 0, 0],
      [0, R, 0],
      [0, 0, R],
    ];
    expectNear(holonomy(s, tri), PI / 2, SPHERE_TOL, 'anticlockwise');
    expectNear(holonomy(s, [tri[0], tri[2], tri[1]]), -PI / 2, SPHERE_TOL, 'clockwise');
  });

  it('one arrow per path point, starting with the given one; back along the same path it returns', () => {
    const s = new Surface(SADDLE, hillsFor(SADDLE, 60));
    const out: Vec3[] = [
      [-1.5, 0, -1],
      [0.5, 0, 0.3],
      [1, 0, 1.6],
      [-0.4, 0, 1.2],
    ];
    const path = [...out, ...out.slice(0, -1).reverse()];
    const a = normalize(s.jet(out[0]).X2);
    const arrows = carry(s, path, a, 0.01);
    expect(arrows.length).toBe(path.length);
    expectVecNear(arrows[0], a, 10 * EPS, 'first');
    // Length about 12: (12/ℓ)·(0.01/ℓ)⁴ ≈ 2.3·10⁻⁵.
    expectVecNear(arrows[arrows.length - 1], a, 3e-5, 'back');
    arrows.forEach((x, i) => expectNear(dot(x, s.jet(path[i]).n), 0, 3e-5, `tangent ${i}`));
  });

  it('keeps the length and the angle between two arrows', () => {
    const s = new Surface(TORUS, hillsFor(TORUS, 61));
    const path = [torusPoint(0, 0), torusPoint(1, 1.5), torusPoint(2.5, 2.8), torusPoint(3.5, -2)];
    const j = s.jet(path[0]);
    const a = normalize(j.X1);
    const c = scale(turn(j, a, 0.7), 2);
    const A = carry(s, path, a, 0.01);
    const C = carry(s, path, c, 0.01);
    for (let i = 0; i < path.length; i++) {
      const tol = 1e-4; // length about 15: (15/ℓ)·(0.01/ℓ)⁴ ≈ 3·10⁻⁵, times the size 4
      expectNear(norm(A[i]), 1, tol, `|a| ${i}`);
      expectNear(norm(C[i]), 2, tol, `|c| ${i}`);
      expectNear(angleFrom(s.jet(path[i]), A[i], C[i]), 0.7, tol, `angle ${i}`);
    }
  });
});

// ---------------------------------------------------------------- enclosedCurvature

describe('enclosedCurvature', () => {
  // As for carry on the sphere.
  const SPHERE_TOL = 1e-6;

  it('sphere: caps in either sense and on either side of the equator', () => {
    const s = new Surface(SPHERE);
    for (const lat of [0.9, 0.3, -0.5]) {
      const c: Vec3 = [0, Math.sign(lat), 0];
      const loop = Array.from({ length: 90 }, (_, i) => spherePoint((2 * PI * i) / 90, lat));
      const want = solidAngle(loop, c); // negative for the southern cap: eastward is clockwise seen from below
      expect(Math.sign(want)).toBe(Math.sign(lat));
      expectNear(enclosedCurvature(s, loop)!, want, SPHERE_TOL, `latitude ${lat}`);
      expectNear(enclosedCurvature(s, [...loop].reverse())!, -want, SPHERE_TOL, 'reversed');
    }
  });

  it('sphere: loops over the pole and the date line, also round twice', () => {
    const s = new Surface(SPHERE);
    const c: Vec3 = [-Math.cos(1.3), Math.sin(1.3), 0]; // 0.27 from the north pole, on the date line
    const loop = circleOnSphere(c, 0.8, 60);
    const want = solidAngle(loop, c);
    expect(want).toBeGreaterThan(0);
    expectNear(enclosedCurvature(s, loop)!, want, SPHERE_TOL, 'once');
    expectNear(enclosedCurvature(s, [...loop, ...loop])!, 2 * want, 2 * SPHERE_TOL, 'twice');
  });

  it('sphere: more than a hemisphere counts as the other side', () => {
    const c: Vec3 = normalize([1, 1, 1]);
    const loop = circleOnSphere(c, 2.2, 90);
    // The middle of the points is at −c, so c is the point opposite to it and its side is outside: the cap about −c, which the loop goes round clockwise.
    const want = solidAngle(loop, scale(c, -1));
    expect(want).toBeLessThan(0);
    expectNear(enclosedCurvature(new Surface(SPHERE), loop)!, want, SPHERE_TOL, 'the cap about −c');
  });

  it('sphere: the triangle with three right angles gives π/2', () => {
    const tri: Vec3[] = [
      [R, 0, 0],
      [0, R, 0],
      [0, 0, R],
    ];
    expectNear(enclosedCurvature(new Surface(SPHERE), tri)!, PI / 2, SPHERE_TOL, 'octant');
  });

  it('plane with one hill: 2π(1 − 1/√(1 + f′(s)²)) inside the circle of radius s', () => {
    const h = 0.6;
    const w = 0.8;
    const surf = new Surface(PLANE, [{ at: [0, 0, 0], height: h, width: w }]);
    for (const s of [0.5, 1, 2]) {
      const n = 720;
      // Radius of the polygon with the same area as the circle.
      const r = s * Math.sqrt((2 * PI) / n / Math.sin((2 * PI) / n));
      const loop = Array.from({ length: n }, (_, i): Vec3 => [r * Math.cos((2 * PI * i) / n), 0, -r * Math.sin((2 * PI * i) / n)]);
      const slope = ((h * s) / (w * w)) * Math.exp((-s * s) / (2 * w * w));
      const want = 2 * PI * (1 - 1 / Math.sqrt(1 + slope * slope));
      // What is left of the polygon's difference from the circle is O(K·s²/n²) < 10⁻⁵.
      expectNear(enclosedCurvature(surf, loop)!, want, 2e-5, `radius ${s}`);
      expectNear(enclosedCurvature(surf, [...loop].reverse())!, -want, 2e-5, 'clockwise');
    }
    // A loop beside the hill, 5 widths away: |K| < 10⁻⁸ there.
    const far: Vec3[] = [
      [4, 0, 4],
      [4.8, 0, 4],
      [4.8, 0, 3.2],
    ];
    expectNear(enclosedCurvature(surf, far)!, 0, 1e-7, 'far away');
  });

  it('bare torus: a rectangle in u, v holds Δu·(sin v₂ − sin v₁), also across the seam', () => {
    const s = new Surface(TORUS);
    for (const [u1, u2, v1, v2] of [
      [0.2, 2, -0.4, 1.3],
      [2.5, 4, 2.6, 3.9],
    ]) {
      const loop = [torusPoint(u1, v1), torusPoint(u2, v1), torusPoint(u2, v2), torusPoint(u1, v2)];
      const want = (u2 - u1) * (Math.sin(v2) - Math.sin(v1));
      // Edges are coordinate lines; step 0.02 on a tube of radius 0.9: (10/0.9)·(0.02/0.9)⁴ ≈ 3·10⁻⁶.
      expectNear(enclosedCurvature(s, loop)!, want, 1e-5, 'rectangle');
      expectNear(enclosedCurvature(s, [...loop].reverse())!, -want, 1e-5, 'reversed');
    }
  });

  it('torus: null for a loop round the axis or round the tube', () => {
    for (const s of [new Surface(TORUS), new Surface(TORUS, hillsFor(TORUS, 70))]) {
      expect(enclosedCurvature(s, [0, 1, 2, 3, 4].map((i) => torusPoint((2 * PI * i) / 5, 0.3)))).toBeNull();
      expect(enclosedCurvature(s, [0, 1, 2, 3, 4].map((i) => torusPoint(0.3, (2 * PI * i) / 5)))).toBeNull();
    }
  });

  it('with hills, equals the turning of a carried arrow up to whole turns', () => {
    const loops: [Shape, Vec3[]][] = [
      [PLANE, [[-1.5, 0, 1.5], [1.5, 0, 1.2], [1.2, 0, -1.4], [-1, 0, -1]]],
      [SADDLE, [[-1.5, 0, 1.5], [1.5, 0, 1.2], [1.2, 0, -1.4], [-1, 0, -1]]],
      [SPHERE, [spherePoint(0, 0), spherePoint(1.4, 0.1), spherePoint(1, 1.1), spherePoint(-0.2, 0.9)]],
      [TORUS, [torusPoint(0, -0.5), torusPoint(1.5, 0), torusPoint(1.2, 2), torusPoint(-0.3, 1.6)]],
    ];
    loops.forEach(([shape, loop], i) => {
      const s = new Surface(shape, hillsFor(shape, 80 + i));
      const total = enclosedCurvature(s, loop)!;
      // Length about 10 at the default step 0.02: (10/ℓ)·(0.02/ℓ)⁴ ≈ 3·10⁻⁴.
      expectNear(wrap(holonomy(s, loop, 0.01) - total), 0, 3e-4, shape.kind);
    });
  });

  it('a figure of eight with mirrored halves encloses nothing, though each half does', () => {
    // Lemniscate of Gerono: x = 2·sin t, z = 2·sin t·cos t; the hill on the axis of symmetry.
    const surf = new Surface(PLANE, [{ at: [0, 0, 0], height: 0.7, width: 0.9 }]);
    const eight = Array.from({ length: 200 }, (_, i): Vec3 => {
      const t = (2 * PI * i) / 200;
      return [2 * Math.sin(t), 0, 2 * Math.sin(t) * Math.cos(t)];
    });
    // Mirrored points and opposite senses: the method errors cancel up to the fourth-order bound.
    expectNear(enclosedCurvature(surf, eight)!, 0, 1e-5, 'eight');
    const lobe = eight.slice(0, 100);
    expect(Math.abs(enclosedCurvature(surf, lobe)!)).toBeGreaterThan(0.01);
    expectVecNear(sub(eight[100], eight[0]), [0, 0, 0], 1000 * EPS, 'the eight crosses itself at the middle');
  });
});
