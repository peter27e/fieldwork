import { describe, expect, it } from 'vitest';
import { CAPTIONS, DARK, END, LANDMARKS, SIZES, captionAt, heightAt, stillAt } from '../../src/modes/strings/intro/journey';

const times = Array.from({ length: 4001 }, (_, i) => (i * END) / 4000);
/** Share of the picture's height that a thing of this size takes at the time t. */
const share = (size: number, t: number): number => size / 10 ** heightAt(t);
const middle = (id: string): number => {
  const c = CAPTIONS.find((x) => x.id === id)!;
  return (c.from + c.to) / 2;
};

describe('the film from a diamond to a string', () => {
  it('takes about half a minute and only ever goes deeper, without a jump', () => {
    expect(END).toBeGreaterThan(28);
    expect(END).toBeLessThan(37);
    for (let i = 1; i < times.length; i++) {
      const by = heightAt(times[i]!) - heightAt(times[i - 1]!);
      expect(by, `at ${times[i]}`).toBeLessThan(0);
      // faster than seven powers of ten a second nobody can follow
      expect(by / (END / 4000), `at ${times[i]}`).toBeGreaterThan(-7);
    }
  });

  it('stands still before its beginning and after its end', () => {
    expect([heightAt(-1), heightAt(END + 1)]).toEqual([heightAt(0), heightAt(END)]);
  });

  it('starts and stops softly: the speed itself has no jumps either', () => {
    const h = 1e-4;
    const speed = (t: number): number => (heightAt(t + h) - heightAt(t - h)) / (2 * h);
    for (let i = 2; i < times.length - 1; i++) expect(Math.abs(speed(times[i]!) - speed(times[i - 1]!)), `at ${times[i]}`).toBeLessThan(0.25);
  });

  it('leaves every text on screen long enough to read it, one at a time', () => {
    CAPTIONS.forEach((c, i) => {
      // subtitles are made for 17 to 20 letters a second; and half a second to notice them
      expect(c.to - c.from, c.text).toBeGreaterThanOrEqual(0.5 + c.text.length / 20);
      if (i > 0) expect(c.from).toBeGreaterThanOrEqual(CAPTIONS[i - 1]!.to);
      expect(captionAt((c.from + c.to) / 2)).toEqual({ caption: c, light: 1 });
      expect(captionAt(c.from).light).toBe(0);
      expect(captionAt(c.to).light).toBeLessThan(1e-9);
    });
    expect(CAPTIONS.at(-1)!.to).toBeLessThanOrEqual(END);
    expect(captionAt(0)).toEqual({ caption: null, light: 0 });
  });

  it('shows what each text speaks of, in a good size', () => {
    for (const [id, size] of [['stone', SIZES.stone], ['atom', SIZES.atom], ['nucleus', SIZES.nucleus], ['quarks', SIZES.proton], ['edge', DARK.from], ['string', SIZES.string], ['unconfirmed', SIZES.string]] as const) {
      if (id === 'quarks') continue; // the text begins with the whole proton and ends at a point, see below
      expect(share(size, middle(id)), id).toBeGreaterThan(0.3);
      expect(share(size, middle(id)), id).toBeLessThan(0.75);
    }
    const quarks = CAPTIONS.find((c) => c.id === 'quarks')!;
    expect(share(SIZES.proton, quarks.from + 0.8)).toBeGreaterThan(0.4);
    expect(share(SIZES.proton, quarks.from + 0.8)).toBeLessThan(0.8);
    expect(share(SIZES.proton, quarks.to)).toBeGreaterThan(100);
    // several atoms of the lattice at once: neighbours are 0.154 nm apart
    expect(share(1.54e-10, middle('lattice'))).toBeGreaterThan(0.05);
    expect(share(1.54e-10, middle('lattice'))).toBeLessThan(0.15);
    // the text about the dark while it is dark
    const dark = CAPTIONS.find((c) => c.id === 'dark')!;
    for (const t of [dark.from, dark.to]) {
      expect(heightAt(t)).toBeLessThan(Math.log10(DARK.from) + 0.5);
      expect(heightAt(t)).toBeGreaterThan(Math.log10(DARK.to) + 1);
    }
  });

  it('says what is so', () => {
    const text = (id: string): string => CAPTIONS.find((c) => c.id === id)!.text;
    // diamond: cells of 0.3567 nm; nearest rows of atoms along [110] have a/√2 from atom to atom
    const inRow = SIZES.stone / (3.567e-10 / Math.SQRT2);
    expect(inRow / 1e6).toBeCloseTo(39.6, 1);
    expect(text('lattice')).toContain('40 million');
    // an atom in diamond is as wide as the way to its neighbour, and a carbon nucleus has a radius of 2.47 fm (its charge)
    expect(SIZES.atom).toBe(1.54e-10);
    expect(SIZES.nucleus).toBe(4.94e-15);
    expect(SIZES.atom / SIZES.nucleus / 1e4).toBeCloseTo(3.1, 1);
    expect(text('nucleus')).toContain('30\u202f000 times');
    expect(SIZES.proton).toBe(1.68e-15); // charge radius 0.84 fm
    // the best limits on the size of a quark: 4.3·10⁻¹⁹ m (ZEUS 2016); the LHC sees to about 10⁻¹⁹ m and a little below
    expect(DARK).toEqual({ from: 1e-19, to: 1e-35 });
    expect(Math.round(Math.log10(DARK.from / DARK.to))).toBe(16);
    // from a person (1.7 m) to Proxima Centauri (4.02·10¹⁶ m); "stars", because the nearest single one is the Sun
    expect(Math.round(Math.log10(4.02e16 / 1.7))).toBe(16);
    expect(text('dark')).toMatch(/16 powers of ten.*as many as from you to the nearest stars\./);
    expect(text('unconfirmed')).toMatch(/no experiment has confirmed/i);
    // the length of strings, if there are any, is an estimate near the Planck length, 1.6·10⁻³⁵ m
    expect(SIZES.string).toBe(DARK.to);
  });

  it('has its landmarks in order, with the dark at the end', () => {
    const p = LANDMARKS.map((l) => l.power);
    expect([...p].sort((a, b) => b - a)).toEqual(p);
    expect(p[0]).toBe(Math.log10(SIZES.stone));
    expect(p.at(-1)).toBe(-35);
    expect(LANDMARKS.every((l) => l.power >= heightAt(END) - 1 && l.power <= heightAt(0) + 1)).toBe(true);
  });
});

describe('the same film for people who do not want to see it move', () => {
  it('stands still while a text is there, and changes only in the dark', () => {
    for (const c of CAPTIONS) {
      const all = [c.from, (c.from + c.to) / 2, c.to].map((t) => stillAt(t).height);
      expect(new Set(all).size, c.id).toBe(1);
      expect(stillAt((c.from + c.to) / 2).light, c.id).toBe(1);
    }
    let changes = 0;
    for (let i = 1; i < times.length; i++) {
      const [a, b] = [stillAt(times[i - 1]!), stillAt(times[i]!)];
      if (a.height === b.height) continue;
      changes++;
      expect(Math.min(a.light, b.light), `at ${times[i]}`).toBeLessThan(0.1);
    }
    expect(changes).toBeGreaterThan(6);
    // what it shows is what the film shows with the same text
    for (const id of ['stone', 'atom', 'nucleus', 'quarks', 'string']) expect(stillAt(middle(id)).height).toBe(heightAt(middle(id)));
  });
});
