import { describe, expect, it } from 'vitest';
import { parseTypedValue } from '../../src/ui/slider';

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
