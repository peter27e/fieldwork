import { describe, expect, it } from 'vitest';
import { toWorld, type Region } from '../../src/physics/core/region';
import type { Vec3 } from '../../src/physics/core/vec3';
import { invariants } from '../../src/physics/tensors/symmetric';
import {
  HALF, MATERIAL_ORDER, MATERIALS, MAX_LOAD, STRESS_CHALLENGE_ORDER, STRESS_CHALLENGES, STRESS_DT, STRESS_PRESET_ORDER, STRESS_PRESETS,
} from '../../src/modes/tensors/sim/stressModel';
import { STRESS_REGION, StressSim } from '../../src/modes/tensors/sim/stressSim';

const make = (preset = 'general', region: Region = STRESS_REGION) => {
  const passed: string[] = [];
  const sim = new StressSim(region, { passed: (id) => passed.push(id) });
  sim.loadPreset(preset);
  return { sim, passed };
};
const run = (sim: StressSim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };
/** As a file holds it: JSON has no −0. */
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const all = (sim: StressSim) => json({ setup: sim.serialize(), run: sim.running(), cut: sim.cut(), axes: sim.axes(), c: sim.components() });
const size = (sim: StressSim): number => Math.max(...sim.sigma.map(Math.abs));

describe('stress: presets and challenges as setups', () => {
  it('every preset and challenge loads, lies within the limits and loads again from JSON', () => {
    expect(Object.keys(STRESS_PRESETS).sort()).toEqual([...STRESS_PRESET_ORDER].sort());
    expect(Object.keys(STRESS_CHALLENGES).sort()).toEqual([...STRESS_CHALLENGE_ORDER].sort());
    expect(Object.keys(MATERIALS).sort()).toEqual([...MATERIAL_ORDER].sort());
    const setups = [...STRESS_PRESET_ORDER.map((id) => make(id).sim), ...STRESS_CHALLENGE_ORDER.map((id) => { const { sim } = make(); expect(sim.startChallenge(id)).toBe(true); return sim; })];
    for (const sim of setups) {
      expect(size(sim)).toBeLessThanOrEqual(sim.maxLoad());
      const b = make('pull').sim;
      expect(b.deserialize(json(sim.serialize())).ok).toBe(true);
      expect(json(b.serialize())).toEqual(json(sim.serialize()));
    }
  });
});

describe('stress: bad input', () => {
  it('is refused and changes nothing', () => {
    const { sim } = make('bend');
    run(sim, 123);
    const before = all(sim);
    const revision = sim.revision;
    expect(sim.setComponent(0, 0, NaN).ok).toBe(false);
    expect(sim.setComponent(0, 1, Infinity).ok).toBe(false);
    expect(sim.setComponent(2, 2, sim.maxLoad() * 1.001).ok).toBe(false);
    expect(sim.setFace(0, [NaN, 0, 0]).ok).toBe(false);
    expect(sim.setMaterial('glass').ok).toBe(false);
    expect(sim.setCut([0, 0, 0]).ok).toBe(false);
    expect(sim.setCut([NaN, 0, 1]).ok).toBe(false);
    expect(sim.loadPreset('nothing')).toBe(false);
    expect(sim.startChallenge('nothing')).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.revision).toBe(revision);
  });

  it('a name that every object has (constructor) is not a material', () => {
    const { sim } = make();
    const before = all(sim);
    expect(sim.setMaterial('constructor').ok).toBe(false);
    expect(all(sim)).toEqual(before);
  });

  it('damaged saves and damaged runs are refused and change nothing', () => {
    const { sim } = make('bend');
    run(sim, 57);
    const good = sim.serialize();
    const before = all(sim);
    const saves: unknown[] = [
      null, 1, 'x', [], {}, { ...good, v: 2 }, { ...good, sigma: [1, 2, 3] }, { ...good, sigma: [1, 2, 3, 4, 5, NaN] }, { ...good, sigma: [1e9, 0, 0, 0, 0, 0] }, { ...good, material: 'glass' },
      { ...good, material: 'constructor' }, { ...good, material: 'toString' }, { ...good, axes: [1, 0, 0, 0, 1, 0, 0, 0, -1] }, { ...good, axes: [2, 0, 0, 0, 1, 0, 0, 0, 1] },
      { ...good, axes: null }, { ...good, cut: [0, 0, 0] }, { ...good, cut: [1, 0] }, { ...good, speed: '20' }, { ...good, turning: 'both' },
    ];
    for (const [i, bad] of saves.entries()) expect(sim.deserialize(bad).ok, `save ${i}: ${JSON.stringify(bad)?.slice(0, 120)}`).toBe(false);
    const runs: unknown[] = [null, 1, {}, { stepIndex: 1.5, since: 0 }, { stepIndex: 1, since: NaN }, { stepIndex: '1', since: 0 }, { stepIndex: 1 }, { stepIndex: 2 ** 53, since: 0 }];
    for (const bad of runs) expect(sim.resume(bad), JSON.stringify(bad)).toBe(false);
    expect(all(sim)).toEqual(before);
  });
});

describe('stress: time', () => {
  it('n steps forwards and k back are n − k steps, exactly; only the cut or the axes move', () => {
    for (const id of STRESS_PRESET_ORDER) {
      const a = make(id).sim;
      const b = make(id).sim;
      const sigma = [...a.sigma];
      run(a, 900);
      run(a, 1300, -1);
      run(b, 400, -1);
      expect(all(a), id).toEqual(all(b));
      expect(a.sigma).toEqual(sigma);
    }
  });

  it('turns at the set speed, and a change on the way does not make the cut jump', () => {
    const { sim } = make('pull');
    const start = sim.cut();
    run(sim, 100); // 1 s at 20°/s
    const now = sim.cut();
    // two sines and cosines and one dot product: a few rounding units
    expect(Math.acos(now[0] * start[0] + now[1] * start[1] + now[2] * start[2])).toBeCloseTo((20 * Math.PI) / 180, 12);
    expect(sim.time()).toBe(100 * STRESS_DT);
    sim.setSpeed(-35);
    expect(sim.cut()).toEqual(now);
    sim.setTurning('axes');
    expect(sim.cut()).toEqual(now);
    sim.setTurning('still');
    run(sim, 50);
    expect(sim.cut()).toEqual(now);
  });
});

describe('stress: the player’s axes', () => {
  it('components change, the invariants and the block stay', () => {
    const { sim } = make('general');
    const before = invariants(sim.components());
    const sigma = [...sim.sigma];
    const [t, c0] = [sim.traction([0, 0, 1]), sim.components()];
    sim.aimAxis(0, [1, 2, 3]);
    sim.aimAxis(1, [-1, 0.2, 0.5]);
    const c = sim.components();
    expect(Math.abs(c[0] - c0[0])).toBeGreaterThan(1);
    const after = invariants(c);
    // |σ| ≤ 120 MPa; a rotation there and back costs some tens of rounding units of 120^n for the invariant of degree n: under 1e-12 of it
    expect(Math.abs(after.I1 - before.I1)).toBeLessThan(1e-12 * 120);
    expect(Math.abs(after.I2 - before.I2)).toBeLessThan(1e-12 * 120 ** 2);
    expect(Math.abs(after.I3 - before.I3)).toBeLessThan(1e-12 * 120 ** 3);
    expect(sim.sigma).toEqual(sigma);
    expect(sim.traction([0, 0, 1])).toEqual(t);
  });

  it('setting a component in turned axes sets that component', () => {
    const { sim } = make('general');
    sim.aimAxis(0, [1, 1, 1]);
    const c = sim.components();
    expect(sim.setComponent(0, 1, 77).ok).toBe(true);
    const d = sim.components();
    // rounding of two rotations of numbers up to 200 MPa
    expect(d[5]).toBeCloseTo(77, 10);
    for (const k of [0, 1, 2, 3, 4]) expect(d[k]).toBeCloseTo(c[k]!, 10);
  });

  it('whatever is typed into the cells in whatever axes: a refused number changes nothing, and the save loads again', () => {
    const { sim } = make('pull');
    const max = sim.maxLoad();
    const cells = [[0, 0], [1, 1], [2, 2], [1, 2], [2, 0], [0, 1]] as const;
    for (const [i, j] of cells) expect(sim.setComponent(i, j, max).ok).toBe(true);
    let refused = 0;
    // again and again: the first axis along the strongest pull, the other five cells filled up
    for (let n = 0; n < 40; n++) {
      sim.setAxes(sim.principal().axes);
      for (const [i, j] of cells.slice(1)) {
        const before = json(sim.serialize());
        if (!sim.setComponent(i, j, max).ok) {
          refused++;
          expect(json(sim.serialize())).toEqual(before);
        }
      }
    }
    expect(refused).toBeGreaterThan(0);
    sim.setAxes(sim.principal().axes);
    expect(sim.principal().values[0]).toBeLessThanOrEqual(3 * max * (1 + 1e-9)); // what six components at the limit add up to; 1e-9 is the sim's allowance for rounding
    expect(make().sim.deserialize(json(sim.serialize())).ok).toBe(true);
  });

  it('keeps the load’s share of the strength when the material changes', () => {
    const { sim } = make('general');
    const share = sim.share();
    for (const id of MATERIAL_ORDER) {
      sim.setMaterial(id);
      expect(sim.share()).toBeCloseTo(share, 12);
    }
  });
});

describe('stress: saves', () => {
  it('continue exactly, saved while the cut or the axes turn', () => {
    for (const turning of ['cut', 'axes', 'still'] as const) {
      const { sim } = make('general');
      sim.setTurning(turning);
      run(sim, 77);
      sim.setSpeed(33);
      sim.aimAxis(2, [0.2, 0.3, 1]);
      run(sim, 41);
      const file = json({ setup: sim.serialize(), run: sim.running() });
      const b = make('rubber').sim;
      expect(b.deserialize(file.setup).ok).toBe(true);
      expect(b.resume(file.run)).toBe(true);
      for (const s of [sim, b]) run(s, 99);
      expect(all(b), turning).toEqual(all(sim));
    }
  });

  it('Undo leaves the clock alone', () => {
    const { sim } = make('pull');
    const setup = sim.serialize();
    run(sim, 50);
    sim.setComponent(1, 1, 30);
    expect(sim.deserialize(setup).ok).toBe(true);
    expect(sim.stepIndex).toBe(50);
    expect(sim.sigma).toEqual(setup.sigma);
  });

  it('Undo of a typed number does not turn the cut back to where it started', () => {
    const { sim } = make('pull');
    run(sim, 200);
    const setup = sim.serialize(); // what Undo keeps, taken just before the change
    const cut = sim.cut();
    sim.setComponent(1, 1, 30);
    sim.deserialize(setup);
    expect(json(sim.cut())).toEqual(json(cut));
  });
});

describe('stress: queries for a host', () => {
  it('answers in a moved and scaled region', () => {
    const region: Region = { center: [30, -4, 7], halfSize: 14, worldPerUnit: 2.5 };
    const { sim } = make('general', region);
    expect(sim.stressAtWorld(toWorld(region, [HALF - 0.01, -HALF + 0.01, 0]))).toEqual(sim.sigma);
    expect(sim.stressAtWorld(toWorld(region, [HALF + 0.01, 0, 0]))).toBeNull();
    expect(sim.stressAtWorld([0, 0, 0])).toBeNull();
    // 1 MPa on 1 cm² is 100 N; the face x holds σ_xx, σ_xy, σ_zx
    expect(sim.forceOn([1, 0, 0], 2)).toEqual([120 * 200, 55 * 200, -45 * 200]);
    const p: Vec3 = [1, 2, 3];
    const e = sim.strain();
    expect(sim.displacementAt(p)[0]).toBeCloseTo(e[0] * 1 + e[5] * 2 + e[4] * 3, 15);
  });

  it('two sims in two regions do not influence each other', () => {
    const a = make('pull', { center: [-40, 0, 0], halfSize: 14, worldPerUnit: 1 }).sim;
    const b = make('shear', { center: [40, 0, 0], halfSize: 14, worldPerUnit: 3 }).sim;
    const before = all(a);
    b.setComponent(0, 0, 100);
    b.setMaterial('rubber');
    b.setTurning('axes');
    run(b, 100);
    expect(all(a)).toEqual(before);
    expect(a.stressAtWorld([-40, 0, 0])).toEqual([150, 0, 0, 0, 0, 0]);
    expect(a.stressAtWorld([40, 0, 0])).toBeNull();
  });
});

describe('stress: a cut without shear', () => {
  const start = () => { const m = make(); m.sim.startChallenge('noshear'); return m; };

  it('is not solved as it opens; the main direction solves it, once', () => {
    const { sim, passed } = start();
    expect(sim.status().met).toBe(false);
    sim.setCut([0, 0, 1]);
    expect(passed).toEqual([]);
    const n = sim.principal().axes.slice(0, 3) as Vec3;
    sim.setCut(n);
    expect(passed).toEqual(['noshear']);
    sim.setCut([1, 0, 0]);
    sim.setCut(n);
    sim.startChallenge('noshear');
    sim.setCut(n);
    expect(passed).toEqual(['noshear']);
  });

  it('a turning cut, a changed load or another material block it', () => {
    const tries: [string, (s: StressSim) => void, RegExp][] = [
      ['turning', (s) => { s.setTurning('cut'); }, /stand still/],
      ['load', (s) => { s.setComponent(0, 0, 0); }, /load was changed/],
      ['face', (s) => { s.setFace(0, [1, 0, 0]); }, /load was changed/],
      ['material', (s) => { s.setMaterial('copper'); }, /load was changed/],
    ];
    for (const [name, change, text] of tries) {
      const { sim, passed } = start();
      change(sim);
      sim.setCut(sim.principal().axes.slice(0, 3) as Vec3);
      expect(sim.status().met, name).toBe(false);
      expect(sim.status().text, name).toMatch(text);
      expect(passed, name).toEqual([]);
    }
  });

  it('trying another material and coming back to steel does not count as a changed load', () => {
    for (const id of MATERIAL_ORDER) {
      const { sim, passed } = start();
      for (let i = 0; i < 20; i++) { sim.setMaterial(id); sim.setMaterial('steel'); }
      sim.setCut(sim.principal().axes.slice(0, 3) as Vec3);
      expect(sim.status(), id).toMatchObject({ met: true });
      expect(passed, id).toEqual(['noshear']);
    }
  });

  it('the same load with a cut 3° off a main direction leaves too much shear', () => {
    const { sim, passed } = start();
    const { axes } = sim.principal();
    const a = (3 * Math.PI) / 180;
    sim.setCut([0, 1, 2].map((k) => Math.cos(a) * axes[k]! + Math.sin(a) * axes[6 + k]!) as Vec3);
    expect(sim.status().met).toBe(false);
    expect(passed).toEqual([]);
  });
});

describe('stress: squeeze it hard', () => {
  const start = () => { const m = make(); m.sim.startChallenge('squeeze'); return m; };
  const push = (s: StressSim, x: number, y: number, z: number): void => { for (const [i, v] of [x, y, z].entries()) expect(s.setComponent(i, i, v).ok).toBe(true); };

  it('is not solved as it opens; equal pressure solves it, once', () => {
    const { sim, passed } = start();
    expect(sim.status().met).toBe(false);
    push(sim, -500, -500, -500);
    expect(passed).toEqual(['squeeze']);
    push(sim, -600, -600, -600);
    sim.startChallenge('squeeze');
    push(sim, -500, -500, -500);
    expect(passed).toEqual(['squeeze']);
  });

  it('too weak a push on one face, yielding or another metal block it', () => {
    const weak = start();
    push(weak.sim, -500, -500, -469);
    expect([weak.sim.status().met, weak.passed]).toEqual([false, []]);
    const yields = start();
    push(yields.sim, -800, -480, -480); // von Mises stress 320 MPa
    expect(yields.sim.share()).toBeGreaterThan(1);
    expect([yields.sim.status().met, yields.passed]).toEqual([false, []]);
    const other = start();
    other.sim.setMaterial('titanium');
    push(other.sim, -2000, -2000, -2000);
    expect(other.sim.status().text).toMatch(/has to be steel/);
    expect([other.sim.status().met, other.passed]).toEqual([false, []]);
    expect(MAX_LOAD * MATERIALS.steel!.limit).toBeGreaterThan(470);
  });
});
