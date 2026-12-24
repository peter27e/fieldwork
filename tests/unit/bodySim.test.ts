import { describe, expect, it } from 'vitest';
import { toWorld, type Region } from '../../src/physics/core/region';
import { cross, norm, scale, sub, type Vec3 } from '../../src/physics/core/vec3';
import { invariants } from '../../src/physics/tensors/symmetric';
import {
  BODY_CHALLENGE_ORDER, BODY_CHALLENGES, BODY_DT, BODY_PRESET_ORDER, BODY_PRESETS, EDGE, LEAD_BAR, MAX_CUBES, MAX_OMEGA, MAX_SPEED, MAX_TORQUE, MOTOR_SPEED, SPAN, STUFF,
} from '../../src/modes/tensors/sim/bodyModel';
import { BODY_REGION, BodySim, TRAIL_POINTS } from '../../src/modes/tensors/sim/bodySim';

const make = (preset = 'wingnut', region: Region = BODY_REGION) => {
  const passed: string[] = [];
  const sim = new BodySim(region, { passed: (id) => passed.push(id) });
  sim.loadPreset(preset);
  return { sim, passed };
};
const run = (sim: BodySim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };
/** As a file holds it: JSON has no −0. */
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const all = (sim: BodySim) => {
  const r = sim.running();
  return json({ setup: sim.serialize(), run: { ...r, trail: Array.from(r.trail) } });
};

describe('body: presets and challenges as setups', () => {
  it('every preset and challenge is in one piece, in reach, held on itself and loads again', () => {
    expect(Object.keys(BODY_PRESETS).sort()).toEqual([...BODY_PRESET_ORDER].sort());
    expect(Object.keys(BODY_CHALLENGES).sort()).toEqual([...BODY_CHALLENGE_ORDER].sort());
    const sims = [...BODY_PRESET_ORDER.map((id) => make(id).sim), ...BODY_CHALLENGE_ORDER.map((id) => { const { sim } = make(); expect(sim.startChallenge(id)).toBe(true); return sim; })];
    for (const sim of sims) {
      // deserialize checks: in one piece, in reach, no cube twice, pivot on the body
      const b = make('pendulum').sim;
      expect(b.deserialize(json(sim.serialize())).ok).toBe(true);
      expect(json(b.serialize())).toEqual(json(sim.serialize()));
      expect(all(b)).toEqual(all(sim));
      expect(sim.bricks.length).toBeLessThanOrEqual(MAX_CUBES);
      expect(norm(sim.omega())).toBeLessThanOrEqual(MAX_SPEED + 1e-9);
    }
  });
});

describe('body: bad input', () => {
  it('is refused and changes nothing', () => {
    const { sim } = make('book');
    run(sim, 300);
    const before = all(sim);
    const revision = sim.revision;
    const refused = [
      sim.add([NaN, 0, 0], 'wood'), sim.add([0.5, 0, 1], 'wood'), sim.add([0, 0, 1], 'gold'), sim.add([0, 0, 0], 'wood'), sim.add([SPAN + 1, 0, 0], 'wood'), sim.add([4, 4, 4], 'wood'),
      sim.remove([9, 9, 9]), sim.remove([NaN, 0, 0]), sim.setStuff([0, 0, 0], 'gold'), sim.setStuff([9, 0, 0], 'wood'), sim.setPivot([9, 0, 0]), sim.setPivot([NaN, 0, 0]),
      sim.setThrow({ speed: NaN }), sim.setThrow({ off: Infinity }), sim.setThrow({ axis: 'up' as never }), sim.setThrow({ own: [0, 0, 0] }), sim.throwWith([NaN, 0, 0]),
      sim.poke([0, 0, 0], [0, 0, 0], 1), sim.poke([NaN, 0, 0], [0, 1, 0], 1), sim.poke([1, 0, 0], [NaN, 1, 0], 1),
    ];
    refused.forEach((r, i) => expect(r.ok, `action ${i}`).toBe(false));
    expect(sim.loadPreset('nothing')).toBe(false);
    expect(sim.startChallenge('nothing')).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.revision).toBe(revision);
  });

  it('a push of no number is refused', () => {
    const { sim } = make('book');
    run(sim, 10);
    const before = all(sim);
    expect(sim.poke([1, 0, 0], [0, 1, 0], NaN).ok).toBe(false);
    expect(all(sim)).toEqual(before);
  });

  it('a name that every object has (toString) is not a material, neither for a cube nor in a save', () => {
    const { sim } = make('book');
    const good = sim.serialize();
    const before = all(sim);
    expect(sim.deserialize({ ...good, bricks: good.bricks.map((b) => ({ at: b.at, stuff: 'toString' })) }).ok).toBe(false);
    expect(sim.add([0, 0, 1], 'toString').ok).toBe(false);
    expect(all(sim)).toEqual(before);
  });

  it('keeps the last cube, one piece, the held cube and the limit of cubes', () => {
    const { sim } = make('wingnut');
    expect(sim.remove([0, 0, 0]).ok).toBe(false); // the middle: it would fall apart
    const one = make('wingnut').sim;
    one.deserialize({ ...one.serialize(), bricks: [{ at: [0, 0, 0], stuff: 'wood' }] });
    expect(one.remove([0, 0, 0]).ok).toBe(false);
    const top = make('top').sim;
    expect(top.remove([0, 0, 0]).ok).toBe(false); // the pivot is on it
    for (let x = -3; x <= 3; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) one.add([x === 0 ? 0 : x, y, z], 'wood');
    for (let n = 0; n < 3; n++) for (let x = -3; x <= 3; x++) for (let y = -1; y <= 1; y++) one.add([x, y, 2 + (n % 2)], 'wood');
    expect(one.bricks.length).toBeLessThanOrEqual(MAX_CUBES);
  });

  it('a cube that is not allowed to go (too fast after) leaves everything as it was', () => {
    const { sim } = make('wingnut');
    // heavy ends, thrown as fast as allowed, then pushed close to the limit: without an end it would be faster still
    for (const x of [-2, 2]) sim.setStuff([x, 0, 0], 'lead');
    sim.setThrow({ axis: 'large', speed: MAX_SPEED, off: 0 });
    run(sim, 20);
    while (norm(sim.omega()) < 0.9 * MAX_OMEGA) {
      const w = sim.state.L;
      const p: Vec3 = [2, 0, 0];
      const arm = sub(p, sim.held());
      if (!sim.poke(p, cross(w, arm), 0.5).ok) break;
    }
    const before = all(sim);
    const flags = [sim.flips, sim.energyDrift()];
    const r = sim.remove([-2, 0, 0]);
    expect(r).toEqual({ ok: false, reason: 'What is left would spin too fast.' });
    const after = all(sim);
    expect([sim.flips, sim.energyDrift()]).toEqual(flags);
    // L turned into space and back twice: rounding only
    after.run.L.forEach((x, k) => expect(x).toBeCloseTo(before.run.L[k]!, 12));
    expect({ ...after.run, L: 0, ref: 0 }).toEqual({ ...before.run, L: 0, ref: 0 });
    expect(after.setup.bricks).toEqual(before.setup.bricks);
  });

  it('a refused removal does not count as a change on the way', () => {
    const { sim } = make('book');
    // a wooden bar with lead at both ends, thrown as fast as allowed: without one end it would turn four times as fast
    const bricks = Array.from({ length: 11 }, (_, i) => ({ at: [i - 5, 0, 0], stuff: i === 0 || i === 10 ? 'lead' : 'wood' }));
    expect(sim.deserialize({ ...sim.serialize(), bricks, start: { axis: 'large', own: [0, 1, 0], speed: MAX_SPEED, off: 0, lean: 0 } }).ok).toBe(true);
    run(sim, 20);
    const poked = sim.running().poked;
    const drift = sim.energyDrift();
    expect(sim.remove([5, 0, 0])).toEqual({ ok: false, reason: 'What is left would spin too fast.' });
    expect([sim.running().poked, sim.energyDrift()]).toEqual([poked, drift]);
  });

  it('damaged saves and damaged runs are refused and change nothing', () => {
    const { sim } = make('dumbbell');
    run(sim, 100);
    const good = sim.serialize();
    const before = all(sim);
    const b0 = good.bricks[0]!;
    const saves: unknown[] = [
      null, 1, 'x', {}, { ...good, v: 0 }, { ...good, bricks: [] }, { ...good, bricks: null }, { ...good, bricks: [null] }, { ...good, bricks: [b0, b0] }, { ...good, bricks: [b0, { at: [5, 5, 5], stuff: 'wood' }] },
      { ...good, bricks: [{ at: [0, 0, 6], stuff: 'wood' }] }, { ...good, bricks: [{ at: [0, 0.5, 0], stuff: 'wood' }] }, { ...good, bricks: [{ at: [0, 0, 0], stuff: 'gold' }] },
      { ...good, bricks: Array.from({ length: MAX_CUBES + 1 }, () => b0) }, { ...good, axes: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, { ...good, start: null }, { ...good, start: { ...good.start, own: [0, 0, 0] } },
      { ...good, start: { ...good.start, speed: NaN } }, { ...good, gravity: null }, { ...good, torque: 'x' }, { ...good, axesOn: 'moon' }, { ...good, pivot: [5, 5, 5] }, { ...good, pivot: [NaN, 0, 0] },
    ];
    for (const [i, bad] of saves.entries()) expect(sim.deserialize(bad).ok, `save ${i}`).toBe(false);
    const r = sim.running();
    const runs: unknown[] = [
      null, {}, { ...r, stepIndex: 1.5 }, { ...r, L: [1, 2] }, { ...r, L: [NaN, 0, 0] }, { ...r, L: [1e6, 0, 0] }, { ...r, q: [1, 1, 0, 0] }, { ...r, q: [1, 0, 0] }, { ...r, steps: -1 }, { ...r, flips: 0.5 },
      { ...r, side: 0 }, { ...r, ref: null }, { ...r, ref: { ...r.ref, energy: NaN } }, { ...r, ref: { ...r.ref, step: 0.5 } }, { ...r, trail: Array.from(r.trail) }, { ...r, trail: new Float64Array(5) },
      { ...r, trail: new Float64Array(6 * (TRAIL_POINTS + 1)) }, { ...r, trail: new Float64Array([0, 0, 0, 0, 0, NaN]) },
    ];
    for (const [i, bad] of runs.entries()) expect(sim.resume(bad), `run ${i}`).toBe(false);
    expect(all(sim)).toEqual(before);
  });
});

describe('body: time', () => {
  it('n steps forwards and k back are n − k steps, to rounding', () => {
    for (const id of BODY_PRESET_ORDER) {
      const a = make(id).sim;
      const b = make(id).sim;
      run(a, 1500);
      run(a, 1000, -1);
      run(b, 500);
      expect(a.stepIndex).toBe(b.stepIndex);
      // 64 ε per step over 3000 steps is 4e-11; errors of this regular or briefly unstable motion grow at most about a hundredfold in 1.5 s
      a.state.q.forEach((x, k) => expect(Math.abs(x - b.state.q[k]!), `${id} q`).toBeLessThan(4e-9));
      a.state.L.forEach((x, k) => expect(Math.abs(x - b.state.L[k]!), `${id} L`).toBeLessThan(4e-9 * Math.max(1, norm(b.state.L))));
    }
  });
});

describe('body: turning over, forwards and back', () => {
  it('back to the start of time, nothing has turned over', () => {
    const { sim } = make('wingnut');
    run(sim, 8000, -1);
    run(sim, 8000);
    expect([sim.stepIndex, sim.flips]).toEqual([0, 0]);
  });
});

describe('body: conserved quantities', () => {
  /** The error of a fourth-order step is about (rate·dt)⁴; rate: the faster of the spin and the swing under the weight. */
  const limit = (sim: BodySim, w: number): number => (Math.max(w, Math.sqrt(norm(sim.top.weight) / sim.top.principal.values[2])) * BODY_DT) ** 4 + 1e-11;

  it('every preset keeps energy and momentum over 20 s', () => {
    for (const id of BODY_PRESET_ORDER) {
      const { sim } = make(id);
      let [energy, momentum, fastest, unit] = [0, 0, 0, 0];
      for (let i = 0; i < 200; i++) {
        run(sim, 100);
        energy = Math.max(energy, Math.abs(sim.energyDrift()!));
        momentum = Math.max(momentum, sim.momentumDrift() / sim.roundingLimit());
        fastest = Math.max(fastest, norm(sim.omega()));
        unit = Math.max(unit, Math.abs(Math.hypot(...sim.state.q) - 1));
      }
      expect(fastest, id).toBeLessThan(MAX_OMEGA);
      expect(energy, id).toBeLessThan(limit(sim, fastest));
      expect(momentum, id).toBeLessThan(1);
      expect(unit, id).toBeLessThan(1e-15); // normalised after every step
      expect(sim.trail.length).toBeLessThanOrEqual(6 * TRAIL_POINTS);
    }
  });

  it('with the motor the momentum follows τ·t, also after a push and backwards', () => {
    const { sim } = make('book');
    run(sim, 200);
    sim.setTorque(0.02);
    expect(sim.energyDrift()).toBeNull();
    run(sim, 1500);
    sim.poke([1, 2, 0], [0, 0, 1], 0.05);
    run(sim, 500);
    expect(sim.momentumDrift()).toBeLessThan(sim.roundingLimit());
    run(sim, 2500, -1);
    expect(sim.momentumDrift()).toBeLessThan(sim.roundingLimit());
  });

  it('the motor on a small body cannot spin it beyond the limit that a saved run may have', () => {
    const { sim } = make('wingnut');
    sim.deserialize({ ...sim.serialize(), bricks: [{ at: [0, 0, 0], stuff: 'wood' }], torque: MAX_TORQUE, start: { ...sim.start, speed: 0 } });
    run(sim, 1000);
    const w = norm(sim.omega());
    expect(sim.resume(sim.running()), `after 1 s of the motor: ${w.toFixed(0)} rad/s`).toBe(true);
    expect(w).toBeLessThanOrEqual(2 * MAX_OMEGA);
  });

  it('a lighter material on the way does not spin the body beyond the limit', () => {
    const { sim } = make('book');
    for (const b of sim.serialize().bricks) sim.setStuff(b.at, 'lead');
    sim.setThrow({ speed: MAX_SPEED });
    run(sim, 10);
    for (const b of sim.serialize().bricks) sim.setStuff(b.at, 'wood');
    const w = norm(sim.omega());
    expect(sim.resume(sim.running()), `lead turned to wood at ${MAX_SPEED} rad/s: now ${w.toFixed(0)} rad/s (lead/wood ${(STUFF.lead!.density / STUFF.wood!.density).toFixed(1)})`).toBe(true);
    expect(w).toBeLessThanOrEqual(2 * MAX_OMEGA);
  });
});

describe('body: the player’s axes', () => {
  it('components change, the invariants and the body stay', () => {
    const { sim } = make('book');
    run(sim, 100);
    const [q, L] = [[...sim.state.q], [...sim.state.L]];
    const c0 = sim.components();
    const I = invariants(c0);
    sim.aimAxis(0, [1, 1, 1]);
    const c = sim.components();
    expect(Math.abs(c[0] - c0[0])).toBeGreaterThan(1e-3);
    const after = invariants(c);
    // rounding of one rotation: some tens of units of I₁ⁿ for the invariant of degree n
    for (const [k, n] of [['I1', 1], ['I2', 2], ['I3', 3]] as const) expect(Math.abs(after[k] - I[k])).toBeLessThan(1e-12 * I.I1 ** n);
    expect([sim.state.q, sim.state.L]).toEqual([q, L]);
  });

  it('axes fixed in space: components change as the body turns, invariants stay; switching does not jump', () => {
    const { sim } = make('dumbbell');
    sim.aimAxis(0, [1, 2, 0]);
    run(sim, 150);
    const inBody = sim.components();
    sim.setAxesOn('space');
    sim.components().forEach((x, k) => expect(x).toBeCloseTo(inBody[k]!, 12));
    const I = invariants(inBody);
    const axes = sim.myAxes();
    run(sim, 200);
    expect(sim.myAxes()).toEqual(axes);
    const c = sim.components();
    expect(Math.max(...c.map((x, k) => Math.abs(x - inBody[k]!)))).toBeGreaterThan(1e-3);
    for (const [k, n] of [['I1', 1], ['I2', 2], ['I3', 3]] as const) expect(Math.abs(invariants(c)[k] - I[k])).toBeLessThan(1e-12 * I.I1 ** n);
    sim.setAxesOn('body');
    sim.components().forEach((x, k) => expect(x).toBeCloseTo(c[k]!, 12));
  });
});

describe('body: saves', () => {
  it('continue exactly: poked, a cube added on the way, axes in space, motor, pivot', () => {
    const cases: [string, (s: BodySim) => void][] = [
      ['poked', (s) => { s.poke([1, 2, 0], [0, 0, 1], 0.1); }],
      ['cube added', (s) => { expect(s.add([0, 0, 1], 'lead').ok).toBe(true); }],
      ['axes and motor', (s) => { s.setAxesOn('space'); s.setTorque(0.01); }],
    ];
    for (const [name, change] of cases) {
      const { sim } = make('book');
      run(sim, 1234);
      change(sim);
      run(sim, 567);
      for (const start of ['pendulum', 'book']) {
        const b = make(start).sim;
        run(b, 30);
        const [setup, running] = [json(sim.serialize()), structuredClone(sim.running())];
        expect(b.deserialize(setup).ok).toBe(true);
        expect(b.resume(running)).toBe(true);
        expect(all(b), name).toEqual(all(sim));
        run(b, 800);
        const a = make('book').sim;
        a.deserialize(setup);
        a.resume(running);
        run(a, 800);
        expect(all(a), name).toEqual(all(b));
      }
      const b = make('top').sim;
      b.deserialize(json(sim.serialize()));
      b.resume(structuredClone(sim.running()));
      for (const s of [sim, b]) run(s, 800);
      expect(all(b), name).toEqual(all(sim));
      expect([b.flips, b.momentumDrift(), b.energyDrift()]).toEqual([sim.flips, sim.momentumDrift(), sim.energyDrift()]);
    }
  });

  it('Undo of an added cube keeps the motion; another throw starts again', () => {
    const { sim } = make('book');
    const setup = sim.serialize();
    run(sim, 400);
    sim.add([0, 0, 1], 'wood');
    const L = sim.L();
    expect(sim.deserialize(setup).ok).toBe(true);
    expect(sim.stepIndex).toBe(400);
    expect(sim.bricks.length).toBe(setup.bricks.length);
    sim.L().forEach((x, k) => expect(x).toBeCloseTo(L[k]!, 12));
    sim.deserialize({ ...setup, start: { ...setup.start, speed: 3 } });
    expect(sim.stepIndex).toBe(0);
  });
});

describe('body: queries for a host', () => {
  it('velocity of a point in a moved and scaled region, ω × r', () => {
    const region: Region = { center: [20, 5, -3], halfSize: 8, worldPerUnit: 3 };
    const { sim } = make('book', region);
    run(sim, 50);
    const p = sim.place([1, 2, 0]);
    const v = sim.velocityAtWorld(toWorld(region, p))!;
    const want = cross(sim.omega(), scale(p, EDGE));
    // the point goes to the world and back: rounding of numbers of size 20
    v.forEach((x, k) => expect(x).toBeCloseTo(want[k]!, 12));
    expect(sim.velocityAtWorld(toWorld(region, [7, 7, 7]))).toBeNull();
    expect(sim.velocityAtWorld([0, 0, 0])).toBeNull();
  });

  it('two sims in two regions do not influence each other', () => {
    const a = make('wingnut', { center: [-40, 0, 0], halfSize: 8, worldPerUnit: 1 }).sim;
    const b = make('wingnut', { center: [40, 0, 0], halfSize: 8, worldPerUnit: 2 }).sim;
    const before = all(a);
    b.add([0, 3, 0], 'lead');
    b.setStuff([0, 0, 0], 'wood');
    b.poke([2, 0, 0], [0, 0, 1], 0.2);
    run(b, 300);
    expect(all(a)).toEqual(before);
    expect(BODY_PRESETS.wingnut!.bricks.length).toBe(7);
    expect(a.velocityAtWorld([40, 0, 0])).toBeNull();
    expect(a.velocityAtWorld([-40, 0, 0])).not.toBeNull();
  });
});

/** Make the plain bar of the challenge into a wing nut. */
const build = (s: BodySim): void => { for (const at of [[0, 1, 0], [0, 2, 0], [-2, 0, 0], [2, 0, 0]] as Vec3[]) expect(s.add(at, 'steel').ok).toBe(true); };

describe('body: build a body that flips', () => {
  const start = () => {
    const m = make();
    m.sim.startChallenge('flip');
    return m;
  };

  it('is not solved by the plain bar, about any axis', () => {
    for (const axis of ['small', 'middle', 'large'] as const) {
      const { sim, passed } = start();
      sim.setThrow({ axis, speed: 8, off: 3 });
      run(sim, 4000);
      expect(passed).toEqual([]);
    }
  });

  it('a wing nut thrown about its middle axis solves it, once', () => {
    const { sim, passed } = start();
    expect(sim.status().met).toBe(false);
    build(sim);
    sim.setThrow({ axis: 'middle', speed: 7, off: 1 });
    expect(passed).toEqual([]);
    run(sim, 12000);
    expect(sim.flips).toBeGreaterThanOrEqual(2);
    expect(passed).toEqual(['flip']);
    sim.startChallenge('flip');
    build(sim);
    sim.setThrow({ axis: 'middle', speed: 7, off: 1 });
    run(sim, 12000);
    expect(passed).toEqual(['flip']);
  });

  it('a pivot, the motor, an own axis, too far beside, too slow or a push block it although it turns over', () => {
    const tries: [string, (s: BodySim) => void, RegExp][] = [
      ['pivot', (s) => { expect(s.setPivot([0, 0, 0]).ok).toBe(true); s.setGravity(0); s.reset(); }, /float/],
      ['motor', (s) => { s.setTorque(1e-5); }, /motor/],
      ['own axis', (s) => { s.setThrow({ axis: 'own', own: s.axis({ ...s.start, axis: 'middle' }), off: 1 }); }, /main axes/],
      ['4° beside', (s) => { s.setThrow({ off: 4 }); }, /beside/],
      ['1.9 rad/s', (s) => { s.setThrow({ speed: 1.9 }); }, /at least/],
      ['poked', (s) => { s.poke([2, 0, 0], [0, 0, 1], 1e-6); }, /press R/],
      ['changed on the way', (s) => { run(s, 100); s.add([0, 0, 1], 'wood'); s.remove([0, 0, 1]); }, /press R/],
    ];
    for (const [name, change, text] of tries) {
      const { sim, passed } = start();
      build(sim);
      sim.setThrow({ axis: 'middle', speed: 7, off: 1 });
      change(sim);
      run(sim, name === '1.9 rad/s' ? 40000 : 12000);
      expect(sim.flips, `${name}: it has to turn over for this to say anything`).toBeGreaterThanOrEqual(2);
      expect(sim.status().met, name).toBe(false);
      expect(sim.status().text, name).toMatch(text);
      expect(passed, name).toEqual([]);
    }
  });
});

describe('body: alike in every direction', () => {
  const ARMS: Vec3[] = [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const start = () => { const m = make(); m.sim.startChallenge('alike'); return m; };
  const star = (s: BodySim, stuff = 'lead'): void => { for (const at of ARMS) expect(s.add(at, stuff).ok).toBe(true); };

  it('is not solved as it opens; a star of lead solves it, once', () => {
    const { sim, passed } = start();
    sim.judge();
    expect([sim.status().met, passed]).toEqual([false, []]);
    star(sim);
    sim.judge();
    sim.judge();
    sim.step(1);
    expect(passed).toEqual(['alike']);
    sim.startChallenge('alike');
    star(sim);
    sim.judge();
    expect(passed).toEqual(['alike']);
  });

  it('a pivot, a bar that is not lead or gone, or a plain cube block it although the moments are equal', () => {
    const tries: [string, (s: BodySim) => void, RegExp][] = [
      ['pivot', (s) => { star(s); s.setPivot([0, 0, 0]); }, /float/],
      ['bar of another stuff', (s) => { star(s); s.setStuff([0, 0, 0], 'steel'); }, /lead has to stay/],
      ['plain cube', (s) => { for (const x of [0, -1, 1]) for (const y of [0, -1, 1]) for (const z of [0, -1, 1]) if (!LEAD_BAR.some((b) => b.at.join() === [x, y, z].join())) expect(s.add([x, y, z], 'lead').ok).toBe(true); }, /plain cube/],
    ];
    for (const [name, change, text] of tries) {
      const { sim, passed } = start();
      change(sim);
      sim.judge();
      const [a, , c] = sim.top.principal.values;
      expect((a - c) / a, name).toBeLessThan(0.01);
      expect(sim.status().text, name).toMatch(text);
      expect([sim.status().met, passed], name).toEqual([false, []]);
    }
  });

  it('unequal moments block it', () => {
    const { sim, passed } = start();
    star(sim, 'wood');
    sim.judge();
    expect([sim.status().met, passed]).toEqual([false, []]);
  });
});

describe('body: the motor switches itself off', () => {
  const small = (): BodySim => {
    const { sim } = make('wingnut');
    sim.deserialize({ ...sim.serialize(), bricks: [{ at: [0, 0, 0], stuff: 'steel' }], torque: 0.5, start: { ...sim.start, axis: 'own', own: [0, 1, 0], off: 0, speed: 3 } });
    return sim;
  };

  it('keeps its speed from then on, and the momentum is that of the time it worked', () => {
    const sim = small();
    expect(sim.motorOff()).toBe(false);
    run(sim, 3000);
    expect(sim.motorOff()).toBe(true);
    const w = norm(sim.omega());
    // one step adds torque·dt/I at most
    expect(w).toBeGreaterThan(MOTOR_SPEED);
    expect(w).toBeLessThan(MOTOR_SPEED + (0.5 * BODY_DT) / sim.top.principal.values[2] + 1e-9);
    expect(sim.momentumDrift()).toBeLessThan(sim.roundingLimit());
  });

  it('a run backwards undoes it, also after a save in between', () => {
    const sim = small();
    const [L, q] = [[...sim.state.L], [...sim.state.q]];
    run(sim, 3000);
    const other = small();
    expect(other.resume(sim.running())).toBe(true);
    run(other, 3000, -1);
    // rounding of 6000 steps, relative to the largest momentum on the way
    const size = MOTOR_SPEED * sim.top.principal.values[0];
    other.state.L.forEach((x, k) => expect(Math.abs(x - L[k]!)).toBeLessThan(size * other.roundingLimit()));
    other.state.q.forEach((x, k) => expect(Math.abs(x - q[k]!)).toBeLessThan(other.roundingLimit() * 3 * MOTOR_SPEED)); // a relative error of the momentum, times the angle turned in 3 s
  });

  it('slowing down a fast body it stays on', () => {
    const sim = small();
    sim.setThrow({ speed: 25 });
    run(sim, 1);
    expect(sim.poke([0.5, 0, 0], [0, 0, -1], 8).ok).toBe(true);
    const w = norm(sim.omega());
    expect(w).toBeGreaterThan(MOTOR_SPEED);
    sim.setTorque(-0.5);
    run(sim, 100);
    expect(sim.motorOff()).toBe(false);
    expect(norm(sim.omega())).toBeLessThan(w - 1);
  });
});
