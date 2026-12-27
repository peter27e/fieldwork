import { describe, expect, it } from 'vitest';
import { add, addScaled, cross, distance, dot, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { boost, gammaOf } from '../../../src/physics/relativity/lorentz';
import {
  angularMomentum, centre, closedStrand, cusps, driftOf, lengthOf, measured, nearest, nearestToRay, nextAt, openStrand, periodOf, position, tangent, velocity, type Strand,
} from '../../../src/physics/strings/strand';
import { balanced, boosted, JOIN, mirrored, Wave, waveThrough } from '../../../src/physics/strings/wave';
import { EPS, diff4Vec, expectNear, expectVecNear, mulberry32, randomUnitVector, uniform } from '../helpers';
import { circle, doodle, randomLoop, randomOpen, randomWave, sample, seam, square, TAU } from './shapes';
import { stringPosition, stringVelocity } from './stringLoop';

const V: Vec3 = [0.3, -0.2, 0.1];

/** Strings of every kind: closed, open, drifting, with corners. */
function kinds(seed: number): Record<string, Strand> {
  const rand = mulberry32(seed);
  const s = square(1.5, [0.2, 0, -0.4]);
  return {
    closed: randomLoop(rand, 6), drifting: randomLoop(rand, 6, V), open: randomOpen(rand, 5), 'open, drifting': randomOpen(rand, 5, V),
    square: s, 'square, drifting': closedStrand(boosted(s.left, V), boosted(s.right, V), s.at),
  };
}
const arcs = (s: Strand): number => s.left.count + s.right.count;

describe('one string', () => {
  it('keeps both constraints everywhere: Ẋ·X′ = 0 and Ẋ² + X′² = 1', () => {
    const rand = mulberry32(621);
    for (const [name, s] of Object.entries(kinds(620))) {
      for (let i = 0; i < 400; i++) {
        const t = uniform(rand, -30, 30);
        const sigma = uniform(rand, 0, lengthOf(s));
        const [v, x] = [velocity(s, t, sigma), tangent(s, t, sigma)];
        // both come from two unit vectors that are right to a few EPS
        expectNear(dot(v, x), 0, 8 * EPS, `${name}: Ẋ·X′`);
        expectNear(dot(v, v) + dot(x, x), 1, 16 * EPS, `${name}: Ẋ² + X′²`);
      }
    }
  });

  it('velocity and tangent are the derivatives of the position', () => {
    const rand = mulberry32(622);
    for (const [name, s] of Object.entries(kinds(623))) {
      for (let i = 0; i < 40; i++) {
        // from the middles of two arcs, so that no join lies within 2h
        const l = Math.floor(rand() * s.left.count);
        const r = Math.floor(rand() * s.right.count);
        const [v, u] = [(s.left.start(l) + s.left.start(l + 1)) / 2, (s.right.start(r) + s.right.start(r + 1)) / 2];
        const [t, sigma] = [(v - u) / 2, (v + u) / 2];
        const h = 0.2 * Math.min(s.left.arc(l).length, s.right.arc(r).length);
        // one arc turns by at most 0.4 rad, so h·ω ≤ 0.08 and the error is h⁴ω⁵/30 / ω ≤ 0.08⁴/30 ≈ 1.4e-6 of the value at most; rounding 1.5·EPS·|X|/h
        const tol = 1.4e-6 + (20 * EPS) / h;
        expectVecNear(diff4Vec((x) => position(s, x, sigma), t, h), velocity(s, t, sigma), tol, `${name}: Ẋ`);
        expectVecNear(diff4Vec((x) => position(s, t, x), sigma, h), tangent(s, t, sigma), tol, `${name}: X′`);
      }
    }
  });

  it('solves the wave equation: X(t+h, σ) + X(t−h, σ) = X(t, σ+h) + X(t, σ−h) for every h', () => {
    const rand = mulberry32(624);
    for (const [name, s] of Object.entries(kinds(625))) {
      for (let i = 0; i < 100; i++) {
        const [t, sigma, h] = [uniform(rand, -9, 9), uniform(rand, 0, 5), uniform(rand, 0, 4)];
        const time = add(position(s, t + h, sigma), position(s, t - h, sigma));
        const space = add(position(s, t, sigma + h), position(s, t, sigma - h));
        // sums over the arcs, of lengths up to 20
        expectVecNear(time, space, 4 * arcs(s) * EPS * 20, name);
      }
    }
  });

  it('closes, and has the same shape again after its period, moved on by its drift', () => {
    const rand = mulberry32(626);
    for (const [name, s] of Object.entries(kinds(627))) {
      const L = lengthOf(s);
      const T = periodOf(s);
      expectNear(T, s.open ? L : L / 2, 4 * EPS * L, `${name}: period`);
      const round = 4 * arcs(s) * EPS * 40;
      for (let i = 0; i < 50; i++) {
        const [t, sigma] = [uniform(rand, -9, 9), uniform(rand, 0, L)];
        const on = addScaled(position(s, t, sigma), driftOf(s), T);
        if (s.open) expectVecNear(position(s, t + T, L - sigma), on, round, `${name}: one period later, ends exchanged`);
        else {
          expectVecNear(position(s, t, sigma + L), position(s, t, sigma), round, `${name}: closed`);
          expectVecNear(position(s, t + T, sigma + T), on, round, `${name}: one period later`);
        }
      }
    }
  });

  it('two circles are the string of the closed formula', () => {
    const rand = mulberry32(628);
    for (const psi of [0.3, 1.1, 2.6]) {
      const f = { m: 1, n: 1, psi };
      // l = b′ = (cos ψ·cos v, sin v, sin ψ·cos v), r = −a′ = −(cos u, sin u, 0)
      const l = waveThrough(sample((x) => [Math.cos(psi) * Math.cos(TAU * x), Math.sin(TAU * x), Math.sin(psi) * Math.cos(TAU * x)], 24), TAU);
      const r = waveThrough(sample((x) => [-Math.cos(TAU * x), -Math.sin(TAU * x), 0], 24), TAU);
      const s = closedStrand(l, r, stringPosition(f, 0, 0));
      for (let i = 0; i < 100; i++) {
        const [t, sigma] = [uniform(rand, -20, 20), uniform(rand, 0, TAU)];
        expectVecNear(position(s, t, sigma), stringPosition(f, t, sigma), 60 * EPS * 26, 'position');
        expectVecNear(velocity(s, t, sigma), stringVelocity(f, t, sigma), 60 * EPS * 26, 'velocity');
      }
      expectVecNear(centre(s, 3), [0, 0, 0], 60 * EPS * TAU, 'centre');
    }
  });

  it('rigidly rotating open string: J = α′·E² with α′ = 1/(2π), length 2L/π, ends at c', () => {
    const L = 3;
    const s = openStrand(circle(0.7, 2 * L));
    const J = angularMomentum(s);
    expectNear(lengthOf(s), L, 60 * EPS * L, 'energy');
    // J about the origin; the drift is zero, so the origin does not matter
    expectNear(norm(J), (L * L) / TAU, 60 * EPS * L * L, 'J');
    expectVecNear(normalize(J), [0, Math.cos(0.7), Math.sin(0.7)], 200 * EPS, 'axis');
    for (const t of [0, 0.4, 7.7]) {
      const [a, b] = [position(s, t, 0), position(s, t, L)];
      expectNear(distance(a, b), (2 * L) / Math.PI, 200 * EPS * L, 'length of the rod');
      for (const sigma of [0.2, 0.9, 2.2]) {
        const x = position(s, t, sigma);
        expectNear(distance(a, x) + distance(x, b), distance(a, b), 200 * EPS * L, 'straight');
        expectNear(norm(velocity(s, t, sigma)), Math.abs(Math.cos((Math.PI * sigma) / L)), 200 * EPS, 'speed');
      }
    }
  });

  it('the same rod folded double: J = α′·E²/2', () => {
    const L = 3;
    const l = circle(0, L);
    const s = closedStrand(l, mirrored(l));
    expectNear(norm(angularMomentum(s)), (L * L) / (2 * TAU), 60 * EPS * L * L, 'J');
  });

  it('a ring at rest shrinks to a point and comes back', () => {
    const L = 5;
    const l = circle(0, L);
    const s = closedStrand(l, waveThrough(Array.from({ length: 24 }, (_, i) => scale(l.arc(i).from, -1)), L));
    const c = centre(s, 0);
    for (const t of [0, 0.5, 1.25, 2, 3.1]) {
      for (const sigma of [0, 1, 3.3]) expectNear(distance(position(s, t, sigma), c), (L / TAU) * Math.abs(Math.cos((TAU * t) / L)), 200 * EPS * L, `radius at ${t}`);
    }
    expect(norm(angularMomentum(s))).toBeLessThan(200 * EPS * L * L);
  });

  it('a square at rest: its corners split and run at c; turned square after s/2, a point after s', () => {
    const side = 2;
    const s = square(side);
    // corners at (0,0), (2,0), (2,2), (0,2) in x, z
    const round = 40 * EPS * side;
    const middles: Vec3[] = [[1, 0, 0], [2, 0, 1], [1, 0, 2], [0, 0, 1]];
    middles.forEach((m, k) => {
      expectVecNear(position(s, 0, side * k), [[0, 0, 0], [2, 0, 0], [2, 0, 2], [0, 0, 2]][k]!, round, `corner ${k}`);
      expectVecNear(position(s, side / 2, side * (k + 0.5)), m, round, `corner ${k} of the turned square`);
      // half way between two of its corners the old corner has come in by s/4 from both sides
      expectVecNear(position(s, side / 2, side * k), scale(add(m, middles[(k + 3) % 4]!), 0.5), round, `middle ${k} of its side`);
    });
    for (let i = 0; i < 20; i++) expectVecNear(position(s, side, (i * 4 * side) / 20), [1, 0, 1], round, 'the point');
    // where no corner has passed yet, the string still rests
    expectVecNear(velocity(s, 0.6, 1), [0, 0, 0], 0, 'middle of a side');
  });

  it('the ends of an open string are free and move at c', () => {
    const rand = mulberry32(629);
    for (const v of [undefined, V]) {
      const s = randomOpen(rand, 4, v);
      for (let i = 0; i < 40; i++) {
        const t = uniform(rand, -20, 20);
        for (const sigma of [0, lengthOf(s)]) {
          // places at the end of the period are rounded to EPS·20, and the wave turns by at most 40 rad per length
          expectVecNear(tangent(s, t, sigma), [0, 0, 0], 2e4 * EPS, 'X′ at an end');
          expectNear(norm(velocity(s, t, sigma)), 1, 8 * EPS, 'speed of an end');
        }
      }
    }
  });

  it('momentum, angular momentum and the motion of the centre are what the formulas say, at any time', () => {
    const rand = mulberry32(630);
    for (const [name, s] of Object.entries(kinds(631))) {
      const L = lengthOf(s);
      const [P, J] = [scale(driftOf(s), L), angularMomentum(s)];
      for (const t of [0, uniform(rand, 0, 5), uniform(rand, -40, 40)]) {
        const m = measured(s, t);
        const far = 1 + Math.abs(t) + L;
        // sums over the arcs of both waves; J carries the distance from the origin as a factor
        expectVecNear(m.momentum, P, 8 * arcs(s) * EPS * L, `${name}: momentum at ${t}`);
        expectVecNear(m.angular, J, 40 * arcs(s) * EPS * L * far, `${name}: angular momentum at ${t}`);
        // the centre: a sum of its own, the trapezoidal rule over a closed curve
        const n = 20_000;
        let c: Vec3 = [0, 0, 0];
        for (let i = 0; i < n; i++) c = addScaled(c, position(s, t, ((i + 0.5) * L) / n), 1 / n);
        // midpoints: error (L/n)²/24·|X′ at the end − at the start|/L ≤ 1e-8
        expectVecNear(centre(s, t), c, 1e-8, `${name}: centre at ${t}`);
      }
      expectVecNear(sub(centre(s, 7), centre(s, 2)), scale(driftOf(s), 5), 8 * arcs(s) * EPS * L, `${name}: drift`);
    }
  });

  it('is the same string for an observer who moves: every point of its history lies on it', () => {
    const rand = mulberry32(632);
    for (let j = 0; j < 6; j++) {
      const L = 6;
      const [l, r] = [randomWave(rand, L), randomWave(rand, L)];
      const s = closedStrand(l, r);
      const v = scale(randomUnitVector(rand), uniform(rand, 0.1, 0.8));
      const g = gammaOf(v);
      const m = closedStrand(boosted(l, v), boosted(r, v));
      expectNear(lengthOf(m), g * L, 1e-12, 'energy γ·L');
      expectVecNear(scale(driftOf(m), lengthOf(m)), scale(v, -g * L), 1e-12, 'momentum −γ·v·L');
      const longest = Math.max(...[m.left, m.right].map((w) => Math.max(...Array.from({ length: w.count }, (_, i) => w.arc(i).length))));
      for (let i = 0; i < 60; i++) {
        const [t, sigma] = [uniform(rand, -4, 4), uniform(rand, 0, L)];
        const e = boost([t, ...position(s, t, sigma)], v);
        // the lengths of the two waves transform like (1, value), see the contract
        const a = g * (sigma + t - dot(v, l.integral(sigma + t)));
        const b = g * (sigma - t - dot(v, r.integral(sigma - t)));
        expectNear((a - b) / 2, e[0], 1e-11, 'time');
        // the ends of the arcs are exact, between them the direction is off by less than 1e-3
        expectVecNear(position(m, (a - b) / 2, (a + b) / 2), [e[1], e[2], e[3]], 1e-3 * longest + 1e-11, 'place');
      }
    }
  });

  it('refuses waves that make no string', () => {
    const l = circle(0, 2);
    expect(() => closedStrand(l, circle(1, 2.1))).toThrow(RangeError);
    expect(() => closedStrand(l, boosted(l, V))).toThrow(RangeError);
    // two waves that drift differently: the string would not close
    expect(() => closedStrand(boosted(l, V), boosted(l, scale(V, -1)))).toThrow(RangeError);
  });
});

describe('cusps', () => {
  /** Crossings of two closed curves on the sphere, counted another way: both are mapped to a plane from a pole that neither comes near, and the straight pieces between many points are compared. */
  function crossings(a: Wave, b: Wave, n: number): number {
    const rand = mulberry32(1);
    const points = (w: Wave): Vec3[] => Array.from({ length: n }, (_, i) => w.value(((i + 0.37) * w.period) / n));
    const [A, B] = [points(a), points(b)];
    const pole = Array.from({ length: 200 }, () => randomUnitVector(rand)).sort((p, q) => Math.max(...[...A, ...B].map((x) => dot(x, p))) - Math.max(...[...A, ...B].map((x) => dot(x, q))))[0]!;
    const e1 = normalize(cross(pole, Math.abs(pole[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const e2 = cross(pole, e1);
    const flat = (x: Vec3): [number, number] => [dot(x, e1) / (1 - dot(x, pole)), dot(x, e2) / (1 - dot(x, pole))];
    const [P, Q] = [A.map(flat), B.map(flat)];
    const side = (p: [number, number], q: [number, number], x: [number, number]): boolean => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]) > 0;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const [p, q] = [P[i]!, P[(i + 1) % n]!];
      for (let j = 0; j < n; j++) {
        const [x, y] = [Q[j]!, Q[(j + 1) % n]!];
        if (side(p, q, x) !== side(p, q, y) && side(x, y, p) !== side(x, y, q)) count++;
      }
    }
    return count;
  }

  it('two circles have two per period, where their planes meet, at any angle and wherever their points are', () => {
    const L = TAU;
    const round = (tilt: number, n: number, first: number): Wave => waveThrough(sample((x) => seam(1, 0, 0, tilt)(x + first / n), n), L);
    // long arcs and short ones; the crossing on a join of both, of one, just beside it, and inside
    for (const psi of [0.02, 0.3, 1.1, 3.1]) for (const n of [3, 24]) for (const a of [0, 0.04, 0.5, 0.97]) for (const b of [0, 0.04, 0.5, 0.97]) {
      const what = `angle ${psi}, ${n} points, from ${a} and ${b}`;
      const s = closedStrand(round(0, n, a), round(psi, n, b));
      const { flashes, lasting } = cusps(s);
      expect(lasting, what).toBe(false);
      expect(flashes, what).toHaveLength(2);
      for (const c of flashes) {
        // the planes y = 0 and its turned copy meet in the x axis; the line is as exact as the angle is large
        expectNear(Math.abs(c.dir[0]), 1, (100 * EPS) / Math.sin(psi) ** 2, `direction, ${what}`);
        expect(c.t).toBeGreaterThanOrEqual(0);
        expect(c.t).toBeLessThan(periodOf(s));
        expectVecNear(velocity(s, c.t, c.sigma), c.dir, 1e-12, `it moves there at c, ${what}`);
        expect(norm(tangent(s, c.t, c.sigma)), what).toBeLessThan(1e-12);
        expectVecNear(position(s, c.t, c.sigma), c.at, 1e-13, 'place');
      }
    }
  });

  it('are as many as the curves have crossings, for any drawn curves', () => {
    const rand = mulberry32(633);
    const seen = new Set<number>();
    for (let j = 0; j < 14; j++) {
      const s = randomLoop(rand, 5);
      const { flashes } = cusps(s);
      expect(flashes.length, `string ${j}`).toBe(crossings(s.left, s.right, 900));
      seen.add(flashes.length);
      for (const c of flashes) {
        // both curves are at the crossing to rounding, times how fast they turn
        expect(norm(tangent(s, c.t, c.sigma))).toBeLessThan(1e-10);
        expectNear(norm(velocity(s, c.t, c.sigma)), 1, 1e-14, 'speed');
      }
    }
    expect(seen.size).toBeGreaterThan(1); // the test has seen different numbers
  });

  it('come again every period, moved on by the drift', () => {
    const s = randomLoop(mulberry32(634), 5, V);
    const { flashes } = cusps(s);
    expect(flashes.length).toBeGreaterThan(0);
    for (const c of flashes) {
      for (const t of [-7.3, 0, 41]) {
        const n = nextAt(s, c, t);
        expect(n.t).toBeGreaterThanOrEqual(t);
        expect(n.t).toBeLessThan(t + periodOf(s));
        expect(n.sigma).toBeGreaterThanOrEqual(0);
        expect(n.sigma).toBeLessThan(lengthOf(s));
        expect(norm(tangent(s, n.t, n.sigma))).toBeLessThan(1e-9);
        expectVecNear(n.at, position(s, n.t, n.sigma), 1e-11, 'place');
        expectVecNear(n.dir, c.dir, 1e-9, 'direction');
      }
    }
  });

  it('last where the curves run along each other: ring, folded rod, square', () => {
    const l = circle(0, 4);
    const ring = closedStrand(l, waveThrough(Array.from({ length: 24 }, (_, i) => scale(l.arc(i).from, -1)), 4));
    for (const s of [ring, closedStrand(l, mirrored(l)), square(1)]) expect(cusps(s)).toEqual({ flashes: [], lasting: true });
  });

  it('an open string: its ends do not count, a figure of eight gives one per period', () => {
    expect(cusps(openStrand(circle(0.3, 4)))).toEqual({ flashes: [], lasting: false });
    // twice round in 2L: the middle of the string moves at c for good
    expect(cusps(openStrand(circle(0.3, 4, 48, 2))).lasting).toBe(true);
    const eight = (x: number): Vec3 => [1, 0.4 * Math.sin(2 * TAU * x), 0.6 * Math.sin(TAU * x)];
    // drawn from its crossing on, that is a join of arcs, and arcs that stand for a shifted curve may be 1e-3 off there; drawn from elsewhere, it lies inside two arcs
    for (const [first, tol] of [[0, 1e-3], [0.0031, 1e-10]] as const) {
      const s = openStrand(balanced(waveThrough(sample((x) => eight(x + first), 120), 8)), [1, 2, 3]);
      const { flashes, lasting } = cusps(s);
      expect(lasting).toBe(false);
      expect(flashes).toHaveLength(1);
      const c = flashes[0]!;
      expect(c.sigma).toBeGreaterThan(0.1);
      expect(c.sigma).toBeLessThan(3.9);
      expect(norm(tangent(s, c.t, c.sigma))).toBeLessThan(tol);
      const later = nextAt(s, c, c.t + 0.01);
      expectNear(later.t, c.t + 4, 1e-12, 'one period later');
      expectNear(later.sigma, 4 - c.sigma, 1e-12, 'on the string, with its ends exchanged');
      expect(norm(tangent(s, later.t, later.sigma))).toBeLessThan(10 * tol);
    }
  });

  it('an open string with corners: one wherever two pieces of its curve cross, neighbours too', () => {
    const rand = mulberry32(635);
    let [neighbours, others] = [0, 0];
    for (let j = 0; j < 300; j++) {
      const n = 2 + Math.floor(5 * rand());
      const arcs = Array.from({ length: n }, () => {
        const from = randomUnitVector(rand);
        return { from, to: normalize(addScaled(from, randomUnitVector(rand), 0.8)), length: uniform(rand, 0.5, 1.5) };
      });
      if (arcs.some((a, i) => distance(a.to, arcs[(i + 1) % n]!.from) < JOIN)) continue; // no corner there
      // two great circles meet in two points; the pieces cross there if both of them hold it
      const normals = arcs.map((a) => normalize(cross(a.from, a.to)));
      const holds = (i: number, x: Vec3): boolean => dot(cross(arcs[i]!.from, x), normals[i]!) > 0 && dot(cross(x, arcs[i]!.to), normals[i]!) > 0;
      const want: { x: Vec3; tol: number }[] = [];
      for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
        const line = cross(normals[i]!, normals[k]!);
        for (const x of [normalize(line), scale(normalize(line), -1)]) {
          if (!holds(i, x) || !holds(k, x)) continue;
          // the line in which two planes meet is as exact as the angle between them is large
          want.push({ x, tol: (100 * EPS) / norm(line) });
          if (k === i + 1 || k - i === n - 1) neighbours++;
          else others++;
        }
      }
      const s = openStrand(new Wave(arcs));
      const { flashes, lasting } = cusps(s);
      expect(lasting, `string ${j}`).toBe(false);
      expect(flashes, `string ${j}`).toHaveLength(want.length);
      for (const { x, tol } of want) {
        const c = flashes.find((f) => distance(f.dir, x) < tol)!;
        expect(c, `string ${j}: the crossing at ${x}`).toBeDefined();
        expect(norm(tangent(s, c.t, c.sigma))).toBeLessThan(tol);
        expect(c.sigma).toBeGreaterThan(0);
        expect(c.sigma).toBeLessThan(lengthOf(s));
      }
    }
    expect(Math.min(neighbours, others)).toBeGreaterThan(10);
  });

  it('a gap as `fitted` can leave it is no hole in the curve: what goes through it crosses, what goes through a corner does not', () => {
    const on = (a: number): Vec3 => [Math.cos(a), Math.sin(a), 0];
    // a circle of four quarters with a gap on both sides, and a second circle through the middle of both gaps
    const gaping = (gap: number): Wave => new Wave([0, Math.PI].flatMap((a) => [[a + gap / 2, a + Math.PI / 2], [a + Math.PI / 2, a + Math.PI - gap / 2]]).map(([a, b]) => ({ from: on(a!), to: on(b!), length: 1 })));
    const through = (gap: number): number => cusps(closedStrand(gaping(gap), circle(0, 4))).flashes.length;
    expect(through(0)).toBe(2);
    expect(through(0.063)).toBe(2);
    expect(through(0.08)).toBe(0);
  });

  it('there are strings without any: a curve that keeps to one side of the other', () => {
    // the seam of a tennis ball and the same line moved a little to one side
    const seamed = (x: number): Vec3 => seam(1, 2, 0.95)(x);
    const beside = (x: number): Vec3 => {
      const [a, b] = [seamed(x), seamed(x + 1e-4)];
      return normalize(addScaled(a, normalize(cross(a, sub(b, a))), 0.12));
    };
    const s = closedStrand(balanced(waveThrough(sample(seamed, 240), 3)), balanced(waveThrough(sample(beside, 240), 3)));
    expect(cusps(s)).toEqual({ flashes: [], lasting: false });
    let fastest = 0;
    for (let i = 0; i < 150; i++) for (let j = 0; j < 300; j++) fastest = Math.max(fastest, norm(velocity(s, (i * 1.5) / 150, (j * 3) / 300)));
    expect(fastest).toBeLessThan(0.9999);
  });
});

describe('nearest spot', () => {
  it('to a point: as near as the best of many points, and no nearer than it says', () => {
    const rand = mulberry32(635);
    for (const [name, s] of Object.entries(kinds(636))) {
      const L = lengthOf(s);
      for (let i = 0; i < 12; i++) {
        const t = uniform(rand, -3, 3);
        const p = add(centre(s, t), scale(randomUnitVector(rand), uniform(rand, 0, 2)));
        const n = nearest(s, t, p);
        expect(n.sigma).toBeGreaterThanOrEqual(0);
        expect(n.sigma).toBeLessThanOrEqual(L);
        expectNear(distance(position(s, t, n.sigma), p), n.distance, 1e-12, `${name}: distance`);
        let best = Infinity;
        for (let j = 0; j <= 4000; j++) best = Math.min(best, distance(position(s, t, (j * L) / 4000), p));
        expect(n.distance, `${name}: not the nearest`).toBeLessThanOrEqual(best + 1e-9);
        // the best of the 4000 is within half a step of the nearest spot
        expect(n.distance).toBeGreaterThan(best - L / 8000);
      }
    }
  });

  it('to a point of the string itself, also beside a stretch that lies on one spot, or in the middle of a ring', () => {
    const rand = mulberry32(640);
    const ring = closedStrand(circle(0, 6), circle(0, 6));
    for (const [name, s] of Object.entries({ ...kinds(641), square: square(1.5), ring })) {
      const L = lengthOf(s);
      for (const t of [0, 0.3, 0.75, 1.1, uniform(rand, -3, 3)]) {
        for (let i = 0; i < 300; i++) {
          const p = position(s, t, (i * L) / 300);
          // the place is found to 1e-5 of a step of L/256 at most
          expect(nearest(s, t, p).distance, `${name} at ${t}, spot ${i}`).toBeLessThan((1e-5 * L) / 256);
          const eye = add(p, scale(randomUnitVector(rand), 3));
          expect(nearestToRay(s, t, eye, normalize(sub(p, eye))).distance, `${name} at ${t}, ray to spot ${i}`).toBeLessThan((1e-5 * L) / 256);
        }
      }
    }
    // from the middle of a ring every spot is as near as any other
    expectNear(nearest(ring, 1.5, [0, 0, 0]).distance, 6 / TAU, 1e-12, 'middle');
  }, 30_000); // takes 2 s; on a busy computer that can become more than the usual limit of 5 s

  it('to a ray, but not behind its start', () => {
    const rand = mulberry32(637);
    for (const [name, s] of Object.entries(kinds(638))) {
      const L = lengthOf(s);
      for (let i = 0; i < 12; i++) {
        const t = uniform(rand, -3, 3);
        const o = add(centre(s, t), scale(randomUnitVector(rand), uniform(rand, 0.5, 6)));
        const d = normalize(add(sub(centre(s, t), o), scale(randomUnitVector(rand), 1.5)));
        const off = (x: Vec3): number => {
          const along = Math.max(0, dot(sub(x, o), d));
          return distance(x, addScaled(o, d, along));
        };
        const n = nearestToRay(s, t, o, d);
        const x = position(s, t, n.sigma);
        expectNear(off(x), n.distance, 1e-12, `${name}: distance`);
        expectNear(Math.max(0, dot(sub(x, o), d)), n.along, 1e-12, `${name}: along the ray`);
        let best = Infinity;
        for (let j = 0; j <= 4000; j++) best = Math.min(best, off(position(s, t, (j * L) / 4000)));
        expect(n.distance, `${name}: not the nearest`).toBeLessThanOrEqual(best + 1e-9);
        expect(n.distance).toBeGreaterThan(best - L / 8000);
      }
    }
  });
});

describe('drawn curves', () => {
  it('any two of them make a string at rest', () => {
    const rand = mulberry32(639);
    for (let i = 0; i < 10; i++) {
      const s = closedStrand(balanced(waveThrough(doodle(rand), 4)), balanced(waveThrough(doodle(rand), 4)));
      expect(norm(driftOf(s))).toBeLessThan(1e-13);
    }
  });
});
