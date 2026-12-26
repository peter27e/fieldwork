import { describe, expect, it } from 'vitest';
import { least, signChanges } from '../../../src/physics/core/roots';
import { expectNear } from '../helpers';

const TWO_PI = 2 * Math.PI;

/** The contract: each place to 1e-9 of a step; the coordinates themselves round to ~1e-15. */
const near = (found: number[], expected: number[], step: number, what: string) => {
  expect(found.length, `${what}: found ${found.join(', ')}`).toBe(expected.length);
  expected.forEach((x, i) => expectNear(found[i]!, x, 1e-9 * step + 1e-14, `${what}, no. ${i}`));
};

describe('signChanges', () => {
  it('finds the zeros of the sine, in order', () => {
    near(signChanges(Math.sin, 0.5, 10, 20), [Math.PI, 2 * Math.PI, 3 * Math.PI], 9.5 / 20, 'sin');
  });

  it('counts a zero that lies on a step once, and none that only touches', () => {
    near(signChanges((x) => x - 3, 0, 10, 10), [3], 1, 'line');
    expect(signChanges((x) => (x - 3) ** 2, 0, 10, 10)).toEqual([]);
    expect(signChanges(() => 1, 0, 10, 10)).toEqual([]);
  });

  it('finds a pair of zeros however close together, wherever it lies between the steps', () => {
    // 32 steps of 0.1; the pair is 2w wide, down to a hundred-thousandth of a step
    for (const w of [3e-2, 1e-3, 1e-6]) {
      for (const c of [0.7, 1.2345, 1.25, 1.2999, 3.16]) {
        const f = (x: number) => (x - c) ** 2 - w * w;
        // near its zeros f has the slope 2w, and (x − c)² rounds at 1e-16·w²: the zeros move by less than 1e-16
        near(signChanges(f, 0, 3.2, 32), [c - w, c + w], 0.1, `dip at ${c}, w = ${w}`);
        near(signChanges((x) => -f(x), 0, 3.2, 32), [c - w, c + w], 0.1, `hump at ${c}, w = ${w}`);
      }
    }
  });

  it('does not take a dip that stays clear of zero for a pair', () => {
    for (const c of [0.7, 1.2345, 1.25]) expect(signChanges((x) => (x - c) ** 2 + 1e-9, 0, 3.2, 32)).toEqual([]);
  });

  it('asks f only within [a, b], and finds a pair right beside an end', () => {
    // (x − c)² − w² with c less than a step from an end; many functions here are mirrored at an end, so beyond it lies a second pair
    const within = (f: (x: number) => number) => (x: number) => {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(3.2);
      return f(x);
    };
    for (const c of [0.004, 0.03, 0.09, 3.11, 3.197]) {
      const w = 1e-3;
      near(signChanges(within((x) => (x - c) ** 2 - w * w), 0, 3.2, 32), [c - w, c + w], 0.1, `pair at ${c}`);
    }
    expectNear(least(within((x) => (x - 0.03) ** 2), 0, 3.2, 32), 0, 1e-11, 'bottom beside an end'); // (1e-5 of a step)² = 1e-12
    expect(least(within((x) => 1 + x), 0, 3.2, 32)).toBe(1);
    expect(least(within((x) => 5 - x), 0, 3.2, 32)).toBe(5 - 3.2);
  });

  it('a pair around the seam of a period is found once: one zero at each end', () => {
    for (const w of [0.3, 1e-2, 1e-4]) {
      // cos(w) − cos(x) < 0 for |x| < w; cos(w) loses 1e-16/sin(w) in w, 1e-12 for w = 1e-4
      const found = signChanges((x) => Math.cos(w) - Math.cos(x), 0, TWO_PI, 64);
      expect(found.length, `w = ${w}`).toBe(2);
      expectNear(found[0]!, w, 1e-9, 'after the seam');
      expectNear(found[1]!, TWO_PI - w, 1e-9, 'before the seam');
    }
  });
});

describe('least', () => {
  it('is the bottom of the deepest dip, also between the steps and at the seam of a period', () => {
    for (const c of [0, 0.01, 1, 2, 6.28]) {
      // the bottom of a cosine; the search stops within 1e-5 of a step of it, where it has risen by ½·(1e-6)² = 5e-13
      expectNear(least((x) => 3 - Math.cos(x - c), 0, TWO_PI, 64), 2, 1e-12, `bottom at ${c}`);
    }
  });

  it('chooses rightly between two dips that differ by far less than a step shows', () => {
    // Dips at 0.05 (half a step off the samples 0 and 0.098) and at 0.05 + π, the second deeper by 2e-5; on the samples the first can look deeper.
    const f = (x: number) => -Math.cos(2 * (x - 0.05)) + 1e-5 * Math.cos(x - 0.05);
    // At the second bottom: −1 − 1e-5, moved by less than (1e-5)²; the search adds 5e-13·4.
    expectNear(least(f, 0, TWO_PI, 64), -1 - 1e-5, 1e-10, 'the deeper one');
    const g = (x: number) => -Math.cos(2 * (x - 0.05)) - 1e-5 * Math.cos(x - 0.05);
    expectNear(least(g, 0, TWO_PI, 64), -1 - 1e-5, 1e-10, 'the deeper one, now the other');
  });
});
