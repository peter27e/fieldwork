import { describe, expect, it } from 'vitest';
import { GuideProgress, splitKeys } from '../../src/ui/guide';
import { VECTORS_GUIDE } from '../../src/modes/vectors/content';
import { MATRICES_GUIDE } from '../../src/modes/matrices/content';
import type { GuideStep } from '../../src/modes/mode';

const STEPS: GuideStep[] = [
  { id: 'a', on: ['look'], title: 'A', text: '' },
  { id: 'b', on: ['slider', 'number'], title: 'B', text: '' },
  { id: 'c', on: ['reset'], title: 'C', text: '' },
];

describe('progress through a guide', () => {
  it('ticks a step when one of its actions happens, and moves to the first open step', () => {
    const g = new GuideProgress(STEPS);
    expect(g.current()).toBe('a');
    expect(g.did('look')).toBe(true);
    expect(g.current()).toBe('b');
    expect(g.did('number')).toBe(true);
    expect([...g.done]).toEqual(['a', 'b']);
  });

  it('accepts steps in any order and ignores repeats and unrelated actions', () => {
    const g = new GuideProgress(STEPS);
    expect(g.did('reset')).toBe(true);
    expect(g.current()).toBe('a');
    expect(g.did('reset')).toBe(false);
    expect(g.did('reading')).toBe(false);
    expect(g.done.size).toBe(1);
  });

  it('is complete after the last step, and starts over', () => {
    const g = new GuideProgress(STEPS);
    for (const a of ['look', 'slider', 'reset'] as const) g.did(a);
    expect(g.complete()).toBe(true);
    expect(g.current()).toBe(null);
    g.restart();
    expect(g.complete()).toBe(false);
    expect(g.current()).toBe('a');
  });
});

describe('guide texts', () => {
  it('[key] marks a key; everything else stays text', () => {
    expect(splitKeys('Press [R] or [?].')).toEqual([{ text: 'Press ' }, { key: 'R' }, { text: ' or ' }, { key: '?' }, { text: '.' }]);
    expect(splitKeys('no keys')).toEqual([{ text: 'no keys' }]);
  });

  it.each([['Vectors', VECTORS_GUIDE], ['Matrices', MATRICES_GUIDE]])('%s: short, with distinct steps', (_, steps) => {
    expect(steps.length).toBeGreaterThanOrEqual(4);
    expect(steps.length).toBeLessThanOrEqual(7);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    // no action may tick two steps at once
    const actions = steps.flatMap((s) => s.on);
    expect(new Set(actions).size).toBe(actions.length);
    for (const s of steps) expect(s.text.length, s.id).toBeLessThan(170);
  });
});
