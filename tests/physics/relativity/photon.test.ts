import { describe, expect, it, vi } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { restBeta, seenDirection, seenMap, traceSight } from '../../../src/physics/relativity/photon';
import { deflection } from '../../../src/physics/relativity/schwarzschild';
import { EPS, expectNear, expectRel, expectVecNear, mulberry32, randomUnitVector, uniform } from '../helpers';

const BC = 3 * Math.sqrt(3);

/** Counts the steps of the paths, so that one without an end breaks off with an error instead of stopping the test run. */
const steps = vi.hoisted(() => ({ left: Infinity }));
vi.mock('../../../src/physics/core/ode', async (original) => {
  const ode = await original<typeof import('../../../src/physics/core/ode')>();
  const dopri5Step: typeof ode.dopri5Step = (...a) => {
    if (--steps.left < 0) throw new Error('the path does not come to an end');
    ode.dopri5Step(...a);
  };
  return { ...ode, dopri5Step };
});
function limited<T>(most: number, f: () => T): T {
  steps.left = most;
  try {
    return f();
  } finally {
    steps.left = Infinity;
  }
}

// ---------------------------------------------------------------- independent reference functions

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const unit = (a: Vec3): Vec3 => mul(a, 1 / len(a));
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Velocity of the way back at the eye: dx/dλ = n − V(x). */
const startVelocity = (x: Vec3, n: Vec3): Vec3 => add(n, x, Math.sqrt(2 / len(x)) / len(x));
const energy = (x: Vec3, n: Vec3): number => 1 + (Math.sqrt(2 / len(x)) * dot(n, x)) / len(x);
/** h/E. */
const impact = (x: Vec3, n: Vec3): number => len(cross(x, n)) / energy(x, n);

/**
 * Fate of the way back from the turning points of (dr/dλ)² = E² − (1 − 2/r)h²/r², a closed criterion:
 * r cannot turn inside the horizon, and a ray turns outside only at r³/(r − 2) = h²/E².
 */
function expectedFate(x: Vec3, n: Vec3): 'sky' | 'hole' {
  const r = len(x);
  if (energy(x, n) <= 0) return 'hole';
  const outward = dot(x, startVelocity(x, n)) > 0;
  const under = impact(x, n) < BC;
  if (r < 2) return under ? 'sky' : 'hole';
  if (outward) return r >= 3 || under ? 'sky' : 'hole';
  return r > 3 && !under ? 'sky' : 'hole';
}

type State = [Vec3, Vec3];
/** RK4 for x'' = −3h²x/r⁵. */
function rk4([x, v]: State, h2: number, d: number): State {
  const acc = (p: Vec3): Vec3 => {
    const r2 = dot(p, p);
    return mul(p, (-3 * h2) / (r2 * r2 * Math.sqrt(r2)));
  };
  const a1 = acc(x);
  const v2 = add(v, a1, d / 2);
  const a2 = acc(add(x, v, d / 2));
  const v3 = add(v, a2, d / 2);
  const a3 = acc(add(x, v2, d / 2));
  const v4 = add(v, a3, d);
  const a4 = acc(add(x, v3, d));
  return [
    add(x, add(add(v, v4), add(v2, v3), 2), d / 6),
    add(v, add(add(a1, a4), add(a2, a3), 2), d / 6),
  ];
}

/** Each step turns or stretches the path by about 0.004: global error about 1e-11. */
const stepSize = ([x, v]: State): number => (0.004 * len(x)) / len(v);

interface Ref { fate: 'sky' | 'hole'; sky: Vec3 | null; crossings: Vec3[] }
function reference(x: Vec3, n: Vec3, plane?: Vec3): Ref {
  let s: State = [x, startVelocity(x, n)];
  const h = cross(s[0], s[1]);
  const h2 = dot(h, h);
  const crossings: Vec3[] = [];
  if (energy(x, n) <= 0) return { fate: 'hole', sky: null, crossings };
  for (let i = 0; i < 200000; i++) {
    const d = stepSize(s);
    const next = rk4(s, h2, d);
    if (plane && dot(plane, s[0]) * dot(plane, next[0]) < 0) {
      let lo = 0, hi = d;
      const side = Math.sign(dot(plane, s[0]));
      for (let j = 0; j < 50; j++) {
        const m = (lo + hi) / 2;
        if (Math.sign(dot(plane, rk4(s, h2, m)[0])) === side) lo = m;
        else hi = m;
      }
      const c = rk4(s, h2, lo)[0];
      if (len(c) > 2 && crossings.length < 4) crossings.push(c);
    }
    s = next;
    const r = len(s[0]);
    const radial = dot(s[0], s[1]);
    if (r < 2 && radial < 0) return { fate: 'hole', sky: null, crossings };
    // Beyond 1e4 the direction still turns by 3b³/(4R⁴) < 1e-12.
    if (r > 1e4 && radial > 0) return { fate: 'sky', sky: unit(s[1]), crossings };
  }
  return { fate: 'hole', sky: null, crossings };
}

/** Direction n seen by an observer moving with beta, from the direction in the frame they move in. */
function aberration(n: Vec3, beta: Vec3): Vec3 {
  const b2 = dot(beta, beta);
  if (b2 === 0) return n;
  const gamma = 1 / Math.sqrt(1 - b2);
  const along = dot(n, beta) / b2;
  const perp = add(n, beta, -along);
  return mul(add(mul(perp, 1 / gamma), beta, along + 1), 1 / (1 + dot(n, beta)));
}

/** An orthonormal pair: e1 along x, e2 at right angles. */
function frame(rand: () => number): [Vec3, Vec3] {
  const e1 = randomUnitVector(rand);
  const w = randomUnitVector(rand);
  return [e1, unit(add(w, e1, -dot(w, e1)))];
}

/**
 * 1/r of the way back from an eye at x = r·e1 at the polar angle `angle` towards e2, for the direction at
 * θ from e1 in the rain's frame. 0 if it escapes first, 0.5 if it falls through the horizon first.
 */
function inverseRadiusAt(r: number, theta: number, angle: number): number {
  const x: Vec3 = [r, 0, 0];
  const n: Vec3 = [Math.cos(theta), Math.sin(theta), 0];
  let s: State = [x, startVelocity(x, n)];
  const h = cross(s[0], s[1]);
  const h2 = dot(h, h);
  const polar = (p: Vec3): number => Math.atan2(p[1], p[0]);
  let phi = 0;
  for (let i = 0; i < 100000; i++) {
    const d = stepSize(s);
    const next = rk4(s, h2, d);
    let turn = polar(next[0]) - polar(s[0]);
    if (turn < -Math.PI) turn += 2 * Math.PI;
    if (phi + turn >= angle) {
      const t = (angle - phi) / turn;
      // Linear in the angle over one step: error about (0.004)².r, then sharpened by one partial RK4 step.
      return 1 / len(rk4(s, h2, t * d)[0]);
    }
    phi += turn;
    s = next;
    const rr = len(s[0]);
    if (rr < 2 && dot(s[0], s[1]) < 0) return 0.5;
    if (rr > 1e4 && dot(s[0], s[1]) > 0) return 0;
  }
  return 0.5;
}

// ---------------------------------------------------------------- tests

describe('traceSight: constants of the light', () => {
  it('gives E and L, leaves its arguments alone, and sky is a unit vector', () => {
    const rand = mulberry32(1);
    for (let i = 0; i < 40; i++) {
      const x = mul(randomUnitVector(rand), uniform(rand, 0.5, 20));
      const n = randomUnitVector(rand);
      const plane = randomUnitVector(rand);
      const copy = [[...x], [...n], [...plane]];
      const s = traceSight(x, n, plane);
      expect([x, n, plane]).toEqual(copy);
      // A few roundings of numbers of size 1 + √(2/r) ≤ 3 and |x| ≤ 20.
      expectNear(s.E, energy(x, n), 32 * EPS, 'E');
      expectVecNear(s.L, mul(cross(x, n), -1), 64 * EPS * len(x), 'L');
      if (s.fate === 'sky') expectNear(len(s.sky as Vec3), 1, 1e-12, '|sky|');
      else expect(s.sky).toBeNull();
    }
  });

  it("restBeta is √(2/r) outwards and refuses r ≤ 2", () => {
    const x: Vec3 = [1, -2, 2]; // r = 3
    expectVecNear(restBeta(x), mul(x, Math.sqrt(2 / 3) / 3), 8 * EPS, 'β');
    expect(() => restBeta([2, 0, 0])).toThrow(RangeError);
    expect(() => restBeta([0, 1, 0])).toThrow(RangeError);
  });
});

describe('traceSight: paths', () => {
  it('agrees with an independent integration of x″ = −3h²x/r⁵', () => {
    const rand = mulberry32(2);
    let skies = 0;
    let holes = 0;
    for (let i = 0; i < 200; i++) {
      const r = [0.7, 1.6, 2.05, 2.2, 3.5, 7][i % 6];
      const x = mul(randomUnitVector(rand), r);
      const n = randomUnitVector(rand);
      // Within 2 % of the critical impact the direction is too sensitive for a fixed tolerance.
      if (energy(x, n) < 0.05 || Math.abs(impact(x, n) / BC - 1) < 0.02) continue;
      const ref = reference(x, n);
      expect(ref.fate, 'the two references agree').toBe(expectedFate(x, n));
      const s = traceSight(x, n);
      expect(s.fate, `fate r=${r} b=${impact(x, n)}`).toBe(ref.fate);
      if (ref.fate === 'sky') {
        skies++;
        // 1e-10 per radian × at most 3 turns × amplification ≤ 1/0.02 = 50 is 1e-7.
        expectVecNear(s.sky as Vec3, ref.sky as Vec3, 1e-7, 'sky');
      } else holes++;
    }
    expect(skies).toBeGreaterThan(30);
    expect(holes).toBeGreaterThan(5);
  });

  it('bends by deflection(b) for an eye far away', () => {
    const R = 1e4;
    const x: Vec3 = [-R, 0, 0];
    for (const b of [5.5, 6, 10, 50, 1000]) {
      // h/E = R·sin ψ/(1 − √(2/R)·cos ψ) = b, solved by iteration (contraction √(2/R)·sin ψ).
      let psi = 0;
      for (let k = 0; k < 8; k++) psi = Math.asin((b * (1 - Math.sqrt(2 / R) * Math.cos(psi))) / R);
      const n: Vec3 = [Math.cos(psi), Math.sin(psi), 0];
      expectRel(impact(x, n), b, 1e-12, 'set-up');
      const s = traceSight(x, n);
      expect(s.fate).toBe('sky');
      const e1 = unit(startVelocity(x, n));
      const e2 = unit(add(x, e1, -dot(x, e1)));
      const a = deflection(b);
      // 1e-10 × amplification 1/(5.5/b_c − 1) = 17 × a few radians ≈ 1e-8; the eye's finite distance leaves 3b³/(4R⁴) ≤ 1e-7 at b = 1000.
      const tol = 2e-8 + (3 * b ** 3) / (4 * R ** 4);
      expectVecNear(s.sky as Vec3, add(mul(e1, Math.cos(a)), e2, -Math.sin(a)), tol, `b = ${b}`);
    }
  });

  it('is a straight line far from the hole', () => {
    const rand = mulberry32(3);
    const R = 1e7;
    for (let i = 0; i < 20; i++) {
      const x = mul(randomUnitVector(rand), R);
      let n = randomUnitVector(rand);
      if (dot(n, x) < 0) n = mul(n, -1); // looking away from the hole
      const s = traceSight(x, n);
      expect(s.fate).toBe('sky');
      // Total bending along the outgoing half is at most 2/(distance of closest point) ≤ 4/R.
      expectVecNear(s.sky as Vec3, unit(startVelocity(x, n)), 4 / R + 1e-10, 'sky');
    }
  });

  it('shows nothing where E ≤ 0', () => {
    for (const r of [0.3, 1, 1.9, 2]) {
      const s = traceSight([0, r, 0], [0, -1, 0]); // E = 1 − √(2/r) ≤ 0
      expect(s.E).toBeLessThanOrEqual(0);
      expect(s.fate).toBe('hole');
      expect(s.sky).toBeNull();
    }
  });
});

describe('the shadow', () => {
  it('has sin α = 3√3·√(1 − 2/r)/r for an observer at rest, more than half the sky inside r = 3', () => {
    const rand = mulberry32(4);
    for (const r of [2.05, 2.5, 3, 4, 6, 20]) {
      const [out, side] = frame(rand);
      const x = mul(out, r);
      const beta = mul(out, Math.sqrt(2 / r));
      const a = Math.asin(Math.min(1, (BC * Math.sqrt(1 - 2 / r)) / r));
      const edge = r >= 3 ? a : Math.PI - a; // half-angle about the direction to the hole
      // At r = 3 both sides have b < b_c and differ only in going in or out: a wider margin keeps the winding short.
      const margin = r === 3 ? 1e-3 : 1e-4;
      for (const [psi, fate] of [[edge - margin, 'hole'], [edge + margin, 'sky']] as const) {
        const rest = add(mul(out, -Math.cos(psi)), side, Math.sin(psi));
        const n = aberration(rest, mul(beta, -1)); // rest frame → rain frame
        expect(traceSight(x, n).fate, `r = ${r}, ψ = ${psi}`).toBe(fate);
      }
    }
  });

  it('leaves an eye inside the horizon part of the sky', () => {
    const rand = mulberry32(5);
    for (const r of [0.5, 1.2, 1.9]) {
      let skies = 0;
      let tried = 0;
      for (let i = 0; i < 80; i++) {
        const x = mul(randomUnitVector(rand), r);
        const n = randomUnitVector(rand);
        if (Math.abs(energy(x, n)) < 0.02 || Math.abs(impact(x, n) / BC - 1) < 0.02) continue;
        tried++;
        const s = traceSight(x, n);
        expect(s.fate, `r = ${r}`).toBe(expectedFate(x, n));
        if (s.fate === 'sky') skies++;
      }
      expect(skies).toBeGreaterThan(5);
      expect(skies).toBeLessThan(tried);
    }
  });

  it('comes to an end from inside the horizon, also where the light has next to no energy', () => {
    // Light with E ≈ 0 leaves the horizon by 2/b² in u and is back after an angle of 8/b: less than one step of the path. It belongs to the hole, as b = h/E is far above 3√3.
    // The step control allows an error of tol·h·|u′| in u′, so 1/b² = u′² + u² − 2u³ drifts by 2·tol·∫u′² dφ ≤ 1.2·tol·u₀^2.5 on the way out from u₀ and by less than tol from
    // there on. Within three times that of the edge 1/27 the fate is open, but the path has to end there too. The longest one here takes 866 steps, refused ones included.
    for (const tol of [1e-4, 1e-7, 1e-10]) for (const r of [1.999, 1.9, 1.5, 1, 0.5, 0.1, 0.02]) for (let e = -14; e <= 0; e += 0.05) {
      const c = (10 ** e - 1) / Math.sqrt(2 / r); // E = 1 + V·c
      const x: Vec3 = [r, 0, 0];
      const n: Vec3 = [c, 0, Math.sqrt(1 - c * c)];
      const name = `tol = ${tol}, r = ${r}, E = 1e${e.toFixed(2)}`;
      const { fate } = limited(20_000, () => traceSight(x, n, [0, 1, 0], tol));
      if (Math.abs(impact(x, n) ** -2 - 1 / 27) > 3.6 * tol * (1 + r ** -2.5)) expect(fate, name).toBe(expectedFate(x, n));
    }
  });

  it('comes to an end even if asked for more digits than there are', () => {
    // 1e-30 cannot be reached, so every step shrinks to the shortest there is, 1e-14: without a limit on their number that takes 1e15 steps.
    limited(1e6, () => traceSight([10, 0, 0], unit([-0.5, 0, 1]), undefined, 1e-30));
  });

  it('is continuous across the horizon for a rain observer', () => {
    for (const deg of [0, 30, 70, 100, 120, 160, 175]) {
      const t = (deg * Math.PI) / 180;
      const n: Vec3 = [Math.cos(t), 0, Math.sin(t)];
      const mid = traceSight([2, 0, 0], n);
      // b = 2·tan(θ/2) at r = 2: sky up to 137.9°.
      expect(mid.fate, `${deg}°`).toBe(2 * Math.tan(t / 2) < BC ? 'sky' : 'hole');
      for (const r of [2 - 1e-9, 2 + 1e-9]) {
        const s = traceSight([r, 0, 0], n);
        expect(s.fate, `${deg}° at ${r}`).toBe(mid.fate);
        // The true change is O(1e-9); the integration adds 1e-10 × amplification.
        if (mid.sky) expectVecNear(s.sky as Vec3, mid.sky, 1e-7, 'sky');
      }
    }
  });
});

describe('crossings of the disk plane', () => {
  /** A way back from r = 30 towards the hole with impact b, seen against a tilted plane. */
  function ray(b: number): { x: Vec3; n: Vec3 } {
    const R = 30;
    const x: Vec3 = [-R, 0, 0];
    let psi = 0;
    for (let k = 0; k < 30; k++) psi = Math.asin((b * (1 - Math.sqrt(2 / R) * Math.cos(psi))) / R);
    return { x, n: [Math.cos(psi), Math.sin(psi), 0] };
  }
  const plane: Vec3 = [0.6, 0.64, 0.48];

  /**
   * `angle` is the error of the way back's direction. It moves a crossing by angle·r/sin(incidence), and far out, where the
   * path is nearly radial, sin(incidence) can be as small as about 1/r.
   */
  function check(x: Vec3, n: Vec3, normal: Vec3, angle: number): number {
    const ref = reference(x, n, normal);
    const s = traceSight(x, n, normal);
    expect(s.crossings.length, 'number of crossings').toBe(ref.crossings.length);
    s.crossings.forEach((c, i) => {
      // In the plane: the root is located to the accuracy of the step's interpolation.
      expectNear(dot(unit(normal), c), 0, 1e-7 * len(c), 'in the plane');
      expect(len(c)).toBeGreaterThan(2);
      expectVecNear(c, ref.crossings[i], angle * Math.max(30, dot(c, c)), `crossing ${i} (nearest first)`);
    });
    return ref.crossings.length;
  }

  it('lists them in order for ordinary and winding rays', () => {
    let most = 0;
    // Angle error: 1e-10 per radian × amplification 1/(b/b_c − 1) ≤ 1000 = 1e-7.
    for (const b of [6, 9, 15, BC * 1.01, BC * 1.001, 4, 2]) {
      const { x, n } = ray(b);
      most = Math.max(most, check(x, n, plane, 1e-7));
      check(x, n, [0, 2, 0.5], 1e-7); // a normal need not be a unit vector
    }
    expect(most).toBeGreaterThanOrEqual(2);
  });

  it('lists at most four', () => {
    const { x, n } = ray(BC * (1 + 1e-6));
    // The way back turns by about 17 rad: five or six crossings exist. Angle error at worst 1e-10 × amplification 1e6 = 1e-4.
    expect(check(x, n, [0, 1, 0.1], 1e-4)).toBe(4);
  });

  it('lists none inside the horizon', () => {
    // From r = 1: whatever the way back crosses inside the horizon is not listed.
    const x: Vec3 = [1, 0.05, 0];
    const n: Vec3 = unit([-0.5, 0.8, 0.2]);
    // Not near the critical impact: angle error about 1e-8.
    check(x, n, [0, 1, -0.06], 1e-8);
    check(x, n, [1, 0, 0], 1e-8);
    // Straight out at a slant from r = 1: the plane at polar angle 0.2 is crossed while still inside r = 2.
    expect(check([1, 0, 0], [0, 1, 0], [-Math.sin(0.2), Math.cos(0.2), 0], 1e-8)).toBe(0);
  });
});

describe('seenDirection', () => {
  const TOL = 1e-3; // the stated error

  it('returns a direction whose way back passes through the point', () => {
    const rand = mulberry32(6);
    for (const r of [1, 2.5, 6, 30]) {
      const m = seenMap(r);
      expect(m.r).toBe(r);
      for (const rp of [2.05, 2.6, 6, 100]) {
        for (const angle of [0.3, 1.5, 2.6, 0.98 * Math.PI]) {
          const [e1, e2] = frame(rand);
          const x = mul(e1, r);
          const p = add(mul(e1, rp * Math.cos(angle)), e2, rp * Math.sin(angle));
          const what = `r = ${r}, |p| = ${rp}, angle = ${angle}`;
          const n = seenDirection(m, x, p);
          expect(n, what).not.toBeNull();
          const v = n as Vec3;
          expectNear(len(v), 1, 1e-9, `${what}: unit`);
          expectNear(dot(v, cross(e1, e2)), 0, TOL, `${what}: in the plane of x and p`);
          const theta = Math.atan2(dot(v, e2), dot(v, e1));
          expect(theta, `${what}: the shortest way round`).toBeGreaterThan(0);
          // The true direction lies within TOL: the reference passes on either side of p (or through it).
          const lo = inverseRadiusAt(r, theta - TOL, angle) - 1 / rp;
          const hi = inverseRadiusAt(r, theta + TOL, angle) - 1 / rp;
          expect(lo * hi, `${what}: miss ${lo}, ${hi} at θ = ${theta}`).toBeLessThanOrEqual(0);
        }
      }
    }
  });

  it('looks radially at points on the same radius line', () => {
    const rand = mulberry32(7);
    for (const [r, rp] of [[1, 10], [6, 3], [6, 50], [30, 2.05]]) {
      const e = randomUnitVector(rand);
      const n = seenDirection(seenMap(r), mul(e, r), mul(e, rp)) as Vec3;
      expectVecNear(n, mul(e, rp > r ? 1 : -1), TOL, `r = ${r}, |p| = ${rp}`);
    }
  });

  it('is null for a point inside the horizon seen from outside', () => {
    for (const r of [2.5, 10]) {
      const m = seenMap(r);
      for (const p of [[1.5, 0, 0], [0, 1, 0], [-0.5, 0.5, 0], [0, 2, 0]] as Vec3[]) {
        expect(seenDirection(m, [r, 0, 0], p), `r = ${r}, p = ${p}`).toBeNull();
      }
    }
  });
});
