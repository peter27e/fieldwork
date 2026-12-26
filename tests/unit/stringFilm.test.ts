import { describe, expect, it } from 'vitest';
import { norm, sub, type Vec3 } from '../../src/physics/core/vec3';
import { closedStrand, position, type Strand } from '../../src/physics/strings/strand';
import { Wave } from '../../src/physics/strings/wave';
import { DT, Film } from '../../src/modes/strings/sim/film';

const still = (dir: Vec3, length: number) => ({ from: dir, to: dir, length });
const SIDES: Vec3[] = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
/** A square at rest with side s. */
const square = (s: number, at: Vec3 = [0, 0, 0]): Strand =>
  closedStrand(new Wave(SIDES.map((d) => still(d, s))), new Wave(SIDES.map((d) => still([-d[0], -d[1], -d[2]], s))), at);

const ids = (f: Film, step: number): number[] => f.alive(step).map((l) => l.id);

describe('film: which strings there are at which time', () => {
  it('without an event a string is there always, on its own clock', () => {
    const f = new Film([{ strand: square(2), clock: 0.5 }, { strand: square(1, [5, 0, 0]), clock: 0 }]);
    for (const step of [-1e6, 0, 77]) expect(ids(f, step)).toEqual([0, 1]);
    expect(f.own(f.alive(0)[0]!, 64)).toBe(0.5 + 64 * DT);
    expect(f.own(f.alive(0)[0]!, -64, 0.25)).toBe(0.5 - 63.75 * DT);
  });

  it('an event ends one string and begins others with a clock of their own: one by one, one by two, one by none', () => {
    const f = new Film([{ strand: square(2), clock: 0 }, { strand: square(1), clock: 0 }]);
    f.event(10, 0, [square(3)]);
    expect([ids(f, 9), ids(f, 10), ids(f, 1000)]).toEqual([[0, 1], [1, 2], [1, 2]]);
    f.event(20, 1, [square(4), square(5)]);
    expect([ids(f, 9), ids(f, 19), ids(f, 20)]).toEqual([[0, 1], [1, 2], [2, 3, 4]]);
    f.event(30, 3, []);
    expect(ids(f, 30)).toEqual([2, 4]);
    const born = f.alive(30)[1]!;
    expect(f.own(born, 20)).toBe(0);
    expect(f.own(born, 30)).toBe(10 * DT);
    // the clock of a string that nothing happened to goes on
    expect(f.own(f.alive(30)[0]!, 30)).toBe(20 * DT);
  });

  it('two events in the same step: what comes in between was never there', () => {
    const f = new Film([{ strand: square(2), clock: 0 }]);
    f.event(5, 0, [square(3)]);
    f.event(5, 1, [square(4), square(5)]);
    expect([ids(f, 4), ids(f, 5), ids(f, 6)]).toEqual([[0], [2, 3], [2, 3]]);
  });

  it('an event in the past: what was to come after it is forgotten, what came before stays', () => {
    const f = new Film([{ strand: square(2), clock: 0 }, { strand: square(1), clock: 0 }]);
    f.event(10, 0, [square(3)]);
    f.event(20, 2, [square(4), square(5)]);
    f.event(30, 1, [square(6)]);
    f.event(15, 1, [square(7)]);
    // 0 → 2 at step 10 has stayed; 2 lives on, for its end at step 20 is forgotten; 1 → 3 at step 15
    expect([ids(f, 9), ids(f, 14), ids(f, 15), ids(f, 1000)]).toEqual([[0, 1], [1, 2], [2, 3], [2, 3]]);
    expect(f.alive(15)[1]!.strand.left.period).toBe(28);
    // an event at the very step of an earlier one comes after it
    f.event(15, 3, [square(8)]);
    expect([ids(f, 14), ids(f, 15)]).toEqual([[1, 2], [2, 4]]);
  });

  it('between two steps: every string that was there at some time, and no other', () => {
    const f = new Film([{ strand: square(2), clock: 0 }, { strand: square(1), clock: 0 }]);
    f.event(10, 0, [square(3)]);
    f.event(20, 2, [square(4), square(5)]);
    f.event(20, 3, [square(6)]); // 3 began and ended in the same step
    const seen = (a: number, b: number): number[] => f.between(a, b).map((l) => l.id);
    expect(seen(0, 100)).toEqual([0, 1, 2, 4, 5]);
    for (let a = 5; a < 25; a++) {
      for (let b = a; b < 25; b++) {
        const steps = Array.from({ length: b - a + 1 }, (_, i) => ids(f, a + i)).flat();
        expect(seen(a, b), `${a} to ${b}`).toEqual([...new Set(steps)].sort((p, q) => p - q));
      }
    }
  });

  it('only a string that is there can take part', () => {
    const f = new Film([{ strand: square(2), clock: 0 }]);
    f.event(10, 0, [square(3)]);
    for (const [step, id] of [[12, 0], [9, 1], [12, 7], [12, -1], [12, 0.5]] as const) expect(() => f.event(step, id, []), `${step} ${id}`).toThrow(RangeError);
    // and a refused event forgets nothing
    expect([ids(f, 9), ids(f, 10)]).toEqual([[0], [1]]);
  });

  it('times are exact: a million steps on, the clock of the string is off by nothing', () => {
    const f = new Film([{ strand: square(2), clock: 0 }]);
    f.event(123_457, 0, [square(2)]);
    const life = f.alive(1_123_457)[0]!;
    expect(f.own(life, 1_123_457)).toBe(1_000_000 * DT);
    // every spot of a string at rest that is 8 long is back after 8. Rounding of 7812.5 in the sums: 1e-12
    const s = life.strand;
    expect(norm(sub(position(s, f.own(life, 1_123_457), 0), position(s, 7812.5 % 8, 0)))).toBeLessThan(1e-11);
  });
});
