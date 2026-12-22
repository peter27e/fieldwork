/**
 * What a simulation of a wave needs from whatever computes it: `CpuWave` here (float64; tests and runs without a GPU) or `GpuWave` in
 * `src/gpu/waveSolver.ts` (float32, 512²). Grid, time step and splitting are those of `wave2d.ts` in both.
 */
import { createWave2D, observe, splitStep, type Rect, type Wave2D } from './wave2d';

export type Reals = Float32Array | Float64Array;

export interface WaveObservation {
  norm: number;
  lost: number;
  /** Σ x|ψ|²dx² and Σ y|ψ|²dx², not divided by the norm. */
  x: number;
  y: number;
  potential: number;
  /** In the window: the probability that is there, and what the cells there have absorbed. */
  inside: number;
  lostInside: number;
  /** Largest |ψ|² of a cell. */
  peak: number;
  /** ⟨−½∇²⟩, null unless asked for. */
  kinetic: number | null;
}

export interface WaveBackend {
  readonly n: number;
  readonly L: number;
  readonly dt: number;
  /** Potential and absorption rate (null: none), n² each. With `rows` = [first, last], only those rows have changed. */
  setMedium(V: Float64Array, W: Float64Array | null, rows?: readonly [number, number]): void;
  /** ψ as re, im alternating (2n²) and what each cell has absorbed (null: nothing yet). */
  load(psi: ArrayLike<number>, lost: ArrayLike<number> | null): void;
  /** Time steps of size dt; a negative number runs backwards (only without absorption). */
  step(steps: number): void;
  /** ψ and the absorbed probability at the moment of the call, in the backend's own precision. */
  read(): Promise<{ psi: Reals; lost: Reals }>;
  /** Sums over the sheet at the moment of the call. */
  observe(window: Rect | null, energy: boolean): Promise<WaveObservation>;
  dispose(): void;
}

export class CpuWave implements WaveBackend {
  readonly wave: Wave2D;

  constructor(readonly n: number, readonly L: number, readonly dt: number) {
    this.wave = createWave2D(n, L);
  }

  setMedium(V: Float64Array, W: Float64Array | null): void {
    this.wave.V.set(V);
    this.wave.W = W ? W.slice() : null;
  }

  load(psi: ArrayLike<number>, lost: ArrayLike<number> | null): void {
    const w = this.wave;
    for (let j = 0; j < w.re.length; j++) {
      w.re[j] = psi[2 * j]!;
      w.im[j] = psi[2 * j + 1]!;
    }
    if (lost) w.lost.set(lost);
    else w.lost.fill(0);
  }

  step(steps: number): void {
    splitStep(this.wave, steps < 0 ? -this.dt : this.dt, Math.abs(steps));
  }

  read(): Promise<{ psi: Float64Array; lost: Float64Array }> {
    return Promise.resolve({ psi: interleave(this.wave), lost: this.wave.lost.slice() });
  }

  observe(window: Rect | null): Promise<WaveObservation> {
    const w = this.wave;
    const o = observe(w, window ?? undefined);
    let peak = 0;
    let lostInside = 0;
    for (let j = 0; j < w.re.length; j++) {
      peak = Math.max(peak, w.re[j]! ** 2 + w.im[j]! ** 2);
      if (!window || w.lost[j] === 0) continue;
      const x = ((j % w.n) - w.n / 2) * w.dx;
      const y = (Math.floor(j / w.n) - w.n / 2) * w.dx;
      if (x >= window.x0 && x <= window.x1 && y >= window.y0 && y <= window.y1) lostInside += w.lost[j]!;
    }
    return Promise.resolve({ ...o, peak, lostInside });
  }

  dispose(): void {}
}

/** ψ of `w` as re, im alternating. */
export function interleave(w: Pick<Wave2D, 're' | 'im'>): Float64Array {
  const out = new Float64Array(2 * w.re.length);
  for (let j = 0; j < w.re.length; j++) {
    out[2 * j] = w.re[j]!;
    out[2 * j + 1] = w.im[j]!;
  }
  return out;
}
