import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import {
  CENTRE,
  advanceBody,
  bodyEnergy,
  bodyMomentum,
  hoverThrust,
  launch,
  velocityAtRest,
  type FallingBody,
} from '../../../src/physics/relativity/fall';
import { periapsisAdvance, rainTime } from '../../../src/physics/relativity/schwarzschild';
import { EPS, expectNear, expectRel, expectVecNear, mulberry32, randomUnitVector, uniform } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const gammaP = (p: Vec3): number => Math.sqrt(1 + dot(p, p));
const body = (x: Vec3, p: Vec3): FallingBody => ({ x: [...x], p: [...p], T: 0, tau: 0 });
const copy = (b: FallingBody): FallingBody => ({ x: [...b.x], p: [...b.p], T: b.T, tau: b.tau });
/** dr/dτ = x̂·p − γ·√(2/r). */
const radialRate = (b: FallingBody): number => dot(b.x, b.p) / len(b.x) - gammaP(b.p) * Math.sqrt(2 / len(b.x));

/** A circular orbit of radius r in the plane (e1, e2): speed 1/√(r − 2) as measured at rest. */
const circular = (r: number, e1: Vec3 = [1, 0, 0], e2: Vec3 = [0, 1, 0]): FallingBody =>
  launch(mul(e1, r), mul(e2, 1 / Math.sqrt(r - 2)));

/** Its exact position at T: angular rate r^(−3/2) in T as in Schwarzschild time. */
const onCircle = (r: number, T: number): Vec3 => [r * Math.cos(T * r ** -1.5), r * Math.sin(T * r ** -1.5), 0];

/** The contract's equations with thrust, RK4 with fixed steps; returns [x, p, tau]. */
function reference(x: Vec3, p: Vec3, a: Vec3, T: number, steps: number): [Vec3, Vec3, number] {
  const f = (s: number[]): number[] => {
    const q: Vec3 = [s[0], s[1], s[2]];
    const k: Vec3 = [s[3], s[4], s[5]];
    const r = len(q);
    const g = gammaP(k);
    const xh = mul(q, 1 / r);
    const dx = add(mul(k, 1 / g), xh, -Math.sqrt(2 / r));
    const grav = mul(add(k, xh, -1.5 * dot(k, xh)), Math.SQRT2 * r ** -1.5);
    const push = mul(add(a, k, dot(k, a) / (g + 1)), 1 / g);
    return [...dx, ...add(grav, push), 1 / g];
  };
  let s = [...x, ...p, 0];
  const h = T / steps;
  const plus = (u: number[], v: number[], c: number): number[] => u.map((q, i) => q + c * v[i]);
  for (let i = 0; i < steps; i++) {
    const k1 = f(s);
    const k2 = f(plus(s, k1, h / 2));
    const k3 = f(plus(s, k2, h / 2));
    const k4 = f(plus(s, k3, h));
    s = s.map((q, j) => q + (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
  }
  return [[s[0], s[1], s[2]], [s[3], s[4], s[5]], s[6]];
}

// ---------------------------------------------------------------- tests

describe('launch and velocityAtRest', () => {
  it('round-trips and gives the energy and momentum a resting observer implies', () => {
    const rand = mulberry32(11);
    for (let i = 0; i < 40; i++) {
      const r = uniform(rand, 2.2, 30);
      const x = mul(randomUnitVector(rand), r);
      const v = mul(randomUnitVector(rand), uniform(rand, 0, 0.95));
      const keep = [[...x], [...v]];
      const b = launch(x, v);
      expect([x, v]).toEqual(keep);
      expect([b.T, b.tau]).toEqual([0, 0]);
      expectVecNear(b.x, x, 0, 'x');
      // Two boosts, each with γ ≤ 4 and 1/(1 − vβ) ≤ 20: a few hundred ulp.
      expectVecNear(velocityAtRest(b) as Vec3, v, 1e-12, 'v');
      const g = 1 / Math.sqrt(1 - dot(v, v));
      // H = γ_v·√(1 − 2/r); x × p = x × γ_v·v (a radial boost leaves the sideways momentum).
      expectNear(bodyEnergy(b), g * Math.sqrt(1 - 2 / r), 1e-11, 'H');
      expectVecNear(bodyMomentum(b), mul(cross(x, v), g), 1e-11 * r, 'L');
      expectVecNear(bodyMomentum(b), cross(b.x, b.p), 16 * EPS * r * gammaP(b.p), 'x × p');
      expectNear(bodyEnergy(b), gammaP(b.p) - (Math.sqrt(2 / r) * dot(b.p, x)) / r, 16 * EPS * gammaP(b.p), 'γ + p·V');
    }
  });

  it('the rain has p = 0, and escape velocity gives H = 1', () => {
    for (const r of [2.5, 8, 100]) {
      const x: Vec3 = [0, r, 0];
      const rain = launch(x, [0, -Math.sqrt(2 / r), 0]);
      expectVecNear(rain.p, [0, 0, 0], 1e-13, 'rain');
      for (const dir of [[0, 1, 0], [1, 0, 0], [0.6, 0, 0.8]] as Vec3[]) {
        // γ·√(1 − 2/r) = 1 exactly; a few roundings.
        expectNear(bodyEnergy(launch(x, mul(dir, Math.sqrt(2 / r)))), 1, 1e-13, 'H');
      }
    }
  });

  it('refuses the horizon and light speed', () => {
    expect(() => launch([2, 0, 0], [0, 0, 0])).toThrow(RangeError);
    expect(() => launch([1, 0, 0], [0, 0, 0])).toThrow(RangeError);
    expect(() => launch([5, 0, 0], [0, 1, 0])).toThrow(RangeError);
    expect(() => launch([5, 0, 0], [0.8, 0.8, 0])).toThrow(RangeError);
    expect(velocityAtRest(body([2, 0, 0], [0, 0, 0]))).toBeNull();
    expect(velocityAtRest(body([0, 1, 0], [0, 0, 0]))).toBeNull();
    expect(() => hoverThrust([2, 0, 0])).toThrow(RangeError);
    expect(() => hoverThrust([0, 0, 1])).toThrow(RangeError);
  });
});

describe('free fall', () => {
  it('conserves energy and angular momentum through the horizon', () => {
    const b = launch([8, 0, 0], [-0.2, 0.15, 0.05]);
    const H = bodyEnergy(b);
    const L = bodyMomentum(b);
    let inside = false;
    let end = 'moving';
    for (let i = 0; i < 4000 && end === 'moving'; i++) {
      end = advanceBody(b, 0.05);
      if (len(b.x) < 2) inside = true;
      // 1e-10 per step × about 1000 steps = 1e-7, relative to γ (H = γ + p·V cancels where γ is large).
      expectNear(bodyEnergy(b), H, 1e-7 * gammaP(b.p), `H at r = ${len(b.x)}`);
      expectVecNear(bodyMomentum(b), L, 1e-7 * Math.max(len(L), len(b.x) * len(b.p)), 'L');
    }
    expect(inside).toBe(true);
    expect(end).toBe('centre');
  });

  it('a rain body follows rainTime, and its own time is T', () => {
    const b = body([0, 0, 10], [0, 0, 0]);
    for (const r of [6, 2, 1, 0.1]) {
      expect(advanceBody(b, rainTime(10, r) - b.T)).toBe('moving');
      // 1e-10 per step × a few hundred steps, times the sensitivity |dr/dT|·T/r ≤ 1e3 at r = 0.1.
      expectVecNear(b.x, [0, 0, r], 2e-6 * r, `x at r = ${r}`);
      expectVecNear(b.p, [0, 0, 0], 0, 'p');
      expectRel(b.tau, b.T, 1e-10, 'tau = T');
      expectRel(b.T, rainTime(10, r), 1e-12, 'T adds up');
    }
  });

  it('stops at the centre and stays there', () => {
    expect(CENTRE).toBe(0.02);
    const b = body([4, 0, 0], [0, 0, 0]);
    expect(advanceBody(b, 100)).toBe('centre');
    expectRel(len(b.x), CENTRE, 1e-6, 'radius');
    // 1e-10 per step × a few hundred steps.
    expectRel(b.T, rainTime(4, CENTRE), 1e-7, 'T of arrival');
    expectRel(b.tau, rainTime(4, CENTRE), 1e-7, 'tau of arrival');
    const then = copy(b);
    expect(advanceBody(b, 5)).toBe('centre');
    expect(b).toEqual(then);
  });

  it('from rest at the horizon (E = 0) is the cycloid and takes π of own time', () => {
    // E = 0 needs p outwards with p² = r/(2 − r). Exactly r = 2 is a limit, so start a little inside.
    for (const r0 of [1.5, 2 - 1e-6]) {
      const eta = (r: number) => Math.acos(r - 1);
      const tau = (r: number) => eta(r) + Math.sin(eta(r)) - (eta(r0) + Math.sin(eta(r0)));
      const b = body([0, r0, 0], [0, Math.sqrt(r0 / (2 - r0)), 0]);
      expectNear(bodyEnergy(b), 0, 16 * EPS * gammaP(b.p), 'E = 0');
      let end = 'moving';
      let checked = 0;
      for (let i = 0; i < 20000 && end === 'moving'; i++) {
        end = advanceBody(b, 0.02);
        const r = len(b.x);
        if (end === 'moving' && i % 10 === 0) {
          // τ(r) from r = 1 + cos η, τ = η + sin η. Error 1e-10 × γ ≤ 1414 × some hundred steps < 1e-5.
          expectNear(b.tau, tau(r), 1e-5, `tau at r = ${r}`);
          checked++;
        }
      }
      expect(end).toBe('centre');
      expect(checked).toBeGreaterThan(3);
      expectNear(b.tau, tau(CENTRE), 1e-5, 'arrival');
      // From the horizon to r = 0 it is π; what is left: the start (2η₀) and the last bit below CENTRE.
      if (r0 > 1.9) expectNear(b.tau, Math.PI, 2 * eta(r0) + (Math.PI - eta(CENTRE) - Math.sin(eta(CENTRE))) + 1e-5, 'π');
    }
  });

  it('escaping radially at escape velocity, r^(3/2) grows evenly in own time', () => {
    const r0 = 4;
    const b = launch([r0, 0, 0], [Math.sqrt(2 / r0), 0, 0]);
    for (const T of [10, 40]) {
      advanceBody(b, T - b.T);
      // dr/dτ = √(2/r) for E = 1: r^{3/2} = r₀^{3/2} + (3/√2)τ. 1e-10 × hundreds of steps.
      expectRel(len(b.x) ** 1.5, r0 ** 1.5 + (3 / Math.SQRT2) * b.tau, 1e-7, 'r(τ)');
      expectNear(bodyEnergy(b), 1, 1e-8, 'H');
    }
  });
});

describe('orbits', () => {
  it('circular orbits stay circular with the right period, own time and energy', () => {
    for (const r of [7, 10, 40]) {
      const b = circular(r);
      const E = (1 - 2 / r) / Math.sqrt(1 - 3 / r);
      expectRel(bodyEnergy(b), E, 1e-13, 'E');
      expectRel(len(bodyMomentum(b)), Math.sqrt(r) / Math.sqrt(1 - 3 / r), 1e-13, 'h');
      const period = 2 * Math.PI * r ** 1.5;
      for (let k = 1; k <= 12; k++) {
        const dT = period / 4;
        advanceBody(b, dT);
        // 1e-10 per step × about 1000 steps in 3 orbits, phase error growing with time: 1e-6·r.
        expectVecNear(b.x, onCircle(r, (k * period) / 4), 1e-6 * r, `r = ${r}, quarter ${k}`);
      }
      expectRel(b.T, 3 * period, 1e-12, 'T');
      expectRel(b.tau, 3 * period * Math.sqrt(1 - 3 / r), 1e-7, 'own time');
      expectRel(bodyEnergy(b), E, 1e-7, 'E kept');
    }
  });

  it('are stable outside r = 6 and unstable inside', () => {
    const kicked = (r: number): FallingBody => launch([r, 0, 0], [-1e-4, 1 / Math.sqrt(r - 2), 0]);
    const out = kicked(6.5);
    for (let i = 0; i < 100; i++) {
      advanceBody(out, 30);
      // Small oscillation of amplitude ≈ δv/κ = 1e-4/0.017 ≈ 0.006.
      expectNear(len(out.x), 6.5, 0.03, 'r');
    }
    const inner = kicked(5.5); // the kick grows as e^(0.023 T)
    let r = 5.5;
    for (let i = 0; i < 100 && r > 3; i++) {
      advanceBody(inner, 30);
      r = len(inner.x);
    }
    expect(r).toBeLessThan(3);
  });

  it('an eccentric orbit precesses by periapsisAdvance', () => {
    const rMin = 10, rMax = 20;
    const u1 = 1 / rMax, u2 = 1 / rMin;
    const h = 1 / Math.sqrt(u1 * u2 + (u1 + u2) * (0.5 - u1 - u2));
    const w = h / rMin; // sideways celerity at the closest point
    const b = launch([rMin, 0, 0], [0, w / Math.sqrt(1 + w * w), 0]);
    let phi = 0;
    let last = 0;
    let far = rMin;
    let found = false;
    for (let i = 0; i < 4000 && !found; i++) {
      const before = copy(b);
      advanceBody(b, 1);
      const angle = Math.atan2(b.x[1], b.x[0]);
      far = Math.max(far, len(b.x));
      if (i > 20 && radialRate(before) < 0 && radialRate(b) >= 0) {
        let lo = 0, hi = 1;
        for (let j = 0; j < 40; j++) {
          const m = copy(before);
          advanceBody(m, (lo + hi) / 2);
          if (radialRate(m) < 0) lo = (lo + hi) / 2;
          else hi = (lo + hi) / 2;
        }
        const m = copy(before);
        advanceBody(m, lo);
        phi += ((Math.atan2(m.x[1], m.x[0]) - last + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
        expectRel(len(m.x), rMin, 1e-6, 'closest point');
        found = true;
      } else {
        phi += ((angle - last + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
        last = angle;
      }
    }
    expect(found).toBe(true);
    // Sampled once per unit of T near the far point, where r changes by less than 1e-3.
    expectNear(far, rMax, 1e-3, 'farthest point');
    // 1e-10 per step × about 1000 steps = 1e-7 of the orbit's shape, angle to 1e-6.
    expectNear(phi - 2 * Math.PI, periapsisAdvance(rMin, rMax), 1e-6, 'advance');
  });

  it('a smaller tol gives a smaller error', () => {
    const r = 8;
    const error = (tol: number): number => {
      const b = circular(r);
      advanceBody(b, 400, undefined, tol);
      return len(add(b.x, onCircle(r, 400), -1));
    };
    const e = [1e-5, 1e-5 / 32, 1e-5 / 1024].map(error);
    expect(e[1]).toBeLessThan(e[0]);
    expect(e[2]).toBeLessThan(e[1]);
    // Global error of a 5(4) pair with error-per-step control goes like tol^(4/5) to tol: 1024 gives 256 to 1024.
    expect(e[0] / e[2]).toBeGreaterThan(30);
    // The default is 1e-10: error ≈ 1e-10 × some hundred steps × r.
    const b = circular(r);
    advanceBody(b, 400);
    expectVecNear(b.x, onCircle(r, 400), 1e-6, 'default');
  });
});

describe('thrust', () => {
  it('hoverThrust is 1/(r²√(1 − 2/r)) outwards and keeps a body in place', () => {
    for (const r of [3, 6, 20]) {
      const e: Vec3 = [2 / 3, -1 / 3, 2 / 3];
      const x = mul(e, r);
      const a = hoverThrust(x);
      expectVecNear(a, mul(e, 1 / (r * r * Math.sqrt(1 - 2 / r))), 1e-14, 'a');
      const keep = [...a];
      const b = launch(x, [0, 0, 0]);
      for (let i = 0; i < 10; i++) advanceBody(b, 3, a);
      expect(a).toEqual(keep);
      // Hovering is unstable, growth e^(κτ) with κ² = 2/r³ + 1/(r⁴(1 − 2/r)): at most e^{9} at r = 3, × 1e-10 × 100 steps = 1e-4.
      const tol = 1e-8 * Math.exp(30 * Math.sqrt(2 / r ** 3 + 1 / (r ** 3 * (r - 2))));
      expectVecNear(b.x, x, tol * r, `r = ${r}`);
      expectVecNear(velocityAtRest(b) as Vec3, [0, 0, 0], tol, 'at rest');
      expectRel(b.tau, 30 * Math.sqrt(1 - 2 / r), tol, 'own time');
    }
  });

  it('far from the hole gives hyperbolic motion', () => {
    // At r = 1e16 the rain moves at 1.4e-8 and gravity is 1e-32.
    const b = body([1e16, 0, 0], [0, 0, 0]);
    const a = 0.3;
    advanceBody(b, 10, [0, a, 0]);
    expectRel(b.p[1], a * 10, 1e-7, 'p = a·T');
    expectRel(b.tau, Math.asinh(a * 10) / a, 1e-7, 'own time');
  });

  it('follows the equations for a thrust across the motion', () => {
    const x: Vec3 = [9, 0, 0];
    const p: Vec3 = [0.1, 0.4, -0.2];
    const a: Vec3 = [0.004, 0.006, -0.005];
    const b = body(x, p);
    advanceBody(b, 20, a);
    expect(len(b.x)).toBeGreaterThan(3);
    const [rx, rp, rtau] = reference(x, p, a, 20, 4000);
    // RK4 with h = 1/160 on a time scale ≥ 10: error far below 1e-10; the solver 1e-10 × some hundred steps.
    expectVecNear(b.x, rx, 1e-6, 'x');
    expectVecNear(b.p, rp, 1e-7, 'p');
    expectNear(b.tau, rtau, 1e-6, 'tau');
  });
});
