import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { STRINGS_CHAPTER } from '../../src/modes/strings/learn/learn';
import type { Demo } from '../../src/ui/learnTypes';
import type { Painter } from '../../src/ui/demoKit';

/** Drives a demo the way the page does: handles and sliders, never its inner state. */
function drive(d: Demo) {
  return {
    move: (id: string, x: number, y: number) => d.handles!.find((h) => h.id === id)!.set([x, y]),
    at: (id: string) => d.handles!.find((h) => h.id === id)!.get(),
    slide: (id: string, v: number) => d.params!.find((p) => p.id === id)!.set(v),
    slider: (id: string) => d.params!.find((p) => p.id === id)!.get(),
    run: (seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { d.tick!(1 / 60); each?.(); } },
    met: (id: string) => d.tasks.find((t) => t.id === id)!.met(),
    /** All numbers of one line of the read-out. */
    numbers: (label: string) => [...d.readout().find(([k]) => k === label)![1].replaceAll('−', '-').matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0])),
  };
}
const demo = (page: string): Demo => STRINGS_CHAPTER.pages.find((p) => p.id === page)!.demo!();
// what is read is rounded to three digits, so half a unit of the last one: relative 0.5 %
const near = (got: number, want: number): void => expect(Math.abs(got - want), `${got} instead of ${want}`).toBeLessThanOrEqual(Math.max(1e-9, 0.005 * Math.abs(want)));

/** What a demo draws, in its own units. */
function drawing(d: Demo): { lines: [number, number][][]; dots: [number, number][] } {
  const out: ReturnType<typeof drawing> = { lines: [], dots: [] };
  const finite = (...v: number[]): void => expect(v.every(Number.isFinite)).toBe(true);
  d.draw({
    half: [5, 2.8125],
    line: (pts: [number, number][]) => { finite(...pts.flat()); out.lines.push(pts); },
    arrow: (a: [number, number], b: [number, number]) => finite(...a, ...b),
    circle: (c: [number, number], r: number) => finite(...c, r),
    dot: (p: [number, number]) => { finite(...p); out.dots.push(p); },
    text: (_: string, p: [number, number]) => finite(...p),
  } as unknown as Painter);
  return out;
}

describe('Strings chapter', () => {
  it.each(STRINGS_CHAPTER.pages.map((p) => [p.id, p] as const))('%s: a demo that is not solved from the start, and questions that explain themselves', (_, p) => {
    expect(p.quiz!.length).toBeGreaterThanOrEqual(2);
    for (const q of p.quiz!) {
      expect(q.options.length, q.question).toBeGreaterThanOrEqual(3);
      expect(q.options.filter((o) => o.right).length, q.question).toBe(1);
      for (const o of q.options) expect(o.why.length, o.text).toBeGreaterThan(10);
    }
    const d = p.demo!();
    expect(d.tasks.length).toBeGreaterThan(0);
    for (const t of d.tasks) {
      expect(t.met(), `${t.id} must not be solved from the start`).toBe(false);
      for (const m of t.text.matchAll(/\$([^$]+)\$/g)) expect(() => katex.renderToString(m[1]!, { throwOnError: true, strict: false })).not.toThrow();
    }
    for (const [, value] of d.readout()) expect(value).not.toMatch(/NaN|undefined|Infinity/);
    drawing(d);
  });

  it('says on its first page that nothing of it is confirmed', () => {
    expect(STRINGS_CHAPTER.pages[0]!.text).toMatch(/no experiment/i);
  });

  it('tension: a string always pulls with its tension and holds it times its length, a rubber band pulls the harder the longer it is', () => {
    const d = demo('tension');
    const t = drive(d);
    // it can neither be pushed together nor pulled out of the picture; the two limits give the scale
    t.move('end', -99, 0);
    expect(t.numbers('length')).toEqual([1]);
    const least = t.at('end')[0];
    t.move('end', 99, 0);
    expect(t.numbers('length')).toEqual([5]);
    const most = t.at('end')[0];
    expect(most).toBeLessThan(5);
    const go = (L: number): void => t.move('end', least + ((most - least) * (L - 1)) / 4, 0);
    for (const L of [1.5, 3, 4.5]) {
      go(L);
      near(t.numbers('length')[0]!, L);
      const [F, E] = t.numbers('string') as [number, number];
      near(F, 2);
      near(E, 2 * L); // work against a constant pull
      // rest length 1 m, 2 N per metre more: the work is the area of a triangle
      const [f, e] = t.numbers('rubber band') as [number, number];
      near(f, 2 * (L - 1));
      near(e, (L - 1) ** 2);
    }
    // they pull alike at 2 m, and hold the same energy where 2·L = (L − 1)², at 2 + √3 m
    go(2);
    expect([t.met('pull'), t.met('energy')]).toEqual([true, false]);
    go(2 + Math.sqrt(3));
    expect([t.met('pull'), t.met('energy')]).toEqual([false, true]);
  });

  it('waves: a spot moves with the mean of its two directions', () => {
    const d = demo('waves');
    const t = drive(d);
    const put = (id: string, degrees: number): void => {
      const [c, r] = circleOf(d);
      t.move(id, c[0] + 5 * r * Math.cos((degrees * Math.PI) / 180), c[1] + 5 * r * Math.sin((degrees * Math.PI) / 180)); // from anywhere, it stays on the circle
      const p = t.at(id);
      expect(Math.hypot(p[0] - c[0], p[1] - c[1])).toBeCloseTo(r, 9);
    };
    for (const [a, b] of [[10, 70], [0, 90], [200, 330]] as const) {
      put('left', a);
      put('right', b);
      near(t.numbers('speed')[0]!, Math.abs(Math.cos((((a - b) / 2) * Math.PI) / 180)));
      expect([t.met('still'), t.met('light')]).toEqual([false, false]);
    }
    put('left', 30);
    put('right', 210);
    expect([t.met('still'), t.met('light')]).toEqual([true, false]);
    put('right', 30);
    expect([t.met('still'), t.met('light')]).toEqual([false, true]);
  });

  it('tips: in a flat world a wave that goes round n times against one that goes round once makes |n − 1| tips, for ever', () => {
    const d = demo('tips');
    const t = drive(d);
    for (const n of [-5, -4, -3, -2, -1, 2, 3, 4, 5]) {
      t.slide('round', n);
      expect(t.numbers('tips')).toEqual([Math.abs(n - 1)]);
      t.run(3.1, () => expect(t.numbers('tips')).toEqual([Math.abs(n - 1)]));
      // every tip is marked on the string and on the circle of velocities
      expect(drawing(d).dots).toHaveLength(2 * Math.abs(n - 1));
    }
    expect(t.met('four'), '5 − 1').toBe(true);
    t.slide('round', 1);
    expect([t.met('four'), t.met('ring')]).toEqual([false, true]);
    // a ring has no tips; it shrinks to a point and opens again
    const size = (): number => Math.max(...drawing(d).lines.sort((a, b) => b.length - a.length)[0]!.map(([x]) => x)) - Math.min(...drawing(d).lines.sort((a, b) => b.length - a.length)[0]!.map(([x]) => x));
    const seen: number[] = [];
    t.run(8, () => seen.push(size()));
    expect(Math.min(...seen)).toBeLessThan(0.1 * Math.max(...seen));
    // there is no curve that does not go round at all: the slider passes over 0
    t.slide('round', 0);
    expect(t.slider('round')).not.toBe(0);
  });

  it('tips: the string stays in the picture', () => {
    const d = demo('tips');
    const t = drive(d);
    for (const n of [-5, -2, -1, 1, 2, 5]) {
      t.slide('round', n);
      let [wide, high] = [0, 0];
      // one period in steps of a tenth of a second
      for (let i = 0; i < 70; i++) {
        d.tick!(0.1);
        for (const [x, y] of drawing(d).lines.flat()) [wide, high] = [Math.max(wide, Math.abs(x)), Math.max(high, Math.abs(y))];
      }
      expect(wide, `${n} times`).toBeLessThan(5);
      expect(high, `${n} times`).toBeLessThan(2.8);
    }
  });
});

/** The circle of directions in `waves`, from what is drawn. */
function circleOf(d: Demo): [[number, number], number] {
  let found: [[number, number], number] = [[0, 0], 0];
  const nothing = (): void => {};
  d.draw({ half: [5, 2.8125], line: nothing, arrow: nothing, dot: nothing, text: nothing, circle: (c: [number, number], r: number) => { if (r > found[1]) found = [c, r]; } } as unknown as Painter);
  return found;
}
