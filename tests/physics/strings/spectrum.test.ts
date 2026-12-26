import { describe, expect, it } from 'vitest';
import { closedMass2, openMass2, statesAt, statesBySpin } from '../../../src/physics/strings/spectrum';
import { EPS, expectNear } from '../helpers';

/** Counts the states one by one: how many quanta (0, 1, 2 …) each of the d directions of each overtone holds. Adds z^J: direction 0 turns by +1, direction 1 by −1, all others by 0. */
function counted(N: number, d: number): Map<number, number> {
  const found = new Map<number, number>();
  const go = (n: number, dir: number, left: number, J: number): void => {
    if (left === 0) return void found.set(J, (found.get(J) ?? 0) + 1);
    if (n > left) return;
    if (dir === d) return go(n + 1, 0, left, J);
    for (let k = 0; k * n <= left; k++) go(n, dir + 1, left - k * n, J + (dir === 0 ? k : dir === 1 ? -k : 0));
  };
  go(1, 0, N, 0);
  return found;
}
const sum = (x: Iterable<number>): number => [...x].reduce((a, b) => a + b, 0);

describe('masses', () => {
  it('open: tachyon, photon, first heavy state; closed: tachyon, graviton', () => {
    expect([0, 1, 2, 3].map((N) => openMass2(N))).toEqual([-1, 0, 1, 2]);
    expect([0, 1, 2, 3].map((N) => closedMass2(N, N))).toEqual([-4, 0, 4, 8]);
    expect([closedMass2(1, 3), closedMass2(3, 1)]).toEqual([4, 4]); // both waves count
  });

  it('the first vibration has no mass only in 26 dimensions', () => {
    for (let D = 3; D <= 40; D++) {
      // one division and one subtraction of numbers up to 2
      expectNear(openMass2(1, D), (26 - D) / 24, 4 * EPS, `open, D = ${D}`);
      expectNear(closedMass2(1, 1, D), (26 - D) / 6, 16 * EPS, `closed, D = ${D}`);
      expect(openMass2(1, D) === 0, `D = ${D}`).toBe(D === 26);
    }
  });

  it('a closed string has four times the mass² of an open one of the same level', () => {
    for (const D of [4, 10, 26, 30]) for (let N = 0; N < 6; N++) expectNear(closedMass2(N, N, D), 4 * openMass2(N, D), 64 * EPS, `D = ${D}, N = ${N}`);
  });
});

describe('number of states', () => {
  it('24 directions: the coefficients of 1/Δ', () => {
    // N. Sloane, OEIS A006922
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((N) => statesAt(N, 24))).toEqual([1, 24, 324, 3200, 25650, 176256, 1073720, 5930496, 30178575]);
  });

  it('one direction: the partitions of N', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((N) => statesAt(N, 1))).toEqual([1, 1, 2, 3, 5, 7, 11, 15, 22, 30, 42]);
    expect(statesAt(100, 1)).toBe(190569292); // MacMahon's value
  });

  it('is the same as counting them one by one', () => {
    for (const d of [1, 2, 3, 5]) for (let N = 0; N <= 6; N++) expect(statesAt(N, d), `N = ${N}, d = ${d}`).toBe(sum(counted(N, d).values()));
  });

  it('N·p(N) = d·Σ σ(k)·p(N − k), with σ(k) the sum of the divisors of k', () => {
    const sigma = (k: number): number => sum(Array.from({ length: k }, (_, i) => i + 1).filter((x) => k % x === 0));
    for (const d of [2, 8, 24]) {
      for (let N = 1; N <= 8; N++) {
        // whole numbers below 2⁵³, so equal exactly
        expect(N * statesAt(N, d), `N = ${N}, d = ${d}`).toBe(d * sum(Array.from({ length: N }, (_, i) => sigma(i + 1) * statesAt(N - i - 1, d))));
      }
    }
  });

  it('one direction too few for a vector with mass, but a whole tensor at the next level', () => {
    for (let D = 3; D <= 30; D++) {
      expect(statesAt(1, D - 2)).toBe(D - 2);
      const massive = D - 1; // directions of a particle at rest
      expect(statesAt(2, D - 2), `D = ${D}`).toBe((massive * (massive + 1)) / 2 - 1);
    }
  });

  it('refuses what is no level, and numbers too large to be exact', () => {
    for (const [N, d] of [[-1, 24], [1.5, 24], [2, -1], [2, 0.5], [NaN, 24], [100, 24]] as const) expect(() => statesAt(N, d), `N = ${N}, d = ${d}`).toThrow(RangeError);
    expect(statesAt(0, 0)).toBe(1);
    expect(statesAt(3, 0)).toBe(0);
  });
});

describe('states by spin', () => {
  it('is the same as counting them one by one', () => {
    for (const d of [2, 3, 5]) {
      for (let N = 0; N <= 6; N++) {
        const by = counted(N, d);
        expect(statesBySpin(N, d), `N = ${N}, d = ${d}`).toEqual(Array.from({ length: 2 * N + 1 }, (_, i) => by.get(i - N) ?? 0));
      }
    }
  });

  it('adds up to all states, looks the same both ways round, and has one state with the largest spin', () => {
    for (const d of [2, 8, 24]) {
      for (let N = 0; N <= 8; N++) {
        const s = statesBySpin(N, d);
        expect(s.length).toBe(2 * N + 1);
        expect(sum(s)).toBe(statesAt(N, d));
        expect([...s].reverse()).toEqual(s);
        expect(s[2 * N]).toBe(1);
      }
    }
  });

  it('24 directions, N = 1: two that turn, 22 that do not', () => {
    expect(statesBySpin(1, 24)).toEqual([1, 22, 1]);
  });

  it('needs a plane', () => {
    expect(() => statesBySpin(1, 1)).toThrow(RangeError);
  });
});
