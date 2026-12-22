import { describe, expect, it } from 'vitest';
import { History } from '../../src/app/history';

describe('undo history', () => {
  it('an ordinary edit goes back and forth between setups', () => {
    const h = new History();
    h.reset({ a: 1 });
    expect(h.commit('Nothing', { a: 1 })).toBe(false);
    expect(h.commit('Move', { a: 2 })).toBe(true);
    expect(h.whole('undo')).toBe(false);
    expect(h.undo()).toEqual({ label: 'Move', state: { a: 1 } });
    expect(h.redo()).toEqual({ label: 'Move', state: { a: 2 } });
  });

  it('an action that replaced the scene: each way brings the other scene back as it was when it was left', () => {
    const h = new History();
    h.reset({ a: 1 });
    h.commit('Open a file', { a: 2 }, 'A after 5 s');
    h.commit('Move', { a: 3 });
    expect(h.undo()).toEqual({ label: 'Move', state: { a: 2 } });
    expect(h.whole('undo')).toBe(true);
    expect(h.undo('B after 7 s')).toEqual({ label: 'Open a file', state: { a: 1 }, whole: 'A after 5 s' });
    expect(h.whole('redo')).toBe(true);
    expect(h.redo('A after 1 h')).toEqual({ label: 'Open a file', state: { a: 2 }, whole: 'B after 7 s' });
    expect(h.undo('B after 9 s')).toEqual({ label: 'Open a file', state: { a: 1 }, whole: 'A after 1 h' });
  });

  it('replacing a scene by one with the same setup can be undone too: their runs differ', () => {
    const h = new History();
    h.reset({ a: 1 });
    expect(h.commit('Load the same file again', { a: 1 }, 'after 1 h')).toBe(true);
    expect(h.undo('after 5 s')).toEqual({ label: 'Load the same file again', state: { a: 1 }, whole: 'after 1 h' });
  });

  it('holds only the last few whole scenes: they can be megabytes each', () => {
    const h = new History();
    h.reset(0);
    for (let i = 1; i <= 8; i++) h.commit(`${i}`, i, { scene: i });
    const got = Array.from({ length: 8 }, () => h.undo('left')!.whole !== undefined);
    expect(got).toEqual([true, true, true, true, true, false, false, false]);
  });
});
