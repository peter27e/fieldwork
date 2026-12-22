import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { QUANTUM_CHAPTER } from '../../src/modes/quantum/learn';
import { superposition, normaliseComponents } from '../../src/physics/quantum/hydrogen';
import { ATOMIC_TIME_FS, WAVE_TIME_FS } from '../../src/physics/quantum/units';
import type { Demo } from '../../src/ui/learnTypes';
import type { Painter } from '../../src/ui/demoKit';

/** Drives a demo the way the page does: handles, sliders and buttons, never its inner state. */
function drive(d: Demo) {
  return {
    d,
    move: (id: string, x: number, y: number) => d.handles!.find((h) => h.id === id)!.set([x, y]),
    slide: (id: string, v: number) => d.params!.find((p) => p.id === id)!.set(v),
    press: (id: string) => d.buttons!.find((b) => b.id === id)!.run(),
    run: (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) d.tick!(1 / 60); },
    met: (id: string) => d.tasks.find((t) => t.id === id)!.met(),
    value: (label: string) => d.readout().find(([k]) => k === label)![1],
    number: (label: string) => Number.parseFloat(d.readout().find(([k]) => k === label)![1].replace('−', '-')),
  };
}
const demo = (page: string): Demo => QUANTUM_CHAPTER.pages.find((p) => p.id === page)!.demo!();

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

describe('Quantum chapter', () => {
  const pages = QUANTUM_CHAPTER.pages.map((p) => [p.id, p] as const);

  it.each(pages)('%s: a demo that is not solved from the start, and questions that explain themselves', (_, p) => {
    expect(p.quiz!.length).toBeGreaterThanOrEqual(2);
    for (const q of p.quiz!) {
      expect(q.options.length, q.question).toBeGreaterThanOrEqual(3);
      expect(q.options.filter((o) => o.right).length, q.question).toBe(1);
      for (const o of q.options) expect(o.why.length, o.text).toBeGreaterThan(10);
    }
    // as in the other subjects (learnDemos.test.ts): the page on the scene shows a picture of it instead of a demo
    if (p.id !== 'scene') expect(p.demo).toBeDefined();
    const d = p.demo?.();
    if (!d) return;
    expect(d.tasks.length).toBeGreaterThan(0);
    for (const t of d.tasks) expect(t.met(), `${t.id} must not be solved from the start`).toBe(false);
    for (const [, value] of d.readout()) expect(value).not.toMatch(/NaN|undefined|Infinity/);
    checkDrawing(d);
  });

  it('the right answer is not always in the same place', () => {
    const where = pages.flatMap(([, p]) => p.quiz!.map((q) => q.options.findIndex((o) => o.right)));
    for (const i of [0, 1, 2]) expect(where.filter((x) => x === i).length).toBeGreaterThan(where.length / 6);
  });

  it('distinct pages, valid TeX, scenes that are planned', () => {
    expect(new Set(pages.map(([id]) => id)).size).toBe(pages.length);
    const presets = ['slits', 'tunnel', 'bowl', 'corral', 'free', 'crossing', 'ground', 'beat', 'ring', 'rydberg', 'precession', 'resonance', 'sterngerlach'];
    for (const [id, p] of pages) {
      expect(presets, id).toContain(p.tryIt!.preset);
      for (const s of p.text.split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/g)) {
        if (s.startsWith('$')) expect(() => katex.renderToString(s.replace(/^\$+|\$+$/g, ''), { throwOnError: true, strict: false }), s).not.toThrow();
        else expect(s, id).not.toContain('$');
      }
    }
  });
});

describe('Quantum demos', () => {
  it('wave: the window chance is the integral of |ψ|², and the findings follow it', () => {
    const w = drive(demo('wave'));
    // The small hump: Gaussian with σ = 1 at −4 and a third of the probability. A window of 8 nm around it holds all of it
    // but the 6·10⁻⁵ beyond 4σ; the cross term with the other hump is 2·√2/3·e^(−8) = 3·10⁻⁴.
    w.move('window', (-4 / 12) * 4.7, 0);
    w.slide('width', 8);
    expect(Math.abs(w.number('chance in the window') - 100 / 3)).toBeLessThan(0.1); // and the readout has 3 digits
    expect(w.met('small')).toBe(true);
    expect(w.met('half')).toBe(false);
    // ±1.2σ of the big hump holds 2/3 · erf(1.2/√2) = 0.513
    w.move('window', (4 / 12) * 4.7, 0);
    w.slide('width', 2.4);
    expect(w.met('half')).toBe(true);
    expect(w.met('small')).toBe(false); // right side
    w.slide('width', 8);
    for (let i = 0; i < 20; i++) w.press('many');
    expect(w.met('many')).toBe(true);
    // 2000 draws with p = 2/3: the window counter is not exposed, so check the last finding lies on a hump
    expect(Math.abs(Math.abs(w.number('last one found at')) - 4)).toBeLessThan(5); // 5σ
    checkDrawing(w.d);
  });

  it('interference: the middle is 4·|ψ₁(0)|²·cos²(φ/2)/2, and the norm stays 1', () => {
    const w = drive(demo('phase'));
    const fs = 17.5;
    w.slide('time', fs);
    // free Gaussian, σ₀ = 1.5, centre at distance d = |3t − 6| from 0, width s(t) = σ₀·√(1 + (t/2σ₀²)²)
    const t = fs / WAVE_TIME_FS;
    const s = 1.5 * Math.sqrt(1 + (t / 4.5) ** 2);
    const one = Math.exp(-((3 * t - 6) ** 2) / (2 * s * s)) / (Math.sqrt(2 * Math.PI) * s);
    const middle = () => w.number('|ψ|² in the middle');
    for (const phi of [0, 90, 120]) {
      w.slide('phase', phi);
      // (ψ₁ + e^(iφ)ψ₂)/√2 with ψ₁(0) = ψ₂(0); exact method, so only the 3 digits of the readout
      expect(Math.abs(middle() - 2 * one * Math.cos((phi * Math.PI) / 360) ** 2)).toBeLessThan(1e-3);
    }
    // the two packets overlap with opposite momenta, so ⟨ψ₁|ψ₂⟩ is e^(−2σ²k²) ≈ 10⁻¹⁸
    expect(w.value('total probability')).toBe('100 %');
    w.slide('phase', 0);
    expect(w.met('meet')).toBe(true);
    expect(w.met('dark')).toBe(false);
    w.slide('phase', 180);
    expect(w.met('dark')).toBe(true);
    w.slide('time', 0);
    expect(w.met('dark')).toBe(false); // nothing in the middle yet is not interference
    checkDrawing(w.d);
  });

  it('packet: Δx·Δk = ½ at the start, then σ₀·√(1 + (t/2σ₀²)²) with the same momenta', () => {
    const w = drive(demo('packet'));
    for (const sigma of [0.5, 1, 3]) {
      for (const fs of [0, 40]) {
        w.slide('width', sigma);
        w.slide('time', fs);
        const t = fs / WAVE_TIME_FS;
        const want = sigma * Math.sqrt(1 + (t / (2 * sigma * sigma)) ** 2);
        // exact evolution; the readout keeps 3 significant digits (relative error 5·10⁻³)
        expect(Math.abs(w.number('width now, Δx') / want - 1)).toBeLessThan(5e-3);
        const speed = 1e-9 / (WAVE_TIME_FS * 1e-15) / 1000 / (2 * sigma);
        expect(Math.abs(w.number('speed spread') / speed - 1)).toBeLessThan(5e-3);
      }
    }
    w.slide('time', 0);
    w.slide('width', 0.6);
    expect(w.met('place')).toBe(true);
    expect(w.met('speed')).toBe(false);
    w.slide('width', 3);
    expect(w.met('speed')).toBe(true);
    w.slide('width', 1.5);
    expect(w.met('twice')).toBe(false);
    w.slide('time', 70); // twice as wide at t = 2√3·σ₀² = 7.79 = 67.3 fs
    expect(w.met('twice')).toBe(true);
    checkDrawing(w.d);
  });

  /** Plane-wave transmission (ħ = m = 1) averaged over the packet's momenta (mean 3, spread 1/(2·2)). */
  const transmitted = (V0: number, a: number): number => {
    let sum = 0;
    let weight = 0;
    for (let k = 1.5; k <= 4.5; k += 0.001) {
      const g = Math.exp(-((k - 3) ** 2) / (2 * 0.25 ** 2));
      const E = (k * k) / 2;
      const q = Math.sqrt(Math.abs(2 * (V0 - E)));
      const s = E < V0 ? Math.sinh(q * a) : Math.sin(q * a);
      sum += g / (1 + (V0 * V0 * s * s) / (4 * E * Math.abs(V0 - E) + 1e-12));
      weight += g;
    }
    return sum / weight;
  };

  it('tunnel: the share that gets through matches the plane-wave formula averaged over the packet', () => {
    const w = drive(demo('walls'));
    for (const [ratio, a] of [[1.5, 0.5], [0.6, 1], [1.5, 1.5]] as const) {
      w.slide('height', ratio);
      w.slide('width', a);
      w.press('send');
      w.run(4);
      expect(w.value('state')).toBe('finished');
      const want = 100 * transmitted(ratio * 4.5, a);
      // Grid and step: a jump in V sampled on dx = 0.05 nm shifts the effective width by at most one cell's edge and
      // dt = 0.01 gives (V·dt)²/12 ≈ 4·10⁻⁴; what has not yet left the wall at the end is below 1 %.
      // Together: 1 point of percent.
      expect(Math.abs(w.number('right of the wall') - want), `V0/E = ${ratio}, a = ${a}`).toBeLessThan(1);
      expect(Math.abs(w.number('left of the wall') + w.number('right of the wall') - 100)).toBeLessThan(1);
    }
    checkDrawing(w.d);
  });

  it('tunnel: each goal is reachable, and only after the electron has flown', () => {
    const w = drive(demo('walls'));
    const send = (ratio: number, a: number) => {
      w.slide('height', ratio);
      w.slide('width', a);
      expect(['tunnel', 'bounce', 'block'].map(w.met)).toEqual([false, false, false]);
      w.press('send');
      w.run(4);
    };
    send(1.5, 0.5);
    expect(w.met('tunnel')).toBe(true);
    // classical: momenta above 3·√1.5, 2.70 spreads over the mean: 0.35 %
    expect(Math.abs(w.number('classical: gets through') - 0.35)).toBeLessThan(0.05);
    send(0.7, 1);
    expect(w.met('bounce')).toBe(true);
    expect(w.met('tunnel')).toBe(false);
    send(1.5, 1.5);
    expect(w.met('block')).toBe(true);
    send(0, 0.5);
    expect(['tunnel', 'bounce', 'block'].map(w.met)).toEqual([false, false, false]);
  });

  it('measure: the wave becomes narrow where the electron was found, and spreads again', () => {
    const w = drive(demo('measure'));
    w.slide('sharp', 0.5);
    w.press('measure');
    const first = w.number('found at');
    // |ψ|² times a Gaussian of width s: 1/σ² = 1/3² + 1/0.5²
    expect(Math.abs(w.number('width of the wave') - 1 / Math.sqrt(1 / 9 + 4))).toBeLessThan(2e-3);
    expect(w.met('again')).toBe(false);
    w.press('measure');
    expect(w.met('again')).toBe(true);
    // the difference has a standard deviation below √(2)·0.5: within 5 of them
    expect(Math.abs(w.number('found at') - first)).toBeLessThan(3.6);
    expect(w.met('spread')).toBe(false);
    w.press('time');
    w.run(8);
    expect(w.met('spread')).toBe(true);
    w.run(30);
    expect(w.value('time')).toBe('stopped'); // before the wave reaches the ends
    checkDrawing(w.d);
    w.press('fresh');
    expect(w.value('found at')).toBe('not measured');
  });

  it('measure: time between two measurements does not count as at once', () => {
    const w = drive(demo('measure'));
    w.press('measure');
    w.press('time');
    w.run(0.5);
    w.press('measure');
    expect(w.met('again')).toBe(false);
  });

  it('atoms: 1s + 2p swings with 2π/(E₂ − E₁) = 405 as, 2s + 2p stands still', () => {
    const w = drive(demo('atoms'));
    const lean = () => w.number('average place, up');
    w.press('2p');
    // ⟨1s|z|2p₀⟩ = 128·√2/243 = 0.745 a₀; equal parts give ⟨z⟩ = 0.745·cos(ΔE·t)
    const period = ((2 * Math.PI) / 0.375) * ATOMIC_TIME_FS * 1000;
    for (const as of [0, 100, 200, 300]) {
      w.slide('time', as);
      expect(Math.abs(lean() - ((128 * Math.SQRT2) / 243) * Math.cos((2 * Math.PI * as) / period))).toBeLessThan(6e-3); // 2 decimals
    }
    w.slide('time', 0);
    expect(w.met('swing')).toBe(false);
    w.slide('time', 200);
    expect(w.met('swing')).toBe(true);
    checkDrawing(w.d);
    w.press('1s');
    w.press('2s');
    expect(w.met('still')).toBe(true);
    const at = lean();
    expect(Math.abs(at + 3)).toBeLessThan(6e-3); // ⟨2s|z|2p₀⟩ = −3 a₀
    w.slide('time', 500);
    expect(lean()).toBe(at);
    // the demo draws |Σ cᵢ e^(−iEᵢt) ψᵢ|² from cached shapes: the same as `superposition` at a point
    const cs = normaliseComponents([{ n: 2, l: 0, m: 0, re: 1, im: 0 }, { n: 2, l: 1, m: 0, re: 1, im: 0 }]);
    const a = superposition(cs, 0, [1, 0, 3]);
    const b = superposition(cs, 20, [1, 0, 3]);
    expect(Math.hypot(...a)).toBeCloseTo(Math.hypot(...b), 14); // equal energies: only a common phase
  });

  it('atoms: the last state cannot be switched off', () => {
    const w = drive(demo('atoms'));
    w.press('1s');
    expect(w.value('in the mix')).toBe('1s');
  });

  it('spin: cos²(θ/2), and only measurements can turn it down', () => {
    const w = drive(demo('spin'));
    const toward = (deg: number) => w.move('axis', Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180));
    for (const deg of [0, 60, 90, 180, 250]) {
      toward(deg);
      expect(Math.abs(w.number('chance of yes, new spin') - 100 * Math.cos((deg * Math.PI) / 360) ** 2)).toBeLessThan(0.05);
    }
    toward(60);
    expect(w.met('quarter')).toBe(false); // not tested yet
    w.press('batch');
    expect(w.met('quarter')).toBe(true);
    expect(w.met('half')).toBe(false);
    // 100 draws with p = 3/4: standard deviation 4.3, within 5 of them
    expect(Math.abs(w.number('100 new spins') - 75)).toBeLessThan(22);
    toward(90);
    w.press('batch');
    expect(w.met('half')).toBe(true);
    // along the opposite direction an up spin says "no" and stays up
    toward(180);
    w.press('measure');
    expect(w.value('this spin answered')).toBe('no');
    expect(w.met('flip')).toBe(false);
    // sideways then up and down, until it comes out down: each try succeeds half the time
    for (let i = 0; i < 40 && !w.met('flip'); i++) {
      toward(90);
      w.press('measure');
      toward(0);
      w.press('measure');
    }
    expect(w.met('flip')).toBe(true);
    checkDrawing(w.d);
  });
});
