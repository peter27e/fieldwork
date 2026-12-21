import { describe, expect, it } from 'vitest';
import { VECTORS_CHAPTER } from '../../src/modes/vectors/learn';
import { MATRICES_CHAPTER } from '../../src/modes/matrices/learn';
import type { Demo } from '../../src/ui/learnTypes';

/** Drives a demo the way the page does: handles, sliders and buttons, never its inner state. */
function drive(d: Demo) {
  return {
    move: (id: string, x: number, y: number) => d.handles!.find((h) => h.id === id)!.set([x, y]),
    slide: (id: string, v: number) => d.params!.find((p) => p.id === id)!.set(v),
    press: (id: string) => d.buttons!.find((b) => b.id === id)!.run(),
    run: (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) d.tick!(1 / 60); },
    met: (id: string) => {
      const ok = d.tasks.find((t) => t.id === id)!.met();
      if (ok) d.solved?.(id);
      return ok;
    },
  };
}
const demo = (page: string): Demo => [...VECTORS_CHAPTER.pages, ...MATRICES_CHAPTER.pages].find((p) => p.id === page)!.demo!();

describe('every subject page has something to do', () => {
  const pages = [VECTORS_CHAPTER, MATRICES_CHAPTER].flatMap((c) => c.pages.map((p) => [`${c.id}/${p.id}`, p] as const));
  it.each(pages)('%s', (_, p) => {
    if (p.id !== 'scene') expect(p.demo).toBeDefined();
    expect(p.quiz!.length).toBeGreaterThanOrEqual(2);
    for (const q of p.quiz!) {
      expect(q.options.length, q.question).toBeGreaterThanOrEqual(3);
      expect(q.options.filter((o) => o.right).length, q.question).toBe(1);
      for (const o of q.options) expect(o.why.length, o.text).toBeGreaterThan(10);
    }
    const d = p.demo?.();
    if (!d) return;
    expect(d.tasks.length).toBeGreaterThan(0);
    for (const t of d.tasks) expect(t.met(), `${t.id} must not be solved from the start`).toBe(false);
    for (const [, value] of d.readout()) expect(value).not.toMatch(/NaN|undefined|Infinity/);
  });
  it('the right answer is not always in the same place', () => {
    const at = pages.flatMap(([, p]) => p.quiz!.map((q) => q.options.findIndex((o) => o.right)));
    for (const i of [0, 1, 2]) expect(at.filter((x) => x === i).length).toBeGreaterThan(at.length / 6);
  });
});

describe('Vectors demos', () => {
  it('field: outside the pair a positive charge is pushed left; between them only a negative one is', () => {
    const d = drive(demo('field'));
    d.move('test', 0, 0);
    expect(d.met('left')).toBe(false); // from + to −: to the right
    d.move('test', -4, 0);
    expect(d.met('left')).toBe(true);
    expect(d.met('negative')).toBe(false);
    d.press('sign');
    expect(d.met('negative')).toBe(false); // now pushed right out there
    d.move('test', 0, 0);
    expect(d.met('negative')).toBe(true);
  });

  it('charges: a quarter at twice the distance, four times at half, and zero in the middle of two equal charges', () => {
    const d = drive(demo('charges'));
    d.move('probe', -3 + 3, 0);
    expect(d.met('quarter')).toBe(false);
    d.move('probe', 1, 0);
    expect(d.met('quarter')).toBe(true);
    d.move('probe', -2, 0);
    expect(d.met('four')).toBe(true);
    d.move('probe', 0, 0);
    expect(d.met('zero')).toBe(false); // one charge alone never gives zero
    d.press('second');
    expect(d.met('zero')).toBe(true);
    d.move('probe', 0.5, 0);
    expect(d.met('zero')).toBe(false);
  });

  it('magnetism: right-hand rule', () => {
    const d = drive(demo('magnetism'));
    d.move('compass', 2, 0);
    expect(d.met('down')).toBe(false); // current towards you: up on the right
    d.move('compass', -2, 0);
    expect(d.met('down')).toBe(true);
    d.press('reverse');
    expect(d.met('right')).toBe(false);
    d.move('compass', 2, 0);
    expect(d.met('right')).toBe(true);
  });

  it('motion: the field, not the speed, sets the lap time; twice the field halves the circles', () => {
    const d = drive(demo('motion'));
    d.slide('speed', 1.5);
    expect(d.met('half')).toBe(false); // smaller, but by changing the speed
    expect(d.met('lap')).toBe(false);
    d.slide('speed', 3);
    d.slide('field', 2);
    expect(d.met('half')).toBe(true);
    // T = 2π·m/(e·B) = 35.72 ns at 1 mT, so 3 mT gives 11.9 ns
    d.slide('field', 3);
    expect(d.met('lap')).toBe(true);
    d.run(1);
  });

  it('flux: counts the charge inside, wherever the surface is', () => {
    const d = drive(demo('flux'));
    d.move('bag', 0.3, -0.8);
    d.slide('radius', 1);
    expect(d.met('minus3')).toBe(true);
    d.move('bag', 0.5, -0.5);
    expect(d.met('minus3')).toBe(true);
    d.move('bag', 5, -3);
    expect(d.met('none')).toBe(false); // zero flux, but nothing inside
    d.move('bag', 0, 0.2);
    d.slide('radius', 3.6);
    expect(d.met('none')).toBe(true);
  });
});

describe('Matrices demos', () => {
  it('columns: where the arrows land is the matrix', () => {
    const d = drive(demo('columns'));
    d.move('a1', 2, 0);
    expect(d.met('build')).toBe(false);
    d.move('a2', 1, 1);
    expect(d.met('build')).toBe(true);
    d.move('a1', 0, 1);
    d.move('a2', 1, 0);
    expect(d.met('turn')).toBe(false); // a mirror image, not a turn
    d.move('a2', -1, 0);
    expect(d.met('turn')).toBe(true);
  });

  it('determinant: three times the area, flat, and inside out', () => {
    const d = drive(demo('determinant'));
    d.move('a1', 3, 0);
    d.move('a2', 1, 1);
    expect(d.met('three')).toBe(true);
    d.move('a2', -1, 0);
    expect(d.met('flat')).toBe(true);
    d.move('a2', 0, 0);
    expect(d.met('flat')).toBe(false); // needs two real arrows
    d.move('a1', 1, 0.1);
    d.move('a2', 1.1, 0.1);
    expect(d.met('flat')).toBe(false); // det A = 1·0.1 − 1.1·0.1 = −0.01: a sliver, not flat
    d.move('a2', 1, 0.1);
    expect(d.met('flat')).toBe(true); // parallel arrows: det A = 0
    d.move('a1', 3, 0);
    d.move('a2', 1, 1);
    d.move('a1', 0, 1);
    d.move('a2', 1, 0);
    expect(d.met('mirror')).toBe(true);
  });

  it('eigenvectors: 45° is doubled, −45° keeps its length, 0° turns away', () => {
    const d = drive(demo('eigenvectors'));
    d.move('v', 1, 0);
    expect(d.met('double')).toBe(false);
    d.move('v', 1, 1);
    expect(d.met('double')).toBe(true);
    expect(d.met('same')).toBe(false);
    d.move('v', 1, -1);
    expect(d.met('same')).toBe(true);
  });

  it('order: only one order gives each outline', () => {
    const d = drive(demo('order'));
    d.press('stretch');
    d.run(1);
    d.press('turn');
    d.run(1);
    expect(d.met('first')).toBe(false);
    d.press('reset');
    d.press('turn');
    d.run(1);
    d.press('stretch');
    expect(d.met('first')).toBe(false); // still moving
    d.run(1);
    expect(d.met('first')).toBe(true);
    d.press('reset');
    d.press('stretch');
    d.run(1);
    d.press('turn');
    d.run(1);
    expect(d.met('second')).toBe(true);
  });

  it('flow: the real part decides in or out, the imaginary part the turning', () => {
    const d = drive(demo('flow'));
    d.slide('a', -0.4);
    expect(d.met('spiral')).toBe(false);
    d.slide('b', 1.5);
    expect(d.met('spiral')).toBe(true);
    d.slide('a', 0);
    expect(d.met('circle')).toBe(true);
    d.slide('a', -0.4);
    d.slide('b', 0);
    expect(d.met('straight')).toBe(true);
    d.run(3);
  });
});
