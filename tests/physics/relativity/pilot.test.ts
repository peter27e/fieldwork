import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { thrustStep, type Pilot } from '../../../src/physics/relativity/pilot';
import { EPS, expectNear, expectRel, expectVecNear, mulberry32, randomUnitVector, uniform } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const gammaU = (u: Vec3): number => Math.sqrt(1 + dot(u, u));

const pilot = (u: Vec3 = [0, 0, 0], x: Vec3 = [0, 0, 0], t = 0, tau = 0): Pilot => ({ x: [...x], u: [...u], t, tau });

/**
 * Integrates the equation of motion with RK4 in the stars' frame. State: (t, x), 4-velocity U, 4-acceleration A. A thrust that
 * keeps its direction for the pilot has A carried along without rotation (Fermi–Walker): dA/dτ = a²·U. The start value of A is
 * (0, a) taken out of the pilot's rest frame with the pure boost of the start: A⁰ = u·a, A = a + u(u·a)/(γ + 1).
 */
function integrate(p: Pilot, a: Vec3, dtau: number, steps: number): Pilot {
  const g = gammaU(p.u);
  const ua = dot(p.u, a);
  const a2 = dot(a, a);
  let y = [p.t, ...p.x, g, ...p.u, ua, ...a.map((ai, i) => ai + (p.u[i] * ua) / (g + 1))];
  const f = (s: number[]): number[] => [s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11], a2 * s[4], a2 * s[5], a2 * s[6], a2 * s[7]];
  const h = dtau / steps;
  const plus = (s: number[], k: number[], w: number): number[] => s.map((v, i) => v + w * k[i]);
  for (let n = 0; n < steps; n++) {
    const k1 = f(y);
    const k2 = f(plus(y, k1, h / 2));
    const k3 = f(plus(y, k2, h / 2));
    const k4 = f(plus(y, k3, h));
    y = y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  return { t: y[0], x: [y[1], y[2], y[3]], u: [y[5], y[6], y[7]], tau: p.tau + dtau };
}

/**
 * For |a|·dτ ≤ 3 and 4000 steps: truncation s·h⁴/120 ≤ 10⁻¹⁴ relative; round-off at most 4000·ε ≈ 10⁻¹² relative. Times the
 * size of the numbers.
 */
const RK_REL = 5e-12;

function expectPilot(got: Pilot, want: Pilot, tol: number, what: string): void {
  expectNear(got.t, want.t, tol, `${what}: t`);
  expectNear(got.tau, want.tau, tol, `${what}: tau`);
  expectVecNear(got.x, want.x, tol, `${what}: x`);
  expectVecNear(got.u, want.u, tol, `${what}: u`);
}

const size = (p: Pilot): number => 1 + Math.abs(p.t) + len(p.x) + gammaU(p.u);

// ---------------------------------------------------------------- tests

describe('thrustStep: hyperbolic motion', () => {
  it('from rest: t = sinh(aτ)/a, x = (cosh(aτ) − 1)/a, u = sinh(aτ)', () => {
    const a = 0.7;
    const dtau = 2.5;
    const p = pilot();
    thrustStep(p, [0, a, 0], dtau);
    const s = a * dtau;
    const tol = 32 * EPS * Math.cosh(s);
    expectNear(p.t, Math.sinh(s) / a, tol, 't');
    expectVecNear(p.x, [0, (2 * Math.sinh(s / 2) ** 2) / a, 0], tol, 'x');
    expectVecNear(p.u, [0, Math.sinh(s), 0], tol, 'u');
    expectNear(p.tau, dtau, 0, 'tau');
  });

  it('matches the integrated equation of motion from any starting velocity', () => {
    const rand = mulberry32(5);
    for (let i = 0; i < 40; i++) {
      const u0 = times(randomUnitVector(rand), uniform(rand, 0, 5));
      const a = times(randomUnitVector(rand), uniform(rand, 0.1, 1.5));
      const start = pilot(u0, [uniform(rand, -5, 5), 1, -2], 3, 7);
      const dtau = uniform(rand, 0.1, 2);
      const want = integrate(start, a, dtau, 4000);
      const p = pilot(start.u, start.x, start.t, start.tau);
      thrustStep(p, a, dtau);
      // γ(u₀) ≤ 5.1 enters twice through the boosts.
      expectPilot(p, want, RK_REL * size(want) * gammaU(u0), `case ${i}`);
    }
  });

  it('turns the 4-velocity by the rapidity |a|·dτ, whatever the starting velocity', () => {
    const rand = mulberry32(9);
    for (let i = 0; i < 20; i++) {
      const u0 = times(randomUnitVector(rand), uniform(rand, 0, 20));
      const a = times(randomUnitVector(rand), uniform(rand, 0, 2));
      const p = pilot(u0);
      thrustStep(p, a, 1.5);
      const g0 = gammaU(u0);
      const g1 = gammaU(p.u);
      // γ₀γ₁ − u₀·u₁ is the same in every frame. It is a difference of numbers of size γ₀γ₁.
      expectNear(g0 * g1 - dot(u0, p.u), Math.cosh(len(a) * 1.5), 64 * EPS * g0 * g1 * g0, 'u₀·u₁');
    }
  });

  it('is exact for a very large step', () => {
    const p = pilot();
    thrustStep(p, [2, 0, 0], 20); // aτ = 40
    // sinh and cosh multiply the round-off of their argument by 40.
    expectRel(p.u[0], Math.sinh(40), 256 * EPS, 'u');
    expectRel(p.x[0], (Math.cosh(40) - 1) / 2, 256 * EPS, 'x');
    expectRel(p.t, Math.sinh(40) / 2, 256 * EPS, 't');
    expectNear(p.tau, 20, 0, 'tau');
  });

  it('one large step is the same as many small ones along the velocity', () => {
    const a: Vec3 = [0.6, -0.8, 0];
    const once = pilot(times(a, 0.5));
    const many = pilot(times(a, 0.5));
    thrustStep(once, a, 3);
    for (let i = 0; i < 300; i++) thrustStep(many, a, 0.01);
    // 300 steps, each with a few ε of numbers that grow to cosh(3.5) ≈ 17, times γ for the boosts.
    expectPilot(many, once, 300 * 16 * EPS * size(once) * 20, '300 steps');
  });

  it('braking with −a brings the velocity back', () => {
    const p = pilot([0, 0, 0.3]);
    thrustStep(p, [0, 0, 1], 4);
    thrustStep(p, [0, 0, -1], 4);
    // Passes γ ≈ 40 on the way; the boost loses γ² there.
    expectVecNear(p.u, [0, 0, 0.3], 64 * EPS * 40 ** 2, 'u');
    expectNear(p.tau, 8, 0, 'tau');
  });

  it('can brake through rest and fly back', () => {
    const start = pilot([2, 0, 0]);
    const want = integrate(start, [-1, 0, 0], 3, 4000);
    const p = pilot([2, 0, 0]);
    thrustStep(p, [-1, 0, 0], 3);
    expect(p.u[0]).toBeLessThan(0);
    expectPilot(p, want, RK_REL * 20, 'reverse');
  });
});

describe('thrustStep: small and zero thrust', () => {
  it('a = 0 coasts exactly', () => {
    for (const u of [[0, 0, 0], [0.75, 0, 0], [30, -40, 5]] as Vec3[]) {
      const g = gammaU(u);
      const p = pilot(u, [1, 2, 3], 4, 5);
      thrustStep(p, [0, 0, 0], 10);
      // The two boosts cost a few εγ².
      const tol = 64 * EPS * g * g * (10 * g + 4);
      expectPilot(p, { u, x: [1 + 10 * u[0], 2 + 10 * u[1], 3 + 10 * u[2]], t: 4 + 10 * g, tau: 15 }, tol, `coast ${u}`);
    }
  });

  it('keeps full relative accuracy for very small thrust', () => {
    for (const a of [1e-6, 1e-12, 1e-30, 1e-100]) {
      const p = pilot();
      thrustStep(p, [a, 0, 0], 2);
      // Series: x = aτ²/2·(1 + (aτ)²/12), u = aτ·(1 + (aτ)²/6), t = τ·(1 + (aτ)²/6); the next terms are below 10⁻²⁴.
      const s2 = (2 * a) ** 2;
      expectRel(p.x[0], 2 * a * (1 + s2 / 12), 16 * EPS, `x for a = ${a}`);
      expectRel(p.u[0], 2 * a * (1 + s2 / 6), 16 * EPS, `u for a = ${a}`);
      expectRel(p.t, 2 * (1 + s2 / 6), 16 * EPS, `t for a = ${a}`);
    }
  });

  it('a small thrust on a moving pilot changes the coasting motion by the small amount', () => {
    const start = pilot([0, 1.5, 0]);
    const a: Vec3 = [1e-7, 2e-7, 0];
    const want = integrate(start, a, 2, 4000);
    const p = pilot([0, 1.5, 0]);
    thrustStep(p, a, 2);
    expectPilot(p, want, RK_REL * size(want), 'small thrust');
    expectNear(p.u[0], 2e-7, 1e-13, 'sideways u'); // next term is of order a²
  });

  it('a step of no time changes nothing', () => {
    const p = pilot([1, -2, 0.5], [3, 4, 5], 6, 7);
    thrustStep(p, [1, 1, 1], 0);
    expectPilot(p, pilot([1, -2, 0.5], [3, 4, 5], 6, 7), 64 * EPS * 6, 'dτ = 0');
  });

  it('leaves the thrust alone', () => {
    const a: Vec3 = [0.1, 0.2, 0.3];
    thrustStep(pilot([1, 0, 0]), a, 1);
    expect(a).toEqual([0.1, 0.2, 0.3]);
  });
});
