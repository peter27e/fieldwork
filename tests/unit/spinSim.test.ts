import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/physics/core/vec3';
import { GAMMA_E } from '../../src/physics/quantum/units';
import { SPIN_DT, SPIN_PRESET_ORDER, SPIN_PRESETS, larmorMHz } from '../../src/modes/quantum/sim/spinModel';
import { SPIN_REGION, SpinSim } from '../../src/modes/quantum/sim/spinSim';

const make = (preset = 'resonance') => {
  const passed: string[] = [];
  const sim = new SpinSim(SPIN_REGION, 4, { passed: (id) => passed.push(id) });
  sim.loadPreset(preset);
  return { sim, passed };
};
const run = (sim: SpinSim, ns: number, d: 1 | -1 = 1): void => { for (let i = 0; i < Math.round(ns / SPIN_DT); i++) sim.step(d); };

describe('spin: turning', () => {
  it('28.02 MHz per mT; circles at a constant angle to the field, once per period', () => {
    expect(larmorMHz(1)).toBeCloseTo(28.025, 3);
    const { sim } = make('precession');
    const before = sim.direction();
    const T = 1000 / larmorMHz(1);
    const steps = Math.round(T / SPIN_DT);
    run(sim, steps * SPIN_DT);
    const after = sim.direction();
    // the run is a whole number of steps, not exactly one period: the angle left over is γB·(difference in time)
    const left = GAMMA_E * (steps * SPIN_DT - T);
    expect(Math.atan2(after[1], after[0])).toBeCloseTo(left, 10);
    expect(after[2]).toBeCloseTo(before[2], 12);
    expect(Math.abs(sim.energyDrift()!)).toBeLessThan(1e-12);
  });

  it('resonance follows Rabi’s formula, and the flip takes π/(γB₁)', () => {
    for (const id of ['resonance', 'detuned']) {
      const { sim } = make(id);
      let worst = 0;
      for (let i = 0; i < 20; i++) {
        run(sim, 20);
        worst = Math.max(worst, Math.abs(1 - sim.chance([0, 0, 1]) - sim.formula()!));
      }
      // bound of the fourth-order step (tests/physics/quantum/spin.test.ts) for 1 mT, 0.1 mT, 0.195 rad/ns: 4e-13 per ns in the state, twice that in
      // the chance, over 400 ns; rounding of 8000 steps is below 1e-11
      expect(worst, id).toBeLessThan(4e-10);
    }
    const { sim } = make('resonance');
    run(sim, Math.PI / (GAMMA_E * 0.1));
    expect(1 - sim.chance([0, 0, 1])).toBeGreaterThan(0.9999);
  });

  it('stays within the stated 1e-4 of Rabi’s formula for ten minutes at the strongest fields', () => {
    const { sim } = make('resonance');
    sim.setField([0, 0, 5]);
    sim.setDrive({ b1: 0.5, mhz: larmorMHz(5) });
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      run(sim, 300);
      worst = Math.max(worst, Math.abs(1 - sim.chance([0, 0, 1]) - sim.formula()!));
    }
    // 12 µs are ten minutes at ×1. Measured 4e-6, and 6.5e-5 after ten minutes at ×16; what the info panel states is 1e-4.
    expect(worst).toBeLessThan(1e-5);
  });

  it('a drive switched on later is not compared with Rabi’s formula, which counts from t = 0', () => {
    const { sim } = make('precession');
    sim.setStart([0, 0, 1]);
    run(sim, 10);
    sim.setDrive({ always: true });
    expect(sim.formula()).toBeNull();
    sim.reset();
    expect(sim.formula()).toBe(0);
  });

  it('runs backwards to where it came from, through pulses', () => {
    const { sim } = make('precession');
    run(sim, 30);
    sim.pulse();
    run(sim, 250);
    expect(sim.pulses.length).toBe(1);
    run(sim, 280, -1);
    expect(sim.stepIndex).toBe(0);
    const s = SPIN_PRESETS.precession!.start;
    sim.direction().forEach((x, k) => expect(x).toBeCloseTo(s[k]!, 11)); // 11 200 small turns, rounding 1e-16 each
    // 11 200 steps of at most 16 rounding units each (tests/physics/quantum/spin.test.ts); they add up, because equal steps round alike
    expect(Math.abs(sim.norm() - 1)).toBeLessThan(11_200 * 16 * Number.EPSILON);
    expect(Math.abs(sim.norm() - 1)).toBeLessThan(sim.normLimit());
  });

  it('a field changed on the way acts from then on; the energy check starts anew', () => {
    const { sim } = make('precession');
    run(sim, 10);
    const d = sim.direction();
    sim.setField([2, 0, 0]);
    expect(sim.direction()).toEqual(d);
    expect(sim.energyDrift()).toBe(0);
    run(sim, 50);
    expect(sim.direction()[0]).toBeCloseTo(d[0], 11);
    expect(sim.formula()).toBeNull();
    sim.setField([30, 40, 0]);
    expect(Math.hypot(...sim.b0)).toBeCloseTo(5, 12);
    expect(sim.setField([NaN, 0, 0]).ok).toBe(false);
  });
});

describe('spin: pulses', () => {
  it('last as long as set, one at a time, and only without the steady drive', () => {
    const { sim } = make('sideways');
    sim.setDrive({ length: 40 });
    expect(sim.pulse().ok).toBe(true);
    expect(sim.pulse().ok).toBe(false);
    run(sim, 39.9);
    expect(sim.driven()).toBe(true);
    run(sim, 0.1);
    expect(sim.driven()).toBe(false);
    expect(sim.pulse().ok).toBe(true);
    sim.reset();
    expect(sim.pulses).toEqual([]);
    sim.setDrive({ always: true });
    expect(sim.pulse().ok).toBe(false);
    sim.setDrive({ always: false, b1: 0 });
    expect(sim.pulse().ok).toBe(false);
  });
});

describe('spin: measuring', () => {
  it('two answers with cos²(θ/2); the spin points along the answer; asking again gives the same', () => {
    const { sim } = make('sterngerlach');
    const axis: Vec3 = [Math.sin(1.1), 0, Math.cos(1.1)];
    let ups = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      sim.reset();
      sim.setAxis(axis);
      const first = sim.measure();
      if (first === 1) ups++;
      expect(sim.measure()).toBe(first);
      sim.direction().forEach((x, k) => expect(Math.abs(x - first * axis[k]!)).toBeLessThan(1e-14));
    }
    const p = Math.cos(0.55) ** 2;
    expect(Math.abs(ups / N - p)).toBeLessThan(4 * Math.sqrt((p * (1 - p)) / N)); // four standard errors
  });

  it('many spins: the tally follows the chance, leaves the state alone and starts anew for another axis or state', () => {
    const { sim } = make('sterngerlach');
    const d = sim.direction();
    sim.repeat(100);
    sim.repeat(9900);
    expect(sim.tally.up + sim.tally.down).toBe(10000);
    expect(Math.abs(sim.tally.up / 10000 - 0.5)).toBeLessThan(0.02); // four standard errors
    expect(sim.direction()).toEqual(d);
    sim.setAxis([0, 0, 1]);
    sim.repeat(100);
    expect(sim.tally).toEqual({ up: 100, down: 0 });
    sim.setAxis([0, 0, -1]);
    sim.repeat(100);
    expect(sim.tally).toEqual({ up: 0, down: 100 });
  });
});

describe('spin: the flip', () => {
  const pi = Math.PI / (GAMMA_E * 0.1);
  const solve = (change: (s: SpinSim) => void = () => {}) => {
    const m = make();
    m.sim.startChallenge('flip');
    m.sim.setDrive({ mhz: larmorMHz(1), length: pi });
    change(m.sim);
    return m;
  };

  it('a pulse in step and of the right length solves it, once it is over', () => {
    const { sim, passed } = solve();
    run(sim, 5);
    sim.pulse();
    run(sim, pi - 1);
    expect(passed).toEqual([]);
    run(sim, 2);
    expect(passed).toEqual(['flip']);
  });

  it('is solved as well when the drive is set while time runs, before the pulse', () => {
    const { sim, passed } = make();
    sim.startChallenge('flip');
    run(sim, 30);
    sim.setDrive({ mhz: 28.02 });
    run(sim, 5);
    sim.setDrive({ length: 178.4 });
    sim.setDrive({ always: false }); // already so
    sim.setField([0, 0, 1]); // already so
    sim.pulse();
    run(sim, 200);
    expect(passed).toEqual(['flip']);
  });

  it('is not solved as it opens, by the wrong frequency or length, two pulses, a turned field or a measurement', () => {
    const tries: [string, (s: SpinSim) => void][] = [
      ['as it opens', (s) => { s.startChallenge('flip'); s.pulse(); run(s, 400); }],
      ['3 MHz beside it', (s) => { s.setDrive({ mhz: 31 }); s.pulse(); run(s, 400); }],
      ['half the length', (s) => { s.setDrive({ length: pi / 2 }); s.pulse(); run(s, 400); }],
      ['two halves', (s) => { s.setDrive({ length: pi / 2 }); s.pulse(); run(s, pi / 2 + 0.1); s.pulse(); run(s, 200); }],
      ['a measurement', (s) => { s.setAxis([0, 0, -1]); s.pulse(); run(s, 60); while (s.measure() !== 1) { s.setAxis([1, 0, 0]); s.measure(); s.setAxis([0, 0, -1]); } run(s, 400); }],
      ['a field from the side', (s) => { s.setField([1, 0, 0]); run(s, 500 / larmorMHz(1)); s.setField([0, 0, 1]); s.setDrive({ b1: 1e-6, length: 1 }); s.pulse(); run(s, 5); }],
      ['a start upside down', (s) => { s.setStart([0, 0, -1]); s.setDrive({ b1: 1e-6, length: 1 }); s.pulse(); run(s, 5); }],
      ['a stronger drive during the pulse', (s) => { s.setDrive({ b1: 0.05 }); s.pulse(); run(s, 80); s.setDrive({ b1: 0.129 }); run(s, 400); }],
      ['a steady drive switched on and off', (s) => { s.setDrive({ always: true }); run(s, pi); s.setDrive({ always: false, b1: 1e-6, length: 1 }); s.pulse(); run(s, 5); }],
      ['no field', (s) => { s.setField([0, 0, 0]); s.setDrive({ mhz: 0 }); s.pulse(); run(s, 400); }],
    ];
    for (const [name, change] of tries) expect(solve(change).passed, name).toEqual([]);
  });
});

describe('spin: saves', () => {
  it('continues exactly: pulses, results, tally, path', () => {
    const { sim } = make('precession');
    run(sim, 20);
    sim.pulse();
    run(sim, 33);
    sim.setAxis([1, 2, 3]);
    sim.repeat(50);
    sim.measure();
    run(sim, 10);
    const b = make('sideways').sim;
    const file = structuredClone({ ...sim.serialize(), run: sim.running() });
    expect(b.deserialize(file).ok).toBe(true);
    expect(b.resume(file.run)).toBe(true);
    for (const s of [sim, b]) {
      run(s, 77);
      s.measure();
      s.repeat(10);
    }
    expect({ ...b.serialize(), run: b.running() }).toEqual({ ...sim.serialize(), run: sim.running() });
  });

  it('continues the tally and the energy check of the same state', () => {
    const { sim } = make('precession');
    run(sim, 20);
    sim.repeat(50);
    const b = make('sideways').sim;
    b.deserialize(sim.serialize());
    expect(b.resume(structuredClone(sim.running()))).toBe(true);
    expect(b.tallyFits()).toBe(true);
    for (const s of [sim, b]) s.repeat(50);
    expect(b.tally).toEqual(sim.tally);
    expect(b.tally.up + b.tally.down).toBe(100);
    expect(b.energyDrift()).toBe(sim.energyDrift());
    b.measure();
    expect(b.tallyFits()).toBe(false);
  });

  it('refuses damaged input and changes nothing then', () => {
    const { sim } = make('detuned');
    run(sim, 10);
    const good = sim.serialize();
    const before = { ...good, run: sim.running() };
    for (const bad of [null, 1, {}, { ...good, v: 2 }, { ...good, start: [0, 0, 0] }, { ...good, b0: [1, 2] }, { ...good, axis: [NaN, 0, 1] }, { ...good, drive: null }, { ...good, drive: { b1: 'x' } }]) expect(sim.deserialize(bad).ok).toBe(false);
    for (const bad of [null, {}, { ...before.run, state: [1, 1, 0, 0] }, { ...before.run, stepIndex: 1.5 }, { ...before.run, pulses: [[1]] }, { ...before.run, results: [2] }, { ...before.run, tally: null }, { ...before.run, trail: new Float64Array(2) }, { ...before.run, random: 0.5 }, { ...before.run, tallyOf: 3 }, { ...before.run, energyStart: 'x' }]) expect(sim.resume(bad)).toBe(false);
    expect({ ...sim.serialize(), run: sim.running() }).toEqual(before);
  });

  it('undo of a turned field does not rewind the spin; another start does', () => {
    const { sim } = make('precession');
    const setup = sim.serialize();
    run(sim, 10);
    sim.setField([0, 1, 0]);
    sim.deserialize(setup);
    expect(sim.stepIndex).toBe(200);
    expect(sim.b0).toEqual([0, 0, 1]);
    sim.deserialize({ ...setup, start: [1, 0, 0] });
    expect(sim.stepIndex).toBe(0);
  });

  it('every preset is a valid setup', () => {
    expect(Object.keys(SPIN_PRESETS).sort()).toEqual([...SPIN_PRESET_ORDER].sort());
    for (const id of SPIN_PRESET_ORDER) expect(make().sim.deserialize(make(id).sim.serialize()).ok).toBe(true);
  });
});
