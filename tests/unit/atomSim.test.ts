import { describe, expect, it } from 'vitest';
import { profile } from '../../src/physics/quantum/atomSampling';
import { hydrogenEnergy, meanPosition } from '../../src/physics/quantum/hydrogen';
import { ATOMIC_TIME_FS, wavelengthNm } from '../../src/physics/quantum/units';
import { ATOM_PRESETS, ATOM_PRESET_ORDER, part } from '../../src/modes/quantum/sim/atomModel';
import { ATOM_REGION, AtomSim } from '../../src/modes/quantum/sim/atomSim';
import { TABLE_POLE, TABLE_R, atomTable, tableTheta } from '../../src/modes/quantum/sim/atomTable';

const make = (preset = 'beat') => {
  const passed: string[] = [];
  const sim = new AtomSim(ATOM_REGION, 3, { passed: (id) => passed.push(id) });
  sim.loadPreset(preset);
  return { sim, passed };
};
const run = (sim: AtomSim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };

describe('atom: the closed forms, checked by adding up over space', () => {
  it('total probability is 1 and the mean position is right, for every preset at several moments', () => {
    for (const id of ATOM_PRESET_ORDER) {
      const { sim } = make(id);
      for (const steps of [0, 137, 555]) {
        run(sim, steps);
        const { norm, mean } = sim.integrate();
        // 96 points in r on a polynomial of degree ≤ 14 times an exponential: far below 1e-9 (measured 1e-12)
        expect(Math.abs(norm - 1), id).toBeLessThan(1e-9);
        const want = sim.mean();
        for (const k of [0, 1, 2] as const) expect(Math.abs(mean[k] - want[k]), `${id} axis ${k}`).toBeLessThan(1e-9 * sim.extent());
      }
    }
  });

  it('the beat of 1s with 2p takes 5 s on the screen, 0.405 fs in the atom, and belongs to light of 121.5 nm', () => {
    const { sim } = make('beat');
    const [b] = sim.beats();
    expect(b!.period).toBeCloseTo((2 * Math.PI) / 0.375, 12);
    expect(b!.period * ATOMIC_TIME_FS).toBeCloseTo(0.4053, 4);
    expect(wavelengthNm(0.375)).toBeCloseTo(121.5, 1);
    const start = sim.mean();
    run(sim, 1200);
    expect(sim.time()).toBeCloseTo(b!.period, 10);
    expect(sim.mean()[2]).toBeCloseTo(start[2], 10);
    // the largest swing is the one the matrix element gives, 2·½·0.7449 a₀
    expect(b!.swing).toBeCloseTo(Math.abs(start[2]), 12);
    expect(b!.swing).toBeCloseTo((128 * Math.SQRT2) / 243, 10);
  });

  it('the swing is the largest |⟨r⟩| also when it turns in a circle or an ellipse', () => {
    const { sim } = make();
    sim.setComponents([part(1, 0, 0, 0.4), part(2, 1, 1, 0.5), part(2, 1, -1, 0.1, 40)]);
    let top = 0;
    for (let i = 0; i < 1200; i++) {
      top = Math.max(top, Math.hypot(...meanPosition(sim.components, i * sim.dt)));
    }
    // 1200 moments per turn: the largest one is missed by at most (2π/1200)²/2 of it
    expect(Math.abs(top / sim.beats()[0]!.swing - 1)).toBeLessThan(2e-5);
  });
});

describe('atom: mixing', () => {
  it('keeps l and m in range, refuses doubles, empty and too many', () => {
    const { sim } = make('ring');
    expect(sim.setState(0, { n: 2 }).ok).toBe(true);
    expect(sim.components[0]).toMatchObject({ n: 2, l: 1, m: 1 });
    expect(sim.addState().ok).toBe(true);
    expect(sim.components.map((c) => [c.n, c.l, c.m])).toEqual([[2, 1, 1], [1, 0, 0]]);
    const before = sim.serialize();
    expect(sim.setState(1, { n: 2, l: 1, m: 1 }).ok).toBe(false);
    expect(sim.setComponents([]).ok).toBe(false);
    expect(sim.setComponents([part(2, 2, 0)]).ok).toBe(false);
    expect(sim.setComponents([part(8, 0, 0)]).ok).toBe(false);
    expect(sim.setComponents([{ n: 1, l: 0, m: 0, re: NaN, im: 0 }]).ok).toBe(false);
    expect(sim.serialize()).toEqual(before);
    sim.addState();
    sim.addState();
    expect(sim.components.length).toBe(4);
    expect(sim.addState().ok).toBe(false);
  });

  it('choosing the quantum numbers a state already has changes nothing: time, dots and the measured level stay', () => {
    const { sim } = make('ground');
    run(sim, 30);
    sim.repeat(100);
    sim.measureEnergy();
    const before = { step: sim.stepIndex, hits: sim.hits.length, level: sim.level };
    expect(before.hits).toBeGreaterThan(0);
    const c = sim.components[0]!;
    expect(sim.setState(0, { n: c.n }).ok).toBe(true);
    expect(sim.setState(0, { l: c.l, m: c.m }).ok).toBe(true);
    expect({ step: sim.stepIndex, hits: sim.hits.length, level: sim.level }).toEqual(before);
  });

  it('shares and phases', () => {
    const { sim } = make('rydberg');
    sim.setShare(1, 0.7);
    const p = sim.components.map((c) => c.re ** 2 + c.im ** 2);
    expect(p[1]).toBeCloseTo(0.7, 12);
    expect(p.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
    expect(p[0]! / p[2]!).toBeCloseTo(0.15 / 0.35, 12);
    sim.setPhase(2, 90);
    expect(Math.atan2(sim.components[2]!.im, sim.components[2]!.re)).toBeCloseTo(Math.PI / 2, 12);
    expect(sim.time()).toBe(0);
  });
});

describe('atom: measuring', () => {
  it('the energy: one level, with the right chances; afterwards the picture stands still until R', () => {
    const { sim } = make();
    sim.setComponents([part(1, 0, 0, 0.2), part(2, 1, 0, 0.5), part(2, 0, 0, 0.3)]);
    let ones = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      if (sim.measureEnergy() === 1) ones++;
      sim.reset();
    }
    expect(Math.abs(ones / N - 0.2)).toBeLessThan(4 * Math.sqrt((0.2 * 0.8) / N)); // four standard errors
    run(sim, 77);
    const level = sim.measureEnergy();
    expect(sim.still()).toBe(true);
    expect(sim.energy()).toBeCloseTo(hydrogenEnergy(level), 14);
    expect(sim.measureEnergy()).toBe(level);
    expect(Math.abs(sim.integrate().norm - 1)).toBeLessThan(1e-9);
    expect(sim.repeat(10).ok).toBe(false);
    sim.reset();
    expect(sim.repeat(10).ok).toBe(true);
    expect(sim.still()).toBe(false);
  });

  it('the dots belong to one moment, unless nothing moves', () => {
    const { sim } = make('beat');
    sim.repeat(100);
    sim.repeat(100);
    expect(sim.hits.length).toBe(200);
    run(sim, 5);
    sim.repeat(100);
    expect(sim.hits.length).toBe(100);
    sim.loadPreset('ring');
    sim.repeat(100);
    run(sim, 5);
    sim.repeat(100);
    expect(sim.hits.length).toBe(200);
    sim.repeat(1e6);
    expect(sim.hits.length).toBe(6000);
    expect(sim.repeat(1).ok).toBe(false);
  });
});

describe('atom: the red line', () => {
  it('needs n = 2 and 3 with a dipole between them, and nothing else that swings', () => {
    const { sim, passed } = make();
    sim.startChallenge('redline');
    const tries: [string, ReturnType<typeof part>[]][] = [
      ['2s + 3s: a beat of the right colour, but nothing swings', [part(2, 0, 0, 0.5), part(3, 0, 0, 0.5)]],
      ['2s + 3d', [part(2, 0, 0, 0.5), part(3, 2, 0, 0.5)]],
      ['1s + 2s + 3p: 1s with 3p swings as well', [part(1, 0, 0, 0.3), part(2, 0, 0, 0.35), part(3, 1, 0, 0.35)]],
      ['too little of 3p', [part(2, 0, 0, 0.98), part(3, 1, 0, 0.02)]],
    ];
    for (const [name, cs] of tries) {
      sim.setComponents(cs);
      expect(sim.status().met, name).toBe(false);
    }
    expect(passed).toEqual([]);
    const solution = [part(2, 0, 0, 0.5), part(3, 1, 0, 0.5)];
    sim.deserialize({ v: 1, components: solution, challenge: 'redline' });
    expect(passed, 'loading a solution does not solve it').toEqual([]);
    sim.setComponents(solution);
    expect(passed).toEqual(['redline']);
  });
});

describe('atom: saves', () => {
  it('continues exactly, dots and measurement included', () => {
    const { sim } = make('rydberg');
    run(sim, 301);
    sim.repeat(50);
    sim.measureEnergy();
    run(sim, 20);
    const b = make().sim;
    const file = structuredClone({ ...sim.serialize(), run: sim.running() });
    expect(b.deserialize(file).ok).toBe(true);
    expect(b.resume(file.run)).toBe(true);
    for (const s of [sim, b]) {
      run(s, 13);
      s.reset();
      s.repeat(20);
    }
    expect({ ...b.serialize(), run: b.running() }).toEqual({ ...sim.serialize(), run: sim.running() });
    expect(b.integrate()).toEqual(sim.integrate());
  });

  it('refuses damaged input and changes nothing then', () => {
    const { sim } = make('clover');
    run(sim, 10);
    const before = { ...sim.serialize(), run: sim.running() };
    for (const bad of [null, 5, {}, { v: 2 }, { v: 1, components: [] }, { v: 1, components: [null] }, { v: 1, components: [part(3, 3, 0)] }]) expect(sim.deserialize(bad).ok).toBe(false);
    for (const bad of [null, {}, { ...before.run, stepIndex: 0.5 }, { ...before.run, level: 2 }, { ...before.run, hits: new Float64Array(4) }, { ...before.run, random: -1 }]) expect(sim.resume(bad)).toBe(false);
    expect({ ...sim.serialize(), run: sim.running() }).toEqual(before);
  });

  it('the same mixture runs on when it is loaded as a setup (undo of something else)', () => {
    const { sim } = make('beat');
    run(sim, 10);
    sim.deserialize(sim.serialize());
    expect(sim.stepIndex).toBe(10);
  });
});

describe('atom: the table for the shader', () => {
  it('read back between its points it is the orbital', () => {
    for (const id of ['beat', 'shells', 'rydberg']) {
      const { sim } = make(id);
      const R = sim.extent();
      const T = atomTable(sim.components, R);
      expect(T.data.every((x) => Math.abs(x) <= 1)).toBe(true);
      sim.components.forEach((q, k) => {
        let worst = 0;
        for (let i = 0; i < 400; i++) {
          const u = ((i * 0.618034) % 1) * (TABLE_R - 1);
          const v = ((i * 0.414214) % 1) * (TABLE_POLE - 1);
          const [i0, j0] = [Math.floor(u), Math.floor(v)];
          const at = (a: number, b: number): number => T.data[4 * (b * TABLE_R + a) + k]!;
          const [x, y] = [u - i0, v - j0];
          const f = (at(i0, j0) * (1 - x) + at(i0 + 1, j0) * x) * (1 - y) + (at(i0, j0 + 1) * (1 - x) + at(i0 + 1, j0 + 1) * x) * y;
          const want = profile(q, R * (u / (TABLE_R - 1)) ** 2, tableTheta(v));
          worst = Math.max(worst, Math.abs(f * T.scale[k]! - want) / T.scale[k]!);
        }
        // linear interpolation: h²/8 times the curvature. A row is at most 2/256 rad wide: (2/256)²/8·l(l+1) = 3.2e-4 for l = 6; in √r the exponential part of
        // 1s with R = 130 a₀ varies as e^(−130u²), curvature 260: (1/511)²/8·260 = 1.2e-4
        expect(worst, `${id} ${q.n}${q.l}${q.m}`).toBeLessThan(1e-3);
      });
    }
  });

  it('every state has a finite table with 1 as its largest number', () => {
    for (let n = 1; n <= 7; n++) {
      for (let l = 0; l < n; l++) {
        const T = atomTable([{ n, l, m: 0 }, { n, l, m: -l }], 30 * n);
        for (const k of [0, 1]) {
          let top = 0;
          for (let i = k; i < T.data.length; i += 4) top = Math.max(top, Math.abs(T.data[i]!));
          expect(Math.abs(top - 1), `${n} ${l}`).toBeLessThan(1e-7); // stored as float32
        }
      }
    }
  });
});

describe('atom: the presets', () => {
  it('have total probability 1 and distinct pictures', () => {
    expect(Object.keys(ATOM_PRESETS).sort()).toEqual([...ATOM_PRESET_ORDER].sort());
    for (const id of ATOM_PRESET_ORDER) expect(make(id).sim.exposure()).toBeGreaterThan(0);
  });

  it('almost a planet: the electron is on one side and goes round', () => {
    const { sim } = make('rydberg');
    const angle = (): number => Math.atan2(sim.mean()[1], sim.mean()[0]);
    const r = Math.hypot(...sim.mean());
    expect(r).toBeGreaterThan(15);
    const a = angle();
    run(sim, 300);
    expect(Math.abs(angle() - a)).toBeGreaterThan(0.3);
  });
});
