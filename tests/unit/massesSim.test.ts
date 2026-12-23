import { describe, expect, it } from 'vitest';
import { fromFile, setupOf, toFile } from '../../src/app/sceneFile';
import type { Region } from '../../src/physics/core/region';
import type { Vec3 } from '../../src/physics/core/vec3';
import { einsteinAngle, shiftAt } from '../../src/physics/relativity/weakField';
import {
  FIELD, GM_ONE, KMS, LOST, MASSES_CHALLENGES, MASSES_DT, MASSES_ORDER, MAX_BODIES, MAX_RADIUS, MAX_SPEED_KMS, MAX_SUNS, MIN_C_KMS, MIN_RADIUS, REAL_C_KMS, SLOW_C_KMS, type BodySpec,
} from '../../src/modes/relativity/sim/massesModel';
import { MASSES_REGION, MassesSim, PATH_EVERY, PATH_POINTS, type MassesRun } from '../../src/modes/relativity/sim/massesSim';

const EPS = Number.EPSILON;
const YEAR = Math.round(1 / MASSES_DT);

const make = (preset = 'ring', region: Region = MASSES_REGION) => {
  const passed: string[] = [];
  const sim = new MassesSim(region, { passed: (id) => passed.push(id) });
  expect(sim.loadPreset(preset)).toBe(true);
  return { sim, passed };
};
const body = (suns: number, x: Vec3, v: Vec3 = [0, 0, 0], radius = 0.1, kelvin = 0): BodySpec => ({ suns, radius, kelvin, x, v });
const only = (...specs: BodySpec[]) => {
  const m = make();
  m.sim.clear();
  const ids = specs.map((s) => {
    const r = m.sim.add(s);
    expect(r.ok).toBe(true);
    return r.id!;
  });
  return { ...m, ids };
};
const steps = (sim: MassesSim, n: number): void => { for (let i = 0; i < n; i++) sim.step(); };
const close = (got: number, want: number, rel: number, what = ''): void => {
  expect(Math.abs(got - want), `${what}: ${got} against ${want}`).toBeLessThanOrEqual(rel * Math.abs(want));
};
const length = (a: Vec3): number => Math.hypot(...a);
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const inner = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const snapshot = (sim: MassesSim) => structuredClone({ setup: sim.serialize(), run: sim.running(), revision: sim.revision, c: sim.c, merge: sim.merge });
/** The run without the numbers of the bodies, which a loaded setup gives out anew. */
const state = (sim: MassesSim) => {
  const run = sim.running();
  return { ...run, bodies: run.bodies.map(({ id: _id, ...rest }) => rest) };
};

describe('masses: units', () => {
  it('km/s in one AU per year, and the circle speed at 1 AU', () => {
    close(KMS, 149597870.7 / (365.25 * 86400), 8 * EPS);
    const { sim } = only(body(1, [0, 0, 0]));
    const v = sim.circleAt([1, 0, 0])!;
    close(length(v), 2 * Math.PI, 8 * EPS);
    close(length(v) * KMS, 29.785254, 1e-7); // 2π AU/year, to the eight digits written here
  });
  it('a planet at 1 AU around one sun is back after a year', () => {
    const { sim } = only(body(1, [0, 0, 0]), body(3e-6, [1, 0, 0], [0, 0, -2 * Math.PI]));
    steps(sim, YEAR);
    const [sun, planet] = sim.bodies;
    const d = minus(planet!.mass.x, sun!.mass.x);
    // μ is (1 + 3e-6) suns but the speed is that of one sun: a = 1 + 3e-6 AU, period 1 + 3e-6 years at most, so the angle is off by ≤ 2π·6e-6. (ω·dt)⁴ = 2e-9.
    expect(length(minus(d, [1, 0, 0]))).toBeLessThan(2 * Math.PI * 6e-6);
    expect(sim.time()).toBeCloseTo(1, 13);
  });
});

describe('masses: energy and momentum', () => {
  for (const merge of [true, false]) {
    it.each(MASSES_ORDER)(`%s for 10 years stays within its limits, merging ${merge ? 'on' : 'off'}`, (id) => {
      const { sim } = make(id);
      sim.setMerge(merge);
      let worst = 0;
      let momentum = 0;
      for (let i = 0; i < 10 * YEAR; i++) {
        sim.step();
        const e = sim.energyCheck();
        const p = sim.momentumCheck();
        worst = Math.max(worst, Math.abs(e.drift) / e.limit);
        momentum = Math.max(momentum, p.drift / p.limit);
      }
      expect(worst).toBeLessThanOrEqual(1);
      expect(momentum).toBeLessThanOrEqual(1);
    });
  }
  /** Largest |drift|/limit along the way. */
  const worstOf = (specs: BodySpec[], n: number) => {
    const { sim } = only(...specs);
    sim.setMerge(false);
    let worst = { ratio: 0, drift: 0, limit: 0 };
    for (let i = 0; i < n; i++) {
      sim.step();
      const e = sim.energyCheck();
      const ratio = Math.abs(e.drift) / e.limit;
      if (ratio > worst.ratio) worst = { ratio, drift: e.drift, limit: e.limit };
      expect(sim.momentumCheck().drift).toBeLessThanOrEqual(sim.momentumCheck().limit);
    }
    return worst;
  };
  it('head-on from rest, through each other and back, and grazing', () => {
    expect(worstOf([body(1, [-1, 0, 0], [0, 0, 0], 0.3), body(1, [1, 0, 0], [0, 0, 0], 0.3)], 3000).ratio).toBeLessThanOrEqual(1);
    expect(worstOf([body(2, [-3, 0.1, 0], [5, 0, 0], 0.05), body(2, [3, -0.1, 0], [-5, 0, 0], 0.05)], 3000).ratio).toBeLessThanOrEqual(1);
    expect(worstOf([body(5, [0, 0, 0], [0, 0, 0], 0.05), body(0.001, [-3, 0.3, 0], [20, 0, 0], 0.05)], 960).ratio).toBeLessThanOrEqual(1);
  });
  it('small heavy stars pass through each other with less than a thousandth of the energy lost', () => {
    // 5 suns within 0.05 AU: without divided steps they turn 0.65 rad per step when they touch, and lose 11 % of the energy
    const w = worstOf([body(5, [-2, 0.02, 0], [0, 0, 0], 0.05), body(5, [2, 0, 0], [0, 0, 0], 0.05)], 3000);
    expect(w.ratio).toBeLessThanOrEqual(1);
    expect(w.limit).toBeLessThanOrEqual(1.001e-3);
  });
  /*
   * A fast passer turns by v·dt/r in one step, not √(m/r³)·dt: the error inside the step is of the size (m/r)·(v·dt/r)⁴ then.
   */
  it.each<[string, BodySpec[]]>([
    ['a planet at 20 AU/year, 0.1 AU from 0.05 suns', [body(0.05, [0, 0, 0], [0, 0, 0], 0.05), body(3e-6, [-1.5, 0.1, 0], [20, 0, 0], 0.05)]],
    ['a planet at 19.66 AU/year, 0.106 AU from 1.4e-4 suns', [body(0.00014, [0, 0, 0], [0, 0, 0], 0.05), body(3e-6, [-1.5, 0.1056, 0], [19.66, 0, 0], 0.05)]],
    ['two suns head-on at 20 AU/year each', [body(1, [-3, 0, 0], [20, 0, 0], 0.3), body(1, [3, 0, 0], [-20, 0, 0], 0.3)]],
  ])('the limit holds for a fast pass: %s', (_name, specs) => {
    const w = worstOf(specs, 960);
    expect(Math.abs(w.drift), `drift ${w.drift}, limit ${w.limit}`).toBeLessThanOrEqual(w.limit);
  });
});

/** Chenciner and Montgomery's orbit for G = m = 1 has the period 6.32591398; with positions L times as large it takes √(L³/(G·m)) times as long. */
describe('masses: the figure eight', () => {
  const { sim } = make('eight');
  const first = sim.bodies.map((b) => ({ x: [...b.mass.x] as Vec3, v: [...b.mass.v] as Vec3 }));
  const L = first[0]!.x[0] / 0.97000436;
  const period = 6.32591398 * Math.sqrt(L ** 3 / GM_ONE);
  const n = Math.round(period / MASSES_DT);
  let slow = 1;
  let fast = 0;
  for (let i = 0; i < n; i++) {
    sim.step();
    const r = sim.rateOf(0);
    slow = Math.min(slow, r);
    fast = Math.max(fast, r);
  }
  const rest = n * MASSES_DT - period; // at most dt/2
  it('closes after its period', () => {
    expect(sim.merged).toBe(0);
    sim.bodies.forEach((b, i) => {
      const { x, v } = first[i]!;
      const want: Vec3 = [x[0] + rest * v[0], x[1] + rest * v[1], x[2] + rest * v[2]];
      // left of the Taylor step: ½·a·(dt/2)² with a ≤ 2·GM/(0.7·L)² = 24 AU/year², 3.3e-6 AU; the eight-digit start and the step error are far below
      expect(length(minus(b.mass.x, want))).toBeLessThan(5e-6);
    });
  });
  it('its three clocks run alike over a period', () => {
    const taus = sim.bodies.map((b) => b.tau);
    // the bodies go the same way a third of a period apart: the totals differ only by the piece of a step past the period
    for (const tau of taus) expect(Math.abs(tau - taus[0]!)).toBeLessThanOrEqual(Math.abs(rest) * (fast - slow) + 1e-7);
    expect(taus[0]!).toBeLessThan(period);
  });
});

describe('masses: clocks', () => {
  it.each([0.8, 2])('a ship on a circle of %s AU runs at √(1 + 2Φ/c² − (1 − 2Φ/c²)v²/c²)', (r) => {
    const m = 1.2 * GM_ONE;
    const { sim } = only(body(1.2, [0, 0, 0], [0, 0, 0], 0.3), body(0, [r, 0, 0], [0, 0, -Math.sqrt(m / r)]));
    const c = SLOW_C_KMS / KMS;
    const k = m / (r * c * c); // −Φ/c², and v²/c² of the circle
    const rate = Math.sqrt(1 - 2 * k - (1 + 2 * k) * k);
    close(sim.rateOf(1), rate, 16 * EPS);
    steps(sim, YEAR);
    // the radius is kept to (ω·dt)⁴ ≤ 1e-8, and the rate depends on it by 3k ≤ 0.07: 7e-10
    close(sim.bodies[1]!.tau, sim.time() * rate, 1e-9);
    // the star itself stands still and its own field is not counted
    close(sim.bodies[0]!.tau, sim.time(), 1e-12);
  });
  it('at rest and far from everything it keeps the time; near a sun at first it runs at √(1 + 2Φ/c²)', () => {
    const alone = only(body(0, [2 * FIELD, 0, 0]));
    steps(alone.sim, 100);
    close(alone.sim.bodies[0]!.tau, alone.sim.time(), 200 * EPS);
    const { sim } = only(body(1, [0, 0, 0]), body(0, [2 * FIELD, 0, 0]));
    const c = sim.speedOfLight();
    close(sim.rateOf(1), Math.sqrt(1 - (2 * GM_ONE) / (20 * c * c)), 8 * EPS);
    close(sim.depth([20, 0, 0]), -GM_ONE / 20 / (c * c), 8 * EPS);
  });
});

describe('masses: merging and leaving', () => {
  const momentum = (sim: MassesSim): Vec3 => sim.bodies.reduce<Vec3>((s, { mass: q }) => [s[0] + q.m * q.v[0], s[1] + q.m * q.v[1], s[2] + q.m * q.v[2]], [0, 0, 0]);
  const middle = (specs: BodySpec[], t: number): Vec3 => {
    const m = specs.reduce((s, b) => s + b.suns, 0);
    return [0, 1, 2].map((k) => specs.reduce((s, b) => s + b.suns * (b.x[k]! + t * b.v[k]!), 0) / m) as Vec3;
  };
  it('two become one: mass and momentum stay, the centre of mass goes on, the heavier survives', () => {
    const specs = [body(1, [0, 0, 0], [1, 0, 2], 0.3, 4000), body(2, [0.2, 0, 0], [-1, 0.5, 0], 0.4, 7000)];
    const { sim, ids } = only(...specs);
    sim.step();
    expect(sim.merged).toBe(1);
    expect(sim.bodies.map((b) => b.id)).toEqual([ids[1]]);
    const b = sim.bodies[0]!;
    expect(b.mass.m).toBe(GM_ONE + GM_ONE * 2);
    close(b.mass.radius, Math.cbrt(0.3 ** 3 + 0.4 ** 3), 8 * EPS);
    close(b.kelvin, 6000, 8 * EPS);
    // a few products and sums of numbers below 200
    const want = [GM_ONE * (1 - 2), GM_ONE * 1, GM_ONE * 2];
    momentum(sim).forEach((p, k) => expect(Math.abs(p - want[k]!)).toBeLessThan(1e-12));
    expect(length(minus(b.mass.x, middle(specs, MASSES_DT)))).toBeLessThan(1e-14);
    steps(sim, 100);
    expect(length(minus(sim.bodies[0]!.mass.x, middle(specs, 101 * MASSES_DT)))).toBeLessThan(1e-12);
    expect(sim.energyCheck().drift).toBeLessThanOrEqual(sim.energyCheck().limit);
  });
  it('three at once, and equal masses: the earlier one survives', () => {
    const specs = [body(1, [0, 0, 0], [1, 0, 0], 0.3), body(1, [0.1, 0, 0], [0, 1, 0], 0.3), body(1, [0, 0.1, 0], [0, 0, 1], 0.3)];
    const { sim, ids } = only(...specs);
    sim.step();
    expect(sim.merged).toBe(2);
    expect(sim.bodies.map((b) => b.id)).toEqual([ids[0]]);
    close(sim.bodies[0]!.mass.m, 3 * GM_ONE, 4 * EPS);
    momentum(sim).forEach((p) => close(p, GM_ONE, 1e-12));
    expect(length(minus(sim.bodies[0]!.mass.x, middle(specs, MASSES_DT)))).toBeLessThan(1e-14);
  });
  it('two ships of mass 0 become one without a number going wrong', () => {
    const { sim, ids } = only(body(0, [0, 0, 0], [1, 0, 0]), body(0, [0.05, 0, 0]));
    sim.step();
    expect(sim.bodies.map((b) => b.id)).toEqual([ids[0]]);
    expect(sim.bodies[0]!.mass.m).toBe(0);
    expect([...sim.bodies[0]!.mass.x, ...sim.bodies[0]!.mass.v].every(Number.isFinite)).toBe(true);
    expect(sim.momentumCheck().drift).toBe(0);
  });
  it('nothing merges with merging off; touching means closer than 0.7 of the radii together', () => {
    const near = only(body(1, [0, 0, 0], [0, 0, 0], 0.3), body(0, [0.43, 0, 0], [0, 0, 0], 0.3));
    near.sim.step(); // falls by about 1e-4 AU: still 0.43 > 0.42
    expect(near.sim.merged).toBe(0);
    const off = only(body(1, [0, 0, 0], [0, 0, 0], 0.3), body(1, [0.1, 0, 0], [0, 0, 0], 0.3));
    off.sim.setMerge(false);
    steps(off.sim, 100);
    expect(off.sim.bodies.length).toBe(2);
  });
  it('reset brings everything back as it was put', () => {
    const { sim } = make('crowd');
    const before = state(sim);
    steps(sim, 10 * YEAR);
    expect(sim.merged).toBeGreaterThan(0);
    sim.reset();
    expect(state(sim)).toEqual(before);
    expect(sim.merged).toBe(0);
    expect(sim.time()).toBe(0);
  });
  it('a body beyond LOST is let go, and comes back with reset', () => {
    const { sim, ids } = only(body(0, [2 * FIELD, 0, 0], [MAX_SPEED_KMS / KMS, 0, 0]), body(0, [0, 0, 0]));
    const n = Math.ceil((LOST - 2 * FIELD) / ((MAX_SPEED_KMS / KMS) * MASSES_DT));
    steps(sim, n - 1);
    expect(sim.bodies.length).toBe(2);
    steps(sim, 2);
    expect(sim.bodies.map((b) => b.id)).toEqual([ids[1]]);
    expect(sim.serialize().bodies.length).toBe(2);
    expect(sim.running().gone).toBe(1);
    sim.reset();
    expect(sim.bodies.map((b) => b.id)).toEqual(ids);
  });
  it('another temperature for a merged star leaves its mass alone', () => {
    const { sim, ids } = only(body(2, [0, 0, 0], [0, 0, 0], 0.3, 5000), body(1, [0.1, 0, 0], [0, 0, 0], 0.3, 5000));
    sim.step();
    const before = { ...sim.body(ids[0]!)!.mass };
    expect(sim.change(ids[0]!, { kelvin: 9000 }).ok).toBe(true);
    expect(sim.body(ids[0]!)!.mass.m).toBe(before.m);
    expect(sim.body(ids[0]!)!.mass.radius).toBe(before.radius);
  });
});

/** Eye on the z axis, a star in the middle and a source straight behind it. */
const inLine = (c = SLOW_C_KMS, source: Vec3 = [0, 0, -13]) => {
  const m = only(body(1.2, [0, 0, 0], [0, 0, 0], 0.28, 4600), body(0, source, [0, 0, 0], 0.32, 9500));
  m.sim.setC(c);
  m.sim.eye = [0, 0, 12];
  return m;
};

describe('masses: the lens', () => {
  it('in exact line the ring is the Einstein angle', () => {
    const { sim, ids } = inLine();
    const l = sim.lens()!;
    expect([l.front.id, l.back.id]).toEqual(ids);
    close(l.ring, einsteinAngle(1.2 * GM_ONE, sim.speedOfLight(), 12, 25), 8 * EPS);
    expect(l.beside).toBe(0);
    close(l.disc, Math.asin(0.28 / 12), 8 * EPS);
  });
  it('a line of sight at that angle meets the source (shiftAt)', () => {
    const { sim } = inLine(2000);
    const ring = sim.lens()!.ring;
    const masses = sim.bodies.map((b) => b.mass);
    const c = sim.speedOfLight();
    /** Height over the axis of the way back, where it reaches the source. */
    const height = (th: number): number => {
      const n: Vec3 = [Math.sin(th), 0, -Math.cos(th)];
      let D = 25;
      for (let i = 0; i < 5; i++) D = (-25 + shiftAt(sim.eye, n, D, masses, c)[2]) / n[2];
      return D * n[0] + shiftAt(sim.eye, n, D, masses, c)[0];
    };
    let lo = 0.3 * ring;
    let hi = 3 * ring;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (height(mid) > 0) hi = mid;
      else lo = mid;
    }
    close(lo, ring, 1e-4); // the formula leaves out terms of relative order ring² = 4e-5
  });
  it('beside the line: the angle between the two, and the distance along the line of sight', () => {
    const { sim } = inLine(SLOW_C_KMS, [1, 0.5, -13]);
    const l = sim.lens()!;
    const to: Vec3 = [0, 0, -12];
    const away: Vec3 = [1, 0.5, -25];
    const cos = inner(to, away) / (12 * length(away));
    close(l.beside, Math.acos(cos), 1e-12); // acos near 1 loses ε/angle² = 1e-13
    close(l.ring, einsteinAngle(1.2 * GM_ONE, sim.speedOfLight(), 12, length(away) * cos), 8 * EPS);
  });
  it.each<[string, Vec3]>([['in front', [0, 0, 6]], ['beside', [8, 0, 0]], ['behind the eye', [0, 0, 18]], ['at the eye', [0, 0, 12]]])('a source %s makes none', (_w, x) => {
    expect(inLine(SLOW_C_KMS, x).sim.lens()).toBeNull();
  });
  it('an eye inside the star sees no ring of it; without mass there is none', () => {
    const { sim } = inLine();
    sim.eye = [0, 0, 0.2];
    expect(sim.lens()).toBeNull();
    expect(only(body(0, [0, 0, 0]), body(0, [0, 0, -5])).sim.lens()).toBeNull();
    expect(only().sim.lens()).toBeNull();
  });
});

describe('masses: numbers after Undo', () => {
  it('the count of merged bodies belongs to what is there', () => {
    const { sim } = make('crowd');
    for (let i = 0; i < 40000 && sim.merged < 2; i++) sim.step();
    expect(sim.merged).toBe(2);
    const old = sim.serialize();
    sim.deserialize(old); // nothing changes
    expect(sim.merged).toBe(2);
    sim.clear();
    expect(sim.merged).toBe(0);
    sim.deserialize(old); // they come back one by one
    expect(sim.merged).toBe(0);
  });

  it('says which body has which number now', () => {
    const { sim } = make('pair');
    sim.remove(1);
    const old = sim.serialize();
    const [star, planet] = sim.bodies.map((x) => ({ id: x.id, mass: x.mass }));
    sim.change(planet!.id, { suns: 0.1 });
    sim.deserialize(old);
    // a body that goes on is the same one, whatever its number is now
    expect(sim.body(sim.renumbered.get(star!.id)!)!.mass.x).toEqual(star!.mass.x);
    expect(sim.body(sim.renumbered.get(planet!.id)!)!.mass.x).toEqual(planet!.mass.x);
  });

  it('takes a body with another speed or place for the same one, as long as none was added or removed', () => {
    const { sim } = make('pair');
    const old = sim.serialize();
    const id = sim.bodies[1]!.id;
    sim.change(id, { v: [1, 0, 2] });
    sim.deserialize(old);
    expect(sim.body(sim.renumbered.get(id)!)!.spec).toEqual(old.bodies[1]);
    // one more than before: there is no telling which one is new
    sim.add({ ...old.bodies[1]!, x: [9, 0, 0] });
    const added = sim.bodies.at(-1)!.id;
    sim.deserialize(old);
    expect(sim.renumbered.has(added)).toBe(false);
  });
});

describe('masses: a merged star', () => {
  const merged = () => {
    const { sim } = only(body(2, [0, 0, 0]), body(1, [0.05, 0, 0]), body(0.5, [6, 0, 0]));
    sim.step();
    expect(sim.bodies).toHaveLength(2);
    expect(sim.bodies[0]!.mass.m).toBeCloseTo(3 * GM_ONE, 10);
    return sim;
  };
  it('keeps the mass of both when it is put somewhere else', () => {
    const sim = merged();
    sim.change(sim.bodies[0]!.id, { x: [-3, 0, 0] });
    expect(sim.bodies[0]!.mass.m).toBeCloseTo(3 * GM_ONE, 10);
  });
  it('is removed with everything it is made of, also after a reload', () => {
    const sim = merged();
    const copy = make().sim;
    copy.deserialize(JSON.parse(JSON.stringify(sim.serialize())));
    expect(copy.resume(structuredClone(sim.running()))).toBe(true);
    for (const s of [sim, copy]) {
      s.remove(s.bodies[0]!.id);
      s.reset();
      expect(s.bodies.map((b) => b.spec.suns)).toEqual([0.5]);
    }
  });
});

describe('masses: the ring challenge', () => {
  const start = () => {
    const m = make();
    expect(m.sim.startChallenge('ring')).toBe(true);
    m.sim.eye = [...MASSES_CHALLENGES.ring!.view!.eye];
    return m;
  };
  /** The eye on the line through the two, `d` AU in front of the star. */
  const onLine = (sim: MassesSim, d: number): Vec3 => {
    const [front, back] = sim.bodies;
    const u = minus(front!.mass.x, back!.mass.x);
    return u.map((x, k) => front!.mass.x[k]! + (d * x) / length(u)) as Vec3;
  };
  it('is not met at the start, nor on the way there', () => {
    const { sim, passed } = start();
    expect(sim.status().met).toBe(false);
    sim.judge();
    sim.step();
    expect(passed).toEqual([]);
    expect(sim.status().text).not.toBe('');
  });
  it('is met by moving onto the line, also with time standing still, and reported once', () => {
    const { sim, passed } = start();
    sim.eye = onLine(sim, 12);
    expect(sim.status().met).toBe(true);
    expect(sim.time()).toBe(0);
    sim.judge();
    sim.judge();
    sim.step();
    expect(passed).toEqual(['ring']);
    sim.startChallenge('ring');
    sim.eye = onLine(sim, 12);
    sim.judge();
    expect(passed).toEqual(['ring']);
  });
  it('is met within 0.12 of the ring beside the line and not beyond', () => {
    const { sim } = start();
    const at = onLine(sim, 12);
    sim.eye = at;
    const { ring } = sim.lens()!;
    const [front, back] = sim.bodies;
    const u = minus(back!.mass.x, front!.mass.x);
    const side: Vec3 = [-u[2] / Math.hypot(u[0], u[2]), 0, u[0] / Math.hypot(u[0], u[2])];
    // moving the eye by s turns the lines to the two by s/12 and s/dS: beside ≈ s·dF/(12·dS)
    const dF = length(u);
    const per = dF / (12 * (12 + dF));
    for (const [f, met] of [[0.1, true], [0.14, false]] as const) {
      sim.eye = at.map((x, k) => x + side[k]! * ((f * ring) / per)) as Vec3;
      expect(sim.status().met, `${f}`).toBe(met);
    }
  });
  it('is not met while the star in front hides the ring', () => {
    const { sim, passed } = start();
    sim.eye = onLine(sim, 1);
    const l = sim.lens()!;
    expect(l.ring).toBeLessThan(1.3 * l.disc);
    expect(sim.status()).toMatchObject({ met: false, text: expect.stringContaining('hidden') });
    sim.judge();
    expect(passed).toEqual([]);
  });
  it('is about moving yourself: nothing done to the stars solves it from where the eye starts', () => {
    const [front, back] = MASSES_CHALLENGES.ring!.bodies;
    const eye = MASSES_CHALLENGES.ring!.view!.eye;
    const beyond = (t: number): Vec3 => eye.map((x, k) => x + t * (front!.x[k]! - x)) as Vec3; // on the line from the eye through the front star
    const ways: [string, (sim: MassesSim) => void][] = [
      ['a ship behind the front star', (sim) => sim.add({ suns: 0, radius: 0.05, kelvin: 0, x: beyond(1.5), v: [0, 0, 0] })],
      ['the blue star dragged there', (sim) => sim.change(2, { x: beyond(1.5), v: [0, 0, 0] })],
      ['the blue star replaced', (sim) => { sim.remove(2); sim.add({ ...back!, x: beyond(1.5), v: [0, 0, 0] }); }],
      ['a heavy star between eye and blue star', (sim) => sim.add({ suns: 5, radius: 0.1, kelvin: 5000, x: eye.map((x, k) => (x + back!.x[k]!) / 2) as Vec3, v: [0, 0, 0] })],
    ];
    for (const [name, way] of ways) {
      const { sim, passed } = start();
      way(sim);
      sim.judge();
      expect(sim.status().met, name).toBe(false);
      expect(passed, name).toEqual([]);
    }
  });
  it('counts only once the view holds still', () => {
    const { sim, passed } = start();
    sim.eye = onLine(sim, 12);
    sim.still = false;
    sim.judge();
    expect(passed).toEqual([]);
    expect(sim.status()).toMatchObject({ met: false, text: expect.stringContaining('hold still') });
    sim.still = true;
    sim.judge();
    expect(passed).toEqual(['ring']);
  });

  it('is refused with a slower light, and says why', () => {
    const { sim, passed } = start();
    sim.eye = onLine(sim, 12);
    sim.setC(150);
    sim.judge();
    expect(sim.status()).toMatchObject({ met: false, text: expect.stringContaining('250 km/s') });
    expect(passed).toEqual([]);
  });
  it('can still be solved after five minutes, and from the same line of sight', () => {
    const { sim, passed } = start();
    const line = onLine(sim, 12);
    steps(sim, 5 * 60 * 240);
    expect(sim.bodies).toHaveLength(2);
    sim.eye = line;
    sim.judge();
    expect(passed).toEqual(['ring']);
  });
  it('is judged only while it runs', () => {
    const { sim, passed } = inLine();
    sim.judge();
    expect(passed).toEqual([]);
    expect(sim.status()).toEqual({ met: false, text: '' });
    expect(sim.startChallenge('toString')).toBe(false);
    expect(sim.startChallenge(null)).toBe(true);
  });
});

describe('masses: editing', () => {
  it('keeps every value inside its limits', () => {
    const { sim, ids } = only({ suns: 99, radius: 9, kelvin: 1e9, x: [100, 0, 0], v: [0, 1e3, 0] });
    let b = sim.body(ids[0]!)!;
    expect(b.spec).toMatchObject({ suns: MAX_SUNS, radius: MAX_RADIUS, kelvin: 30000 });
    close(length(b.spec.x), 2 * FIELD, 4 * EPS);
    close(length(b.spec.v), MAX_SPEED_KMS / KMS, 4 * EPS);
    expect(sim.change(ids[0]!, { suns: -1, radius: -1, kelvin: 1 }).ok).toBe(true);
    b = sim.body(ids[0]!)!;
    expect(b.spec).toMatchObject({ suns: 0, radius: MIN_RADIUS, kelvin: 1500 });
    sim.change(ids[0]!, { kelvin: -5 });
    expect(sim.body(ids[0]!)!.kelvin).toBe(0);
    sim.setC(0);
    expect(sim.c).toBe(MIN_C_KMS);
    sim.setC(1e12);
    expect(sim.c).toBe(REAL_C_KMS);
  });
  it('another mass works where the body is; another place puts it there', () => {
    const { sim, ids } = only(body(1, [0, 0, 0]), body(0, [3, 0, 0], [0, 0, 1]));
    steps(sim, 100);
    const here = structuredClone(sim.body(ids[1]!)!);
    sim.change(ids[1]!, { suns: 0.5, radius: 0.2 });
    expect(sim.body(ids[1]!)!.mass).toEqual({ ...here.mass, m: GM_ONE * 0.5, radius: 0.2 });
    expect(sim.body(ids[1]!)!.tau).toBe(here.tau);
    sim.change(ids[1]!, { x: [5, 0, 0], v: [0, 0, 2] });
    expect(sim.body(ids[1]!)).toMatchObject({ tau: 0, path: [5, 0, 0], mass: { x: [5, 0, 0], v: [0, 0, 2] } });
    expect(sim.change(12345, { suns: 1 }).ok).toBe(false);
  });
  it('takes MAX_BODIES and no more; remove and clear', () => {
    const { sim, ids } = only(...Array.from({ length: MAX_BODIES }, (_, i) => body(0.1, [i, 0, 0])));
    expect(sim.add(body(1, [0, 1, 0]))).toMatchObject({ ok: false, reason: expect.stringContaining(`${MAX_BODIES}`) });
    sim.remove(ids[0]!);
    expect(sim.body(ids[0]!)).toBeNull();
    expect(sim.add(body(1, [0, 1, 0])).ok).toBe(true);
    sim.clear();
    expect(sim.bodies).toEqual([]);
    expect(sim.serialize().bodies).toEqual([]);
    sim.step();
    expect(sim.energyCheck().drift).toBe(0);
  });
  it('circleAt goes round the common middle, against the clock seen along the normal', () => {
    const { sim, ids } = only(body(1, [-1, 0, 0], [0, 0, 1]), body(3, [1, 0, 0], [0, 0, 2]));
    const v = sim.circleAt([0.5, 0, 4])!; // middle (0.5, 0, 0), drift (0, 0, 1.75), 4 AU away along z
    [Math.sqrt((4 * GM_ONE) / 4), 0, 1.75].forEach((want, k) => expect(Math.abs(v[k]! - want)).toBeLessThan(1e-14));
    const up = sim.circleAt([4.5, 0, 0], null, [0, 0, 7])!;
    [0, Math.sqrt(GM_ONE), 1.75].forEach((want, k) => expect(Math.abs(up[k]! - want)).toBeLessThan(1e-14));
    const without = sim.circleAt([3, 0, 0], ids[0]!)!;
    [0, 0, 2 - Math.sqrt((3 * GM_ONE) / 2)].forEach((want, k) => expect(Math.abs(without[k]! - want)).toBeLessThan(1e-14));
    expect(sim.circleAt([0.5, 3, 0])).toBeNull(); // on the axis of the normal
    expect(sim.circleAt([0.5, 0, 0])).toBeNull();
    expect(only(body(0, [0, 0, 0])).sim.circleAt([1, 0, 0])).toBeNull();
  });
  it('NaN and infinity get in nowhere', () => {
    const { sim } = make('pair');
    steps(sim, 10);
    const before = snapshot(sim);
    const good = body(1, [3, 0, 0]);
    for (const bad of [NaN, Infinity, -Infinity]) {
      for (const spec of [{ suns: bad }, { radius: bad }, { kelvin: bad }, { x: [bad, 0, 0] as Vec3 }, { x: [0, 0, bad] as Vec3 }, { v: [0, bad, 0] as Vec3 }]) {
        expect(sim.add({ ...good, ...spec }).ok).toBe(false);
        expect(sim.change(sim.bodies[0]!.id, spec).ok).toBe(false);
        expect(sim.deserialize({ ...sim.serialize(), bodies: [{ ...good, ...spec }] }).ok).toBe(false);
      }
      expect(sim.deserialize({ ...sim.serialize(), c: bad }).ok).toBe(false);
      sim.setC(bad);
      // circleAt only answers: for infinity its answer is not finite (not null), and nothing takes that in
      for (const v of [sim.circleAt([bad, 0, 0]), sim.circleAt([1, 0, 1], null, [0, bad, 0])]) {
        if (v && !v.every(Number.isFinite)) expect(sim.add({ ...good, v }).ok).toBe(false);
      }
    }
    expect({ ...snapshot(sim), revision: 0 }).toEqual({ ...before, revision: 0 });
    // huge but finite
    expect(sim.add({ ...good, x: [1e308, 1e308, 1e308], v: [-1e308, 0, 0] }).ok).toBe(true);
    const b = sim.bodies.at(-1)!;
    expect([...b.mass.x, ...b.mass.v].every(Number.isFinite)).toBe(true);
  });
});

describe('masses: saving', () => {
  /** Ten bodies, one of which has left and two have merged. */
  const busy = () => {
    const { sim } = only(
      body(1, [0, 0, 0], [0, 0, 0], 0.3, 5000),
      body(0.5, [0.2, 0, 0], [0, 0, 0], 0.3, 6000),
      body(0, [20, 0, 0], [MAX_SPEED_KMS / KMS, 0, 0]),
      body(3e-6, [3, 0, 0], [0, 0, -4]),
    );
    steps(sim, 10 * YEAR);
    expect(sim.merged).toBe(1);
    expect(sim.running().gone).toBe(2);
    return sim;
  };
  const load = (setup: unknown, run: unknown): MassesSim => {
    const { sim } = make('crowd');
    sim.startChallenge(null);
    steps(sim, 3);
    sim.clear();
    expect(sim.deserialize(setup).ok).toBe(true);
    expect(sim.resume(run)).toBe(true);
    return sim;
  };
  const viaFile = (sim: MassesSim) => {
    const text = toFile({ app: 'fieldwork', version: 2, mode: 'relativity', scene: 'x', state: { ...sim.serialize(), run: sim.running() } });
    const state = fromFile(text).state as { run: unknown };
    return { setup: setupOf(state), run: state.run };
  };
  const goesOnAlike = (sim: MassesSim): void => {
    const copies = [load(sim.serialize(), structuredClone(sim.running())), load(viaFile(sim).setup, viaFile(sim).run)];
    for (const copy of copies) expect(state(copy)).toStrictEqual(state(sim));
    for (let i = 0; i < 1000; i++) for (const s of [sim, ...copies]) { s.step(); s.energyCheck(); }
    for (const copy of copies) {
      expect(state(copy)).toStrictEqual(state(sim));
      expect(copy.energyCheck()).toStrictEqual(sim.energyCheck());
      expect(copy.serialize()).toStrictEqual(sim.serialize());
    }
  };
  it.each(MASSES_ORDER)('%s goes on bit by bit after saving, also through a file', (id) => {
    const { sim } = make(id);
    steps(sim, 1500);
    goesOnAlike(sim);
  });
  it('also after a merge and after a loss', () => {
    goesOnAlike(busy());
    const { sim } = make('crowd');
    steps(sim, 5 * YEAR);
    expect(sim.merged).toBeGreaterThan(0);
    goesOnAlike(sim);
  });
  it('the setup is small, plain JSON and a copy', () => {
    const { sim } = only(...Array.from({ length: MAX_BODIES }, (_, i) => body(1 / 3, [i / 7, Math.PI, -1 / 9], [0.1, 0.2, 0.3], 0.1, 5800)));
    const setup = sim.serialize();
    expect(JSON.parse(JSON.stringify(setup))).toStrictEqual(setup);
    expect(JSON.stringify(setup).length).toBeLessThan(2500);
    setup.bodies[0]!.x[0] = 999;
    expect(sim.serialize().bodies[0]!.x[0]).toBe(0);
  });
  it('refuses a damaged setup and changes nothing', () => {
    const sim = busy();
    const good = sim.serialize();
    const one = good.bodies[0]!;
    const before = snapshot(sim);
    const bad: unknown[] = [
      null, undefined, 3, 'x', [], {},
      { ...good, v: 2 }, { ...good, c: '250' }, { ...good, merge: 1 }, { ...good, bodies: {} },
      { ...good, bodies: Array.from({ length: MAX_BODIES + 1 }, () => one) },
      { ...good, bodies: [null] }, { ...good, bodies: [{ ...one, x: [1, 2] }] }, { ...good, bodies: [{ ...one, v: 'v' }] }, { ...good, bodies: [one, { ...one, suns: undefined }] },
    ];
    for (const s of bad) expect(sim.deserialize(s).ok, JSON.stringify(s)).toBe(false);
    expect(snapshot(sim)).toEqual(before);
  });
  it('refuses a damaged run and changes nothing', () => {
    const sim = busy();
    const good = sim.running();
    const before = snapshot(sim);
    const change = (f: (r: any) => void): unknown => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const r = structuredClone(good);
      f(r);
      return r;
    };
    const bad: unknown[] = [null, undefined, 1, 'run', {}, []];
    for (const key of Object.keys(good) as (keyof MassesRun)[]) bad.push(change((r) => delete r[key]), change((r) => (r[key] = NaN)));
    bad.push(
      change((r) => (r.stepIndex = -1)), change((r) => (r.stepIndex = 1.5)), change((r) => (r.merged = -1)), change((r) => (r.roughness = Infinity)), change((r) => (r.kinks = -1)),
      change((r) => (r.gone = 0)), change((r) => (r.start.size = 0)), change((r) => (r.start.E = Infinity)), change((r) => (r.start.P = [0, 0])), change((r) => (r.start.L = [0, NaN, 0])),
      change((r) => (r.bodies[0].of = 4)), change((r) => (r.bodies[0].of = -1)), change((r) => (r.bodies[1].of = r.bodies[0].of)), change((r) => r.bodies.pop()), change((r) => (r.bodies[0] = null)),
      change((r) => delete r.bodies[0].mass), change((r) => (r.bodies[1].mass.x = [0, 0, NaN])), change((r) => (r.bodies[1].mass.v = null)), change((r) => (r.bodies[1].mass.m = -1)),
      change((r) => (r.bodies[1].mass.m = Infinity)), change((r) => (r.bodies[1].mass.radius = 0)), change((r) => (r.bodies[1].kelvin = NaN)), change((r) => (r.bodies[1].tau = Infinity)),
      change((r) => (r.bodies[1].path = [0, 0, 0])), change((r) => (r.bodies[1].path = new Float64Array(4))), change((r) => (r.bodies[1].path = Float64Array.of(0, NaN, 0))),
      change((r) => (r.bodies[1].path = new Float64Array(3 * PATH_POINTS + 3))),
    );
    bad.forEach((r, i) => expect(sim.resume(r), `case ${i}`).toBe(false));
    expect(snapshot(sim)).toEqual(before);
  });
  it('undo keeps the other bodies running', () => {
    const { sim } = make('pair');
    steps(sim, 500);
    const setup = sim.serialize();
    const before = state(sim).bodies;
    const id = sim.add(body(0, [8, 0, 0])).id!;
    expect(sim.deserialize(setup).ok).toBe(true);
    expect(sim.body(id)).toBeNull();
    expect(state(sim).bodies).toEqual(before);
    sim.remove(sim.bodies[2]!.id);
    sim.deserialize(setup);
    expect(state(sim).bodies.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(sim.time()).toBeCloseTo(500 * MASSES_DT, 12);
  });
  it('undo of another mass leaves the body where it is: its start is unchanged', () => {
    const { sim } = make('pair');
    steps(sim, 500);
    const setup = sim.serialize();
    const b = sim.bodies[0]!;
    const here = [...b.mass.x];
    sim.change(b.id, { suns: 2 });
    sim.deserialize(setup);
    expect(sim.bodies[0]!.mass.m).toBe(GM_ONE);
    expect(sim.bodies[0]!.mass.x).toEqual(here);
  });
});

describe('masses: size and independence', () => {
  it('a path keeps its newest PATH_POINTS points over 60 000 steps', () => {
    const { sim } = make('eight');
    steps(sim, 60_000);
    for (const b of sim.bodies) {
      expect(b.path.length).toBe(3 * PATH_POINTS);
      if (60_000 % PATH_EVERY === 0) expect(b.path.slice(-3)).toEqual(b.mass.x);
    }
  });
  it('speed with 10 bodies', () => {
    const { sim } = only(...Array.from({ length: MAX_BODIES }, (_, i) => body(0.3, [5 * Math.cos(i), 0, 5 * Math.sin(i)], [-2 * Math.sin(i), 0, 2 * Math.cos(i)])));
    sim.setMerge(false);
    const n = 2000;
    const t = performance.now();
    steps(sim, n);
    const each = (performance.now() - t) / n;
    console.log(`masses: ${(each * 1000).toFixed(1)} µs per step with ${sim.bodies.length} bodies; 240 steps are ${(240 * each).toFixed(1)} ms of each second`);
    expect(each).toBeLessThan(1000 / 240); // real time
  });
  it('two sims in two regions do not influence each other', () => {
    const other: Region = { center: [30, 0, -5], halfSize: 4, worldPerUnit: 0.5 };
    const a = make('pair').sim;
    const b = make('crowd', other).sim;
    const alone = [make('pair').sim, make('crowd').sim];
    for (let i = 0; i < 2000; i++) { a.step(); b.step(); }
    b.setC(1000);
    a.step();
    steps(alone[0]!, 2001);
    steps(alone[1]!, 2000);
    expect(state(a)).toStrictEqual(state(alone[0]!));
    expect(state(b)).toStrictEqual(state(alone[1]!));
    expect([a.c, b.c]).toEqual([SLOW_C_KMS, 1000]);
    expect(b.region).toBe(other);
  });
});
