import { describe, expect, it } from 'vitest';
import { MatricesSim } from '../../src/modes/matrices/sim/matricesSim';

/**
 * A save holds the running state: a sim that is loaded and resumed does exactly what the saved one does.
 * Every comparison is exact, without a tolerance: both sims do the same float64 operations on the same numbers.
 */
const open = (): MatricesSim => {
  const s = new MatricesSim();
  s.load({ factors: [[0.3, -1, 0, 1, 0.1, 0, 0, 0, 0.4]], objects: [], flow: { count: 500, spread: 3, seed: 7 } });
  return s;
};
const run = (s: MatricesSim, n: number, dir: 1 | -1 = 1): void => {
  for (let i = 0; i < n; i++) s.step(dir);
};
const copyOf = (s: MatricesSim): MatricesSim => {
  const saved = structuredClone({ setup: s.serialize(), run: s.running() });
  const t = new MatricesSim();
  expect(t.deserialize(saved.setup)).toEqual({ ok: true });
  expect(t.resume(saved.run)).toBe(true);
  return t;
};

describe('Matrices: a resumed sim continues exactly', () => {
  it('with a matrix that was changed on the way, forwards and backwards', () => {
    const a = open();
    run(a, 100);
    a.setEntry(0, 0, 0, -0.2); // from here on the positions no longer follow from the setup and the time
    run(a, 100);
    expect(a.running().stopAt.some((s) => s >= 0), 'some particles have left').toBe(true);
    const b = copyOf(a);
    expect(b.running()).toEqual(a.running());
    expect(b.volume()).toEqual(a.volume());
    run(a, 100);
    run(b, 100);
    expect(b.running()).toEqual(a.running());
    run(a, 150, -1);
    run(b, 150, -1);
    expect(b.running()).toEqual(a.running());
    expect(b.volume()).toEqual(a.volume());
  });

  it('a flow map that is held stays held, and is released at the same step in reverse', () => {
    const a = new MatricesSim();
    a.load({ factors: [[3, 0, 0, 0, 3, 0, 0, 0, 3]], objects: [], flow: { count: 5, spread: 1, seed: 1 } });
    run(a, 400);
    expect(a.flowMapHeld).toBe(true);
    const b = copyOf(a);
    run(a, 200, -1);
    run(b, 200, -1);
    expect(b.flowMapHeld).toBe(false);
    expect(b.running()).toEqual(a.running());
  });

  it('reset after resuming goes back to the start of the setup', () => {
    const a = open();
    const start = a.running();
    run(a, 60);
    const b = copyOf(a);
    b.reset();
    expect(b.running()).toEqual(start);
  });

  it('views start over what they accumulate: the epoch moves on', () => {
    const a = open();
    const r = a.running();
    const before = a.epoch;
    a.resume(r);
    expect(a.epoch).toBeGreaterThan(before);
  });

  it('refuses a running state that does not fit, and stays as it was', () => {
    const a = open();
    run(a, 20);
    const good = a.running();
    const nan = Float64Array.from(good.positions);
    nan[4] = NaN;
    const b = open();
    run(b, 7);
    const before = b.running();
    for (const x of [null, {}, { ...good, stepIndex: -3 }, { ...good, positions: new Float64Array(3) }, { ...good, positions: nan }, { ...good, positions: [...good.positions] },
      { ...good, stopAt: new Int32Array(2) }, { ...good, flowMap: [1, 2, 3] }, { ...good, logVolume: NaN }, { ...good, flowMapStop: 0.5 }]) {
      expect(b.resume(x)).toBe(false);
    }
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
