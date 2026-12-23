import { describe, expect, it } from 'vitest';
import { fromFile, toFile } from '../../src/app/sceneFile';
import type { Region } from '../../src/physics/core/region';
import {
  DISK_INNER, HOLE_CHALLENGE_ORDER, HOLE_DT, HOLE_ORDER, HOLE_SETTINGS, inPlane, LIGHT_TURNS, MAX_ITEMS, MAX_MASS, MAX_PUSH, MAX_R, MAX_SPEED, MIN_MASS, MIN_R, RATE_GOAL,
  type ItemSpec,
} from '../../src/modes/relativity/sim/holeModel';
import { HOLE_REGION, HoleSim, PAST, PAST_ENTRIES, type Item } from '../../src/modes/relativity/sim/holeSim';

const EPS = Number.EPSILON;
const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;
const C = 299792458;
const GM_SUN = 1.32712440018e20;
/** Where the fall ends (contract). */
const CENTRE = 0.02;

const make = () => {
  const passed: string[] = [];
  const sim = new HoleSim(HOLE_REGION, { passed: (id) => passed.push(id) });
  return { sim, passed };
};
const steps = (sim: HoleSim, n: number): void => { for (let i = 0; i < n; i++) sim.step(); };
const until = (sim: HoleSim, done: () => boolean, max = 40000): void => {
  for (let i = 0; i < max && !done(); i++) sim.step();
  expect(done()).toBe(true);
};
const body = (r: number, speed: number, angle = 90, phi = 0): ItemSpec => ({ kind: 'body', r, phi: phi * DEG, speed, angle: angle * DEG });
const light = (r: number, angle: number, phi = 0): ItemSpec => ({ kind: 'light', r, phi: phi * DEG, speed: 1, angle: angle * DEG });
const clock = (r: number, phi = 0): ItemSpec => ({ kind: 'held', r, phi: phi * DEG, speed: 0, angle: 0 });
/** One thing in an otherwise empty scene, the eye held at r = 28. */
const one = (spec: ItemSpec) => {
  const m = make();
  m.sim.clear();
  const a = m.sim.add(spec);
  expect(a.ok).toBe(true);
  return { ...m, item: (): Item => m.sim.item(a.id!)! };
};
const snapshot = (sim: HoleSim) => ({ setup: sim.serialize(), run: sim.running(), revision: sim.revision });
const near = (got: number, want: number, tol: number, what = ''): void => {
  expect(Math.abs(got - want), `${what}: ${got} against ${want}`).toBeLessThanOrEqual(tol);
};
const circular = (r: number): number => 1 / Math.sqrt(r - 2);

/** Own time from rest at r0 down to r: the cycloid r = r0(1 + cos η)/2, τ = √(r0³/8)(η + sin η). */
const fallTime = (r0: number, r: number): number => {
  const eta = Math.acos((2 * r) / r0 - 1);
  return Math.sqrt(r0 ** 3 / 8) * (eta + Math.sin(eta));
};

/** Schwarzschild orbit in the angle: u″ = −u + 1/L² + 3u², dτ/dφ = r²/L, dt/dφ = E·dτ/dφ/(1 − 2/r). Own RK4. */
function orbitStep(s: number[], h: number, E: number, L: number): number[] {
  const f = (y: number[]): number[] => {
    const [u, w] = y as [number, number];
    const own = 1 / (L * u * u);
    return [w, -u + 1 / (L * L) + 3 * u * u, own, (E * own) / (1 - 2 * u)];
  };
  const add = (k: number[], a: number): number[] => s.map((v, i) => v + a * k[i]!);
  const k1 = f(s);
  const k2 = f(add(k1, h / 2));
  const k3 = f(add(k2, h / 2));
  const k4 = f(add(k3, h));
  return s.map((v, i) => v + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!));
}

/** Energy and angular momentum of a throw from r with speed v at `angle` to the outward direction, measured at rest there. */
function constants(r: number, v: number, angle: number): { E: number; L: number; u1: number } {
  const g = 1 / Math.sqrt(1 - v * v);
  const L = r * g * v * Math.sin(angle);
  const E = g * Math.sqrt(1 - 2 / r);
  // ṙ = √f·γ·v·cos and u′ = −ṙ/L
  return { E, L, u1: (-Math.sqrt(1 - 2 / r) * g * v * Math.cos(angle)) / L };
}

/** PG time minus Schwarzschild time: dh/dr = √(2r)/(r − 2). */
const pgShift = (r: number): number => 2 * Math.sqrt(2 * r) + 2 * Math.log(Math.abs((Math.sqrt(r) - Math.SQRT2) / (Math.sqrt(r) + Math.SQRT2)));

describe('hole: the eye held', () => {
  it('own time is √(1 − 2/r)·T and the thrust is GM/(r²·√(1 − 2/r))', () => {
    for (const r of [MIN_R, 2.5, 6, 28, MAX_R]) {
      const { sim } = make();
      sim.setEye({ r });
      const tau0 = sim.time();
      steps(sim, 600);
      // 600 additions, each good to half a unit of roundoff
      near(sim.T, 600 * HOLE_DT, 600 * EPS * sim.T, 'T');
      near(sim.time() - tau0, Math.sqrt(1 - 2 / r) * sim.T, 1200 * EPS * sim.T, `τ at ${r}`);
      near(sim.rate(), Math.sqrt(1 - 2 / r), 8 * EPS / (1 - 2 / r), 'rate');
      for (const mass of [1, 4.3e6, 6.5e9]) {
        sim.setMass(mass);
        const gm = mass * GM_SUN;
        const rm = (r * gm) / C ** 2;
        const want = gm / (rm * rm * Math.sqrt(1 - 2 / r));
        // products and quotients; 1 − 2/r loses 1/(1 − 2/r) ≤ 41 units
        near(sim.holdThrust()!, want, 100 * EPS * want, `thrust at ${r}, mass ${mass}`);
      }
      expect(sim.pace()).toBe(1);
    }
  });

  it('setEye stays in its limits and ignores NaN and infinity', () => {
    const { sim } = make();
    sim.setEye({ r: 1, lift: 9 });
    expect(sim.eye).toEqual({ r: MIN_R, lift: 1.5, start: 'held' });
    sim.setEye({ r: 1e9, lift: -9 });
    expect(sim.eye).toEqual({ r: MAX_R, lift: -1.5, start: 'held' });
    for (const bad of [NaN, Infinity, -Infinity]) {
      sim.setEye({ r: bad, lift: bad });
      expect(sim.eye).toEqual({ r: MAX_R, lift: -1.5, start: 'held' });
      sim.setMass(bad);
      sim.setThrust(bad);
    }
    expect([sim.mass, sim.thrust]).toEqual([4.3e6, 0.05]);
    near(sim.radius(), MAX_R, 8 * EPS * MAX_R);
    sim.setMass(0);
    expect(sim.mass).toBe(MIN_MASS);
    sim.setMass(1e20);
    expect(sim.mass).toBe(MAX_MASS);
    sim.setThrust(-1);
    expect(sim.thrust).toBe(0);
    sim.setThrust(9);
    expect(sim.thrust).toBe(MAX_PUSH);
  });

  it('release, hold and orbit, with their refusals', () => {
    const { sim } = make();
    expect(sim.release().ok).toBe(true);
    let before = snapshot(sim);
    expect(sim.release().ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    steps(sim, 100);
    expect(sim.hold().ok).toBe(true);
    const r = sim.radius();
    expect(r).toBeLessThan(28);
    steps(sim, 100);
    near(sim.radius(), r, 8 * EPS * r);
    sim.setEye({ r: 3 });
    before = snapshot(sim);
    expect(sim.orbit().ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    sim.setEye({ r: 2.5 });
    expect(sim.orbit().ok).toBe(false);
    sim.release();
    until(sim, () => sim.radius() < 2);
    before = snapshot(sim);
    expect(sim.hold().ok).toBe(false);
    expect(sim.orbit().ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    expect(sim.holdThrust()).toBeNull();
    until(sim, () => sim.ended);
    before = snapshot(sim);
    for (const a of [sim.release(), sim.hold(), sim.orbit()]) expect(a.ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
  });

  it('hold() below the closest radius of the engine is refused', () => {
    const { sim } = make();
    sim.setEye({ r: MIN_R });
    sim.release();
    steps(sim, 3);
    expect(sim.radius()).toBeGreaterThan(2);
    const before = snapshot(sim);
    expect(sim.hold().ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
  });
});

describe('hole: falling from rest', () => {
  for (const r0 of [6, 12, 28]) {
    it(`from r = ${r0}: the cycloid, the horizon, the centre and the end`, () => {
      const { sim } = make();
      sim.setEye({ r: r0, lift: 0.4 });
      sim.release();
      const toHorizon = fallTime(r0, 2);
      // below 3000 adaptive steps of 1e-10 each, relative: 3e-7 of a fall that lasts below 120
      const tol = 4e-5;
      let step = 0;
      while (!sim.ended) {
        const [T, tau, pace, r] = [sim.T, sim.time(), sim.pace(), sim.radius()];
        near(pace, Math.min(1, (r / 12) ** 1.5), 8 * EPS, 'pace');
        sim.step();
        near(sim.T - T, HOLE_DT * pace, 4 * EPS * sim.T, 'dT');
        if (!sim.ended) near(sim.time(), fallTime(r0, sim.radius()), tol, `τ at r = ${sim.radius()}`);
        // the true crossing is inside this step, the middle of it is reported
        if (r > 2 && sim.radius() <= 2) near(sim.horizonTau!, toHorizon, 0.5 * (sim.time() - tau) + tol, 'horizonTau');
        expect(++step).toBeLessThan(20000);
      }
      expect(sim.horizonTau).not.toBeNull();
      near(sim.time(), fallTime(r0, CENTRE), tol, 'own time to the centre');
      near(sim.radius(), CENTRE, 1e-12, 'r at the end');
      expect([sim.rate(), sim.pace()]).toEqual([0, 1]);
      const end = structuredClone(sim.body);
      const horizon = sim.horizonTau;
      sim.steer = [1, 0, 0];
      steps(sim, 50);
      expect(sim.body).toEqual(end);
      expect(sim.horizonTau).toBe(horizon);
      expect(sim.drift()).toBeLessThan(3e-7); // as above
    });
  }

  it('the preset “Fall in” falls, and reset() brings it back', () => {
    const { sim } = make();
    sim.loadPreset('fall');
    until(sim, () => sim.ended);
    near(sim.time(), fallTime(12, CENTRE), 4e-5);
    sim.reset();
    expect([sim.ended, sim.horizonTau, sim.T, sim.time(), sim.held]).toEqual([false, null, 0, 0, false]);
    near(sim.radius(), 12, 1e-13);
  });
});

describe('hole: the eye in orbit', () => {
  for (const [r, lift] of [[8, 0], [10, 12 * DEG], [30, 1]] as const) {
    it(`r = ${r}: stays, comes round after 2π·r^1.5, clock at √(1 − 3/r)`, () => {
      const { sim } = make();
      sim.setEye({ r, lift });
      expect(sim.orbit().ok).toBe(true);
      const start = [...sim.body.x];
      const tau0 = sim.time();
      const period = TAU * r ** 1.5;
      const n = Math.floor(period / HOLE_DT);
      for (let i = 0; i < n; i++) {
        sim.step();
        // bounded orbit: a few thousand steps of 1e-10 each
        near(sim.radius(), r, 1e-6 * r, 'r');
      }
      near(sim.rate(), Math.sqrt(1 - 3 / r), 1e-6, 'rate');
      near(sim.time() - tau0, Math.sqrt(1 - 3 / r) * sim.T, 1e-6 * sim.T, 'own time');
      // the rest of the period, turned forward with Ω = r^−1.5: what remains is less than one step
      const left = (period - sim.T) * r ** -1.5;
      const p = sim.body.x;
      const rate = sim.body.p;
      expect(rate.every(Number.isFinite)).toBe(true);
      const chord = Math.hypot(...p.map((v, k) => v - start[k]!));
      near(chord, 2 * r * Math.sin(left / 2), 1e-5 * r, 'back after one period');
    });
  }
});

describe('hole: thrown things', () => {
  it('circular orbits: lapRate √(1 − 3/r), both ways round, and r stays', () => {
    for (const r of [7, 10, 20]) {
      for (const way of [90, -90]) {
        const { sim, item } = one(body(r, circular(r), way));
        steps(sim, Math.ceil((2.2 * TAU * r ** 1.5) / HOLE_DT));
        const i = item();
        expect(Math.sign(i.swept)).toBe(Math.sign(way));
        near(Math.abs(i.swept), sim.T * r ** -1.5, 1e-6, 'angle'); // thousands of steps of 1e-10
        // dτ/dT is constant, so the interpolation inside the step is exact up to the path's error
        near(i.lapRate!, Math.sqrt(1 - 3 / r), 1e-7, 'lapRate');
        expect(i.lapRound).toBeLessThan(1e-6);
        near(i.rMin, r, 1e-6 * r);
        near(i.rMax, r, 1e-6 * r);
        expect(sim.drift()).toBeLessThan(3e-7);
      }
    }
  });

  const throws = [[12, 0.3, 90], [16, 0.24, 90], [10, 0.36, 80], [20, 0.2, 110], [12, 0.3, -90]] as const;

  it('other orbits: lapRate is the mean rate of each turn, T the falling-in time', () => {
    for (const [r, v, angle] of throws) {
      const { sim, item } = one(body(r, v, angle));
      const { E, L, u1 } = constants(r, v, Math.abs(angle) * DEG);
      let s = [1 / r, u1, 0, 0];
      let last = { tau: 0, T: 0 };
      for (let turn = 1; turn <= 2; turn++) {
        for (let k = 0; k < 2000; k++) s = orbitStep(s, TAU / 2000, E, L);
        const T = s[3]! + pgShift(1 / s[0]!) - pgShift(r);
        const want = (s[2]! - last.tau) / (T - last.T);
        last = { tau: s[2]!, T };
        until(sim, () => Math.abs(item().swept) >= turn * TAU);
        // T and τ interpolated linearly inside one step of 1/6: below 1e-4 of T in a turn that takes above 100
        near(item().lapRate!, want, 1e-7, `turn ${turn} of ${r}, ${v}, ${angle}`);
        // the angle against the time: one step of angle, at most dφ/dT·HOLE_DT past the full turn
        near(sim.T, T, 2 * HOLE_DT, 'T of the turn');
      }
      expect(item().drift).toBeLessThan(3e-7);
    }
  });

  it('turning points, and the advance of the closest point, measured and exact', () => {
    for (const [r, v, angle] of [...throws, [7.5, 0.4555, 90] as const]) {
      const { sim, item } = one(body(r, v, angle));
      const { E, L, u1 } = constants(r, v, Math.abs(angle) * DEG);
      // own integral: from the first closest point to the next
      let s = [1 / r, u1, 0, 0];
      let phi = 0;
      const h = 1e-3;
      const peri: number[] = [];
      let lo = Infinity;
      let hi = 0;
      while (peri.length < 3) {
        expect(phi).toBeLessThan(100); // otherwise the throw is not a bound orbit
        const n = orbitStep(s, h, E, L);
        if (s[1]! > 0 && n[1]! <= 0) peri.push(phi + (h * s[1]!) / (s[1]! - n[1]!));
        lo = Math.min(lo, 1 / n[0]!);
        hi = Math.max(hi, 1 / n[0]!);
        s = n;
        phi += h;
      }
      const want = peri[2]! - peri[1]! - TAU;
      until(sim, () => item().closest.length >= 3, 200000);
      const a = sim.advance(item())!;
      // RK4 with 1e-3 rad is good to 1e-11; the vertex of my own linear root to h³
      near(a.exact, want, 1e-6, `exact ${r} ${v} ${angle}`);
      // parabola through three radii a step apart: the cubic term shifts the vertex by ~ (dT/period)² of a step's angle
      near(a.measured, want, 1e-4, `measured ${r} ${v} ${angle}`);
      // radii sampled every 1/6 next to a turning point: r̈·dT²/8 < 1e-4
      near(item().rMin, lo, 1e-4, 'rMin');
      near(item().rMax, hi, 1e-4, 'rMax');
    }
  });

  it('on a circle the advance is not made of rounding: none, or the right one', () => {
    for (const r of [7, 8.333, 10, 20]) {
      const { sim, item } = one(body(r, circular(r)));
      steps(sim, Math.ceil((3 * TAU * r ** 1.5) / HOLE_DT));
      const a = sim.advance(item());
      // the limit of a nearly round orbit: 2π(1/√(1 − 6/r) − 1)
      if (a) near(a.measured, TAU * (1 / Math.sqrt(1 - 6 / r) - 1), 0.05, `advance on the circle r = ${r}`);
    }
  });

  it('light sent sideways: circles at 3, falls in just inside, escapes just outside', () => {
    for (const way of [90, -90]) {
      const at = one(light(3, way));
      // a deviation grows like e^φ: 1e-10 per step over two turns (e^12.6 = 3e5) stays below 1e-4
      while (Math.abs(at.item().swept) < 2 * TAU) {
        at.sim.step();
        near(at.sim.item(at.item().id)!.light!.x[0] ** 2 + at.item().light!.x[2] ** 2, 9, 6e-4, 'r² on the photon sphere');
        expect(at.sim.T).toBeLessThan(100);
      }
      expect(Math.sign(at.item().swept)).toBe(Math.sign(way));
      // dφ/dt of light there is 1/(3√3)
      near(Math.abs(at.item().swept), at.sim.T / (3 * Math.sqrt(3)), 0.04, 'angle of light at r = 3');
    }
    const inside = one(light(2.9, 90));
    until(inside.sim, () => inside.item().state !== 'moving');
    expect(inside.item().state).toBe('centre');
    expect(inside.item().rMax).toBeLessThanOrEqual(2.9 + 1e-9);
    const outside = one(light(3.1, 90));
    until(outside.sim, () => outside.item().state !== 'moving');
    expect(outside.item().state).toBe('far');
    expect(outside.item().rMin).toBeGreaterThanOrEqual(3.1 - 1e-9);
    const frozen = structuredClone(outside.item());
    steps(outside.sim, 100);
    expect(outside.item()).toEqual(frozen);
  });

  it('a held clock: own time √(1 − 2/r) per T since it was put there', () => {
    const { sim } = make();
    steps(sim, 100);
    const id = sim.add(clock(2.4, 30)).id!;
    steps(sim, 600);
    near(sim.item(id)!.tau, Math.sqrt(1 - 2 / 2.4) * 600 * HOLE_DT, 1e4 * EPS * 100);
    near(sim.item(id)!.since, 100 * HOLE_DT, 100 * EPS * 17, 'since'); // 100 additions
  });

  it('a thrown clock falls like the eye: the cycloid', () => {
    const { sim, item } = one(body(8, 0, 0));
    while (item().state === 'moving') {
      sim.step();
      const x = item().body!.x;
      if (item().state === 'moving') near(item().tau, fallTime(8, Math.hypot(...x)), 4e-5);
      expect(sim.T).toBeLessThan(200);
    }
    near(item().tau, fallTime(8, CENTRE), 4e-5);
  });
});

/** Steps until the challenge is passed or `T` is over. */
const play = (sim: HoleSim, T: number): void => {
  while (sim.T < T && !sim.status().met) sim.step();
};

describe('hole: challenge “where light circles”', () => {
  const start = () => {
    const m = make();
    expect(m.sim.startChallenge('photonOrbit')).toBe(true);
    return { ...m, id: m.sim.items[0]!.id };
  };

  it('is solved at r = 3, and reported once', () => {
    const { sim, passed, id } = start();
    play(sim, 200);
    expect(sim.status().met).toBe(false);
    expect(passed).toEqual([]);
    expect(sim.change(id, { r: 3 }).ok).toBe(true);
    expect(sim.status().met).toBe(false);
    const T = sim.T;
    play(sim, T + 100);
    expect(sim.status().met).toBe(true);
    near(sim.T - T, LIGHT_TURNS * TAU * 3 * Math.sqrt(3), 1, 'time of the turns');
    steps(sim, 20);
    expect(passed).toEqual(['photonOrbit']);
    sim.startChallenge('photonOrbit');
    sim.change(sim.items[0]!.id, { r: 3 });
    play(sim, 200);
    expect(passed).toEqual(['photonOrbit']);
  });

  it('is refused for flashes that fall in or escape early, and without a flash', () => {
    for (const r of [2.3, 4, 6]) {
      const { sim, passed, id } = start();
      sim.change(id, { r });
      steps(sim, 1500);
      expect(sim.status().met, `r = ${r}`).toBe(false);
      expect(sim.status().text).toContain(r < 3 ? 'fell in' : 'escaped');
      expect(passed).toEqual([]);
    }
    const { sim } = start();
    sim.clear();
    expect(sim.status()).toEqual({ met: false, text: 'Send a flash of light' });
  });

  it('a flash from far away that only grazes the hole is not a flash sent sideways at the radius of the orbit', () => {
    const { sim, passed } = start();
    const r = 28;
    // the impact parameter of light from r at angle a to the outward direction is r·sin a/√(1 − 2/r); aim just above 3√3
    const b = 3 * Math.sqrt(3) * (1 + 1e-5);
    const a = 180 - Math.asin((b * Math.sqrt(1 - 2 / r)) / r) / DEG;
    sim.add(light(r, a));
    play(sim, 250);
    expect(passed, sim.status().text).toEqual([]);
  });
});

describe('hole: challenge “a slow clock in orbit”', () => {
  const R = 3 / (1 - RATE_GOAL ** 2);
  const start = () => {
    const m = make();
    expect(m.sim.startChallenge('clockRate')).toBe(true);
    return { ...m, id: m.sim.items[0]!.id };
  };

  it('is solved on the circle at r = 3/(1 − 0.8²) after one turn, and reported once', () => {
    const { sim, passed, id } = start();
    sim.change(id, { r: R, speed: circular(R) });
    const period = TAU * R ** 1.5;
    steps(sim, Math.floor(period / HOLE_DT) - 1);
    expect(sim.status().met).toBe(false);
    expect(passed).toEqual([]);
    steps(sim, 3);
    expect(sim.status().met).toBe(true);
    steps(sim, 2000);
    expect(passed).toEqual(['clockRate']);
  });

  it('is refused at the wrong rate, on a stretched orbit, and when it falls', () => {
    for (const [r, v, angle, why] of [[14, circular(14), 90, 'goal'], [R, circular(R) * 1.15, 90, ''], [R, circular(R), 60, ''], [R, 0.2, 90, '']] as const) {
      const { sim, passed, id } = start();
      sim.change(id, { r, speed: v, angle: angle * DEG });
      steps(sim, 3000);
      expect(sim.status().met, `${r} ${v} ${angle}`).toBe(false);
      expect(sim.status().text).toContain(why);
      expect(passed).toEqual([]);
    }
    const { sim } = start();
    sim.clear();
    expect(sim.status()).toEqual({ met: false, text: 'Throw a clock into orbit' });
  });

  it('change() starts the turn again', () => {
    const { sim, passed, id } = start();
    sim.change(id, { r: R, speed: circular(R) });
    steps(sim, Math.floor((0.9 * TAU * R ** 1.5) / HOLE_DT));
    sim.change(id, { phi: 1 });
    expect(sim.item(id)!.lapRate).toBeNull();
    expect(sim.item(id)!.swept).toBe(0);
    steps(sim, 100);
    expect(passed).toEqual([]);
  });

  it('a ship that meets the goal counts, whatever other ships do', () => {
    const { sim, id } = start();
    // round, rate 0.8 + 0.003
    const good = 3 / (1 - (RATE_GOAL + 0.003) ** 2);
    sim.change(id, { r: good, speed: circular(good) });
    // a stretched orbit whose mean rate over its first turn, 0.8023, is nearer to 0.8 (found by search)
    sim.add(body(9.4, circular(9.4) * 1.04, 102));
    steps(sim, Math.ceil((1.2 * TAU * 10 ** 1.5) / HOLE_DT));
    expect(sim.status().met, sim.status().text).toBe(true);
  });
});

describe('hole: things put near the hole', () => {
  it('add, change, remove, clear and the limit', () => {
    const { sim } = make();
    sim.loadPreset('clocks');
    const ids = sim.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(3);
    while (sim.items.length < MAX_ITEMS) expect(sim.add(body(10, 0.3)).ok).toBe(true);
    let before = snapshot(sim);
    expect(sim.add(body(10, 0.3)).ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    steps(sim, 10);
    const others = structuredClone(sim.items.filter((i) => i.id !== ids[1]));
    expect(sim.change(ids[1]!, { r: 5 }).ok).toBe(true);
    expect(sim.item(ids[1]!)!.spec.r).toBe(5);
    expect(sim.item(ids[1]!)!.since).toBe(sim.T);
    expect(sim.items.filter((i) => i.id !== ids[1])).toEqual(others);
    sim.remove(ids[0]!);
    expect(sim.item(ids[0]!)).toBeNull();
    expect(sim.items.length).toBe(MAX_ITEMS - 1);
    before = snapshot(sim);
    expect(sim.change(ids[0]!, { r: 5 }).ok).toBe(false);
    expect(sim.change(ids[1]!, { r: 2 }).ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    sim.clear();
    expect(sim.items).toEqual([]);
  });

  it('impossible starts are refused, the rest is kept inside the limits', () => {
    const { sim } = make();
    const before = snapshot(sim);
    for (const spec of [body(2, 0), body(1, 0.5), body(-5, 0), body(NaN, 0), light(2, 90), clock(2.04), clock(0)]) expect(sim.add(spec).ok, JSON.stringify(spec)).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    sim.add({ ...body(1000, 5), phi: 100 });
    sim.add({ ...body(10, -1), angle: -50 });
    sim.add({ ...light(10, 0), speed: 0.2 });
    sim.add({ ...clock(10), speed: 0.9 });
    expect(sim.items.map((i) => i.spec.speed)).toEqual([MAX_SPEED, 0, 1, 0]);
    expect(sim.items[0]!.spec.r).toBe(MAX_R);
    for (const i of sim.items) for (const a of [i.spec.phi, i.spec.angle]) expect(Math.abs(a)).toBeLessThanOrEqual(Math.PI);
  });

  it('NaN and infinity never get in through add, change, or the setters', () => {
    const fields = ['r', 'phi', 'speed', 'angle'] as const;
    const bad: string[] = [];
    const finite = (sim: HoleSim): boolean =>
      sim.items.every((i) => [i.spec.r, i.spec.phi, i.spec.speed, i.spec.angle, i.E, i.L, ...i.past, ...(i.body ? [...i.body.x, ...i.body.p] : []), ...(i.light ? [...i.light.x, ...i.light.k] : [])].every(Number.isFinite));
    for (const kind of [body(10, 0.3), light(10, 90), clock(10)]) {
      for (const f of fields) {
        for (const x of [NaN, Infinity, -Infinity]) {
          const { sim } = make();
          try {
            const a = sim.add({ ...kind, [f]: x });
            if (a.ok && !finite(sim)) bad.push(`add ${kind.kind} ${f}=${x}`);
            const id = sim.add(kind).id!;
            if (sim.change(id, { [f]: x }).ok && !finite(sim)) bad.push(`change ${kind.kind} ${f}=${x}`);
          } catch (e) {
            bad.push(`${kind.kind} ${f}=${x} throws ${String(e)}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

/** Settle every preset into the middle of something. */
const lived = (preset: string, n = 300): HoleSim => {
  const { sim } = make();
  sim.loadPreset(preset);
  if (preset === 'look') sim.add(body(9, 0.2, 40));
  steps(sim, n);
  return sim;
};
const viaFile = (sim: HoleSim): { setup: unknown; run: unknown } => {
  const text = toFile({ app: 'fieldwork', version: 2, mode: 'relativity', scene: 'hole', state: { ...sim.serialize(), run: sim.running() } });
  const { run, ...setup } = fromFile(text).state as Record<string, unknown>;
  return { setup, run };
};

describe('hole: setup and running state', () => {
  it('the setup is small and JSON-safe', () => {
    for (const p of [...HOLE_ORDER]) {
      const setup = lived(p, 100).serialize();
      const text = JSON.stringify(setup);
      expect(text.length).toBeLessThan(2000);
      expect(JSON.parse(text)).toEqual(setup);
    }
  });

  it('loading its own setup leaves everything running, for every preset and challenge', () => {
    for (const p of [...HOLE_ORDER, ...HOLE_CHALLENGE_ORDER]) {
      const { sim } = make();
      if (!sim.loadPreset(p)) sim.startChallenge(p);
      steps(sim, 50);
      const before = sim.running();
      expect(sim.deserialize(JSON.parse(JSON.stringify(sim.serialize()))).ok).toBe(true);
      expect(sim.running(), p).toEqual(before);
    }
  });

  it('things added at any angle go on after their own setup is loaded', () => {
    const { sim } = make();
    for (let k = 0; k < MAX_ITEMS; k++) sim.add({ kind: 'body', r: 10, phi: 0.7 * k - 3.9, speed: 0.3, angle: 1.3 * k - 7 });
    steps(sim, 20);
    const before = sim.running();
    sim.deserialize(sim.serialize());
    expect(sim.running()).toEqual(before);
  });

  it('undo: what has an unchanged start goes on, the changed one starts again now', () => {
    const { sim } = make();
    sim.add(body(10, 0.35, 90, 0));
    sim.add(body(12, 0.3, 90, 90));
    steps(sim, 100);
    const earlier = sim.serialize();
    const [a, b] = sim.items.map((i) => i.id) as [number, number];
    sim.change(b, { speed: 0.2 });
    sim.add(clock(5));
    steps(sim, 100);
    const first = structuredClone(sim.item(a)!);
    const eye = structuredClone(sim.body);
    expect(sim.deserialize(earlier).ok).toBe(true);
    expect(sim.items.length).toBe(2);
    expect(sim.items[0]).toEqual(first);
    expect(sim.items[1]!.spec.speed).toBe(0.3);
    expect(sim.items[1]!.since).toBe(sim.T);
    expect(sim.items[1]!.past.length).toBe(PAST);
    expect(sim.body).toEqual(eye);
    sim.add(clock(7));
    expect(new Set(sim.items.map((i) => i.id)).size).toBe(sim.items.length);
  });

  it('damaged setups are refused and change nothing', () => {
    const sim = lived('clocks', 50);
    const good = sim.serialize();
    const item = good.items[0]!;
    const bad: unknown[] = [
      null, 3, 'x', [], {}, { ...good, v: 2 }, { ...good, mass: NaN }, { ...good, mass: '1' }, { ...good, thrust: Infinity }, { ...good, disk: 1 },
      { ...good, eye: null }, { ...good, eye: { ...good.eye, r: NaN } }, { ...good, eye: { ...good.eye, lift: Infinity } }, { ...good, eye: { ...good.eye, start: 'flying' } },
      { ...good, items: {} }, { ...good, items: [null] }, { ...good, items: [{ ...item, kind: 'ship' }] }, { ...good, items: [{ ...item, phi: NaN }] },
      { ...good, items: [{ ...item, speed: Infinity }] }, { ...good, items: [{ ...item, r: 1.5 }] }, { ...good, items: Array(MAX_ITEMS + 1).fill(item) },
    ];
    const before = snapshot(sim);
    for (const s of bad) {
      expect(sim.deserialize(s).ok, JSON.stringify(s)).toBe(false);
      expect(snapshot(sim)).toEqual(before);
    }
  });

  const moments: [string, () => HoleSim][] = [
    ...[...HOLE_ORDER].map((p): [string, () => HoleSim] => [p, () => lived(p)]),
    ['in the middle of a fall', () => { const s = lived('drop', 0); s.release(); while (s.radius() > 7) s.step(); return s; }],
    ['inside the horizon', () => { const s = lived('clocks', 0); s.add(body(6, 0, 0)); s.release(); while (s.radius() > 1) s.step(); return s; }],
    ['after the end', () => { const s = lived('fall', 0); while (!s.ended) s.step(); steps(s, 5); return s; }],
  ];

  for (const [name, at] of moments) {
    it(`goes on bit by bit: ${name}`, () => {
      const sim = at();
      const copies = [{ setup: sim.serialize() as unknown, run: structuredClone(sim.running()) as unknown }, viaFile(sim)];
      const others = copies.map(({ setup, run }) => {
        const o = make().sim;
        expect(o.deserialize(setup).ok).toBe(true);
        expect(o.resume(run)).toBe(true);
        return o;
      });
      steps(sim, 200);
      for (const o of others) {
        steps(o, 200);
        expect(o.running()).toEqual(sim.running());
        const id = o.add(clock(10));
        if (id.ok) expect(o.items.filter((i) => i.id === id.id).length).toBe(1);
      }
    });
  }

  it('every damaged run is refused and changes nothing', () => {
    const sim = lived('look');
    sim.add(light(10, 90));
    sim.add(clock(5));
    steps(sim, 20);
    const before = snapshot(sim);
    const good = sim.running();
    type R = ReturnType<HoleSim['running']>;
    const harm: [string, (r: any) => void][] = [
      ['stepIndex −1', (r) => (r.stepIndex = -1)], ['stepIndex 0.5', (r) => (r.stepIndex = 0.5)], ['T NaN', (r) => (r.T = NaN)], ['no eye', (r) => delete r.eye],
      ['eye x NaN', (r) => (r.eye.body.x[0] = NaN)], ['eye x short', (r) => (r.eye.body.x = [1, 2])], ['eye at the centre', (r) => (r.eye.body.x = [0, 0, 0])],
      ['eye p Inf', (r) => (r.eye.body.p[1] = Infinity)], ['eye tau', (r) => (r.eye.body.tau = null)], ['E', (r) => (r.eye.E = NaN)], ['drift', (r) => delete r.eye.drift],
      ['horizonTau', (r) => (r.eye.horizonTau = 'x')], ['held', (r) => (r.eye.held = 1)], ['ended', (r) => delete r.eye.ended],
      ['held inside', (r) => { r.eye.held = true; r.eye.body.x = [1, 0, 0]; }], ['item missing', (r) => r.items.pop()], ['items', (r) => (r.items = null)],
      ['item null', (r) => (r.items[0] = null)], ['id', (r) => (r.items[0].id = 0)], ['state', (r) => (r.items[0].state = 'gone')], ['swept', (r) => (r.items[0].swept = NaN)],
      ['lap', (r) => delete r.items[0].lap], ['lapRate', (r) => (r.items[0].lapRate = Infinity)], ['closest', (r) => (r.items[0].closest = [NaN])],
      ['past array', (r) => (r.items[0].past = [0, 0, 0, 0])], ['past length', (r) => (r.items[0].past = new Float64Array(5))], ['past empty', (r) => (r.items[0].past = new Float64Array(0))],
      ['past NaN', (r) => (r.items[0].past[1] = NaN)], ['past huge', (r) => (r.items[0].past = new Float64Array(PAST * PAST_ENTRIES * 2))],
      ['body gone', (r) => (r.items[0].body = null)], ['body x', (r) => (r.items[0].body.x[2] = NaN)], ['light on a body', (r) => (r.items[0].light = r.items[1].light)],
      ['light k', (r) => (r.items[1].light.k[0] = NaN)], ['light gone', (r) => (r.items[1].light = null)], ['body on a clock', (r) => (r.items[2].body = r.items[0].body)],
      ['two items with one id', (r) => (r.items[1].id = r.items[0].id)],
    ];
    const accepted: string[] = [];
    for (const r of [null, 5, {}] as unknown[]) expect(sim.resume(r)).toBe(false);
    for (const [name, f] of harm) {
      const r = structuredClone(good) as R;
      f(r);
      if (sim.resume(r)) {
        accepted.push(name);
        sim.resume(good);
      }
      expect(snapshot(sim).run, name).toEqual(before.run);
    }
    expect(accepted).toEqual([]);
  });
});

describe('hole: long runs', () => {
  it('after 60 000 steps a history stays within its limit', () => {
    const { sim } = make();
    sim.add(body(10, circular(10)));
    sim.add(clock(5));
    steps(sim, 60000);
    for (const i of sim.items) {
      expect(i.past.length).toBeLessThanOrEqual(1.1 * PAST * PAST_ENTRIES);
      expect(i.past.length).toBeGreaterThanOrEqual(PAST * PAST_ENTRIES);
      expect(i.past.length % PAST).toBe(0);
      expect(i.past[i.past.length - PAST]).toBeCloseTo(sim.T, 6);
      expect(i.closest.length).toBeLessThanOrEqual(50);
    }
    const other = make().sim;
    other.deserialize(sim.serialize());
    expect(other.resume(sim.running())).toBe(true);
  }, 20000);

  it('a step with 12 things takes well under a frame', () => {
    const { sim } = make();
    for (let k = 0; k < MAX_ITEMS; k++) sim.add(body(8 + k, circular(8 + k), 90, 30 * k));
    sim.release();
    const t0 = performance.now();
    steps(sim, 1000);
    const ms = (performance.now() - t0) / 1000;
    console.log(`hole: one step with 12 bodies and a falling eye takes ${(1000 * ms).toFixed(1)} µs`);
    // 2 steps a frame at ×1
    expect(ms).toBeLessThan(2);
  });

  it('two sims in two regions do not touch each other', () => {
    const region: Region = { center: [100, 0, 0], halfSize: 5, worldPerUnit: 0.1 };
    const a = lived('drop', 0);
    const b = new HoleSim(region);
    b.loadPreset('drop');
    const c = lived('rosette', 0);
    for (let k = 0; k < 200; k++) { a.step(); c.step(); b.step(); }
    expect(b.running()).toEqual(a.running());
    expect(c.running()).toEqual(lived('rosette', 200).running());
    expect(region).toEqual({ center: [100, 0, 0], halfSize: 5, worldPerUnit: 0.1 });
  });

  it('presets, unknown names, the shared preset data and the disk', () => {
    const data = structuredClone(HOLE_SETTINGS);
    for (const p of HOLE_ORDER) {
      const s = lived(p, 20);
      expect(s.disk).toBe(data[p]!.disk);
      s.setEye({ r: 9 });
      s.clear();
    }
    expect(HOLE_SETTINGS).toEqual(data);
    const { sim } = make();
    const before = snapshot(sim);
    expect(sim.loadPreset('nothing')).toBe(false);
    expect(sim.loadPreset('toString')).toBe(false);
    expect(sim.startChallenge('__proto__')).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    expect(DISK_INNER).toBe(6);
    expect(inPlane(2, Math.PI / 2)[2]).toBeCloseTo(-2, 15);
  });
});

describe('hole: numbers after Undo', () => {
  it('a thing whose start is set back keeps its number; with one more or less, nothing is guessed', () => {
    const { sim } = make();
    sim.clear();
    const a = sim.add(clock(10)).id!;
    const b = sim.add(body(12, 0.3)).id!;
    const old = sim.serialize();
    sim.change(b, { angle: 1 });
    expect(sim.deserialize(old).ok).toBe(true);
    expect(sim.items.map((i) => [i.id, i.spec])).toEqual([[a, old.items[0]], [b, old.items[1]]]);
    sim.remove(b);
    sim.add(light(9, 80));
    const c = sim.add(light(9, 100)).id!;
    sim.deserialize(old);
    expect(sim.items[0]!.id).toBe(a);
    expect(sim.items[1]!.id).toBeGreaterThan(c);
  });
});
