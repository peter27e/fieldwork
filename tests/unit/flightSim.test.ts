import { describe, expect, it } from 'vitest';
import { fromFile, toFile } from '../../src/app/sceneFile';
import type { Region } from '../../src/physics/core/region';
import type { Vec3 } from '../../src/physics/core/vec3';
import { COURSE_ORDER, COURSES, FLIGHT_CHALLENGES, FLIGHT_DT, MAX_BETA, MAX_C, MAX_GAMMA, MAX_THRUST, MIN_C, SLOW_C } from '../../src/modes/relativity/sim/flightModel';
import { FLIGHT_REGION, FlightSim, TRAIL_EVERY, TRAIL_POINTS } from '../../src/modes/relativity/sim/flightSim';

const EPS = Number.EPSILON;

const make = (course = 'train') => {
  const passed: string[] = [];
  const sim = new FlightSim(FLIGHT_REGION, { passed: (id) => passed.push(id) });
  sim.loadPreset(course);
  return { sim, passed };
};
const steps = (sim: FlightSim, n: number): void => { for (let i = 0; i < n; i++) sim.step(); };
const seconds = (sim: FlightSim, s: number): void => steps(sim, Math.round(s / FLIGHT_DT));
/** Step until `done`, at most `max` seconds of own time. */
const until = (sim: FlightSim, done: () => boolean, max = 200): void => {
  for (let i = 0; i < max / FLIGHT_DT && !done(); i++) sim.step();
  expect(done()).toBe(true);
};
const push = (sim: FlightSim, dir: Vec3, s: number): void => { sim.steer = dir; seconds(sim, s); sim.steer = [0, 0, 0]; };
const snapshot = (sim: FlightSim) => ({ setup: sim.serialize(), run: sim.running(), revision: sim.revision });
const close = (got: number, want: number, rel: number, what = ''): void => {
  expect(Math.abs(got - want), `${what}: ${got} against ${want}`).toBeLessThanOrEqual(rel * Math.abs(want));
};

describe('flight: constant thrust from rest', () => {
  it('v = c·tanh(aτ/c), home time c/a·sinh(aτ/c), distance c²/a·(cosh(aτ/c) − 1)', () => {
    for (const [c, a, tau] of [[20, 6, 5], [5, 60, 0.4], [299792458, 9.81, 10], [1000, 0.5, 3]] as const) {
      const { sim } = make();
      sim.setC(c);
      sim.setThrust(a);
      push(sim, [1, 0, 0], tau);
      const n = Math.round(tau / FLIGHT_DT);
      const th = (a * n * FLIGHT_DT) / c;
      // the steps are exact: only rounding, about 8 units per step; an error in the rapidity counts (rapidity) times in sinh and cosh
      const tol = n * 8 * EPS * Math.max(1, th);
      close(sim.time(), n * FLIGHT_DT, tol, 'own time');
      close(sim.speed(), c * Math.tanh(th), tol, 'speed');
      close(sim.pilot.t, (c / a) * Math.sinh(th), tol, 'home time');
      close(sim.pilot.x[0], ((c * c) / a) * 2 * Math.sinh(th / 2) ** 2, tol, 'distance');
    }
  });

  it('no thrust, however long or large, passes c; the engine stops pushing at MAX_GAMMA', () => {
    const { sim } = make();
    sim.setC(MIN_C);
    sim.setThrust(1e9);
    expect(sim.thrust).toBe(MAX_THRUST);
    push(sim, [50, 0, 0], 0.25); // a long steering vector pushes no harder than a unit one
    const th = (MAX_THRUST * 0.25) / MIN_C;
    // rounding as above, 30 steps, rapidity 3
    close(Math.asinh(sim.pilot.u[0]), th, 30 * 8 * EPS * th, 'rapidity');
    expect(sim.limited).toBe(false);
    push(sim, [1, 0, 0], 10);
    expect(sim.speed()).toBeLessThan(MIN_C);
    expect(sim.limited).toBe(true);
    // at most one step short of the limit: aΔτ/c in rapidity
    expect(sim.gamma()).toBeLessThanOrEqual(MAX_GAMMA);
    expect(sim.gamma()).toBeGreaterThan(MAX_GAMMA * Math.exp((-1.01 * MAX_THRUST * FLIGHT_DT) / MIN_C));
    push(sim, [-1, 0, 0], 0.3); // braking still works: 3.6 less in rapidity
    expect(sim.gamma()).toBeLessThan(Math.cosh(Math.acosh(MAX_GAMMA) - 3.59));
    expect(sim.limited).toBe(false);
  });

  // |β| rounds to 1 above u ≈ 6.7e7 (rapidity 18.7); the pilot must still be able to look, brake and be judged
  it('after holding W for 80 s on the first course one can still look around and brake', () => {
    const { sim } = make('warp'); // c = 20 m/s, thrust 5 m/s²: rapidity 20 after 80 s
    push(sim, [1, 0, 0], 80);
    expect(() => sim.seen([sim.pilot.x[0] + 10, 0, 0]), 'seen').not.toThrow();
    expect(() => sim.measured([sim.pilot.x[0] + 10, 0, 0]), 'measured').not.toThrow();
    sim.cruise(0);
    expect(() => sim.step(), 'brake').not.toThrow();
  });

  it('in the same-moment challenge, holding W for 40 s does not throw out of step()', () => {
    const { sim } = make();
    sim.startChallenge('sameMoment'); // thrust 10, c = 20: rapidity 20 after 40 s
    expect(() => push(sim, [1, 0, 0], 40)).not.toThrow();
  });
});

describe('flight: the two checks', () => {
  const within = (sim: FlightSim, what: string): void => {
    for (const [name, r] of [['clock', sim.clockCheck()], ['energy', sim.energyCheck()]] as const) {
      expect(Math.abs(r.drift), `${what}, ${name}: ${r.drift} of ${r.limit}`).toBeLessThanOrEqual(r.limit);
    }
  };

  const cases: [string, (s: FlightSim) => void][] = [
    ['coasting', (s) => { s.jump(0.9); seconds(s, 30); }],
    ['gentle', (s) => { s.setThrust(0.5); push(s, [1, 0, 0], 60); }],
    ['hardest', (s) => { s.setC(MIN_C); s.setThrust(MAX_THRUST); push(s, [1, 0, 0], 1); }],
    ['across', (s) => { s.jump(0.9); s.setThrust(MAX_THRUST); push(s, [0, 1, 0], 2); }],
    ['turning', (s) => { s.jump(0.99); s.setThrust(30); push(s, [-0.3, 0.5, 0.8], 2); push(s, [0, -1, 0], 2); }],
    ['braking', (s) => { s.jump(0.999); s.setThrust(MAX_THRUST); s.cruise(0); seconds(s, 3); }],
    ['there and back', (s) => { push(s, [1, 0, 0], 4); push(s, [-1, 0, 0], 8); }],
    ['restarts', (s) => { push(s, [1, 0, 0], 2); s.jump(-0.8); within(s, 'just jumped'); push(s, [0, 0, 1], 2); s.setC(40); seconds(s, 1); push(s, [1, 0, 0], 2); }],
    ['at the real c', (s) => { s.setC(MAX_C); s.setThrust(MAX_THRUST); push(s, [1, 0, 0], 20); }],
  ];

  it.each(cases)('stay below their limits: %s', (name, fly) => {
    const { sim } = make();
    fly(sim);
    within(sim, name);
  });

  // the everyday case: the thrust of the first course, sideways, at speed
  it.each([['across, default thrust', (s: FlightSim) => { s.jump(0.9); push(s, [0, 1, 0], 2); }]] as const)('stay below their limits: %s', (name, fly) => {
    const { sim } = make();
    fly(sim);
    within(sim, name);
  });

  it('notice a clock or an energy that is wrong', () => {
    const { sim } = make();
    push(sim, [1, 0, 0], 5); // limits here: (6/20/120)²/6 = 1e-6
    within(sim, 'before');
    sim.pilot.tau *= 1.0001;
    expect(Math.abs(sim.clockCheck().drift)).toBeGreaterThan(sim.clockCheck().limit);
    sim.pilot.u[0] *= 1.0001;
    expect(Math.abs(sim.energyCheck().drift)).toBeGreaterThan(sim.energyCheck().limit);
    const coast = make().sim;
    coast.jump(0.5);
    seconds(coast, 5);
    coast.pilot.tau += 1e-6; // limit 1e-9 of about 5 s
    expect(Math.abs(coast.clockCheck().drift)).toBeGreaterThan(coast.clockCheck().limit);
  });
});

describe('flight: autopilot', () => {
  it('reaches exactly the asked speed in the time hyperbolic motion takes, then the engine is off', () => {
    for (const beta of [0.95, -0.6, 2]) {
      const { sim } = make();
      sim.cruise(beta);
      const b = Math.sign(beta) * Math.min(MAX_BETA, Math.abs(beta));
      const need = (Math.atanh(Math.abs(b)) * sim.c) / sim.thrust / FLIGHT_DT;
      let n = 0;
      while (sim.engineOn() && n < 1e5) { sim.step(); n++; }
      // one more step is allowed for the last bit that rounding leaves over
      expect(n - Math.ceil(need)).toBeGreaterThanOrEqual(0);
      expect(n - Math.ceil(need)).toBeLessThanOrEqual(1);
      expect(sim.pilot.u).toEqual([b * (1 / Math.sqrt(1 - b * b)), 0, 0]);
      const u = [...sim.pilot.u];
      seconds(sim, 2);
      expect(sim.pilot.u).toEqual(u);
    }
  });

  it('0 brakes to rest from any direction, never pushing harder than the set thrust', () => {
    const { sim } = make();
    sim.jump(0.9);
    push(sim, [0.2, 1, -0.7], 4);
    push(sim, [-1, 0, 0.5], 9);
    for (const target of [0.5, 0]) {
      sim.cruise(target);
      for (let i = 0; i < 1e5 && sim.engineOn(); i++) {
        const u: Vec3 = [...sim.pilot.u];
        const g = sim.gamma();
        sim.step();
        // the two 4-velocities are a rapidity s apart: |Δu|² − Δγ² = 4·sinh²(s/2); s = aΔτ/c
        const d2 = sim.pilot.u.reduce((q, v, k) => q + (v - u[k]!) ** 2, 0) - (sim.gamma() - g) ** 2;
        const s = 2 * Math.asinh(Math.sqrt(Math.max(0, d2)) / 2);
        // rounding of u and γ (below 10) is about 1e-15, so 1e-9 of s ≈ 2.5e-3 is generous
        expect(s).toBeLessThanOrEqual((sim.thrust / sim.c) * FLIGHT_DT * (1 + 1e-9));
      }
      expect(sim.engineOn()).toBe(false);
    }
    expect(sim.pilot.u.map((v) => v + 0)).toEqual([0, 0, 0]);
  });

  it('steering by hand cancels it for good', () => {
    const { sim } = make();
    sim.cruise(0.9);
    seconds(sim, 1);
    push(sim, [0, 1, 0], 0.5);
    expect(sim.engineOn()).toBe(false);
    const u = [...sim.pilot.u];
    seconds(sim, 1);
    expect(sim.pilot.u).toEqual(u);
  });
});

describe('flight: what the player sets', () => {
  it('jump: along the present motion, along the course from rest, negative backwards', () => {
    const { sim } = make();
    sim.jump(0.6);
    close(sim.pilot.u[0], 0.75, 4 * EPS);
    sim.jump(-0.5);
    close(sim.beta()[0], -0.5, 8 * EPS);
    close(sim.along(), -0.5, 8 * EPS); // the heading does not turn round with the pilot
    sim.jump(7);
    close(sim.beta()[0], MAX_BETA, 8 * EPS);
    sim.jump(0);
    push(sim, [0, 1, 0], 2);
    sim.jump(0.8);
    close(sim.beta()[1], 0.8, 8 * EPS); // the thrust across from rest set the direction
    expect(sim.engineOn()).toBe(false);
  });

  it('a speed that a slow light has cut comes back with the faster light, unless it was changed in between', () => {
    const { sim } = make();
    sim.setC(20);
    sim.jump(0.7); // 14 m/s
    for (const c of [16, 11, 6, 5]) sim.setC(c);
    expect(sim.speed()).toBeLessThan(5);
    seconds(sim, 0.5); // coasting changes nothing
    sim.setC(20);
    expect(sim.speed()).toBeCloseTo(14, 9); // rounding of a few numbers near 14
    sim.setC(5);
    push(sim, [-1, 0, 0], 0.2);
    const slow = sim.speed();
    sim.setC(20);
    expect(sim.speed()).toBeCloseTo(slow, 9);
  });

  it('setC keeps the speed in m/s if it is below the new c; a slower c cuts it, and it comes back with a faster one', () => {
    const { sim } = make();
    sim.jump(0.5); // 10 m/s
    sim.setC(40);
    close(sim.speed(), 10, 16 * EPS);
    sim.setC(12);
    close(sim.speed(), 10, 16 * EPS);
    sim.setC(8);
    close(sim.speed(), MAX_BETA * 8, 16 * EPS);
    sim.setC(0);
    expect(sim.c).toBe(MIN_C);
    sim.setC(1e12);
    expect(sim.c).toBe(MAX_C);
    close(sim.speed(), 10, 32 * EPS);
  });

  it('thrust stays between 0 and the largest; NaN and infinity change nothing', () => {
    const { sim } = make('flashes');
    sim.jump(0.3);
    seconds(sim, 1);
    sim.setThrust(-5);
    expect(sim.thrust).toBe(0);
    sim.setThrust(1000);
    expect(sim.thrust).toBe(MAX_THRUST);
    const before = snapshot(sim);
    for (const x of [NaN, Infinity, -Infinity]) {
      sim.setC(x);
      sim.setThrust(x);
      sim.jump(x);
      sim.cruise(x);
      expect(sim.setFlash(0, { t: x, x: 1 }).ok).toBe(false);
      expect(sim.setFlash(1, { t: 1, x }).ok).toBe(false);
    }
    expect(snapshot(sim)).toEqual(before);
  });
});

/** The same Lorentz transformation as a textbook writes it: split along and across β. */
function transform(t: number, r: Vec3, beta: Vec3): { t: number; r: Vec3 } {
  const b = Math.hypot(...beta);
  if (b === 0) return { t, r };
  const n = beta.map((v) => v / b);
  const along = r[0] * n[0]! + r[1] * n[1]! + r[2] * n[2]!;
  const g = 1 / Math.sqrt(1 - b * b);
  const moved = g * (along - b * t);
  return { t: g * (t - b * along), r: r.map((v, k) => v + (moved - along) * n[k]!) as Vec3 };
}

/** Root of an increasing function between lo and hi. */
function bisect(f: (x: number) => number, lo: number, hi: number): number {
  for (let i = 0; i < 200; i++) {
    const m = 0.5 * (lo + hi);
    if (f(m) > 0) hi = m;
    else lo = m;
  }
  return lo;
}

describe('flight: seen and measured', () => {
  const { sim } = make();
  sim.jump(0.7);
  sim.setThrust(30);
  push(sim, [0.2, 1, 0.4], 1);
  const me = sim.pilot.x;
  const beta = sim.beta();
  const rel = (p: Vec3): Vec3 => p.map((v, k) => (v - me[k]!) / sim.c) as Vec3; // light-seconds from the eye
  const points: Vec3[] = ([[30, 4, -9], [-25, 0, 3], [2, 15, 12], [-4, -6, -1]] as Vec3[]).map((q) => q.map((v, k) => v + me[k]!) as Vec3);
  const speeds: Vec3[] = [[0, 0, 0], [0.8, 0, 0], [-0.5, 0.3, 0.6]];

  it('seen: the event on the past light cone, found by search and transformed; D from two wave crests', () => {
    for (const p of points) {
      for (const w of speeds) {
        const s = rel(p);
        const at = (t: number): Vec3 => s.map((v, k) => v + w[k]! * t) as Vec3;
        const sent = bisect((t) => t + Math.hypot(...at(t)), -1000, 0);
        const want = transform(sent, at(sent), beta).r.map((v) => v * sim.c);
        const got = sim.seen(p, w);
        const size = Math.hypot(...want);
        // bisection and the formulas are good to rounding; γ ≤ 3 and w ≤ 0.84 amplify it by less than 100
        for (let k = 0; k < 3; k++) expect(Math.abs(got.at[k]! - want[k]!)).toBeLessThan(1e-12 * size);

        // crests sent at home times sent ∓ h arrive at the moving eye; both clocks run slow by their γ
        const arrives = (te: number): number => bisect((ta) => ta - te - Math.hypot(...at(te).map((v, k) => v - beta[k]! * ta)), te, te + 1000);
        const h = 1e-4;
        const own = (arrives(sent + h) - arrives(sent - h)) * Math.sqrt(1 - Math.hypot(...beta) ** 2);
        const theirs = 2 * h * Math.sqrt(1 - Math.hypot(...w) ** 2);
        // central difference: error h²/6·f‴/f′ with distances above 0.3 light-seconds, below 1e-6 even close by; rounding 1e-15/h = 1e-11
        close(got.D, theirs / own, 1e-6, `D at ${p} moving ${w}`);
      }
    }
  });

  it('measured: where the point is at one moment of the pilot’s time', () => {
    for (const p of points) {
      const s = rel(p);
      const t = bisect((x) => transform(x, s, beta).t, -1000, 1000);
      const want = transform(t, s, beta).r.map((v) => v * sim.c);
      const got = sim.measured(p);
      for (let k = 0; k < 3; k++) expect(Math.abs(got[k]! - want[k]!)).toBeLessThan(1e-12 * Math.hypot(...want));
    }
  });

  it('another β for the picture is used for the picture only', () => {
    const before = snapshot(sim);
    const p = points[0]!;
    const still = sim.seen(p, [0, 0, 0], [0, 0, 0]);
    for (let k = 0; k < 3; k++) close(still.at[k]!, p[k]! - me[k]!, 8 * EPS);
    close(still.D, 1, 8 * EPS);
    expect(snapshot(sim)).toEqual(before);
  });
});

describe('flight: bodies and flashes', () => {
  it('a moving body goes with its speed and comes back after `loop`; a body at rest stays', () => {
    const { sim } = make('train');
    const moving = sim.course.bodies.find((b) => b.beta !== 0)!;
    const resting = sim.course.bodies.find((b) => b.beta === 0)!;
    const { loop } = sim.course;
    for (const t of [0, 3, 40, 80, 500.5]) {
      const x = sim.bodyAt(moving, t);
      const turns = (moving.x[0] + moving.beta * sim.c * t - x[0]) / loop;
      expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-12); // rounding of distances below 1e4 m
      expect(Math.abs(x[0])).toBeLessThanOrEqual(loop / 2);
      expect([x[1], x[2]]).toEqual([moving.x[1], moving.x[2]]);
      expect(sim.bodyAt(resting, t)).toEqual(resting.x);
    }
    seconds(sim, 2);
    expect(sim.bodyAt(moving)).toEqual(sim.bodyAt(moving, sim.pilot.t));
  });

  it('the lamps stand where the flashes happen, and sinceFlash is 0 when the light arrives', () => {
    const { sim } = make('flashes');
    expect(sim.setFlash(1, { t: 3.5, x: 31 }).ok).toBe(true);
    for (const i of [0, 1] as const) {
      const lamp = sim.course.bodies.find((b) => b.lamp === i && b.kind === 'ball')!;
      const at = sim.bodyAt(lamp);
      const f = sim.flashes![i];
      expect(at).toEqual([f.x, lamp.x[1], lamp.x[2]]);
      const arrival = f.t + Math.hypot(...at.map((v, k) => v - sim.pilot.x[k]!)) / sim.c;
      for (const d of [0, -0.5, 2]) {
        sim.pilot.t = arrival + d;
        expect(sim.sinceFlash(i, at)!).toBeCloseTo(d, 13); // a few rounding units of 10 s
      }
    }
    expect(make('warp').sim.sinceFlash(0, [0, 0, 0])).toBeNull();
  });

  it('flashGap is γ(Δt − β·Δx) and vanishes at sameMomentBeta', () => {
    const { sim } = make('flashes');
    sim.setFlash(0, { t: 1, x: -15 });
    sim.setFlash(1, { t: 1.6, x: 25 });
    close(sim.flashGap()!, 0.6, 8 * EPS);
    const b = sim.sameMomentBeta()!;
    close(b, 0.6 / (40 / SLOW_C), 8 * EPS);
    for (const beta of [b, -0.8]) {
      sim.jump(beta);
      const want = (0.6 - beta * 2) / Math.sqrt(1 - beta * beta);
      expect(Math.abs(sim.flashGap()! - want)).toBeLessThan(1e-13); // times of order 1 s, γ < 2
    }
    sim.setFlash(1, { t: 10, x: 25 }); // 9 s apart and 2 light-seconds: one can cause the other
    expect(sim.sameMomentBeta()).toBeNull();
    expect(make('warp').sim.flashGap()).toBeNull();
  });

  it('setFlash keeps to the course, and is refused in the challenge and without flashes', () => {
    const { sim } = make('flashes');
    sim.setFlash(0, { t: 99, x: -999 });
    expect(sim.flashes![0]).toEqual({ t: 20, x: -200 });
    expect(COURSES.flashes!.flashes![0]).toEqual({ t: 2, x: -20 }); // the course itself is not written to
    sim.startChallenge('sameMoment');
    const before = snapshot(sim);
    expect(sim.setFlash(0, { t: 2.9, x: -20 }).ok).toBe(false);
    expect(snapshot(sim)).toEqual(before);
    const other = make('warp').sim;
    expect(other.setFlash(0, { t: 1, x: 1 }).ok).toBe(false);
    expect(other.flashAgain().ok).toBe(false);
  });

  it('flashAgain counts from now', () => {
    const { sim } = make('flashes');
    sim.jump(0.5);
    seconds(sim, 8);
    expect(sim.flashAgain().ok).toBe(true);
    expect(sim.epoch.t).toBe(sim.pilot.t);
    expect(sim.trail).toEqual([sim.pilot.t, sim.pilot.x[0]]);
    const lamp: Vec3 = [-20, 8, -45];
    close(sim.sinceFlash(0, lamp)!, -2 - Math.hypot(...lamp.map((v, k) => v - sim.pilot.x[k]!)) / sim.c, 1e-13);
  });

  it('flashAgain counts from where the pilot is along the course, as its comment says', () => {
    const { sim } = make('flashes');
    sim.jump(0.5);
    seconds(sim, 8);
    sim.flashAgain();
    expect(sim.epoch.x).toBe(sim.pilot.x[0]);
  });

  it('the trail keeps the newest points', () => {
    const { sim } = make('drift');
    steps(sim, TRAIL_EVERY * (TRAIL_POINTS + 10));
    expect(sim.trail.length).toBe(2 * TRAIL_POINTS);
    expect(sim.trail.slice(-2)).toEqual([sim.pilot.t, sim.pilot.x[0]]);
  });
});

/** Out to the gate, turn, and stop at home: cruising at `beta`. */
function roundTrip(sim: FlightSim, beta: number, stop = true): void {
  sim.cruise(beta);
  until(sim, () => sim.pilot.x[0] >= 100);
  sim.cruise(-beta);
  // braking to rest from β takes c²/a·(γ − 1); without it, fly on into the home range
  const braking = stop ? (sim.c ** 2 / sim.thrust) * (1 / Math.sqrt(1 - beta * beta) - 1) : 4;
  until(sim, () => sim.pilot.x[0] <= braking && sim.beta()[0] < 0);
  if (!stop) return;
  sim.cruise(0);
  until(sim, () => !sim.engineOn());
}

describe('flight: the younger twin', () => {
  const start = () => {
    const m = make();
    expect(m.sim.startChallenge('twin')).toBe(true);
    return m;
  };

  it('is solved by flying there and back, and reported once', () => {
    const { sim, passed } = start();
    expect(sim.status()).toMatchObject({ met: false, text: expect.stringContaining('blue gate') });
    roundTrip(sim, 0.9);
    expect(Math.abs(sim.pilot.x[0])).toBeLessThan(5);
    expect(sim.pilot.t - sim.pilot.tau).toBeGreaterThan(4);
    expect(sim.status().met).toBe(true);
    seconds(sim, 1);
    expect(passed).toEqual(['twin']);
    sim.startChallenge('twin');
    roundTrip(sim, 0.9);
    expect(passed).toEqual(['twin']);
  });

  it('is refused for the reason status() names', () => {
    const refused = (sim: FlightSim, passed: string[], why: string): void => {
      expect(sim.status().met, why).toBe(false);
      expect(sim.status().text).toContain(why);
      expect(passed, why).toEqual([]);
    };
    let m = start();
    roundTrip(m.sim, 0.9, false);
    refused(m.sim, m.passed, 'now stop');
    m = start();
    m.sim.cruise(0.9);
    until(m.sim, () => m.sim.pilot.x[0] >= 100);
    refused(m.sim, m.passed, 'm from home');
    m = start();
    roundTrip(m.sim, 0.4);
    refused(m.sim, m.passed, 'fly faster');
    m = start();
    m.sim.jump(0);
    roundTrip(m.sim, 0.9);
    refused(m.sim, m.passed, 'by hand');
    m = start();
    m.sim.setC(MIN_C); // a slower light makes the difference larger: setting it back does not make that count
    roundTrip(m.sim, 0.9);
    m.sim.setC(SLOW_C);
    refused(m.sim, m.passed, 'by hand');
    m = start();
    m.sim.setC(10);
    roundTrip(m.sim, 0.9);
    refused(m.sim, m.passed, 'light must be');
  });
});

describe('flight: the same moment', () => {
  const start = () => {
    const m = make();
    expect(m.sim.startChallenge('sameMoment')).toBe(true);
    return m;
  };

  it('is solved by cruising at 0.45 c, once the engine is off, and reported once', () => {
    const { sim, passed } = start();
    // B is 0.9 s later and 40 m = 2 light-seconds further: β = 0.9/2
    close(sim.sameMomentBeta()!, 0.45, 8 * EPS);
    seconds(sim, 1);
    expect(passed).toEqual([]);
    sim.cruise(0.45);
    seconds(sim, 0.2);
    expect(sim.status().text).toContain('engine on');
    until(sim, () => !sim.engineOn());
    seconds(sim, 1);
    expect(passed).toEqual(['sameMoment']);
    sim.startChallenge('sameMoment');
    sim.cruise(0.45);
    seconds(sim, 3);
    expect(passed).toEqual(['sameMoment']);
  });

  it('is not met at another speed, with the engine on by hand, or for an unknown challenge', () => {
    const { sim, passed } = start();
    sim.cruise(0.3);
    seconds(sim, 3);
    expect(sim.status().met).toBe(false);
    expect(passed).toEqual([]);
    sim.jump(0.45);
    sim.steer = [0, 1e-9, 0];
    sim.step();
    expect(sim.status()).toMatchObject({ met: false, text: expect.stringContaining('engine on') });
    expect(passed).toEqual([]);
    expect(sim.startChallenge('nothing')).toBe(false);
    expect(sim.challenge).toBe('sameMoment');
    expect(FLIGHT_CHALLENGES.sameMoment!.c).toBe(sim.c);
  });
});

describe('flight: unknown names', () => {
  it('are refused, also those every object has', () => {
    for (const id of ['nothing', 'toString', 'constructor']) {
      const { sim } = make();
      expect(sim.loadPreset(id), `preset ${id}`).toBe(false);
      expect(sim.startChallenge(id), `challenge ${id}`).toBe(false);
      expect(sim.courseId).toBe('train');
    }
  });
});

/** A flight with something in every part of the running state, stopped in the middle of an autopilot run from an odd direction. */
function underWay(course: string): FlightSim {
  const { sim } = make(course);
  sim.jump(0.4);
  push(sim, [0.3, 1, -0.5], 1.3);
  if (sim.flashes) sim.flashAgain();
  sim.cruise(-0.8);
  seconds(sim, 0.7);
  expect(sim.engineOn()).toBe(true);
  return sim;
}

describe('flight: saves', () => {
  it('the setup is small and goes through JSON', () => {
    for (const course of COURSE_ORDER) {
      const { sim } = make(course);
      const setup = sim.serialize();
      const text = JSON.stringify(setup);
      expect(text.length).toBeLessThan(300);
      expect(JSON.parse(text)).toEqual(setup);
      const b = make(course === 'warp' ? 'drift' : 'warp').sim;
      expect(b.deserialize(JSON.parse(text)).ok).toBe(true);
      expect(b.serialize()).toEqual(setup);
    }
  });

  it('continuing from a clone or a file is identical to not having stopped', () => {
    for (const course of COURSE_ORDER) {
      const a = underWay(course);
      a.setThrust(17);
      const state = { ...a.serialize(), run: a.running() };
      const clone = structuredClone(state);
      const filed = fromFile(toFile({ app: 'fieldwork', version: 2, mode: 'relativity', scene: 'sandbox', state })).state as typeof state;
      const others = [clone, filed].map((saved) => {
        const b = make('warp').sim;
        expect(b.deserialize(saved).ok, course).toBe(true);
        expect(b.resume(saved.run), course).toBe(true);
        return b;
      });
      for (const s of [a, ...others]) {
        seconds(s, 2);
        push(s, [0, 0, 1], 0.5);
        s.cruise(0);
        seconds(s, 3);
      }
      for (const b of others) {
        expect({ ...b.serialize(), run: b.running() }, course).toEqual({ ...a.serialize(), run: a.running() });
        expect([b.clockCheck(), b.energyCheck()]).toEqual([a.clockCheck(), a.energyCheck()]);
      }
    }
  });

  it('what running() hands out is a copy', () => {
    const sim = underWay('flashes');
    const run = sim.running();
    const kept = structuredClone(run);
    seconds(sim, 1);
    expect(run).toEqual(kept);
  });

  it('undo on the same course leaves the flight going; another course starts anew', () => {
    const { sim } = make('drift');
    const setup = sim.serialize();
    seconds(sim, 2);
    sim.setThrust(30);
    expect(sim.deserialize(setup).ok).toBe(true);
    expect(sim.thrust).toBe(setup.thrust);
    expect(sim.stepIndex).toBe(240);
    sim.deserialize(make('gallery').sim.serialize());
    expect(sim.stepIndex).toBe(0);
    expect(sim.time()).toBe(0);
  });

  it('deserialize refuses damaged input and changes nothing', () => {
    for (const course of ['flashes', 'warp']) {
      const sim = underWay(course);
      const good = sim.serialize();
      const f = { t: 1, x: 1 };
      const bad: unknown[] = [null, undefined, 1, 'x', [], {}, { ...good, v: 2 }, { ...good, course: 'nowhere' }, { ...good, course: 'toString' }, { ...good, course: 3 },
        { ...good, c: NaN }, { ...good, c: '20' }, { ...good, c: undefined }, { ...good, thrust: Infinity }, { ...good, thrust: null },
        { ...good, flashes: undefined }, { ...good, flashes: {} }, { ...good, flashes: [f] }, { ...good, flashes: [f, f, f] }, { ...good, flashes: [f, null] },
        { ...good, flashes: [f, { t: NaN, x: 0 }] }, { ...good, flashes: [f, { t: 0 }] }, { ...good, flashes: good.flashes ? null : [f, f] }];
      const before = snapshot(sim);
      for (const b of bad) expect(sim.deserialize(b).ok, JSON.stringify(b)).toBe(false);
      expect(snapshot(sim)).toEqual(before);
    }
  });

  const damaged = (run: ReturnType<FlightSim['running']>): [string, unknown][] => {
    const out: [string, unknown][] = [['null', null], ['number', 5], ['string', 'run'], ['empty', {}], ['array', []]];
    for (const key of Object.keys(run).filter((k) => k !== 'jumped' && k !== 'turned')) {
      const { [key as 't']: _gone, ...rest } = run;
      out.push([`${key} missing`, rest]);
      for (const [name, v] of [['NaN', NaN], ['a string', '1'], ['an object', {}], ['infinite', Infinity]] as const) out.push([`${key} ${name}`, { ...run, [key]: v }]);
    }
    for (const key of ['x', 'u', 'target'] as const) {
      for (const v of [[1, 2], [1, 2, 3, 4], [1, NaN, 3], ['1', 2, 3], new Float64Array(3)]) out.push([`${key} = ${String(v)}`, { ...run, [key]: v }]);
    }
    out.push(['stepIndex −1', { ...run, stepIndex: -1 }], ['stepIndex 1.5', { ...run, stepIndex: 1.5 }], ['epoch without x', { ...run, epoch: { t: 0 } }], ['epoch NaN', { ...run, epoch: { t: NaN, x: 0 } }]);
    for (const [name, trail] of [['plain array', [...run.trail]], ['Float32Array', Float32Array.from(run.trail)], ['odd', new Float64Array(3)], ['too long', new Float64Array(2 * TRAIL_POINTS + 2)], ['NaN inside', Float64Array.of(1, NaN)]] as const) out.push([`trail ${name}`, { ...run, trail }]);
    return out;
  };

  it('resume refuses a damaged running state and changes nothing', () => {
    const sim = underWay('flashes');
    const run = underWay('twins').running();
    const before = snapshot(sim);
    for (const [name, bad] of damaged(run)) expect(sim.resume(bad), name).toBe(false);
    expect(snapshot(sim)).toEqual(before);
  });

  it('resume also refuses when the two flags of the twin challenge are lost or not booleans', () => {
    const sim = underWay('twins');
    const run = sim.running();
    const accepted: string[] = [];
    for (const key of ['jumped', 'turned'] as const) {
      const { [key]: _gone, ...rest } = run;
      if (sim.resume(rest)) accepted.push(`${key} missing`);
      for (const v of [1, 'true', null]) if (sim.resume({ ...run, [key]: v })) accepted.push(`${key} = ${JSON.stringify(v)}`);
    }
    expect(accepted).toEqual([]);
  });
});

describe('flight: two sims in two regions', () => {
  it('do not influence each other', () => {
    const left: Region = { ...FLIGHT_REGION, center: [-500, 0, 0] };
    const right: Region = { center: [500, 10, 0], halfSize: 100, worldPerUnit: 2 };
    const a = new FlightSim(left);
    const b = new FlightSim(right);
    const alone = new FlightSim(FLIGHT_REGION);
    for (const s of [a, b, alone]) s.loadPreset('flashes');
    b.setFlash(0, { t: 5, x: 3 });
    b.setC(7);
    b.steer = [0, 1, 0];
    a.jump(0.5);
    alone.jump(0.5);
    for (let i = 0; i < 300; i++) { a.step(); b.step(); alone.step(); }
    // the region only places a sim in the world, so all numbers agree bit by bit
    expect({ ...a.serialize(), run: a.running() }).toEqual({ ...alone.serialize(), run: alone.running() });
    expect(b.pilot.x).not.toEqual(a.pilot.x);
    expect([a.region, b.region]).toEqual([left, right]);
  });
});
