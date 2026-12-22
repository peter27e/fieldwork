import { describe, expect, it } from 'vitest';
import { circularEnergy, circularMomentum, turningPoints } from '../../../src/physics/relativity/schwarzschild';

describe('turningPoints', () => {
  it('finds the radii an orbit was made for', () => {
    // E² = (1 − 2u)(1 + L²u²) at both ends gives L² = (u₂ − u₁)·2/((1 − 2u₁)u₁²·… ) → solved here for L² directly.
    for (const [r1, r2] of [[8, 20], [6.5, 7], [30, 500], [5, 60]] as const) {
      const a = 1 / r1;
      const b = 1 / r2;
      const L2 = (2 * (a - b)) / ((1 - 2 * a) * a * a - (1 - 2 * b) * b * b);
      const E = Math.sqrt((1 - 2 * a) * (1 + L2 * a * a));
      const [lo, hi] = turningPoints(E, Math.sqrt(L2))!;
      // Rounding of about 4ε in the angle of the cosine formula, amplified by 1/√(distance of the roots) and by r in 1/u: below 1e-10 here.
      expect(Math.abs(lo / r1 - 1)).toBeLessThan(1e-10);
      expect(Math.abs(hi / r2 - 1)).toBeLessThan(1e-9);
    }
  });

  it('gives one radius on a circle', () => {
    for (const r of [6.5, 8, 10, 40]) {
      const [lo, hi] = turningPoints(circularEnergy(r), circularMomentum(r))!;
      // A double root: rounding ε moves it by √ε = 1.5e-8, times about 10
      expect(Math.abs(lo / r - 1)).toBeLessThan(3e-7);
      expect(Math.abs(hi / r - 1)).toBeLessThan(3e-7);
    }
  });

  it('is null for what is not bound or falls in', () => {
    expect(turningPoints(1.01, 5)).toBeNull();
    expect(turningPoints(0.95, 0)).toBeNull();
    expect(turningPoints(0.95, 3)).toBeNull(); // L² < 12: no barrier
    expect(turningPoints(0.5, 4)).toBeNull(); // too little energy for this L outside
    expect(turningPoints(NaN, 4)).toBeNull();
  });
});
