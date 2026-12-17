import { describe, expect, it } from 'vitest';
import { deflectionAngle, einsteinRadius, imagePositions, lensMap } from '../../../src/physics/previews/pointLens';
import { EPS, expectNear, expectRel, mulberry32, uniform } from '../helpers';

describe('deflectionAngle', () => {
  it('is 4M/b (G = c = 1), linear in M and ∝ 1/b', () => {
    expectRel(deflectionAngle(1, 1000), 0.004, 2 * EPS, 'α');
    expectRel(deflectionAngle(2.5, 40), 0.25, 2 * EPS, 'α');
    expectRel(deflectionAngle(3, 7) / deflectionAngle(1, 7), 3, 4 * EPS, '∝ M');
    expectRel(deflectionAngle(1, 14) / deflectionAngle(1, 7), 0.5, 4 * EPS, '∝ 1/b');
  });

  it('gives the Sun’s 1.75″ for a grazing ray in SI-derived geometric units', () => {
    // M☉ in metres: G·M☉/c² = 1476.625 m; solar radius 6.957e8 m. 4GM/(c²b) in arcseconds:
    const alpha = deflectionAngle(1476.625, 6.957e8) * (180 / Math.PI) * 3600;
    expectNear(alpha, 1.751, 0.001, 'solar deflection (″)');
  });
});

describe('einsteinRadius', () => {
  it('is √(4M·D_ls/(D_l·D_s))', () => {
    expectRel(einsteinRadius(2, 100, 300, 200), Math.sqrt((4 * 2 * 200) / (100 * 300)), 4 * EPS, 'θ_E');
  });

  it('follows from the lens geometry: β = θ − (D_ls/D_s)·α(b = D_l·θ) vanishes at θ = θ_E', () => {
    const rand = mulberry32(41);
    for (let i = 0; i < 20; i++) {
      const M = uniform(rand, 0.1, 10);
      const Dl = uniform(rand, 100, 1000);
      const Ds = Dl + uniform(rand, 100, 1000);
      const Dls = Ds - Dl; // flat space
      const tE = einsteinRadius(M, Dl, Ds, Dls);
      const beta = tE - (Dls / Ds) * deflectionAngle(M, Dl * tE);
      expectNear(beta, 0, 16 * EPS * tE, 'β(θ_E)');
    }
  });
});

describe('lensMap and imagePositions', () => {
  it('maps |θ| = θ_E (the Einstein ring) to β = 0', () => {
    const tE = 0.7;
    for (let k = 0; k < 12; k++) {
      const a = (2 * Math.PI * k) / 12;
      const b = lensMap([tE * Math.cos(a), tE * Math.sin(a)], tE);
      expectNear(Math.hypot(b[0], b[1]), 0, 4 * EPS * tE, 'β on the ring');
    }
  });

  it('is β = θ − θ_E²·θ/|θ|²: radial, odd, and the identity far from the lens', () => {
    const tE = 1.3;
    const theta: [number, number] = [0.4, -2.2];
    const r2 = 0.16 + 4.84;
    const b = lensMap(theta, tE);
    expectNear(b[0], 0.4 - (tE * tE * 0.4) / r2, 4 * EPS, 'β_x');
    expectNear(b[1], -2.2 + (tE * tE * 2.2) / r2, 4 * EPS, 'β_y');
    const bm = lensMap([-0.4, 2.2], tE);
    expectNear(bm[0], -b[0], 0, 'odd');
    expectNear(bm[1], -b[1], 0, 'odd');
    const far = lensMap([1e6, 0], tE);
    expectRel(far[0], 1e6, 1e-11, 'β ≈ θ far away');
  });

  it('imagePositions returns θ± = (β ± √(β² + 4θ_E²))/2, each mapping back to β', () => {
    const rand = mulberry32(42);
    for (let i = 0; i < 50; i++) {
      const tE = uniform(rand, 0.1, 2);
      const beta = uniform(rand, 0, 3);
      const [tp, tm] = imagePositions(beta, tE);
      const root = Math.sqrt(beta * beta + 4 * tE * tE);
      const ex = [(beta + root) / 2, (beta - root) / 2].sort((a, b) => b - a);
      const got = [tp, tm].sort((a, b) => b - a);
      expectNear(got[0], ex[0], 4 * EPS * root, 'θ+');
      expectNear(got[1], ex[1], 8 * EPS * root, 'θ−');
      // Vieta: θ+ + θ− = β, θ+·θ− = −θ_E²; the outer image lies outside the ring, the inner one
      // inside it on the opposite side.
      expectNear(tp + tm, beta, 8 * EPS * root, 'θ+ + θ−');
      expectNear(tp * tm, -tE * tE, 16 * EPS * root * root, 'θ+·θ−');
      expect(got[0]).toBeGreaterThanOrEqual(tE);
      expect(got[1]).toBeLessThanOrEqual(0);
      expect(Math.abs(got[1])).toBeLessThanOrEqual(tE);
      // Both images map back to the source, also when the source direction is rotated.
      const phi = uniform(rand, 0, 2 * Math.PI);
      for (const t of [tp, tm]) {
        if (t === 0) continue;
        const b = lensMap([t * Math.cos(phi), t * Math.sin(phi)], tE);
        // Round-off of the map itself (terms of size max(|θ|, θ_E²/|θ|)) plus the image position’s
        // own error (≲ 4ε·√(β² + 4θ_E²) from the subtraction in the contract’s formula) amplified
        // by dβ/dθ = 1 + θ_E²/θ².
        const scale = Math.max(Math.abs(t), (tE * tE) / Math.abs(t));
        const tol = 16 * EPS * scale + 4 * EPS * root * (1 + (tE * tE) / (t * t));
        expectNear(b[0], beta * Math.cos(phi), tol, 'β_x');
        expectNear(b[1], beta * Math.sin(phi), tol, 'β_y');
      }
    }
  });

  it('for β = 0 both images sit on the Einstein ring', () => {
    const [a, b] = imagePositions(0, 0.8);
    expectNear(Math.max(a, b), 0.8, 4 * EPS, 'θ+');
    expectNear(Math.min(a, b), -0.8, 4 * EPS, 'θ−');
  });
});
