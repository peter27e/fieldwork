import { describe, expect, it } from 'vitest';
import { toWorld, type Region } from '../../src/physics/core/region';
import { add, addScaled, cross, distance, dot, norm, normalize, normSq, scale, sub, type Vec3 } from '../../src/physics/core/vec3';
import { centre, driftOf, lengthOf, measured, periodOf, position, tangent, velocity, type Strand } from '../../src/physics/strings/strand';
import { DT } from '../../src/modes/strings/sim/film';
import { MOTION_CHALLENGE_ORDER, MOTION_PRESET_ORDER, SLIDERS, STOP_KNOCKS, STOP_SPEED } from '../../src/modes/strings/sim/motionModel';
import { MAX_KNOCKS, MAX_LENGTH, MOTION_REGION, MotionSim } from '../../src/modes/strings/sim/motionSim';
import { EPS, expectNear, expectVecNear, mulberry32, randomUnitVector, sumError, uniform } from '../physics/helpers';
import { bookError } from '../physics/strings/shapes';

const make = (preset = 'circles', region: Region = MOTION_REGION) => {
  const passed: string[] = [];
  const sim = new MotionSim(region, { passed: (id) => passed.push(id) });
  sim.loadPreset(preset);
  return { sim, passed };
};
const run = (sim: MotionSim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** Everything one can ask the strings now, to the last bit. */
const picture = (sim: MotionSim): number[][] =>
  sim.strings().flatMap((l) => Array.from({ length: 40 }, (_, i) => (i * lengthOf(l.strand)) / 40).flatMap((x) => [sim.place(l, x), sim.place(l, x, 0.3), sim.velocityOf(l, x)]));
const all = (sim: MotionSim) => json({ setup: sim.serialize(), run: sim.running(), picture: picture(sim) });
const only = (sim: MotionSim) => { const s = sim.strings(); expect(s).toHaveLength(1); return s[0]!; };
const momentum = (sim: MotionSim): Vec3 => sim.strings().reduce<Vec3>((p, l) => addScaled(p, driftOf(l.strand), lengthOf(l.strand)), [0, 0, 0]);
/** Rounding in length, momentum and place of a string that nothing has hit, as a share of them: sums over its arcs, and a frame blows up the rounding of every length by 4·γ² (see `FASTEST` in `wave.ts`). */
const rounded = (s: Strand): number => sumError(s.left.count) + (4 * EPS) / (1 - normSq(driftOf(s)));
/** A closed line round the direction m, r radians away from it. */
const round = (m: Vec3, r: number, n = 60): Vec3[] => {
  const a = normalize([m[1] - m[2], m[2] - m[0], m[0] - m[1]]);
  const b: Vec3 = [m[1] * a[2] - m[2] * a[1], m[2] * a[0] - m[0] * a[2], m[0] * a[1] - m[1] * a[0]];
  return Array.from({ length: n }, (_, i) => normalize(add(scale(m, Math.cos(r)), add(scale(a, Math.sin(r) * Math.cos((6.2 * i) / n)), scale(b, Math.sin(r) * Math.sin((6.2 * i) / n))))));
};

describe('motion: setups', () => {
  it('every preset and challenge loads, and loads again from its save', () => {
    for (const id of [...MOTION_PRESET_ORDER, ...MOTION_CHALLENGE_ORDER]) {
      const { sim } = make(MOTION_PRESET_ORDER.includes(id) ? id : 'ring');
      if (MOTION_CHALLENGE_ORDER.includes(id)) expect(sim.startChallenge(id)).toBe(true);
      const b = make('rod').sim;
      expect(b.deserialize(json(sim.serialize())).ok, id).toBe(true);
      expect(all(b), id).toEqual(all(sim));
    }
    const { sim } = make();
    expect(sim.loadPreset('nothing')).toBe(false);
    expect(sim.loadPreset('toString')).toBe(false);
    expect(sim.startChallenge('toString')).toBe(false);
  });

  it('a slider changes the string at once and leaves the clock alone; it is held within its limits', () => {
    const { sim } = make('circles');
    run(sim, 200);
    const revision = sim.revision;
    expect(sim.setCurve('right', { tilt: 40, waves: 3, height: 30 }).ok).toBe(true);
    expect(sim.stepIndex).toBe(200);
    expect(sim.revision).toBeGreaterThan(revision);
    expect(sim.setup.right).toMatchObject({ tilt: 40, waves: 3, height: 30, drawn: null });
    sim.setCurve('left', { turns: 1e9, waves: 2.4, height: -5, tilt: 999 });
    expect(sim.setup.left).toMatchObject({ turns: SLIDERS.turns[1], waves: 2, height: SLIDERS.height[0], tilt: SLIDERS.tilt[1] });
    sim.setLength(1e9);
    expect(sim.setup.length).toBe(SLIDERS.length[1]);
    sim.setTension(0);
    expect(sim.setup.tension).toBe(SLIDERS.tension[0]);
  });

  it('another length: the string is as far in its period as before, only larger', () => {
    const { sim } = make('circles');
    run(sim, 640);
    const before = only(sim);
    const shape = [0, 0.2, 0.7].map((x) => scale(sim.place(before, x * 20), 1 / 20));
    sim.setLength(30);
    expect(sim.stepIndex).toBe(960);
    // two strings, each with the place where it begins and a stretch of both waves, no longer than 1.2 times itself
    const { strand } = only(sim);
    [0, 0.2, 0.7].forEach((x, i) => expectVecNear(scale(sim.place(only(sim), x * 30), 1 / 30), shape[i]!, 2 * (1 + 1.2) * rounded(strand), 'shape'));
  });

  it('open or closed, another velocity: a new film', () => {
    const { sim } = make('circles');
    run(sim, 100);
    sim.setOpen(true);
    expect([sim.stepIndex, only(sim).strand.open]).toEqual([0, true]);
    run(sim, 100);
    sim.setSpeed(0.6);
    expect(sim.stepIndex).toBe(0);
    expectNear(norm(driftOf(only(sim).strand)), 0.6, rounded(only(sim).strand), 'speed');
    sim.setSpeed(7);
    expectNear(norm(driftOf(only(sim).strand)), SLIDERS.speed[1], rounded(only(sim).strand), 'limit');
  });

  it('a curve drawn by hand replaces the sliders, and a slider replaces it', () => {
    const { sim } = make('circles');
    expect(sim.draw('left', round([0, 0, 1], 0.7)).ok).toBe(true);
    expect(sim.setup.left.drawn).not.toBeNull();
    const before = all(sim);
    expect(sim.draw('left', [[0, 0, 1]]).ok).toBe(false);
    expect(all(sim)).toEqual(before);
    sim.setCurve('left', { tilt: 10 });
    expect(sim.setup.left.drawn).toBeNull();
  });
});

describe('motion: bad input', () => {
  it('is refused and changes nothing', () => {
    const { sim } = make('circles');
    run(sim, 100);
    expect(sim.knock(0, 3, [0, 1, 0], 1).ok).toBe(true);
    const before = all(sim);
    const revision = sim.revision;
    const life = only(sim).id;
    const refused = [
      sim.knock(0, 3, [0, 1, 0], 1), sim.knock(99, 3, [0, 1, 0], 1), sim.knock(NaN, 3, [0, 1, 0], 1), sim.knock(life, NaN, [0, 1, 0], 1), sim.knock(life, 3, [0, NaN, 0], 1), sim.knock(life, 3, [0, Infinity, 0], 1),
      sim.knock(life, 3, [0, 1, 0], 0), sim.knock(life, 3, [0, 1, 0], NaN), sim.knock(life, 3, [0, 1e6, 0], 1), sim.setCurve('left', { tilt: NaN }), sim.setCurve('middle' as never, { tilt: 3 }),
      sim.draw('left', []), sim.draw('left', [[NaN, 0, 0], [0, 1, 0], [0, 0, 1]]), sim.setLength(NaN), sim.setTension(NaN), sim.setSpeed(NaN), sim.setOpen('yes' as never),
    ];
    refused.forEach((r, i) => expect(r.ok, `action ${i}`).toBe(false));
    expect(all(sim)).toEqual(before);
    expect(sim.revision).toBe(revision);
  });

  it('damaged setups and damaged runs too', () => {
    const { sim } = make('circles');
    sim.draw('right', round([0, 1, 0], 0.6));
    run(sim, 77);
    sim.knock(0, 3, [0, 2, 1], 1);
    run(sim, 30);
    sim.knock(1, 9, [1, 0, 0], 2);
    const before = all(sim);
    const good = json(sim.serialize());
    const setups: unknown[] = [
      null, 3, 'x', [], {}, { ...good, v: 2 }, { ...good, open: 1 }, { ...good, length: '20' }, { ...good, length: null }, { ...good, tension: null }, { ...good, speed: null }, { ...good, heading: [0, 0] }, { ...good, heading: [0, 0, 0] }, { ...good, heading: [0, null, 0] },
      { ...good, start: null }, { ...good, left: null }, { ...good, left: { ...good.left, tilt: null } }, { ...good, right: { ...good.right, drawn: [1, 2, 3] } }, { ...good, right: { ...good.right, drawn: [1, 2, 3, null] } },
      { ...good, right: { ...good.right, drawn: Array.from({ length: 1002 }, () => 1) } }, { ...good, right: { ...good.right, drawn: [10, 10, 10, 10, 10, 10] } }, { ...good, right: { ...good.right, drawn: 'x' } }, { ...good, right: { ...good.right, corners: 3 } },
      { ...good, right: { ...good.right, drawn: good.right.drawn!.slice(1) } }, { ...good, right: { ...good.right, drawn: Array.from({ length: 501 }, (_, i) => [7 * i, i % 2 ? 300 : 290]).flat() } },
    ];
    setups.forEach((s, i) => expect(sim.deserialize(s).ok, `setup ${i}`).toBe(false));
    const r = json(sim.running());
    const k = r.knocks[1]!;
    const runs: unknown[] = [
      null, 3, {}, { ...r, stepIndex: 1.5 }, { ...r, stepIndex: null }, { ...r, knocks: null }, { ...r, knocks: [null] }, { ...r, knocks: [k] }, { ...r, knocks: [r.knocks[0], { ...k, string: 5 }] }, { ...r, knocks: [r.knocks[0], { ...k, step: 3 }] },
      { ...r, knocks: [r.knocks[0], { ...k, step: 90.5 }] }, { ...r, knocks: [r.knocks[0], { ...k, sigma: null }] }, { ...r, knocks: [r.knocks[0], { ...k, impulse: [0, 1] }] }, { ...r, knocks: [r.knocks[0], { ...k, impulse: [0, 1e7, 0] }] },
      { ...r, knocks: [r.knocks[0], { ...k, width: 0 }] }, { ...r, knocks: Array.from({ length: MAX_KNOCKS + 1 }, (_, i) => ({ ...r.knocks[0]!, string: i, impulse: [0, 1e-3, 0] })) },
      { ...r, knocks: [r.knocks[0], { ...r.knocks[0]!, step: 3 }] },
      // numbers, but nothing a string could be made of: so late that the clock no longer knows metres, and a blow whose size is infinite
      ...[1e13, Number.MAX_SAFE_INTEGER].map((step) => ({ ...r, knocks: [{ ...r.knocks[0]!, step }] })), { ...r, knocks: [{ ...r.knocks[0]!, impulse: [1.7e308, 1.7e308, 0] }] },
    ];
    runs.forEach((x, i) => expect(sim.resume(x), `run ${i}`).toBe(false));
    expect(all(sim)).toEqual(before);
    // the same with a knock given at such a time
    expect(sim.resume({ stepIndex: Number.MAX_SAFE_INTEGER, knocks: [] })).toBe(true);
    const late = all(sim);
    expect(sim.knock(0, 3, [0, 2, 1], 1).ok).toBe(false);
    expect(all(sim)).toEqual(late);
  });
});

describe('motion: time', () => {
  it('n steps forwards and n back: the same to the last bit, also through knocks', () => {
    const { sim } = make('whip');
    run(sim, 50);
    const start = picture(sim);
    run(sim, 20);
    sim.knock(0, 5, [0, 2, 0], 1);
    run(sim, 30);
    sim.knock(1, 12, [1, 0, 3], 2);
    run(sim, 400);
    const end = picture(sim);
    run(sim, 450, -1);
    expect(sim.stepIndex).toBe(50);
    expect(picture(sim)).toEqual(start);
    run(sim, 450);
    expect(picture(sim)).toEqual(end);
    run(sim, 2000, -1);
    expect(sim.stepIndex).toBeLessThan(0);
    expect(only(sim).id).toBe(0);
  });

  it('is where the closed formula says after any number of steps, counted from where in its period the film begins', () => {
    for (const id of ['flying', 'ring', 'openRod']) {
      const { sim } = make(id);
      if (id === 'openRod') expect(sim.deserialize({ ...json(sim.serialize()), start: 0.3 }).ok).toBe(true);
      run(sim, 5000);
      const { strand } = only(sim);
      const t = sim.setup.start * periodOf(strand) + 5000 * DT;
      for (const x of [0, 3, 11]) expect(sim.place(only(sim), x), id).toEqual(position(strand, t, x));
      expect(sim.time()).toBe(5000 * DT);
      expect(sim.time(0.5)).toBe(5000.5 * DT);
    }
  });

  it('a new start: no knocks, time 0', () => {
    const { sim } = make('circles');
    const fresh = all(sim);
    run(sim, 100);
    sim.knock(0, 3, [0, 2, 1], 1);
    run(sim, 100);
    sim.reset();
    expect(all(sim)).toEqual(fresh);
  });
});

describe('motion: a knock', () => {
  it('changes how the string moves, not where it is, and the momentum by what it took in', () => {
    const rand = mulberry32(711);
    for (const id of ['circles', 'whip', 'square', 'flying', 'openRod']) {
      const { sim } = make(id);
      run(sim, 300);
      let sum = momentum(sim);
      let off = rounded(only(sim).strand) * lengthOf(only(sim).strand);
      for (let k = 0; k < 5; k++) {
        const life = only(sim);
        const L = lengthOf(life.strand);
        const outline = Array.from({ length: 300 }, (_, i) => sim.place(life, (i * L) / 300));
        const middle = centre(life.strand, sim.film.own(life, sim.stepIndex));
        const impulse = scale(randomUnitVector(rand), 2);
        expect(sim.knock(life.id, uniform(rand, 0, L), impulse, 1.2).ok, id).toBe(true);
        const after = only(sim);
        expect(after.id).toBe(k + 1);
        sum = add(sum, sim.knocks.at(-1)!.taken);
        off += bookError(after.strand, impulse);
        expectVecNear(momentum(sim), sum, off, `${id}: momentum`);
        // the outline is the same; the places on it are counted differently
        const L2 = lengthOf(after.strand);
        // at the ends of the new arcs it is so to rounding; between them the two directions are off by up to 1e-3, so the place by up to 1e-3 · length/2 of the longest arc that turns
        const { left, right } = after.strand;
        const longest = Math.max(...[left, right].flatMap((w) => Array.from({ length: w.count }, (_, i) => w.arc(i))).filter((a) => distance(a.from, a.to) > 0).map((a) => a.length));
        for (const p of outline) expect(sim.nearest(toWorld(sim.region, p))!.distance, id).toBeLessThan(5e-4 * longest);
        // the centre of energy moves towards the place that got energy
        expect(distance(centre(after.strand, sim.film.own(after, sim.stepIndex)), middle)).toBeLessThan(L2 / 2);
        run(sim, 90);
      }
    }
  });

  it('has a width between 10 cm and 20 m, whatever is asked for, and can be saved', () => {
    for (const [asked, got] of [[1e-6, 0.1], [1.7, 1.7], [1e6, 20]] as const) {
      const { sim } = make('circles');
      run(sim, 40);
      expect(sim.knock(0, 5, [0, 1, 0], asked).ok).toBe(true);
      expect(sim.knocks[0]!.width).toBe(got);
      const b = make('circles').sim;
      expect(b.resume(json(sim.running()))).toBe(true);
      expect(all(b)).toEqual(all(sim));
    }
  });

  it('in the past: what was knocked later is gone', () => {
    const { sim } = make('circles');
    run(sim, 100);
    sim.knock(0, 3, [0, 2, 0], 1);
    run(sim, 100);
    sim.knock(1, 3, [2, 0, 0], 1);
    run(sim, 100);
    run(sim, 150, -1);
    expect(sim.knock(1, 6, [0, 0, 1], 1).ok).toBe(true);
    expect(sim.knocks.map((k) => [k.step, k.string])).toEqual([[100, 0], [150, 1]]);
    run(sim, 500);
    expect(only(sim).id).toBe(2);
  });

  it('there is an end: of knocks in one film, and of the length of a string', () => {
    const { sim } = make('circles');
    let refused = '';
    for (let i = 0; i < MAX_KNOCKS; i++) {
      const r = sim.knock(only(sim).id, i, [0, i % 2 ? 0.01 : -0.01, 0], 1);
      if (!r.ok) refused = r.reason;
    }
    expect(refused).toBe('');
    expect(sim.knocks).toHaveLength(MAX_KNOCKS);
    expect(sim.knock(only(sim).id, 1, [0, 0.01, 0], 1).ok).toBe(false);
    sim.reset();
    for (let i = 0; i < 40; i++) sim.knock(only(sim).id, 3 * i, [0, 20, 0], 2);
    expect(lengthOf(only(sim).strand)).toBeLessThanOrEqual(MAX_LENGTH);
  });
});

describe('motion: hammering', () => {
  it('who stops the clock and hits the same spot again and again gets an answer every time, the books stay right, and it can be saved', () => {
    // each of these kept the page busy for minutes once: X′ got so short that its direction was only rounding
    for (const [id, p, width] of [['rod', 0.477, 0.103], ['ring', 21.483, 0.104], ['openRod', 1.193, 0.454], ['circles', 5.879, 0.104]] as const) {
      const { sim } = make(id);
      run(sim, 500);
      let sum = momentum(sim);
      let off = sumError(only(sim).strand.left.count) * lengthOf(only(sim).strand);
      let refused = '';
      const impulse = scale(normalize([0.3, 0.8, -0.5]), p);
      for (let k = 0; k < 60 && !refused; k++) {
        const life = only(sim);
        const r = sim.knock(life.id, 0.4 * lengthOf(life.strand), impulse, width);
        if (!r.ok) {
          refused = r.reason;
          expect(only(sim)).toBe(life);
          expect(sim.knocks).toHaveLength(k);
          continue;
        }
        sum = add(sum, sim.knocks.at(-1)!.taken);
        off += bookError(only(sim).strand, impulse);
        expectVecNear(momentum(sim), sum, off, `${id}, blow ${k}: momentum`);
      }
      expect(['', 'This string has too many corners to be knocked again.', `That is too hard: with so much energy it could be ${MAX_LENGTH} m long.`]).toContain(refused);
      expect(sim.knocks.length, id).toBeGreaterThan(8);
      const b = make(id).sim;
      expect(b.resume(json(sim.running()))).toBe(true);
      expect(all(b)).toEqual(all(sim));
    }
  });
});

describe('motion: checks', () => {
  it('every rule holds to rounding, for every preset, at any time, after knocks', () => {
    for (const id of MOTION_PRESET_ORDER) {
      const { sim } = make(id);
      for (let i = 0; i < 4; i++) {
        run(sim, 137);
        const c = sim.checks();
        // Products of unit vectors; and sums along the string, relative to the energy (angular momentum: times the size). It adds up 8 points in each of at most 480 pieces, and 3840 additions are off by (3840/4 + 32)·EPS.
        // The angular momentum is a sum of products that are up to 10 times as large as it: a flying string is up to 100 away from the point it is measured about
        expect(c.rules, id).toBeLessThan(16 * EPS);
        expect(c.momentum, id).toBeLessThan(1000 * EPS);
        expect(c.angular, id).toBeLessThan(1000 * EPS * 10);
        if (i === 1) sim.knock(only(sim).id, 2, [0.5, 1, -1], 1.3);
      }
    }
  });

  it('energy in joules, momentum in newton seconds', () => {
    const { sim } = make('flying');
    sim.setTension(2);
    const { length, speed, heading } = sim.setup;
    const drift = scale(heading, speed);
    const g = 1 / Math.sqrt(1 - speed * speed);
    const { energy, momentum: p } = sim.totals();
    // 2 N of tension: 2 J per metre at rest; p = γ·m·v with m·c² = T₀·L
    const share = rounded(only(sim).strand);
    expectNear(energy, 2 * length * g, share * 2 * length * g, 'energy');
    expectVecNear(p, scale(drift, (2 * length * g) / 299_792_458), (share * 2 * length * g) / 299_792_458, 'momentum');
  });
});

describe('motion: angular momentum, and several strings at once', () => {
  it('a turning rod has the most that a string of its energy can have: T₀·L²/(4π·c) closed, twice that open', () => {
    for (const [id, share] of [['rod', 4], ['openRod', 2]] as const) {
      const { sim } = make(id);
      sim.setTension(3);
      const most = (3 * sim.setup.length ** 2) / (share * Math.PI) / 299_792_458;
      // the arcs lie on the circle exactly; both waves are sums over them
      expectNear(norm(sim.totals().angular), most, 2 * rounded(only(sim).strand) * most, id);
    }
  });

  /** ∫X × Ẋ about the common centre, ∫Ẋ and the centre, from the strings themselves. */
  const summed = (sim: MotionSim): { centre: Vec3; momentum: Vec3; angular: Vec3; energy: number } => {
    let [energy, p, j, m]: [number, Vec3, Vec3, Vec3] = [0, [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const l of sim.strings()) {
      const t = sim.film.own(l, sim.stepIndex);
      const L = lengthOf(l.strand);
      const { momentum: dp, angular: dj } = measured(l.strand, t);
      [energy, p, j, m] = [energy + L, add(p, dp), add(j, dj), addScaled(m, centre(l.strand, t), L)];
    }
    const c = scale(m, 1 / energy);
    return { centre: c, momentum: p, angular: sub(j, cross(c, p)), energy };
  };
  const agrees = (sim: MotionSim, name: string): void => {
    const s = summed(sim);
    const { energy, momentum: p, angular, speed } = sim.totals();
    const T = sim.setup.tension;
    const far = norm(s.centre) + s.energy;
    // the same sums of one or two lengths; the others go along the whole string, see the checks
    expect(energy, `${name}: energy`).toBe(T * s.energy);
    expectVecNear(scale(p, 299_792_458 / T), s.momentum, 1000 * EPS * s.energy, `${name}: momentum`);
    expectVecNear(scale(angular, 299_792_458 / T), s.angular, 1000 * EPS * s.energy * far, `${name}: angular momentum`);
    expectNear(speed, norm(s.momentum) / s.energy, 1000 * EPS, `${name}: speed`);
    expect(sim.centre(), `${name}: centre`).toEqual(s.centre);
  };

  it('counts about the centre of energy, wherever that is', () => {
    const { sim } = make('flying');
    run(sim, 2000);
    // without a knock the centre flies straight on from the origin
    const { strand } = only(sim);
    const off = rounded(strand) * (sim.time() + 2 * lengthOf(strand)); // that of its velocity all the way, and that of the start, which is a mean over both waves
    expectVecNear(sim.centre(), scale(sim.setup.heading, sim.setup.speed * sim.time()), off, 'centre');
    expectVecNear(sim.centre(0.5), scale(sim.setup.heading, sim.setup.speed * sim.time(0.5)), off, 'half a step on');
    sim.knock(0, 3, [0, 4, 2], 1);
    run(sim, 900);
    expect(norm(cross(sim.centre(), summed(sim).momentum))).toBeGreaterThan(1); // or this would not see the difference
    agrees(sim, 'knocked');
  });

  it('of two strings: each counts with its energy; and the checks notice when one of them came from nowhere', () => {
    const { sim } = make('flying');
    run(sim, 300);
    const [a, b] = [only(make('circles').sim).strand, only(make('whip').sim).strand];
    sim.film.event(sim.stepIndex, 0, [{ ...a, at: [6, 1, 0] }, { ...b, at: [0, -3, 8] }]);
    run(sim, 200);
    expect(sim.strings()).toHaveLength(2);
    agrees(sim, 'two');
    const c = sim.checks();
    expect(c.rules).toBeLessThan(16 * EPS);
    expect(c.angular).toBeLessThan(1000 * EPS * 10);
    expect(c.momentum).toBeGreaterThan(0.1);
    // the nearest spot belongs to the string that is nearer
    for (const life of sim.strings()) {
      const n = sim.nearest(toWorld(sim.region, sim.place(life, 2)))!;
      expect([n.string, n.distance < 1e-5]).toEqual([life.id, true]);
    }
  });
});

describe('motion: questions of a host', () => {
  const region: Region = { center: [30, -4, 7], halfSize: 5, worldPerUnit: 0.5 };

  it('the nearest spot to a place or a ray, in a moved and scaled region', () => {
    const { sim } = make('circles', region);
    run(sim, 333);
    const life = only(sim);
    const at = sim.place(life, 7.3);
    const spot = sim.nearest(toWorld(region, at))!;
    expect(spot.string).toBe(life.id);
    // the search begins with at most a 256th of the string and cuts it 26 times in the golden ratio; the distance goes down to zero like |σ − 7.3|, so it finds the last of these pieces
    const search = (lengthOf(life.strand) / 256) * ((Math.sqrt(5) - 1) / 2) ** 26;
    expectNear(spot.sigma, 7.3, search, 'σ');
    // |X′| ≤ 1, and a metre is half a unit of the world
    expectVecNear(spot.at, toWorld(region, at), 0.5 * search, 'place');
    expect(spot.velocity, 'in units of c').toEqual(velocity(life.strand, sim.film.own(life, sim.stepIndex), spot.sigma));
    const n = normalize([1, 1, 1]);
    const t = normalize(tangent(life.strand, sim.film.own(life, sim.stepIndex), 7.3));
    const aside = normalize(sub(n, scale(t, dot(n, t))));
    // 2 cm beside it, at a right angle: √(0.02² + search²) at most, and two places that are sums over the arcs
    const round = 2 * 2 * sumError(life.strand.left.count) * lengthOf(life.strand);
    expectNear(sim.nearest(toWorld(region, addScaled(at, aside, 0.02)))!.distance, 0.01, 0.5 * (search ** 2 / 0.04 + round), 'distance');
    // 9 m beside it, looking at it
    const eye = toWorld(region, addScaled(at, aside, 9));
    const ray = sim.nearestToRay(eye, scale(aside, -1))!;
    expect(ray.string).toBe(life.id);
    expectNear(ray.sigma, 7.3, search, 'σ on the ray');
    expectNear(ray.distance, 0, 0.5 * search, 'distance from the ray');
    expectNear(ray.along, 4.5, 0.5 * search, 'along the ray');
    expect(sim.nearest([NaN, 0, 0])).toBeNull();
    expect(sim.nearestToRay([0, 0, 0], [0, 0, 0])).toBeNull();
  });

  it('two sims in two regions do not influence each other', () => {
    const [a, b] = [make('circles').sim, make('circles', region).sim];
    run(a, 50);
    run(b, 50);
    const before = all(a);
    b.knock(0, 3, [0, 3, 0], 1);
    run(b, 200);
    b.draw('left', round([1, 0, 0], 0.8));
    expect(all(a)).toEqual(before);
    const spot = b.nearest([30, -4, 7])!;
    expect(spot.at, 'its own region').toEqual(toWorld(region, b.place(only(b), spot.sigma)));
    expect(distance(spot.at, [30, -4, 7])).toBeLessThan(10);
  });
});

describe('motion: saves', () => {
  it('go on exactly: knocked, drawn, at any time, forwards and backwards', () => {
    for (const id of MOTION_PRESET_ORDER) {
      const { sim } = make(id);
      sim.draw('left', round([0.6, 0, 0.8], 0.5));
      run(sim, 120);
      sim.knock(0, 4, [0.3, 2, -1], 1.7);
      run(sim, 60);
      sim.knock(1, 1, [2, 0.1, 0], 0.4);
      run(sim, 40);
      run(sim, 70, -1);
      const b = make('ring').sim;
      expect(b.deserialize(json(sim.serialize())).ok).toBe(true);
      expect(b.resume(json(sim.running()))).toBe(true);
      expect(all(b)).toEqual(all(sim));
      for (const d of [1, -1] as const) {
        run(sim, 150, d);
        run(b, 150, d);
        expect(all(b)).toEqual(all(sim));
      }
    }
  });

  it('are small: a link holds a drawn string in under 2000 characters', () => {
    const { sim } = make('circles');
    sim.draw('left', round([0, 0, 1], 0.7));
    sim.draw('right', round([0, 1, 0], 0.7));
    expect(JSON.stringify(sim.serialize()).length).toBeLessThan(2000);
  });

  it('Undo of a slider goes on at the same time, without the knocks', () => {
    const { sim } = make('circles');
    run(sim, 100);
    const before = json(sim.serialize());
    sim.setCurve('left', { tilt: 25 });
    run(sim, 100);
    sim.knock(0, 4, [0, 1, 0], 1);
    expect(sim.deserialize(before).ok).toBe(true);
    expect([sim.stepIndex, sim.knocks.length]).toEqual([200, 0]);
    // only the tension: the motion does not depend on it, so the knocks stay
    sim.knock(0, 4, [0, 1, 0], 1);
    const other = json({ ...sim.serialize(), tension: 3 });
    expect(sim.deserialize(other).ok).toBe(true);
    expect([sim.stepIndex, sim.knocks.length, sim.setup.tension]).toEqual([200, 1, 3]);
    // another kind of string: a new film
    expect(sim.deserialize(json(make('openRod').sim.serialize())).ok).toBe(true);
    expect(sim.stepIndex).toBe(0);
  });
});

describe('challenge: exactly two cusps', () => {
  it('is not solved as it opens, nor by the sliders; two drawn curves that cross twice solve it, once', () => {
    const { sim, passed } = make();
    sim.startChallenge('twoCusps');
    run(sim, 50);
    expect(sim.status()).toMatchObject({ met: false });
    sim.setCurve('left', { waves: 0, height: 0, tilt: 0 });
    sim.setCurve('right', { waves: 0, height: 0, tilt: 60 });
    expect(sim.cuspsOf(only(sim)).flashes).toHaveLength(2);
    sim.judge();
    expect(sim.status().met).toBe(false);
    // balanced, a circle round any direction is a great circle: two of them cross twice
    sim.draw('left', round([0, 0, 1], 0.7));
    sim.draw('right', round([0, 1, 0], 0.7));
    sim.judge();
    sim.judge();
    expect(passed).toEqual(['twoCusps']);
    sim.setOpen(true);
    expect(sim.status().met).toBe(false);
  });

  it('nor by a knocked string, an open one, or one that has two cusps and also a part at c for longer', () => {
    const { sim } = make();
    const two = (more: string): void => {
      expect(sim.cuspsOf(only(sim)).flashes).toHaveLength(2); // the only thing missing is
      expect(sim.status()).toMatchObject({ met: false, text: expect.stringContaining(more) });
    };
    sim.startChallenge('twoCusps');
    sim.draw('left', round([0, 0, 1], 0.7));
    sim.draw('right', round([0, 1, 0], 0.7));
    expect(sim.status().met).toBe(true);
    sim.knock(0, 3, [0, 0.001, 0], 1);
    two('without knocks');
    sim.reset();
    expect(sim.status().met).toBe(true);
    // a line with three loops, which crosses itself twice
    sim.draw('left', Array.from({ length: 200 }, (_, i): Vec3 => { const a = (2 * Math.PI * i) / 200; return normalize([Math.cos(a), 0.6 * Math.sin(3 * a), 1]); }));
    sim.setOpen(true);
    two('has to be closed');
    sim.startChallenge('twoCusps');
    // along the equator, and a line that runs with it for 40°, passes to its other side, and does the same opposite
    const line = (lat: (lon: number) => number): number[] => Array.from({ length: 180 }, (_, i) => [20 * i, Math.round(lat(2 * i))]).flat();
    sim.setCurve('left', { drawn: line(() => 0) });
    sim.setCurve('right', { drawn: line((x) => (x % 180 < 40 ? 0 : (x < 180 ? 300 : -300) * Math.sin((Math.PI * ((x % 180) - 40)) / 140))) });
    two('longer than a moment');
  });

  it('four crossings are too many, the same circle twice is none', () => {
    const { sim } = make();
    sim.startChallenge('twoCusps');
    sim.draw('left', round([0, 0, 1], 0.7));
    sim.draw('right', round([0, 0, 1], 0.7));
    expect(sim.status().met).toBe(false);
    sim.setCurve('right', { turns: 1, waves: 2, height: 40, tilt: 90 });
    expect(sim.cuspsOf(only(sim)).flashes.length).not.toBe(2);
    expect(sim.status().met).toBe(false);
  });
});

describe('challenge: stop the string', () => {
  /** Hits where the string lies across the momentum, with what is left of it. */
  const counter = (sim: MotionSim, share = 1): void => {
    const life = only(sim);
    const p = momentum(sim);
    const t = sim.film.own(life, sim.stepIndex);
    const L = lengthOf(life.strand);
    let best = { sigma: 0, along: Infinity };
    for (let i = 0; i < 400; i++) {
      const sigma = (i * L) / 400;
      const x = tangent(life.strand, t, sigma);
      const along = norm(x) < 0.05 ? 1 : Math.abs(dot(normalize(x), normalize(p)));
      if (along < best.along) best = { sigma, along };
    }
    expect(sim.knock(life.id, best.sigma, scale(p, -share), 0.8).ok).toBe(true);
  };

  it('is solved by knocks against its momentum, once', () => {
    const { sim, passed } = make();
    sim.startChallenge('stop');
    expect(sim.status().met).toBe(false);
    expect(norm(driftOf(only(sim).strand))).toBeGreaterThan(5 * STOP_SPEED);
    run(sim, 60);
    for (let i = 0; i < STOP_KNOCKS && !sim.status().met; i++) counter(sim);
    sim.judge();
    run(sim, 20);
    expect(norm(driftOf(only(sim).strand))).toBeLessThan(STOP_SPEED);
    expect(passed).toEqual(['stop']);
  });

  it('not with more knocks than allowed, and not by the slider', () => {
    const { sim, passed } = make();
    sim.startChallenge('stop');
    for (let i = 0; i < STOP_KNOCKS; i++) sim.knock(only(sim).id, 1, [0, 0.01, 0], 1);
    counter(sim);
    counter(sim);
    counter(sim);
    sim.judge();
    expect(norm(driftOf(only(sim).strand))).toBeLessThan(STOP_SPEED);
    expect(sim.status().met).toBe(false);
    sim.reset();
    sim.setSpeed(0);
    sim.judge();
    expect(sim.status().met).toBe(false);
    sim.knock(0, 1, [0, 0.01, 0], 1);
    sim.judge();
    expect(passed).toEqual([]);
  });
});
