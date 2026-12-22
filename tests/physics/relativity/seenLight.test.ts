import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { seenDirection, seenLight, seenMap } from '../../../src/physics/relativity/photon';

const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);

/**
 * Independent check: light as a Hamiltonian system in T (H = |p| + p·V(x)), followed backwards from the eye with RK4: dx/dT = p̂ + V,
 * dp/dT = √2·r^(−3/2)·(p − (3/2)(p·x̂)x̂). Reports the closest pass by p and how long ago that was. It shares nothing with the orbit equation.
 */
function pass(x: Vec3, n: Vec3, p: Vec3, step = 2e-3): { miss: number; time: number } {
  const f = (s: number[]): number[] => {
    const [a, b, c, px, py, pz] = s as [number, number, number, number, number, number];
    const r = Math.hypot(a, b, c);
    const k = Math.SQRT2 * r ** -1.5;
    const m = Math.hypot(px, py, pz);
    const q = (1.5 * (px * a + py * b + pz * c)) / (r * r);
    return [px / m - k * a, py / m - k * b, pz / m - k * c, k * (px - q * a), k * (py - q * b), k * (pz - q * c)];
  };
  const on = (s: number[], d: number[], h: number): number[] => s.map((v, i) => v + h * d[i]!);
  let s: number[] = [...x, -n[0], -n[1], -n[2]];
  let time = 0;
  let best = { miss: Infinity, time: 0 };
  for (let i = 0; i < 100_000; i++) {
    const r = Math.hypot(s[0]!, s[1]!, s[2]!);
    if (r > 400 || r < 0.05) break;
    const k1 = f(s);
    const h = (-step * r) / Math.max(1, Math.hypot(k1[0]!, k1[1]!, k1[2]!));
    const k2 = f(on(s, k1, h / 2));
    const k3 = f(on(s, k2, h / 2));
    const k4 = f(on(s, k3, h));
    const next = s.map((v, j) => v + (h / 6) * (k1[j]! + 2 * k2[j]! + 2 * k3[j]! + k4[j]!));
    const c = [0, 1, 2].map((j) => next[j]! - s[j]!);
    const t = Math.min(1, Math.max(0, [0, 1, 2].reduce((q, j) => q + (p[j]! - s[j]!) * c[j]!, 0) / Math.hypot(c[0]!, c[1]!, c[2]!) ** 2));
    const miss = Math.hypot(...[0, 1, 2].map((j) => p[j]! - s[j]! - t * c[j]!));
    if (miss < best.miss) best = { miss, time: time - t * h };
    s = next;
    time -= h;
  }
  return best;
}

const at = (r: number, psi: number): Vec3 => [r * Math.cos(psi), r * Math.sin(psi) * 0.6, r * Math.sin(psi) * 0.8];

describe('light on its way from a point to the eye', () => {
  // The chord of a step differs from the path by (h²/8)·curvature ≤ (0.002·r)²/8·(3/r) ≈ 1.5e-6·r; the table is allowed 1e-3 rad, seen over a path of length ≲ r + |p|.
  const cases: [string, number, number, number][] = [
    ['far eye, point in front of the hole', 20, 8, 0.4],
    ['far eye, point behind the hole', 20, 8, 2.8],
    ['far eye, point just outside the horizon', 20, 2.1, 1.2],
    ['far eye, far point', 20, 60, 2.9],
    ['same radius', 10, 10, 1],
    ['almost on the radial line, inwards', 12, 5, 0.004],
    ['almost on the radial line, outwards', 12, 40, 0.004],
    ['neighbours', 10, 10.1, 0.01],
    ['close eye, point behind the hole', 2.5, 6, 2.5],
    ['eye inside, point outside', 1.2, 6, 1.5],
    ['eye inside, point inside', 0.8, 1.7, 0.6],
  ];
  it.each(cases)('%s', (_name, r, rp, psi) => {
    const x: Vec3 = [r, 0, 0];
    const p = at(rp, psi);
    const m = seenMap(r);
    const all = seenLight(m, x, p);
    expect(all.length).toBe(r < 2 && rp < 2 ? 2 : 1);
    for (const { n, delay } of all) {
      expect(Math.abs(len(n) - 1)).toBeLessThan(1e-12);
      const got = pass(x, n, p);
      expect(got.miss).toBeLessThan(2e-6 * (r + rp) + 1e-6);
      // The nearest point is found on the chord, so its time is off by the same order as the miss over the light's speed, which is at least 0.02 at r = 2.1.
      expect(Math.abs(got.time - delay)).toBeLessThan((2e-6 * (r + rp) + 1e-6) / 0.02);
    }
    const table = seenDirection(m, x, p)!;
    expect(Math.hypot(table[0] - all[0]!.n[0], table[1] - all[0]!.n[1], table[2] - all[0]!.n[2])).toBeLessThan(1e-3);
  });

  it('along the radius the time is the closed form, and it is continuous there', () => {
    const m = seenMap(15);
    for (const rp of [2.001, 4, 14, 16, 80]) {
      const on = seenLight(m, [15, 0, 0], [rp, 0, 0])[0]!;
      const beside = seenLight(m, [15, 0, 0], at(rp, 1e-6))[0]!;
      // The path gets longer by ≈ ψ²·r/2 ≈ 1e-11, at most 2000 times that in time at r = 2.001. The point is met to 1e-11 in u (r²·1e-11 ≈ 6e-8 at r = 80), and
      // the follower keeps 1e-10 per step.
      expect(Math.abs(on.delay - beside.delay)).toBeLessThan(1e-7 * (1 + on.delay));
      const steps = 200_000; // midpoint rule, error ∝ steps⁻²; at 2.001 the integrand reaches 2000/… over a width of 0.001
      const s0 = Math.log(Math.min(rp, 15) - 2);
      const s1 = Math.log(Math.max(rp, 15) - 2);
      let sum = 0;
      for (let i = 0; i < steps; i++) {
        const d = Math.exp(s0 + ((i + 0.5) * (s1 - s0)) / steps);
        const v = Math.sqrt(2 / (2 + d));
        sum += (d / (rp < 15 ? 1 - v : 1 + v)) * ((s1 - s0) / steps);
      }
      expect(Math.abs(on.delay - sum)).toBeLessThan(1e-8 * sum);
    }
  });

  it('light from close to the horizon takes ever longer: 4·ln(1/(r − 2)) more, so a falling clock seems to stop there', () => {
    const m = seenMap(15);
    const t = (d: number): number => seenLight(m, [15, 0, 0], [2 + d, 0, 0])[0]!.delay;
    // The closed form's 4·ln(√r − √2) gives 4·ln(1000) per factor 1000; the rest changes by O(d) ≈ 1e-5
    expect(Math.abs(t(1e-9) - t(1e-6) - 4 * Math.log(1000))).toBeLessThan(1e-5);
  });
});
