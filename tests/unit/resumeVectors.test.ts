import { describe, expect, it } from 'vitest';
import { VectorsSim } from '../../src/modes/vectors/sim/vectorsSim';
import type { VObject } from '../../src/modes/vectors/sim/model';

/**
 * A save holds the running state: a sim that is loaded and resumed does exactly what the saved one does.
 * Every comparison is exact, without a tolerance: both sims do the same float64 operations on the same numbers.
 */
const SCENE: VObject[] = [
  { kind: 'charge', id: 'q', pos: [-3, 0, 1], q: 2, radius: 0.25 },
  { kind: 'wire', id: 'w', point: [0, 0, -4], dir: [0, 1, 0], current: 40, radius: 0.12 },
  { kind: 'particle', id: 'p1', pos: [2, 1, 0], dir: [0, 0, 1], speed: 0.05, species: 'electron' },
  { kind: 'particle', id: 'p2', pos: [-5, -2, 3], dir: [1, 0, 0], speed: 0.2, species: 'proton' },
] as VObject[];

const open = (): VectorsSim => {
  const s = new VectorsSim();
  s.load(structuredClone(SCENE));
  return s;
};
const run = (s: VectorsSim, n: number, dir: 1 | -1 = 1): void => {
  for (let i = 0; i < n; i++) {
    s.step(dir);
    if (i % 100 === 0) s.checkEnergies();
  }
};
/** What a file does: the setup and the running state, through a copy that shares nothing. */
const copyOf = (s: VectorsSim): VectorsSim => {
  const saved = structuredClone({ setup: s.serialize(), run: s.running() });
  const t = new VectorsSim();
  t.deserialize(saved.setup);
  expect(t.resume(saved.run)).toBe(true);
  return t;
};

describe('Vectors: a resumed sim continues exactly', () => {
  it('forwards and backwards, energy check and trails included', () => {
    const a = open();
    run(a, 777);
    const b = copyOf(a);
    expect(b.running()).toEqual(a.running());
    run(a, 500);
    run(b, 500);
    expect(b.running()).toEqual(a.running());
    run(a, 900, -1);
    run(b, 900, -1);
    expect(b.time()).toBe(a.time());
    expect(b.running()).toEqual(a.running());
  });

  it('a particle that left the box stays stopped, and comes back at the same step in reverse', () => {
    const a = open();
    run(a, 20_000);
    expect(a.running().particles.some((p) => p.stopAt !== null), 'one particle has left').toBe(true);
    const b = copyOf(a);
    run(a, 19_500, -1);
    run(b, 19_500, -1);
    expect(b.running()).toEqual(a.running());
  });

  it('a particle launched mid-run keeps its flight time', () => {
    const a = open();
    run(a, 300);
    a.add({ kind: 'particle', id: 'late', pos: [0, 3, 0], dir: [0, 1, 0], speed: 0.1, species: 'electron' } as VObject);
    run(a, 100);
    expect(copyOf(a).sims.get('late')!.flightTime()).toBe(a.sims.get('late')!.flightTime());
  });

  it('the cyclotron challenge goes on with the lap it was timing', () => {
    const a = new VectorsSim();
    a.startChallenge('cyclotron');
    run(a, 1000);
    const b = copyOf(a);
    run(a, 9000);
    run(b, 9000);
    expect(a.cyc.laps, 'at least one lap').toBeGreaterThan(0);
    expect(b.cyc).toEqual(a.cyc);
    expect(b.progress).toBe(a.progress);
  });

  it('refuses a running state that does not fit, and stays as it was', () => {
    const a = open();
    run(a, 50);
    const good = a.running();
    const p = good.particles;
    const bad: unknown[] = [
      null,
      {},
      { ...good, stepIndex: -1 },
      { ...good, stepIndex: 1.5 },
      { ...good, particles: p.slice(1) },
      { ...good, particles: [{ ...p[0]!, pos: [NaN, 0, 0] }, p[1]!] },
      { ...good, particles: [{ ...p[0]!, trail: new Float64Array(4) }, p[1]!] },
      { ...good, particles: [{ ...p[0]!, trail: [1, 2, 3] }, p[1]!] },
    ];
    const b = open();
    run(b, 7);
    const before = b.running();
    for (const x of bad) expect(b.resume(x)).toBe(false);
    expect(b.running()).toEqual(before);
  });

  it('a capture is a copy: running on does not change it', () => {
    const a = open();
    run(a, 40);
    const r = a.running();
    const kept = structuredClone(r);
    run(a, 40);
    expect(r).toEqual(kept);
  });
});
