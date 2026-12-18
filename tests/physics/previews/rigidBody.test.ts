import { describe, expect, it } from 'vitest';
import {
  angularVelocity,
  rigidBodyEnergy,
  rigidBodyStep,
  spatialAngularMomentum,
  type RigidBodyState,
} from '../../../src/physics/previews/rigidBody';
import { cross, norm, type Vec3 } from '../../../src/physics/core/vec3';
import { EPS, expectRel, expectVecNear, observedOrder } from '../helpers';

type Quat = [number, number, number, number]; // w, x, y, z

/** Rotation matrix of a unit quaternion (body → space), row-major. */
function rot(q: Quat): number[] {
  const [w, x, y, z] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}
const apply = (R: number[], v: Vec3): Vec3 => [
  R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
  R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
  R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
];
const quatMul = (a: Quat, b: Quat): Quat => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
const clone = (s: RigidBodyState): RigidBodyState => ({ L: [...s.L] as Vec3, q: [...s.q] as Quat });

/**
 * Independent reference: RK4 on Euler’s equations in the body frame, L̇ = L × ω with ωᵢ = Lᵢ/Iᵢ
 * (⇔ I·ω̇ + ω × (I·ω) = 0), and the body→space quaternion q̇ = ½·q ⊗ (0, ω).
 */
function rk4Reference(s0: RigidBodyState, I: Vec3, T: number, h: number): RigidBodyState {
  const f = (y: number[]): number[] => {
    const L: Vec3 = [y[0], y[1], y[2]];
    const w: Vec3 = [L[0] / I[0], L[1] / I[1], L[2] / I[2]];
    const dL = cross(L, w);
    const dq = quatMul([y[3], y[4], y[5], y[6]], [0, w[0], w[1], w[2]]).map((v) => v / 2);
    return [...dL, ...dq];
  };
  let y = [...s0.L, ...s0.q];
  const N = Math.round(T / h);
  for (let n = 0; n < N; n++) {
    const k1 = f(y);
    const k2 = f(y.map((v, i) => v + (h / 2) * k1[i]));
    const k3 = f(y.map((v, i) => v + (h / 2) * k2[i]));
    const k4 = f(y.map((v, i) => v + h * k3[i]));
    y = y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  return { L: [y[0], y[1], y[2]], q: [y[3], y[4], y[5], y[6]] };
}

const run = (s: RigidBodyState, I: Vec3, dt: number, N: number) => {
  for (let n = 0; n < N; n++) rigidBodyStep(s, I, dt);
  return s;
};

const I: Vec3 = [1, 2, 3];
const generic = (): RigidBodyState => ({ L: [0.6, -0.9, 1.1], q: normalize4([0.9, 0.2, -0.3, 0.25]) });
function normalize4(q: Quat): Quat {
  const n = Math.hypot(...q);
  return q.map((v) => v / n) as Quat;
}

describe('rigidBody helpers', () => {
  it('energy Σ Lᵢ²/(2Iᵢ), body angular velocity Lᵢ/Iᵢ, spatial L = R(q)·L', () => {
    const s = generic();
    expectRel(rigidBodyEnergy(s, I), 0.36 / 2 + 0.81 / 4 + 1.21 / 6, 4 * EPS, 'energy');
    expectVecNear(angularVelocity(s, I), [0.6, -0.45, 1.1 / 3], 4 * EPS, 'ω');
    expectVecNear(spatialAngularMomentum(s), apply(rot(s.q), s.L), 8 * EPS, 'R(q)·L');
    const out: Vec3 = [0, 0, 0];
    expect(spatialAngularMomentum(s, out)).toBe(out);
    expect(angularVelocity(s, I, out)).toBe(out);
  });
});

describe('rigidBodyStep', () => {
  it('spin about a principal axis is exact: q(t) = (cos(ωt/2), 0, 0, sin(ωt/2)), ω = L₃/I₃', () => {
    const s: RigidBodyState = { L: [0, 0, 2], q: [1, 0, 0, 0] };
    const dt = 0.01;
    const N = 1000;
    run(s, I, dt, N);
    const w = 2 / 3;
    const t = N * dt;
    // Each sub-flow is an exact rotation; round-off accumulates over N steps.
    expectVecNear(s.L, [0, 0, 2], N * 4 * EPS, 'L');
    expectVecNear(s.q, [Math.cos((w * t) / 2), 0, 0, Math.sin((w * t) / 2)], N * 8 * EPS, 'q');
  });

  it('conserves |L| and the spatial angular momentum R(q)·L component-wise to round-off', () => {
    const s = generic();
    const L0 = norm(s.L);
    const Ls0 = spatialAngularMomentum(s);
    const N = 20000;
    let worstNorm = 0;
    let worstSpatial = 0;
    let worstUnit = 0;
    for (let n = 0; n < N; n++) {
      rigidBodyStep(s, I, 0.01);
      worstNorm = Math.max(worstNorm, Math.abs(norm(s.L) - L0));
      worstUnit = Math.max(worstUnit, Math.abs(Math.hypot(...s.q) - 1));
      if (n % 50 === 0) {
        const Ls = spatialAngularMomentum(s);
        worstSpatial = Math.max(worstSpatial, norm([Ls[0] - Ls0[0], Ls[1] - Ls0[1], Ls[2] - Ls0[2]]));
      }
    }
    // Every sub-step is an exact rotation of L about a body axis together with the matching
    // rotation of the body, which leaves R(q)·L invariant: only round-off, worst case N·few·ε.
    expect(worstNorm).toBeLessThanOrEqual(N * 4 * EPS * L0);
    expect(worstUnit).toBeLessThanOrEqual(N * 4 * EPS);
    expect(worstSpatial).toBeLessThanOrEqual(N * 8 * EPS * L0);
  });

  it('keeps the energy bounded (O(dt²), no drift)', () => {
    const s = generic();
    const E0 = rigidBodyEnergy(s, I);
    const dt = 0.02;
    const dev: number[] = [];
    for (let n = 0; n < 50000; n++) {
      rigidBodyStep(s, I, dt);
      dev.push(Math.abs(rigidBodyEnergy(s, I) / E0 - 1));
    }
    const early = Math.max(...dev.slice(0, 5000));
    const late = Math.max(...dev.slice(45000));
    // A symmetric splitting is a symmetric (reversible) map preserving |L|: on the 2D sphere
    // |L| = const it behaves like a symplectic method, so the energy error is O(dt²) and bounded.
    // Splitting error constant ~ |ω|²·dt² with |ω|² = 0.36 + 0.2025 + 0.134 ≈ 0.70: ≈ 2.8e-4;
    // the 1e-3 bound allows a factor ≈ 3.5 for the unknown O(1) prefactor.
    expect(early).toBeLessThan(1e-3);
    expect(late).toBeLessThanOrEqual(1.25 * early);
    const halfDt = clone(generic());
    let devHalf = 0;
    for (let n = 0; n < 10000; n++) {
      rigidBodyStep(halfDt, I, dt / 2);
      devHalf = Math.max(devHalf, Math.abs(rigidBodyEnergy(halfDt, I) / E0 - 1));
    }
    // Over the same span (100 time units, ~ the early window), halving dt quarters the error.
    expect(observedOrder(early, devHalf)).toBeGreaterThan(1.7);
    expect(observedOrder(early, devHalf)).toBeLessThan(2.3);
  });

  it('is reversible: N steps with dt then N with −dt return to the start', () => {
    const s = generic();
    const s0 = clone(s);
    run(s, I, 0.03, 3000);
    run(s, I, -0.03, 3000);
    // Exact inverse in exact arithmetic; round-off over 6000 steps on a regular orbit.
    expectVecNear(s.L, s0.L, 1e-10 * norm(s0.L), 'L');
    expectVecNear(s.q, s0.q, 1e-10, 'q');
    const one = clone(s0);
    rigidBodyStep(one, I, 0.05);
    rigidBodyStep(one, I, -0.05);
    expectVecNear(one.L, s0.L, 32 * EPS, 'single step L');
    expectVecNear(one.q, s0.q, 32 * EPS, 'single step q');
  });

  it('agrees with an RK4 reference of Euler’s equations at second order (L and orientation)', () => {
    const s0 = generic();
    const T = 2;
    const ref = rk4Reference(s0, I, T, 1e-4); // RK4 error ~ (1e-4)⁴ ≈ 1e-16: exact for our purpose
    const Rref = rot(ref.q as Quat);
    const errs = [0.02, 0.01, 0.005].map((dt) => {
      const s = run(clone(s0), I, dt, Math.round(T / dt));
      const R = rot(s.q);
      const eR = Math.max(...R.map((v, i) => Math.abs(v - Rref[i])));
      return Math.max(norm([s.L[0] - ref.L[0], s.L[1] - ref.L[1], s.L[2] - ref.L[2]]), eR);
    });
    // Strang-type splitting: global error C·dt².
    expect(observedOrder(errs[0], errs[1])).toBeGreaterThan(1.8);
    expect(observedOrder(errs[0], errs[1])).toBeLessThan(2.2);
    expect(observedOrder(errs[1], errs[2])).toBeGreaterThan(1.9);
    expect(observedOrder(errs[1], errs[2])).toBeLessThan(2.1);
    // ‖ω‖·T ≈ 1.5 rad of rotation: C ≲ 1, so dt = 0.005 gives ≲ 1e-4.
    expect(errs[2]).toBeLessThan(1e-4);
  });

  it('symmetric top: body-frame L precesses at k = L₃·(1/I₃ − 1/I₁)', () => {
    const Isym: Vec3 = [2, 2, 1];
    const L0: Vec3 = [0.6, 0, 0.8];
    const kRate = 0.8 * (1 / 1 - 1 / 2);
    const T = 5;
    const exact: Vec3 = [0.6 * Math.cos(kRate * T), -0.6 * Math.sin(kRate * T), 0.8];
    const errs = [0.02, 0.01].map((dt) => {
      const s = run({ L: [...L0] as Vec3, q: [1, 0, 0, 0] }, Isym, dt, Math.round(T / dt));
      return norm([s.L[0] - exact[0], s.L[1] - exact[1], s.L[2] - exact[2]]);
    });
    // L₁ = L₁⁰·cos kt + L₂⁰·sin kt, L₂ = L₂⁰·cos kt − L₁⁰·sin kt, L₃ constant; second-order method.
    expect(errs[1]).toBeLessThan(1e-3);
    expect(observedOrder(errs[0], errs[1])).toBeGreaterThan(1.8);
  });
});

describe('Dzhanibekov effect (I = (1, 2, 3))', () => {
  const T = 300;
  const dt = 0.01;
  const signChanges = (L0: Vec3, axis: number) => {
    const s: RigidBodyState = { L: [...L0] as Vec3, q: [1, 0, 0, 0] };
    let changes = 0;
    let sign = Math.sign(s.L[axis]);
    let min = Infinity;
    let max = -Infinity;
    for (let n = 0; n < T / dt; n++) {
      rigidBodyStep(s, I, dt);
      const v = s.L[axis];
      min = Math.min(min, v);
      max = Math.max(max, v);
      if (Math.sign(v) !== 0 && Math.sign(v) !== sign) {
        changes++;
        sign = Math.sign(v);
      }
    }
    return { changes, min, max, Lnorm: norm(L0) };
  };

  it('a start near the intermediate axis flips L₂ back and forth', () => {
    const r = signChanges([0.01, 1, 0.01], 1);
    // Linearised growth rate near axis 2: λ = ω₂·√((I₂−I₁)(I₃−I₂)/(I₁I₃)) = 0.5/√3 ≈ 0.29, so a
    // perturbation of 1 % needs ~ 2·ln(100)/λ ≈ 32 time units per flip: ≳ 8 flips in 300.
    expect(r.changes).toBeGreaterThanOrEqual(6);
    // Full flips: L₂ swings to nearly ∓|L| (the separatrix passes through ±e₂).
    expect(r.max).toBeGreaterThan(0.95 * r.Lnorm);
    expect(r.min).toBeLessThan(-0.95 * r.Lnorm);
  });

  it('starts near the major or minor axis never flip', () => {
    expect(signChanges([1, 0.01, 0.01], 0).changes).toBe(0);
    expect(signChanges([0.01, 0.01, 1], 2).changes).toBe(0);
    // Larger wobble (20 %) about the stable axes still never flips.
    expect(signChanges([1, 0.2, 0.2], 0).changes).toBe(0);
    expect(signChanges([0.2, 0.2, 1], 2).changes).toBe(0);
  });
});
