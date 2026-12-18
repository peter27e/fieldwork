import { describe, expect, it } from 'vitest';
import { choosePick, type RayHit } from '../../src/modes/vectors/pickRule';

const hit = (id: string, distance: number, surface = false): RayHit<string> => ({ pick: id, id, surface, distance });

describe('choosePick (click selection through translucent Gauss surfaces)', () => {
  it('a wire behind the surface does not steal a click on the surface', () => {
    // ray enters the surface at 10, leaves at 16, then hits a wire at 25
    expect(choosePick([hit('gauss', 10, true), hit('gauss', 16, true), hit('wire', 25)], false)).toBe('gauss');
  });

  it('a charge inside the surface stays clickable through it', () => {
    expect(choosePick([hit('gauss', 10, true), hit('charge', 13), hit('gauss', 16, true)], false)).toBe('charge');
  });

  it('an object in front of the surface wins', () => {
    expect(choosePick([hit('loop', 4), hit('gauss', 10, true), hit('gauss', 16, true)], false)).toBe('loop');
  });

  it('Alt prefers the surface even with a charge inside', () => {
    expect(choosePick([hit('gauss', 10, true), hit('charge', 13), hit('gauss', 16, true)], true)).toBe('gauss');
  });

  it('camera inside the surface: its only hit is the exit; objects before it are inside', () => {
    expect(choosePick([hit('charge', 2), hit('gauss', 5, true)], false)).toBe('charge');
    expect(choosePick([hit('gauss', 5, true), hit('wire', 9)], false)).toBe('gauss');
  });

  it('two surfaces: the nearest one decides; an object between them is behind the first', () => {
    const hits = [hit('g1', 10, true), hit('g1', 12, true), hit('charge', 14), hit('g2', 13, true), hit('g2', 20, true)];
    hits.sort((a, b) => a.distance - b.distance);
    expect(choosePick(hits, false)).toBe('g1');
  });

  it('without surfaces the nearest object wins; with nothing hit, null', () => {
    expect(choosePick([hit('a', 3), hit('b', 4)], false)).toBe('a');
    expect(choosePick([], false)).toBeNull();
    expect(choosePick([], true)).toBeNull();
  });
});
