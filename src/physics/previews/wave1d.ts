import { fft, fftWavenumbers } from '../core/fft';

export interface Wave1D {
  n: number;
  L: number;
  dx: number;
  x: Float64Array;
  V: Float64Array;
  re: Float64Array;
  im: Float64Array;
  t: number;
}

interface Scratch {
  k2: Float64Array; // k²/2
  kc: Float64Array; // cos(k²/2·dt) cache
  ks: Float64Array; // −sin(k²/2·dt)
  dt: number;
  vc: Float64Array;
  vs: Float64Array;
}
const scratch = new WeakMap<Wave1D, Scratch>();

/** Periodic grid x_j = −L/2 + j·L/n with ψ = 0 and V sampled on it (default 0). */
export function createWave1D(n: number, L: number, V: (x: number) => number = () => 0): Wave1D {
  const x = new Float64Array(n);
  const Vs = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    x[j] = -L / 2 + (j * L) / n;
    Vs[j] = V(x[j]);
  }
  return { n, L, dx: L / n, x, V: Vs, re: new Float64Array(n), im: new Float64Array(n), t: 0 };
}

/** ψ = (2πσ²)^(−1/4)·exp(−(x − x0)²/(4σ²) + i·k0·x); σ is the standard deviation of |ψ|². */
export function setGaussian(w: Wave1D, x0: number, sigma: number, k0: number): void {
  const a = (2 * Math.PI * sigma * sigma) ** -0.25;
  for (let j = 0; j < w.n; j++) {
    const x = w.x[j];
    const amp = a * Math.exp(-((x - x0) * (x - x0)) / (4 * sigma * sigma));
    w.re[j] = amp * Math.cos(k0 * x);
    w.im[j] = amp * Math.sin(k0 * x);
  }
}

function getScratch(w: Wave1D): Scratch {
  let s = scratch.get(w);
  if (!s) {
    const k = fftWavenumbers(w.n, w.L);
    const k2 = new Float64Array(w.n);
    for (let j = 0; j < w.n; j++) k2[j] = 0.5 * k[j] * k[j];
    s = {
      k2,
      kc: new Float64Array(w.n),
      ks: new Float64Array(w.n),
      dt: NaN,
      vc: new Float64Array(w.n),
      vs: new Float64Array(w.n),
    };
    scratch.set(w, s);
  }
  return s;
}

/**
 * One Strang step (ħ = m = 1): e^(−iV·dt/2)·FFT⁻¹·e^(−ik²·dt/2)·FFT·e^(−iV·dt/2). Unitary up to
 * round-off, second order in dt, exactly reversible (dt < 0) and exact for V = 0.
 */
export function waveStep(w: Wave1D, dt: number): void {
  const s = getScratch(w);
  const n = w.n;
  const { re, im } = w;
  if (s.dt !== dt) {
    for (let j = 0; j < n; j++) {
      const a = s.k2[j] * dt;
      s.kc[j] = Math.cos(a);
      s.ks[j] = -Math.sin(a);
    }
    s.dt = dt;
  }
  for (let j = 0; j < n; j++) {
    const a = 0.5 * w.V[j] * dt;
    s.vc[j] = Math.cos(a);
    s.vs[j] = -Math.sin(a);
  }
  const half = () => {
    for (let j = 0; j < n; j++) {
      const r = re[j];
      re[j] = r * s.vc[j] - im[j] * s.vs[j];
      im[j] = r * s.vs[j] + im[j] * s.vc[j];
    }
  };
  half();
  fft(re, im);
  for (let j = 0; j < n; j++) {
    const r = re[j];
    re[j] = r * s.kc[j] - im[j] * s.ks[j];
    im[j] = r * s.ks[j] + im[j] * s.kc[j];
  }
  fft(re, im, true);
  half();
  w.t += dt;
}

/** Σ |ψ|²·dx. */
export function waveNorm(w: Wave1D): number {
  let s = 0;
  for (let j = 0; j < w.n; j++) s += w.re[j] * w.re[j] + w.im[j] * w.im[j];
  return s * w.dx;
}

/** ⟨x⟩ = Σ x·|ψ|²·dx (not divided by the norm). */
export function positionMean(w: Wave1D): number {
  let s = 0;
  for (let j = 0; j < w.n; j++) s += w.x[j] * (w.re[j] * w.re[j] + w.im[j] * w.im[j]);
  return s * w.dx;
}

/** √(⟨x²⟩ − ⟨x⟩²), grid sums with weight dx. */
export function positionStd(w: Wave1D): number {
  let s1 = 0;
  let s2 = 0;
  for (let j = 0; j < w.n; j++) {
    const p = w.re[j] * w.re[j] + w.im[j] * w.im[j];
    s1 += w.x[j] * p;
    s2 += w.x[j] * w.x[j] * p;
  }
  const m = s1 * w.dx;
  return Math.sqrt(Math.max(0, s2 * w.dx - m * m));
}
