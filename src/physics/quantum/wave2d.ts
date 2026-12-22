/**
 * A wavefunction on a flat square sheet: i ∂ψ/∂t = −½∇²ψ + Vψ − iWψ (ħ = m = 1), periodic, float64. Split-step Fourier with Strang
 * splitting: second order in dt, spectral in space, exact for V = W = 0, unitary without the absorbing layer. The reference for the
 * GPU solver (`src/gpu/waveSolver.ts`) and the backend for runs without a GPU.
 */
import { fft, fftWavenumbers } from '../core/fft';

export interface Wave2D {
  readonly n: number;
  readonly L: number;
  readonly dx: number;
  /** ψ, cell (ix, iy) at iy·n + ix. */
  re: Float64Array;
  im: Float64Array;
  V: Float64Array;
  /** Absorption rate ≥ 0, null for none. */
  W: Float64Array | null;
  /** Probability absorbed in each cell since the wave was set or found. */
  lost: Float64Array;
  t: number;
}

export interface Packet {
  x: number;
  y: number;
  /** Standard deviation of |ψ|² along x and along y. */
  sigma: number;
  /** Mean momentum. */
  kx: number;
  ky: number;
  /** Real amplitude factor, default 1. */
  weight?: number;
}

/** Cells whose centre lies inside, edges included. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface WaveReading {
  norm: number;
  lost: number;
  x: number;
  y: number;
  kinetic: number;
  potential: number;
  inside: number;
}

export function createWave2D(n: number, L: number): Wave2D {
  if (!Number.isInteger(n) || n < 2 || (n & (n - 1)) !== 0) throw new RangeError(`createWave2D: n = ${n} must be a power of two`);
  const cells = n * n;
  return { n, L, dx: L / n, re: new Float64Array(cells), im: new Float64Array(cells), V: new Float64Array(cells), W: null, lost: new Float64Array(cells), t: 0 };
}

/** Centre of cell column (or row) i. */
export const cellCoordinate = (n: number, L: number, i: number): number => (i - n / 2) * (L / n);

/** Re-scale ψ to Σ|ψ|²·dx² = 1; false if there is nothing to scale. */
function normalise(w: Wave2D): boolean {
  const norm = normOf(w);
  if (!(norm > 1e-300)) return false;
  const c = 1 / Math.sqrt(norm);
  for (let j = 0; j < w.re.length; j++) {
    w.re[j]! *= c;
    w.im[j]! *= c;
  }
  return true;
}

function normOf(w: Wave2D): number {
  let s = 0;
  for (let j = 0; j < w.re.length; j++) s += w.re[j]! * w.re[j]! + w.im[j]! * w.im[j]!;
  return s * w.dx * w.dx;
}

export function setPackets(w: Wave2D, packets: readonly Packet[]): void {
  const { n, L } = w;
  w.re.fill(0);
  w.im.fill(0);
  w.lost.fill(0);
  w.t = 0;
  // the Gaussian and the plane wave are products of a factor in x and one in y
  const gx = new Float64Array(2 * n);
  const gy = new Float64Array(2 * n);
  for (const p of packets) {
    const a = (p.weight ?? 1) / Math.sqrt(2 * Math.PI * p.sigma * p.sigma);
    for (let i = 0; i < n; i++) {
      const c = cellCoordinate(n, L, i);
      const ex = Math.exp(-((c - p.x) ** 2) / (4 * p.sigma * p.sigma));
      const ey = Math.exp(-((c - p.y) ** 2) / (4 * p.sigma * p.sigma));
      gx[2 * i] = ex * Math.cos(p.kx * (c - p.x));
      gx[2 * i + 1] = ex * Math.sin(p.kx * (c - p.x));
      gy[2 * i] = a * ey * Math.cos(p.ky * (c - p.y));
      gy[2 * i + 1] = a * ey * Math.sin(p.ky * (c - p.y));
    }
    for (let iy = 0; iy < n; iy++) {
      const yr = gy[2 * iy]!;
      const yi = gy[2 * iy + 1]!;
      for (let ix = 0, j = iy * n; ix < n; ix++, j++) {
        const xr = gx[2 * ix]!;
        const xi = gx[2 * ix + 1]!;
        w.re[j]! += xr * yr - xi * yi;
        w.im[j]! += xr * yi + xi * yr;
      }
    }
  }
  normalise(w);
}

/** Transform along x, then along y (unscaled forwards, 1/n² backwards). */
function transform(re: Float64Array, im: Float64Array, n: number, inverse: boolean): void {
  for (let iy = 0; iy < n; iy++) fft(re.subarray(iy * n, (iy + 1) * n), im.subarray(iy * n, (iy + 1) * n), inverse);
  const cr = new Float64Array(n);
  const ci = new Float64Array(n);
  for (let ix = 0; ix < n; ix++) {
    for (let iy = 0, j = ix; iy < n; iy++, j += n) {
      cr[iy] = re[j]!;
      ci[iy] = im[j]!;
    }
    fft(cr, ci, inverse);
    for (let iy = 0, j = ix; iy < n; iy++, j += n) {
      re[j] = cr[iy]!;
      im[j] = ci[iy]!;
    }
  }
}

export function splitStep(w: Wave2D, dt: number, steps = 1): void {
  const { n, L, re, im, V, W, lost } = w;
  if (dt < 0 && W) throw new RangeError('splitStep: an absorbing layer cannot be run backwards');
  const cells = n * n;
  const area = w.dx * w.dx;
  // the factor of half a step in V − iW, and the share of |ψ|² that it removes
  const hr = new Float64Array(cells);
  const hi = new Float64Array(cells);
  const share = W ? new Float64Array(cells) : null;
  for (let j = 0; j < cells; j++) {
    const m = W ? Math.exp(-0.5 * W[j]! * dt) : 1;
    hr[j] = m * Math.cos(0.5 * V[j]! * dt);
    hi[j] = -m * Math.sin(0.5 * V[j]! * dt);
    if (share) share[j] = -Math.expm1(-W![j]! * dt);
  }
  const k = fftWavenumbers(n, L);
  const kr = Float64Array.from(k, (q) => Math.cos(0.5 * q * q * dt));
  const ki = Float64Array.from(k, (q) => -Math.sin(0.5 * q * q * dt));
  const half = (): void => {
    for (let j = 0; j < cells; j++) {
      const a = re[j]!;
      const b = im[j]!;
      if (share && share[j]! > 0) lost[j]! += (a * a + b * b) * share[j]! * area;
      re[j] = a * hr[j]! - b * hi[j]!;
      im[j] = a * hi[j]! + b * hr[j]!;
    }
  };
  for (let s = 0; s < steps; s++) {
    half();
    transform(re, im, n, false);
    for (let iy = 0, j = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++, j++) {
        const pr = kr[ix]! * kr[iy]! - ki[ix]! * ki[iy]!;
        const pi = kr[ix]! * ki[iy]! + ki[ix]! * kr[iy]!;
        const a = re[j]!;
        const b = im[j]!;
        re[j] = a * pr - b * pi;
        im[j] = a * pi + b * pr;
      }
    }
    transform(re, im, n, true);
    half();
    w.t += dt;
  }
}

export function observe(w: Wave2D, window?: Rect): WaveReading {
  const { n, L, re, im } = w;
  const area = w.dx * w.dx;
  const out: WaveReading = { norm: 0, lost: 0, x: 0, y: 0, kinetic: 0, potential: 0, inside: 0 };
  for (let iy = 0, j = 0; iy < n; iy++) {
    const y = cellCoordinate(n, L, iy);
    for (let ix = 0; ix < n; ix++, j++) {
      const x = cellCoordinate(n, L, ix);
      const p = (re[j]! * re[j]! + im[j]! * im[j]!) * area;
      out.norm += p;
      out.x += x * p;
      out.y += y * p;
      out.potential += w.V[j]! * p;
      out.lost += w.lost[j]!;
      if (window && x >= window.x0 && x <= window.x1 && y >= window.y0 && y <= window.y1) out.inside += p;
    }
  }
  const a = re.slice();
  const b = im.slice();
  transform(a, b, n, false);
  const k = fftWavenumbers(n, L);
  let s = 0;
  for (let iy = 0, j = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++, j++) s += (k[ix]! * k[ix]! + k[iy]! * k[iy]!) * (a[j]! * a[j]! + b[j]! * b[j]!);
  }
  out.kinetic = (0.5 * s * area) / (n * n);
  return out;
}

/** W = strength·(1 − d/width)² at distance d < width from the nearest edge of the square, 0 further in. */
export function absorbingLayer(n: number, L: number, width: number, strength: number): Float64Array {
  const out = new Float64Array(n * n);
  const depth = Float64Array.from({ length: n }, (_, i) => L / 2 - Math.abs(cellCoordinate(n, L, i)));
  for (let iy = 0, j = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++, j++) {
      const d = Math.min(depth[ix]!, depth[iy]!);
      if (d < width) out[j] = strength * (1 - d / width) ** 2;
    }
  }
  return out;
}

export function collapse(w: Wave2D, x0: number, y0: number, s: number): boolean {
  const { n, L } = w;
  const factor = (at: number): Float64Array =>
    Float64Array.from({ length: n }, (_, i) => {
      let d = cellCoordinate(n, L, i) - at;
      d -= L * Math.round(d / L);
      return Math.exp(-(d * d) / (4 * s * s));
    });
  const gx = factor(x0);
  const gy = factor(y0);
  const area = w.dx * w.dx;
  let norm = 0;
  for (let iy = 0, j = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++, j++) norm += (gx[ix]! * gy[iy]!) ** 2 * (w.re[j]! * w.re[j]! + w.im[j]! * w.im[j]!) * area;
  }
  if (!(norm > 1e-300)) return false;
  const c = 1 / Math.sqrt(norm);
  for (let iy = 0, j = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++, j++) {
      const g = c * gx[ix]! * gy[iy]!;
      w.re[j]! *= g;
      w.im[j]! *= g;
    }
  }
  w.lost.fill(0);
  return true;
}
