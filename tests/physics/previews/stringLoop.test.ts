import { describe, expect, it } from 'vitest';
import {
  stringPosition,
  stringTangent,
  stringVelocity,
  type StringLoop,
} from '../../../src/physics/previews/stringLoop';
import { dot, norm, type Vec3 } from '../../../src/physics/core/vec3';
import { EPS, diff4Vec, expectNear, expectVecNear, mulberry32, uniform } from '../helpers';

/**
 * Reference: a′(u) = (cos mu, sin mu, 0), b′(v) = (cos ψ·cos nv, sin nv, sin ψ·cos nv), with the
 * zero-mean antiderivatives a(u) = (sin mu, −cos mu, 0)/m, b(v) = (cos ψ·sin nv, −cos nv, sin ψ·sin nv)/n,
 * X(t, σ) = ½·[a(σ − t) + b(σ + t)].
 */
function refX(l: StringLoop, t: number, s: number): Vec3 {
  const u = s - t;
  const v = s + t;
  const { m, n, psi } = l;
  return [
    0.5 * (Math.sin(m * u) / m + (Math.cos(psi) * Math.sin(n * v)) / n),
    0.5 * (-Math.cos(m * u) / m - Math.cos(n * v) / n),
    0.5 * ((Math.sin(psi) * Math.sin(n * v)) / n),
  ];
}

const loops: StringLoop[] = [
  { m: 1, n: 1, psi: 0.7 },
  { m: 1, n: 3, psi: 1.1 },
  { m: 2, n: 3, psi: 0.4 },
  { m: 3, n: 1, psi: Math.PI / 2 },
];

describe('stringLoop (Burden-type closed string, c = 1)', () => {
  it('stringPosition matches X = ½[a(σ − t) + b(σ + t)] with zero-mean a, b', () => {
    const rand = mulberry32(51);
    for (const l of loops) {
      for (let i = 0; i < 100; i++) {
        const t = uniform(rand, -10, 10);
        const s = uniform(rand, 0, 2 * Math.PI);
        // Rounding of the trig arguments m·(σ ∓ t) (|arg| ≲ 50) moves results by ≲ 50·ε.
        expectVecNear(stringPosition(l, t, s), refX(l, t, s), 256 * EPS, `X(${t}, ${s})`);
      }
      const out: Vec3 = [0, 0, 0];
      expect(stringPosition(l, 0.1, 0.2, out)).toBe(out);
    }
  });

  it('satisfies the constraints Ẋ·X′ = 0 and Ẋ² + X′² = 1 everywhere', () => {
    const rand = mulberry32(52);
    for (const l of loops) {
      for (let i = 0; i < 500; i++) {
        const t = uniform(rand, -10, 10);
        const s = uniform(rand, 0, 2 * Math.PI);
        const V = stringVelocity(l, t, s);
        const T = stringTangent(l, t, s);
        // Ẋ = ½(b′ − a′), X′ = ½(a′ + b′) with |a′| = |b′| = 1: exact identities, round-off only.
        expectNear(dot(V, T), 0, 16 * EPS, 'Ẋ·X′');
        expectNear(dot(V, V) + dot(T, T), 1, 16 * EPS, 'Ẋ² + X′²');
        // Nothing moves faster than light.
        expect(norm(V)).toBeLessThanOrEqual(1 + 16 * EPS);
      }
    }
  });

  it('stringVelocity and stringTangent are the partial derivatives of stringPosition', () => {
    const rand = mulberry32(53);
    for (const l of loops) {
      for (let i = 0; i < 50; i++) {
        const t = uniform(rand, -5, 5);
        const s = uniform(rand, 0, 2 * Math.PI);
        const h = 1e-3;
        // 4th-order differences: truncation h⁴·|X⁽⁵⁾|/30 with |X⁽⁵⁾| ≤ ½(m⁴ + n⁴) ≤ 81, i.e. ≤ 3e-12;
        // round-off ≈ 1.5·ε·|X|/h ≈ 3e-13.
        const dXdt = diff4Vec((tt) => stringPosition(l, tt, s), t, h);
        const dXds = diff4Vec((ss) => stringPosition(l, t, ss), s, h);
        expectVecNear(stringVelocity(l, t, s), dXdt, 1e-10, '∂X/∂t');
        expectVecNear(stringTangent(l, t, s), dXds, 1e-10, '∂X/∂σ');
      }
      const out: Vec3 = [0, 0, 0];
      expect(stringVelocity(l, 0.1, 0.2, out)).toBe(out);
      expect(stringTangent(l, 0.1, 0.2, out)).toBe(out);
    }
  });

  it('is periodic: X(t, σ + 2π) = X(t, σ), and X(t + π, σ + π) = X(t, σ) (period π in time)', () => {
    const rand = mulberry32(54);
    for (const l of loops) {
      for (let i = 0; i < 50; i++) {
        const t = uniform(rand, -3, 3);
        const s = uniform(rand, 0, 2 * Math.PI);
        const X = stringPosition(l, t, s);
        // Shifting arguments by multiples of 2π changes trig round-off by ~ε·|argument| ≲ 50·ε.
        expectVecNear(stringPosition(l, t, s + 2 * Math.PI), X, 256 * EPS, 'σ-periodic');
        expectVecNear(stringPosition(l, t + Math.PI, s + Math.PI), X, 256 * EPS, 'half-period');
      }
    }
  });

  it('has its centre of mass at rest at the origin: ∫X dσ/2π = 0 for all t', () => {
    const rand = mulberry32(55);
    for (const l of loops) {
      for (let i = 0; i < 5; i++) {
        const t = uniform(rand, -10, 10);
        const N = 64; // the trapezoid rule is exact for trig polynomials of degree < N
        const mean: Vec3 = [0, 0, 0];
        for (let j = 0; j < N; j++) {
          const X = stringPosition(l, t, (2 * Math.PI * j) / N);
          for (let c = 0; c < 3; c++) mean[c] += X[c] / N;
        }
        expectVecNear(mean, [0, 0, 0], 64 * EPS, 'centre of mass');
      }
    }
  });
});
