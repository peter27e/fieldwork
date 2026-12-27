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
    press: (id: string) => d.buttons!.find((b) => b.id === id)!.run(),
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
function drawing(d: Demo): { lines: [number, number][][]; dots: [number, number][]; circles: { at: [number, number]; r: number }[] } {
  const out: ReturnType<typeof drawing> = { lines: [], dots: [], circles: [] };
  const finite = (...v: number[]): void => expect(v.every(Number.isFinite)).toBe(true);
  d.draw({
    half: [5, 2.8125],
    line: (pts: [number, number][]) => { finite(...pts.flat()); out.lines.push(pts); },
    arrow: (a: [number, number], b: [number, number]) => finite(...a, ...b),
    circle: (at: [number, number], r: number) => { finite(...at, r); out.circles.push({ at, r }); },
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

describe('Strings: vibrations as particles', () => {
  it('notes: overtone n costs n steps; level N has as many particles as there are ways to write N as a sum', () => {
    const d = demo('notes');
    const t = drive(d);
    /** All ways to write N as a sum of whole numbers, the largest first. */
    const sums = (N: number, most = N): number[][] => (N === 0 ? [[]] : Array.from({ length: Math.min(N, most) }, (_, i) => i + 1).flatMap((k) => sums(N - k, k).map((rest) => [k, ...rest])));
    expect([1, 2, 3, 4, 5].map((N) => sums(N).length)).toEqual([1, 2, 3, 5, 7]);
    expect(t.numbers('level')).toEqual([0]);
    expect(t.numbers('mass²')).toEqual([-1]); // without any vibration: the tachyon of 26 dimensions
    for (const N of [3, 4, 5]) {
      const all = sums(N);
      all.forEach((way, i) => {
        expect(t.met('three')).toBe(N > 3);
        expect(t.met('four')).toBe(N > 4);
        t.press('silence');
        // in any order
        for (const k of i % 2 ? way : [...way].reverse()) t.press(`add${k}`);
        expect(t.numbers('level')).toEqual([N]);
        expect(t.numbers('mass²')).toEqual([N - 1]);
        expect(t.numbers('particles found here')).toEqual([i + 1, all.length]);
      });
    }
    expect([t.met('three'), t.met('four')]).toEqual([true, true]);
    // found again: not counted twice; and the ladder ends at 5
    t.press('silence');
    for (const k of [2, 1]) t.press(`add${k}`);
    expect(t.numbers('particles found here')).toEqual([3, 3]);
    t.press('add3');
    expect(t.numbers('level')).toEqual([3]);
  });

  it('notes: the string swings in the picture, the wider the more is in it, and stands still without vibrations', () => {
    const d = demo('notes');
    const t = drive(d);
    const width = (): number => {
      let most = 0;
      t.run(6, () => { most = Math.max(most, ...drawing(d).lines.filter((l) => l.length > 40).flat().map(([, y]) => y)); });
      return most;
    };
    const still = width();
    t.press('add1');
    const one = width() - still;
    expect(one).toBeGreaterThan(0.1);
    t.press('add1');
    // twice the energy in the same overtone: √2 times as far
    expect((width() - still) / one).toBeCloseTo(Math.SQRT2, 1);
  });

  it('notes: overtone n swings in place, with free ends and n spots at rest, n times as fast as the lowest one', () => {
    for (const n of [1, 2, 3, 5]) {
      const d = demo('notes');
      const t = drive(d);
      const string = (): number[] => drawing(d).lines.find((l) => l.length > 40)!.map(([, y]) => y);
      const middle = string()[0]!;
      t.press(`add${n}`);
      const ends: number[] = [];
      // one period of the lowest overtone is 3 s
      t.run(3, () => {
        const y = string().map((v) => v - middle);
        y.forEach((v, i) => expect(v).toBeCloseTo(y[0]! * Math.cos((n * Math.PI * i) / (y.length - 1)), 9));
        ends.push(y[0]!);
      });
      const turned = ends.filter((v, i) => i > 0 && v >= 0 !== ends[i - 1]! >= 0).length;
      expect(turned, `overtone ${n}`).toBe(2 * n);
      expect(Math.min(...ends)).toBeCloseTo(-Math.max(...ends), 2);
    }
  });

  it('dimensions: whatever takes part, what is left of the sum comes near −1/12, and 26 dimensions fit', () => {
    const d = demo('dimensions');
    const t = drive(d);
    expect(t.met('rest')).toBe(false);
    for (const m of [1, 2, 3, 8, 20]) {
      t.slide('overtones', m);
      // closed form of Σ n·e^(−n/m), and its rest beside the area under the curve, m²
      const S = 1 / (4 * Math.sinh(1 / (2 * m)) ** 2);
      near(t.numbers('sum of all overtones')[0]!, S);
      near(t.numbers('area under the curve')[0]!, m ** 2);
      expect(Math.abs(t.numbers('what is left')[0]! - (S - m * m)), `${m}`).toBeLessThan(6e-5); // four digits are shown
      expect(t.met('rest'), `${m}`).toBe(m > 2.24); // the rest is −1/12 + 1/(240·m²): within 1 % from there on
    }
    for (let D = 4; D <= 30; D++) {
      t.slide('dimensions', D);
      expect(t.met('massless'), `${D}`).toBe(D === 26);
      // what is shown is rounded to three digits
      expect(Math.abs(t.numbers('one vibration')[0]! - (1 - (D - 2) / 24))).toBeLessThan(6e-3);
    }
    // with a wrong rest another number would seem to fit
    t.slide('overtones', 1);
    t.slide('dimensions', 27);
    expect(t.met('massless')).toBe(false);
  });
});

describe('Strings: hidden directions', () => {
  it('rolled: a wave needs energy like n/R, winding like w·R, and two circles give the same two', () => {
    const d = demo('rolled');
    const t = drive(d);
    for (const [R, n, w] of [[2, 1, 2], [0.5, 2, 1], [1.25, 3, 0], [4, 0, 4]] as const) {
      t.slide('radius', R);
      t.slide('waves', n);
      t.slide('turns', w);
      near(t.numbers('waves round it')[0]!, n / R);
      near(t.numbers('turns round it')[0]!, w * R);
      expect(t.numbers('partner')).toEqual([expect.closeTo(1 / R, 2)]);
    }
    const found: string[] = [];
    for (const R of [0.25, 0.5, 1, 2, 4]) for (let n = 0; n <= 4; n++) for (let w = 0; w <= 4; w++) {
      t.slide('radius', R);
      t.slide('waves', n);
      t.slide('turns', w);
      if (t.met('wide')) found.push(`wide ${R} ${n} ${w}`);
      if (t.met('narrow')) found.push(`narrow ${R} ${n} ${w}`);
    }
    // each wide one has a narrow partner with n and w changed over
    expect(found.sort()).toEqual(['narrow 0.25 1 2', 'narrow 0.5 2 1', 'wide 2 1 2', 'wide 4 2 1'].sort());
  });

  it('rolled: the circle is drawn to scale, with n waves on it', () => {
    const d = demo('rolled');
    const t = drive(d);
    const radius = (R: number): number => {
      t.slide('radius', R);
      return Math.max(...drawing(d).circles.map((c) => c.r));
    };
    expect(radius(4) / radius(1)).toBeCloseTo(4, 9);
    expect(radius(0.5) / radius(1)).toBeCloseTo(0.5, 9);
    expect(radius(5)).toBeLessThan(2.8);
  });

  it('shape: the shadow of a cube is a square, a regular hexagon, or something between', () => {
    const d = demo('shape');
    const t = drive(d);
    const go = (turn: number, tilt: number): void => { t.slide('turn', turn); t.slide('tilt', tilt); };
    const edges = (): number[] => t.numbers('edges in the shadow').map((x) => x / 100);
    const rad = Math.PI / 180;
    for (const [a, b] of [[20, 30], [70, 10], [45, 60]] as const) {
      go(a, b);
      // lengths of the shadows of the three edges, for a cube turned about the vertical and then tilted
      const want = [Math.hypot(Math.cos(a * rad), Math.sin(a * rad) * Math.sin(b * rad)), Math.cos(b * rad), Math.hypot(Math.sin(a * rad), Math.cos(a * rad) * Math.sin(b * rad))];
      edges().forEach((x, i) => expect(Math.abs(x - want[i]!)).toBeLessThan(0.006)); // whole percent are shown
      expect([t.met('square'), t.met('hexagon')]).toEqual([false, false]);
    }
    for (const [a, b] of [[0, 0], [90, 0], [0, 90], [90, 90]] as const) { go(a, b); expect(t.met('square'), `${a} ${b}`).toBe(true); }
    for (const [a, b] of [[45, 0], [2, 0], [0, 88]] as const) { go(a, b); expect(t.met('square'), 'a rectangle').toBe(false); }
    go(20, 35);
    expect(t.met('hexagon'), 'only one of the edges has the right length').toBe(false);
    go(45, 35);
    expect([t.met('square'), t.met('hexagon')]).toEqual([false, true]);
    // seen along its diagonal the outline has six corners equally far from the middle
    go(45, Math.atan(Math.SQRT1_2) / rad);
    const far = drawing(d).dots.map(([x, y]) => Math.hypot(x + 0, y)).sort((p, q) => q - p);
    expect(far).toHaveLength(8);
    expect(far[5]! / far[0]!).toBeCloseTo(1, 6);
    expect(far[6]!).toBeLessThan(1e-9);
  });

  it('shape: a cube with four dimensions has 16 corners and 32 edges; seen along the fourth it looks like an ordinary one', () => {
    const d = demo('shape');
    const t = drive(d);
    const picture = (): string => [...new Set(drawing(d).dots.map(([x, y]) => `${Math.round(1e6 * x) + 0},${Math.round(1e6 * y) + 0}`))].sort().join(' ');
    t.slide('turn', 30);
    t.slide('tilt', 25);
    const cube = picture();
    expect(cube.split(' ')).toHaveLength(8);
    expect(drawing(d).lines).toHaveLength(12);
    expect(t.numbers('corners')).toEqual([8]);
    t.press('more');
    expect(t.numbers('corners')).toEqual([16]);
    expect(drawing(d).lines).toHaveLength(32);
    expect(t.met('fourth')).toBe(false);
    expect(picture().split(' ')).toHaveLength(16);
    // its edges are as long as those of the others, so in the shadow the squares of all four add up to 2, as for the cube with three
    const total = (): number => t.numbers('edges in the shadow').reduce((sum, x) => sum + (x / 100) ** 2, 0);
    for (const c of [5, 30, 60]) {
      t.slide('fourth', c);
      expect(t.numbers('edges in the shadow')).toHaveLength(4);
      expect(t.numbers('edges in the shadow')[3]! / 100).toBeCloseTo(Math.sin((c * Math.PI) / 180), 1);
      expect(Math.abs(total() - 2), `${c}`).toBeLessThan(0.04); // whole percent: at most 4 · 2 · 0.005
      expect(t.met('fourth'), `${c}`).toBe(false);
    }
    t.slide('fourth', 0);
    expect(t.met('fourth')).toBe(true);
    expect(picture()).toBe(cube);
    // all of it stays in the picture, however it is turned
    for (const a of [0, 30, 60, 90]) for (const b of [0, 35, 90]) for (const c of [0, 30, 60]) {
      t.slide('turn', a);
      t.slide('tilt', b);
      t.slide('fourth', c);
      for (const [x, y] of drawing(d).dots) { expect(Math.abs(x)).toBeLessThan(4.9); expect(Math.abs(y)).toBeLessThan(2.75); }
    }
    t.slide('fourth', 0);
    t.press('more');
    expect([t.numbers('corners'), t.met('fourth')]).toEqual([[8], false]);
    // whoever turns through the fourth direction means the cube that has one
    t.slide('fourth', 20);
    expect(t.numbers('corners')).toEqual([16]);
  });
});

/** The circle of directions in `waves`, from what is drawn. */
function circleOf(d: Demo): [[number, number], number] {
  let found: [[number, number], number] = [[0, 0], 0];
  const nothing = (): void => {};
  d.draw({ half: [5, 2.8125], line: nothing, arrow: nothing, dot: nothing, text: nothing, circle: (c: [number, number], r: number) => { if (r > found[1]) found = [c, r]; } } as unknown as Painter);
  return found;
}
