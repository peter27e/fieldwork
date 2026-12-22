import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import {
  bend,
  clockRate,
  einsteinAngle,
  gravity,
  nbodyStep,
  potential,
  shiftAt,
  totalAngularMomentum,
  totalEnergy,
  totalMomentum,
  traceLight,
  type Mass,
} from '../../../src/physics/relativity/weakField';
import {
  diff4,
  EPS,
  expectNear,
  expectRel,
  expectVecNear,
  mulberry32,
  observedOrder,
  randomUnitVector,
  simpson,
  uniform,
} from '../helpers';

// ---------------------------------------------------------------- independent reference functions

const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const times = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const unit = (v: Vec3): Vec3 => times(v, 1 / len(v));
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const mass = (x: Vec3, m: number, radius = 0, v: Vec3 = [0, 0, 0]): Mass => ({ x: [...x], v: [...v], m, radius });
const clone = (ms: readonly Mass[]): Mass[] => ms.map((q) => mass(q.x, q.m, q.radius, q.v));

/** Φ of balls of even density. */
function phiRef(p: Vec3, ms: readonly Mass[]): number {
  let s = 0;
  for (const q of ms) {
    const r = len(add(p, q.x, -1));
    s += r >= q.radius ? -q.m / r : (-q.m * (3 * q.radius ** 2 - r * r)) / (2 * q.radius ** 3);
  }
  return s;
}
/** −∇Φ: inverse square outside, proportional to r inside. */
function gRef(p: Vec3, ms: readonly Mass[]): Vec3 {
  let s: Vec3 = [0, 0, 0];
  for (const q of ms) {
    const d = add(p, q.x, -1);
    const r = len(d);
    const k = r >= q.radius ? (r === 0 ? 0 : q.m / r ** 3) : q.m / q.radius ** 3;
    s = add(s, d, -k);
  }
  return s;
}

/** Transverse acceleration −2∇Φ/c² of point masses at distance σ along the straight line. */
function transverse(x: Vec3, n: Vec3, ms: readonly Mass[], c: number, sigma: number): Vec3 {
  const points = ms.map((q) => mass(q.x, q.m, 0));
  const g = gRef(add(x, n, sigma), points);
  return times(add(g, n, -dot(g, n)), 2 / (c * c));
}

/** δ′(∞) = ∫₀^∞ a_⊥ dσ, one mass at a time with σ = s + b·tan φ, which makes the integrand smooth. */
function bendQuad(x: Vec3, n: Vec3, ms: readonly Mass[], c: number): Vec3 {
  let out: Vec3 = [0, 0, 0];
  for (const q of ms) {
    const rel = add(q.x, x, -1);
    const s = dot(rel, n);
    const b = len(add(rel, n, -s));
    const part = [0, 1, 2].map((i) =>
      simpson(
        (f) => (f >= Math.PI / 2 ? 0 : (transverse(x, n, [q], c, s + b * Math.tan(f))[i] * b) / Math.cos(f) ** 2),
        Math.atan(-s / b),
        Math.PI / 2 - 1e-9,
        2000,
      ),
    ) as Vec3;
    out = add(out, part);
  }
  return out;
}

/** δ(D) = ∫₀^D (D − σ)·a_⊥ dσ. */
const shiftQuad = (x: Vec3, n: Vec3, D: number, ms: readonly Mass[], c: number): Vec3 =>
  [0, 1, 2].map((i) => simpson((s) => (D - s) * transverse(x, n, ms, c, s)[i], 0, D, 8000)) as Vec3;

/** RK4 for d²x/dσ² = index·(−2∇Φ/c²), index = 1 − 2Φ/c², with |dx/dσ| = index at the start. */
function lightRef(x: Vec3, n: Vec3, ms: readonly Mass[], c: number, length: number, steps: number): Vec3 {
  const index = (p: Vec3): number => 1 - (2 * phiRef(p, ms)) / (c * c);
  const acc = (p: Vec3): Vec3 => times(gRef(p, ms), (2 * index(p)) / (c * c));
  const h = length / steps;
  let p = x;
  let v = times(n, index(x));
  for (let i = 0; i < steps; i++) {
    const v1 = v, a1 = acc(p);
    const v2 = add(v, a1, h / 2), a2 = acc(add(p, v1, h / 2));
    const v3 = add(v, a2, h / 2), a3 = acc(add(p, v2, h / 2));
    const v4 = add(v, a3, h), a4 = acc(add(p, v3, h));
    p = add(p, add(add(v1, v2, 2), add(v4, v3, 2)), h / 6);
    v = add(v, add(add(a1, a2, 2), add(a4, a3, 2)), h / 6);
  }
  return p;
}

const THREE: Mass[] = [
  mass([0, 0, 0], 4, 0.2, [0, -0.05, 0]),
  mass([5, 0, 0], 1, 0.1, [0, 0.9, 0.1]),
  mass([-1, 20, 1], 0.5, 0.05, [-0.5, 0, 0.02]),
];

const run = (ms: Mass[], dt: number, n: number): Mass[] => {
  for (let i = 0; i < n; i++) nbodyStep(ms, dt);
  return ms;
};
const distanceOf = (a: readonly Mass[], b: readonly Mass[]): number =>
  Math.hypot(...a.flatMap((q, i) => [...add(q.x, b[i].x, -1), ...add(q.v, b[i].v, -1)]));

/** Two bound point masses, eccentricity 0.3, semi-major axis 1, at periapsis; centre of mass at rest. */
function binary(): { masses: Mass[]; period: number } {
  const m1 = 3, m2 = 1, M = m1 + m2, a = 1, e = 0.3;
  const r = a * (1 - e);
  const v = Math.sqrt((M / a) * ((1 + e) / (1 - e)));
  return {
    masses: [mass([(-m2 / M) * r, 0, 0], m1, 0, [0, (-m2 / M) * v, 0]), mass([(m1 / M) * r, 0, 0], m2, 0, [0, (m1 / M) * v, 0])],
    period: 2 * Math.PI * Math.sqrt(a ** 3 / M),
  };
}

// ---------------------------------------------------------------- tests

describe('potential and gravity', () => {
  const ms = [mass([1, 0, 0], 2, 0.5), mass([-2, 1, 0], 3, 1.5), mass([0, 0, 4], 0.7)];
  const inside: Vec3[] = [[1.2, 0.1, 0], [-2, 1.5, 0.4]];
  const outside: Vec3[] = [[3, 3, 3], [0, 0, 0], [-5, 0, 2]];

  it('is −m/r outside and −m(3R² − r²)/(2R³) inside, summed', () => {
    for (const p of [...inside, ...outside]) {
      expectRel(potential(p, ms), phiRef(p, ms), 16 * EPS, `Φ(${p})`);
      expectVecNear(gravity(p, ms), gRef(p, ms), 64 * EPS, `g(${p})`);
    }
  });

  it('gravity is −∇Φ', () => {
    // Stencil of 10⁻³, at least 0.1 from every surface and centre. Truncation h⁴·120m/(30 r⁶) ≤ 10⁻⁹ at r = 0.6 from m = 2,
    // round-off ε·|Φ|/h ≈ 10⁻¹².
    for (const p of [...inside, ...outside]) {
      const g = gravity(p, ms);
      for (let i = 0; i < 3; i++) {
        const d = diff4((s) => potential(p.map((v, k) => (k === i ? v + s : v)) as Vec3, ms), 0, 1e-3);
        expectNear(g[i], -d, 1e-9, `g[${i}] at ${p}`);
      }
    }
  });

  it('is continuous at the surface, finite at the centre, zero without masses', () => {
    const one = [mass([0, 0, 0], 2, 1)];
    expectRel(potential([1, 0, 0], one), -2, 8 * EPS);
    expectVecNear(gravity([1, 0, 0], one), [-2, 0, 0], 8 * EPS);
    expectVecNear(gravity([1 - 1e-9, 0, 0], one), [-2, 0, 0], 1e-8); // slope 2
    expectRel(potential([0, 0, 0], one), -3, 8 * EPS);
    expectVecNear(gravity([0, 0, 0], one), [0, 0, 0], 0);
    expectNear(potential([1, 2, 3], []), 0, 0);
    expectVecNear(gravity([1, 2, 3], []), [0, 0, 0], 0);
  });

  it('adds two overlapping masses', () => {
    const two = [mass([0, 0, 0], 1, 1), mass([0.5, 0, 0], 2, 1)];
    const p: Vec3 = [0.25, 0.1, 0];
    expectRel(potential(p, two), phiRef(p, two), 16 * EPS);
    expectVecNear(gravity(p, two), gRef(p, two), 32 * EPS);
  });
});

describe('clockRate', () => {
  const ms = [mass([0, 0, 0], 1, 0.5)];

  it('is √(1 + 2Φ/c² − (1 − 2Φ/c²)v²/c²)', () => {
    for (const c of [3, 10, 100]) {
      for (const p of [[2, 0, 0], [0.1, 0.2, 0]] as Vec3[]) {
        const v: Vec3 = [0.3 * c, -0.2 * c, 0.1 * c];
        const k = (2 * phiRef(p, ms)) / (c * c);
        if (1 + k <= (1 - k) * 0.14) continue;
        expectRel(clockRate(p, v, ms, c), Math.sqrt(1 + k - (1 - k) * 0.14), 32 * EPS, `rate at ${p}, c = ${c}`);
      }
    }
  });

  it('is 1 far from everything at rest, and 1/γ without masses', () => {
    expectNear(clockRate([0, 0, 0], [0, 0, 0], [], 5), 1, 0);
    expectRel(clockRate([0, 0, 0], [3, 0, 0], [], 5), 0.8, 8 * EPS);
  });

  it('is 0 where the root would be of a negative number', () => {
    expect(clockRate([1, 0, 0], [0, 0, 0], ms, 1)).toBe(0); // 1 − 2 < 0
    expect(clockRate([9, 9, 9], [6, 0, 0], ms, 5)).toBe(0); // faster than light
  });
});

describe('nbodyStep', () => {
  it('moves a lone mass in a straight line and changes nothing else', () => {
    const q = mass([1, 2, 3], 5, 0.3, [0.5, -1, 2]);
    nbodyStep([q], 0.25);
    expectVecNear(q.x, [1.125, 1.75, 3.5], 8 * EPS);
    expectVecNear(q.v, [0.5, -1, 2], 0);
    expect([q.m, q.radius]).toEqual([5, 0.3]);
  });

  it('has fourth order: a binary returns after one period', () => {
    const errors = [400, 800, 1600].map((n) => {
      const { masses, period } = binary();
      return distanceOf(run(masses, period / n, n), binary().masses);
    });
    // The next term of the error is O(dt²) smaller, so the observed order is within 0.2 of 4.
    expectNear(observedOrder(errors[0], errors[1]), 4, 0.25, 'order 400 → 800');
    expectNear(observedOrder(errors[1], errors[2]), 4, 0.2, 'order 800 → 1600');
    // dt·ω at periapsis ≈ 2π/400·2: (dt·ω)⁴ ≈ 10⁻⁶.
    expect(errors[2]).toBeLessThan(1e-6);
  });

  it('converges to the three-body motion', () => {
    // Reference: the same equations with RK4 and very small steps (error below 10⁻¹²).
    const T = 4;
    const f = (y: number[]): number[] => {
      const x = THREE.map((_, i) => y.slice(6 * i, 6 * i + 3) as Vec3);
      return THREE.flatMap((_, i) => {
        let a: Vec3 = [0, 0, 0];
        THREE.forEach((q, j) => {
          if (j === i) return;
          const d = add(x[j], x[i], -1);
          a = add(a, d, q.m / len(d) ** 3);
        });
        return [...y.slice(6 * i + 3, 6 * i + 6), ...a];
      });
    };
    let y = THREE.flatMap((q) => [...q.x, ...q.v]);
    const steps = 8000;
    const h = T / steps;
    const plus = (k: number[], w: number): number[] => y.map((v, i) => v + w * k[i]);
    for (let n = 0; n < steps; n++) {
      const k1 = f(y), k2 = f(plus(k1, h / 2)), k3 = f(plus(k2, h / 2)), k4 = f(plus(k3, h));
      y = y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
    }
    const want = THREE.map((q, i) => mass(y.slice(6 * i, 6 * i + 3) as Vec3, q.m, q.radius, y.slice(6 * i + 3, 6 * i + 6) as Vec3));
    const e1 = distanceOf(run(clone(THREE), T / 200, 200), want);
    const e2 = distanceOf(run(clone(THREE), T / 400, 400), want);
    expectNear(observedOrder(e1, e2), 4, 0.25, 'order');
    // Shortest time scale √(r³/M) ≈ 5: (dt/5)⁴ ≈ 10⁻¹¹.
    expect(e2).toBeLessThan(1e-7);
  });

  it('conserves momentum and angular momentum to round-off, and energy to fourth order', () => {
    const start = clone(THREE);
    const E = totalEnergy(start);
    const P = totalMomentum(start);
    const L = totalAngularMomentum(start);
    const worst = [0.05, 0.025].map((dt) => {
      const ms = clone(THREE);
      let w = 0;
      for (let i = 0; i < Math.round(20 / dt); i++) {
        nbodyStep(ms, dt);
        w = Math.max(w, Math.abs(totalEnergy(ms) - E));
      }
      // Kicks are central and in pairs, drifts are along v: both are kept exactly. 800 steps of a few ε on numbers ≤ 30.
      expectVecNear(totalMomentum(ms), P, 800 * 8 * EPS * 5, 'P');
      expectVecNear(totalAngularMomentum(ms), L, 800 * 8 * EPS * 30, 'L');
      return w;
    });
    expectNear(observedOrder(worst[0], worst[1]), 4, 0.5, 'energy order'); // maxima over samples, so a wider band
    expect(worst[1]).toBeLessThan(1e-6 * Math.abs(E));
  });

  it('is time-reversible', () => {
    const ms = run(clone(THREE), 0.1, 100);
    for (const q of ms) q.v = times(q.v, -1);
    run(ms, 0.1, 100);
    for (const q of ms) q.v = times(q.v, -1);
    // Round-off only: 200 steps on numbers ≤ 10, spread at most a hundredfold by the orbit. Far below the step error (10⁻⁶).
    expectNear(distanceOf(ms, THREE), 0, 200 * 10 * EPS * 100, 'return');
  });

  it('overlapping masses pull as a point and a ball of radius R₁ + R₂: a harmonic oscillator', () => {
    const m1 = 2, m2 = 1, R = 2;
    const w = Math.sqrt((m1 + m2) / R ** 3);
    const start = (): Mass[] => [mass([0, 0, 0], m1, 0.5), mass([0.5, 0, 0], m2, 1.5, [0, 0.2, 0])];
    const T = 5;
    const errors = [50, 100].map((n) => {
      const ms = run(start(), T / n, n);
      const rel = add(ms[1].x, ms[0].x, -1);
      const want: Vec3 = [0.5 * Math.cos(w * T), (0.2 / w) * Math.sin(w * T), 0];
      return len(add(rel, want, -1));
    });
    expectNear(observedOrder(errors[0], errors[1]), 4, 0.25, 'order');
    expect(errors[1]).toBeLessThan((w * T) / 100 * ((w * T) / 100) ** 3);
  });

  it('keeps coincident masses finite and at rest', () => {
    const ms = [mass([1, 1, 1], 2, 0.5), mass([1, 1, 1], 3, 0.5)];
    nbodyStep(ms, 0.1);
    for (const q of ms) {
      expectVecNear(q.x, [1, 1, 1], 0);
      expectVecNear(q.v, [0, 0, 0], 0);
    }
    expectRel(totalEnergy(ms), (-6 * 3) / 2, 8 * EPS); // −m₁m₂·3/(2R), R = 1
  });

  it('keeps energy through a head-on pass through each other', () => {
    const ms = [mass([-2, 0, 0], 1, 0.5, [0.5, 0, 0]), mass([2, 0, 0], 1, 0.5, [-0.5, 0, 0])];
    const E = totalEnergy(ms);
    run(ms, 0.002, 4000);
    expect(ms[0].x[0]).toBeGreaterThan(ms[1].x[0]); // they have passed
    // The force has a kink at r = R: each crossing costs at most about dt²·|dF/dr|·v² ≈ 10⁻⁵.
    expectNear(totalEnergy(ms), E, 1e-5, 'E');
    expectVecNear(totalMomentum(ms), [0, 0, 0], 4000 * 8 * EPS);
  });
});

describe('totals', () => {
  it('are Σ½mv² − Σm₁m₂/r, Σm·v and Σm·x × v', () => {
    let E = 0;
    let P: Vec3 = [0, 0, 0];
    let L: Vec3 = [0, 0, 0];
    THREE.forEach((q, i) => {
      E += (q.m * dot(q.v, q.v)) / 2;
      for (let j = i + 1; j < THREE.length; j++) E -= (q.m * THREE[j].m) / len(add(q.x, THREE[j].x, -1));
      P = add(P, q.v, q.m);
      L = add(L, cross(q.x, q.v), q.m);
    });
    expectNear(totalEnergy(THREE), E, 64 * EPS * 10, 'E');
    expectVecNear(totalMomentum(THREE), P, 32 * EPS * 5, 'P');
    expectVecNear(totalAngularMomentum(THREE), L, 32 * EPS * 30, 'L');
  });

  it('the potential energy inside R₁ + R₂ is −m₁m₂(3R² − r²)/(2R³)', () => {
    const ms = [mass([0, 0, 0], 2, 1), mass([0, 1, 0], 3, 2)];
    expectRel(totalEnergy(ms), (-6 * (27 - 1)) / 54, 8 * EPS);
  });
});

describe('bend and shiftAt', () => {
  const x: Vec3 = [1, -2, 0.5];
  const n = unit([2, 1, -1]);
  const side = unit(cross(n, [0, 0, 1]));
  const up = cross(n, side);
  /** A mass at distance s along the line and b beside it. */
  const at = (s: number, b: number, m: number, e: Vec3 = side): Mass => mass(add(add(x, n, s), e, b), m, 0);
  const cases: [string, Mass[]][] = [
    ['ahead', [at(10, 2, 0.3)]],
    ['beside the eye', [at(0, 3, 1)]],
    ['behind the eye', [at(-6, 1.5, 0.8)]],
    ['several', [at(10, 2, 0.3), at(4, 1, 0.1, up), at(-3, 2, 0.5, unit(add(side, up)))]],
  ];

  it('bend is the integral of −2∇Φ/c² along the straight line', () => {
    for (const [name, ms] of cases) {
      const c = 2;
      const got = bend(x, n, ms, c);
      // Simpson with 2000 intervals on a smooth bounded integrand: below 10⁻¹²; the 10⁻⁹ rad cut at π/2 leaves out less.
      expectVecNear(got, bendQuad(x, n, ms, c), 1e-9, name);
    }
  });

  it('shiftAt is the double integral', () => {
    for (const [name, ms] of cases) {
      for (const D of [3, 10, 40]) {
        // Simpson with h = D/8000 ≤ 0.005 on peaks of width ≥ 1: h⁴ ≈ 10⁻⁹ relative; the shift is below 20.
        expectVecNear(shiftAt(x, n, D, ms, 2), shiftQuad(x, n, D, ms, 2), 1e-8, `${name}, D = ${D}`);
      }
      expectVecNear(shiftAt(x, n, 0, ms, 2), [0, 0, 0], 32 * EPS, `${name}, D = 0`);
    }
  });

  it('far behind a mass the whole deflection is 4m/(c²b), towards it', () => {
    const got = bend(x, n, [at(1e6, 1, 1e-3)], 1);
    // (1 + s/d) = 2 − b²/(2s²). b comes from (mass − x) − s·n with numbers of size 10⁶: relative error ε·10⁶ ≈ 2·10⁻¹⁰.
    expectVecNear(got, times(side, 4e-3), 4e-3 * 1e-9);
  });

  it('a mass exactly on the line adds nothing', () => {
    // On the axes the line passes through the mass without any rounding.
    const ms = [mass([5, 0, 0], 1, 0.5), mass([-4, 0, 0], 2)];
    expectVecNear(bend([0, 0, 0], [1, 0, 0], ms, 1), [0, 0, 0], 0);
    expectVecNear(shiftAt([0, 0, 0], [1, 0, 0], 20, ms, 1), [0, 0, 0], 0);
  });

  it('stays small and accurate for a mass almost straight behind', () => {
    const b = 1e-6;
    const got = bend([0, 0, 0], [1, 0, 0], [mass([-2, b, 0], 1)], 1);
    // Limit (2m/b)·b²/(2d²) = m·b/d². 1 + s/d cancels to 10⁻¹³, leaving an error up to 2m/b·ε = 4·10⁻¹⁰.
    expectVecNear(got, [0, b / 4, 0], 1e-9);
  });

  it('counts masses as points and leaves the arguments alone', () => {
    const big = [mass([10, 1, 0], 0.2, 3)];
    const small = [mass([10, 1, 0], 0.2, 0)];
    const p: Vec3 = [0, 0, 0];
    const d: Vec3 = [1, 0, 0];
    expectVecNear(bend(p, d, big, 1), bend(p, d, small, 1), 8 * EPS);
    expectVecNear(shiftAt(p, d, 30, big, 1), shiftAt(p, d, 30, small, 1), 64 * EPS);
    traceLight(p, d, big, 3, 5, 10);
    expect(p).toEqual([0, 0, 0]);
    expect(d).toEqual([1, 0, 0]);
    expect(big[0]).toEqual(mass([10, 1, 0], 0.2, 3));
    expectVecNear(bend(p, d, [], 1), [0, 0, 0], 0);
  });
});

describe('einsteinAngle', () => {
  it('is √(4m/c²·(D_S − D_L)/(D_L·D_S))', () => {
    expectRel(einsteinAngle(2, 3, 10, 25), Math.sqrt((8 / 9) * (15 / 250)), 8 * EPS);
    expectRel(einsteinAngle(1e-4, 1, 1, 1e12), Math.sqrt(4e-4 * (1 - 1e-12)), 8 * EPS);
  });

  it('is 0 if the source is not behind the lens', () => {
    expect(einsteinAngle(1, 1, 10, 10)).toBe(0);
    expect(einsteinAngle(1, 1, 10, 5)).toBe(0);
  });

  it('a ray at this angle returns to the axis at the source (bend + shiftAt)', () => {
    const m = 1e-5, c = 1, DL = 10, DS = 30;
    const ms = [mass([DL, 0, 0], m)];
    /** Height above the axis where the way back reaches the source. */
    const height = (th: number): number => {
      const n: Vec3 = [Math.cos(th), Math.sin(th), 0];
      let D = DS;
      for (let i = 0; i < 4; i++) D = (DS - shiftAt([0, 0, 0], n, D, ms, c)[0]) / n[0];
      return D * n[1] + shiftAt([0, 0, 0], n, D, ms, c)[1];
    };
    let lo = 1e-4, hi = 1e-2;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (height(mid) > 0) hi = mid;
      else lo = mid;
    }
    // θ_E ≈ 1.6·10⁻³; the terms left out are of relative order θ² ≈ 3·10⁻⁶.
    expectRel(lo, einsteinAngle(m, c, DL, DS), 1e-5, 'ring');
    // bend alone gives the same far away: the image of a very distant source sits at θ = |bend(θ)|.
    const th = einsteinAngle(m, c, DL, 1e9);
    expectRel(len(bend([0, 0, 0], [Math.cos(th), Math.sin(th), 0], ms, c)), th, 1e-5, 'distant source');
  });
});

describe('traceLight', () => {
  const x: Vec3 = [-10, 2, 0.5];
  const n: Vec3 = [1, 0, 0];
  const ms = [mass([0, 0, 0], 0.3, 0.4), mass([4, 5, -1], 0.2, 0.3)];

  it('returns steps + 1 points, x first, straight without masses', () => {
    const d = unit([1, 2, -2]);
    const path = traceLight(x, d, [], 1, 6, 12);
    expect(path.length).toBe(13);
    path.forEach((p, i) => expectVecNear(p, add(x, d, i / 2), 64 * EPS * 16, `point ${i}`));
  });

  it('follows d²x/dσ² = ½∇(index²) with fourth order', () => {
    const c = 2;
    const want = lightRef(x, n, ms, c, 20, 16000); // h = 0.00125, error below 10⁻¹²
    const errors = [100, 200, 400].map((steps) => len(add(traceLight(x, n, ms, c, 20, steps)[steps], want, -1)));
    expectNear(observedOrder(errors[0], errors[1]), 4, 0.4, 'order 100 → 200');
    expectNear(observedOrder(errors[1], errors[2]), 4, 0.3, 'order 200 → 400');
    expectVecNear(traceLight(x, n, ms, c, 20, 4000)[4000], want, 1e-9, 'fine'); // h⁴ = 6·10⁻¹⁰, small factor
  });

  it('keeps |dx/dσ| = index along the way', () => {
    const c = 2;
    const steps = 4000;
    const h = 20 / steps;
    const path = traceLight(x, n, ms, c, 20, steps);
    for (let i = 100; i < steps - 2; i += 131) {
      const v = [0, 1, 2].map((k) => (-path[i + 2][k] + 8 * path[i + 1][k] - 8 * path[i - 1][k] + path[i - 2][k]) / (12 * h)) as Vec3;
      // Difference error h⁴ ≈ 6·10⁻¹⁰, round-off ε·10/h ≈ 10⁻¹².
      expectNear(len(v), 1 - (2 * phiRef(path[i], ms)) / (c * c), 1e-8, `speed at ${i}`);
    }
  });

  it('agrees with shiftAt for a small mass, to second order in m', () => {
    const b = 2;
    const L = 40;
    const miss = [1e-6, 1e-4, 2e-4].map((m) => {
      const lens = [mass([0, 0, 0], m, 0.1)];
      const from: Vec3 = [-20, b, 0];
      const end = traceLight(from, n, lens, 1, L, 4000)[4000];
      const D = end[0] - from[0];
      const s = shiftAt(from, n, D, lens, 1);
      return { m, err: Math.hypot(end[1] - from[1] - s[1], end[2] - s[2]), shift: len(s) };
    });
    expect(miss[0].shift).toBeGreaterThan(3e-5); // about (4m/b)·D/2 = 4·10⁻⁵
    // Deflection α = 4m/b: what is left out is of order α²·D²/b.
    for (const q of miss) expect(q.err).toBeLessThanOrEqual(((4 * q.m) / b) ** 2 * (L * L / b) + 1e-12);
    expectNear(observedOrder(miss[2].err, miss[1].err), 2, 0.1, 'order in m');
  });

  it('goes straight through the middle of a mass at b = 0', () => {
    const path = traceLight([-5, 0, 0], n, [mass([0, 0, 0], 1, 1)], 2, 10, 500);
    for (const p of path) {
      expectNear(p[1], 0, 0, 'y');
      expectNear(p[2], 0, 0, 'z');
    }
    expect(path[500][0]).toBeGreaterThan(5); // index > 1, so |dx/dσ| > 1
  });

  it('bends towards random masses', () => {
    const rand = mulberry32(3);
    for (let i = 0; i < 5; i++) {
      const e = randomUnitVector(rand);
      const side = unit(cross(e, randomUnitVector(rand)));
      const lens = [mass([0, 0, 0], uniform(rand, 0.01, 0.1), 0.2)];
      const from = add(times(e, -10), side, 3);
      const end = traceLight(from, e, lens, 1, 20, 400)[400];
      expect(dot(end, side)).toBeLessThan(3);
    }
  });
});
