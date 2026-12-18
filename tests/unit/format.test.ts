import { describe, expect, it } from 'vitest';
import { fmt, fmtSI } from '../../src/physics/core/format';

describe('fmt (instrument read-outs)', () => {
  it('shows `digits` significant digits, DIN-style exponent outside [10⁻³, 10⁵)', () => {
    expect(fmt(3.14159)).toBe('3.14');
    expect(fmt(-0.0123456)).toBe('−0.0123');
    expect(fmt(42.0, 2)).toBe('42');
    expect(fmt(1.5e-7)).toBe('1.50·10⁻⁷');
    expect(fmt(-2.5e8, 2)).toBe('−2.5·10⁸');
    expect(fmt(0)).toBe('0');
    expect(fmt(Infinity)).toBe('∞');
    expect(fmt(-Infinity)).toBe('−∞');
    expect(fmt(NaN)).toBe('—');
  });

  it('carries a rounded-up mantissa into the exponent', () => {
    // 9.9996·10⁵ to three significant digits is 1.00·10⁶, not 10.00·10⁵.
    expect(fmt(9.9996e5)).toBe('1.00·10⁶');
    expect(fmt(-9.9996e-7)).toBe('−1.00·10⁻⁶');
    // The carry can also cross the fixed/scientific boundaries…
    expect(fmt(99999.7)).toBe('1.00·10⁵');
    expect(fmt(0.00099996)).toBe('0.00100');
    // …and must not add a digit in fixed notation.
    expect(fmt(9.996)).toBe('10.0');
    expect(fmt(0.09996)).toBe('0.100');
  });
});

describe('fmtSI', () => {
  it('picks the prefix of the rounded value', () => {
    expect(fmtSI(1234, 'V')).toBe('1.23 kV');
    expect(fmtSI(0.00042, 'T')).toBe('420 µT');
    expect(fmtSI(999.6, 'V')).toBe('1.00 kV');
    expect(fmtSI(-2.5e-10, 'C')).toBe('−250 pC');
  });

  it('keeps the unprefixed unit when more digits fit below the next prefix', () => {
    // 999.99 has five significant digits, so it is not yet 1.0000 k.
    expect(fmtSI(999.99, 'V·m', 5)).toBe('999.99 V·m');
    expect(fmtSI(999.996, 'V·m', 5)).toBe('1.0000 kV·m');
  });
});
