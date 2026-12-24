import { describe, expect, it } from 'vitest';
import { nudged } from '../../src/ui/matrixInput';

const cell = (value: number, limit: number, step: number) => ({ min: -limit, max: limit, step, get: () => value });

describe('number cells: dragging and arrow keys', () => {
  it('a step is ten times the fine one, and values stay on the grid of the fine one', () => {
    expect(nudged(cell(0, 5, 0.01), 0.2, 1, false)).toBe(0.3); // not 0.30000000000000004
    expect(nudged(cell(0, 5, 0.01), 0.2, 1, true)).toBe(0.21);
    expect(nudged(cell(0, 5, 0.01), 1 / 3, -1, true)).toBe(0.32);
    expect(nudged(cell(0, 940, 0.5), -470, 1, false)).toBe(-465);
    expect(nudged(cell(0, 2, 0.001), 0.1, 3, false)).toBe(0.13);
  });
  it('stops at the limits', () => {
    expect(nudged(cell(0, 5, 0.01), 4.95, 1, false)).toBe(5);
    expect(nudged(cell(0, 5, 0.01), -4.95, -9, false)).toBe(-5);
  });
  it('a typed number beyond the limits is not thrown back by a step towards zero, nor moved further out', () => {
    expect(nudged(cell(0, 5, 0.01), 8, -1, false)).toBe(7.9);
    expect(nudged(cell(0, 5, 0.01), 8, 1, false)).toBe(8);
    expect(nudged(cell(0, 5, 0.01), -8, 1, false)).toBe(-7.9);
  });
});
