import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { nextNormalPair, nextRandom, randomState, type RandomState } from '../../../src/physics/core/random';
import type { Sym3 } from '../../../src/physics/tensors/symmetric';
import {
  kinetic,
  makeTop,
  massOf,
  omega,
  potential,
  shiftInertia,
  stepTop,
  toBody,
  toSpace,
  type Cube,
  type Quat,
  type Top,
  type TopState,
} from '../../../src/physics/tensors/rigidBody';
import { diff4, EPS, expectNear, expectVecNear, observedOrder } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

const len = (v: ArrayLike<number>): number => Math.hypot(...Array.from(v));
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const sc = (a: Vec3, k: number): Vec3 => [k * a[0], k * a[1], k * a[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const uni = (r: RandomState, a: number, b: number): number => a + (b - a) * nextRandom(r);
const randomVec = (r: RandomState, s = 1): Vec3 => [uni(r, -s, s), uni(r, -s, s), uni(r, -s, s)];

/** S·v for Sym3 = [xx, yy, zz, yz, zx, xy]. */
const times = ([xx, yy, zz, yz, zx, xy]: Sym3, v: Vec3): Vec3 => [
  xx * v[0] + xy * v[1] + zx * v[2],
  xy * v[0] + yy * v[1] + yz * v[2],
  zx * v[0] + yz * v[1] + zz * v[2],
];

/** S⁻¹·v by Cramer's rule. */
function solve(s: Sym3, v: Vec3): Vec3 {
  const c0 = times(s, [1, 0, 0]);
  const c1 = times(s, [0, 1, 0]);
  const c2 = times(s, [0, 0, 1]);
  const d = dot(c0, cross(c1, c2));
  return [dot(v, cross(c1, c2)) / d, dot(c0, cross(v, c2)) / d, dot(c0, cross(c1, v)) / d];
}

const qmul = (a: Quat, b: Quat): Quat => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
const conj = (q: Quat): Quat => [q[0], -q[1], -q[2], -q[3]];
const about = (axis: Vec3, a: number): Quat => {
  const s = Math.sin(a / 2) / len(axis);
  return [Math.cos(a / 2), s * axis[0], s * axis[1], s * axis[2]];
};
/** q·v·q̄. */
const turn = (q: Quat, v: Vec3): Vec3 => {
  const p = qmul(qmul(q, [0, v[0], v[1], v[2]]), conj(q));
  return [p[1], p[2], p[3]];
};
function randomQuat(r: RandomState): Quat {
  const q = [...nextNormalPair(r), ...nextNormalPair(r)];
  const l = len(q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

const clone = (s: TopState): TopState => ({ L: [...s.L] as Vec3, q: [...s.q] as Quat });
const full = (s: TopState): number[] => [...s.L, ...s.q];
function run(s: TopState, top: Top, dt: number, n: number, torque?: Vec3): TopState {
  const out = clone(s);
  for (let i = 0; i < n; i++) stepTop(out, top, dt, torque);
  return out;
}

/** Classical RK4 of L̇ = L × ω + Rᵀ·(−(R·w) × ŷ + τ), q̇ = ½·q⊗ω: the reference for the equations of motion. */
function rk4(s: TopState, I: Sym3, w: Vec3, tau: Vec3, T: number, n: number): TopState {
  const f = (y: number[]): number[] => {
    const L: Vec3 = [y[0], y[1], y[2]];
    const l = len(y.slice(3));
    const q: Quat = [y[3] / l, y[4] / l, y[5] / l, y[6] / l];
    const om = solve(I, L);
    const torque = add(cross([0, 1, 0], turn(q, w)), tau);
    const dL = add(cross(L, om), turn(conj(q), torque));
    const dq = qmul([y[3], y[4], y[5], y[6]], [0, om[0], om[1], om[2]]);
    return [...dL, ...dq.map((v) => v / 2)];
  };
  const h = T / n;
  let y = full(s);
  for (let i = 0; i < n; i++) {
    const a = f(y);
    const b = f(y.map((v, k) => v + (h / 2) * a[k]));
    const c = f(y.map((v, k) => v + (h / 2) * b[k]));
    const d = f(y.map((v, k) => v + h * c[k]));
    y = y.map((v, k) => v + (h / 6) * (a[k] + 2 * b[k] + 2 * c[k] + d[k]));
  }
  return { L: [y[0], y[1], y[2]], q: [y[3], y[4], y[5], y[6]] };
}

/** sn, cn, dn of the argument u and modulus k by the arithmetic-geometric mean (Abramowitz & Stegun 16.4). */
function jacobi(u: number, k: number): { sn: number; cn: number; dn: number } {
  const a = [1];
  const c = [k];
  let b = Math.sqrt(1 - k * k);
  let n = 0;
  while (Math.abs(c[n]) > 1e-15 && n < 12) {
    a.push((a[n] + b) / 2);
    c.push((a[n] - b) / 2);
    b = Math.sqrt(a[n] * b);
    n++;
  }
  let phi = 2 ** n * a[n] * u;
  for (let i = n; i > 0; i--) phi = (phi + Math.asin((c[i] / a[i]) * Math.sin(phi))) / 2;
  const sn = Math.sin(phi);
  return { sn, cn: Math.cos(phi), dn: Math.sqrt(1 - k * k * sn * sn) };
}

const diag = (a: number, b: number, c: number): Sym3 => [a, b, c, 0, 0, 0];
const UP: Quat = [1, 0, 0, 0];

// ---------------------------------------------------------------- mass, inertia, orientation

describe('rigid body: mass and inertia of cubes', () => {
  it('one cube: I = m·a²/6 about every axis', () => {
    const p = massOf([{ at: [1, -2, 3], edge: 0.5, mass: 12 }]);
    expectNear(p.mass, 12, 12 * EPS, 'mass');
    expectVecNear(p.com, [1, -2, 3], 16 * EPS, 'com');
    expectVecNear(p.I, diag(0.5, 0.5, 0.5), 16 * EPS, 'I');
  });

  it('two unequal cubes side by side (Steiner by hand)', () => {
    const a = 2;
    const p = massOf([{ at: [0, 0, 0], edge: a, mass: 1 }, { at: [a, 0, 0], edge: a, mass: 3 }]);
    expectNear(p.mass, 4, 8 * EPS, 'mass');
    expectVecNear(p.com, [1.5, 0, 0], 16 * EPS, 'com');
    // Own parts 4·a²/6 = 8/3; the distances 3a/4 and a/4 add 1·9/4 + 3·1/4 = 3 across the line.
    expectVecNear(p.I, diag(8 / 3, 8 / 3 + 3, 8 / 3 + 3), 64 * EPS, 'I');
  });

  it('two cubes on a diagonal: the product of inertia has the minus sign', () => {
    const p = massOf([{ at: [1, 1, 0], edge: 1, mass: 1 }, { at: [-1, -1, 0], edge: 1, mass: 1 }]);
    expectVecNear(p.I, [1 / 3 + 2, 1 / 3 + 2, 1 / 3 + 4, 0, 0, -2], 64 * EPS, 'I');
  });

  it('n×n×n small cubes are one big cube', () => {
    for (const n of [2, 3]) {
      const M = 5;
      const a = 3;
      const cubes: Cube[] = [];
      const off = (i: number): number => ((i + 0.5) / n - 0.5) * a;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) cubes.push({ at: [1 + off(i), 2 + off(j), -1 + off(k)], edge: a / n, mass: M / n ** 3 });
      }
      const p = massOf(cubes);
      // At most 27 terms of size M·a², each a few ε.
      const tol = 128 * EPS * M * a * a;
      expectNear(p.mass, M, tol, 'mass');
      expectVecNear(p.com, [1, 2, -1], tol, 'com');
      expectVecNear(p.I, diag((M * a * a) / 6, (M * a * a) / 6, (M * a * a) / 6), tol, `I for n = ${n}`);
    }
  });

  it('the order of the cubes and a shift of all of them do not matter', () => {
    const r = randomState(1);
    for (let t = 0; t < 30; t++) {
      const cubes: Cube[] = Array.from({ length: 7 }, () => ({ at: randomVec(r, 2), edge: uni(r, 0.2, 1), mass: uni(r, 0.5, 3) }));
      const d = randomVec(r, 10);
      const a = massOf(cubes);
      const b = massOf([...cubes].reverse().map((c) => ({ ...c, at: add(c.at, d) })));
      // Σm ≤ 21, arms ≤ 7, positions ≤ 12: the subtraction of the centre loses ε·12, so I moves by ≤ 64ε·21·7·12.
      const tol = 64 * EPS * 21 * 7 * 12;
      expectNear(b.mass, a.mass, 64 * EPS * 21, 'mass');
      expectVecNear(b.com, add(a.com, d), 64 * EPS * 12, 'com');
      expectVecNear(b.I, a.I, tol, 'I');
    }
  });

  it('throws a RangeError for no cubes and for a mass or edge that is not positive', () => {
    expect(() => massOf([])).toThrow(RangeError);
    const good: Cube = { at: [0, 0, 0], edge: 1, mass: 1 };
    for (const bad of [0, -1, NaN]) {
      expect(() => massOf([good, { ...good, mass: bad }]), `mass ${bad}`).toThrow(RangeError);
      expect(() => massOf([good, { ...good, edge: bad }]), `edge ${bad}`).toThrow(RangeError);
    }
  });

  it('shiftInertia agrees with direct summation over point masses', () => {
    const r = randomState(2);
    for (let t = 0; t < 50; t++) {
      const pts = Array.from({ length: 6 }, () => ({ m: uni(r, 0.5, 2), x: randomVec(r, 2) }));
      const M = pts.reduce((s, p) => s + p.m, 0);
      const com = pts.reduce((s, p) => add(s, p.x, p.m / M), [0, 0, 0] as Vec3);
      const about_ = (o: Vec3): Sym3 => {
        const I: Sym3 = [0, 0, 0, 0, 0, 0];
        for (const { m, x } of pts) {
          const [a, b, c] = add(x, o, -1);
          [b * b + c * c, c * c + a * a, a * a + b * b, -b * c, -c * a, -a * b].forEach((v, i) => (I[i] += m * v));
        }
        return I;
      };
      const d = randomVec(r, 3);
      // M ≤ 12, distances ≤ 9: 64ε·12·81.
      expectVecNear(shiftInertia(about_(com), M, d), about_(add(com, d)), 64 * EPS * 12 * 81, 'shifted');
    }
  });
});

describe('rigid body: orientation', () => {
  it('a quarter turn about y turns ẑ to x̂', () => {
    const q: Quat = [Math.cos(Math.PI / 4), 0, Math.sin(Math.PI / 4), 0];
    expectVecNear(toSpace(q, [0, 0, 1]), [1, 0, 0], 16 * EPS, 'z → x');
    expectVecNear(toBody(q, [1, 0, 0]), [0, 0, 1], 16 * EPS, 'back');
  });

  it('toSpace is q·v·q̄, toBody its inverse, and handedness is kept', () => {
    const r = randomState(3);
    for (let i = 0; i < 200; i++) {
      const q = randomQuat(r);
      const a = randomVec(r);
      const b = randomVec(r);
      expectVecNear(toSpace(q, a), turn(q, a), 32 * EPS, 'q v q̄');
      expectVecNear(toBody(q, toSpace(q, a)), a, 64 * EPS, 'there and back');
      expectVecNear(cross(toSpace(q, a), toSpace(q, b)), toSpace(q, cross(a, b)), 128 * EPS, 'right-handed');
    }
  });
});

describe('rigid body: top, omega, energies', () => {
  const I: Sym3 = [3, 4, 5, 0.3, -0.4, 0.5];

  it('omega solves I·ω = L, kinetic is ½ω·L, potential is the weight times the height', () => {
    const w: Vec3 = [0.4, -1, 2];
    const top = makeTop(I, w);
    const r = randomState(4);
    for (let i = 0; i < 100; i++) {
      const s: TopState = { L: randomVec(r, 5), q: randomQuat(r) };
      const om = omega(s, top);
      // Condition number of I is below 3; values of size ≤ 10.
      expectVecNear(times(I, om), s.L, 256 * EPS * 10, 'I·ω');
      expectNear(kinetic(s, top), dot(solve(I, s.L), s.L) / 2, 256 * EPS * 30, 'kinetic');
      expectNear(potential(s, top), turn(s.q, w)[1], 64 * EPS * 3, 'potential');
    }
  });

  it('a body without weight has potential 0, and the principal values are those of I', () => {
    const top = makeTop(diag(2, 3, 1));
    expect(top.weight).toEqual([0, 0, 0]);
    expectVecNear(top.principal.values, [3, 2, 1], 64 * EPS * 4, 'values');
    expect(potential({ L: [1, 2, 3], q: about([1, 1, 0], 1) }, top)).toBe(0);
  });

  it('makeTop throws a RangeError unless I is positive definite', () => {
    for (const bad of [diag(1, 1, 0), diag(1, -1, 1), diag(0, 0, 0), [1, 1, 1, 0, 0, 2] as Sym3, diag(-1, -1, -1)]) {
      expect(() => makeTop(bad), `${bad}`).toThrow(RangeError);
    }
  });

  it('one small step from rest gains torque·dt, the weight pulling the centre of mass down', () => {
    // Centre of mass on +x, gravity along −y: the torque is about −z.
    const s: TopState = { L: [0, 0, 0], q: [...UP] };
    const dt = 1e-4;
    stepTop(s, makeTop(diag(1, 2, 3), [2, 0, 0]), dt);
    // The arm turns by about τ·dt²/I: a change of order τ²·dt³.
    expectVecNear(toSpace(s.q, s.L), [0, 0, -2 * dt], 4 * dt ** 3, 'L');
  });
});

// ---------------------------------------------------------------- free body

/** I = (1, 2, 3), ω = (2, 0, 1.3) at the start: 2E·I₂ < L², k² ≈ 0.79. */
const free = makeTop(diag(1, 2, 3));
const freeStart: TopState = { L: [2, 0, 3.9], q: about([1, 2, -1], 0.8) };

function landau(t: number): Vec3 {
  const [I1, I2, I3] = [1, 2, 3];
  const E2 = 2 * 2 + 3 * 1.3 * 1.3;
  const L2 = 2 * 2 + 3.9 * 3.9;
  const theta = t * Math.sqrt(((I3 - I2) * (L2 - E2 * I1)) / (I1 * I2 * I3));
  const k = Math.sqrt(((I2 - I1) * (E2 * I3 - L2)) / ((I3 - I2) * (L2 - E2 * I1)));
  const j = jacobi(theta, k);
  return [
    Math.sqrt((E2 * I3 - L2) / (I1 * (I3 - I1))) * j.cn,
    Math.sqrt((E2 * I3 - L2) / (I2 * (I3 - I2))) * j.sn,
    Math.sqrt((L2 - E2 * I1) / (I3 * (I3 - I1))) * j.dn,
  ];
}

describe('rigid body: free rotation', () => {
  it('the test’s own elliptic functions are right', () => {
    const k = 0.9;
    for (const u of [0, 0.4, 1.3, 2.9, 7]) {
      const { sn, cn, dn } = jacobi(u, k);
      expectNear(sn * sn + cn * cn, 1, 8 * EPS, 'cn² + sn²');
      expectNear(dn * dn + k * k * sn * sn, 1, 8 * EPS, 'dn² + k²sn²');
      // Difference quotient: h⁴/30 times a derivative of size ≤ 30, plus ε/h: below 1e-10.
      expectNear(diff4((x) => jacobi(x, k).sn, u, 1e-3), cn * dn, 1e-10, `sn′ at ${u}`);
      expectNear(diff4((x) => jacobi(x, k).cn, u, 1e-3), -sn * dn, 1e-10, `cn′ at ${u}`);
    }
    expectVecNear(landau(0), [2, 0, 1.3], 32 * EPS, 'start');
  });

  it('keeps |L|, L in space and |q| to rounding, also with a very large dt', () => {
    for (const dt of [0.01, 0.6, 3]) {
      const s = clone(freeStart);
      const want = turn(s.q, s.L);
      const N = 5000;
      for (let i = 0; i < N; i++) stepTop(s, free, dt);
      // A step is a few rotations of L and q, ≤ 64ε of |L| in all.
      const tol = 64 * N * EPS * len(want);
      expectNear(len(s.L), len(want), tol, `|L| at dt = ${dt}`);
      expectVecNear(turn(s.q, s.L), want, tol, `L in space at dt = ${dt}`);
      expectNear(len(s.q), 1, 64 * N * EPS, '|q|');
    }
  });

  it('follows the Jacobi elliptic solution, with fourth order', () => {
    const T = 10;
    const err = (N: number): number => len(add(omega(run(freeStart, free, T / N, N), free), landau(T), -1));
    // Global error of a fourth-order method: ≤ |ω|·(|ω|·dt)⁴·|ω|·T, with |ω| ≈ 2.4.
    expect(err(1000)).toBeLessThan(2.4 * (2.4 * 0.01) ** 4 * 2.4 * T);
    // |ω|·dt ≈ 0.12 and 0.06: the next term of a symmetric method is (|ω|dt)² ≈ 1 % of the leading one.
    expectNear(observedOrder(err(200), err(400)), 4, 0.2, 'order');
  });

  it('energy error is of fourth order (or at rounding) and does not drift', () => {
    const E0 = kinetic(freeStart, free);
    const worst = (dt: number, N: number): number => {
      const s = clone(freeStart);
      let m = 0;
      for (let i = 0; i < N; i++) {
        stepTop(s, free, dt);
        m = Math.max(m, Math.abs(kinetic(s, free) - E0));
      }
      return m;
    };
    const a = worst(0.04, 250);
    const b = worst(0.02, 500);
    // A method that keeps a quadratic energy exactly is allowed: then only rounding is left.
    if (b > 64 * 500 * EPS * E0) expectNear(observedOrder(a, b), 4, 0.25, 'order of the energy error');
    // Ten times longer: a bounded error stays, a drifting one grows about tenfold.
    expect(worst(0.04, 10000)).toBeLessThan(2 * worst(0.04, 1000) + 64 * 10000 * EPS * E0);
  });

  it('n steps forward and n back give the start', () => {
    for (const dt of [0.05, -0.05, 0.5]) {
      const N = 1000;
      const back = run(run(freeStart, free, dt, N), free, -dt, N);
      // 2N steps of ≤ 64ε each on values of size ≤ 5; a rounding in L also shifts the phase by up to |ω|·T ≈ 120 (dt = 0.05) times that,
      // but the errors have random signs (√(2N) ≈ 45 instead of 2N), which covers it.
      expectVecNear(full(back), full(freeStart), 2 * N * 64 * EPS * 5, `dt = ${dt}`);
    }
  });

  it('a symmetric body: its axis goes round L at the rate |L|/I1', () => {
    const top = makeTop(diag(2, 2, 3.5));
    const s0: TopState = { L: [1.5, -1, 4], q: about([2, 1, 1], 1.1) };
    const L = turn(s0.q, s0.L);
    const rate = len(L) / 2;
    const axis0 = turn(s0.q, [0, 0, 1]);
    const dt = 0.005;
    const s = clone(s0);
    for (let k = 1; k <= 1000; k++) {
      stepTop(s, top, dt);
      if (k % 100 === 0) {
        const want = turn(about(L, rate * k * dt), axis0);
        // rate ≈ 2.2: fourth-order bound (rate·dt)⁴·rate·t.
        expectVecNear(toSpace(s.q, [0, 0, 1]), want, (rate * dt) ** 4 * rate * k * dt + 64 * k * EPS, `t = ${k * dt}`);
      }
    }
  });

  it('the intermediate axis: a small disturbance grows at the linear rate and the body turns over', () => {
    const W = 1;
    const lambda = W * Math.sqrt(((2 - 1) * (3 - 2)) / (1 * 3));
    const d = 1e-8;
    // The pure growing mode: I1·λ·ω1 = (I2 − I3)·W·ω3.
    const s: TopState = { L: [d, 2 * W, (-3 * d * lambda) / W], q: [...UP] };
    const dt = 0.01;
    let w1 = 0;
    let lowest = W;
    for (let k = 1; k <= 8000; k++) {
      stepTop(s, free, dt);
      if (k === 600) w1 = omega(s, free)[0];
      // At t = 16, ω1 ≈ 1e-4: the non-linear terms are 1e-8 of it, the method error (λ·dt)⁴ less.
      if (k === 1600) expectNear(Math.log(omega(s, free)[0] / w1) / 10, lambda, 1e-6 * lambda, 'growth rate');
      lowest = Math.min(lowest, omega(s, free)[1]);
    }
    // It flips to ω2 = −W (energy and |L| fix the size).
    expect(lowest).toBeLessThan(-0.999 * W);
  });

  it('about the smallest and the largest axis the disturbance stays small', () => {
    const d = 1e-4;
    // Linear theory: about axis 1 ω2²/3 + ω3² is constant, about axis 3 ω1² + ω2² is constant. So each part stays ≤ d, up to terms of order d.
    for (const [L, other] of [[[1, 2 * d, 0], [1, 2]], [[d, 0, 3], [0, 1]]] as [Vec3, number[]][]) {
      const s: TopState = { L, q: [...UP] };
      let most = 0;
      for (let k = 0; k < 8000; k++) {
        stepTop(s, free, 0.01);
        const om = omega(s, free);
        most = Math.max(most, Math.abs(om[other[0]]), Math.abs(om[other[1]]));
      }
      expect(most).toBeLessThan(1.001 * d);
    }
  });

  it('a tensor that is not diagonal gives the same motion in space', () => {
    // The body axes turned by p: I′ = P·I·Pᵀ, L′ = P·L, q′ = q·p̄.
    const p = about([1, -3, 2], 1.3);
    const rows = [0, 1, 2].map((i) => turn(conj(p), [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0]));
    const e = (i: number, j: number): number => 1 * rows[i][0] * rows[j][0] + 2 * rows[i][1] * rows[j][1] + 3 * rows[i][2] * rows[j][2];
    const top = makeTop([e(0, 0), e(1, 1), e(2, 2), e(1, 2), e(2, 0), e(0, 1)]);
    const a = clone(freeStart);
    const b: TopState = { L: turn(p, a.L), q: qmul(a.q, conj(p)) };
    const N = 500;
    for (let i = 0; i < N; i++) {
      stepTop(a, free, 0.02);
      stepTop(b, top, 0.02);
    }
    // The same rotations in other components: ≤ 128ε a step on values of size ≤ 5, phase error included as for reversal.
    const tol = N * 128 * EPS * 5;
    expectVecNear(b.L, turn(p, a.L), tol, 'L');
    for (const v of [[1, 0, 0], [0, 1, 0]] as Vec3[]) expectVecNear(toSpace(b.q, turn(p, v)), toSpace(a.q, v), tol, 'orientation');
  });
});

// ---------------------------------------------------------------- weight and torque

describe('rigid body: heavy top and torque', () => {
  const I: Sym3 = [2, 2.5, 3, 0.2, -0.1, 0.3];
  const w: Vec3 = [0.8, 1.5, -1];
  const top = makeTop(I, w);
  const start: TopState = { L: [3, -2, 4], q: about([1, 0, 1], 0.9) };

  it('converges with fourth order to a fine RK4 of the equations of motion, with weight and torque', () => {
    const tau: Vec3 = [0.3, 0.2, -0.5];
    const T = 3;
    // RK4 with |ω|·h ≈ 4e-4: error below 1e-12.
    const want = full(rk4(start, I, w, tau, T, 12000));
    const err = (N: number): number => len(full(run(start, top, T / N, N, tau)).map((v, i) => v - want[i]));
    const a = err(150);
    const b = err(300);
    // |ω| ≤ 3: |ω|·dt ≤ 0.06, so the next term is below 1 % of the leading one.
    expectNear(observedOrder(a, b), 4, 0.2, 'order');
    // Fourth-order bound |L|·(|ω|dt)⁴·|ω|·T with |L| ≈ 6.
    expect(b).toBeLessThan(6 * 0.03 ** 4 * 3 * T);
  });

  it('keeps L·ŷ to rounding with weight alone', () => {
    for (const dt of [0.02, 0.3]) {
      const s = clone(start);
      const want = turn(s.q, s.L)[1];
      let big = len(s.L);
      const N = 5000;
      for (let i = 0; i < N; i++) {
        stepTop(s, top, dt);
        big = Math.max(big, len(s.L));
      }
      expectNear(turn(s.q, s.L)[1], want, 64 * N * EPS * big, `L·y at dt = ${dt}`);
      expectNear(len(s.q), 1, 64 * N * EPS, '|q|');
    }
  });

  it('energy error is of fourth order (or at rounding) and does not drift', () => {
    // A symmetric top: regular motion, so a long run looks like a short one.
    const sym = makeTop(diag(1, 0.6, 1), [0, 2, 0]);
    const s0: TopState = { L: turn(conj(about([0, 0, 1], -0.7)), [2, 2, 1]), q: about([0, 0, 1], -0.7) };
    const energy = (s: TopState): number => kinetic(s, sym) + potential(s, sym);
    const E0 = energy(s0);
    const worst = (dt: number, N: number): number => {
      const s = clone(s0);
      let m = 0;
      for (let i = 0; i < N; i++) {
        stepTop(s, sym, dt);
        m = Math.max(m, Math.abs(energy(s) - E0));
      }
      return m;
    };
    const a = worst(0.02, 500);
    const b = worst(0.01, 1000);
    if (b > 64 * 1000 * EPS * E0) expectNear(observedOrder(a, b), 4, 0.25, 'order of the energy error');
    expect(a).toBeLessThan(E0 * 1e-4);
    expect(worst(0.02, 10000)).toBeLessThan(2 * worst(0.02, 1000) + 64 * 10000 * EPS * E0);
  });

  it('n steps forward and n back give the start', () => {
    const N = 500;
    const tau: Vec3 = [0.1, -0.2, 0.15];
    const back = run(run(start, top, 0.02, N, tau), top, -0.02, N, tau);
    // 2N steps of ≤ 64ε on values of size ≤ 30.
    expectVecNear(full(back), full(start), 2 * N * 64 * EPS * 30, 'start');
  });

  it('a constant torque in space makes L in space grow by torque·t', () => {
    const tau: Vec3 = [0.7, -0.4, 1.1];
    for (const dt of [0.01, -0.01, 0.2]) {
      const s = clone(freeStart);
      const L0 = turn(s.q, s.L);
      const N = 1000;
      for (let i = 0; i < N; i++) stepTop(s, free, dt, tau);
      const want = add(L0, tau, N * dt);
      expectVecNear(turn(s.q, s.L), want, 64 * N * EPS * (len(L0) + len(tau) * Math.abs(N * dt)), `dt = ${dt}`);
    }
  });

  // A symmetric top about body y, pivot below the centre of mass; tilt θ from the vertical towards +x.
  const I1 = 1;
  const I3 = 0.5;
  const mgl = 2;
  const spinner = makeTop(diag(I1, I3, I1), [0, mgl, 0]);
  const released = (theta: number, w3: number, Om: number): TopState => {
    const q = about([0, 0, 1], -theta);
    const e: Vec3 = [Math.sin(theta), Math.cos(theta), 0];
    const om = turn(conj(q), add(sc([0, 1, 0], Om), e, w3 - Om * Math.cos(theta)));
    return { L: [I1 * om[0], I3 * om[1], I1 * om[2]], q };
  };

  it('steady precession keeps the tilt and turns at Ω', () => {
    const theta = 0.5;
    const w3 = 20;
    const Om = (I3 * w3 - Math.sqrt((I3 * w3) ** 2 - 4 * I1 * Math.cos(theta) * mgl)) / (2 * I1 * Math.cos(theta));
    const s = released(theta, w3, Om);
    const dt = 0.001;
    for (let k = 1; k <= 5000; k++) {
      stepTop(s, spinner, dt);
      if (k % 500 === 0) {
        const t = k * dt;
        const want: Vec3 = [Math.sin(theta) * Math.cos(Om * t), Math.cos(theta), -Math.sin(theta) * Math.sin(Om * t)];
        // |ω| ≈ 20: fourth-order bound (|ω|dt)⁴·|ω|·t.
        expectVecNear(toSpace(s.q, [0, 1, 0]), want, (20 * dt) ** 4 * 20 * t + 64 * k * EPS, `axis at t = ${t}`);
        expectNear(omega(s, spinner)[1], w3, w3 * (20 * dt) ** 4 * 20 * t + 64 * k * EPS * w3, 'spin');
      }
    }
  });

  it('a fast top precesses near m·g·l/(I3·ω3)', () => {
    const w3 = 60;
    const s = released(Math.PI / 2, w3, 0);
    const dt = 0.001;
    const N = 10000;
    const Om = mgl / (I3 * w3);
    const small = (mgl * I1) / (I3 * w3) ** 2;
    let angle = 0;
    let last = 0;
    let dip = 0;
    for (let k = 0; k < N; k++) {
      stepTop(s, spinner, dt);
      const e = toSpace(s.q, [0, 1, 0]);
      const phi = Math.atan2(-e[2], e[0]);
      angle += Math.atan2(Math.sin(phi - last), Math.cos(phi - last));
      last = phi;
      dip = Math.max(dip, Math.abs(e[1]));
    }
    // Nutation makes φ = Ω(t − sin(ν·t)/ν) with ν = I3·ω3/I1, so the mean is off by ≤ Ω/(ν·T); the fast-top limit itself by a few `small`.
    expectNear(angle / (N * dt), Om, Om * (I1 / (I3 * w3 * N * dt) + 4 * small), 'mean rate');
    // It nods by 2·small (energy and L·ŷ), a little.
    expect(dip).toBeGreaterThan(1.5 * small);
    expect(dip).toBeLessThan(2.2 * small);
  });
});
