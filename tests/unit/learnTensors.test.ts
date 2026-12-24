import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { TENSORS_CHAPTER } from '../../src/modes/tensors/learn/learn';
import type { Demo } from '../../src/ui/learnTypes';
import type { Painter } from '../../src/ui/demoKit';

/** Drives a demo the way the page does: handles, sliders and buttons, never its inner state. */
function drive(d: Demo) {
  return {
    move: (id: string, x: number, y: number) => d.handles!.find((h) => h.id === id)!.set([x, y]),
    at: (id: string) => d.handles!.find((h) => h.id === id)!.get(),
    slide: (id: string, v: number) => d.params!.find((p) => p.id === id)!.set(v),
    press: (id: string) => d.buttons!.find((b) => b.id === id)!.run(),
    run: (seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { d.tick!(1 / 60); each?.(); } },
    met: (id: string) => d.tasks.find((t) => t.id === id)!.met(),
    /** All numbers of one line of the read-out. */
    numbers: (label: string) => [...d.readout().find(([k]) => k === label)![1].replaceAll('−', '-').replaceAll(',', '').matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0])),
  };
}
const demo = (page: string): Demo => TENSORS_CHAPTER.pages.find((p) => p.id === page)!.demo!();
const RAD = Math.PI / 180;
// what is read is rounded to three digits, so half a unit of the last one: relative 0.5 %
const ROUNDED = 0.005;
const near = (got: number, want: number, off = Math.max(1e-9, ROUNDED * Math.abs(want))): void => expect(Math.abs(got - want), `${got} instead of ${want}`).toBeLessThanOrEqual(off);

/** A painter that only checks that what is drawn is finite. */
function checkDrawing(d: Demo): void {
  const bad: string[] = [];
  const check = (what: string, ...v: number[]) => { if (!v.every(Number.isFinite)) bad.push(what); };
  d.draw({
    half: [5, 2.8125],
    line: (pts: [number, number][]) => check('line', ...pts.flat()),
    arrow: (a: [number, number], b: [number, number]) => check('arrow', ...a, ...b),
    circle: (c: [number, number], r: number) => check('circle', ...c, r),
    dot: (p: [number, number]) => check('dot', ...p),
    text: (_: string, p: [number, number]) => check('text', ...p),
  } as unknown as Painter);
  expect(bad).toEqual([]);
}

describe('Tensors chapter', () => {
  const pages = TENSORS_CHAPTER.pages.map((p) => [p.id, p] as const);

  it.each(pages)('%s: a demo that is not solved from the start, and questions that explain themselves', (_, p) => {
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
    checkDrawing(d);
  });

  it.each(pages)('%s: stays finite wherever its handles and sliders are put', (_, p) => {
    const d = p.demo!();
    const ends = (d.params ?? []).flatMap((q) => [q.min, q.max].map((v) => () => q.set(v)));
    const spots = (d.handles ?? []).flatMap((h) => ([[0, 0], [-9, 9], [9, -9], [0.001, 0], ...(d.handles ?? []).map((o) => o.get())] as [number, number][]).map((q) => () => h.set([...q])));
    for (const act of [...ends, ...spots, ...(d.buttons ?? []).map((b) => () => b.run())]) {
      act();
      d.tick?.(0.1);
      for (const [k, value] of d.readout()) expect(value, k).not.toMatch(/NaN|undefined|Infinity/);
      checkDrawing(d);
    }
  });

  it('the right answer is not always in the same place', () => {
    const where = pages.flatMap(([, p]) => p.quiz!.map((q) => q.options.findIndex((o) => o.right)));
    for (const i of [0, 1, 2]) expect(where.filter((x) => x === i).length / where.length, `place ${i + 1}`).toBeGreaterThan(0.2);
  });

  it('arrow: the length stays 3 in any axes; Pythagoras alone does not', () => {
    const d = demo('arrow');
    const t = drive(d);
    const o = t.at('e1')[0] - 1; // where both axes start
    const y = t.at('e1')[1];
    t.move('e1', o + 0.8, y + 0.6); // along the arrow (2.4, 1.8)
    expect(t.met('one')).toBe(true);
    near(t.numbers('components')[0]!, 3);
    near(t.numbers('length with the metric')[0]!, 3);
    t.move('e1', o + 0.5, y);
    t.move('e2', o + 0.5, y + 0.3); // a = (2.4 − 0.5·6)/0.5 = −1.2, b = 1.8/0.3 = 6
    near(t.numbers('components')[0]!, -1.2);
    near(t.numbers('components')[1]!, 6);
    expect(t.met('wrong')).toBe(true);
    near(t.numbers('length with the metric')[0]!, 3);
  });

  it('cut: pull and shear are those of the formula for the plane, and the tasks are at the main directions and 45° from them', () => {
    const d = demo('cut');
    const t = drive(d);
    const [cx, cy] = [-0.6, 0];
    const turn = (deg: number): void => t.move('n', cx + 2 * Math.cos(deg * RAD), cy + 2 * Math.sin(deg * RAD));
    for (const deg of [0, 20, 77, 130]) {
      turn(deg);
      const a = 2 * deg * RAD;
      near(t.numbers('pull (+) or push (−)')[0]!, 40 + 60 * Math.cos(a) + 45 * Math.sin(a), 0.5);
      near(t.numbers('shear')[0]!, Math.abs(-60 * Math.sin(a) + 45 * Math.cos(a)), 0.5);
    }
    const main = (0.5 * Math.atan2(45, 60)) / RAD;
    turn(main);
    expect(t.met('clean')).toBe(true);
    expect(t.met('most')).toBe(false);
    turn(main + 45);
    expect(t.met('most')).toBe(true);
    near(t.numbers('shear')[0]!, 75);
  });

  it('mohr: the sum of the pulls stays, no shear in the main directions, a point for equal pulls', () => {
    const d = demo('mohr');
    const t = drive(d);
    const main = 0.5 * Math.atan2(45, 60);
    t.move('turn', -2.7 + 2 * Math.cos(main), 2 * Math.sin(main));
    expect(t.met('main')).toBe(true);
    expect(t.numbers('in your axes: pulls')).toEqual([115, -35]);
    near(t.numbers('sum of the pulls')[0]!, 80);
    // von Mises in the plane: √(σ₁² − σ₁·σ₂ + σ₂²)
    near(t.numbers('von Mises')[0]!, Math.sqrt(115 ** 2 + 115 * 35 + 35 ** 2));
    t.slide('s', 0);
    t.slide('x', -80);
    t.slide('y', -80);
    expect(t.met('point')).toBe(true);
    near(t.numbers('von Mises')[0]!, 80);
  });

  it('inertia: two weights on a slanted rod, and L along the axle again with a second rod', () => {
    const d = demo('inertia');
    const t = drive(d);
    const [m, w, own] = [5, 2, (5 * 0.05 ** 2) / 6]; // kg, rad/s, each cube about its own middle
    t.move('weight', -2.2 + 2 * Math.cos(50 * RAD), 2 * Math.sin(50 * RAD));
    const [x, y] = [0.2 * Math.cos(50 * RAD), 0.2 * Math.sin(50 * RAD)];
    const L = [-2 * m * x * y * w, 2 * (m * x * x + own) * w] as const;
    near(t.numbers('|L|')[0]!, Math.hypot(...L));
    near(t.numbers('L leans away by')[0]!, Math.atan2(Math.abs(L[0]), L[1]) / RAD);
    expect(t.met('lean')).toBe(true);
    expect(t.met('cross')).toBe(false);
    t.press('cross');
    expect(t.met('cross')).toBe(true);
    near(t.numbers('about the axle, I_yy')[0]!, 2 * m * 0.04 + 4 * own);
  });

  it('flip: only the middle edge turns over; energy and |L| stay', () => {
    const d = demo('flip');
    const t = drive(d);
    t.press('middle');
    const before = [t.numbers('|L|')[0], t.numbers('energy')[0]];
    t.run(12);
    expect(t.met('flip')).toBe(true);
    expect([t.numbers('|L|')[0], t.numbers('energy')[0]]).toEqual(before);
    for (const axis of ['small', 'large']) {
      t.press(axis);
      t.slide('off', 10);
      t.run(7.9);
      expect(t.met('calm')).toBe(false);
      t.run(0.2);
      expect(t.met('calm'), axis).toBe(true);
      expect(t.numbers('turned over')).toEqual([0]);
    }
  });

  it('top: goes round in the time of the formula when fast, falls when slow', () => {
    const d = demo('top');
    const t = drive(d);
    t.slide('spin', 200);
    // m·g·r/(I₃·ω), the rim holds all the mass
    const once = (2 * Math.PI * 0.5 * 0.06 ** 2 * 200) / (0.5 * 9.81 * 0.08);
    near(t.numbers('once round takes, if fast')[0]!, once);
    t.run(3.1);
    expect(t.met('slow')).toBe(true);
    expect(t.met('fall')).toBe(false);
    t.slide('spin', 20);
    t.run(3);
    expect(t.met('fall')).toBe(true);
    expect(t.met('slow')).toBe(false);
  });

  it('map: great circles, and both ways alike along a meridian and the equator', () => {
    const d = demo('map');
    const t = drive(d);
    const K = t.at('a')[1] / 38; // the first place starts at 38° north
    const put = (a: [number, number], b: [number, number]): void => { t.move('a', a[0] * K, a[1] * K); t.move('b', b[0] * K, b[1] * K); };
    const R = 6371;
    // rounded to whole kilometres
    put([-60, 60], [60, 60]);
    near(t.numbers('shortest way')[0]!, R * Math.acos(0.75 + 0.25 * Math.cos(120 * RAD)), 1);
    near(t.numbers('straight on the map')[0]!, R * 0.5 * 120 * RAD, 1);
    near(t.numbers('1° east at the first place')[0]!, (R * RAD) / 2);
    expect(t.met('detour')).toBe(false); // 1.21 times
    put([-80, 75], [80, 75]);
    expect(t.met('detour')).toBe(false); // 41.4° against 2·asin(cos 75°·sin 80°) = 29.5°: 1.40 times
    put([-90, 80], [90, 80]);
    expect(t.met('detour')).toBe(true); // over the pole, 20° instead of 31.3°
    for (const [a, b] of [[[20, -40], [20, 30]], [[-50, 0], [40, 0]]] as [[number, number], [number, number]][]) {
      put(a, b);
      expect(t.met('same')).toBe(true);
      expect(t.numbers('shortest way')).toEqual(t.numbers('straight on the map'));
    }
  });

  it('triangle: excess, enclosed curvature and the turn of the arrow are the same angle', () => {
    const d = demo('curvature');
    const t = drive(d);
    t.press('carry');
    t.run(3.1);
    near(t.numbers('arrow turned')[0]!, t.numbers('curvature inside')[0]!);
    near(t.numbers('more than 180° by')[0]!, t.numbers('curvature inside')[0]!);
    // small: the area over R² is the excess, 0.3·0.35/2/2.35² = 0.0095 = 0.54° and a little more
    t.move('c', -1.4, 0.35);
    t.move('a', -1.4 - 0.2, 0);
    t.move('b', -1.4 + 0.2, 0);
    expect(t.met('flat')).toBe(true);
  });

  it('triangle: one eighth of the ball turns the arrow by 90°', () => {
    const d = demo('curvature');
    const t = drive(d);
    // the corner towards the eye and two near the rim, which can be reached up to 0.995·R only: a little less than an eighth, so the angle at the front is made larger
    const r = 0.995 * 2.35;
    t.slide('way', 100);
    let best = false;
    t.move('a', -1.4, 0);
    t.move('b', -1.4 + r, 0);
    for (let deg = 90; deg <= 140 && !best; deg += 1) {
      t.move('c', -1.4 + r * Math.cos(deg * RAD), r * Math.sin(deg * RAD));
      best = t.met('quarter');
    }
    expect(best).toBe(true);
    near(t.numbers('angles together')[0]!, 270, 2);
  });
});
