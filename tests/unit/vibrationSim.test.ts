import { describe, expect, it } from 'vitest';
import { distance, norm, type Vec3 } from '../../src/physics/core/vec3';
import { statesAt, statesBySpin } from '../../src/physics/strings/spectrum';
import { CRITICAL, DIMENSIONS, KINDS, MAX_LEVEL, OVERTONES, VIBRATION_CHALLENGE_ORDER, VIBRATION_PRESET_ORDER } from '../../src/modes/strings/sim/vibrationModel';
import { PERIOD_STEPS, VIBRATION_REGION, VibrationSim } from '../../src/modes/strings/sim/vibrationSim';
import { EPS, expectNear, mulberry32, sumError } from '../physics/helpers';

const make = (preset?: string) => {
  const passed: string[] = [];
  const sim = new VibrationSim(VIBRATION_REGION, { passed: (id) => passed.push(id) });
  if (preset) expect(sim.loadPreset(preset)).toBe(true);
  else sim.clear();
  return { sim, passed };
};
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const spots = (sim: VibrationSim, n = 40): number[] => Array.from({ length: n + 1 }, (_, i) => (i * sim.length()) / n);
const picture = (sim: VibrationSim): Vec3[] => spots(sim).flatMap((s) => [sim.place(s), sim.place(s, 0.3), sim.velocityOf(s)]);
const all = (sim: VibrationSim) => json({ setup: sim.serialize(), run: sim.running(), picture: picture(sim) });
const run = (sim: VibrationSim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };

/** Rounding of the angle n·(σ ± t) + 1.1·(n − 1) of a vibration: four roundings of a number of that size. */
const angleError = (sim: VibrationSim, n: number, sigma = 2 * Math.PI): number => 2 * EPS * n * (sigma + 2 * Math.PI * Math.abs(sim.time()) + 1.1);
/** Rounding of the place at σ: an angle that is off moves its vibration by that times its size, and on an open string each runs both ways. A velocity is n times as large. */
const blur = (sim: VibrationSim, sigma: number, velocity = false): number =>
  (sim.setup.open ? 2 : 1) * sim.setup.vibrations.reduce((sum, v) => sum + Math.sqrt(((v.turn === 0 ? 2 : 1) * v.count) / v.n) * (velocity ? v.n : 1) * (angleError(sim, v.n, sigma) + 4 * EPS), 0);

describe('vibrations: what a state is', () => {
  it('open: tachyon, photon, a particle without spin, a heavy one', () => {
    const { sim } = make();
    sim.setOpen(true);
    expect([sim.kind(), sim.mass2(), sim.spin(), sim.states()]).toEqual(['tachyon', -1, 0, 1]);
    sim.add('left', 1, 1, 1);
    expect([sim.kind(), sim.mass2(), sim.spin(), sim.states()]).toEqual(['photon', 0, 1, 24]);
    sim.add('left', 1, 1, -1);
    sim.add('left', 1, 0, 1);
    expect([sim.kind(), sim.mass2(), sim.spin(), sim.states()]).toEqual(['scalar', 0, 0, 24]);
    sim.add('left', 1, -1, 1);
    expect([sim.kind(), sim.mass2(), sim.spin(), sim.states()]).toEqual(['heavy', 1, -1, 324]);
  });

  it('closed, lowest vibration on both sides: graviton, dilaton or axion, photon and scalar of the hidden directions', () => {
    const cases: [1 | -1 | 0, 1 | -1 | 0, string, number][] = [
      [1, 1, 'graviton', 2], [-1, -1, 'graviton', -2], [1, -1, 'dilaton', 0], [-1, 1, 'dilaton', 0], [1, 0, 'hiddenPhoton', 1], [0, -1, 'hiddenPhoton', -1], [0, 0, 'hiddenScalar', 0],
    ];
    for (const [l, r, kind, spin] of cases) {
      const { sim } = make();
      expect([sim.kind(), sim.mass2(), sim.states()]).toEqual(['tachyon', -4, 1]);
      sim.add('left', 1, l, 1);
      sim.add('right', 1, r, 1);
      expect([sim.kind(), sim.mass2(), sim.spin(), sim.states()]).toEqual([kind, 0, spin, 576]);
    }
  });

  it('closed, with different levels left and right: no state, no mass', () => {
    const { sim } = make();
    sim.add('left', 2, 1, 1);
    expect([sim.kind(), sim.mass2(), sim.states(), sim.levels()]).toEqual(['unmatched', null, null, [2, 0]]);
    sim.add('right', 1, 1, 2);
    expect([sim.kind(), sim.mass2(), sim.states(), sim.levels(), sim.spin()]).toEqual(['heavy', 4, 324 ** 2, [2, 2], 3]);
  });

  it('the lowest vibration fits only into 26 dimensions', () => {
    for (const D of [4, 10, 25, 26, 27, 30]) {
      const { sim } = make();
      sim.setOpen(true);
      sim.setDimensions(D);
      sim.add('left', 1, 1, 1);
      expect(sim.kind(), `D = ${D}`).toBe(D === CRITICAL ? 'photon' : 'misfit');
      expectNear(sim.mass2()!, (26 - D) / 24, 4 * EPS, 'mass²');
      expect(sim.states()).toBe(D - 2);
      sim.setOpen(false);
      expect(sim.kind(), `closed, D = ${D}`).toBe(D === CRITICAL ? 'graviton' : 'misfit');
      expectNear(sim.mass2()!, (26 - D) / 6, 16 * EPS, 'closed');
    }
  });

  it('the other levels have names in any number of dimensions', () => {
    const { sim } = make();
    sim.setDimensions(10);
    expect(sim.kind()).toBe('tachyon');
    expect(sim.build(2, 0).ok).toBe(true);
    expect(sim.kind()).toBe('heavy');
  });
});

describe('vibrations: building', () => {
  it('counts up and down, never below zero, and no wave above the top of the ladder', () => {
    const { sim } = make();
    expect(sim.add('left', 1, 1, -1).ok).toBe(false);
    for (let i = 0; i < MAX_LEVEL; i++) expect(sim.add('left', 1, 1, 1).ok).toBe(true);
    expect(sim.count('left', 1, 1)).toBe(MAX_LEVEL);
    const before = all(sim);
    const revision = sim.revision;
    expect(sim.add('left', 1, 1, 1).ok).toBe(false);
    expect(sim.add('left', 4, 0, 1).ok).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.revision).toBe(revision);
    expect(sim.add('right', 4, 0, 1).ok, 'the other wave has room').toBe(true);
    for (let i = 0; i < MAX_LEVEL; i++) sim.add('left', 1, 1, -1);
    expect(sim.setup.vibrations).toEqual([{ side: 'right', n: 4, turn: 0, count: 1 }]);
  });

  it('refuses what there is not', () => {
    const { sim } = make('propeller');
    const before = all(sim);
    const refused = [
      sim.add('left', OVERTONES + 1, 1, 1), sim.add('left', 0, 1, 1), sim.add('left', 1.5, 1, 1), sim.add('left', NaN, 1, 1), sim.add('middle' as never, 1, 1, 1), sim.add('left', 1, 2 as never, 1), sim.add('left', 1, 1, 0.5),
      sim.add('left', 1, 1, NaN), sim.setOpen('no' as never), sim.setDimensions(NaN), sim.build(1, 5), sim.build(-1, 0), sim.build(MAX_LEVEL + 1, 0), sim.build(1.5, 0), sim.build(NaN, NaN),
    ];
    refused.forEach((r, i) => expect(r.ok, `action ${i}`).toBe(false));
    expect(all(sim)).toEqual(before);
    sim.setOpen(true);
    expect(sim.add('right', 1, 1, 1).ok, 'an open string has one wave').toBe(false);
  });

  it('an open string that closes moves as before, and one that opens keeps the wave on the left', () => {
    const { sim } = make('chord');
    run(sim, 77);
    const spot = [0, 0.4, 1.9, 3.1];
    const before = spot.map((s) => sim.place(s));
    const [N] = sim.levels();
    sim.setOpen(false);
    expect(sim.levels()).toEqual([N, N]);
    expect(sim.stepIndex).toBe(77);
    // the same formula for the same vibrations, only that those to the right have an entry of their own now
    expect(spot.map((s) => sim.place(s)), 'the same places').toEqual(before);
    sim.add('right', 1, 1, -1);
    sim.setOpen(false);
    expect(sim.levels(), 'it is closed already').toEqual([N, N - 1]);
    sim.setOpen(true);
    expect(sim.levels()).toEqual([N, 0]);
    expect(spot.map((s) => sim.place(s)), 'the same places').toEqual(before);
  });

  it('with four dimensions nothing is hidden: such vibrations go, and none can be added', () => {
    const { sim } = make();
    sim.add('left', 1, 0, 2);
    sim.add('left', 2, 1, 1);
    sim.setDimensions(4);
    expect(sim.setup.vibrations).toEqual([{ side: 'left', n: 2, turn: 1, count: 1 }]);
    expect(sim.add('left', 1, 0, 1).ok).toBe(false);
    sim.setDimensions(1e9);
    expect(sim.setup.dimensions).toBe(DIMENSIONS[1]);
    sim.setDimensions(9.7);
    expect(sim.setup.dimensions).toBe(10);
  });

  it('builds a state for every place of the ladder where there is one, and refuses the others', () => {
    for (const D of [4, 5, 26]) {
      for (const open of [true, false]) {
        const { sim } = make();
        sim.setDimensions(D);
        sim.setOpen(open);
        for (let N = 0; N <= MAX_LEVEL; N++) {
          const one = statesBySpin(N, D - 2);
          for (let J = -2 * N - 1; J <= 2 * N + 1; J++) {
            const there = open ? (one[J + N] ?? 0) > 0 : one.some((c, i) => c > 0 && (one[J - (i - N) + N] ?? 0) > 0);
            expect(sim.build(N, J).ok, `D = ${D}, N = ${N}, J = ${J}`).toBe(there);
            if (!there) continue;
            expect(sim.levels()).toEqual(open ? [N, 0] : [N, N]);
            expect(sim.spin()).toBe(J);
            expect(sim.matched()).toBe(true);
          }
        }
      }
    }
  });

  it('takes as few quanta as it can, and writes the same state the same way', () => {
    const { sim } = make();
    sim.setOpen(true);
    sim.build(4, 0);
    expect(sim.setup.vibrations).toEqual([{ side: 'left', n: 4, turn: 0, count: 1 }]);
    sim.build(3, 2);
    expect(sim.setup.vibrations.reduce((sum, v) => sum + v.count, 0)).toBe(2);
    const [a, b] = [make().sim, make().sim];
    for (const [n, turn] of [[1, 1], [2, -1], [1, 0]] as const) a.add('left', n, turn, 1);
    for (const [n, turn] of [[1, 0], [2, -1], [1, 1]] as const) b.add('left', n, turn, 1);
    expect(a.serialize()).toEqual(b.serialize());
  });

  it('the ladder: how many states at each level and spin', () => {
    const { sim } = make();
    sim.setOpen(true);
    expect(sim.ladder().map((r) => r.mass2)).toEqual([-1, 0, 1, 2, 3, 4, 5]);
    expect(sim.ladder()[1]).toMatchObject({ level: 1, states: 24, spins: [1, 22, 1] });
    sim.setOpen(false);
    const closed = sim.ladder();
    expect(closed.map((r) => r.mass2)).toEqual([-4, 0, 4, 8, 12, 16, 20]);
    expect(closed[1]).toMatchObject({ level: 1, states: 576, spins: [1, 44, 486, 44, 1] });
    for (const r of closed) expect(r.spins.reduce((a, b) => a + b, 0)).toBe(statesAt(r.level, 24) ** 2);
    expect(sim.ladder()).toBe(closed); // kept until something changes
  });
});

describe('vibrations: the motion', () => {
  it('level and spin measured along the string are those of the state, at any time', () => {
    const rand = mulberry32(730);
    for (const id of VIBRATION_PRESET_ORDER) {
      const { sim } = make(id);
      run(sim, Math.floor(3000 * rand()));
      const c = sim.checks();
      // Sums over 64 spots, relative to the level. Every term is a product of two sums over the m vibrations, so it is off by 2·m angles at most.
      // Those roundings have nothing to do with each other: their mean is less than half as large as the largest can be (7 standard deviations)
      const { vibrations } = sim.setup;
      const tol = sumError(64) + (2 * vibrations.length * angleError(sim, Math.max(0, ...vibrations.map((v) => v.n)))) / 2;
      expectNear(c.levels, 0, tol, `${id}: levels`);
      expectNear(c.spin, 0, tol, `${id}: spin`);
      // the check is one: against another state it is far off
      const other = Object.assign(Object.create(sim) as VibrationSim, { levels: (): [number, number] => [9, 9], spin: () => 77 }).checks();
      expect(Math.min(other.levels, other.spin), id).toBeGreaterThan(0.1);
    }
  });

  it('an open string ends where it is thrown back, a closed one where it began', () => {
    const { sim } = make('chord');
    run(sim, 100);
    expect(sim.length()).toBe(Math.PI);
    const h = 1e-4;
    // no slope at the ends: the place changes with the square of the distance, at most h²·n²·size/2 with n ≤ 3 and size ≤ 5
    for (const [end, inside] of [[0, h], [Math.PI, Math.PI - h]] as const) expectNear(distance(sim.place(end), sim.place(inside)), 0, 23 * h * h, 'free end');
    sim.setOpen(false);
    expect(sim.length()).toBe(2 * Math.PI);
    expectNear(distance(sim.place(0), sim.place(sim.length())), 0, blur(sim, 0) + blur(sim, sim.length()), 'closed');
  });

  it('is back in the same place after a period, runs backwards the same way, and starts again with R', () => {
    const { sim } = make('propeller');
    const start = picture(sim);
    // two places and a velocity for each spot, as they were and as they are
    const off = (): number[] => [false, false, true].map((velocity) => blur(sim, sim.length(), velocity));
    const before = off();
    run(sim, PERIOD_STEPS);
    const after = off();
    picture(sim).forEach((p, i) => expectNear(distance(p, start[i]!), 0, before[i % 3]! + after[i % 3]!, i % 3 === 2 ? 'velocity after a period' : 'place after a period'));
    run(sim, PERIOD_STEPS + 50, -1);
    expect(sim.stepIndex).toBe(-50);
    const revision = sim.revision;
    sim.reset();
    expect(sim.stepIndex).toBe(0);
    expect(sim.revision).toBeGreaterThan(revision);
    expect(picture(sim)).toEqual(start);
    expect(sim.time(0.5)).toBeCloseTo(0.5 / PERIOD_STEPS, 15);
  });

  it('the velocity is the change of place', () => {
    const { sim } = make('chord');
    run(sim, 10);
    const h = (2 * Math.PI) / PERIOD_STEPS;
    for (const s of spots(sim, 12)) {
      const [a, b, v] = [sim.place(s, 0.1), sim.place(s, -0.1), sim.velocityOf(s)];
      // second derivative of the velocity: at most n²·|v| with n ≤ 4, times (0.1·h)²/6
      expectNear(distance([(a[0] - b[0]) / (0.2 * h), (a[1] - b[1]) / (0.2 * h), (a[2] - b[2]) / (0.2 * h)], v), 0, 1e-5 * (1 + norm(v)), 'Ẋ');
    }
  });
});

describe('vibrations: challenge', () => {
  it('graviton: closed, 26 dimensions, lowest vibration on both sides, turning the same way', () => {
    const { sim, passed } = make();
    expect(sim.startChallenge('graviton')).toBe(true);
    expect(sim.status().met).toBe(false);
    sim.setOpen(false);
    expect(sim.build(1, 2).ok, 'the ladder does not give the answer away').toBe(false);
    sim.add('left', 1, -1, 1);
    sim.add('right', 1, -1, 1);
    sim.setDimensions(20);
    sim.judge();
    expect(passed).toEqual([]);
    sim.setDimensions(26);
    sim.judge();
    sim.judge();
    expect(passed).toEqual(['graviton']);
    expect(sim.status().text).toContain('spin 2');
    run(sim, 5);
    sim.loadPreset('photon');
    expect([sim.challenge, sim.stepIndex], 'a preset ends the challenge and starts the clock').toEqual([null, 0]);
  });

  it('not with other states without mass', () => {
    for (const [l, r] of [[1, -1], [1, 0], [0, 0]] as const) {
      const { sim, passed } = make();
      sim.startChallenge('graviton');
      sim.setOpen(false);
      sim.clear();
      sim.setDimensions(26);
      sim.add('left', 1, l, 1);
      sim.add('right', 1, r, 1);
      sim.judge();
      expect(passed).toEqual([]);
    }
  });

  it('is not solved before one has done something', () => {
    for (const id of VIBRATION_CHALLENGE_ORDER) {
      const { sim, passed } = make();
      sim.startChallenge(id);
      run(sim, 100);
      sim.judge();
      expect(passed).toEqual([]);
      expect(sim.status().text.length).toBeGreaterThan(10);
    }
  });
});

describe('vibrations: persistence', () => {
  it('every preset and challenge loads, and goes on exactly from a save', () => {
    for (const id of [...VIBRATION_PRESET_ORDER, ...VIBRATION_CHALLENGE_ORDER]) {
      const { sim } = make(VIBRATION_PRESET_ORDER.includes(id) ? id : 'dilaton');
      if (VIBRATION_CHALLENGE_ORDER.includes(id)) expect(sim.startChallenge(id)).toBe(true);
      run(sim, 321);
      const b = make('photon').sim;
      const saved = json({ ...sim.serialize(), run: sim.running() });
      expect(b.deserialize(saved).ok, id).toBe(true);
      expect(b.resume(saved.run)).toBe(true);
      expect(all(b), id).toEqual(all(sim));
    }
    const { sim } = make();
    for (const id of ['nothing', 'toString', 'constructor']) {
      expect(sim.loadPreset(id)).toBe(false);
      expect(sim.startChallenge(id)).toBe(false);
    }
  });

  it('refuses what is no setup and no running state, and changes nothing then', () => {
    const { sim } = make('propeller');
    const good = json(sim.serialize());
    sim.startChallenge('graviton');
    run(sim, 12);
    const before = all(sim);
    const bad: unknown[] = [
      null, 7, 'x', {}, { ...good, v: 2 }, { ...good, open: 1 }, { ...good, dimensions: '26' }, { ...good, vibrations: null }, { ...good, vibrations: [null] }, { ...good, vibrations: [{ side: 'left', n: 9, turn: 1, count: 1 }] },
      { ...good, vibrations: [{ side: 'up', n: 1, turn: 1, count: 1 }] }, { ...good, vibrations: [{ side: 'left', n: 1, turn: 3, count: 1 }] }, { ...good, vibrations: [{ side: 'left', n: 1, turn: 1, count: 99 }] }, { ...good, vibrations: [{ side: 'left', n: 1, turn: 1, count: 0 }] },
      { ...good, vibrations: [{ side: 'left', n: 1, turn: 1, count: 1 }, { side: 'left', n: 1, turn: 1, count: 1 }] }, { ...good, open: true, vibrations: [{ side: 'right', n: 1, turn: 1, count: 1 }] },
      { ...good, dimensions: 4, vibrations: [{ side: 'left', n: 1, turn: 0, count: 1 }] },
    ];
    for (const b of bad) expect(sim.deserialize(b).ok, JSON.stringify(b)).toBe(false);
    for (const r of [null, {}, { stepIndex: 0.5 }, { stepIndex: '3' }, { stepIndex: NaN }]) expect(sim.resume(r), JSON.stringify(r)).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.deserialize({ ...good, challenge: 'toString' }).ok).toBe(true);
    expect(sim.challenge).toBeNull();
  });

  it('a copy of the setup does not reach into the simulation', () => {
    const { sim } = make('propeller');
    const s = sim.serialize();
    s.vibrations[0]!.count = 77;
    expect(sim.setup.vibrations[0]!.count).not.toBe(77);
    sim.add('left', 1, 0, 1);
    const again = make('propeller').sim;
    expect(again.count('left', 1, 0), 'presets stay as they are').toBe(0);
  });

  it('lists every kind of vibration once', () => {
    expect(new Set(KINDS.map((k) => JSON.stringify(k))).size).toBe(2 * 3 * OVERTONES);
  });
});
