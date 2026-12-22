import { fft, fftWavenumbers } from '../../physics/core/fft';
import { fmt } from '../../physics/core/format';
import { nextNormalPair, nextRandom, randomState } from '../../physics/core/random';
import type { Vec3 } from '../../physics/core/vec3';
import { createWave1D, positionMean, positionStd, setGaussian, waveNorm, waveStep, type Wave1D } from '../../physics/previews/wave1d';
import { hydrogenEnergy, meanPosition, normaliseComponents, orbital, type Component } from '../../physics/quantum/hydrogen';
import { sampleIndex } from '../../physics/quantum/sampling';
import { blochVector, measureSpin, probabilityUp, spinUpAlong, type Spinor } from '../../physics/quantum/spin';
import { ATOMIC_TIME_FS, WAVE_TIME_FS } from '../../physics/quantum/units';
import { buildColormap } from '../../render/colormaps';
import { DEMO, type Painter } from '../../ui/demoKit';
import type { Demo, P2 } from '../../ui/learnTypes';

/**
 * Demos of the Quantum pages. Waves run along one line (`src/physics/previews/wave1d.ts`, ħ = m = 1, lengths in nm);
 * the atom is a flat cut through exact hydrogen orbitals; the spin is the exact two-state calculation.
 */

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const percent = (p: number): string => `${fmt(100 * p < 0.05 ? 0 : 100 * p, p >= 0.0995 ? 3 : 2)} %`;
/** 1 nm per time unit, in km/s. */
const SPEED_KMS = 1e-9 / (WAVE_TIME_FS * 1e-15) / 1000;

// ---------------------------------------------------------------- drawing

const HUES = 64;
const wheel = buildColormap('cyclic', HUES);
const hue = (re: number, im: number, light = 1): string => {
  const i = 3 * (Math.round((Math.atan2(im, re) / (2 * Math.PI) + 1) * HUES) % HUES);
  return `rgb(${Math.round(255 * light * wheel[i]!)}, ${Math.round(255 * light * wheel[i + 1]!)}, ${Math.round(255 * light * wheel[i + 2]!)})`;
};

/** Where a piece of the line is drawn: the positions −half … half (nm) across the picture, `floor` and `top` in demo units. */
interface Strip {
  half: number;
  floor: number;
  top: number;
  /** Density that reaches the top. */
  full: number;
}

const WIDTH = 4.7;
const at = (s: Strip, x: number): number => (x / s.half) * WIDTH;
const up = (s: Strip, density: number): number => s.floor + (Math.min(density, 1.15 * s.full) / s.full) * (s.top - s.floor);

/** |ψ|² as columns coloured by the phase, with the outline on top. */
function plotWave(p: Painter, w: Wave1D, s: Strip): void {
  const COLUMNS = 240;
  const outline: P2[] = [];
  for (let i = 0; i <= COLUMNS; i++) {
    const x = -s.half + (2 * s.half * i) / COLUMNS;
    const j = clamp(Math.round((x - w.x[0]!) / w.dx), 0, w.n - 1);
    const q: P2 = [at(s, x), up(s, w.re[j]! ** 2 + w.im[j]! ** 2)];
    outline.push(q);
    if (q[1] - s.floor > 0.01) p.line([[q[0], s.floor], q], hue(w.re[j]!, w.im[j]!), 3);
  }
  p.line([[-WIDTH, s.floor], [WIDTH, s.floor]], DEMO.axis, 1);
  p.line(outline, DEMO.text, 1.2);
}

/** Marks every `step` nm under a strip. */
function ruler(p: Painter, s: Strip, step: number): void {
  for (let x = -Math.floor(s.half / step) * step; x <= s.half; x += step) {
    p.line([[at(s, x), s.floor], [at(s, x), s.floor - 0.08]], DEMO.axis, 1);
    if (Math.abs(x) < s.half - step / 4) p.text(String(x + 0).replace('-', '−'), [at(s, x), s.floor], DEMO.dim, { dy: 13, size: 10 });
  }
  p.text('nm', [WIDTH, s.floor], DEMO.dim, { dy: -10, size: 10, align: 'right' });
}

const density = (w: Wave1D): Float64Array => Float64Array.from(w.re, (a, j) => a * a + w.im[j]! ** 2);

function normalise(w: Wave1D): void {
  const c = 1 / Math.sqrt(waveNorm(w));
  for (let j = 0; j < w.n; j++) {
    w.re[j]! *= c;
    w.im[j]! *= c;
  }
}

/** Momentum distribution of a wave: |ψ̂|² as shares that add up to 1, with the wavenumber of each entry. */
function momenta(w: Wave1D): { k: Float64Array; share: Float64Array } {
  const re = w.re.slice();
  const im = w.im.slice();
  fft(re, im);
  const share = Float64Array.from(re, (a, j) => a * a + im[j]! ** 2);
  let total = 0;
  for (const x of share) total += x;
  for (let j = 0; j < share.length; j++) share[j]! /= total;
  return { k: fftWavenumbers(w.n, w.L), share };
}

// ---------------------------------------------------------------- 1. ψ and probability

export function waveDemo(): Demo {
  // two humps with a third and two thirds of the probability
  const w = createWave1D(512, 24);
  const other = createWave1D(512, 24);
  setGaussian(w, -4, 1, 0);
  setGaussian(other, 4, 1, 0);
  for (let j = 0; j < w.n; j++) w.re[j] = Math.sqrt(1 / 3) * w.re[j]! + Math.sqrt(2 / 3) * other.re[j]!;
  normalise(w);
  const rho = density(w);
  const strip: Strip = { half: 12, floor: -0.2, top: 2.3, full: 0.3 };
  const BIN = 0.5;
  const bins = new Array<number>(48).fill(0);
  const random = randomState(7);
  let found = 0;
  let last: number | null = null;
  let mid = 0;
  let width = 3;
  const chance = (): number => {
    let s = 0;
    for (let j = 0; j < w.n; j++) if (Math.abs(w.x[j]! - mid) <= width / 2) s += rho[j]!;
    return s * w.dx;
  };
  const measure = (times: number) => () => {
    for (let i = 0; i < times; i++) {
      const j = sampleIndex(rho, nextRandom(random));
      last = w.x[j]! + (nextRandom(random) - 0.5) * w.dx;
      bins[clamp(Math.floor((last + 12) / BIN), 0, bins.length - 1)]!++;
      found++;
    }
  };
  return {
    width: 10,
    note: 'One electron on a line. The curve is |ψ|². Every measurement is made on a new electron prepared with the same wave. The bars below count where they were found.',
    tasks: [
      { id: 'small', text: 'Move and size the window so that it catches the **small hump**: a chance of one third.', met: () => mid < 0 && Math.abs(chance() - 1 / 3) < 0.015 },
      { id: 'half', text: 'Find a window in which the electron turns up **every second time**.', met: () => Math.abs(chance() - 0.5) < 0.02 },
      { id: 'many', text: 'Collect **500 findings** and compare the bars with the curve.', met: () => found >= 500 },
    ],
    handles: [{ id: 'window', label: 'Middle of the window', color: '#ffffff', get: () => [at(strip, mid), strip.floor], set: (p) => (mid = clamp(Math.round((p[0] / WIDTH) * strip.half * 10) / 10, -10, 10) + 0) }],
    params: [{ id: 'width', label: 'Window width', symbol: 'b', unit: 'nm', min: 1, max: 8, step: 0.1, digits: 2, get: () => width, set: (v) => (width = Math.round(v * 10) / 10) }],
    buttons: [
      { id: 'one', label: () => 'Measure once', run: measure(1) },
      { id: 'many', label: () => 'Measure 100 times', run: measure(100) },
    ],
    readout: () => [
      ['chance in the window', percent(chance())],
      ['electrons measured', String(found)],
      ['last one found at', last === null ? 'none yet' : `${fmt(last, 2)} nm`],
    ],
    draw(p) {
      const x0 = at(strip, mid - width / 2);
      const x1 = at(strip, mid + width / 2);
      p.line([[x0, strip.floor], [x1, strip.floor], [x1, strip.top], [x0, strip.top]], DEMO.axis, 1, { close: true, fill: 'rgba(255, 255, 255, 0.1)' });
      plotWave(p, w, strip);
      ruler(p, strip, 4);
      // bars drawn so that they follow the curve: count / (number · bin) estimates |ψ|²
      if (found) {
        const s: Strip = { ...strip, floor: -2.65, top: -0.75 };
        bins.forEach((n, i) => {
          if (!n) return;
          const x = -12 + (i + 0.5) * BIN;
          p.line([[at(s, x), s.floor], [at(s, x), up(s, n / (found * BIN))]], DEMO.positive, 5);
        });
        p.line([[-WIDTH, s.floor], [WIDTH, s.floor]], DEMO.axis, 1);
      }
      if (last !== null) p.dot([at(strip, last), strip.floor], 4, DEMO.positive);
    },
  };
}

// ---------------------------------------------------------------- 2. phase and interference

export function interferenceDemo(): Demo {
  const K = 3;
  const START = 6;
  const SIGMA = 1.5;
  const part = (x0: number, k: number): Wave1D => {
    const w = createWave1D(1024, 64);
    setGaussian(w, x0, SIGMA, k);
    return w;
  };
  const sum = part(-START, K);
  let fs = 0;
  let deg = 0;
  /** ψ of the left packet at x = 0: tells how much of each is in the middle. */
  let oneAtMiddle = 0;
  const update = (): void => {
    const left = part(-START, K);
    const right = part(START, -K);
    // without a potential one split step of any length is exact
    waveStep(left, fs / WAVE_TIME_FS);
    waveStep(right, fs / WAVE_TIME_FS);
    const c = Math.cos((deg * Math.PI) / 180) / Math.SQRT2;
    const s = Math.sin((deg * Math.PI) / 180) / Math.SQRT2;
    for (let j = 0; j < sum.n; j++) {
      sum.re[j] = left.re[j]! / Math.SQRT2 + c * right.re[j]! - s * right.im[j]!;
      sum.im[j] = left.im[j]! / Math.SQRT2 + s * right.re[j]! + c * right.im[j]!;
    }
    const m = sum.n / 2;
    oneAtMiddle = left.re[m]! ** 2 + left.im[m]! ** 2;
  };
  update();
  const middle = (): number => sum.re[sum.n / 2]! ** 2 + sum.im[sum.n / 2]! ** 2;
  /** The packets are on top of each other when their centres are within 1 nm of x = 0. */
  const meeting = (): boolean => Math.abs((K * fs) / WAVE_TIME_FS - START) < 1;
  const strip: Strip = { half: 12, floor: -1.7, top: 2.3, full: 0.5 };
  return {
    width: 10,
    note: 'One electron in two packets on a line, moving towards each other. Height is |ψ|², colour is the phase. The slider turns the phase of the right packet.',
    tasks: [
      { id: 'meet', text: 'Let the two parts **meet** and make the middle a **bright** stripe.', met: () => meeting() && middle() > 1.9 * oneAtMiddle },
      { id: 'dark', text: 'Now make the middle **completely dark**, while the parts are still on top of each other.', met: () => meeting() && middle() < 0.05 * oneAtMiddle },
    ],
    params: [
      { id: 'time', label: 'Time', symbol: 't', unit: 'fs', min: 0, max: 30, step: 0.5, digits: 3, get: () => fs, set: (v) => { fs = Math.round(v * 2) / 2; update(); } },
      { id: 'phase', label: 'Right phase', symbol: String.raw`\varphi`, unit: '°', min: 0, max: 360, step: 10, digits: 3, get: () => deg, set: (v) => { deg = Math.round(v); update(); } },
    ],
    readout: () => [['|ψ|² in the middle', `${fmt(middle() < 5e-4 ? 0 : middle(), 3)} per nm`], ['total probability', percent(waveNorm(sum))]],
    draw(p) {
      plotWave(p, sum, strip);
      ruler(p, strip, 4);
      p.line([[0, strip.floor], [0, strip.top]], 'rgba(255, 255, 255, 0.25)', 1, { dash: [3, 5] });
    },
  };
}

// ---------------------------------------------------------------- 3. a packet and its momenta

export function packetDemo(): Demo {
  const w = createWave1D(2048, 204.8);
  let sigma = 1;
  let fs = 0;
  let spread = 0;
  let dk = 0;
  let dist = momenta(w);
  const update = (): void => {
    setGaussian(w, 0, sigma, 0);
    waveStep(w, fs / WAVE_TIME_FS); // exact: no potential
    spread = positionStd(w);
    dist = momenta(w);
    let m = 0;
    let m2 = 0;
    for (let j = 0; j < w.n; j++) {
      m += dist.share[j]! * dist.k[j]!;
      m2 += dist.share[j]! * dist.k[j]! ** 2;
    }
    dk = Math.sqrt(Math.max(0, m2 - m * m));
  };
  update();
  const place: Strip = { half: 20, floor: 0.35, top: 2.5, full: 0.45 };
  const K_HALF = 3;
  return {
    width: 10,
    note: 'A free electron on a line. Above: where it may be found. Below: which momenta, so which speeds, it may be found with. Both widths are standard deviations.',
    tasks: [
      { id: 'place', text: 'Make the packet **narrow in place**: a width of 0.6 nm or less. Watch the lower curve.', met: () => spread <= 0.6 },
      { id: 'speed', text: 'Now make its **speed sharp**: a spread of less than 25 km/s.', met: () => dk * SPEED_KMS < 25 },
      { id: 'twice', text: 'Start with at least 1.5 nm and wait until the packet has become **twice as wide**.', met: () => sigma >= 1.5 && spread >= 2 * sigma },
    ],
    params: [
      { id: 'width', label: 'Start width', symbol: String.raw`\sigma_0`, unit: 'nm', min: 0.4, max: 4, step: 0.1, digits: 2, get: () => sigma, set: (v) => { sigma = Math.round(v * 10) / 10; update(); } },
      { id: 'time', label: 'Time', symbol: 't', unit: 'fs', min: 0, max: 100, step: 1, digits: 3, get: () => fs, set: (v) => { fs = Math.round(v); update(); } },
    ],
    readout: () => [
      ['width now, Δx', `${fmt(spread, 3)} nm`],
      ['speed spread', `${fmt(dk * SPEED_KMS, 3)} km/s`],
      ['Δx·Δp', `${fmt(spread * dk, 3)} ħ`],
    ],
    draw(p) {
      plotWave(p, w, place);
      ruler(p, place, 5);
      p.text('place', [-WIDTH, place.top], DEMO.dim, { align: 'left', size: 11 });
      const floor = -2.4;
      const outline: P2[] = [];
      // |ψ̂(k)|² per unit of k, in FFT order: negative wavenumbers are at the end
      const step = (2 * Math.PI) / w.L;
      const count = Math.floor(K_HALF / step);
      for (let i = -count; i <= count; i++) {
        const j = (i + w.n) % w.n;
        outline.push([((i * step) / K_HALF) * WIDTH, floor + 1.9 * Math.min(1.1, dist.share[j]! / step / 3.3)]);
      }
      p.line([[-WIDTH, floor], [WIDTH, floor]], DEMO.axis, 1);
      p.line([[0, floor], [0, floor - 0.1]], DEMO.axis, 1);
      p.line(outline, DEMO.positive, 2);
      p.text('speed (momentum)', [-WIDTH, -0.5], DEMO.dim, { align: 'left', size: 11 });
      p.text('← to the left    0    to the right →', [0, floor], DEMO.dim, { dy: 14, size: 10 });
    },
  };
}

// ---------------------------------------------------------------- 4. walls

export function tunnelDemo(): Demo {
  const K = 3;
  const ENERGY = 0.5 * K * K;
  const SIGMA = 2;
  const H = 0.01;
  const STEPS = 650;
  const SECONDS = 3.5;
  const w = createWave1D(1024, 51.2); // dx = 0.05 nm, so every width of the slider is a whole number of cells
  let ratio = 0; // wall height over the mean energy of motion
  let width = 0.5;
  let done = 0;
  let running = false;
  let owed = 0;
  let classical = 1;
  // the speeds of the starting packet, on an eight times longer line so that they are finely spaced (same packet, same dx)
  const long = createWave1D(8 * w.n, 8 * w.L);
  setGaussian(long, -8, SIGMA, K);
  const speeds = momenta(long);
  const step = (2 * Math.PI) / long.L;
  const reset = (): void => {
    setGaussian(w, -8, SIGMA, K);
    w.t = 0;
    w.V.fill(0);
    const first = w.n / 2;
    for (let j = first; j < first + Math.round(width / w.dx); j++) w.V[j] = ratio * ENERGY;
    done = 0;
    running = false;
    owed = 0;
    // the slowest wavenumber that gets over; an entry of the FFT that straddles it counts in part
    const least = Math.sqrt(2 * ratio * ENERGY);
    classical = 0;
    speeds.k.forEach((k, j) => {
      if (k > 0) classical += speeds.share[j]! * clamp((k + step / 2 - least) / step, 0, 1);
    });
  };
  reset();
  /** Probability from position a to position b. */
  const between = (a: number, b: number): number => {
    let s = 0;
    for (let j = 0; j < w.n; j++) if (w.x[j]! >= a && w.x[j]! < b) s += w.re[j]! ** 2 + w.im[j]! ** 2;
    return s * w.dx;
  };
  const through = (): number => between(width - 1e-9, Infinity);
  const back = (): number => between(-Infinity, -1e-9);
  const over = (): boolean => done === STEPS;
  const strip: Strip = { half: 22, floor: -1.6, top: 2.2, full: 0.25 };
  return {
    width: 10,
    note: 'An electron on a line, moving right at about 350 km/s with a packet 2 nm wide. The wall starts at 0. The classical number is the share of its speeds that are fast enough to climb over.',
    tasks: [
      { id: 'tunnel', text: 'Get **20 % or more** through a wall that a classical particle would almost never pass (under 1 %).', met: () => over() && classical < 0.01 && through() >= 0.2 },
      { id: 'bounce', text: 'Take a wall **lower** than the energy, where a classical particle would nearly always pass. Make **10 % or more bounce back**.', met: () => over() && ratio > 0 && classical > 0.95 && back() >= 0.1 },
      { id: 'block', text: 'Now stop it: a wall **higher** than the energy with less than **2 %** getting through.', met: () => over() && ratio >= 1.2 && through() < 0.02 },
    ],
    params: [
      { id: 'height', label: 'Wall height', symbol: 'V_0/E', unit: '', min: 0, max: 2, step: 0.1, digits: 2, get: () => ratio, set: (v) => { ratio = Math.round(v * 10) / 10; reset(); } },
      { id: 'width', label: 'Wall width', symbol: 'a', unit: 'nm', min: 0.1, max: 1.5, step: 0.1, digits: 2, get: () => width, set: (v) => { width = Math.round(v * 10) / 10; reset(); } },
    ],
    buttons: [{ id: 'send', label: () => (done ? 'Send it again' : 'Send the electron'), run: () => { reset(); running = true; } }],
    readout: () => [
      ['left of the wall', percent(back())],
      ['right of the wall', percent(through())],
      ['classical: gets through', percent(classical)],
      ['state', over() ? 'finished' : running ? 'flying' : 'ready'],
    ],
    tick(dt) {
      if (!running) return;
      owed += (dt / SECONDS) * STEPS;
      for (; owed >= 1 && done < STEPS; owed--, done++) waveStep(w, H);
      if (over()) running = false;
    },
    draw(p) {
      const x0 = at(strip, 0);
      const x1 = at(strip, width);
      // the wall's height is drawn on its own scale: 2 · energy reaches the top
      const h = strip.floor + (ratio / 2) * (strip.top - strip.floor);
      p.line([[x0, strip.floor], [x1, strip.floor], [x1, h], [x0, h]], DEMO.line, 1.5, { close: true, fill: 'rgba(192, 71, 111, 0.45)' });
      const e = strip.floor + 0.5 * (strip.top - strip.floor);
      p.line([[-WIDTH, e], [WIDTH, e]], DEMO.dim, 1, { dash: [4, 6] });
      p.text('energy E (same scale as the wall)', [WIDTH, e], DEMO.dim, { align: 'right', dy: -9, size: 10 });
      plotWave(p, w, strip);
      ruler(p, strip, 5);
    },
  };
}

// ---------------------------------------------------------------- 5. measuring

export function measureDemo(): Demo {
  const START = 3;
  const w = createWave1D(1024, 102.4);
  const random = randomState(11);
  let s = 0.5;
  let running = false;
  let spread = 0;
  let last: number | null = null;
  /** Measurements since time last ran. */
  let atOnce = 0;
  let waited = false;
  let measured = false;
  const fresh = (): void => {
    setGaussian(w, 0, START, 0);
    w.t = 0;
    spread = positionStd(w);
    running = waited = measured = false;
    atOnce = 0;
    last = null;
  };
  fresh();
  const measure = (): void => {
    const j = sampleIndex(density(w), nextRandom(random));
    const x0 = w.x[j]! + (nextRandom(random) - 0.5) * w.dx + s * nextNormalPair(random)[0];
    // the same detector as `collapse` on the sheet: amplitude times a Gaussian, so the local momentum is kept
    for (let i = 0; i < w.n; i++) {
      const g = Math.exp(-((w.x[i]! - x0) ** 2) / (4 * s * s));
      w.re[i]! *= g;
      w.im[i]! *= g;
    }
    normalise(w);
    spread = positionStd(w);
    last = x0;
    measured = true;
    waited = running = false;
    atOnce++;
  };
  const strip: Strip = { half: 20, floor: -1.7, top: 2.3, full: 0.85 };
  return {
    width: 10,
    note: 'One electron on a line. The detector is a little blurred: it can be off by about that much, and it leaves a wave about that narrow. Time stops by itself before the wave reaches the ends of the line.',
    tasks: [
      { id: 'again', text: '**Measure twice** in a row, without letting time pass. Compare the two places.', met: () => atOnce >= 2 },
      { id: 'spread', text: 'After a measurement, let time run until the wave is **3 nm wide** again.', met: () => measured && waited && spread >= 3 },
    ],
    params: [{ id: 'sharp', label: 'Detector blur', symbol: 's', unit: 'nm', min: 0.3, max: 2, step: 0.1, digits: 2, get: () => s, set: (v) => (s = Math.round(v * 10) / 10) }],
    buttons: [
      { id: 'measure', label: () => 'Measure', run: measure },
      { id: 'time', label: () => (running ? 'Stop time' : 'Let time run'), run: () => (running = !running) },
      { id: 'fresh', label: () => 'New electron', run: fresh },
    ],
    readout: () => [
      ['found at', last === null ? 'not measured' : `${fmt(last, 2)} nm`],
      ['width of the wave', `${fmt(spread, 3)} nm`],
      ['time', running ? 'running' : 'stopped'],
    ],
    tick(dt) {
      if (!running) return;
      waveStep(w, Math.min(dt, 0.1)); // one time unit per second; exact without a potential
      spread = positionStd(w);
      atOnce = 0;
      waited = true;
      if (spread > 10 || Math.abs(positionMean(w)) + 3 * spread > 45) running = false;
    },
    draw(p) {
      plotWave(p, w, strip);
      ruler(p, strip, 5);
      if (last !== null && Math.abs(last) < strip.half) {
        p.dot([at(strip, last), strip.floor], 5, DEMO.positive);
        p.text('found', [at(strip, last), strip.top], DEMO.positive, { size: 11, rim: true });
        p.line([[at(strip, last), strip.floor], [at(strip, last), strip.top - 0.2]], DEMO.positive, 1, { dash: [3, 5] });
      }
    },
  };
}

// ---------------------------------------------------------------- 6. atoms

const STATES = [
  { id: '1s', n: 1, l: 0 },
  { id: '2s', n: 2, l: 0 },
  { id: '2p', n: 2, l: 1 },
] as const;
type StateId = (typeof STATES)[number]['id'];

export function atomDemo(): Demo {
  const COLS = 48;
  const ROWS = 27;
  const HALF = 16; // Bohr radii from the middle to the left and right edge
  const cell = (2 * HALF) / COLS;
  const points: Vec3[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) points.push([(col + 0.5) * cell - HALF, 0, (row + 0.5 - ROWS / 2) * cell]);
  }
  // the shapes never change, only their phases: evaluate each orbital once (with m = 0 they are real)
  const shapes = Object.fromEntries(STATES.map((q) => [q.id, points.map((x) => orbital(q.n, q.l, 0, x)[0])])) as Record<StateId, number[]>;
  const chosen = new Set<StateId>(['1s']);
  let as = 0; // time in attoseconds
  let playing = false;
  const components = (): Component[] => normaliseComponents(STATES.filter((q) => chosen.has(q.id)).map((q) => ({ n: q.n, l: q.l, m: 0, re: 1, im: 0 })));
  const time = (): number => as / 1000 / ATOMIC_TIME_FS;
  const lean = (): number => meanPosition(components(), time())[2];
  const is = (...ids: StateId[]): boolean => chosen.size === ids.length && ids.every((i) => chosen.has(i));
  const toggle = (id: StateId) => () => {
    if (!chosen.has(id)) chosen.add(id);
    else if (chosen.size > 1) chosen.delete(id);
  };
  const unit = WIDTH / HALF;
  return {
    width: 10,
    note: 'A flat cut through a hydrogen atom, 32 Bohr radii (1.7 nm) wide. Brightness grows with |ψ|², with faint parts brightened a lot. Colour is the phase. The white dot is the average place of the electron. Time is slowed down about 10¹⁶ times.',
    tasks: [
      { id: 'swing', text: 'Mix **1s and 2p** and catch the average place **below** the nucleus.', met: () => is('1s', '2p') && lean() < -0.6 },
      { id: 'still', text: 'Find a mix that is **lopsided but never moves**.', met: () => is('2s', '2p') },
    ],
    params: [{ id: 'time', label: 'Time', symbol: 't', unit: 'as', min: 0, max: 1200, step: 5, digits: 4, get: () => Math.round(as), set: (v) => { as = v; playing = false; } }],
    buttons: [
      ...STATES.map((q) => ({ id: q.id, label: () => `${chosen.has(q.id) ? '✓ ' : ''}${q.id}`, run: toggle(q.id) })),
      { id: 'play', label: () => (playing ? 'Pause' : 'Play'), run: () => (playing = !playing) },
    ],
    readout: () => [
      ['in the mix', STATES.filter((q) => chosen.has(q.id)).map((q) => q.id).join(' + ')],
      ['average place, up', `${fmt(Math.abs(lean()) < 5e-3 ? 0 : lean(), 2)} a₀`],
      ['time', playing ? `running` : `${fmt(as, 3)} as`],
    ],
    tick(dt) {
      // the 1s–2p beat (405 as) takes four seconds
      if (playing) as = (as + 100 * dt) % 1200;
    },
    draw(p) {
      const cs = components();
      const t = time();
      const phase = cs.map((c) => {
        const a = -hydrogenEnergy(c.n) * t;
        return [c.re * Math.cos(a), c.re * Math.sin(a), shapes[STATES.find((q) => q.n === c.n && q.l === c.l)!.id]] as const;
      });
      const re = new Float64Array(points.length);
      const im = new Float64Array(points.length);
      let top = 0;
      for (let j = 0; j < points.length; j++) {
        for (const [a, b, shape] of phase) {
          re[j]! += a * shape[j]!;
          im[j]! += b * shape[j]!;
        }
        top = Math.max(top, re[j]! ** 2 + im[j]! ** 2);
      }
      const d = (cell / 2) * unit;
      points.forEach((x, j) => {
        const light = ((re[j]! ** 2 + im[j]! ** 2) / top) ** 0.3;
        if (light < 0.08) return;
        const c: P2 = [x[0] * unit, x[2] * unit];
        const color = hue(re[j]!, im[j]!, light);
        p.line([[c[0] - d, c[1] - d], [c[0] + d, c[1] - d], [c[0] + d, c[1] + d], [c[0] - d, c[1] + d]], color, 0.5, { close: true, fill: color });
      });
      p.dot([0, 0], 2.5, DEMO.negative);
      p.dot([0, lean() * unit], 5, '#ffffff');
    },
  };
}

// ---------------------------------------------------------------- 7. spin

export function spinDemo(): Demo {
  const R = 2.3;
  const UP: Vec3 = [0, 0, 1];
  const random = randomState(3);
  let deg = 0; // angle of the measuring axis from "up", towards the right
  let spin: Spinor = spinUpAlong(UP);
  let answer = 'not measured';
  let batch: { deg: number; yes: number } | null = null;
  const axis = (): Vec3 => [Math.sin((deg * Math.PI) / 180), 0, Math.cos((deg * Math.PI) / 180)];
  /** Chance of "yes" for a new spin that is up. */
  const chance = (): number => probabilityUp(spinUpAlong(UP), axis());
  const tried = (p: number): boolean => batch !== null && batch.deg === deg && Math.abs(chance() - p) < 0.01;
  return {
    width: 10,
    note: 'The arrow is the direction in which this spin is sure to answer "yes". Only directions in one flat plane are used here. A measurement along the dashed axis answers yes (along the axis) or no (against it).',
    tasks: [
      { id: 'half', text: 'Find an axis where new spins that are up say **yes half the time**. Test it with 100 spins.', met: () => tried(0.5) },
      { id: 'quarter', text: 'Find an axis where they say **yes 3 times in 4**. Test it with 100 spins.', met: () => tried(0.75) },
      { id: 'flip', text: 'Make **this** spin point **straight down**. You can only measure it.', met: () => blochVector(spin)[2] < -0.999 },
    ],
    handles: [
      {
        id: 'axis',
        label: 'End of the measuring axis',
        color: '#ffffff',
        get: () => [R * axis()[0], R * axis()[2]],
        set: (p) => {
          if (Math.hypot(...p) > 0.1) deg = (Math.round((Math.atan2(p[0], p[1]) * 180) / Math.PI / 5) * 5 + 360) % 360;
        },
      },
    ],
    buttons: [
      {
        id: 'measure',
        label: () => 'Measure this spin',
        run: () => {
          const m = measureSpin(spin, axis(), nextRandom(random));
          spin = m.state;
          answer = m.outcome === 1 ? 'yes' : 'no';
        },
      },
      {
        id: 'batch',
        label: () => 'Test 100 new spins',
        run: () => {
          let yes = 0;
          for (let i = 0; i < 100; i++) if (measureSpin(spinUpAlong(UP), axis(), nextRandom(random)).outcome === 1) yes++;
          batch = { deg, yes };
        },
      },
      {
        id: 'fresh',
        label: () => 'New spin, up',
        run: () => {
          spin = spinUpAlong(UP);
          answer = 'not measured';
        },
      },
    ],
    readout: () => [
      ['axis, from up', `${deg}°`],
      ['chance of yes, new spin', percent(chance())],
      ['this spin answered', answer],
      ['100 new spins', batch ? `${batch.yes} yes, ${100 - batch.yes} no (at ${batch.deg}°)` : 'not tested'],
    ],
    draw(p) {
      p.circle([0, 0], R, DEMO.axis, 1);
      p.text('up', [0, R], DEMO.dim, { dx: -34, dy: -6 });
      p.text('down', [0, -R], DEMO.dim, { dx: -42, dy: 6 });
      const a = axis();
      p.line([[-R * a[0], -R * a[2]], [R * a[0], R * a[2]]], DEMO.text, 1.5, { dash: [6, 5] });
      const b = blochVector(spin);
      p.arrow([0, 0], [R * b[0], R * b[2]], DEMO.positive, 5);
      p.text('spin', [R * b[0], R * b[2]], DEMO.positive, { dx: 30, dy: 14, rim: true });
    },
  };
}
