import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import {
  blochVector,
  fieldAt,
  measureSpin,
  probabilityUp,
  rabi,
  rotateSpinor,
  spinStep,
  spinUpAlong,
  type SpinField,
  type Spinor,
} from '../../../src/physics/quantum/spin';
import { GAMMA_E } from '../../../src/physics/quantum/units';
import { EPS, expectNear, expectVecNear, mulberry32, observedOrder, randomUnitVector, uniform } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const unit = (v: Vec3): Vec3 => {
  const l = len(v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Rodrigues: v turned right-handed by |w| about w/|w|. */
function rodrigues(v: Vec3, w: Vec3): Vec3 {
  const th = len(w);
  if (th === 0) return [v[0], v[1], v[2]];
  const k = unit(w);
  const c = Math.cos(th);
  const s = Math.sin(th);
  const d = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]) * (1 - c);
  return [
    v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d,
    v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d,
    v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d,
  ];
}

/** (⟨σx⟩, ⟨σy⟩, ⟨σz⟩) = (2 Re a*b, 2 Im a*b, |a|² − |b|²). */
const bloch = ([ar, ai, br, bi]: Spinor): Vec3 => [
  2 * (ar * br + ai * bi),
  2 * (ar * bi - ai * br),
  ar * ar + ai * ai - br * br - bi * bi,
];

const norm2 = (s: Spinor): number => s[0] * s[0] + s[1] * s[1] + s[2] * s[2] + s[3] * s[3];

/** e^(−i·w·σ/2)·χ written out as a 2×2 complex matrix: cos(θ/2) − i·sin(θ/2)·(k·σ). */
function su2(s: Spinor, w: Vec3): Spinor {
  const th = len(w);
  if (th === 0) return [s[0], s[1], s[2], s[3]];
  const [x, y, z] = unit(w);
  const c = Math.cos(th / 2);
  const q = Math.sin(th / 2);
  const [ar, ai, br, bi] = s;
  return [
    c * ar + q * (z * ai + x * bi - y * br),
    c * ai - q * (z * ar + x * br + y * bi),
    c * br + q * (x * ai + y * ar - z * bi),
    c * bi - q * (x * ar - y * ai - z * br),
  ];
}

function randomSpinor(rand: () => number): Spinor {
  const s: Spinor = [uniform(rand, -1, 1), uniform(rand, -1, 1), uniform(rand, -1, 1), uniform(rand, -1, 1)];
  const l = Math.sqrt(norm2(s));
  return [s[0] / l, s[1] / l, s[2] / l, s[3] / l];
}

const AXES: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** A handful of multiplications and square roots on numbers of size ≤ 1. */
const TOL = 16 * EPS;

// ---------------------------------------------------------------- tests

describe('spin: spinor and Bloch vector', () => {
  it('blochVector gives (2 Re a*b, 2 Im a*b, |a|² − |b|²)', () => {
    const r = Math.SQRT1_2;
    expectVecNear(blochVector([1, 0, 0, 0]), [0, 0, 1], TOL, 'up');
    expectVecNear(blochVector([0, 0, 1, 0]), [0, 0, -1], TOL, 'down');
    expectVecNear(blochVector([r, 0, r, 0]), [1, 0, 0], TOL, '+x');
    expectVecNear(blochVector([r, 0, 0, r]), [0, 1, 0], TOL, '+y');
    const rand = mulberry32(1);
    for (let i = 0; i < 50; i++) {
      const s = randomSpinor(rand);
      expectVecNear(blochVector(s), bloch(s), TOL, 'random spinor');
    }
  });

  it('spinUpAlong(n) is normalised and points along n, for axes of any length including ±x, ±y, ±z', () => {
    const rand = mulberry32(2);
    const axes: Vec3[] = [...AXES];
    for (let i = 0; i < 200; i++) axes.push(randomUnitVector(rand));
    // Close to −z, where half-angle formulas divide small by small.
    for (const e of [1e-3, 1e-8, 1e-12, 1e-160]) axes.push([e, 0, -1], [0, -e, -1], [e, e, -1], [e, 0, 1]);
    for (const n of axes) {
      for (const k of [1, 1e-6, 250]) {
        const s = spinUpAlong([k * n[0], k * n[1], k * n[2]]);
        expectNear(norm2(s), 1, TOL, `norm along ${n}`);
        expectVecNear(bloch(s), unit(n), TOL, `direction ${n} × ${k}`);
      }
    }
  });

  it('and spinUpAlong(blochVector(χ)) is χ up to a phase', () => {
    const rand = mulberry32(3);
    for (let i = 0; i < 200; i++) {
      const s = randomSpinor(rand);
      const t = spinUpAlong(blochVector(s));
      const re = s[0] * t[0] + s[1] * t[1] + s[2] * t[2] + s[3] * t[3];
      const im = s[0] * t[1] - s[1] * t[0] + s[2] * t[3] - s[3] * t[2];
      expectNear(Math.hypot(re, im), 1, TOL, '|⟨χ|χ′⟩|');
    }
  });
});

describe('spin: rotateSpinor', () => {
  it('is right-handed: a quarter turn about z takes x to y, about x takes y to z', () => {
    expectVecNear(bloch(rotateSpinor(spinUpAlong([1, 0, 0]), [0, 0, Math.PI / 2])), [0, 1, 0], TOL, 'z');
    expectVecNear(bloch(rotateSpinor(spinUpAlong([0, 1, 0]), [Math.PI / 2, 0, 0])), [0, 0, 1], TOL, 'x');
    expectVecNear(bloch(rotateSpinor(spinUpAlong([0, 0, 1]), [0, Math.PI / 2, 0])), [1, 0, 0], TOL, 'y');
  });

  it('is e^(−iwσ/2): same spinor as the matrix, and the Bloch vector turns as in Rodrigues', () => {
    const rand = mulberry32(4);
    for (let i = 0; i < 200; i++) {
      const s = randomSpinor(rand);
      const u = randomUnitVector(rand);
      const th = uniform(rand, 0, 12);
      const w: Vec3 = [th * u[0], th * u[1], th * u[2]];
      const out = rotateSpinor(s, w);
      // The angle carries a rounding of 12ε on top of the arithmetic: 32ε.
      expectVecNear(out, su2(s, w), 2 * TOL, 'spinor');
      expectVecNear(bloch(out), rodrigues(bloch(s), w), 4 * TOL, 'Bloch vector');
      expectNear(norm2(out), 1, TOL, 'norm');
    }
  });

  it('composes: two turns about one axis add, and two axes follow Rodrigues in order', () => {
    const rand = mulberry32(5);
    for (let i = 0; i < 50; i++) {
      const s = randomSpinor(rand);
      const u = randomUnitVector(rand);
      const a = uniform(rand, -3, 3);
      const b = uniform(rand, -3, 3);
      const sc = (k: number): Vec3 => [k * u[0], k * u[1], k * u[2]];
      expectVecNear(rotateSpinor(rotateSpinor(s, sc(a)), sc(b)), rotateSpinor(s, sc(a + b)), 4 * TOL, 'same axis');
      const v = randomUnitVector(rand);
      const w2: Vec3 = [b * v[0], b * v[1], b * v[2]];
      expectVecNear(bloch(rotateSpinor(rotateSpinor(s, sc(a)), w2)), rodrigues(rodrigues(bloch(s), sc(a)), w2), 4 * TOL, 'two axes');
    }
  });

  it('a full turn gives −χ, two full turns χ', () => {
    const rand = mulberry32(6);
    for (let i = 0; i < 20; i++) {
      const s = randomSpinor(rand);
      const u = randomUnitVector(rand);
      const k = 2 * Math.PI;
      expectVecNear(rotateSpinor(s, [k * u[0], k * u[1], k * u[2]]), s.map((x) => -x), TOL, '2π');
      expectVecNear(rotateSpinor(s, [2 * k * u[0], 2 * k * u[1], 2 * k * u[2]]), s, TOL, '4π');
    }
  });

  it('w = 0 changes nothing; very small w gives the first-order change', () => {
    const s: Spinor = [0.48, -0.36, 0.64, 0.48];
    expect(rotateSpinor(s, [0, 0, 0])).toEqual(s);
    for (const e of [1e-6, 1e-12, 1e-200, 1e-320]) {
      const w: Vec3 = [0.3 * e, -0.5 * e, 0.8 * e];
      const out = rotateSpinor(s, w);
      expect(out.every(Number.isFinite), `finite for ${e}`).toBe(true);
      // χ′ − χ = −i(w·σ/2)χ + O(|w|²), with |w| < e.
      const [ar, ai, br, bi] = s;
      const [x, y, z] = w;
      const d = [
        (z * ai + x * bi - y * br) / 2,
        -(z * ar + x * br + y * bi) / 2,
        (x * ai + y * ar - z * bi) / 2,
        -(x * ar - y * ai - z * br) / 2,
      ];
      expectVecNear(out.map((v, i) => v - s[i]), d, e * e + 4 * EPS, `first order for ${e}`);
    }
  });

  it('stays unitary over 10⁶ steps', () => {
    const f: SpinField = { b0: [1, -2, 7], b1: 3, w: 1.3, phase: 0.4 };
    let s: Spinor = spinUpAlong([1, 1, 1]);
    const N = 1_000_000;
    const dt = 0.01;
    for (let i = 0; i < N; i++) s = spinStep(s, f, i * dt, dt);
    // One step: the rotation matrix is unitary to about 6ε and the complex product adds about 4ε per component,
    // so |χ|² drifts by at most 16ε per step, even if every error had the same sign.
    expectNear(norm2(s), 1, 16 * N * EPS, '|χ|²');
  });
});

describe('spin: probability and measurement', () => {
  it('probabilityUp = (1 + ⟨σ⟩·n̂)/2 = cos²(θ/2), for axes of any length', () => {
    for (const th of [0, 0.3, 1, Math.PI / 2, 2, 3, Math.PI]) {
      const axis: Vec3 = [3 * Math.sin(th), 0, 3 * Math.cos(th)];
      expectNear(probabilityUp([1, 0, 0, 0], axis), Math.cos(th / 2) ** 2, TOL, `θ = ${th}`);
    }
    const rand = mulberry32(7);
    for (let i = 0; i < 100; i++) {
      const s = randomSpinor(rand);
      const n = randomUnitVector(rand);
      const v = bloch(s);
      expectNear(probabilityUp(s, n), (1 + v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / 2, TOL, 'random');
    }
  });

  it('stays in [0, 1] even when rounding pushes it out', () => {
    const rand = mulberry32(8);
    for (let i = 0; i < 2000; i++) {
      const n = i < 6 ? AXES[i] : randomUnitVector(rand);
      const s = spinUpAlong(n);
      // The second spinor is a few rounding errors longer than 1, as after many steps.
      for (const k of [1, 1 + 8 * EPS]) {
        const t = s.map((x) => k * x) as Spinor;
        const hi = probabilityUp(t, n);
        const lo = probabilityUp(t, [-n[0], -n[1], -n[2]]);
        expect(hi >= 0 && hi <= 1, `aligned: ${hi}`).toBe(true);
        expect(lo >= 0 && lo <= 1, `opposed: ${lo}`).toBe(true);
        expectNear(hi, 1, 4 * TOL, 'aligned');
        expectNear(lo, 0, 4 * TOL, 'opposed');
      }
    }
  });

  it('gives +1 exactly when u < p, and leaves the spin up or down along the axis', () => {
    const rand = mulberry32(9);
    for (let i = 0; i < 100; i++) {
      const s = randomSpinor(rand);
      const n = i < 6 ? AXES[i] : randomUnitVector(rand);
      const axis: Vec3 = [5 * n[0], 5 * n[1], 5 * n[2]];
      const v = bloch(s);
      const p = (1 + v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / 2;
      const P = probabilityUp(s, axis);
      // u = P itself is not below P.
      expect(measureSpin(s, axis, P).outcome).toBe(-1);
      if (p > 1e-9) expect(measureSpin(s, axis, p - 1e-12).outcome).toBe(1);
      if (p < 1 - 1e-9) expect(measureSpin(s, axis, p + 1e-12).outcome).toBe(-1);
      for (const u of [0, 1 - 2 ** -32]) {
        const m = measureSpin(s, axis, u);
        expect(m.outcome).toBe(u < P ? 1 : -1);
        expectNear(norm2(m.state), 1, TOL, 'norm after');
        expectVecNear(bloch(m.state), [m.outcome * n[0], m.outcome * n[1], m.outcome * n[2]], TOL, 'state after');
      }
    }
  });

  it('a repeated measurement gives the same outcome', () => {
    const rand = mulberry32(10);
    for (let i = 0; i < 300; i++) {
      const n = i < 6 ? AXES[i] : randomUnitVector(rand);
      const first = measureSpin(randomSpinor(rand), n, rand());
      let s = first.state;
      // 2⁻³² is the smallest non-zero number of the generator; rounding leaves p within a few ε of 0 or 1.
      for (const u of [2 ** -32, 0.5, 1 - 2 ** -32]) {
        const again = measureSpin(s, n, u);
        expect(again.outcome, `axis ${n}, u = ${u}`).toBe(first.outcome);
        s = again.state;
      }
    }
  });

  it('the share of +1 is cos²(θ/2)', () => {
    const rand = mulberry32(2024);
    const N = 100_000;
    const s = spinUpAlong([0, 0, 1]);
    for (const th of [0.4, Math.PI / 3, Math.PI / 2, 2.5]) {
      const axis: Vec3 = [Math.sin(th), 0, Math.cos(th)];
      let up = 0;
      for (let i = 0; i < N; i++) if (measureSpin(s, axis, rand()).outcome === 1) up++;
      const p = Math.cos(th / 2) ** 2;
      // Binomial standard deviation √(p(1−p)/N); 4 of them (chance 6e-5 for a correct solver with a new seed).
      expectNear(up / N, p, 4 * Math.sqrt((p * (1 - p)) / N), `θ = ${th}`);
    }
  });
});

describe('spin: fields and time stepping', () => {
  const turning: SpinField = { b0: [0, 0, 8], b1: 3, w: 2.5, phase: 0.7 };

  /**
   * Exact solution for b0 = (0, 0, B₀): in the frame turning with the field the rotation vector is constant,
   * (γb1·cos phase, γb1·sin phase, γB₀ − w), so χ(t) = R_z(wt)·e^(−i·Ω_r·t·σ/2)·χ(0).
   */
  function exact(s: Spinor, f: SpinField, t: number): Spinor {
    const r: Vec3 = [
      GAMMA_E * f.b1 * Math.cos(f.phase) * t,
      GAMMA_E * f.b1 * Math.sin(f.phase) * t,
      (GAMMA_E * f.b0[2] - f.w) * t,
    ];
    return su2(su2(s, r), [0, 0, f.w * t]);
  }

  function run(s: Spinor, f: SpinField, t0: number, T: number, N: number): Spinor {
    const dt = T / N;
    let out = s;
    for (let i = 0; i < N; i++) out = spinStep(out, f, t0 + i * dt, dt);
    return out;
  }

  /**
   * Global error bound of the fourth-order Magnus step with Gauss points c = √3/6, from its difference to the Magnus series written with
   * α_k = dt^k·A^(k−1)/(k−1)! at the middle of the step (Blanes et al., Phys. Rep. 470 (2009), section 5): per step
   * −α₅/180 + [α₁,α₄]/180 + [α₂,α₃]/360 − [α₁,α₁,α₃]/360 + [α₂,α₁,α₂]/240 − [α₁,α₁,α₁,α₂]/720.
   * With ‖A‖ ≤ a = γ(|B₀| + b1)/2, ‖A^(k)‖ ≤ d_k = γ·b1·w^k/2 and ‖[X, Y]‖ ≤ 2‖X‖‖Y‖. The next order is smaller by (ω·dt)².
   */
  function magnusBound(f: SpinField, T: number, dt: number): number {
    const a = (GAMMA_E * (len(f.b0) + f.b1)) / 2;
    const d = (k: number): number => (GAMMA_E * f.b1 * Math.abs(f.w) ** k) / 2;
    const c = d(4) / 4320 + (2 * a * d(3)) / 1080 + (2 * d(1) * d(2)) / 720 + (4 * a * a * d(2)) / 720 + (4 * a * d(1) ** 2) / 240 + (8 * a ** 3 * d(1)) / 720;
    return T * dt ** 4 * c;
  }

  it('fieldAt is B₀ + b1·(cos(wt + phase), sin(wt + phase), 0)', () => {
    const f: SpinField = { b0: [1, -2, 5], b1: 0.5, w: -3, phase: 0.25 };
    for (const t of [0, 0.4, 2, -5]) {
      const a = -3 * t + 0.25;
      // Values of size ≤ 5, angle up to 15.25: 32ε.
      expectVecNear(fieldAt(f, t), [1 + 0.5 * Math.cos(a), -2 + 0.5 * Math.sin(a), 5], 32 * EPS, `t = ${t}`);
    }
  });

  it('precesses right-handed about a constant +B at γB, exactly for any dt', () => {
    const f: SpinField = { b0: [3, -4, 9], b1: 0, w: 2, phase: 1 };
    const rand = mulberry32(11);
    const T = 3.7;
    for (const N of [1, 7, 1000]) {
      const s = randomSpinor(rand);
      const out = run(s, f, 0.3, T, N);
      const want = rodrigues(bloch(s), [GAMMA_E * 3 * T, -GAMMA_E * 4 * T, GAMMA_E * 9 * T]);
      // 16ε per step plus the rounding of an angle of about 7 rad.
      expectVecNear(bloch(out), want, 16 * (N + 4) * EPS, `${N} steps`);
    }
    // A quarter period about z: x goes to y.
    const z: SpinField = { b0: [0, 0, 10], b1: 0, w: 0, phase: 0 };
    const q = spinStep(spinUpAlong([1, 0, 0]), z, 0, Math.PI / 2 / (GAMMA_E * 10));
    expectVecNear(bloch(q), [0, 1, 0], TOL, 'quarter period');
  });

  it('is fourth order in dt for a turning field', () => {
    const s = spinUpAlong([0.2, -0.5, 0.8]);
    const t0 = 0;
    const T = 5;
    const want = exact(s, turning, T);
    const errs = [100, 200, 400].map((N) => {
      const out = run(s, turning, t0, T, N);
      const e = Math.hypot(...out.map((v, i) => v - want[i]));
      expect(e, `bound at N = ${N}`).toBeLessThan(magnusBound(turning, T, T / N) + 16 * N * EPS);
      expect(e, 'above rounding').toBeGreaterThan(1000 * N * EPS);
      return e;
    });
    // The next term is of relative size (ω·dt)² ≤ (2.5·0.05)² = 0.016, which shifts the order by at most lb((1 + 0.016)/(1 + 0.004)) = 0.017.
    expectNear(observedOrder(errs[0], errs[1]), 4, 0.02, 'order 100→200');
    expectNear(observedOrder(errs[1], errs[2]), 4, 0.02, 'order 200→400');
  });

  it('one step is undone by the step from t + dt with −dt', () => {
    const f: SpinField = { b0: [2, 1, 6], b1: 4, w: 3, phase: -1 };
    const rand = mulberry32(12);
    for (let i = 0; i < 100; i++) {
      const s = randomSpinor(rand);
      const t = uniform(rand, -10, 10);
      const dt = uniform(rand, -0.5, 0.5);
      const back = spinStep(spinStep(s, f, t, dt), f, t + dt, -dt);
      // The times of the two field values are recomputed with a rounding of |t|ε ≤ 11ε, which turns the field by 33ε; times γ·b1·dt < 1.
      expectVecNear(back, s, 64 * EPS, `t = ${t}, dt = ${dt}`);
    }
  });

  it('rabi is Ω²/(Ω² + Δ²)·sin²(½t√(Ω² + Δ²))', () => {
    const rand = mulberry32(13);
    for (let i = 0; i < 200; i++) {
      const b0 = uniform(rand, -10, 10);
      const b1 = uniform(rand, 0.1, 4);
      const w = uniform(rand, -3, 3);
      const t = uniform(rand, 0, 20);
      const O = GAMMA_E * b1;
      const D = w - GAMMA_E * b0;
      const want = ((O * O) / (O * O + D * D)) * Math.sin((t * Math.hypot(O, D)) / 2) ** 2;
      // The argument of sin is at most about 50, so its rounding is about 100ε.
      expectNear(rabi(b0, b1, w, t), want, 200 * EPS, `b0 = ${b0}, b1 = ${b1}, w = ${w}, t = ${t}`);
    }
    // No drive: nothing flips, also at exact resonance where the formula reads 0/0.
    expect(rabi(5, 0, 1, 3)).toBe(0);
    expectNear(rabi(0, 0, 0, 3), 0, 0, 'no drive, no detuning');
  });

  it('rabi agrees with fine integration on and off resonance', () => {
    const b0 = 8;
    const b1 = 1.5;
    const res = GAMMA_E * b0;
    const dt = 2e-3;
    for (const w of [res, res + GAMMA_E * b1, res - 0.6, -res]) {
      const f: SpinField = { b0: [0, 0, b0], b1, w, phase: 0.9 };
      let s: Spinor = [1, 0, 0, 0];
      let i = 0;
      for (const N of [1000, 4000, 10000]) {
        for (; i < N; i++) s = spinStep(s, f, i * dt, dt);
        const down = s[2] * s[2] + s[3] * s[3];
        // Probability error ≤ 2 × state error.
        expectNear(down, rabi(b0, b1, w, N * dt), 2 * magnusBound(f, N * dt, dt) + 16 * N * EPS, `w = ${w}, t = ${N * dt}`);
      }
    }
  });

  it('a π pulse flips the spin, a π/2 pulse puts it on the equator', () => {
    const b0 = 10;
    const b1 = 0.5;
    const w = GAMMA_E * b0;
    const T = Math.PI / (GAMMA_E * b1);
    expectNear(rabi(b0, b1, w, T), 1, TOL, 'rabi at π');
    expectNear(rabi(b0, b1, w, T / 2), 0.5, TOL, 'rabi at π/2');
    for (const phase of [0, 2.1]) {
      const f: SpinField = { b0: [0, 0, b0], b1, w, phase };
      const N = 20000;
      const tol = 2 * magnusBound(f, T, T / N) + 16 * N * EPS;
      expect(tol).toBeLessThan(1e-4);
      expectNear(probabilityUp(run([1, 0, 0, 0], f, 0, T, N), [0, 0, 1]), 0, tol, 'flipped');
      expectNear(probabilityUp(run([1, 0, 0, 0], f, 0, T / 2, N / 2), [0, 0, 1]), 0.5, tol, 'equator');
    }
  });
});
