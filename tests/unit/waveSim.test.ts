import { describe, expect, it } from 'vitest';
import { CpuWave } from '../../src/physics/quantum/backend';
import { findFringes } from '../../src/modes/quantum/sim/fringes';
import { lowestPass, Potential, shapesFrom, type Shape, type Stroke } from '../../src/modes/quantum/sim/shapes';
import { CELL, SHEET, WAVE_CHALLENGES, WAVE_PRESETS, eV } from '../../src/modes/quantum/sim/waveModel';
import { WAVE_REGION, WaveSim, type WaveRun } from '../../src/modes/quantum/sim/waveSim';
import { mulberry32 } from '../physics/helpers';

/** A coarse sheet (0.375 nm per cell, k up to 8.4 /nm) and a longer step than the app's: enough for what is tested here. */
const make = (n = 128, dt = 1 / 64, seed = 1): WaveSim => new WaveSim(new CpuWave(n, SHEET, dt), WAVE_REGION, seed);
const run = (s: WaveSim, time: number): void => {
  for (let i = Math.round(time / s.dt); i > 0; i--) s.step(1);
};
const psiOf = async (s: WaveSim): Promise<ArrayLike<number>> => (await s.running()).psi;
const FREE: Shape[] = [];

describe('wave lab: running', () => {
  it('starts with one electron and keeps count of it: on the sheet plus absorbed', async () => {
    const s = make();
    expect(s.loadPreset('free')).toBe(true);
    run(s, 12);
    const r = await s.readNow();
    expect(s.time()).toBe(12);
    expect(r.lost).toBeGreaterThan(0.5);
    // float64: every one of the 768 steps rounds by a few ε
    expect(Math.abs(r.norm + r.lost - 1)).toBeLessThan(768 * 20 * 2 ** -53);
  });

  it('runs backwards only without the absorbing edge, and then retraces its way', async () => {
    const s = make();
    s.loadPreset('free');
    expect(s.reversible).toBe(false);
    expect(s.step(-1)).toBe(false);
    s.setEdge(false);
    const start = await psiOf(s);
    run(s, 2);
    for (let i = 0; i < 128; i++) expect(s.step(-1)).toBe(true);
    const back = await psiOf(s);
    expect(s.stepIndex).toBe(0);
    // unitary steps: the error of 256 steps adds up to at most a few hundred ε
    for (let j = 0; j < start.length; j += 97) expect(Math.abs(back[j]! - start[j]!)).toBeLessThan(1e-12);
  });

  it('answers do not depend on when the steps are handed over', async () => {
    const [a, b] = [make(64), make(64)];
    run(a, 1);
    for (let i = 0; i < 64; i++) {
      b.step(1);
      if (i % 7 === 0) b.flush();
    }
    expect(await psiOf(b)).toEqual(await psiOf(a));
  });
});

describe('wave lab: painting', () => {
  it('a stroke painted while drawing equals the one rebuilt from the setup, exactly', () => {
    const rnd = mulberry32(4);
    const live = new Potential(128, SHEET);
    const shapes: Shape[] = [{ kind: 'rect', x0: -3, y0: -9, x1: 1.5, y1: 9, value: 20 }, { kind: 'bowl', x: 5, y: 2, radius: 6, depth: 30 }];
    for (const s of shapes) live.add(s);
    for (const value of [40, 0, -25]) {
      const s: Stroke = { kind: 'stroke', points: [10 * rnd() - 5, 10 * rnd() - 5], radius: 1.1, value };
      live.begin();
      live.extend(s, 0);
      for (let i = 2; i < 24; i += 2) {
        s.points.push(s.points[i - 2]! + 3 * rnd() - 1.5, s.points[i - 1]! + 3 * rnd() - 1.5);
        live.extend(s, i);
      }
      shapes.push(s);
    }
    const whole = new Potential(128, SHEET);
    whole.rebuild(shapes);
    expect(whole.V).toEqual(live.V);
  });

  it('a wall on the grid of the app is exactly as many cells wide as it says', () => {
    const p = new Potential(512, SHEET);
    p.rebuild(WAVE_PRESETS.tunnel!.shapes);
    const row = Array.from(p.V.subarray(256 * 512, 257 * 512));
    expect(row.filter((v) => v > 0)).toHaveLength(3);
    expect(row.findIndex((v) => v > 0)).toBe(256);
  });

  it('Undo of a wall takes the wall back and lets the wave run on; other packets start anew', async () => {
    const [s, plain] = [make(64), make(64)];
    for (const x of [s, plain]) {
      x.loadPreset('free');
      run(x, 1);
    }
    const before = s.serialize();
    s.beginStroke(8, 0, 1, eV(5));
    s.continueStroke(8, 3);
    s.endStroke();
    expect(s.potential.V.some((v) => v > 0)).toBe(true);
    expect(s.deserialize(before)).toEqual({ ok: true });
    expect(s.stepIndex).toBe(64);
    expect(s.potential.V.every((v) => v === 0)).toBe(true);
    run(s, 1);
    run(plain, 1);
    expect(await psiOf(s)).toEqual(await psiOf(plain));
    s.deserialize({ ...before, packets: [{ ...before.packets[0]!, kx: 1 }] });
    expect(s.stepIndex).toBe(0);
    run(s, 1);
    s.deserialize(s.serialize(), true);
    expect(s.stepIndex).toBe(0);
  });

  it('finds the lowest pass: a gap, a closed ring, and the lower of two walls', () => {
    const p = new Potential(64, 64);
    const pass = (shapes: Shape[]): number => {
      p.rebuild(shapes);
      return lowestPass(p.V, 64, 32 * 64 + 10, 50);
    };
    const wall = (x: number, value: number): Shape => ({ kind: 'rect', x0: x, y0: -32, x1: x + 2, y1: 32, value });
    expect(pass([])).toBe(0);
    expect(pass([wall(0, 7)])).toBe(7);
    expect(pass([wall(0, 7), wall(5, 3)])).toBe(7);
    expect(pass([wall(0, 7), { kind: 'rect', x0: 0, y0: 20, x1: 2, y1: 22, value: 2 }])).toBe(2);
    expect(pass([wall(0, 7), { kind: 'rect', x0: 0, y0: 20, x1: 2, y1: 22, value: 0 }])).toBe(0);
  });
});

describe('wave lab: measuring', () => {
  it('finds the electron, collapses the wave there, and finds it there again', async () => {
    const s = make();
    s.loadPreset('free');
    run(s, 4);
    const before = await s.readNow();
    const hit = (await s.measure())!;
    expect(hit.edge).toBe(false);
    expect(s.measured).toBe(true);
    const r = await s.readNow();
    expect(Math.abs(r.norm - 1)).toBeLessThan(1e-12);
    // before, the wave was spread over nanometres: σ(4) = 0.9·√(1 + (4/1.62)²) = 2.4; now a third of that around the hit
    expect(before.peak).toBeLessThan(r.peak);
    for (let i = 0; i < 20; i++) {
      const again = (await s.measure())!;
      // spread of the collapsed wave (< 0.6) and detector error (0.6) in x and y: five standard deviations of 0.85
      expect(Math.hypot(again.x - hit.x, again.y - hit.y)).toBeLessThan(5 * 0.85 * (1 + Math.sqrt(i)));
    }
    expect((await s.repeat(10)).ok).toBe(false);
    s.reset();
    expect(s.hits).toHaveLength(21);
    expect((await s.repeat(10)).ok).toBe(true);
  });

  it('stands still until the measurement is worked out', async () => {
    const s = make(64);
    const m = s.measure();
    expect(s.step(1)).toBe(false);
    await m;
    expect(s.step(1)).toBe(true);
  });

  it('repeating leaves the wave alone and draws from |ψ|²', async () => {
    const s = make();
    s.loadPreset('free');
    run(s, 4);
    const before = await psiOf(s);
    const r = await s.readNow();
    await s.repeat(4000);
    expect(await psiOf(s)).toEqual(before);
    const mean = s.hits.reduce((a, h) => a + h.x, 0) / s.hits.length;
    // σ(4) = 2.4 nm and the detector's 0.6: five standard errors of the mean
    expect(Math.abs(mean - r.x / r.norm)).toBeLessThan(5 * Math.sqrt((2.4 ** 2 + 0.6 ** 2) / 4000) + 0.01);
  });

  it('an electron that the edge has absorbed is found there, and stays there', async () => {
    const s = make(64);
    s.launch([{ x: 12, y: 0, sigma: 1.5, kx: 3, ky: 0 }]);
    s.setShapes(FREE);
    run(s, 8);
    // almost all of it: the slowest part of this packet (k < 2) is partly thrown back by the edge
    expect((await s.readNow()).lost).toBeGreaterThan(0.95);
    const hit = (await s.measure())!;
    expect(hit.edge).toBe(true);
    expect(hit.x).toBeGreaterThan(17);
    const r = await s.readNow();
    expect([r.norm, r.lost]).toEqual([0, 1]);
    expect((await s.measure())!.edge).toBe(true);
  });

  it('other walls or packets make another experiment: its hits start from zero', async () => {
    const s = make(64);
    await s.repeat(50);
    expect(s.hits).toHaveLength(50);
    s.reset();
    expect(s.hits).toHaveLength(50);
    s.setEdge(false);
    expect(s.hits).toHaveLength(0);
  });
});

describe('wave lab: saves', () => {
  it('continues exactly, future measurements included', async () => {
    const a = make(64, 1 / 64, 7);
    a.beginStroke(-2, 0, 1, eV(3));
    a.endStroke();
    run(a, 2);
    await a.repeat(30);
    const setup = JSON.parse(JSON.stringify(a.serialize())) as unknown;
    const saved = a.running();
    run(a, 0.5); // the save holds the moment of the call
    const state: WaveRun = structuredClone(await saved);
    const b = make(64, 1 / 64, 99);
    expect(b.deserialize(setup).ok).toBe(true);
    expect(b.resume(state)).toBe(true);
    expect(b.stepIndex).toBe(128);
    run(b, 0.5);
    for (const s of [a, b]) {
      await s.measure();
      run(s, 1);
    }
    expect(b.hits).toEqual(a.hits);
    expect(await psiOf(b)).toEqual(await psiOf(a));
  });

  it('refuses damaged input and changes nothing then', async () => {
    const s = make(64);
    run(s, 1);
    const setup = s.serialize();
    const state = await s.running();
    for (const bad of [null, 3, {}, { ...setup, v: 2 }, { ...setup, packets: [{ x: 0 }] }, { ...setup, shapes: [{ kind: 'stroke', points: [1], radius: 1, value: 1 }] }, { ...setup, shapes: [{ kind: 'rect', x0: 0, y0: 0, x1: 1, y1: 1, value: 1e9 }] }]) {
      expect(s.deserialize(bad).ok).toBe(false);
    }
    const nan = state.psi.slice();
    nan[5] = NaN;
    for (const bad of [null, {}, { ...state, psi: nan }, { ...state, psi: state.psi.slice(2) }, { ...state, hits: new Float64Array(2) }, { ...state, random: -1 }, { ...state, stepIndex: 0.5 }]) {
      expect(s.resume(bad)).toBe(false);
    }
    expect(s.serialize()).toEqual(setup);
    expect(await s.running()).toEqual(state);
    expect(shapesFrom('x')).toBeNull();
  });

  it('two sims side by side do not know of each other', async () => {
    const [a, b, alone] = [make(64), make(64), make(64)];
    b.launch([{ x: 3, y: 3, sigma: 1, kx: 0, ky: 2 }]);
    for (let i = 0; i < 64; i++) {
      a.step(1);
      b.step(1);
    }
    run(alone, 1);
    expect(await psiOf(a)).toEqual(await psiOf(alone));
  });
});

// the solver in float64 on the CPU: 2 s a test when the computer is idle, several times that when browser tests run beside it
describe('wave lab: challenges', { timeout: 30_000 }, () => {
  const thin = (value: number, width: number): Shape => ({ kind: 'rect', x0: 0, y0: -SHEET / 2, x1: width, y1: SHEET / 2, value });
  const play = async (id: string, change: (s: WaveSim) => void, time: number, n = 128): Promise<WaveSim> => {
    const s = make(n);
    expect(s.startChallenge(id)).toBe(true);
    change(s);
    run(s, time);
    await s.readNow();
    return s;
  };

  it('tunnel: not as it opens; with a thinner wall and a faster, longer packet', async () => {
    const opening = await play('tunnel', () => {}, 6);
    expect(opening.passed.size).toBe(0);
    // T = 0.41 for E = 0.8·V₀ and 0.375 nm; two cells of the finer grid, so the wave sees nearly that
    const solved = await play('tunnel', (s) => {
      s.setShapes([thin(eV(1), 0.375)]);
      s.launch([{ x: -9, y: 0, sigma: 3, kx: 4.58, ky: 0 }]);
    }, 4.5, 256);
    expect(solved.status().text).toContain('Tunnelled');
    expect([...solved.passed]).toEqual(['tunnel']);
  });

  it('tunnel: climbing over, a hole, a push from a moving wall or a head start do not count', async () => {
    const over = await play('tunnel', (s) => s.launch([{ x: -9, y: 0, sigma: 3, kx: 7, ky: 0 }]), 4);
    const hole = await play('tunnel', (s) => s.setShapes([thin(eV(1), 0.75), { kind: 'rect', x0: 0, y0: -3, x1: 0.75, y1: 3, value: 0 }]), 8);
    expect((hole.reading!.inside + hole.reading!.lostInside)).toBeGreaterThan(0.2);
    const late = await play('tunnel', (s) => {
      run(s, 1);
      s.setShapes([]);
      s.setShapes([thin(eV(1), 0.375)]);
    }, 6);
    const ahead = await play('tunnel', (s) => s.launch([{ x: 4, y: 0, sigma: 1, kx: 2, ky: 0 }]), 1);
    for (const s of [over, hole, late, ahead]) expect(s.passed.size, s.status().text).toBe(0);
  });

  it('tunnel: what comes back around the sheet while the edge is off does not count, also after switching it on again', async () => {
    const around = await play('tunnel', (s) => {
      s.setEdge(false);
      run(s, 12);
      s.setEdge(true);
    }, 1);
    expect(around.reading!.inside, 'the wave did get there').toBeGreaterThan(0.2);
    expect(around.passed.size, around.status().text).toBe(0);
    around.reset();
    await around.readNow();
    expect(around.status().text, 'R clears it').toContain('Tunnelled');
  });

  it('trap: flying in at the right moment, or out and back, is not being kept', async () => {
    const visitor = await play('trap', (s) => s.launch([{ x: -18, y: 0, sigma: 1.2, kx: 4, ky: 0 }]), 5.05);
    expect(visitor.reading!.inside).toBeGreaterThan(0.8);
    expect(visitor.passed.size, visitor.status().text).toBe(0);
    // one wall at x = 10 sends the packet back through the square
    const bounced = make(128);
    bounced.startChallenge('trap');
    bounced.setShapes([{ kind: 'rect', x0: 10, y0: -SHEET / 2, x1: 11, y1: SHEET / 2, value: eV(6) }]);
    for (let i = 0; i < 21; i++) {
      run(bounced, 0.25);
      await bounced.readNow();
    }
    expect(bounced.reading!.inside).toBeGreaterThan(0.8);
    expect(bounced.passed.size, bounced.status().text).toBe(0);
  });

  it('trap: a ring holds the packet, free space does not, a slow packet does not count', async () => {
    const ring = (await import('../../src/modes/quantum/sim/waveModel')).WAVE_PRESETS.corral!.shapes[0] as Stroke;
    const small: Stroke = { ...ring, points: ring.points.map((x) => x * 0.55), value: eV(6) };
    const held = make(128);
    held.startChallenge('trap');
    held.setShapes([small]);
    // read often, as the app does once per frame: it has to be held at every moment
    for (let i = 0; i < 42; i++) {
      run(held, 0.125);
      await held.readNow();
    }
    expect([...held.passed], held.status().text).toEqual(['trap']);
    const free = await play('trap', () => {}, 5.2);
    const slow = await play('trap', (s) => s.launch([{ x: 0, y: 0, sigma: 2, kx: 0.2, ky: 0 }]), 5.2);
    expect(slow.reading!.inside).toBeGreaterThan(0.8);
    for (const s of [free, slow]) expect(s.passed.size).toBe(0);
  });

  it('fringes: two slits show stripes, one slit and a closed wall do not', async () => {
    const wall = WAVE_CHALLENGES.fringes!.shapes[0]!;
    const cut = (y: number): Shape => ({ kind: 'stroke', points: [-10 * CELL - 0.4, y, -2 * CELL + 0.4, y], radius: 0.5, value: 0 });
    const collect = async (shapes: Shape[]): Promise<WaveSim> => {
      const s = await play('fringes', (x) => x.setShapes(shapes), 6);
      for (let i = 0; i < 6 && s.hits.length < 6000; i++) await s.repeat(1000);
      await s.readNow();
      return s;
    };
    const two = await collect([wall, cut(1.5), cut(-1.5)]);
    expect([...two.passed], two.status().text).toEqual(['fringes']);
    const one = await collect([wall, cut(0)]);
    expect(one.fringes()).toBeNull();
    expect(one.status().text).toContain('1 of 2 slits');
    const none = await collect([wall]);
    expect(none.status().text).toContain('0 of 2 slits');
    for (const s of [one, none]) expect(s.passed.size).toBe(0);
    // two packets crossing without any wall make stripes too, but not by going two ways at once
    const crossing = await play('fringes', (s) => {
      s.setShapes([]);
      s.launch([-4, 4].map((y) => ({ x: -12, y, sigma: 1.8, kx: 4, ky: -y / 4 })));
      s.resolution = 0.3;
    }, 4);
    for (let i = 0; i < 4; i++) await crossing.repeat(1000);
    await crossing.readNow();
    expect(crossing.fringes(), 'they are there').not.toBeNull();
    expect(crossing.passed.size, crossing.status().text).toBe(0);
  });

  it('the verdict on the stripes is that of the dots that are there now', async () => {
    const wall = WAVE_CHALLENGES.fringes!.shapes[0]!;
    const cut = (y: number): Shape => ({ kind: 'stroke', points: [-10 * CELL - 0.4, y, -2 * CELL + 0.4, y], radius: 0.5, value: 0 });
    const s = await play('fringes', (x) => x.setShapes([wall, cut(1.5), cut(-1.5)]), 6);
    const rnd = mulberry32(2);
    const even = (N: number) => Array.from({ length: N }, () => ({ x: 10, y: 34 * rnd() - 17, edge: false }));
    s.hits = even(4000);
    expect(s.fringes()).toBeNull();
    s.clearHits();
    await s.repeat(4000); // as many as before
    expect(s.hits.length).toBe(4000);
    expect(s.fringes()).not.toBeNull();
    // the oldest dots make room, so there are 6000 again and again
    s.clearHits();
    s.hits = even(6000);
    expect(s.fringes()).toBeNull();
    await s.repeat(6000);
    expect(s.hits.length).toBe(6000);
    expect(s.fringes()).not.toBeNull();
  });

  it('stripes are told from a single heap, from a box and from noise', () => {
    const rnd = mulberry32(11);
    const draw = (density: (y: number) => number, N: number): number[] => {
      const out: number[] = [];
      while (out.length < N) {
        const y = 34 * rnd() - 17;
        if (rnd() < density(y)) out.push(y);
      }
      return out;
    };
    const stripes = findFringes(draw((y) => Math.cos((Math.PI * y) / 5) ** 2 * Math.exp(-((y / 12) ** 2)), 400))!;
    // the period is read off a grid of q with steps of 0.04: δp = p²·δq/(2π) = 0.16 for p = 5, twice that for noise
    expect(Math.abs(stripes.period - 5)).toBeLessThan(0.32);
    for (const single of [(y: number) => Math.exp(-((y / 6) ** 2)), () => 1, (y: number) => (y === 0 ? 1 : (Math.sin(y) / y) ** 2)]) {
      expect(findFringes(draw(single, 1000))).toBeNull();
    }
  });
});
