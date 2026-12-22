import { describe, expect, it } from 'vitest';
import { barrierTransmission, packetTransmission, shareAbove } from '../../../src/physics/quantum/barrier';
import { Detector, detect } from '../../../src/physics/quantum/sampling';
import { randomState } from '../../../src/physics/core/random';
import { expectNear, expectRel, mulberry32 } from '../helpers';

/** T from matching ψ and ψ′ at both sides of the wall, with complex numbers: a 2 × 2 transfer matrix. */
function byMatching(E: number, V0: number, a: number): number {
  const k = Math.sqrt(2 * E);
  const q2 = 2 * (E - V0); // q² inside, negative below the top
  // inside: ψ(a) = c·ψ(0) + s·ψ′(0), ψ′(a) = −q²·s·ψ(0) + c·ψ′(0)
  const q = Math.sqrt(Math.abs(q2));
  const c = q2 > 0 ? Math.cos(q * a) : Math.cosh(q * a);
  const s = q2 > 0 ? Math.sin(q * a) / q : Math.sinh(q * a) / q;
  // outgoing wave t·e^(ikx) on the right, incoming 1 and reflected r on the left ⇒ 1/t = c + ½·i·s·(q²/k − k) up to a phase… |1/t|²:
  return 1 / (c * c + 0.25 * s * s * (q2 / k + k) ** 2);
}

describe('barrier', () => {
  it('agrees with matching the wave at both sides, below and above the top', () => {
    for (const [E, V0, a] of [[5, 13, 0.4], [12.9, 13, 0.4], [20, 13, 0.4], [3, 40, 0.1], [50, 13, 2]] as const) {
      // c² and s² cancel down to 1 only when T ≈ 1; cosh² ≤ e^(2κa) ≤ 60 here: 60 roundings of ε
      expectRel(barrierTransmission(E, V0, a), byMatching(E, V0, a), 60 * 2 ** -50);
    }
  });

  it('is smooth at E = V₀, where T = 1/(1 + V₀·a²/2)', () => {
    expectRel(barrierTransmission(13, 13, 0.4), 1 / (1 + (13 * 0.16) / 2), 1e-14);
    // T changes by dT ≈ T′·dE with |T′| < 1 per unit of energy
    expectNear(barrierTransmission(13 + 1e-7, 13, 0.4), barrierTransmission(13 - 1e-7, 13, 0.4), 2e-7);
  });

  it('a packet: the plane-wave value when it is narrow in momentum, everything when there is no wall', () => {
    // σ_k = 1/(2σ) = 0.0025: the average differs by ½·T″·σ_k² with |T″| (in k) < 10
    expectNear(packetTransmission(4, 200, 13, 0.4), barrierTransmission(8, 13, 0.4), 5 * 0.0025 ** 2);
    // trapezoidal rule on a full Gaussian: exact to rounding up to the tails beyond 6σ (2e-9)
    expectNear(packetTransmission(6, 1, 0, 0.4), 1, 3e-9);
  });

  it('shareAbove: long, fast packets too, whose energy is sharp', () => {
    // in Cartesian coordinates: |ky| ≤ √(2E − kx²) has the chance erf, integrated over kx
    const byStrips = (E: number, k: number, sigma: number): number => {
      const s = 1 / (2 * sigma);
      const N = 20_000;
      const R = Math.sqrt(2 * E);
      let below = 0;
      for (let i = 0; i < N; i++) {
        // kx = R·sin φ, so that the strips get thin where √ is steep
        const phi = -Math.PI / 2 + (Math.PI * (i + 0.5)) / N;
        const kx = R * Math.sin(phi);
        const z = (R * Math.cos(phi)) / s;
        const w = Math.exp(-0.5 * ((kx - k) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
        if (w > 1e-15) below += ((w * R * Math.cos(phi) * Math.PI) / N) * within(z);
      }
      return 1 - below;
    };
    const within = (z: number): number => {
      let sum = 0;
      const h = Math.min(z, 9) / 400;
      for (let i = 0; i < 400; i++) sum += Math.exp(-0.5 * ((i + 0.5) * h) ** 2) * h;
      return Math.min(1, (2 * sum) / Math.sqrt(2 * Math.PI));
    };
    for (const [k, sigma] of [[12, 4], [12, 1.2], [3, 1.2]] as const) {
      for (const E of [0.5 * k * k, 0.5 * (k + 0.5 / sigma) ** 2, 0.5 * (k - 0.5 / sigma) ** 2]) {
        // 400 rings up to R = 2σ·√(2E) ≤ 100 standard deviations, midpoint rule cut off where the density is steepest: h²/24·0.24 = 6e-4
        expectNear(shareAbove(E, k, 0, sigma), byStrips(E, k, sigma), 6e-4, `k = ${k}, σ = ${sigma}, E = ${E}`);
      }
    }
  });

  it('shareAbove: closed form for a packet at rest, sampling for a moving one', () => {
    // at rest |k|² is exponential: P = e^(−E/σ_k²), σ_k = 1/(2σ). Midpoint rule with step h = R/400: error < h²·R/24·max|f″| < 1e-5
    for (const E of [0.1, 0.5, 2]) expectNear(shareAbove(E, 0, 0, 0.7), Math.exp(-E / (1 / 1.4) ** 2), 1e-5);
    const rnd = mulberry32(5);
    const N = 200000;
    let above = 0;
    for (let i = 0; i < N; i++) {
      const r = Math.sqrt(-2 * Math.log(1 - rnd())) / 2.4;
      const a = 2 * Math.PI * rnd();
      if (0.5 * ((3 + r * Math.cos(a)) ** 2 + (1 + r * Math.sin(a)) ** 2) > 5.5) above++;
    }
    // five standard deviations of a share of N draws
    expectNear(shareAbove(5.5, 3, 1, 1.2), above / N, 5 * Math.sqrt(0.25 / N));
  });
});

describe('Detector', () => {
  it('draws the same runs as single calls of detect, and never from an empty cell', () => {
    const n = 16;
    const rnd = mulberry32(3);
    const psi = Float64Array.from({ length: 2 * n * n }, (_, j) => (Math.floor(j / 2) % 3 === 0 ? rnd() - 0.5 : 0));
    const lost = Float64Array.from({ length: n * n }, (_, j) => (j % n === 0 ? 0.01 * rnd() : 0));
    const d = new Detector(psi, lost, n, 8, 1e-12);
    const [a, b] = [randomState(9), randomState(9)];
    let edge = 0;
    for (let i = 0; i < 500; i++) {
      const hit = d.draw(a)!;
      expect(hit).toEqual(detect(psi, lost, n, 8, 1e-12, b));
      // half of a cell on the border lies beyond it and is wrapped to the other side
      const cell = (c: number): number => (Math.round(c / 0.5) + 8) % n;
      const j = cell(hit.y) * n + cell(hit.x);
      if (hit.where === 'edge') edge++;
      // a place exactly between two cells would round either way; the generator does not give one here
      expect(hit.where === 'edge' ? lost[j] : j % 3 === 0 ? 1 : 0).toBeGreaterThan(0);
    }
    expect(edge).toBeGreaterThan(0);
  });
});
