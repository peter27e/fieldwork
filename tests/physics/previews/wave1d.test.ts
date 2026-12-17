import { describe, expect, it } from 'vitest';
import {
  createWave1D,
  positionMean,
  positionStd,
  setGaussian,
  waveNorm,
  waveStep,
  type Wave1D,
} from '../../../src/physics/previews/wave1d';
import { EPS, expectNear, expectRel, observedOrder } from '../helpers';

/** ⟨a|b⟩ = Σ conj(a)·b·dx */
function overlap(a: Wave1D, bre: Float64Array, bim: Float64Array): [number, number] {
  let re = 0;
  let im = 0;
  for (let j = 0; j < a.n; j++) {
    re += a.re[j] * bre[j] + a.im[j] * bim[j];
    im += a.re[j] * bim[j] - a.im[j] * bre[j];
  }
  return [re * a.dx, im * a.dx];
}

describe('createWave1D and setGaussian', () => {
  it('builds the periodic grid x_j = −L/2 + j·L/n with V sampled on it', () => {
    const V = (x: number) => 0.5 * x * x;
    const w = createWave1D(64, 10, V);
    expect(w.n).toBe(64);
    expect(w.L).toBe(10);
    expectNear(w.dx, 10 / 64, 0, 'dx');
    expect(w.x.length).toBe(64);
    expect(w.V.length).toBe(64);
    expect(w.re.length).toBe(64);
    expect(w.im.length).toBe(64);
    expect(w.t).toBe(0);
    for (let j = 0; j < 64; j++) {
      expectNear(w.x[j], -5 + (j * 10) / 64, 1e-15, `x_${j}`);
      expectNear(w.V[j], V(w.x[j]), 1e-14, `V_${j}`);
    }
    const free = createWave1D(32, 4);
    for (let j = 0; j < 32; j++) expectNear(free.V[j], 0, 0, 'V = 0 by default');
  });

  it('sets ψ = (2πσ²)^(−1/4)·exp(−(x − x0)²/(4σ²) + i·k0·x), normalised, ⟨x⟩ = x0, std = σ', () => {
    const w = createWave1D(512, 40);
    const x0 = 1.3;
    const sigma = 0.9;
    const k0 = -2.5;
    setGaussian(w, x0, sigma, k0);
    for (let j = 0; j < w.n; j += 7) {
      const x = w.x[j];
      const amp = (2 * Math.PI * sigma * sigma) ** -0.25 * Math.exp(-((x - x0) ** 2) / (4 * sigma * sigma));
      expectNear(w.re[j], amp * Math.cos(k0 * x), 1e-15, `Re ψ_${j}`);
      expectNear(w.im[j], amp * Math.sin(k0 * x), 1e-15, `Im ψ_${j}`);
    }
    // σ/dx ≈ 11.5 and the tails at ±20 are e^(−230): the grid sums equal the integrals to
    // round-off (trapezoid rule on a periodic grid is spectrally accurate).
    expectNear(waveNorm(w), 1, 1e-13, 'norm');
    expectNear(positionMean(w), x0, 1e-12, '⟨x⟩');
    expectRel(positionStd(w), sigma, 1e-12, 'σ');
  });
});

describe('waveStep', () => {
  it('free Gaussian: σ(t) = σ₀·√(1 + (t/(2σ₀²))²) and ⟨x⟩ = x0 + k0·t (ħ = m = 1)', () => {
    const w = createWave1D(1024, 80);
    const sigma0 = 1;
    const x0 = -10;
    const k0 = 2;
    setGaussian(w, x0, sigma0, k0);
    const dt = 0.05;
    for (let n = 1; n <= 80; n++) {
      waveStep(w, dt);
      if (n % 10 !== 0) continue;
      const t = n * dt;
      expectNear(w.t, t, 1e-12, 't');
      // With V = 0 the split-step propagator e^(−ik²·dt/2) is exact in Fourier space for any dt;
      // the packet stays band-limited (k ± 20/σ ≪ π/dx ≈ 40) and away from the periodic edges,
      // so only round-off remains (~ n·log₂(1024)·ε).
      expectRel(positionStd(w), sigma0 * Math.sqrt(1 + (t / (2 * sigma0 * sigma0)) ** 2), 1e-10, `σ(${t})`);
      expectNear(positionMean(w), x0 + k0 * t, 1e-10, `⟨x⟩(${t})`);
    }
  });

  it('conserves the norm to ~1e-12 over 1000 steps in a potential', () => {
    const w = createWave1D(512, 40, (x: number) => 0.125 * x * x + 0.3 * Math.cos(2 * x));
    setGaussian(w, 3, 0.8, 1.5);
    const n0 = waveNorm(w);
    let worst = 0;
    for (let n = 0; n < 1000; n++) {
      waveStep(w, 0.01);
      worst = Math.max(worst, Math.abs(waveNorm(w) - n0));
    }
    // Every factor is unitary; per step the FFT pair adds ~2·log₂(n)·ε ≈ 4e-15 relative error,
    // accumulating like a random walk (~1e-13 after 1000 steps); 1e-12 allows systematic growth.
    expect(worst).toBeLessThanOrEqual(1e-12);
  });

  it('harmonic ground state is stationary, with phase e^(−i·E₀·t), E₀ = ω/2', () => {
    const w = createWave1D(256, 20, (x: number) => 0.5 * x * x);
    setGaussian(w, 0, Math.SQRT1_2, 0); // ψ₀ = π^(−1/4)·e^(−x²/2)
    const re0 = w.re.slice();
    const im0 = w.im.slice();
    const dt = 0.01;
    const T = 5;
    for (let n = 0; n < T / dt; n++) waveStep(w, dt);
    const [ore, oim] = overlap(w, re0, im0); // = ⟨ψ(T)|ψ₀⟩ = conj(⟨ψ₀|ψ(T)⟩)
    const fidelity = ore * ore + oim * oim;
    const phase = Math.atan2(-oim, ore); // arg ⟨ψ₀|ψ(T)⟩
    // Strang splitting of H = p²/2 + x²/2 is the exact quantum (metaplectic) map of the classical
    // split map M, an elliptic rotation with cos(Ω·dt) = 1 − dt²/2, i.e. Ω = (2/dt)·asin(dt/2)
    // ≈ 1 + dt²/24. Its invariant Gaussian has x-variance ½/κ with κ = √(1 − dt²/4), so ψ₀ is
    // slightly squeezed relative to it and breathes: variance between ½ and ½/κ² (std within a
    // factor 1 + dt²/8), infidelity ≤ (dt²/8)²/2 ≈ 8e-11 (we allow (dt²)²), phase −Ω·T/2.
    expect(1 - fidelity).toBeLessThan((dt * dt) ** 2 + 1e-12);
    const Omega = (2 / dt) * Math.asin(dt / 2);
    const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
    expectNear(wrap(phase + T / 2), 0, 1.1 * (Omega - 1) * (T / 2) + 1e-9, 'phase vs −E₀·T');
    expectNear(wrap(phase + (Omega * T) / 2), 0, 1e-8, 'phase vs the modified oscillator');
    expectNear(positionStd(w), Math.SQRT1_2, Math.SQRT1_2 * (dt * dt / 8) * 1.1 + 1e-12, 'width (breathing ≤ dt²/8)');
  });

  it('coherent state: ⟨x⟩(t) = x0·cos t with an O(dt²) splitting error', () => {
    const run = (dt: number) => {
      const w = createWave1D(256, 24, (x: number) => 0.5 * x * x);
      setGaussian(w, 2, Math.SQRT1_2, 0);
      const T = 3;
      for (let n = 0; n < Math.round(T / dt); n++) waveStep(w, dt);
      // Same squeezing argument as for the ground state: the width breathes by ≤ dt²/8.
      expectRel(positionStd(w), Math.SQRT1_2, (dt * dt / 8) * 1.1 + 1e-12, 'coherent state keeps its width');
      return { err: Math.abs(positionMean(w) - 2 * Math.cos(T)), Omega: (2 / dt) * Math.asin(dt / 2) };
    };
    const a = run(0.02);
    const b = run(0.01);
    // ⟨x⟩ follows the classical split map exactly: x_n = x0·cos(Ω·t_n), so the error is
    // 2·|cos(ΩT) − cos T| ≤ 2·T·(Ω − 1) ≈ T·dt²/12.
    expect(a.err).toBeLessThanOrEqual(2 * 3 * (a.Omega - 1) * 1.01 + 1e-10);
    expect(observedOrder(a.err, b.err)).toBeGreaterThan(1.9);
    expect(observedOrder(a.err, b.err)).toBeLessThan(2.1);
  });

  it('runs backwards exactly: a step with −dt undoes a step with dt', () => {
    const w = createWave1D(128, 16, (x: number) => 0.2 * x * x);
    setGaussian(w, 1, 0.7, 2);
    const re0 = w.re.slice();
    const im0 = w.im.slice();
    for (let n = 0; n < 50; n++) waveStep(w, 0.02);
    for (let n = 0; n < 50; n++) waveStep(w, -0.02);
    let worst = 0;
    for (let j = 0; j < w.n; j++) worst = Math.max(worst, Math.hypot(w.re[j] - re0[j], w.im[j] - im0[j]));
    // 100 unitary steps, each with ~2·log₂(128)·ε round-off on |ψ| ≲ 0.7.
    expect(worst).toBeLessThan(100 * 16 * EPS);
    expectNear(w.t, 0, 1e-14, 't back to 0');
  });
});
