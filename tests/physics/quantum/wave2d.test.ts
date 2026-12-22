import { describe, expect, it } from 'vitest';
import { fft, fftWavenumbers } from '../../../src/physics/core/fft';
import {
  absorbingLayer,
  cellCoordinate,
  collapse,
  createWave2D,
  observe,
  setPackets,
  splitStep,
  type Packet,
  type Wave2D,
} from '../../../src/physics/quantum/wave2d';
import { EPS, expectNear, expectRel, mulberry32, observedOrder } from '../helpers';

// ---------------------------------------------------------------------------------------------- helpers

/** Unit round-off of one float64 operation. */
const U = EPS / 2;

/**
 * Bound for the relative L2 round-off of `steps` Strang steps on n × n cells. A radix-2 FFT of N = n² points has a
 * relative error of at most about log₂N·8u (twiddle factor and butterfly); one step has two of them and three phase
 * multiplications of at most 4u each. Errors add at most linearly because every step is unitary.
 */
const roundoff = (n: number, steps: number) => steps * (2 * 2 * Math.log2(n) * 8 + 12) * U;

/** Coordinates of all cells, from the contract: index j = iy·n + ix, x = (ix − n/2)·L/n. */
function eachCell(n: number, L: number, f: (j: number, x: number, y: number, ix: number, iy: number) => void): void {
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) f(iy * n + ix, ((ix - n / 2) * L) / n, ((iy - n / 2) * L) / n, ix, iy);
  }
}

/** Σ|ψ|²·dx². */
function norm(w: Wave2D): number {
  let s = 0;
  for (let j = 0; j < w.re.length; j++) s += w.re[j] ** 2 + w.im[j] ** 2;
  return s * w.dx * w.dx;
}
const sum = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0);

/** max over cells of |a − b|. */
function maxDiff(aRe: Float64Array, aIm: Float64Array, bRe: Float64Array, bIm: Float64Array): number {
  let m = 0;
  for (let j = 0; j < aRe.length; j++) m = Math.max(m, Math.hypot(aRe[j] - bRe[j], aIm[j] - bIm[j]));
  return m;
}
/** √(Σ|a − b|²·dx²). */
function l2Diff(a: Wave2D, b: Wave2D): number {
  let s = 0;
  for (let j = 0; j < a.re.length; j++) s += (a.re[j] - b.re[j]) ** 2 + (a.im[j] - b.im[j]) ** 2;
  return Math.sqrt(s) * a.dx;
}

/** 2D FFT built from the (separately tested) 1D FFT. */
function fft2(re: Float64Array, im: Float64Array, n: number, inverse = false): void {
  const a = new Float64Array(n);
  const b = new Float64Array(n);
  for (let y = 0; y < n; y++) fft(re.subarray(y * n, (y + 1) * n), im.subarray(y * n, (y + 1) * n), inverse);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      a[y] = re[y * n + x];
      b[y] = im[y * n + x];
    }
    fft(a, b, inverse);
    for (let y = 0; y < n; y++) {
      re[y * n + x] = a[y];
      im[y * n + x] = b[y];
    }
  }
}

/** The sampled packets of the contract, normalised on the grid. Computed here, not by the module. */
function packetState(n: number, L: number, packets: readonly Packet[]) {
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);
  eachCell(n, L, (j, x, y) => {
    for (const p of packets) {
      const a =
        ((p.weight ?? 1) * Math.exp(-((x - p.x) ** 2 + (y - p.y) ** 2) / (4 * p.sigma ** 2))) /
        Math.sqrt(2 * Math.PI * p.sigma ** 2);
      const ph = p.kx * (x - p.x) + p.ky * (y - p.y);
      re[j] += a * Math.cos(ph);
      im[j] += a * Math.sin(ph);
    }
  });
  let s = 0;
  for (let j = 0; j < n * n; j++) s += re[j] ** 2 + im[j] ** 2;
  const c = L / n;
  const f = 1 / Math.sqrt(s * c * c);
  for (let j = 0; j < n * n; j++) {
    re[j] *= f;
    im[j] *= f;
  }
  return { re, im };
}

/**
 * Exact free packet (ħ = m = 1), summed over its nine nearest periodic images so it solves the periodic problem.
 * With α = 1 + i·t/(2σ²): ψ = exp(−((x−x₀−kx·t)² + (y−y₀−ky·t)²)/(4σ²α) + i·k·(r−r₀) − i·k²t/2) / (√(2πσ²)·α).
 */
function freeGaussian(n: number, L: number, p: Packet, t: number) {
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);
  const s2 = p.sigma ** 2;
  const b = t / (2 * s2); // α = 1 + i·b
  const a2 = 1 + b * b;
  eachCell(n, L, (j, x, y) => {
    for (let mx = -1; mx <= 1; mx++) {
      for (let my = -1; my <= 1; my++) {
        const u = x + mx * L - p.x;
        const v = y + my * L - p.y;
        const d2 = (u - p.kx * t) ** 2 + (v - p.ky * t) ** 2;
        const q = d2 / (4 * s2 * a2); // −d²/(4σ²α) = −q·(1 − i·b)
        const amp = Math.exp(-q) / Math.sqrt(2 * Math.PI * s2);
        const ph = q * b + p.kx * u + p.ky * v - (t * (p.kx ** 2 + p.ky ** 2)) / 2;
        const c = Math.cos(ph);
        const s = Math.sin(ph);
        // divide by α
        re[j] += (amp * (c + s * b)) / a2;
        im[j] += (amp * (s - c * b)) / a2;
      }
    }
  });
  return { re, im };
}

// ---------------------------------------------------------------------------------------------- grid

describe('createWave2D and cellCoordinate', () => {
  it('builds an empty n × n grid', () => {
    const w = createWave2D(32, 12);
    expect(w.n).toBe(32);
    expect(w.L).toBe(12);
    expectNear(w.dx, 12 / 32, 0, 'dx');
    for (const a of [w.re, w.im, w.V, w.lost]) {
      expect(a.length).toBe(1024);
      expect(a.every((v) => v === 0)).toBe(true);
    }
    expect(w.W).toBeNull();
    expect(w.t).toBe(0);
    expect(createWave2D(2, 1).re.length).toBe(4);
  });

  it('puts cell i at (i − n/2)·L/n', () => {
    expect(cellCoordinate(8, 4, 0)).toBe(-2);
    expect(cellCoordinate(8, 4, 4)).toBe(0);
    expect(cellCoordinate(8, 4, 7)).toBe(1.5);
  });

  it('throws a RangeError unless n is a power of two ≥ 2', () => {
    for (const n of [0, 1, 3, 48, 100, -4, 2.5]) {
      expect(() => createWave2D(n, 10), `n = ${n}`).toThrow(RangeError);
    }
  });
});

// ---------------------------------------------------------------------------------------------- setPackets

describe('setPackets', () => {
  const n = 64;
  const L = 16;
  // Error of one cell: the normalisation sums n² terms (relative error ≤ n²·u/2 after the square root), a few more
  // operations per cell; amplitudes are below 1.
  const TOL = n * n * U + 1e-14;

  it('samples one packet with its phase about the centre, index j = iy·n + ix, normalised', () => {
    const p: Packet = { x: 1.1, y: -2.3, sigma: 0.8, kx: 2.5, ky: -1 };
    const w = createWave2D(n, L);
    setPackets(w, [p]);
    const ref = packetState(n, L, [p]);
    expect(maxDiff(w.re, w.im, ref.re, ref.im)).toBeLessThanOrEqual(TOL);
    expectRel(norm(w), 1, 2 * n * n * U, 'norm');
    // The maximum is at the cell nearest (x, y): ix = 1.1/0.25 + 32 ≈ 36, iy = −2.3/0.25 + 32 ≈ 23.
    let best = 0;
    for (let j = 0; j < n * n; j++) {
      if (w.re[j] ** 2 + w.im[j] ** 2 > w.re[best] ** 2 + w.im[best] ** 2) best = j;
    }
    expect(best).toBe(23 * n + 36);
  });

  it('adds two packets with their weights before normalising', () => {
    const packets: Packet[] = [
      { x: -2, y: 1, sigma: 0.6, kx: 3, ky: 0.5 },
      { x: 2.5, y: -0.5, sigma: 1.3, kx: -1, ky: 2, weight: -0.4 },
    ];
    const w = createWave2D(n, L);
    setPackets(w, packets);
    const ref = packetState(n, L, packets);
    expect(maxDiff(w.re, w.im, ref.re, ref.im)).toBeLessThanOrEqual(TOL);
  });

  it('takes no periodic images of a packet near the edge', () => {
    const p: Packet = { x: 7.5, y: 0, sigma: 0.8, kx: 0, ky: 0 };
    const w = createWave2D(n, L);
    setPackets(w, [p]);
    // The left edge is 15.5 away without images: e^(−15.5²/2.56) ≈ 1e-41. With an image it would be about 0.4.
    expect(Math.hypot(w.re[32 * n], w.im[32 * n])).toBeLessThan(1e-30);
  });

  it('resets lost and t, and an empty list gives ψ = 0', () => {
    const w = createWave2D(n, L);
    setPackets(w, [{ x: 0, y: 0, sigma: 1, kx: 1, ky: 0 }]);
    w.lost[5] = 0.3;
    w.t = 4;
    setPackets(w, [{ x: 0, y: 0, sigma: 1, kx: 1, ky: 0 }]);
    expect(w.t).toBe(0);
    expect(w.lost.every((v) => v === 0)).toBe(true);
    w.lost[5] = 0.3;
    w.t = 4;
    setPackets(w, []);
    expect(w.t).toBe(0);
    for (const a of [w.re, w.im, w.lost]) expect(a.every((v) => v === 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- free packet

describe('splitStep: free Gaussian', () => {
  const n = 128;
  const L = 32;
  const p: Packet = { x: -2, y: 1, sigma: 1, kx: 2, ky: -1 };
  // With V = 0 the step is exact for any dt. The packet is resolved: its spectrum at the Nyquist wavenumber
  // π/dx = 12.6 is e^(−σ²·10.6²) = e^(−112). So only round-off is left; a cell error is at most the L2 error / dx.
  // The evaluation of the reference adds far less than 1e-13.
  const tol = (steps: number) => roundoff(n, steps) / (L / n) + 1e-13;

  it('equals the exact complex wavefunction, in many steps and in one', () => {
    const w = createWave2D(n, L);
    setPackets(w, [p]);
    splitStep(w, 0.05); // default: one step
    expectNear(w.t, 0.05, 4 * EPS, 't');
    splitStep(w, 0.05, 29);
    expectNear(w.t, 1.5, 30 * EPS, 't');
    const ref = freeGaussian(n, L, p, 1.5);
    expect(maxDiff(w.re, w.im, ref.re, ref.im)).toBeLessThanOrEqual(tol(30));

    setPackets(w, [p]);
    splitStep(w, 2.5);
    const far = freeGaussian(n, L, p, 2.5);
    expect(maxDiff(w.re, w.im, far.re, far.im)).toBeLessThanOrEqual(tol(1));
  });

  it('spreads as σ(t) = σ₀·√(1 + (t/(2σ₀²))²), ⟨r⟩ = r₀ + k·t, norm 1', () => {
    const w = createWave2D(n, L);
    setPackets(w, [p]);
    for (let s = 1; s <= 3; s++) {
      splitStep(w, 0.1, 5);
      const t = 0.5 * s;
      let mx = 0;
      let my = 0;
      let xx = 0;
      let yy = 0;
      eachCell(n, L, (j, x, y) => {
        const q = (w.re[j] ** 2 + w.im[j] ** 2) * w.dx * w.dx;
        mx += x * q;
        my += y * q;
        xx += x * x * q;
        yy += y * y * q;
      });
      const sigma = Math.sqrt(1 + (t / 2) ** 2);
      // At t ≤ 1.5 the nearest edge is at least 13 ≥ 10·σ(t) from the centre: the tails there are below e^(−50).
      expectNear(mx, p.x + p.kx * t, 1e-11, '⟨x⟩');
      expectNear(my, p.y + p.ky * t, 1e-11, '⟨y⟩');
      expectNear(Math.sqrt(xx - mx * mx), sigma, 1e-10, 'σx');
      expectNear(Math.sqrt(yy - my * my), sigma, 1e-10, 'σy');
      expectNear(norm(w), 1, 1e-11, 'norm');
    }
  });

  it('uses the potential as it is now: a constant V set in place turns the phase by e^(−iVt)', () => {
    const w = createWave2D(n, L);
    setPackets(w, [p]);
    splitStep(w, 0.1, 5);
    const V0 = 3.7;
    w.V.fill(V0);
    splitStep(w, 0.1, 5); // same dt as before
    const ref = freeGaussian(n, L, p, 1);
    const c = Math.cos(V0 * 0.5);
    const s = Math.sin(V0 * 0.5);
    const re = ref.re.map((r, j) => r * c + ref.im[j] * s);
    const im = ref.im.map((i, j) => i * c - ref.re[j] * s);
    expect(maxDiff(w.re, w.im, re, im)).toBeLessThanOrEqual(tol(10));
  });
});

// ---------------------------------------------------------------------------------------------- potential

/** A smooth periodic potential, different in x and y. */
function smoothWave(n: number, L: number): Wave2D {
  const w = createWave2D(n, L);
  const q = (2 * Math.PI) / L;
  eachCell(n, L, (j, x, y) => {
    w.V[j] = 3 * Math.cos(2 * q * x) + 2 * Math.sin(q * y) + 1.5 * Math.cos(q * (x + 2 * y));
  });
  setPackets(w, [{ x: -1, y: 0.5, sigma: 1, kx: 1.5, ky: 1 }]);
  return w;
}

describe('splitStep in a potential', () => {
  it('conserves the norm to 1e-6, and in fact to the round-off bound', () => {
    const n = 64;
    const w = smoothWave(n, 16);
    // Add hard walls and a well.
    eachCell(n, 16, (j, x, y) => {
      if (Math.abs(x - 3) < 0.6 && Math.abs(y) > 1) w.V[j] += 50;
      if (Math.hypot(x + 3, y + 2) < 2) w.V[j] -= 8;
    });
    const n0 = norm(w);
    let worst = 0;
    for (let s = 0; s < 20; s++) {
      splitStep(w, 0.01, 50);
      worst = Math.max(worst, Math.abs(norm(w) - n0));
    }
    expect(worst).toBeLessThan(1e-6);
    // The norm is the square of the L2 length, so twice its relative error; plus the sum of n² terms itself.
    expect(worst).toBeLessThan(2 * roundoff(n, 1000) + 2 * n * n * U);
    expect(w.lost.every((v) => v === 0)).toBe(true);
  });

  it('is second order in dt', () => {
    const n = 64;
    const T = 1;
    const run = (steps: number) => {
      const w = smoothWave(n, 16);
      splitStep(w, T / steps, steps);
      return w;
    };
    // The reference has 16 times smaller steps than the finest run: its own error is 1/256 of that run's, which
    // moves the observed order by less than 0.01. The next term of the error is of order dt⁴, relative (dt·‖H‖)²
    // of the leading one, a few per cent at dt = 1/32: hence order 2 within 0.1.
    const ref = run(1024);
    const e = [16, 32, 64].map((s) => l2Diff(run(s), ref));
    expect(e[2]).toBeGreaterThan(1e-7); // far above round-off, so the order means something
    for (const [a, b] of [[e[0], e[1]], [e[1], e[2]]]) {
      expect(observedOrder(a, b)).toBeGreaterThan(1.9);
      expect(observedOrder(a, b)).toBeLessThan(2.1);
    }
  });

  it('runs backwards exactly with −dt', () => {
    const n = 64;
    const w = smoothWave(n, 16);
    const start = smoothWave(n, 16);
    splitStep(w, 0.03, 100);
    expect(l2Diff(w, start)).toBeGreaterThan(0.5); // it did move
    splitStep(w, -0.03, 100);
    expect(l2Diff(w, start)).toBeLessThan(roundoff(n, 200));
    expectNear(w.t, 0, 200 * 3 * EPS, 't back to 0');
  });
});

// ---------------------------------------------------------------------------------------------- oscillator

/** Hermite polynomials H₀ … H₄. */
const hermite = [
  (_: number) => 1,
  (x: number) => 2 * x,
  (x: number) => 4 * x * x - 2,
  (x: number) => 8 * x ** 3 - 12 * x,
  (x: number) => 16 * x ** 4 - 48 * x * x + 12,
];

/**
 * A trap ½((x − 1)² + (y + ½)²) with eigenfunction (nx, ny) of width scaled by κ.
 * κ = 1 is the eigenstate of H. Strang splitting of the oscillator with step dt is exactly the quantum map of the
 * classical split map, an ellipse rotation by Ω·dt per step with Ω = (2/dt)·asin(dt/2); its invariant ellipse is
 * κ²x² + p² with κ = √(1 − dt²/4). So the eigenstates of one step are Hermite functions of √κ·x, with phase
 * e^(−iΩ(n + ½)dt) in each direction.
 */
function oscillator(n: number, L: number, nx: number, ny: number, kappa: number): Wave2D {
  const w = createWave2D(n, L);
  const f = (m: number, x: number) => hermite[m](Math.sqrt(kappa) * x) * Math.exp((-kappa * x * x) / 2);
  eachCell(n, L, (j, x, y) => {
    w.V[j] = 0.5 * ((x - 1) ** 2 + (y + 0.5) ** 2);
    w.re[j] = f(nx, x - 1) * f(ny, y + 0.5);
  });
  const c = 1 / Math.sqrt(norm(w));
  for (let j = 0; j < n * n; j++) w.re[j] *= c;
  return w;
}

describe('harmonic oscillator', () => {
  // Box L = 20: at distance 9 or more from the trap centre the highest state used is below e^(−40)·4000 < 1e-13, and
  // at the Nyquist wavenumber π/dx = 10 its spectrum is just as small.
  const n = 64;
  const L = 20;
  const states = [[0, 0], [1, 0], [0, 2], [3, 1], [4, 4]];

  it('has energy kinetic + potential = nx + ny + 1', () => {
    for (const [nx, ny] of states) {
      const r = observe(oscillator(n, L, nx, ny, 1));
      // Spectrally accurate sums; what is left is the tail (< 1e-11) and round-off.
      expectNear(r.kinetic + r.potential, nx + ny + 1, 1e-10, `E(${nx}, ${ny})`);
      expectNear(r.kinetic, (nx + ny + 1) / 2, 1e-10, `virial (${nx}, ${ny})`);
    }
  });

  it('turns the phase of an eigenstate with that energy', () => {
    const dt = 0.05;
    const steps = 100;
    const Omega = (2 / dt) * Math.asin(dt / 2);
    const kappa = Math.sqrt(1 - (dt * dt) / 4);
    for (const [nx, ny] of states) {
      const start = oscillator(n, L, nx, ny, kappa);
      const w = oscillator(n, L, nx, ny, kappa);
      splitStep(w, dt, steps);
      // ψ(T) = e^(−iΩ(nx + ny + 1)T)·ψ(0); Ω differs from 1 by dt²/24 ≈ 1e-4.
      const a = -Omega * (nx + ny + 1) * dt * steps;
      const re = start.re.map((v) => v * Math.cos(a));
      const im = start.re.map((v) => v * Math.sin(a));
      // Cell error ≤ L2 error / dx; 1e-11 covers the tails.
      expect(maxDiff(w.re, w.im, re, im), `(${nx}, ${ny})`).toBeLessThanOrEqual(roundoff(n, steps) / w.dx + 1e-11);
    }
  });

  it('brings a displaced packet back after one period, mirrored after half of it', () => {
    // N steps with Ω·dt = 2π/N, that is dt = 2·sin(π/N). The classical map is then the identity after N steps, and
    // so is the quantum map (each direction contributes a factor −1). After N/2 steps it is ψ(r) → −ψ(2c − r).
    const N = 200;
    const dt = 2 * Math.sin(Math.PI / N);
    const c = [1, -0.5];
    const p: Packet = { x: c[0] + 2, y: c[1] - 1, sigma: Math.SQRT1_2, kx: 1, ky: 1.5 };
    const make = () => {
      const w = createWave2D(n, L);
      eachCell(n, L, (j, x, y) => {
        w.V[j] = 0.5 * ((x - c[0]) ** 2 + (y - c[1]) ** 2);
      });
      setPackets(w, [p]);
      return w;
    };
    const start = make();
    const w = make();
    splitStep(w, dt, N / 2);
    // The trap centre (1, −0.5) is at cell (n/2 + 1/dx, n/2 − 0.5/dx) with 1/dx = 3.2: not a cell. So compare the
    // mean positions, which are exactly mirrored.
    const half = observe(w);
    expectNear(half.x, 2 * c[0] - p.x, 1e-10, '⟨x⟩ after half a period');
    expectNear(half.y, 2 * c[1] - p.y, 1e-10, '⟨y⟩ after half a period');
    splitStep(w, dt, N / 2);
    // The packet stays 7 or more from the edges (amplitude e^(−d²/2) < 3e-11 there), plus round-off.
    expect(l2Diff(w, start)).toBeLessThan(1e-9);
  });
});

// ---------------------------------------------------------------------------------------------- tunnelling

/** Exact transmission of a plane wave k (ħ = m = 1) through a rectangular barrier of height V0 and width a. */
function transmission(k: number, V0: number, a: number): number {
  const E = (k * k) / 2;
  if (E < V0) {
    const kappa = Math.sqrt(2 * (V0 - E));
    return 1 / (1 + (V0 * V0 * Math.sinh(kappa * a) ** 2) / (4 * E * (V0 - E)));
  }
  const q = Math.sqrt(2 * (E - V0));
  return 1 / (1 + (V0 * V0 * Math.sin(q * a) ** 2) / (4 * E * (E - V0)));
}

describe('tunnelling through a rectangular barrier', () => {
  it('transmits the momentum average of T(k), with a width of (number of cells)·dx', () => {
    const n = 256;
    const L = 48;
    const dx = L / n;
    const V0 = 3;
    const k0 = 2; // E = 2 < V0
    const sigma = 3;
    const x0 = -12;
    const cells = 5;
    // A sampled value stands for its whole cell, so k cells are a barrier of width k·dx.
    const a = cells * dx;
    const w = createWave2D(n, L);
    // Uniform along y: exactly one-dimensional.
    eachCell(n, L, (j, x, _y, ix) => {
      const g = Math.exp(-((x - x0) ** 2) / (4 * sigma ** 2));
      w.re[j] = g * Math.cos(k0 * x);
      w.im[j] = g * Math.sin(k0 * x);
      if (ix >= n / 2 && ix < n / 2 + cells) w.V[j] = V0;
    });
    const c = 1 / Math.sqrt(norm(w));
    for (let j = 0; j < n * n; j++) {
      w.re[j] *= c;
      w.im[j] *= c;
    }
    const k = fftWavenumbers(n, L);
    const spectrum = () => {
      const re = w.re.slice(0, n);
      const im = w.im.slice(0, n);
      fft(re, im);
      return re.map((r, m) => r * r + im[m] * im[m]);
    };
    const before = spectrum();
    const total = sum(before);
    // t = 12: both parts have left the barrier and neither has come round the periodic box to it again. After
    // that the barrier no longer changes momenta, so the transmitted share is the weight at k > 0.
    splitStep(w, 0.02, 600);
    const after = spectrum();
    let got = 0;
    let want = 0;
    for (let m = 0; m < n; m++) {
      if (k[m] <= 0) continue;
      got += after[m] / total;
      want += (before[m] / total) * transmission(k[m], V0, a);
    }
    let inBarrier = 0;
    for (let ix = n / 2; ix < n / 2 + cells; ix++) inBarrier += w.re[ix] ** 2 + w.im[ix] ** 2;
    expect(inBarrier * dx * L).toBeLessThan(2e-3 * norm(w)); // the interaction is over
    // Error of the grid barrier: its Fourier component at the momentum transfer q = 2·k0 is V0·dx·sin(qa/2)/
    // sin(q·dx/2) instead of V0·2·sin(qa/2)/q, too large by the relative amount (q·dx)²/24 = 2.3 %. That is the
    // size of the allowed error of T. One cell more or less changes T by more than 25 %.
    const tol = (2 * k0 * dx) ** 2 / 24;
    expectRel(got, want, tol, 'transmitted share');
    expect(Math.abs(transmission(k0, V0, a + dx) - want) / want).toBeGreaterThan(5 * tol);
    expect(Math.abs(transmission(k0, V0, a - dx) - want) / want).toBeGreaterThan(5 * tol);
    // Nothing is lost, and the state stayed uniform along y.
    expectNear(norm(w), 1, 1e-9, 'norm');
    for (let j = 0; j < n * n; j += 97) {
      expectNear(w.re[j], w.re[j % n], 1e-11, 'uniform in y');
      expectNear(w.im[j], w.im[j % n], 1e-11, 'uniform in y');
    }
  }, 30000);
});

// ---------------------------------------------------------------------------------------------- absorption

describe('absorbingLayer', () => {
  it('is strength·(1 − d/width)² within width of the nearest edge, 0 further in', () => {
    const n = 32;
    const L = 8;
    const width = 1.7;
    const strength = 3;
    const W = absorbingLayer(n, L, width, strength);
    expect(W.length).toBe(n * n);
    eachCell(n, L, (j, x, y) => {
      const d = Math.min(x + L / 2, L / 2 - x, y + L / 2, L / 2 - y);
      const want = d < width ? strength * (1 - d / width) ** 2 : 0;
      expectNear(W[j], want, 8 * EPS * strength, `W at (${x}, ${y})`);
    });
    expect(W[0]).toBe(strength); // the corner cell centre lies on the edge x = −L/2
    expect(W[16 * n + 16]).toBe(0);
  });
});

describe('splitStep with an absorbing layer', () => {
  it('throws a RangeError for dt < 0, but not without a layer', () => {
    const w = createWave2D(16, 8);
    setPackets(w, [{ x: 0, y: 0, sigma: 1, kx: 0, ky: 0 }]);
    w.W = absorbingLayer(16, 8, 2, 1);
    expect(() => splitStep(w, -0.1)).toThrow(RangeError);
    w.W = null;
    expect(() => splitStep(w, -0.1)).not.toThrow();
  });

  it('books in each cell what the two half steps of the layer remove there', () => {
    const n = 32;
    const L = 10;
    const dt = 0.1;
    const w = createWave2D(n, L);
    eachCell(n, L, (j, x, y) => {
      w.V[j] = 0.3 * x - 0.2 * y * y;
    });
    w.W = absorbingLayer(n, L, 3, 2);
    setPackets(w, [{ x: 2.5, y: -1.5, sigma: 1, kx: 3, ky: -2 }]);
    // The same three steps, written out here.
    const re = w.re.slice();
    const im = w.im.slice();
    const lost = new Float64Array(n * n);
    const k = fftWavenumbers(n, L);
    const half = () => {
      for (let j = 0; j < n * n; j++) {
        const g = Math.exp((-w.W![j] * dt) / 2);
        lost[j] += (re[j] ** 2 + im[j] ** 2) * (1 - g * g) * w.dx * w.dx;
        const c = g * Math.cos((w.V[j] * dt) / 2);
        const s = -g * Math.sin((w.V[j] * dt) / 2);
        const r = re[j];
        re[j] = r * c - im[j] * s;
        im[j] = r * s + im[j] * c;
      }
    };
    for (let step = 0; step < 3; step++) {
      half();
      fft2(re, im, n);
      eachCell(n, L, (j, _x, _y, ix, iy) => {
        const ph = -((k[ix] ** 2 + k[iy] ** 2) / 2) * dt;
        const r = re[j];
        re[j] = r * Math.cos(ph) - im[j] * Math.sin(ph);
        im[j] = r * Math.sin(ph) + im[j] * Math.cos(ph);
      });
      fft2(re, im, n, true);
      half();
    }
    splitStep(w, dt, 3);
    // Both computations only have round-off (a few times the bound for 3 steps).
    expect(maxDiff(w.re, w.im, re, im)).toBeLessThan((2 * roundoff(n, 3)) / w.dx);
    expect(sum(lost)).toBeGreaterThan(0.01);
    for (let j = 0; j < n * n; j++) expectNear(w.lost[j], lost[j], 1e-13, `lost[${j}]`);
  });

  it('keeps norm + lost = 1 to round-off', () => {
    const n = 64;
    const w = smoothWave(n, 16);
    w.W = absorbingLayer(n, 16, 3, 4);
    for (let s = 0; s < 10; s++) {
      splitStep(w, 0.02, 30);
      // lost is n² running sums of 600 non-negative parts; their total is at most 1.
      expectNear(norm(w) + sum(w.lost), 1, 2 * roundoff(n, 300) + (n * n + 600) * EPS, 'norm + lost');
    }
    expect(sum(w.lost)).toBeGreaterThan(0.3);
    expect(w.lost.every((v) => v >= 0)).toBe(true);
  });

  it('absorbs as e^(−2∫W dx/v) says and sends little back', () => {
    const n = 128;
    const L = 32;
    const width = 4;
    const S = 1;
    const k0 = 4;
    const sigma = 1.5;
    const w = createWave2D(n, L);
    // The x layers only (the middle row of the layer is free of the y layers), and a packet uniform in y.
    const layer = absorbingLayer(n, L, width, S);
    w.W = new Float64Array(n * n);
    eachCell(n, L, (j, x, _y, ix) => {
      w.W![j] = layer[(n / 2) * n + ix];
      const g = Math.exp(-(x ** 2) / (4 * sigma ** 2));
      w.re[j] = g * Math.cos(k0 * x);
      w.im[j] = g * Math.sin(k0 * x);
    });
    const c = 1 / Math.sqrt(norm(w));
    for (let j = 0; j < n * n; j++) {
      w.re[j] *= c;
      w.im[j] *= c;
    }
    const k = fftWavenumbers(n, L);
    const spectrum = () => {
      const re = w.re.slice(0, n);
      const im = w.im.slice(0, n);
      fft(re, im);
      return re.map((r, m) => r * r + im[m] * im[m]);
    };
    const before = spectrum();
    const total = sum(before);
    // In t = 8 the packet goes once round the box (32 long at v = 4): through the right layer, the left one and
    // back to the middle. Along the path ∫W dx = 2·S·width/3, so a momentum k keeps exp(−4·S·width/(3k)); of
    // that the right layer alone takes 1 − exp(−2·S·width/(3k)).
    splitStep(w, 0.02, 400);
    let kept = 0;
    let right = 0;
    for (let m = 0; m < n; m++) {
      const p = before[m] / total;
      if (p < 1e-12) continue;
      kept += p * Math.exp((-4 * S * width) / (3 * k[m]));
      right += p * (1 - Math.exp((-2 * S * width) / (3 * k[m])));
    }
    // WKB error: Im∫√(k² + 2iW)dx = ∫W/k·dx·(1 − O((W/k²)²/2)), with W/k² ≤ S/9 for k ≥ 3 a 0.6 % change of the
    // exponent 1.33, that is 0.002 in a share of 0.27. A part of the slow or fast tail that has not quite crossed
    // is of the same size or smaller. Allow 0.004.
    expectNear(norm(w), kept, 0.004, 'share that survives');
    // The cell at x = −L/2 (column 0) lies half on either side.
    let lostRight = 0;
    eachCell(n, L, (j, x, _y, ix) => {
      if (ix === 0) lostRight += w.lost[j] / 2;
      else if (x > 0) lostRight += w.lost[j];
    });
    expectNear(lostRight, right, 0.004, 'absorbed by the right layer');
    expectNear(sum(w.lost), 1 - norm(w), 1e-10, 'lost');
    // What comes back: first Born approximation, |r| ≤ (1/k)·|Ŵ(2k)|, where Ŵ(q) = 4S/(q²·width)·(1 − sin(qw)/(qw))
    // is the transform of the two layers joined at the box edge. With k ≥ 3 (q = 6): |r| ≤ 0.04/3, |r|² ≤ 2e-4.
    const q = 6;
    const r2 = (((4 * S) / (q * q * width)) * (1 + 1 / (q * width)) / 3) ** 2;
    const after = spectrum();
    let back = 0;
    for (let m = 0; m < n; m++) if (k[m] < 0) back += after[m] / total;
    expect(back).toBeLessThan(r2);
  });
});

// ---------------------------------------------------------------------------------------------- observe

describe('observe', () => {
  const n = 32;
  const L = 8;

  it('computes norm, position, kinetic, potential, lost and the share inside a window', () => {
    const w = createWave2D(n, L);
    // Plane waves with different grid wavenumbers (p, q)·2π/L: orthogonal on the grid, so the norm is Σ|a|²·L²
    // and ⟨−½∇²⟩ is Σ|a|²·L²·k²/2. The norm is deliberately not 1.
    const waves = [
      [1, 0, 0.11, 0],
      [-3, 5, 0.02, 0.05],
      [14, -2, 0, -0.03],
      [2, -15, 0.04, 0.01],
    ];
    const rand = mulberry32(6);
    let norm0 = 0;
    let kinetic = 0;
    for (const [p, q, ar, ai] of waves) {
      const a2 = (ar * ar + ai * ai) * L * L;
      norm0 += a2;
      kinetic += (a2 * (p * p + q * q) * (2 * Math.PI / L) ** 2) / 2;
    }
    eachCell(n, L, (j, x, y) => {
      for (const [p, q, ar, ai] of waves) {
        const ph = ((2 * Math.PI) / L) * (p * x + q * y);
        w.re[j] += ar * Math.cos(ph) - ai * Math.sin(ph);
        w.im[j] += ar * Math.sin(ph) + ai * Math.cos(ph);
      }
      w.V[j] = rand() * 4 - 1;
      w.lost[j] = rand() * 1e-4;
    });
    // Edges exactly on cell centres (multiples of 0.25): those cells count.
    const window = { x0: -1, y0: 0.5, x1: 2.25, y1: 3 };
    let mx = 0;
    let my = 0;
    let pot = 0;
    let inside = 0;
    eachCell(n, L, (j, x, y) => {
      const d = (w.re[j] ** 2 + w.im[j] ** 2) * w.dx * w.dx;
      mx += x * d;
      my += y * d;
      pot += w.V[j] * d;
      if (x >= -1 && x <= 2.25 && y >= 0.5 && y <= 3) inside += d;
    });
    const r = observe(w, window);
    // Sums of 1024 terms and one FFT: relative errors of order 1e-13.
    const tol = 2 * n * n * EPS;
    expectRel(r.norm, norm0, tol, 'norm');
    expectRel(r.kinetic, kinetic, 1e-12, 'kinetic');
    expectNear(r.x, mx, tol * L, 'x');
    expectNear(r.y, my, tol * L, 'y');
    expectNear(r.potential, pot, tol * 4, 'potential');
    expectRel(r.lost, sum(w.lost), tol, 'lost');
    expectRel(r.inside, inside, tol, 'inside');
    expect(observe(w).inside).toBe(0);
  });

  it('does not change the wave', () => {
    const w = smoothWave(32, 16);
    const re = w.re.slice();
    const im = w.im.slice();
    observe(w, { x0: -1, y0: -1, x1: 1, y1: 1 });
    expect(maxDiff(w.re, w.im, re, im)).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------- collapse

describe('collapse', () => {
  const n = 64;
  const L = 16;

  it('multiplies ψ by the Gaussian of the nearest periodic distance and normalises', () => {
    const w = createWave2D(n, L);
    w.W = absorbingLayer(n, L, 3, 2);
    setPackets(w, [
      { x: 4, y: -3, sigma: 1.5, kx: 3, ky: 1 },
      { x: -5, y: 2, sigma: 2, kx: -1, ky: -2 },
    ]);
    splitStep(w, 0.05, 20);
    expect(sum(w.lost)).toBeGreaterThan(0);
    const t = w.t;
    const re = w.re.slice();
    const im = w.im.slice();
    // Close to the right edge and the bottom edge: the other side of the sheet is near.
    const x0 = 7.6;
    const y0 = -7.9;
    const s = 1.2;
    const near = (d: number) => Math.min(Math.abs(d), Math.abs(d - L), Math.abs(d + L));
    eachCell(n, L, (j, x, y) => {
      const g = Math.exp(-(near(x - x0) ** 2 + near(y - y0) ** 2) / (4 * s * s));
      re[j] *= g;
      im[j] *= g;
    });
    let q = 0;
    for (let j = 0; j < n * n; j++) q += re[j] ** 2 + im[j] ** 2;
    const c = 1 / Math.sqrt(q * w.dx * w.dx);
    expect(collapse(w, x0, y0, s)).toBe(true);
    // A positive real factor per cell, so the local phase and with it the momentum is kept.
    let worst = 0;
    let top = 0;
    for (let j = 0; j < n * n; j++) {
      worst = Math.max(worst, Math.hypot(w.re[j] - c * re[j], w.im[j] - c * im[j]));
      top = Math.max(top, Math.hypot(c * re[j], c * im[j]));
    }
    expect(worst).toBeLessThan(top * (n * n * U + 1e-13));
    expectRel(norm(w), 1, 2 * n * n * U, 'norm');
    expect(w.lost.every((v) => v === 0)).toBe(true);
    expect(w.t).toBe(t);
  });

  it('returns false and changes nothing if there is no wave', () => {
    for (const value of [0, 1e-160]) {
      // 1e-160 everywhere has norm 2.6e-318, below the 1e-300 of the contract.
      const w = createWave2D(16, 8);
      w.re.fill(value);
      w.lost[3] = 0.5;
      w.t = 2;
      expect(collapse(w, 1, 1, 0.5)).toBe(false);
      expect(w.re.every((v) => v === value)).toBe(true);
      expect(w.im.every((v) => v === 0)).toBe(true);
      expect(w.lost[3]).toBe(0.5);
      expect(w.t).toBe(2);
    }
  });
});
