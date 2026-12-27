import { describe, expect, it } from 'vitest';
import { allowed, woundMass2, type Wound } from '../../src/physics/strings/circle';
import { CIRCLE_CHALLENGE_ORDER, CIRCLE_PRESET_ORDER, MORE, RHO, TOP, WHOLE } from '../../src/modes/strings/sim/circleModel';
import { CIRCLE_REGION, CircleSim, STEP, type Which } from '../../src/modes/strings/sim/circleSim';
import { EPS, expectNear, expectRel, mulberry32, sumError, uniform } from '../physics/helpers';

const make = (preset?: string) => {
  const passed: string[] = [];
  const sim = new CircleSim(CIRCLE_REGION, { passed: (id) => passed.push(id) });
  if (preset) expect(sim.loadPreset(preset)).toBe(true);
  return { sim, passed };
};
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const SIDES: readonly Which[] = [0, 1];
const spots = Array.from({ length: 24 }, (_, i) => (2 * Math.PI * i) / 24);
const picture = (sim: CircleSim) => SIDES.flatMap((side) => spots.flatMap((s) => [sim.place(side, s), sim.place(side, s, 0.3)]));
const all = (sim: CircleSim) => json({ setup: sim.serialize(), run: sim.running(), picture: picture(sim) });
const run = (sim: CircleSim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };
const whole = (rand: () => number, k: number): number => Math.floor(rand() * (2 * k + 1)) - k;
/** Settings at random, inside what the sliders allow. */
const anything = (rand: () => number) => ({ rho: Math.exp(uniform(rand, Math.log(RHO[0]), Math.log(RHO[1]))), n: whole(rand, WHOLE), w: whole(rand, WHOLE), more: Math.floor(rand() * (MORE + 1)) });

describe('circle: the string and its partner', () => {
  it('always has as many quanta more on one wave as the brief says, and the partner has n and w exchanged', () => {
    const rand = mulberry32(740);
    const { sim } = make();
    for (let i = 0; i < 300; i++) {
      const e = anything(rand);
      expect(sim.set(e).ok).toBe(true);
      const [a, b] = [sim.state(0), sim.state(1)];
      expect(a.N - a.Nt).toBe(e.n * e.w + 0); // no −0
      expect(Math.min(a.N, a.Nt), 'the further vibrations come in pairs').toBe(e.more);
      expect([a.n, a.w, b.n, b.w, b.N, b.Nt]).toEqual([e.n, e.w, e.w, e.n, a.N, a.Nt]);
      expect(allowed(a) && allowed(b)).toBe(true);
      expect(sim.radius(0)).toBe(e.rho);
      expectRel(sim.radius(1) * e.rho, 1, 2 * EPS, 'the two radii');
      // the formula of the brief with α′ = 1, for both
      const size = (e.n / e.rho) ** 2 + (e.w * e.rho) ** 2 + 2 * (a.N + a.Nt + 2);
      expectNear(sim.mass2(), (e.n / e.rho) ** 2 + (e.w * e.rho) ** 2 + 2 * (a.N + a.Nt - 2), 8 * EPS * size, 'mass²');
      expectNear(woundMass2(b, sim.radius(1)), sim.mass2(), 16 * EPS * size, 'mass² of the partner');
    }
  });

  it('the parts of the mass add up to it; on the other side momentum and winding have changed places', () => {
    const rand = mulberry32(741);
    const { sim } = make();
    for (let i = 0; i < 100; i++) {
      sim.set(anything(rand));
      const [a, b] = [sim.parts(0), sim.parts(1)];
      const size = a.momentum + a.winding + a.vibration + 4;
      expectNear(a.momentum + a.winding + a.vibration - 4, sim.mass2(), 8 * EPS * size, 'sum');
      expectNear(b.momentum, a.winding, 8 * EPS * size, 'momentum there, winding here');
      expectNear(b.winding, a.momentum, 8 * EPS * size, 'winding there, momentum here');
      expect(b.vibration).toBe(a.vibration);
      expect(Math.min(a.momentum, a.winding, a.vibration)).toBeGreaterThanOrEqual(0);
    }
  });

  it('changing sides: what was the partner is the circle now, in the same place at the same moment', () => {
    const [{ sim }, { sim: twin }] = [make(), make()];
    for (const s of [sim, twin]) {
      s.set({ rho: 1.7, n: 1, w: -2, more: 1 });
      run(s, 200);
    }
    const [a, b] = SIDES.map((side) => spots.map((s) => sim.place(side, s)));
    const mass = sim.mass2();
    sim.swap();
    expect(sim.setup).toMatchObject({ n: -2, w: 1, more: 1 });
    expectRel(sim.setup.rho, 1 / 1.7, 2 * EPS, 'radius');
    // a sum of four terms, as above
    expectNear(sim.mass2(), mass, 16 * EPS * (1 / 1.7 ** 2 + (2 * 1.7) ** 2 + 2 * (2 + 1 + 1 + 2)), 'mass²');
    // where it is now is taken over as it is
    expect(spots.map((s) => sim.place(0, s))).toEqual(b);
    expect(spots.map((s) => sim.place(1, s))).toEqual(a);
    // and from there it moves as one that did not change sides. All angles are below 25 (two rounds, twice) and a few roundings of numbers of that size; the vibrations are not larger than 6 together
    run(sim, 50);
    run(twin, 50);
    for (const s of spots) {
      for (const side of SIDES) {
        const [p, q] = [sim.place(side, s), twin.place(side === 0 ? 1 : 0, s)];
        expectNear(p.angle, q.angle, 4 * EPS * 25, 'angle');
        expectNear(p.along, q.along, 4 * EPS * 25 * 6, 'along the tube');
      }
    }
    expect(sim.place(0, 1).angle).not.toBe(b![0]!.angle);
  });
});

describe('circle: the ladder', () => {
  it('has every allowed state up to its top, and the own one among them', () => {
    const rand = mulberry32(742);
    const { sim } = make();
    let inside = 0;
    for (let i = 0; i < 150; i++) {
      const e = anything(rand);
      sim.set(e);
      const rungs = sim.rungs();
      rungs.forEach((r, k) => {
        expect(r.mass2).toBeLessThanOrEqual(TOP);
        if (k > 0) expect(r.mass2).toBeGreaterThan(rungs[k - 1]!.mass2);
      });
      expect(rungs[0]!.mass2, 'the string without anything').toBe(-4);
      const own = rungs.find((r) => Math.abs(r.mass2 - sim.mass2()) < 1e-8);
      expect(own !== undefined).toBe(sim.mass2() <= TOP);
      if (!own) continue;
      inside++;
      expect(own.states).toContainEqual(sim.state(0));
      expect(sim.rung(), 'which one it is').toBe(rungs.indexOf(own));
    }
    expect(inside).toBeGreaterThan(20);
    sim.set({ rho: 0.2, n: 4, w: 0, more: 0 });
    expect(sim.mass2()).toBeGreaterThan(TOP);
    expect(sim.rung()).toBe(-1);
    expect(sim.rungs(), 'kept until the radius changes').toBe(sim.rungs());
  });

  it('is the same at R and at 1/R, however small the circle', () => {
    const rand = mulberry32(743);
    const { sim } = make();
    for (let i = 0; i < 20; i++) {
      sim.set(anything(rand));
      const here = sim.rungs();
      sim.swap();
      const there = sim.rungs();
      expect(there.length).toBe(here.length);
      here.forEach((r, k) => expectNear(there[k]!.mass2, r.mass2, 1e-9 + 1e-12, 'mass²')); // masses closer than 1e-9 are one
    }
  });

  it('a rung builds its states one after the other, only those the sliders have', () => {
    const { sim } = make();
    sim.set({ rho: 1, n: 0, w: 0, more: 0 });
    // R = 1: momentum 1 or winding 1, both signs, have the same mass −3
    const at = sim.rungs().findIndex((r) => r.mass2 === -3);
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      expect(sim.pick(at).ok).toBe(true);
      expect(sim.mass2()).toBe(-3);
      seen.add(`${sim.setup.n} ${sim.setup.w}`);
    }
    expect([...seen].sort()).toEqual(['-1 0', '0 -1', '0 1', '1 0']);
    expect(sim.pick(at).ok, 'and round again').toBe(true);
    expect(seen.has(`${sim.setup.n} ${sim.setup.w}`)).toBe(true);
    // whatever the circle: the state that is built has the mass of the rung
    const rand = mulberry32(747);
    for (let i = 0; i < 12; i++) {
      sim.set({ rho: i === 0 ? 1 : anything(rand).rho });
      sim.rungs().forEach((r, k) => {
        for (let again = 0; again < 3; again++) {
          if (!sim.pick(k).ok) continue;
          expect(sim.rung(), `R = ${sim.setup.rho}, rung ${k}`).toBe(k);
          expectNear(sim.mass2(), r.mass2, 1e-9 + 1e-12, 'its mass'); // masses closer than 1e-9 are one
        }
      });
    }
    // on the top rung lies a string with four pairs of vibrations, and the slider ends at three
    sim.set({ rho: 1.37, n: 0, w: 0, more: 0 });
    expect(sim.rungs().at(-1)).toMatchObject({ mass2: TOP, states: [{ n: 0, w: 0, N: 4, Nt: 4 }] });
    expect(sim.pick(sim.rungs().length - 1).ok).toBe(false);
    // a wide circle has rungs with more momentum than the slider goes
    sim.set({ rho: 5, n: 0, w: 0, more: 0 });
    const far = sim.rungs().findIndex((r) => r.states.every((s) => Math.abs(s.n) > WHOLE));
    expect(far).toBeGreaterThan(0);
    const before = all(sim);
    for (const bad of [far, -1, 1e6, 0.5, NaN]) expect(sim.pick(bad).ok, String(bad)).toBe(false);
    expect(all(sim)).toEqual(before);
  });
});

describe('circle: the motion', () => {
  const h = 0.01;
  /** Ẋ and X′ along the tube and round it (α′ = c = 1), only from where the string is. */
  const measured = (sim: CircleSim, side: Which, s: number) => {
    const d = 1e-4;
    const [f, b, r, l] = [sim.place(side, s, h), sim.place(side, s, -h), sim.place(side, s + d), sim.place(side, s - d)];
    const R = sim.radius(side);
    return { v: [(f.along - b.along) / (2 * h * STEP), (R * (f.angle - b.angle)) / (2 * h * STEP)] as const, x: [(r.along - l.along) / (2 * d), (R * (r.angle - l.angle)) / (2 * d)] as const };
  };

  it('obeys the constraints of a string on the whole, with just the energy of its state, on both sides', () => {
    const rand = mulberry32(744);
    const { sim } = make();
    for (let i = 0; i < 40; i++) {
      const e = { ...anything(rand), n: whole(rand, 2), w: whole(rand, 2) };
      sim.set(e);
      run(sim, Math.floor(400 * rand()));
      for (const side of SIDES) {
        const s: Wound = sim.state(side);
        const R = sim.radius(side);
        // the energy of the classical string: all but the zero point
        const E2 = (s.n / R) ** 2 + (s.w * R) ** 2 + 2 * (s.N + s.Nt);
        expectRel(sim.energy(), Math.sqrt(E2), 4 * EPS, 'energy');
        let [size, slide] = [0, 0];
        for (const σ of spots) {
          const { v, x } = measured(sim, side, σ);
          // time in units of the string's own: X⁰ = E·τ
          size += (E2 * (v[0] ** 2 + v[1] ** 2) + x[0] ** 2 + x[1] ** 2) / spots.length;
          slide += (Math.sqrt(E2) * (v[0] * x[0] + v[1] * x[1])) / spots.length;
        }
        // differences: third derivatives at most N²·slope, N ≤ 7, (1e-4)²/6 and (0.01·STEP/E)²/6; rounding 1e-16·100/1e-4
        expectNear(size, E2, 1e-6 * (E2 + 1), `${JSON.stringify(e)} side ${side}: Ẋ² + X′² = E²`);
        expectNear(slide, 0, 1e-6 * (E2 + 1), `${JSON.stringify(e)} side ${side}: Ẋ·X′ = 0`);
      }
    }
  });

  it('is wound w times, goes round at momentum over energy, never faster than light, and the partner has it the other way round', () => {
    const rand = mulberry32(745);
    const { sim } = make();
    for (let i = 0; i < 60; i++) {
      const e = anything(rand);
      sim.set(e);
      run(sim, 5);
      for (const side of SIDES) {
        const s = sim.state(side);
        const far = Math.abs(sim.place(side, 0).angle) + 2 * Math.PI * Math.abs(s.w);
        expectNear(Math.abs(sim.place(side, 2 * Math.PI).angle - sim.place(side, 0).angle), 2 * Math.PI * Math.abs(s.w), 4 * EPS * far, 'times round');
        const E = sim.energy();
        const speed = E === 0 ? 0 : s.n / sim.radius(side) / E;
        expectNear(sim.speed(side), speed, 4 * EPS, 'speed');
        // the difference of two angles, each rounded, over a fiftieth of a step
        expectNear(measured(sim, side, 1).v[1], speed, (sim.radius(side) * 4 * EPS * (far + 1)) / (2 * h * STEP) + 4 * EPS, 'speed on the tube');
        expect(Math.abs(sim.speed(side))).toBeLessThanOrEqual(1);
      }
    }
    // nothing but momentum: at the speed of light on this side, at rest and wound on the other
    sim.set({ rho: 2, n: 1, w: 0, more: 0 });
    expect([sim.speed(0), sim.speed(1)]).toEqual([1, 0]);
  });

  it('both descriptions have the same vibrations along the tube', () => {
    const { sim } = make();
    sim.set({ rho: 0.6, n: 2, w: 1, more: 2 });
    run(sim, 77);
    for (const s of spots) expect(sim.place(1, s).along).toBe(sim.place(0, s).along);
    expect(spots.some((s) => Math.abs(sim.place(0, s).along) > 0.5)).toBe(true);
  });

  it('a string with nothing at all rests as a point', () => {
    const { sim } = make();
    sim.set({ rho: 2, n: 0, w: 0, more: 0 });
    const before = picture(sim);
    run(sim, 300);
    expect(picture(sim)).toEqual(before);
    expect(new Set(before.map((p) => `${p.along} ${p.angle}`)).size).toBe(1);
    expect([sim.energy(), sim.speed(0), sim.speed(1)]).toEqual([0, 0, 0]);
  });

  it('a slider does not make it jump: it goes on from where it is', () => {
    const { sim } = make();
    sim.set({ rho: 0.5, n: 2, w: 1, more: 1 });
    run(sim, 5000);
    const before = SIDES.map((side) => sim.place(side, 0));
    for (const rho of [0.51, 3, 0.5]) {
      sim.set({ rho });
      SIDES.forEach((side) => {
        expect(sim.place(side, 0)).toEqual(before[side]);
      });
    }
    expect(sim.stepIndex).toBe(5000);
  });

  it('runs backwards the same way, and [R] starts again', () => {
    const { sim } = make('spiral');
    const start = picture(sim);
    run(sim, 700);
    const later = picture(sim);
    run(sim, 300);
    run(sim, 300, -1);
    expect(picture(sim)).toEqual(later);
    expect(later).not.toEqual(start);
    expect(sim.time()).toBe(700 * STEP);
    expect(sim.time(0.5)).toBe(700.5 * STEP);
    sim.set({ rho: 2 });
    sim.set({ rho: 1.25 });
    const revision = sim.revision;
    sim.reset();
    expect(picture(sim), 'also after changes on the way').toEqual(start);
    expect(sim.stepIndex).toBe(0);
    expect(sim.revision).toBeGreaterThan(revision);
  });

  it('the live checks hold for every preset at any time, and notice a wrong state', () => {
    const rand = mulberry32(746);
    for (const id of CIRCLE_PRESET_ORDER) {
      const { sim } = make(id);
      run(sim, Math.floor(3000 * rand()));
      const c = sim.checks();
      // masses relative to the sum of their terms, as above
      expectNear(c.ladders, 0, 16 * EPS, `${id}: ladders`);
      // Sums over 64 spots, relative to the energy². With m vibrations in a wave, the squares of the slopes are off by up to 4·m angles. An angle is overtone·(σ ± τ) + 1.1·(overtone − 1), and four roundings of a number of that size.
      // Those have nothing to do with each other: their mean is less than half as large as the largest can be (7 standard deviations)
      const [E, extra] = [sim.energy(), Math.abs(sim.setup.n * sim.setup.w)];
      const m = extra > 1 && sim.setup.more > 0 ? 2 : 1;
      const angle = Math.max(1, extra) * (2 * Math.PI + (E > 0 ? sim.time() / E : 0) + 1.1);
      const tol = sumError(64) + (4 * m * 2 * EPS * angle) / 2;
      expectNear(c.slide, 0, tol, `${id}: slide`);
      expectNear(c.energy, 0, tol, `${id}: energy`);
    }
    const { sim } = make('spiral');
    run(sim, 50);
    const wrong = Object.assign(Object.create(sim) as CircleSim, { energy: () => 2 * sim.energy(), radius: (side: Which) => (side === 0 ? sim.setup.rho : 1.01 / sim.setup.rho) }).checks();
    expect(Math.min(wrong.ladders, wrong.energy)).toBeGreaterThan(1e-3);
    // one quantum too many on one wave: the string would slide along itself
    const uneven = Object.assign(Object.create(sim) as CircleSim, { state: (side: Which) => { const s = sim.state(side); return { ...s, N: s.N + 1 }; } }).checks();
    expect(uneven.slide).toBeGreaterThan(1e-2);
  });
});

describe('circle: bad input', () => {
  it('keeps numbers inside their limits, whole ones whole, and refuses what is no number', () => {
    const { sim } = make();
    const first = sim.revision;
    expect(sim.set({ rho: 1e9, n: 99, w: -99, more: 99 }).ok).toBe(true);
    expect(sim.revision, 'a change is noticed').toBeGreaterThan(first);
    expect(sim.setup).toEqual({ rho: RHO[1], n: WHOLE, w: -WHOLE, more: MORE });
    sim.set({ rho: -3, n: 1.4, w: -0.6, more: -5 });
    expect(sim.setup).toEqual({ rho: RHO[0], n: 1, w: -1, more: 0 });
    sim.set({ n: -0.2 });
    expect(Object.is(sim.setup.n, 0), 'no −0').toBe(true);
    const before = all(sim);
    const revision = sim.revision;
    for (const bad of [{ rho: NaN }, { n: Infinity }, { w: '1' as never }, { more: null as never }, { rho: 2, n: NaN }]) expect(sim.set(bad).ok, JSON.stringify(bad)).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.revision).toBe(revision);
  });
});

describe('circle: challenges', () => {
  it('no challenge is solved before one has done something', () => {
    for (const id of CIRCLE_CHALLENGE_ORDER) {
      const { sim, passed } = make();
      expect(sim.startChallenge(id)).toBe(true);
      run(sim, 100);
      sim.judge();
      expect(passed, id).toEqual([]);
      expect(sim.status().text.length).toBeGreaterThan(10);
      expect(sim.pick(0).ok, 'the ladder does not give the answer away').toBe(false);
    }
  });

  it('the circle that is its own partner: R = √α′, and nothing near it', () => {
    const { sim, passed } = make();
    sim.startChallenge('own');
    for (const rho of [0.2, 0.98, 1.02, 5]) {
      sim.set({ rho });
      sim.judge();
    }
    expect(passed).toEqual([]);
    sim.set({ rho: 1 });
    sim.judge();
    sim.judge();
    expect(passed).toEqual(['own']);
  });

  it('a wound string that vibrates and has no mass: only with R = √α′ and n = w or n = −w = ±1', () => {
    const { sim, passed } = make();
    const found: string[] = [];
    for (const rho of [0.5, 0.8, 0.95, 1, 1.05, 1.3, 2]) {
      for (let n = -WHOLE; n <= WHOLE; n++) {
        for (let w = -WHOLE; w <= WHOLE; w++) {
          for (let more = 0; more <= MORE; more++) {
            sim.startChallenge('massless');
            sim.set({ rho, n, w, more });
            if (sim.status().met) found.push([rho, n, w, more].join(' '));
          }
        }
      }
    }
    expect(found.sort()).toEqual(['1 -1 -1 0', '1 -1 1 0', '1 1 -1 0', '1 1 1 0']);
    // R = 2, wound once: no mass either, but it does not vibrate
    sim.set({ rho: 2, n: 0, w: 1, more: 0 });
    expect(sim.mass2()).toBe(0);
    expect(sim.status().met).toBe(false);
    sim.set({ rho: 1, n: 1, w: 1, more: 0 });
    sim.judge();
    expect(passed).toEqual(['massless']);
    run(sim, 5);
    sim.loadPreset('wound');
    expect([sim.challenge, sim.stepIndex], 'a preset ends the challenge and starts the clock').toEqual([null, 0]);
  });
});

describe('circle: persistence', () => {
  it('the presets are what their names say', () => {
    const what = CIRCLE_PRESET_ORDER.map((id) => {
      const { sim } = make(id);
      const { n, w } = sim.setup;
      return [id, n, w, Number(sim.mass2().toFixed(2)), Number(sim.speed(0).toFixed(2))];
    });
    // name, momentum, winding, α′M² = (n/ρ)² + (wρ)² + 2(N + Ñ − 2), speed n/ρ over the root of the same without the −4
    expect(what).toEqual([
      ['spiral', 1, 2, 6.89, 0.24], ['wound', 0, 1, 2.25, 0], ['runner', 1, 0, 2.04, 0.58], ['crown', 3, 1, 8.25, 0.57], ['wide', 2, 0, 0.25, 0.24], ['narrow', 0, 2, 0.25, 0], ['special', 1, 1, 0, 0.5], ['unaware', 0, 0, 0, 0],
    ]);
  });

  it('every preset and challenge loads, and goes on exactly from a save, also after changes on the way', () => {
    for (const id of [...CIRCLE_PRESET_ORDER, ...CIRCLE_CHALLENGE_ORDER]) {
      const { sim } = make();
      expect(CIRCLE_PRESET_ORDER.includes(id) ? sim.loadPreset(id) : sim.startChallenge(id)).toBe(true);
      run(sim, 321);
      sim.set({ rho: 1.3 });
      run(sim, 100);
      const b = make('wound').sim;
      run(b, 11);
      const saved = json({ ...sim.serialize(), run: sim.running() });
      expect(b.deserialize(saved).ok, id).toBe(true);
      const revision = b.revision;
      expect(b.resume(saved.run)).toBe(true);
      expect(b.revision, 'the picture has to follow').toBeGreaterThan(revision);
      expect(all(b), id).toEqual(all(sim));
      run(sim, 55);
      run(b, 55);
      expect(all(b), id).toEqual(all(sim));
    }
    const { sim } = make();
    for (const id of ['nothing', 'toString', 'constructor']) {
      expect(sim.loadPreset(id)).toBe(false);
      expect(sim.startChallenge(id)).toBe(false);
    }
    expect(sim.startChallenge(null)).toBe(true);
  });

  it('refuses what is no setup and no running state, and changes nothing then', () => {
    const { sim } = make('spiral');
    const good = json(sim.serialize());
    const at = json(sim.running());
    sim.startChallenge('own');
    run(sim, 12);
    const before = all(sim);
    for (const bad of [null, 7, 'x', {}, { ...good, v: 2 }, { ...good, rho: '1' }, { ...good, n: null }, { ...good, w: NaN }, { ...good, more: undefined }]) expect(sim.deserialize(bad).ok, JSON.stringify(bad)).toBe(false);
    for (const bad of [null, {}, { ...at, stepIndex: 0.5 }, { ...at, since: 'x' }, { ...at, tau: null }, { ...at, round: [0] }, { ...at, round: [0, NaN] }]) expect(sim.resume(bad), JSON.stringify(bad)).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.deserialize({ ...good, challenge: 'toString', n: 1e6 }).ok).toBe(true);
    expect(sim.challenge).toBeNull();
    expect(sim.setup.n, 'inside the limits').toBe(WHOLE);
  });

  it('a copy of the setup does not reach into the simulation', () => {
    const { sim } = make('spiral');
    const copy = sim.serialize() as unknown as { rho: number };
    const r = sim.running() as unknown as { round: number[] };
    run(sim, 3);
    copy.rho = 77;
    r.round[0] = 77;
    expect(sim.setup.rho).toBeLessThan(10);
    expect(Math.abs(sim.place(0, 0).angle)).toBeLessThan(10);
  });
});
