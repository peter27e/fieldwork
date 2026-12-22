import { describe, expect, it } from 'vitest';
import { AU_M, C_SI, GM_SUN, SUN_LENGTH_M, SUN_TIME_S } from '../../../src/physics/relativity/units';
import { EPS, expectNear, expectRel } from '../helpers';

describe('relativity units', () => {
  it('has the defined constants', () => {
    expect(C_SI).toBe(299792458); // SI definition of the metre
    expect(GM_SUN).toBe(1.32712440018e20); // IAU 2009 / DE421 solar mass parameter
    expect(AU_M).toBe(1.495978707e11); // IAU 2012, exact
  });

  it('has the Sun’s length GM/c² and time GM/c³', () => {
    // At most a multiplication and two divisions.
    expectRel(SUN_LENGTH_M, GM_SUN / (C_SI * C_SI), 4 * EPS, 'length');
    expectRel(SUN_TIME_S, GM_SUN / (C_SI * C_SI * C_SI), 4 * EPS, 'time');
  });

  it('matches the known values', () => {
    // Half the Sun's Schwarzschild radius of 2953.25 m, given to the millimetre: 1476.625 m.
    expectNear(SUN_LENGTH_M, 1476.625, 1e-3, 'GM/c²');
    // 4.92549…e-6 s, six digits.
    expectNear(SUN_TIME_S, 4.925491e-6, 1e-12, 'GM/c³');
  });
});
