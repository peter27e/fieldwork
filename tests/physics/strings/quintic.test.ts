import { describe, expect, it } from 'vitest';
import { quinticError, quinticPoint, shadow, type Vec4 } from '../../../src/physics/strings/quintic';
import { EPS, expectNear, expectVecNear, mulberry32, uniform } from '../helpers';

const TAU = 2 * Math.PI;
const K = [0, 1, 2, 3, 4];
const distance4 = (a: Vec4, b: Vec4): number => Math.hypot(...a.map((x, i) => x - b[i]!));
/** (a + ib)⁵ by multiplying, not with the polar form that the solver may use. */
function fifth([a, b]: [number, number]): [number, number] {
  let [x, y] = [a, b];
  for (let i = 0; i < 4; i++) [x, y] = [x * a - y * b, x * b + y * a];
  return [x, y];
}

describe('slice of the quintic', () => {
  it('z₁⁵ + z₂⁵ = 1 on all 25 pieces', () => {
    const rand = mulberry32(720);
    // z = (…)^(2/5) is right to about 6·EPS of itself (exponential, power, sine and cosine), five times as much for the fifth power and 4·EPS more for multiplying;
    // |z₁|⁵ and |z₂|⁵ are at most cosh²1 = 2.38: 2 · 2.38 · 34 EPS
    const tol = 170 * EPS;
    for (const k1 of K) {
      for (const k2 of K) {
        for (let i = 0; i < 200; i++) {
          const z = quinticPoint(uniform(rand, -1, 1), uniform(rand, 0, Math.PI / 2), k1, k2);
          const [a, b] = [fifth([z[0], z[1]]), fifth([z[2], z[3]])];
          expectNear(Math.hypot(a[0] + b[0] - 1, a[1] + b[1]), 0, tol, `piece ${k1}, ${k2}`);
          expectNear(quinticError(z), 0, tol, 'what the scene shows');
        }
      }
    }
  });

  it('tells how far a point is off the surface', () => {
    expect(quinticError([1, 0, 0, 0])).toBe(0);
    expect(quinticError([0, 0, 0, 0])).toBe(1);
    expectNear(quinticError([1, 0, 1, 0]), 1, 8 * EPS);
    expectNear(quinticError([0, 1, 0, 0]), Math.SQRT2, 8 * EPS, 'i⁵ = i'); // |i − 1|
  });

  it('five pieces meet at z₁ = 0 and five at z₂ = 0, the fifth roots of 1', () => {
    for (const k of K) {
      for (const j of K) {
        expectVecNear(quinticPoint(0, 0, k, j), [Math.cos((TAU * k) / 5), Math.sin((TAU * k) / 5), 0, 0], 4 * EPS, 'ζ = 0');
        expectVecNear(quinticPoint(0, Math.PI / 2, j, k), [0, 0, Math.cos((TAU * k) / 5), Math.sin((TAU * k) / 5)], 4 * EPS, 'ζ = iπ/2');
      }
    }
  });

  it('the pieces hang together along the edges y = 0 and y = π/2', () => {
    for (let i = 0; i <= 20; i++) {
      const x = i / 20;
      for (const k1 of K) {
        for (const k2 of K) {
          expectVecNear(quinticPoint(-x, 0, k1, k2), quinticPoint(x, 0, k1, (k2 + 1) % 5), 24 * EPS, `y = 0, x = ${x}`);
          expectVecNear(quinticPoint(x, Math.PI / 2, k1, k2), quinticPoint(-x, Math.PI / 2, (k1 + 1) % 5, k2), 24 * EPS, `y = π/2, x = ${x}`);
        }
      }
    }
  });

  it('has no tear inside a piece', () => {
    const n = 160;
    const h = Math.hypot(2 / n, Math.PI / 2 / n);
    // cosh and sinh grow by at most cosh 1 per unit, and |a^s − b^s| ≤ 2^(1+s)·|a − b|^s for a, b in the right half plane (s = 2/5): of both coordinates together at most √2 times that.
    // A wrong branch would jump by |1 − e^(4πi/5)| = 1.9 times |z|
    const most = Math.SQRT2 * 2 ** 1.4 * (Math.cosh(1) * h) ** 0.4;
    expect(most).toBeLessThan(0.9);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const [x, y] = [-1 + (2 * i) / n, (Math.PI / 2) * (j / n)];
        expect(distance4(quinticPoint(x, y, 1, 3), quinticPoint(x + 2 / n, y + Math.PI / 2 / n, 1, 3))).toBeLessThan(most);
      }
    }
  });
});

describe('its shadow in space', () => {
  it('turns the two imaginary directions into each other', () => {
    const z: Vec4 = [1, 2, 3, 4];
    expect(shadow(z, 0)).toEqual([1, 3, 2]);
    expectVecNear(shadow(z, Math.PI / 2), [1, 3, 4], 4 * EPS);
    expectVecNear(shadow(z, Math.PI / 6), [1, 3, Math.sqrt(3) + 2], 8 * EPS);
  });
});
