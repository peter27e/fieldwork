import { describe, expect, it } from 'vitest';
import { curlFD, divergenceFD, gradientFD } from '../../../src/physics/vectors/operators';
import { electricField, electricPotential, magneticField } from '../../../src/physics/vectors/fields';
import { add, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { OUR_UNIVERSE, mu0, type FieldSources, type PointCharge, type Wire } from '../../../src/physics/vectors/types';
import { EPS, expectNear, expectVecNear, observedOrder } from '../helpers';

const k = OUR_UNIVERSE;
const sources = (charges: PointCharge[], wires: Wire[] = []): FieldSources => ({
  charges,
  wires,
  uniformE: [0, 0, 0],
  uniformB: [0, 0, 0],
});
const Efield = (src: FieldSources) => (p: Vec3, out: Vec3) => electricField(src, k, p, out);
const Bfield = (src: FieldSources) => (p: Vec3, out: Vec3) => magneticField(src, k, p, out);

describe('gradientFD', () => {
  it('is exact (to round-off) for a quadratic, even with a large step', () => {
    // f = 3x² − 2xy + yz + ½z² + x − 4  ⇒  ∇f = (6x − 2y + 1, −2x + z, y + z)
    const f = (p: Vec3) => 3 * p[0] ** 2 - 2 * p[0] * p[1] + p[1] * p[2] + 0.5 * p[2] ** 2 + p[0] - 4;
    const p: Vec3 = [0.7, -1.3, 2.1];
    const exact: Vec3 = [6 * 0.7 + 2 * 1.3 + 1, -1.4 + 2.1, -1.3 + 2.1];
    for (const h of [0.5, 0.1, 1e-3]) {
      // Central differences are exact for quadratics; round-off ≈ ε·|f|/h with |f| ≲ 20.
      expectVecNear(gradientFD(f, p, h), exact, (8 * EPS * 20) / h, `h = ${h}`);
    }
    const out: Vec3 = [0, 0, 0];
    expect(gradientFD(f, p, 0.1, out)).toBe(out);
  });

  it('converges at O(h²) on a nonlinear function', () => {
    // f = sin(x)·e^y + z³  ⇒  ∇f = (cos x·e^y, sin x·e^y, 3z²)
    const f = (p: Vec3) => Math.sin(p[0]) * Math.exp(p[1]) + p[2] ** 3;
    const p: Vec3 = [0.4, 0.3, -0.8];
    const exact: Vec3 = [Math.cos(0.4) * Math.exp(0.3), Math.sin(0.4) * Math.exp(0.3), 3 * 0.64];
    const e = [0.02, 0.01, 0.005].map((h) => norm(sub(gradientFD(f, p, h), exact)));
    // Error = h²/6·f‴ + O(h⁴): order 2 to within the O(h²) relative correction.
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.95);
    expect(observedOrder(e[0], e[1])).toBeLessThan(2.05);
    expect(observedOrder(e[1], e[2])).toBeGreaterThan(1.97);
    expect(observedOrder(e[1], e[2])).toBeLessThan(2.03);
  });

  it('of the potential gives −E', () => {
    const src = sources([
      { pos: [0, 0, 0], q: 1, radius: 0.2 },
      { pos: [1, 1, 0], q: -2, radius: 0.2 },
    ]);
    const p: Vec3 = [0.6, -0.4, 0.5];
    const E = electricField(src, k, p);
    const e = [0.02, 0.01].map((h) => norm(add(gradientFD((x: Vec3) => electricPotential(src, k, x), p, h), E)));
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.9);
    expect(observedOrder(e[0], e[1])).toBeLessThan(2.1);
    // Per component h²/6·|φ‴| with |∂³(q/4πr)| ≤ 3!·|q|/(4π·r⁴) (|∂ⁿ(1/r)| ≤ n!/rⁿ⁺¹ along a line);
    // r = 0.88 and 1.54 here, so ≤ 1e-4·(1/(4π·0.6) + 2/(4π·5.6)) ≈ 1.6e-5, times √3 for |·|: 2.8e-5.
    expect(e[1]).toBeLessThan(1e-4);
  });
});

describe('divergenceFD', () => {
  const ball: PointCharge = { pos: [0.1, -0.2, 0.3], q: 1.7, radius: 0.5 };
  const src = sources([ball, { pos: [2, 1, -1], q: -0.6, radius: 0.1 }]);

  it('div E = ρ/ε₀ inside a uniformly charged ball (field is linear there: exact)', () => {
    const rho = ball.q / ((4 / 3) * Math.PI * ball.radius ** 3);
    for (const p of [
      [0.1, -0.2, 0.3],
      [0.3, -0.1, 0.2],
      [-0.1, -0.3, 0.45],
    ] as Vec3[]) {
      const h = 0.002;
      // The ball's own field is linear (exact differences); the far charge (r ≥ 2.3) contributes
      // (h²/6)·Σ|∂ᵢ⁴φ| ≤ (h²/6)·3·24·|q|/(4π·r⁵) ≈ 1e-7·… ≈ 2e-8; round-off ε·|E|/h ≈ 1e-13.
      expectNear(divergenceFD(Efield(src), p, h), rho / k.eps0, 1e-7, `div E at ${p}`);
    }
  });

  it('div E → 0 outside the charges at O(h²); div B = 0', () => {
    const p: Vec3 = [1.0, 0.6, -0.2];
    const e = [0.04, 0.02, 0.01].map((h) => Math.abs(divergenceFD(Efield(src), p, h)));
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.9);
    expect(observedOrder(e[1], e[2])).toBeGreaterThan(1.9);
    expect(observedOrder(e[1], e[2])).toBeLessThan(2.1);
    const w: Wire = { point: [0, 0, 0], dir: normalize([1, 2, 2]), current: 3, radius: 0.3 };
    const wsrc = sources([], [w]);
    // Inside the wire B is linear in p: central differences are exact, round-off ε·|B|/h.
    expect(Math.abs(divergenceFD(Bfield(wsrc), [0.1, 0.05, -0.1], 0.01))).toBeLessThan(1e-12);
    // Outside, B = ∇ × (A·dir) with A ∝ ln ρ; the central-difference divergence leaves
    // (h²/6)·∂ₓ∂ᵧ(∂ₓ² − ∂ᵧ²)A ≠ 0, which must shrink at O(h²).
    const q: Vec3 = [1.5, -0.5, 0.2];
    const eb = [0.04, 0.02, 0.01].map((h) => Math.abs(divergenceFD(Bfield(wsrc), q, h)));
    expect(observedOrder(eb[0], eb[1])).toBeGreaterThan(1.9);
    expect(observedOrder(eb[1], eb[2])).toBeGreaterThan(1.9);
    expect(observedOrder(eb[1], eb[2])).toBeLessThan(2.1);
  });

  it('converges at O(h²) on an analytic field', () => {
    // F = (sin x·e^y, cos(yz), x·z³ + e^z): div F = cos x·e^y − z·sin(yz) + 3xz² + e^z
    const F = (p: Vec3, out: Vec3) => {
      out[0] = Math.sin(p[0]) * Math.exp(p[1]);
      out[1] = Math.cos(p[1] * p[2]);
      out[2] = p[0] * p[2] ** 3 + Math.exp(p[2]);
      return out;
    };
    const p: Vec3 = [0.3, -0.5, 0.8];
    const exact =
      Math.cos(0.3) * Math.exp(-0.5) - 0.8 * Math.sin(-0.4) + 3 * 0.3 * 0.64 + Math.exp(0.8);
    const e = [0.02, 0.01, 0.005].map((h) => Math.abs(divergenceFD(F, p, h) - exact));
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.95);
    expect(observedOrder(e[0], e[1])).toBeLessThan(2.05);
    expect(observedOrder(e[1], e[2])).toBeGreaterThan(1.97);
    expect(observedOrder(e[1], e[2])).toBeLessThan(2.03);
  });
});

describe('curlFD', () => {
  it('curl B = μ₀·J inside a wire (field is linear there: exact), 0 outside at O(h²)', () => {
    const w: Wire = { point: [0.2, 0.1, 0], dir: normalize([0.3, -0.4, 1]), current: 2.5, radius: 0.4 };
    const src = sources([], [w]);
    const J = scale(w.dir, w.current / (Math.PI * w.radius ** 2));
    for (const off of [
      [0, 0, 0],
      [0.15, 0.1, 0.05],
      [-0.2, 0.1, 0.4],
    ] as Vec3[]) {
      const p = add(w.point, off);
      // Check the precondition: p ± h stays inside the wire.
      const d = sub(p, w.point);
      const along = d[0] * w.dir[0] + d[1] * w.dir[1] + d[2] * w.dir[2];
      expect(norm(sub(d, scale(w.dir, along))) + 0.02).toBeLessThan(w.radius);
      // Linear field: central differences exact, round-off ε·|B|/h.
      expectVecNear(curlFD(Bfield(src), p, 0.01), scale(J, mu0(k)), 1e-12, `curl B at ${off}`);
    }
    const p: Vec3 = [1.5, -0.6, 0.3];
    const e = [0.04, 0.02, 0.01].map((h) => norm(curlFD(Bfield(src), p, h)));
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.9);
    expect(observedOrder(e[1], e[2])).toBeGreaterThan(1.9);
    expect(observedOrder(e[1], e[2])).toBeLessThan(2.1);
    const out: Vec3 = [0, 0, 0];
    expect(curlFD(Bfield(src), p, 0.01, out)).toBe(out);
  });

  it('curl E = 0 for electrostatic fields (at O(h²) outside, exactly inside a ball)', () => {
    const src = sources([
      { pos: [0, 0, 0], q: 1, radius: 0.5 },
      { pos: [1.5, 0, 0.5], q: -2, radius: 0.2 },
    ]);
    const p: Vec3 = [0.8, 0.7, -0.4];
    const e = [0.04, 0.02, 0.01].map((h) => norm(curlFD(Efield(src), p, h)));
    // The Coulomb field’s finite-difference curl has a nonzero h² term in general: with E = −∇φ,
    // (curl_FD E)_z = (h²/6)·(∂ₓ∂ᵧ³ − ∂ₓ³∂ᵧ)φ + O(h⁴). Fourth derivatives of q/(4πr) are of size
    // 24·|q|/(4π·r⁵) (r = 1.14 and 1.34 here), i.e. ≈ 1.0 + 0.9; at h = 0.01 each term is ≲ 3e-5 and
    // the two partly cancel, so 1e-4 for |curl| is an estimate with about a factor 2 to spare.
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.9);
    expect(observedOrder(e[1], e[2])).toBeGreaterThan(1.9);
    expect(e[2]).toBeLessThan(1e-4);
  });

  it('converges at O(h²) on an analytic field', () => {
    // F = (sin x·e^y, cos(yz), x·z³ + e^z): curl F = (y·sin(yz), −z³, −sin x·e^y)
    const F = (p: Vec3, out: Vec3) => {
      out[0] = Math.sin(p[0]) * Math.exp(p[1]);
      out[1] = Math.cos(p[1] * p[2]);
      out[2] = p[0] * p[2] ** 3 + Math.exp(p[2]);
      return out;
    };
    const p: Vec3 = [0.3, -0.5, 0.8];
    const exact: Vec3 = [-0.5 * Math.sin(-0.4), -(0.8 ** 3), -Math.sin(0.3) * Math.exp(-0.5)];
    const e = [0.02, 0.01, 0.005].map((h) => norm(sub(curlFD(F, p, h), exact)));
    expect(observedOrder(e[0], e[1])).toBeGreaterThan(1.95);
    expect(observedOrder(e[0], e[1])).toBeLessThan(2.05);
    expect(observedOrder(e[1], e[2])).toBeGreaterThan(1.97);
    expect(observedOrder(e[1], e[2])).toBeLessThan(2.03);
  });
});
