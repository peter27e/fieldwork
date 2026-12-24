import { describe, expect, it } from 'vitest';
import { toWorld, type Region } from '../../src/physics/core/region';
import { distance, norm, sub, type Vec3 } from '../../src/physics/core/vec3';
import {
  BARE, FLAG, FLAG_NEAR, MAX_HILLS, MAX_LAUNCHES, SHAPE_ORDER, SURFACE_CHALLENGE_ORDER, SURFACE_CHALLENGES, SURFACE_DT, SURFACE_PRESET_ORDER, SURFACE_PRESETS,
} from '../../src/modes/tensors/sim/surfaceModel';
import { SURFACE_REGION, SurfaceSim } from '../../src/modes/tensors/sim/surfaceSim';

const make = (preset = 'hill', region: Region = SURFACE_REGION) => {
  const passed: string[] = [];
  const sim = new SurfaceSim(region, { passed: (id) => passed.push(id) });
  sim.loadPreset(preset);
  return { sim, passed };
};
const run = (sim: SurfaceSim, n: number, d: 1 | -1 = 1): void => { for (let i = 0; i < n; i++) sim.step(d); };
/** As a file holds it: JSON has no −0. */
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** Everything that moves. */
const moving = (sim: SurfaceSim) => json({
  rays: sim.rays.map((r) => ({ launch: r.launch, now: r.now, steps: r.steps, ended: r.ended, marks: r.marks })), progress: sim.progress(), turned: sim.turned(), step: sim.stepIndex,
});
const all = (sim: SurfaceSim) => {
  const r = sim.running();
  return { setup: json(sim.serialize()), run: json({ ...r, trail: Array.from(r.trail) }), moving: moving(sim) };
};

describe('surface: presets and challenges as setups', () => {
  it('every preset and challenge loads, its hills fit, its paths start', () => {
    expect(Object.keys(SURFACE_PRESETS).sort()).toEqual([...SURFACE_PRESET_ORDER].sort());
    expect(Object.keys(SURFACE_CHALLENGES).sort()).toEqual([...SURFACE_CHALLENGE_ORDER].sort());
    const sims = [...SURFACE_PRESET_ORDER.map((id) => make(id).sim), ...SURFACE_CHALLENGE_ORDER.map((id) => { const { sim } = make(); expect(sim.startChallenge(id)).toBe(true); return sim; })];
    for (const sim of sims) {
      const s = sim.serialize();
      const b = make('saddle').sim;
      // deserialize checks every hill against the shape
      expect(b.deserialize(json(s)).ok).toBe(true);
      expect(sim.rays.length).toBe(s.launches.reduce((n, l) => n + l.count, 0));
      expect(s.hills.length).toBeLessThanOrEqual(MAX_HILLS);
    }
    for (const id of SHAPE_ORDER) expect(make().sim.setShape(id).ok).toBe(true);
  });

  it.each(SURFACE_PRESET_ORDER)('a loaded save is the same setup: %s', (id) => {
      const { sim } = make(id);
      const b = make(id === 'hill' ? 'saddle' : 'hill').sim;
      b.deserialize(json(sim.serialize()));
      const [x, y] = [b.serialize(), sim.serialize()];
      // directions are written with 17 digits: anything above a few rounding units is a change of the setup
      y.launches.forEach((l, i) => l.dir.forEach((d, k) => expect(Math.abs(x.launches[i]!.dir[k]! - d), `${id} launch ${i} direction`).toBeLessThan(1e-14)));
      expect(distance(x.place, y.place)).toBeLessThan(1e-14);
  });
});

describe('surface: bad input', () => {
  it('is refused and changes nothing', () => {
    const { sim } = make('planet');
    run(sim, 111);
    const before = all(sim);
    const revision = sim.revision;
    const at = BARE.sphere!.fromCoords(0, 0);
    const refused = [
      sim.addHill([NaN, 0, 0], 0.3, 0.3), sim.addHill(at, NaN, 0.3), sim.addHill(at, 0.3, Infinity), sim.setHill(99, { height: 1 }), sim.setHill(0, { height: NaN }), sim.setHill(1.5, { height: 1 }),
      sim.removeHill(-1), sim.removeHill(99), sim.addLaunch(at, [NaN, 0, 0]), sim.addLaunch(at, at), sim.addLaunch([NaN, 0, 0], [0, 1, 0]), sim.addLaunch(at, [0, 1, 0], NaN),
      sim.addLaunch(at, [0, 1, 0], 1000), sim.setLaunch(9, {}), sim.setLaunch(0, { dir: [0, 0, 0] }), sim.setLaunch(0, { gap: NaN }), sim.removeLaunch(9), sim.setShape('cube'),
      sim.setLoop({ kind: 'circle', at: [NaN, 0, 0], radius: 1 }), sim.setLoop({ kind: 'circle', at, radius: NaN }), sim.setLoop({ kind: 'drawn', points: [at, at] }),
      sim.setLoop({ kind: 'drawn', points: [at, [NaN, 0, 0], [0, 2, 0]] }), sim.setLoop({ kind: 'square' } as never), sim.setAxis(0, [NaN, 0, 0]), sim.setAxis(1, [0, 0, 0]),
    ];
    refused.forEach((r, i) => expect(r.ok, `action ${i}`).toBe(false));
    expect(sim.loadPreset('nothing')).toBe(false);
    expect(sim.startChallenge('nothing')).toBe(false);
    expect(all(sim)).toEqual(before);
    expect(sim.revision).toBe(revision);
  });

  it('a place of no numbers is refused, on every shape', () => {
    for (const id of ['hill', 'saddle', 'sphere', 'ring']) {
      const { sim } = make(id);
      const before = [...sim.place];
      expect(sim.setPlace([NaN, 0, 0]).ok, id).toBe(false);
      expect(sim.place, id).toEqual(before);
    }
  });

  it('a drawn loop in which a point comes twice does not throw', () => {
    const { sim } = make('hill');
    const p: Vec3[] = [[0, 0, 0], [0, 0, 0], [1, 0, 0], [0, 0, 1]];
    expect(() => sim.setLoop({ kind: 'drawn', points: p })).not.toThrow();
  });

  it('a damaged save with such a loop is refused or loaded, but never half', () => {
    const { sim } = make('hill');
    const loop = { kind: 'drawn', points: [[2, 0, 0], [2, 0, 0], [0, 2, 0]] };
    const bad = { ...sim.serialize(), shape: 'sphere', hills: [], launches: [], loop };
    expect(() => sim.deserialize(bad)).not.toThrow();
  });

  it('looking or walking by no number changes nothing', () => {
    const { sim } = make('sphere');
    sim.enter();
    const me = structuredClone(sim.me);
    sim.go(NaN, 0, 0.1);
    expect(sim.me).toEqual(me);
    sim.lookBy(NaN, 0);
    expect(sim.me).toEqual(me);
  });

  it('choosing the shape it already has leaves everything on it', () => {
    const { sim } = make('hill');
    const before = all(sim);
    expect(sim.setShape(sim.shapeId).ok).toBe(true);
    expect(all(sim)).toEqual(before);
  });

  it('keeps the limits of hills and paths', () => {
    const { sim } = make('hill');
    for (let i = 0; i < MAX_HILLS - 1; i++) expect(sim.addHill([-2.5 + (i % 6), 0, -2 + Math.floor(i / 6)], 0.1, 0.3).ok).toBe(true);
    expect(sim.addHill([0, 0, 0], 0.1, 0.3).ok).toBe(false);
    for (let i = 1; i < MAX_LAUNCHES; i++) expect(sim.addLaunch([0, 0, i * 0.2], [1, 0, 0]).ok).toBe(true);
    expect(sim.addLaunch([0, 0, 0], [1, 0, 0]).ok).toBe(false);
  });

  it('a dent through the middle of a closed shape is refused', () => {
    const { sim } = make('ring');
    const before = json(sim.serialize());
    expect(sim.addHill(BARE.torus!.fromCoords(0, 0), -1.2, 0.8).ok).toBe(false);
    expect(json(sim.serialize())).toEqual(before);
  });

  it('damaged saves and damaged runs are refused and change nothing', () => {
    const { sim } = make('planet');
    run(sim, 57);
    sim.enter();
    const good = sim.serialize();
    const before = all(sim);
    const [h, l] = [good.hills[0]!, good.launches[0]!];
    const saves: unknown[] = [
      null, 1, 'x', {}, { ...good, v: 2 }, { ...good, shape: 'cube' }, { ...good, hills: null }, { ...good, hills: [null] }, { ...good, hills: [{ ...h, height: 'x' }] },
      { ...good, hills: Array.from({ length: MAX_HILLS + 1 }, () => h) }, { ...good, hills: [h, h, h, h, h] }, { ...good, launches: null }, { ...good, launches: [null] }, { ...good, launches: [{ ...l, dir: [0, 0, 0] }] },
      { ...good, launches: Array.from({ length: MAX_LAUNCHES + 1 }, () => l) }, { ...good, launches: Array.from({ length: 4 }, () => ({ ...l, count: 15 })) }, { ...good, loop: { kind: 'x' } }, { ...good, loop: 7 },
      { ...good, place: [NaN, 0, 0] }, { ...good, J: [1, 0, 0] }, { ...good, J: [1, 1, 1, 1] },
    ];
    for (const [i, bad] of saves.entries()) expect(sim.deserialize(bad).ok, `save ${i}`).toBe(false);
    const r = sim.running();
    const me = r.me!;
    const runs: unknown[] = [
      null, {}, { ...r, stepIndex: 1.5 }, { ...r, born: [] }, { ...r, born: [0.5] }, { ...r, loopBorn: NaN }, { ...r, trail: [0, 0, 0] }, { ...r, trail: new Float64Array(4) }, { ...r, trail: new Float64Array([NaN, 0, 0]) },
      { ...r, me: { ...me, b: [9, 9, 9] } }, { ...r, me: { ...me, look: [2, 0, 0] } }, { ...r, me: { ...me, pitch: NaN } }, { ...r, me: {} },
    ];
    for (const [i, bad] of runs.entries()) expect(sim.resume(bad), `run ${i}`).toBe(false);
    expect(all(sim)).toEqual(before);
  });

  it('a shape of a name that every object has (constructor) is refused without a throw', () => {
    const { sim } = make('hill');
    const good = sim.serialize();
    expect(() => expect(sim.deserialize({ ...good, shape: 'constructor', hills: [], launches: [] }).ok).toBe(false)).not.toThrow();
    expect(sim.serialize()).toEqual(good);
  });
});

describe('surface: time', () => {
  it('n steps forwards and k back are n − k steps, exactly, over the edge and back', () => {
    for (const id of SURFACE_PRESET_ORDER) {
      for (const [n, k] of [[700, 333], [700, 480], [50, 20], [50, 120]] as const) {
        const a = make(id).sim;
        const b = make(id).sim;
        run(a, n);
        const got = a.stepIndex; // fewer than n where all paths have left the ground before
        run(a, k, -1);
        run(b, Math.max(0, got - k));
        expect(moving(a), `${id} ${n} − ${k}`).toEqual(moving(b));
      }
    }
  });

  it('the clock stands once nothing moves any more, so that a step back moves something at once', () => {
    for (const id of SURFACE_PRESET_ORDER) {
      const { sim } = make(id);
      run(sim, 5000);
      const end = moving(sim);
      expect(sim.stepIndex, id).toBeLessThanOrEqual(4001); // paths are at most 40 m = 4000 steps long, and find out with one more
      run(sim, 10);
      expect(moving(sim), id).toEqual(end);
      run(sim, 2, -1);
      const { step: _, ...now } = moving(sim);
      const { step: __, ...then } = end;
      expect(now, id).not.toEqual(then);
      run(sim, 2);
      expect(moving(sim), id).toEqual(end);
    }
  });

  it('there is no time before 0, and what was sent later than now starts with the next step forwards', () => {
    const { sim } = make('hill');
    run(sim, 100);
    expect(sim.addLaunch([0, 0, 1], [1, 0, 0]).ok).toBe(true);
    run(sim, 300, -1);
    expect(sim.stepIndex).toBe(0);
    expect(sim.pathLength()).toBe(0);
    run(sim, 10);
    expect(sim.rays.map((r) => r.steps)).toEqual(sim.rays.map(() => 10));
  });

  it('the clock starts at 0 with a path or a loop that is alone on the ground', () => {
    const { sim } = make('hill');
    run(sim, 100);
    while (sim.launches.length > 0) sim.removeLaunch(0);
    sim.addLaunch([0, 0, 1], [1, 0, 0]);
    expect(sim.stepIndex).toBe(0);
    run(sim, 30);
    sim.setLaunch(0, { dir: [0, 0, 1] });
    expect([sim.stepIndex, sim.pathLength()]).toEqual([0, 0]);
    run(sim, 30);
    sim.addLaunch([0, 0, 1], [1, 0, 0]);
    expect(sim.stepIndex).toBe(30); // the older one goes on
    sim.setLaunch(1, { dir: [0, 0, 1] });
    expect(sim.rays.map((r) => r.steps)).toEqual([30, 0]);
  });
});

describe('surface: conserved quantities', () => {
  it('every preset keeps the speed and the carried arrow over the full length; ∬K dA is 4π or 0', () => {
    for (const id of SURFACE_PRESET_ORDER) {
      const { sim } = make(id);
      run(sim, 1500);
      // RK4 with the step h = 0.01 over features of length ℓ: (h/ℓ)⁴ per length ℓ, over 15 units of path; and never above the warning limit of the diagnostics
      const l = sim.surface.finest();
      expect(sim.pathError(), id).toBeLessThan(Math.min(1e-6, (SURFACE_DT / l) ** 4 * (15 / l)));
      const total = sim.total();
      // cells good to 1e-10 each, at most a few thousand of them
      if (total !== null) expect(Math.abs(total - (sim.shapeId === 'sphere' ? 4 * Math.PI : 0)), id).toBeLessThan(1e-6);
    }
  });

  // the hardest ground the sim allows: narrow, steep, and hills on top of each other
  const HARD: [string, string, [number, number, number, number][]][] = [
    ['the steepest hill', 'plane', [[0, 0, 0.8, 0.2]]],
    ['two on top of each other', 'plane', [[0, 0, 0.8, 0.2], [0.05, 0, 0.8, 0.2]]],
    ['a hill next to a dent', 'plane', [[0, 0, 0.8, 0.2], [0.25, 0, -0.8, 0.2]]],
    ['a needle on a wide hill', 'plane', [[0, 0, 1.2, 0.8], [0.3, 0, 0.55, 0.2]]],
    ['a dent in the ball', 'sphere', [[0.4, 0.2, -0.8, 0.2]]],
    ['a dent in the ring', 'torus', [[0.4, 0.2, -0.6, 0.2]]],
    ['on the saddle', 'saddle', [[0.4, 0.2, 0.8, 0.2]]],
  ];
  it.each(HARD)('narrow and steep ground keeps to the limits shown on screen: %s', (_, shape, hills) => {
    const { sim } = make();
    expect(sim.setShape(shape === 'plane' ? 'saddle' : 'plane').ok).toBe(true); // another shape starts bare
    expect(sim.setShape(shape).ok).toBe(true);
    const bare = BARE[shape]!;
    for (const [u, v, height, width] of hills) expect(sim.addHill(bare.fromCoords(u, v), height, width).ok).toBe(true);
    // a row of paths across the hills, a little beside their middle: straight over a top nothing would bend sideways
    const [u, v] = [hills[0]![0], hills[0]![1]];
    const from = bare.fromCoords(u - 0.6, v + 0.013);
    expect(sim.addLaunch(from, sub(bare.fromCoords(u, v + 0.013), from), 13, 0.03).ok).toBe(true);
    run(sim, 400);
    expect(sim.pathLength()).toBeCloseTo(4, 9);
    // the warning limits of the diagnostics (surfaceScene.ts): a legal setup must not raise them
    expect(sim.pathError()).toBeLessThan(1e-6);
    expect(sim.removeLaunch(0).ok).toBe(true);
    for (const radius of [0.12, 0.3, 0.6]) {
      expect(sim.setLoop({ kind: 'circle', at: bare.fromCoords(u, v + 0.1), radius }).ok).toBe(true);
      const off = sim.enclosed()! - sim.turned()!;
      expect(Math.abs(off - 2 * Math.PI * Math.round(off / (2 * Math.PI))), `radius ${radius}`).toBeLessThan(1e-5);
    }
    const total = sim.total();
    if (total !== null) expect(Math.abs(total - (shape === 'sphere' ? 4 * Math.PI : 0))).toBeLessThan(1e-6);
  });

  it('the arrow comes back turned by ∬K dA', () => {
    const { sim } = make('sphere');
    // carry(): RK4 with steps of 0.02 on radius 2, rounding and truncation far below 1e-7
    expect(Math.abs(sim.turned()! - sim.enclosed()!)).toBeLessThan(1e-7);
  });
});

describe('surface: the player’s axes', () => {
  it('components change; the arrow, its length, K and the ground stay', () => {
    for (const id of ['hill', 'planet', 'ring']) {
      const { sim } = make(id);
      const [a, K, J0] = [sim.arrow(), sim.metric().K, [...sim.J]];
      const [p] = sim.myAxes();
      expect(sim.setAxis(0, [p[0] * 2, p[1] * 2, p[2] * 2]).ok).toBe(true);
      const c = sim.arrow();
      expect(sim.J).not.toEqual(J0);
      expect(Math.abs(c.components[0] - a.components[0] / 2)).toBeLessThan(1e-12);
      sim.mainAxes();
      const m = sim.metric();
      // main axes are of length 1 and at right angles: 2 × 2 solves with numbers near 1
      expect(Math.abs(m.g[0] - 1) + Math.abs(m.g[1]) + Math.abs(m.g[2] - 1), id).toBeLessThan(1e-12);
      const d = sim.arrow();
      expect(d.w).toEqual(a.w);
      // the length from components and metric: rounding of two 2 × 2 solves
      for (const x of [a, c, d]) expect(x.length).toBeCloseTo(0.6, 12);
      expect(m.K).toBe(K);
    }
  });
});

describe('surface: saves', () => {
  it.each(SURFACE_PRESET_ORDER)('continue exactly (paths of different ages, a loop under way, on foot): %s', (id) => {
      const { sim } = make(id);
      run(sim, 90);
      const at = sim.launches[0]?.at ?? sim.place;
      sim.setLoop({ kind: 'circle', at: sim.place, radius: 0.5 });
      run(sim, 60);
      expect(sim.addLaunch(at, sim.directionAt(at, 70), 2, 0.1).ok).toBe(true);
      sim.enter();
      sim.go(1, 0.3, 0.5);
      sim.lookBy(0.4, 0.2);
      run(sim, 75);
      const b = make(id === 'hill' ? 'saddle' : 'hill').sim;
      const [setup, running] = [json(sim.serialize()), structuredClone(sim.running())];
      expect(b.deserialize(setup).ok, id).toBe(true);
      expect(b.resume(running), id).toBe(true);
      for (const s of [sim, b]) {
        run(s, 140);
        s.go(1, -0.2, 0.3);
        run(s, 20, -1);
      }
      const [x, y] = [all(b), all(sim)];
      expect(x.moving, id).toEqual(y.moving);
      expect(x.run, id).toEqual(y.run);
  });

  it('a run saved while a hill is dragged resumes with the properly drawn paths', () => {
    const { sim } = make('hill');
    run(sim, 300);
    sim.setHill(0, { height: 0.5 }, true);
    run(sim, 10);
    const running = structuredClone(sim.running()); // settles
    const b = make('hill').sim;
    b.deserialize(sim.serialize());
    b.resume(running);
    const fresh = make('hill').sim;
    fresh.setHill(0, { height: 0.5 });
    run(fresh, 310);
    expect(moving(b)).toEqual(moving(fresh));
    expect(moving(sim)).toEqual(moving(fresh));
  });

  it('a run with the walker at the edge can be saved and resumed', () => {
    const { sim } = make('hill');
    sim.enter([2.5, 0, 0]);
    expect(sim.go(1, 0, 3)).toBe(false);
    expect(sim.resume(structuredClone(sim.running()))).toBe(true);
  });

  it('standing up beyond the edge does not make a run that cannot be resumed', () => {
    const { sim } = make('hill');
    sim.enter([9, 0, 0]);
    expect(sim.resume(structuredClone(sim.running()))).toBe(true);
  });

  it('walking up to the edge counts as a change', () => {
    const { sim } = make('hill');
    sim.enter([2.9, 0, 0]);
    const [revision, b] = [sim.revision, [...sim.me!.b]];
    expect(sim.go(1, 0, 1)).toBe(false);
    expect(sim.me!.b).not.toEqual(b);
    expect(sim.revision).toBeGreaterThan(revision);
  });

  it.each(SURFACE_PRESET_ORDER)('Undo of a moved place leaves the paths where they are: %s', (id) => {
      const { sim } = make(id);
      const setup = sim.serialize();
      run(sim, 200);
      const before = moving(sim);
      sim.setPlace(sim.bare.fromCoords(0.3, 0.2));
      expect(sim.deserialize(setup).ok).toBe(true);
      expect(moving(sim).rays.map((r) => r.steps), id).toEqual(before.rays.map((r) => r.steps));
  });

  it('Undo of an added path leaves the older ones; Undo of a sculpted hill redraws them as far as they were', () => {
    const { sim } = make('hill');
    run(sim, 100);
    const setup = sim.serialize();
    const before = moving(sim);
    sim.addLaunch([0, 0, 2], [1, 0, 0]);
    sim.setHill(0, { height: 0.3 });
    sim.deserialize(setup);
    expect(moving(sim).rays).toEqual(before.rays);
  });
});

describe('surface: queries for a host', () => {
  it('the ground in a moved and scaled region', () => {
    const region: Region = { center: [10, -2, 5], halfSize: 4.5, worldPerUnit: 2.5 };
    const { sim } = make('sphere', region);
    const p: Vec3 = [1.2, 1.6, 0];
    const g = sim.groundAtWorld(toWorld(region, [p[0] * 2, p[1] * 2, p[2] * 2]))!;
    // a sphere of radius 2 scaled by 2.5: rounding of numbers of size 10
    expect(norm(sub(g.point, toWorld(region, p)))).toBeLessThan(1e-12);
    expect(distance(g.normal, [0.6, 0.8, 0])).toBeLessThan(1e-12);
    expect(g.K).toBeCloseTo(1 / 25, 12);
    expect(make('hill', region).sim.groundAtWorld(toWorld(region, [3.5, 0, 0]))).toBeNull();
  });

  it('two sims in two regions do not influence each other', () => {
    const a = make('hill', { center: [-40, 0, 0], halfSize: 4.5, worldPerUnit: 1 }).sim;
    const b = make('hill', { center: [40, 0, 0], halfSize: 4.5, worldPerUnit: 2 }).sim;
    const before = all(a);
    const ga = a.groundAtWorld([-40, 1, 0]);
    b.setHill(0, { height: -0.5 });
    b.addLaunch([0, 0, 2], [1, 0, 0]);
    run(b, 200);
    expect(all(a)).toEqual(before);
    expect(a.groundAtWorld([-40, 1, 0])).toEqual(ga);
    expect(SURFACE_PRESETS.hill!.hills[0]!.height).toBe(0.9);
  });
});

describe('surface: a quarter turn', () => {
  /** A cap of the sphere of radius 2 with the half angle θ turns the arrow by 2π(1 − cos θ): π/2 at cos θ = 3/4. */
  const radius = 2 * Math.acos(0.75);
  const start = () => { const m = make(); m.sim.startChallenge('quarter'); return m; };
  const at = SURFACE_CHALLENGES.quarter!.loop!;
  const circle = (r: number) => ({ kind: 'circle' as const, at: at.kind === 'circle' ? at.at : ([0, 2, 0] as Vec3), radius: r });
  const round = (s: SurfaceSim): void => { for (let i = 0; i < 2000 && s.progress() < 1; i++) s.step(1); };

  it('is not solved as it opens; the right circle solves it once the arrow is round, once', () => {
    const { sim, passed } = start();
    round(sim);
    expect([sim.status().met, passed]).toEqual([false, []]);
    expect(sim.setLoop(circle(radius)).ok).toBe(true);
    run(sim, 100);
    expect(sim.status()).toEqual({ met: false, text: 'The arrow is on its way' });
    expect(passed).toEqual([]);
    round(sim);
    expect(passed).toEqual(['quarter']);
    run(sim, 50);
    sim.startChallenge('quarter');
    sim.setLoop(circle(radius));
    round(sim);
    expect(passed).toEqual(['quarter']);
  });

  it('a circle that turns by 88° or 92°, or no loop, does not solve it', () => {
    for (const degrees of [88, 92]) {
      const { sim, passed } = start();
      sim.setLoop(circle(2 * Math.acos(1 - degrees / 360)));
      round(sim);
      expect([sim.status().met, passed], `${degrees}`).toEqual([false, []]);
    }
    const { sim, passed } = start();
    sim.setLoop(null);
    round(sim);
    expect([sim.status().text, passed]).toEqual(['Draw a loop', []]);
  });
});

describe('surface: straight to the flag', () => {
  const start = () => { const m = make(); m.sim.startChallenge('flag'); return m; };
  const fly = (s: SurfaceSim): void => { for (let i = 0; i < 900 && !s.rays.every((r) => r.ended); i++) s.step(1); };

  it('is not solved as it opens, and aiming straight at the flag misses', () => {
    const opened = start();
    fly(opened.sim);
    expect([opened.sim.status().met, opened.passed]).toEqual([false, []]);
    const { sim, passed } = start();
    const from = sim.launches[0]!.at;
    expect(sim.setLaunch(0, { dir: sub(FLAG, from) }).ok).toBe(true);
    fly(sim);
    expect([sim.status().met, passed]).toEqual([false, []]);
  });

  it('some direction hits; the event comes once', () => {
    const { sim, passed } = start();
    let hit: number | null = null;
    for (let degrees = -60; degrees <= 80 && hit === null; degrees += 0.5) {
      sim.setLaunch(0, { dir: sim.directionAt(sim.launches[0]!.at, degrees) });
      fly(sim);
      if (passed.length > 0) hit = degrees;
    }
    expect(hit).not.toBeNull();
    expect(passed).toEqual(['flag']);
    const dir = sim.launches[0]!.dir;
    sim.startChallenge('flag');
    sim.setLaunch(0, { dir });
    fly(sim);
    expect(sim.status().met).toBe(true);
    expect(passed).toEqual(['flag']);
  });

  it('only the direction is the player’s: ground, start, number of paths and shape stay', () => {
    const { sim } = start();
    const before = json(sim.serialize());
    const at = sim.launches[0]!.at;
    for (const r of [sim.addHill([0, 0, 0], 0.2, 0.3), sim.setHill(0, { height: 0 }), sim.removeHill(0), sim.removeLaunch(0), sim.setShape('sphere')]) expect(r.ok).toBe(false);
    sim.setLaunch(0, { at: FLAG, count: 9, gap: 0.4 });
    sim.addLaunch(FLAG, sim.launches[0]!.dir, 5);
    expect(sim.launches.length).toBe(1);
    expect(sim.launches[0]!.count).toBe(1);
    expect(distance(sim.launches[0]!.at, at)).toBe(0);
    expect(json(sim.serialize()).hills).toEqual(before.hills);
    expect(FLAG_NEAR).toBeLessThan(distance(at, FLAG));
  });
});

describe('surface: found in review', () => {
  it('the coordinates never stand at a pole of the sphere, where they break down', () => {
    const { sim } = make('sphere');
    expect(sim.setPlace([0, 2, 0]).ok).toBe(true);
    sim.mainAxes();
    // ∂X/∂u has the length R·cos(latitude) ≥ 2·sin(0.06) = 0.12, so an axis of length 1 is at most 8.4 steps of u
    expect(Math.max(...sim.J.map(Math.abs))).toBeLessThan(9);
    expect(make('hill').sim.deserialize({ ...sim.serialize(), place: [0, -2, 0] }).ok).toBe(true);
  });

  it('the flag stays a challenge only with its own hills and its own start', () => {
    const { sim } = make();
    sim.startChallenge('flag');
    const s = json(sim.serialize());
    const load = (x: unknown): string | null => { const b = make('saddle').sim; expect(b.deserialize(x).ok).toBe(true); return b.challenge; };
    expect(load(s)).toBe('flag');
    expect(load({ ...s, launches: [{ ...s.launches[0]!, dir: [0, 0, 1] }] })).toBe('flag');
    expect(load({ ...s, hills: [] })).toBeNull();
    expect(load({ ...s, launches: [{ ...s.launches[0]!, at: [2, 0, -0.5] }] })).toBeNull();
    expect(load({ ...s, challenge: 'constructor' })).toBeNull();
  });

  it('a quarter turn: on sculpted ground the arrow has to go round again', () => {
    const { sim, passed } = make();
    sim.startChallenge('quarter');
    run(sim, 2000);
    expect(sim.progress()).toBe(1);
    sim.addHill([0, 2, 0], 0.2, 0.4);
    expect(sim.progress()).toBe(0);
    expect(passed).toEqual([]);
  });

  it('an unknown length of time is walked only up to the limit', () => {
    const { sim } = make('sphere');
    sim.enter();
    const t = performance.now();
    expect(sim.go(1, 0, 1e9)).toBe(true);
    expect(performance.now() - t).toBeLessThan(2000); // 60 s on foot are 2400 steps of some microseconds
  });
});
