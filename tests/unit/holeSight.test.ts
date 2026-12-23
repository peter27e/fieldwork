import { createContext, Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { EYE_PHI, HOLE_DT, HOLE_ORDER, type ItemSpec } from '../../src/modes/relativity/sim/holeModel';
import { HoleSight, type Sighting } from '../../src/modes/relativity/sim/holeSight';
import { HOLE_REGION, HoleSim } from '../../src/modes/relativity/sim/holeSim';

/** `see` with a time limit: a search that does not end would hang the whole run, and only a `vm` timeout can stop synchronous code. */
const box: { f: () => unknown } = { f: () => null };
createContext(box);
const call = new Script('f()');
const see = (sight: HoleSight, i: Parameters<HoleSight['see']>[0]): Sighting | null => {
  box.f = () => sight.see(i);
  return call.runInContext(box, { timeout: 1000 }) as Sighting | null;
};

const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;

const empty = () => {
  const sim = new HoleSim(HOLE_REGION);
  sim.clear();
  return { sim, sight: new HoleSight(sim) };
};
const clock = (r: number, phi = 0): ItemSpec => ({ kind: 'held', r, phi, speed: 0, angle: 0 });
const falling = (r: number, phi: number): ItemSpec => ({ kind: 'body', r, phi, speed: 0, angle: 0 });
const put = (sim: HoleSim, spec: ItemSpec): number => {
  const a = sim.add(spec);
  expect(a.ok).toBe(true);
  return a.id!;
};
const steps = (sim: HoleSim, n: number): void => { for (let i = 0; i < n; i++) sim.step(); };
const near = (got: number, want: number, tol: number, what = ''): void => {
  expect(Math.abs(got - want), `${what}: ${got} against ${want}`).toBeLessThanOrEqual(tol);
};
const staticD = (clockR: number, eyeR: number): number => Math.sqrt((1 - 2 / clockR) / (1 - 2 / eyeR));
/** PG time minus Schwarzschild time: dh/dr = √(2r)/(r − 2). */
const pgShift = (r: number): number => 2 * Math.sqrt(2 * r) + 2 * Math.log(Math.abs((Math.sqrt(r) - Math.SQRT2) / (Math.sqrt(r) + Math.SQRT2)));
/** Own time from rest at r0 down to r (cycloid). */
const fallTime = (r0: number, r: number): number => {
  const eta = Math.acos((2 * r) / r0 - 1);
  return Math.sqrt(r0 ** 3 / 8) * (eta + Math.sin(eta));
};

/**
 * Time T of light from radius `from` to radius `to`, the angle between them psi, by the shortest way. Own RK4 on u″ = 3u² − u with
 * dt/dφ = 1/(b·u²(1 − 2u)), 1/b² = u′² + u² − 2u³; the starting slope is found by bisection (a larger slope ends deeper).
 */
function delayOf(from: number, to: number, psi: number): number {
  const N = 2000;
  const h = psi / N;
  const shoot = (w0: number): { u: number; t: number } => {
    const u0 = 1 / from;
    const b = 1 / Math.sqrt(w0 * w0 + u0 * u0 - 2 * u0 ** 3);
    let y = [u0, w0, 0];
    const f = ([u, w]: number[]): number[] => [w!, 3 * u! * u! - u!, 1 / (b * u! * u! * (1 - 2 * u!))];
    for (let k = 0; k < N; k++) {
      const add = (d: number[], a: number) => y.map((v, i) => v + a * d[i]!);
      const k1 = f(y);
      const k2 = f(add(k1, h / 2));
      const k3 = f(add(k2, h / 2));
      const k4 = f(add(k3, h));
      y = y.map((v, i) => v + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!));
      if (!(y[0]! > 0)) return { u: -1, t: 0 };
      if (y[0]! >= 0.5) return { u: 1, t: 0 };
    }
    return { u: y[0]!, t: y[2]! };
  };
  let lo = -3;
  let hi = 3;
  for (let i = 0; i < 60; i++) {
    const m = 0.5 * (lo + hi);
    if (shoot(m).u > 1 / to) hi = m;
    else lo = m;
  }
  const end = shoot(0.5 * (lo + hi));
  near(end.u, 1 / to, 1e-10, 'own ray arrives');
  return end.t + pgShift(to) - pgShift(from);
}

describe('sight: a held clock and a held eye', () => {
  const cases: [string, number, number, number, number][] = [
    // eye r, lift, clock r, clock phi
    ['beside', 22, 30 * DEG, 4, -60 * DEG],
    ['deep, far side', 22, 30 * DEG, 2.4, 200 * DEG],
    ['farther out than the eye', 8, 0.3, 30, 50 * DEG],
    ['in line, between eye and hole', 20, 0, 6, EYE_PHI],
    ['in line, behind the eye', 6, 0, 25, EYE_PHI],
    ['the same radius', 10, 0, 10, 0],
    ['in line, behind the hole', 20, 0, 8, -EYE_PHI],
    ['near the horizon', 2.3, 0.2, 2.1, 0],
  ];
  for (const [name, re, lift, rc, phi] of cases) {
    it(`${name}: D = √((1 − 2/r_c)/(1 − 2/r_e)) and the reading is its own time when the light left`, () => {
      const { sim, sight } = empty();
      sim.setEye({ r: re, lift });
      const id = put(sim, clock(rc, phi));
      // cos of the angle between the two places
      const psi = Math.acos(Math.max(-1, Math.min(1, Math.cos(lift) * Math.cos(phi - EYE_PHI))));
      // radially Δt = Δr + 2 ln((r₂ − 2)/(r₁ − 2))
      const radial = Math.abs(re - rc) + 2 * Math.abs(Math.log((rc - 2) / (re - 2))) + pgShift(re) - pgShift(rc);
      const delay = psi < 1e-6 ? radial : delayOf(rc, re, psi);
      const first = see(sight, sim.item(id)!)!;
      expect(first.tau).toBe(0);
      // path tolerance 1e-10 per unit angle, grown by at most e^π near the photon sphere, and my RK4 at π/2000 (h⁴ = 6e-12)
      near(first.D, staticD(rc, re), 1e-7, 'D');
      for (const n of [100, 500, 900]) {
        steps(sim, n - sim.stepIndex);
        const s = see(sight, sim.item(id)!)!;
        near(s.D, staticD(rc, re), 1e-7, 'D');
        near(s.tau, Math.sqrt(1 - 2 / rc) * Math.max(0, sim.T - delay), 1e-6, `reading at T = ${sim.T}, delay ${delay}`);
        near(Math.hypot(...s.at), rc, 1e-9 * rc);
        near(Math.hypot(...s.n), 1, 1e-9);
      }
    });
  }
});

describe('sight: a falling clock seen from outside', () => {
  const run = (re: number, lift: number, rc: number, phi: number, T: number) => {
    const { sim, sight } = empty();
    sim.setEye({ r: re, lift });
    const id = put(sim, falling(rc, phi));
    const out: { T: number; s: Sighting }[] = [];
    while (sim.T < T) {
      steps(sim, 3);
      const s = see(sight, sim.item(id)!);
      expect(s).not.toBeNull();
      out.push({ T: sim.T, s: s! });
    }
    return out;
  };

  it('before its light arrives it is seen waiting, reading 0, with the D of a held clock', () => {
    const { sim, sight } = empty();
    sim.setEye({ r: 30, lift: 0 });
    const id = put(sim, falling(8, EYE_PHI));
    steps(sim, 60);
    const s = see(sight, sim.item(id)!)!;
    expect(s.tau).toBe(0);
    near(Math.hypot(...s.at), 8, 1e-12);
    near(s.D, staticD(8, 30), 1e-12);
  });

  for (const [name, re, lift, rc, phi] of [['radially', 16, 0, 8, EYE_PHI], ['as in “A clock falls”', 16, 20 * DEG, 8, -80 * DEG]] as const) {
    it(`${name}: the reading grows towards its own time at the horizon and never passes it`, () => {
      const seen = run(re, lift, rc, phi, 160);
      const limit = fallTime(rc, 2);
      let last = 0;
      for (const { T, s } of seen) {
        // readings come from a straight line between two entries 1/6 apart and a search that stops at 1e-4
        expect(s.tau, `T = ${T}`).toBeGreaterThanOrEqual(last - 2e-4);
        expect(s.tau, `T = ${T}`).toBeLessThanOrEqual(limit + 2e-3);
        expect(Math.hypot(...s.at)).toBeGreaterThan(2);
        last = s.tau;
      }
      near(last, limit, 2e-3, 'last reading');
    });

    it(`${name}: D falls to 0 like e^(−T/4)`, () => {
      const seen = run(re, lift, rc, phi, 130);
      const at = (T: number) => seen.find((q) => q.T >= T - 1e-9)!;
      // d ln D/dT = −1/4 up to terms of the order of D itself (D is proportional to r − 2 there)
      for (const [a, b] of [[70, 80], [80, 90], [90, 100], [100, 120]] as const) {
        const [p, q] = [at(a), at(b)];
        const slope = Math.log(q.s.D / p.s.D) / (q.T - p.T);
        near(slope, -0.25, 0.5 * p.s.D + 1e-3, `between T = ${a} (D = ${p.s.D}) and ${b} (D = ${q.s.D})`);
      }
    });
  }
});

describe('sight: an orbiting clock', () => {
  it('over one turn D averages to the ratio of the clock rates, and the reading advances accordingly', () => {
    // a radius whose period is a whole number of steps
    const N = 1000;
    const r = ((N * HOLE_DT) / TAU) ** (2 / 3);
    for (const [re, lift] of [[28, 50 * DEG], [14, 0.2]] as const) {
      const { sim, sight } = empty();
      sim.setEye({ r: re, lift });
      const id = put(sim, { kind: 'body', r, phi: 0, speed: 1 / Math.sqrt(r - 2), angle: Math.PI / 2 });
      steps(sim, 600); // longer than the light needs
      const first = see(sight, sim.item(id)!)!;
      let sum = 0;
      let s = first;
      for (let k = 0; k < N / 4; k++) {
        steps(sim, 4);
        s = see(sight, sim.item(id)!)!;
        sum += s.D;
      }
      const eyeRate = Math.sqrt(1 - 2 / re);
      // the chord's velocity is off by ±(Ω·dT)/2 = 3e-3 rad, odd about the middle: it cancels in the mean to (Ω·dT)² = 4e-5
      near(sum / (N / 4), Math.sqrt(1 - 3 / r) / eyeRate, 5e-5, 'mean D');
      // search stops at 1e-4 in T; reading linear in T on a circle
      near(s.tau - first.tau, Math.sqrt(1 - 3 / r) * N * HOLE_DT, 1e-3, 'reading over one period');
    }
  });
});

describe('sight: a falling eye', () => {
  it('radially, a clock held farther out: D = √(1 − 2/r_c)/(E + √(E² − 1 + 2/r)), through the horizon to the centre', () => {
    const { sim, sight } = empty();
    sim.setEye({ r: 12, lift: 0 });
    const id = put(sim, clock(20, EYE_PHI));
    sim.release();
    const E = Math.sqrt(1 - 2 / 12);
    let inside = 0;
    while (!sim.ended) {
      sim.step();
      if (sim.stepIndex % 4 && !sim.ended) continue;
      const r = sim.radius();
      const want = Math.sqrt(1 - 2 / 20) / (E + Math.sqrt(E * E - 1 + 2 / r));
      const s = see(sight, sim.item(id)!)!;
      // the eye's path is good to 3e-7, the light's ends are closed forms
      near(s.D, want, 1e-6, `D at r = ${r}`);
      if (r < 2) inside++;
    }
    expect(inside).toBeGreaterThan(3);
  });

  it('a clock outside stays visible from beside, through the horizon and to the centre', () => {
    const { sim, sight } = empty();
    sim.setEye({ r: 12, lift: 0.4 });
    const ids = [put(sim, clock(20, EYE_PHI + 1.2)), put(sim, clock(6, EYE_PHI - 2.5)), put(sim, clock(2.5, EYE_PHI + 0.5))];
    sim.release();
    const lost: string[] = [];
    while (!sim.ended && lost.length === 0) {
      sim.step();
      if (sim.stepIndex % 8 && !sim.ended) continue;
      for (const id of ids) {
        let s: Sighting | null = null;
        try {
          s = see(sight, sim.item(id)!);
        } catch (e) {
          lost.push(`r_c = ${sim.item(id)!.spec.r} at r = ${sim.radius()}, step ${sim.stepIndex}: ${String(e)}`);
        }
        if (!s || ![s.D, s.tau, ...s.n].every(Number.isFinite) || !(s.D > 0)) lost.push(`r_c = ${sim.item(id)!.spec.r} at r = ${sim.radius()}: ${JSON.stringify(s)}`);
      }
    }
    expect(lost.slice(0, 5)).toEqual([]);
  });

  it('a held eye never sees anything at r ≤ 2: a clock that fell in is seen where it was still outside', () => {
    const { sim, sight } = empty();
    sim.setEye({ r: 10, lift: 0.3 });
    const id = put(sim, falling(4, 1));
    while (sim.item(id)!.state === 'moving') sim.step();
    for (let k = 0; k < 40; k++) {
      steps(sim, 6);
      const s = see(sight, sim.item(id)!)!;
      expect(Math.hypot(...s.at)).toBeGreaterThan(2);
      expect(s.tau).toBeLessThanOrEqual(fallTime(4, 2) + 2e-3);
    }
  });

  it('light is not a clock', () => {
    const { sim, sight } = empty();
    const id = put(sim, { kind: 'light', r: 10, phi: 0, speed: 1, angle: 1 });
    expect(see(sight, sim.item(id)!)).toBeNull();
  });

  it('every preset, with the eye held, falling and in orbit: finite or unseen, never an exception', () => {
    const bad: string[] = [];
    for (const preset of HOLE_ORDER) {
      for (const how of ['held', 'fall', 'orbit'] as const) {
        const sim = new HoleSim(HOLE_REGION);
        sim.loadPreset(preset);
        if (!sim.items.some((i) => i.spec.kind !== 'light')) {
          sim.add(clock(5, 1));
          sim.add(falling(7, -2));
        }
        // held first: an eye that is in orbit already would not fall
        sim.hold();
        if (how === 'fall') expect(sim.release().ok).toBe(true);
        else if (how === 'orbit') sim.orbit();
        const sight = new HoleSight(sim);
        for (let k = 0; k < 16 && !sim.ended; k++) {
          // to the end of the fall for a falling eye, a while otherwise
          if (how === 'fall') {
            const goal = k < 15 ? sim.radius() * 0.72 : 0;
            for (let n = 0; n < 20000 && !sim.ended && sim.radius() > goal; n++) sim.step();
            expect(sim.ended || sim.radius() <= goal).toBe(true);
          } else steps(sim, 25);
          for (const i of sim.items) {
            try {
              const s = see(sight, i);
              if (s && !([s.D, s.tau, ...s.n, ...s.at].every(Number.isFinite) && s.D > 0 && s.tau >= 0)) bad.push(`${preset} ${how} r = ${sim.radius()} item ${i.id}: ${JSON.stringify(s)}`);
            } catch (e) {
              bad.push(`${preset} ${how} r = ${sim.radius()} item ${i.id}: ${String(e)}`);
              if (bad.length > 4) return expect(bad).toEqual([]);
            }
          }
        }
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
  }, 20000);
});

describe('sight: D is how fast the seen clock runs', () => {
  const cases: [string, ItemSpec, boolean, number][] = [
    // thing, eye falling, tolerance relative
    ['a held clock, eye held', clock(5, 1), false, 1e-6],
    ['an orbiting clock, eye held', { kind: 'body', r: 9, phi: 0, speed: 1 / Math.sqrt(7), angle: Math.PI / 2 }, false, 3e-3],
    ['a falling clock, eye held', falling(8, -80 * DEG), false, 3e-3],
    ['a held clock, eye falling', clock(9, 1), true, 1e-3],
    ['an orbiting clock, eye falling', { kind: 'body', r: 9, phi: 0, speed: 1 / Math.sqrt(7), angle: Math.PI / 2 }, true, 3e-3],
  ];
  for (const [name, spec, fall, tol] of cases) {
    it(name, () => {
      const { sim, sight } = empty();
      sim.setEye({ r: 16, lift: 20 * DEG });
      const id = put(sim, spec);
      steps(sim, 300);
      if (fall) sim.release();
      for (let k = 0; k < 12; k++) {
        steps(sim, 9);
        const a = see(sight, sim.item(id)!)!;
        const t0 = sim.time();
        steps(sim, 6);
        const mid = see(sight, sim.item(id)!)!;
        steps(sim, 6);
        const b = see(sight, sim.item(id)!)!;
        const dt = sim.time() - t0;
        // search stops at 1e-4 in T: the difference of two readings over dt. A body's velocity comes from the chord over one step, so D at one
        // point is off by up to acceleration·dT/2: Ω·dT/2 = 3e-3 on the orbit, dT/(2r²) for a fall. A clock held in place has neither.
        const r = Math.hypot(...mid.at);
        const chord = spec.kind !== 'body' ? tol : Math.max(tol, HOLE_DT / (2 * r * r));
        const search = spec.kind === 'body' || fall ? 2e-4 / dt : 0;
        near((b.tau - a.tau) / dt, (a.D + 4 * mid.D + b.D) / 6, chord * mid.D + search, `at r = ${sim.radius()}`);
        if (sim.radius() < 1) break;
      }
    });
  }
});
