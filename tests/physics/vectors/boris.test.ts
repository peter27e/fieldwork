import { describe, expect, it } from 'vitest';
import {
  borisInit,
  borisStep,
  gammaFromU,
  particleEnergy,
  synchronizedU,
} from '../../../src/physics/vectors/boris';
import { add, cross, dot, norm, normalize, perpendicular, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import {
  OUR_UNIVERSE,
  type Constants,
  type FieldSources,
  type ParticleState,
  type PointCharge,
  type Wire,
} from '../../../src/physics/vectors/types';
import { EPS, expectNear, expectRel, expectVecNear, fitCircle, observedOrder } from '../helpers';

const fields = (
  uniformE: Vec3 = [0, 0, 0],
  uniformB: Vec3 = [0, 0, 0],
  charges: PointCharge[] = [],
  wires: Wire[] = [],
): FieldSources => ({ charges, wires, uniformE, uniformB });

const state = (pos: Vec3, u: Vec3, q: number, m: number): ParticleState => ({
  pos: [pos[0], pos[1], pos[2]],
  u: [u[0], u[1], u[2]],
  q,
  m,
});

const gammaOf = (u: Vec3, c: number) => Math.sqrt(1 + dot(u, u) / (c * c));

/**
 * Gyrate in a uniform B and measure the orbit from the simulated positions only: a circle fit
 * in the plane ⟂ B gives radius and centre; the unwrapped polar angle about that centre gives
 * the mean angular velocity (signed, positive = counter-clockwise about +B).
 */
function gyrate(q: number, m: number, B: Vec3, u0: Vec3, c: number, omegaDt: number, orbits: number) {
  const k: Constants = { eps0: 1, c };
  const src = fields([0, 0, 0], B);
  const Bm = norm(B);
  const bHat = normalize(B);
  const e1 = perpendicular(bHat);
  const e2 = cross(bHat, e1);
  const gamma = gammaOf(u0, c);
  const Omega = (Math.abs(q) * Bm) / (gamma * m);
  const dt = omegaDt / Omega;
  const x0: Vec3 = [0.3, -0.2, 0.5];
  const s = state(x0, u0, q, m);
  borisInit(s, src, k, dt);
  const N = Math.ceil((orbits * 2 * Math.PI) / omegaDt);
  const xs: number[] = [];
  const ys: number[] = [];
  const along: number[] = [];
  for (let n = 0; n <= N; n++) {
    xs.push(dot(s.pos, e1));
    ys.push(dot(s.pos, e2));
    along.push(dot(s.pos, bHat));
    if (n < N) borisStep(s, src, k, dt);
  }
  const fit = fitCircle(xs, ys);
  let angle = 0;
  let prev = Math.atan2(ys[0] - fit.cy, xs[0] - fit.cx);
  for (let i = 1; i <= N; i++) {
    const a = Math.atan2(ys[i] - fit.cy, xs[i] - fit.cx);
    let d = a - prev;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    angle += d;
    prev = a;
  }
  // Expected guiding centre: x₀ + m·(u₀ × B)/(q·B²), projected on the plane.
  const gc = add(x0, scale(cross(u0, B), m / (q * Bm * Bm)));
  return {
    fit,
    omega: angle / (N * dt),
    Omega,
    gamma,
    dt,
    N,
    along,
    centre: [dot(gc, e1), dot(gc, e2)] as [number, number],
    uPar: dot(u0, bHat),
    uPerp: norm(sub(u0, scale(bHat, dot(u0, bHat)))),
    Bm,
  };
}

describe('gammaFromU', () => {
  it('is √(1 + |u|²/c²)', () => {
    expectRel(gammaFromU([3, 4, 12], 5), Math.sqrt(1 + 169 / 25), 4 * EPS, 'γ');
    expect(gammaFromU([0, 0, 0], 1)).toBe(1);
    // v = 0.6c ⇒ u = γv = 0.75c, γ = 1.25.
    expectRel(gammaFromU([0, 0.75, 0], 1), 1.25, 4 * EPS, 'γ at 0.6c');
  });
});

describe('cyclotron motion (non-relativistic)', () => {
  const cases = [
    { name: 'positive ion, B ∥ z', q: 1.5, m: 2, B: [0, 0, 0.8] as Vec3, v: [1e-3, 0, 4e-4] as Vec3 },
    { name: 'negative light particle, tilted B', q: -1, m: 0.3, B: [0.3, -0.5, 0.6] as Vec3, v: [2e-4, 6e-4, -3e-4] as Vec3 },
  ];
  for (const cs of cases) {
    for (const omegaDt of [0.02, 0.01]) {
      it(`${cs.name}: measured radius = m·v⊥/(|q|·B), Ω·dt = ${omegaDt}`, () => {
        const c = 1;
        // Proper velocity u = γ·v for the chosen 3-velocity (|v| ≲ 1e-3·c).
        const g = 1 / Math.sqrt(1 - dot(cs.v, cs.v));
        const u0 = scale(cs.v, g);
        const r = gyrate(cs.q, cs.m, cs.B, u0, c, omegaDt, 3);
        const bHat = normalize(cs.B);
        const vPerp = norm(sub(cs.v, scale(bHat, dot(cs.v, bHat))));
        const rL = (cs.m * vPerp) / (Math.abs(cs.q) * norm(cs.B));
        // Boris positions are the vertices of a regular polygon with circumradius
        // r·√(1 + (Ω·dt/2)²) ≈ r·(1 + (Ω·dt)²/8); a first-order half-step initialisation may change
        // |u| by another (Ω·dt)²/8. The relativistic factor γ − 1 ≈ |v|²/2 ≤ 5e-7.
        const tol = (omegaDt ** 2 / 4 + (g - 1)) * rL + 1e-12 * rL;
        expectNear(r.fit.r, rL, tol, 'Larmor radius');
      });
    }
  }

  it('gyrates in the right sense (clockwise about B for q > 0) around the right centre', () => {
    for (const q of [1, -1]) {
      const u0: Vec3 = [1e-3, 0, 0];
      const r = gyrate(q, 1, [0, 0, 1], u0, 1, 0.02, 2);
      // Angular velocity vector of the gyration is −q·B/(γ·m).
      expect(Math.sign(r.omega)).toBe(-Math.sign(q));
      const rL = 1e-3;
      // Centre of the discrete polygon: x₀ + (r_poly)·n̂ with r_poly − r = O((Ω·dt)²)·r.
      expectVecNear([r.fit.cx, r.fit.cy], r.centre, (0.02 ** 2 / 4) * rL + 1e-12, 'guiding centre');
    }
  });

  it('moves along B at constant speed u∥/γ, unaffected by the magnetic force', () => {
    const r = gyrate(-1, 0.3, [0.3, -0.5, 0.6], [2e-4, 6e-4, -3e-4], 1, 0.02, 2);
    const vPar = r.uPar / r.gamma;
    for (let n = 0; n <= r.N; n += 37) {
      // Each drift adds dt·u∥/γ exactly (u∥ is untouched by a rotation about B): round-off only.
      expectNear(r.along[n] - r.along[0], n * r.dt * vPar, 1e-12 * (1 + Math.abs(n * r.dt * vPar)), `z(t_${n})`);
    }
  });
});

describe('cyclotron motion (relativistic, v = 0.9c)', () => {
  it('radius γ·m·v/(|q|·B) and angular frequency |q|·B/(γ·m)', () => {
    const v = 0.9;
    const g = 1 / Math.sqrt(1 - v * v);
    const u0: Vec3 = [0, g * v, 0];
    const q = 2;
    const m = 1.5;
    const B: Vec3 = [0, 0, 0.7];
    for (const omegaDt of [0.02, 0.01]) {
      const r = gyrate(q, m, B, u0, 1, omegaDt, 3);
      const rRel = (g * m * v) / (q * 0.7);
      // Same polygon argument as above; no non-relativistic approximation this time.
      expectNear(r.fit.r, rRel, (omegaDt ** 2 / 4) * rRel + 1e-12, 'relativistic radius');
      // Boris turns by 2·atan(Ω·dt/2) per step: mean rate Ω·(1 − (Ω·dt)²/12 + …).
      const Omega = (q * 0.7) / (g * m);
      expectNear(Math.abs(r.omega), Omega, (omegaDt ** 2 / 12) * 1.01 * Omega + 1e-12, 'relativistic frequency');
      // The non-relativistic radius would be off by γ ≈ 2.29: make sure we are not near it.
      expect(Math.abs(r.fit.r - rRel / g)).toBeGreaterThan(0.5 * rRel);
    }
  });

  it('at a fixed u the radius scales with c only through γ ("What if c?")', () => {
    const u0: Vec3 = [0.5, 0, 0];
    for (const c of [1, 0.5, 2]) {
      const r = gyrate(1, 1, [0, 0, 1], u0, c, 0.01, 2);
      // r = m·|u⊥|/(|q|·B) is independent of c; the frequency is |q|·B/(γ·m) with γ = √(1 + u²/c²).
      expectNear(r.fit.r, 0.5, (0.01 ** 2 / 4) * 0.5 + 1e-12, `radius, c = ${c}`);
      const Omega = 1 / gammaOf(u0, c);
      expectNear(Math.abs(r.omega), Omega, (0.01 ** 2 / 12) * 1.01 * Omega + 1e-12, `frequency, c = ${c}`);
    }
  });
});

describe('conservation in a pure magnetic field', () => {
  it('|u| and the energy are conserved to round-off over 20 000 steps', () => {
    const k = OUR_UNIVERSE;
    const src = fields([0, 0, 0], [0.2, -0.4, 0.9]);
    const s = state([0, 0, 0], [0.3, 0.4, -0.2], -1.3, 0.7);
    const dt = 0.05;
    borisInit(s, src, k, dt);
    const u0 = norm(s.u);
    const E0 = particleEnergy(s, src, k, dt);
    const N = 20000;
    let worstU = 0;
    let worstE = 0;
    for (let n = 0; n < N; n++) {
      borisStep(s, src, k, dt);
      worstU = Math.max(worstU, Math.abs(norm(s.u) / u0 - 1));
      if (n % 100 === 0) worstE = Math.max(worstE, Math.abs(particleEnergy(s, src, k, dt) / E0 - 1));
    }
    // A Boris rotation is norm-preserving in exact arithmetic; each step adds a few ε of
    // round-off, accumulated at worst linearly: N·4ε ≈ 1.8e-11.
    expect(worstU).toBeLessThanOrEqual(4 * EPS * N);
    // Energy (γ − 1)·m·c² ≈ 0.08·m·c² here, so it inherits |u|’s relative accuracy (×(γ+1)/γ·…).
    expect(worstE).toBeLessThanOrEqual(16 * EPS * N);
  });
});

describe('E × B drift', () => {
  it('non-relativistic (|E| ≪ c·|B|): starting from rest the guiding centre moves at E×B/B²', () => {
    const k = OUR_UNIVERSE;
    for (const q of [1, -1]) {
      const E: Vec3 = [1e-3, 0, 0];
      const B: Vec3 = [0, 0, 1];
      const src = fields(E, B);
      const s = state([0, 0, 0], [0, 0, 0], q, 1);
      const dt = 0.1;
      const T = 2 * Math.PI * 400;
      const N = Math.round(T / dt);
      borisInit(s, src, k, dt);
      // Least-squares slope of the position against time.
      let st = 0, stt = 0, sx = 0, sy = 0, stx = 0, sty = 0;
      for (let n = 0; n <= N; n++) {
        const t = n * dt;
        st += t;
        stt += t * t;
        sx += s.pos[0];
        sy += s.pos[1];
        stx += t * s.pos[0];
        sty += t * s.pos[1];
        if (n < N) borisStep(s, src, k, dt);
      }
      const M = N + 1;
      const den = M * stt - st * st;
      const vx = (M * stx - st * sx) / den;
      const vy = (M * sty - st * sy) / den;
      const vd = cross(E, B); // /B² = 1 ⇒ (0, −1e-3, 0), the same for both signs of q
      // The gyration (amplitude r_g = v_d/Ω = 1e-3 per component) biases a least-squares slope over
      // [0, T] by ≤ r_g·(T/Ω + 2/Ω²)/(T³/12) ≈ 12·r_g/(Ω·T²) ≈ 1.9e-9 (|∫(t − T/2)·sin(Ωt + φ) dt| ≤
      // T/Ω + 2/Ω², ∫(t − T/2)² dt = T³/12). The exact drift is E×B/B² even relativistically (the
      // motion is periodic in the drift frame), so the 3e-9 budget leaves room for Boris' O(dt²) error.
      expectNear(vx, vd[0], 1e-9 + 2e-6 * 1e-3, `drift x (q = ${q})`);
      expectNear(vy, vd[1], 1e-9 + 2e-6 * 1e-3, `drift y (q = ${q})`);
    }
  });

  it('relativistic (v_d = 0.6c): a particle launched at the drift velocity moves in a straight line', () => {
    // In the frame moving at v_d = E×B/B² the electric field vanishes, so u = γ_d·v_d is an exact
    // uniform motion. Boris rotates with γ of the half-kicked u⁻, which exceeds γ_d by
    // (q·E·dt/(2m))²/(2γ_d) relative; this mismatch drives a small gyration whose amplitude is of
    // that relative size times the drift length per gyration.
    const k = OUR_UNIVERSE;
    const E: Vec3 = [0.6, 0, 0];
    const B: Vec3 = [0, 0, 1];
    const src = fields(E, B);
    const vd: Vec3 = [0, -0.6, 0];
    const gd = 1.25;
    for (const dt of [0.02, 0.01]) {
      const s = state([0, 0, 0], scale(vd, gd), 1, 1);
      borisInit(s, src, k, dt);
      const N = Math.round(50 / dt);
      let worst = 0;
      for (let n = 1; n <= N; n++) {
        borisStep(s, src, k, dt);
        worst = Math.max(worst, norm(sub(s.pos, scale(vd, n * dt))));
      }
      const mismatch = (0.6 * dt) ** 2 / 4 / (2 * gd); // relative γ mismatch
      // Gyration in the drift frame: velocity ~ mismatch·c, radius ~ mismatch·c·γ/Ω; allow the
      // displacement to reach a few radii plus a linear-in-time phase error (50 time units).
      const bound = 10 * mismatch * 50 + 1e-12;
      expect(worst, `dt = ${dt}`).toBeLessThanOrEqual(bound);
    }
  });
});

describe('uniform electric field (hyperbolic motion)', () => {
  for (const c of [1, 0.5]) {
    it(`u(t) = q·E·t/m exactly and x(t) = (m·c²/(qE))·(√(1 + (qEt/(mc))²) − 1) at O(dt²), c = ${c}`, () => {
      const k: Constants = { eps0: 1, c };
      const E = 0.5;
      const q = 1;
      const m = 1;
      const src = fields([E, 0, 0]);
      const T = 4;
      const xExact = ((m * c * c) / (q * E)) * (Math.sqrt(1 + ((q * E * T) / (m * c)) ** 2) - 1);
      const errs: number[] = [];
      for (const N of [200, 400, 800]) {
        const dt = T / N;
        const s = state([0, 0, 0], [0, 0, 0], q, m);
        borisInit(s, src, k, dt);
        let vmax = 0;
        for (let n = 0; n < N; n++) {
          const before = s.pos[0];
          borisStep(s, src, k, dt);
          vmax = Math.max(vmax, (s.pos[0] - before) / dt);
        }
        expect(vmax).toBeLessThan(c);
        // Pure E: every kick adds exactly q·E·dt/m, so the synchronised u is exact (round-off).
        const u = synchronizedU(s, src, k, dt);
        expectVecNear(u, [(q * E * T) / m, 0, 0], 4 * N * EPS * 2, 'u(T)');
        errs.push(Math.abs(s.pos[0] - xExact));
        // Energy (γ − 1)·m·c² − q·E·x: γ is exact, so its error is exactly −q·E·(x − x_exact).
        const W = particleEnergy(s, src, k, dt);
        expectNear(W, -q * E * (s.pos[0] - xExact), 1e-12 * m * c * c * 10, 'energy error = −qE·Δx');
        expectNear(s.pos[1], 0, 0, 'no sideways motion (y)');
        expectNear(s.pos[2], 0, 0, 'no sideways motion (z)');
      }
      // Drift = midpoint rule for ∫ u/γ dt: second order.
      expect(observedOrder(errs[0], errs[1])).toBeGreaterThan(1.9);
      expect(observedOrder(errs[0], errs[1])).toBeLessThan(2.1);
      expect(observedOrder(errs[1], errs[2])).toBeGreaterThan(1.9);
      expect(observedOrder(errs[1], errs[2])).toBeLessThan(2.1);
    });
  }

  it('pushes a negative charge against E', () => {
    const src = fields([0, 0.3, 0]);
    const s = state([0, 0, 0], [0, 0, 0], -1, 1);
    borisInit(s, src, OUR_UNIVERSE, 0.01);
    for (let n = 0; n < 10; n++) borisStep(s, src, OUR_UNIVERSE, 0.01);
    expect(s.pos[1]).toBeLessThan(0);
    expect(s.u[1]).toBeLessThan(0);
  });
});

describe('borisInit and synchronizedU', () => {
  it('pure E: u(t) → u(t) − (q·dt/(2m))·E exactly; synchronizedU undoes it', () => {
    const src = fields([0.2, -0.4, 0.1]);
    const s = state([1, 2, 3], [0.1, 0.2, 0.3], 1.5, 0.5);
    const dt = 0.04;
    borisInit(s, src, OUR_UNIVERSE, dt);
    const h = (1.5 * dt) / (2 * 0.5);
    expectVecNear(s.u, [0.1 - h * 0.2, 0.2 + h * 0.4, 0.3 - h * 0.1], 4 * EPS, 'u(t − dt/2)');
    expectVecNear(s.pos, [1, 2, 3], 0, 'position unchanged');
    expectVecNear(synchronizedU(s, src, OUR_UNIVERSE, dt), [0.1, 0.2, 0.3], 8 * EPS, 'synchronised u');
  });

  it('pure B: rotates u back by Ω·dt/2 (to O(dt³)) about B, keeping |u| to O(dt²)', () => {
    const src = fields([0, 0, 0], [0, 0, 1]);
    const u0: Vec3 = [0.5, 0, 0];
    const s = state([0, 0, 0], u0, 1, 1);
    const dt = 0.1;
    borisInit(s, src, OUR_UNIVERSE, dt);
    const Omega = 1 / gammaOf(u0, 1);
    const alpha = (Omega * dt) / 2;
    // q > 0 turns clockwise about +z, so going back in time turns counter-clockwise.
    const angle = Math.atan2(s.u[1], s.u[0]);
    expectNear(angle, alpha, alpha ** 3, 'half-step rotation angle');
    expectNear(norm(s.u), 0.5, 0.5 * (alpha ** 2 / 2), '|u| after init');
    expectNear(s.u[2], 0, 0, 'u_z stays zero');
  });
});

describe('Coulomb orbit (energy without secular drift)', () => {
  it('energy error stays bounded: late-orbit envelope no larger than early-orbit envelope', () => {
    const k = OUR_UNIVERSE;
    const Q: PointCharge = { pos: [0, 0, 0], q: 1, radius: 0.01 };
    const src = fields([0, 0, 0], [0, 0, 0], [Q]);
    const q = -1;
    const m = 100;
    const mu = Math.abs(q * Q.q) / (4 * Math.PI * k.eps0 * m);
    const r0 = 1;
    const v0 = 0.8 * Math.sqrt(mu / r0);
    // Kepler period from vis-viva (the orbit is non-relativistic, v ≈ 0.02c–0.05c).
    const a = -mu / (2 * (v0 * v0 / 2 - mu / r0));
    const P = 2 * Math.PI * Math.sqrt(a ** 3 / mu);
    const stepsPerOrbit = 400;
    const dt = P / stepsPerOrbit;
    const s = state([r0, 0, 0], [0, v0 / Math.sqrt(1 - v0 * v0), 0], q, m);
    borisInit(s, src, k, dt);
    const W0 = particleEnergy(s, src, k, dt);
    const orbits = 40;
    const dev: number[] = [];
    for (let n = 0; n < orbits * stepsPerOrbit; n++) {
      borisStep(s, src, k, dt);
      dev.push(Math.abs(particleEnergy(s, src, k, dt) - W0));
    }
    const early = Math.max(...dev.slice(0, 5 * stepsPerOrbit));
    const late = Math.max(...dev.slice((orbits - 5) * stepsPerOrbit));
    // Pure E Boris is the Störmer–Verlet method, which is symplectic: the energy error is an O(dt²)
    // oscillation tied to the orbital phase, with no secular growth. Orbits precess slightly
    // (relativity), so envelopes may differ a little: allow 25 %.
    expect(late).toBeLessThanOrEqual(1.25 * early);
    // Size: Verlet energy error ~ (Ω_peri·dt)²·|kinetic energy at pericentre|, with
    // Ω_peri = h/r_p² (h = r₀·v₀, r_p from the orbit); allow a factor of 2.
    const rp = 2 * a - r0;
    const vp = (r0 * v0) / rp;
    const bound = 2 * ((vp / rp) * dt) ** 2 * (0.5 * m * vp * vp);
    expect(early).toBeLessThanOrEqual(bound);
    expect(early).toBeGreaterThan(0);
  });
});

describe('time reversal', () => {
  const k = OUR_UNIVERSE;
  const src = fields(
    [1e-3, 0, 0],
    [0, 0, 0.02],
    [{ pos: [0, 0, 0], q: 1, radius: 0.05 }],
    [{ point: [2, 0, 0], dir: [0, 1, 0], current: 0.5, radius: 0.05 }],
  );

  it('a single step with −dt exactly undoes a step with dt', () => {
    const s = state([1, 0.2, 0.1], [0.001, 0.02, 0.003], -1, 100);
    const dt = 0.3;
    borisInit(s, src, k, dt);
    const p0 = [...s.pos];
    const u0 = [...s.u];
    borisStep(s, src, k, dt);
    borisStep(s, src, k, -dt);
    // A handful of operations each way.
    expectVecNear(s.pos, p0, 16 * EPS * 2, 'position');
    expectVecNear(s.u, u0, 16 * EPS * 0.03, 'u');
  });

  it('N steps forward then N backward return to the start (relative 1e-10)', () => {
    const s = state([1, 0, 0.1], [0, 0.02, 0.003], -1, 100);
    const dt = 0.3;
    borisInit(s, src, k, dt);
    const p0: Vec3 = [...s.pos] as Vec3;
    const u0: Vec3 = [...s.u] as Vec3;
    const N = 3000;
    let travelled = 0;
    for (let n = 0; n < N; n++) {
      const before: Vec3 = [...s.pos] as Vec3;
      borisStep(s, src, k, dt);
      travelled += norm(sub(s.pos, before));
    }
    expect(travelled).toBeGreaterThan(10); // a real excursion, several orbits
    for (let n = 0; n < N; n++) borisStep(s, src, k, -dt);
    // Exact inverse in exact arithmetic; 2N steps of round-off on a regular (non-chaotic) orbit
    // grow at most polynomially: 2N·ε ≈ 1.3e-12 times a modest amplification.
    expectVecNear(s.pos, p0, 1e-10 * norm(p0), 'position after round trip');
    expectVecNear(s.u, u0, 1e-10 * norm(u0), 'u after round trip');
  });
});
