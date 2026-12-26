import { describe, expect, it } from 'vitest';
import { allowed, dual, roundSpeed, woundMass2, woundSpectrum, type Wound } from '../../../src/physics/strings/circle';
import { closedMass2 } from '../../../src/physics/strings/spectrum';
import { EPS, expectNear, expectRel, mulberry32, uniform } from '../helpers';

const state = (n: number, w: number, N = 0, Nt = 0): Wound => ({ n, w, N, Nt });
/** Allowed states at random. */
function random(rand: () => number): Wound {
  const whole = (k: number): number => Math.floor(rand() * (2 * k + 1)) - k;
  const [n, w, more] = [whole(5), whole(5), Math.floor(3 * rand())];
  return state(n, w, Math.max(n * w, 0) + more, Math.max(-n * w, 0) + more);
}
const key = (s: Wound): string => [s.n, s.w, s.N, s.Nt].join();
/** The terms of the mass formula by size, for the error of their sum. */
const size = (s: Wound, rho: number): number => (s.n / rho) ** 2 + (s.w * rho) ** 2 + 2 * (s.N + s.Nt + 2);

describe('mass of a wound string', () => {
  it('is the formula of the brief, with R and α′ in it', () => {
    const rand = mulberry32(710);
    for (let i = 0; i < 200; i++) {
      const s = random(rand);
      const [R, a] = [uniform(rand, 0.1, 4), uniform(rand, 0.2, 3)];
      const M2 = (s.n / R) ** 2 + ((s.w * R) / a) ** 2 + (2 / a) * (s.N + s.Nt - 2);
      const rho = R / Math.sqrt(a);
      // each side a sum of three terms with a few roundings each
      expectNear(woundMass2(s, rho), a * M2, 16 * EPS * size(s, rho), key(s));
    }
  });

  it('without momentum and winding it is the closed string of 26 dimensions', () => {
    for (let N = 0; N < 5; N++) expect(woundMass2(state(0, 0, N, N), 1.7)).toBe(closedMass2(N, N));
  });

  it('left and right wave may differ by n·w, and only by that', () => {
    expect(allowed(state(0, 0, 1, 1))).toBe(true);
    expect(allowed(state(0, 0, 1, 0))).toBe(false);
    expect(allowed(state(1, 1, 1, 0))).toBe(true);
    expect(allowed(state(1, 1, 0, 1))).toBe(false);
    expect(allowed(state(-2, 3, 0, 6))).toBe(true);
    for (const bad of [state(1, 1, 0, -1), state(0.5, 2, 1, 0), state(0, 0, NaN, NaN)]) expect(allowed(bad), key(bad)).toBe(false);
  });
});

describe('T-duality', () => {
  it('1/ρ with n and w exchanged: the same mass, and twice is nothing', () => {
    const rand = mulberry32(711);
    for (let i = 0; i < 200; i++) {
      const s = random(rand);
      const rho = Math.exp(uniform(rand, -2, 2));
      expect(allowed(dual(s))).toBe(allowed(s));
      expect(dual(dual(s))).toEqual(s);
      expectNear(woundMass2(dual(s), 1 / rho), woundMass2(s, rho), 16 * EPS * size(s, rho), key(s));
    }
  });

  it('the whole list of masses is the same at ρ and at 1/ρ, state by state', () => {
    for (const rho of [0.2, 0.35, 0.8, 1, 1.3, 2.9, 5]) {
      const [a, b] = [woundSpectrum(rho, 11.5), woundSpectrum(1 / rho, 11.5)];
      expect(b.length, `ρ = ${rho}`).toBe(a.length);
      a.forEach((rung, i) => {
        expectNear(b[i]!.mass2, rung.mass2, 1e-9 + 1e-13, 'mass'); // masses closer than 1e-9 are one
        expect(new Set(b[i]!.states.map((s) => key(dual(s))))).toEqual(new Set(rung.states.map(key)));
      });
    }
  });
});

describe('the list of masses', () => {
  it('holds every allowed state up to the limit, once, in order', () => {
    const rand = mulberry32(712);
    for (const rho of [0.2, 0.5, 1, Math.sqrt(2), 3, ...Array.from({ length: 6 }, () => Math.exp(uniform(rand, -1.6, 1.6)))]) {
      const most = uniform(rand, 3, 12);
      const found = woundSpectrum(rho, most);
      const all = new Map(found.flatMap((r) => r.states.map((s) => [key(s), r.mass2] as const)));
      expect(all.size, 'no state twice').toBe(found.reduce((sum, r) => sum + r.states.length, 0));
      let expected = 0;
      // n/ρ and w·ρ of at most √(most + 4) ≤ 4; with ρ from 0.2 to 5 that is 20
      for (let n = -20; n <= 20; n++) {
        for (let w = -20; w <= 20; w++) {
          for (let N = 0; N <= 8; N++) {
            const s = state(n, w, N, N - n * w);
            if (s.Nt < 0 || woundMass2(s, rho) > most) continue;
            expected++;
            expectNear(all.get(key(s)) ?? NaN, woundMass2(s, rho), 1e-9 + 1e-13, `${key(s)} at ρ = ${rho}`);
          }
        }
      }
      expect(all.size).toBe(expected);
      for (let i = 1; i < found.length; i++) expect(found[i]!.mass2 - found[i - 1]!.mass2).toBeGreaterThan(1e-9);
    }
  });

  it('at the radius that is its own partner, eight more states have no mass', () => {
    const at = (rho: number): Set<string> => new Set(woundSpectrum(rho, 5).find((r) => Math.abs(r.mass2) < 1e-9)!.states.map(key));
    expect(at(1.2)).toEqual(new Set(['0,0,1,1']));
    expect(at(1)).toEqual(new Set(['0,0,1,1', '1,1,1,0', '-1,-1,1,0', '1,-1,0,1', '-1,1,0,1', '2,0,0,0', '-2,0,0,0', '0,2,0,0', '0,-2,0,0']));
  });

  it('holds the states that lie exactly on the limit', () => {
    // (4·1)² − 4 = 12, and (4/½)·½ the same way
    for (const [rho, ends] of [[1, ['4,0,0,0', '0,4,0,0']], [0.5, ['2,0,0,0', '0,8,0,0']], [2, ['8,0,0,0', '0,2,0,0']]] as const) {
      const top = woundSpectrum(rho, 12).at(-1)!;
      expect(top.mass2).toBe(12);
      for (const s of ends) expect(top.states.map(key), `ρ = ${rho}`).toContain(s);
    }
  });

  it('is empty below the lightest state, and refuses a radius that is none', () => {
    expect(woundSpectrum(1, -5)).toEqual([]);
    for (const rho of [0, -1, NaN, Infinity]) expect(() => woundSpectrum(rho, 4)).toThrow(RangeError);
  });
});

describe('the classical string on the circle', () => {
  it('goes round at c with momentum alone, stands with winding alone', () => {
    expect(roundSpeed(state(2, 0), 0.7)).toBe(1);
    expect(roundSpeed(state(-1, 0), 0.7)).toBe(-1);
    expect(roundSpeed(state(0, 3), 0.7)).toBe(0);
    expect(roundSpeed(state(0, 0), 0.7)).toBe(0);
    expect(roundSpeed(state(0, 0, 2, 2), 0.7)).toBe(0);
  });

  it('energy² = momentum² + pull of the winding² + vibrations: what goes round here is winding there', () => {
    const rand = mulberry32(713);
    for (let i = 0; i < 200; i++) {
      const s = random(rand);
      const rho = Math.exp(uniform(rand, -1.5, 1.5));
      const E2 = (s.n / rho) ** 2 + (s.w * rho) ** 2 + 2 * (s.N + s.Nt);
      if (E2 === 0) continue;
      expectNear(roundSpeed(s, rho) ** 2 + roundSpeed(dual(s), 1 / rho) ** 2 + (2 * (s.N + s.Nt)) / E2, 1, 16 * EPS, key(s));
      expectRel(roundSpeed(s, rho), s.n / rho / Math.sqrt(E2), 8 * EPS, key(s));
    }
  });
});
