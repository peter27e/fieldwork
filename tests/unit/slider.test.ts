import { describe, expect, it } from 'vitest';
import { parseTypedValue, roundest } from '../../src/ui/slider';

describe('parseTypedValue (slider type-in field)', () => {
  it('reads plain, DIN-minus and decimal-comma numbers', () => {
    expect(parseTypedValue('2.5')).toBe(2.5);
    expect(parseTypedValue(' −3,5 ')).toBe(-3.5);
    expect(parseTypedValue('−1e−3')).toBe(-1e-3);
    expect(parseTypedValue('0')).toBe(0);
  });

  it('treats an empty or non-numeric field as "no change", not as 0', () => {
    expect(parseTypedValue('')).toBeNull();
    expect(parseTypedValue('   ')).toBeNull();
    expect(parseTypedValue('abc')).toBeNull();
    expect(parseTypedValue('1e400')).toBeNull();
  });
});

describe('roundest', () => {
  it.each([
    [2.974, 3.01, 3], [2.97, 2.999, 2.98], [0.0312, 0.0347, 0.033], [-3.2, -2.9, -3], [-0.4, 0.3, 0], [97, 103, 100], [1.21e7, 1.32e7, 1.3e7], [4.31e6, 4.39e6, 4.35e6], [7, 7, 7],
  ])('between %d and %d: %d', (lo, hi, want) => {
    const v = roundest(lo, hi);
    expect(v).toBe(want);
    if (lo < hi) expect(v >= lo && v <= hi).toBe(true);
  });
});
