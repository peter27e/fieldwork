import { describe, expect, it } from 'vitest';
import {
  chargeDensity,
  currentDensity,
  electricField,
  electricPotential,
  magneticField,
} from '../../../src/physics/vectors/fields';
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import {
  OUR_UNIVERSE,
  mu0,
  type Constants,
  type FieldSources,
  type PointCharge,
  type Wire,
} from '../../../src/physics/vectors/types';
import { EPS, expectNear, expectRel, expectVecNear, mulberry32, randomUnitVector, simpson, uniform } from '../helpers';

const sources = (
  charges: PointCharge[] = [],
  wires: Wire[] = [],
  uniformE: Vec3 = [0, 0, 0],
  uniformB: Vec3 = [0, 0, 0],
): FieldSources => ({ charges, wires, uniformE, uniformB });

/** Reference Coulomb field and potential of PROMPT.md, point-charge form (valid outside balls). */
function coulombE(cs: PointCharge[], k: Constants, p: Vec3): Vec3 {
  const E: Vec3 = [0, 0, 0];
  for (const c of cs) {
    const d = sub(p, c.pos);
    const r = norm(d);
    add(E, scale(d, c.q / (4 * Math.PI * k.eps0 * r ** 3)), E);
  }
  return E;
}
function coulombPhi(cs: PointCharge[], k: Constants, p: Vec3): number {
  return cs.reduce((s, c) => s + c.q / (4 * Math.PI * k.eps0 * norm(sub(p, c.pos))), 0);
}

/** Reference wire field: μ₀·I/(2π·ρ) outside, μ₀·I·ρ/(2π·a²) inside, along dir × ρ̂. */
function wireB(w: Wire, k: Constants, p: Vec3): Vec3 {
  const d = sub(p, w.point);
  const rho = sub(d, scale(w.dir, dot(d, w.dir)));
  const r = norm(rho);
  const f = r >= w.radius ? (mu0(k) * w.current) / (2 * Math.PI * r * r) : (mu0(k) * w.current) / (2 * Math.PI * w.radius ** 2);
  return scale(cross(w.dir, rho), f);
}

const charges: PointCharge[] = [
  { pos: [0.3, -0.2, 0.1], q: 2.5, radius: 0.2 },
  { pos: [-1.1, 0.7, 0.4], q: -1.2, radius: 0.15 },
  { pos: [0.6, 1.3, -0.9], q: 0.8, radius: 0.3 },
];

function randomOutside(rand: () => number, cs: PointCharge[], half = 3): Vec3 {
  for (;;) {
    const p: Vec3 = [uniform(rand, -half, half), uniform(rand, -half, half), uniform(rand, -half, half)];
    if (cs.every((c) => norm(sub(p, c.pos)) > c.radius * 1.01)) return p;
  }
}

// Field evaluations are sums of a few terms each with ~10 operations: relative error ≲ 1e-14,
// but cancellation between charges can make |E| small; tolerances are relative to Σ|Eᵢ|.
const ROUND = 1e-13;

describe('electricField', () => {
  it('equals Σ qᵢ·(r − rᵢ)/(4π·ε₀·|r − rᵢ|³) at random points outside the balls', () => {
    const rand = mulberry32(1);
    const src = sources(charges);
    for (let i = 0; i < 200; i++) {
      const p = randomOutside(rand, charges);
      const E = electricField(src, OUR_UNIVERSE, p);
      const ref = coulombE(charges, OUR_UNIVERSE, p);
      const sumAbs = charges.reduce((s, c) => s + Math.abs(c.q) / (4 * Math.PI * norm(sub(p, c.pos)) ** 2), 0);
      expectVecNear(E, ref, ROUND * sumAbs, `E at ${p}`);
    }
  });

  it('obeys superposition: field of all sources = sum of fields of each source', () => {
    const rand = mulberry32(2);
    const parts = charges.map((c) => sources([c]));
    const all = sources(charges, [], [0.1, -0.05, 0.2]);
    const uniformOnly = sources([], [], [0.1, -0.05, 0.2]);
    for (let i = 0; i < 50; i++) {
      const p = randomOutside(rand, charges);
      const sum = electricField(uniformOnly, OUR_UNIVERSE, p);
      for (const s of parts) add(sum, electricField(s, OUR_UNIVERSE, p), sum);
      expectVecNear(electricField(all, OUR_UNIVERSE, p), sum, ROUND * (1 + norm(sum)) * 10, 'superposition');
    }
  });

  it('inside a ball is q·(p − pos)/(4π·ε₀·a³), zero at the centre, continuous at r = a', () => {
    const c = charges[0];
    const src = sources([c]);
    const rand = mulberry32(3);
    for (let i = 0; i < 50; i++) {
      const p = add(c.pos, scale(randomUnitVector(rand), c.radius * rand()));
      const ref = scale(sub(p, c.pos), c.q / (4 * Math.PI * c.radius ** 3));
      expectVecNear(electricField(src, OUR_UNIVERSE, p), ref, ROUND * norm(ref) + 1e-15, 'inside field');
    }
    expectVecNear(electricField(src, OUR_UNIVERSE, c.pos), [0, 0, 0], 1e-15, 'centre');
    // Just inside and just outside the surface the field agrees to the relative offset 2·δ.
    const n = randomUnitVector(rand);
    const delta = 1e-9;
    const Ein = electricField(src, OUR_UNIVERSE, add(c.pos, scale(n, c.radius * (1 - delta))));
    const Eout = electricField(src, OUR_UNIVERSE, add(c.pos, scale(n, c.radius * (1 + delta))));
    const Esurf = c.q / (4 * Math.PI * c.radius ** 2);
    // Inside |E| ∝ r gives Esurf·(1 − δ) at r = a·(1 − δ); outside ∝ 1/r² gives ≈ Esurf·(1 − 2δ) at
    // r = a·(1 + δ). Same direction n̂, so they differ by ≈ δ·Esurf; position round-off (~1e-16 relative)
    // is negligible. Tolerance 4δ·Esurf; |Eout| itself is ≈ 2δ below Esurf, hence 3δ below.
    expectVecNear(Ein, Eout, 4 * delta * Esurf, 'continuity at r = a');
    expectNear(norm(Eout), Esurf, 3 * delta * Esurf, '|E| at the surface');
  });

  it('adds the uniform field and nothing from wires', () => {
    const E0: Vec3 = [0.3, -0.4, 1.2];
    const p: Vec3 = [0.4, 0.5, -0.6];
    const wire: Wire = { point: [0, 0, 0], dir: [0, 0, 1], current: 5, radius: 0.1 };
    expectVecNear(electricField(sources([], [wire], E0), OUR_UNIVERSE, p), E0, 1e-15, 'uniform E only');
    expectVecNear(electricField(sources([], [wire]), OUR_UNIVERSE, p), [0, 0, 0], 0, 'wires are neutral');
  });

  it('writes into and returns the out argument', () => {
    const out: Vec3 = [9, 9, 9];
    const r = electricField(sources(charges), OUR_UNIVERSE, [2, 2, 2], out);
    expect(r).toBe(out);
    expectVecNear(out, coulombE(charges, OUR_UNIVERSE, [2, 2, 2]), 1e-14, 'out');
  });

  it('scales as 1/ε₀ in a "What if?" universe (and the uniform field does not)', () => {
    const k: Constants = { eps0: 2.5, c: 1 };
    const p: Vec3 = [1.7, -1.4, 2.1];
    const E1 = electricField(sources(charges), OUR_UNIVERSE, p);
    const E2 = electricField(sources(charges), k, p);
    expectVecNear(E2, scale(E1, 1 / 2.5), ROUND * norm(E1), 'E ∝ 1/ε₀');
    // c does not enter the electrostatic field.
    expectVecNear(electricField(sources(charges), { eps0: 1, c: 3 }, p), E1, ROUND * norm(E1), 'E independent of c');
    const U: Vec3 = [0.1, 0.2, 0.3];
    expectVecNear(electricField(sources([], [], U), k, p), U, 1e-15, 'uniform E is a given field');
  });
});

describe('electricPotential', () => {
  it('equals Σ qᵢ/(4π·ε₀·|r − rᵢ|) outside, zero at infinity', () => {
    const rand = mulberry32(4);
    const src = sources(charges);
    for (let i = 0; i < 100; i++) {
      const p = randomOutside(rand, charges);
      const sumAbs = charges.reduce((s, c) => s + Math.abs(c.q) / (4 * Math.PI * norm(sub(p, c.pos))), 0);
      expectNear(electricPotential(src, OUR_UNIVERSE, p), coulombPhi(charges, OUR_UNIVERSE, p), ROUND * sumAbs, 'φ');
    }
    const far: Vec3 = [1e8, -2e8, 3e8];
    expect(Math.abs(electricPotential(src, OUR_UNIVERSE, far))).toBeLessThan(1e-8);
  });

  it('inside a ball is q·(3 − r²/a²)/(8π·ε₀·a), continuous with the outside at r = a', () => {
    const c = charges[2];
    const src = sources([c]);
    const rand = mulberry32(5);
    for (let i = 0; i < 30; i++) {
      const r = c.radius * rand();
      const p = add(c.pos, scale(randomUnitVector(rand), r));
      const ref = (c.q * (3 - (r * r) / c.radius ** 2)) / (8 * Math.PI * c.radius);
      expectNear(electricPotential(src, OUR_UNIVERSE, p), ref, ROUND * Math.abs(ref), 'φ inside');
    }
    const n = randomUnitVector(rand);
    const delta = 1e-10;
    const pin = add(c.pos, scale(n, c.radius * (1 - delta)));
    const pout = add(c.pos, scale(n, c.radius * (1 + delta)));
    const phiA = c.q / (4 * Math.PI * c.radius);
    // φ is C¹ across the surface: both sides differ from q/(4π·a) by ≈ δ·φ(a).
    expectNear(electricPotential(src, OUR_UNIVERSE, pin), phiA, 2 * delta * Math.abs(phiA), 'φ(a⁻)');
    expectNear(electricPotential(src, OUR_UNIVERSE, pout), phiA, 2 * delta * Math.abs(phiA), 'φ(a⁺)');
    expectNear(electricPotential(src, OUR_UNIVERSE, c.pos), (3 * c.q) / (8 * Math.PI * c.radius), 1e-14, 'φ(centre)');
  });

  it('includes −E·p for the uniform field (zero at the origin)', () => {
    const U: Vec3 = [0.7, -0.2, 0.5];
    const src = sources([], [], U);
    expectNear(electricPotential(src, OUR_UNIVERSE, [0, 0, 0]), 0, 0, 'φ(0)');
    const p: Vec3 = [1.5, 2, -3];
    expectNear(electricPotential(src, OUR_UNIVERSE, p), -dot(U, p), 1e-15, 'φ = −E·p');
  });

  it('satisfies E = −∇φ everywhere (inside, outside, with a uniform field)', () => {
    const src = sources(charges, [], [0.2, -0.1, 0.05]);
    const phi = (p: Vec3) => electricPotential(src, OUR_UNIVERSE, p);
    const rand = mulberry32(6);
    const h = 1e-3;
    const pts: Vec3[] = [];
    for (let i = 0; i < 40; i++) pts.push(randomOutside(rand, charges.map((c) => ({ ...c, radius: c.radius + 3 * h }))));
    for (const c of charges) pts.push(add(c.pos, scale(randomUnitVector(rand), 0.5 * c.radius)));
    for (const p of pts) {
      const grad: Vec3 = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        const at = (s: number) => {
          const q: Vec3 = [p[0], p[1], p[2]];
          q[a] += s;
          return phi(q);
        };
        // 4th-order central difference.
        grad[a] = (-at(2 * h) + 8 * at(h) - 8 * at(-h) + at(-2 * h)) / (12 * h);
      }
      const E = electricField(src, OUR_UNIVERSE, p);
      // Truncation h⁴·|φ⁽⁵⁾(ξ)|/30, ξ within ±2h of p. Along any line ∂ⁿ(1/r) = n!·Pₙ(cos ϑ)/rⁿ⁺¹ up
      // to sign, |Pₙ| ≤ 1, so |∂⁵(q/(4πr))| ≤ 120·|q|/(4π·r⁶) ⇒ truncation ≤ h⁴·|q|/(π·r⁶) ≤ h⁴·|q|/(3·r⁶)
      // with r the smallest distance on the stencil, |p − pos| − 2h (zero inside a ball, where φ is
      // quadratic and the stencil stays inside); round-off ≈ 1.5·ε·|φ|/h per component.
      let tol = 0;
      for (const c of charges) {
        const r = Math.max(norm(sub(p, c.pos)) - 2 * h, c.radius);
        tol += (h ** 4 * Math.abs(c.q)) / (3 * r ** 6) + (4 * EPS * Math.abs(c.q)) / (4 * Math.PI * r * h);
      }
      tol = Math.sqrt(3) * tol + (4 * EPS * 0.3 * 4) / h; // three components; uniform-field part of φ
      expectVecNear(E, scale(grad, -1), tol, `E = −∇φ at ${p}`);
    }
  });

  it('scales as 1/ε₀', () => {
    const p: Vec3 = [2, 0.5, -1];
    const a = electricPotential(sources(charges), OUR_UNIVERSE, p);
    expectRel(electricPotential(sources(charges), { eps0: 4, c: 1 }, p), a / 4, 1e-14, 'φ ∝ 1/ε₀');
  });
});

describe('magneticField', () => {
  const wires: Wire[] = [
    { point: [0.2, -0.3, 0], dir: [0, 0, 1], current: 3, radius: 0.1 },
    { point: [-1, 0.5, 0.4], dir: normalize([0.3, -0.5, 0.8]), current: -1.5, radius: 0.2 },
  ];

  it('of a wire along +z at a point on +x points along +y (right-hand rule), |B| = μ₀·I/(2π·ρ)', () => {
    const w: Wire = { point: [0, 0, 0], dir: [0, 0, 1], current: 2, radius: 0.05 };
    const B = magneticField(sources([], [w]), OUR_UNIVERSE, [0.5, 0, 0]);
    expectVecNear(B, [0, (mu0(OUR_UNIVERSE) * 2) / (2 * Math.PI * 0.5), 0], 1e-15, 'B on +x');
    const B2 = magneticField(sources([], [w]), OUR_UNIVERSE, [0, 0.5, 7]);
    expectVecNear(B2, [-(mu0(OUR_UNIVERSE) * 2) / (2 * Math.PI * 0.5), 0, 0], 1e-15, 'B on +y');
  });

  it('matches the reference at random points, is ⟂ dir and ⟂ ρ̂, invariant along the wire', () => {
    const rand = mulberry32(7);
    for (const w of wires) {
      const src = sources([], [w]);
      for (let i = 0; i < 100; i++) {
        const p: Vec3 = [uniform(rand, -3, 3), uniform(rand, -3, 3), uniform(rand, -3, 3)];
        const B = magneticField(src, OUR_UNIVERSE, p);
        const ref = wireB(w, OUR_UNIVERSE, p);
        expectVecNear(B, ref, ROUND * norm(ref) + 1e-15, 'B vs reference');
        expectNear(dot(B, w.dir), 0, ROUND * norm(B), 'B ⟂ dir');
        const d = sub(p, w.point);
        const rho = sub(d, scale(w.dir, dot(d, w.dir)));
        expectNear(dot(B, rho), 0, ROUND * norm(B) * norm(rho), 'B ⟂ ρ̂');
        const shifted = magneticField(src, OUR_UNIVERSE, add(p, scale(w.dir, uniform(rand, -5, 5))));
        // Shifting by up to 5 along dir moves the computed ρ by round-off ~ 4ε·(|p| + 5) ≈ 8e-15;
        // B ∝ ρ inside and ∝ 1/ρ outside, so |ΔB|/|B| ≈ Δρ/ρ ≤ 1e-12 for ρ ≳ 0.01 (true for these
        // seeded points; a point closer to an axis would need an absolute term).
        expectVecNear(shifted, B, 1e-12 * norm(B), 'translation invariance along the wire');
      }
    }
  });

  it('inside a wire is μ₀·I·ρ/(2π·a²), zero on the axis, continuous at ρ = a', () => {
    const w: Wire = { point: [0.1, 0.2, 0.3], dir: normalize([1, 1, 0]), current: 4, radius: 0.5 };
    const src = sources([], [w]);
    const e1 = normalize([1, -1, 0]);
    const e2: Vec3 = [0, 0, 1];
    for (const rho of [0, 0.1, 0.25, 0.4999]) {
      const p = add(add(w.point, scale(e1, rho * 0.6)), scale(e2, rho * 0.8));
      const B = magneticField(src, OUR_UNIVERSE, p);
      expectNear(norm(B), (mu0(OUR_UNIVERSE) * 4 * rho) / (2 * Math.PI * 0.25), 1e-14, `|B| at ρ = ${rho}`);
    }
    const delta = 1e-9;
    const Bin = magneticField(src, OUR_UNIVERSE, add(w.point, scale(e1, 0.5 * (1 - delta))));
    const Bout = magneticField(src, OUR_UNIVERSE, add(w.point, scale(e1, 0.5 * (1 + delta))));
    const Ba = (mu0(OUR_UNIVERSE) * 4) / (2 * Math.PI * 0.5);
    // ∝ ρ inside gives Ba·(1 − δ), ∝ 1/ρ outside gives Ba/(1 + δ) ≈ Ba·(1 − δ + δ²): they agree to
    // O(δ²) plus round-off; 3δ·Ba is a generous bound that still catches a missing or wrong branch.
    expectVecNear(Bin, Bout, 3 * delta * Ba, 'continuity at ρ = a');
  });

  it('superposes wires and the uniform field; charges give no B', () => {
    const U: Vec3 = [0.01, -0.02, 0.03];
    const p: Vec3 = [1.3, 0.9, -0.4];
    const ref = add(add(wireB(wires[0], OUR_UNIVERSE, p), wireB(wires[1], OUR_UNIVERSE, p)), U);
    expectVecNear(magneticField(sources(charges, wires, [1, 1, 1], U), OUR_UNIVERSE, p), ref, 1e-14, 'B total');
    expectVecNear(magneticField(sources(charges), OUR_UNIVERSE, p), [0, 0, 0], 0, 'static charges make no B');
    const out: Vec3 = [0, 0, 0];
    expect(magneticField(sources([], wires), OUR_UNIVERSE, p, out)).toBe(out);
  });

  it('scales as μ₀ = 1/(ε₀·c²) in a "What if?" universe', () => {
    const p: Vec3 = [1.1, -0.7, 0.2];
    const B1 = magneticField(sources([], wires), OUR_UNIVERSE, p);
    const Bc = magneticField(sources([], wires), { eps0: 1, c: 2 }, p);
    const Be = magneticField(sources([], wires), { eps0: 3, c: 1 }, p);
    expectVecNear(Bc, scale(B1, 1 / 4), ROUND * norm(B1), 'B ∝ 1/c²');
    expectVecNear(Be, scale(B1, 1 / 3), ROUND * norm(B1), 'B ∝ 1/ε₀');
  });
});

describe('chargeDensity and currentDensity', () => {
  it('ρ = 3q/(4π·a³) inside a ball, 0 outside, overlapping balls add', () => {
    const a: PointCharge = { pos: [0, 0, 0], q: 2, radius: 0.5 };
    const b: PointCharge = { pos: [0.6, 0, 0], q: -1, radius: 0.3 };
    const src = sources([a, b]);
    const rhoA = (3 * 2) / (4 * Math.PI * 0.125);
    const rhoB = (3 * -1) / (4 * Math.PI * 0.027);
    expectRel(chargeDensity(src, [0.1, 0.1, 0]), rhoA, 4 * EPS, 'inside a');
    expectRel(chargeDensity(src, [0.4, 0, 0]), rhoA + rhoB, 4 * EPS, 'overlap');
    expectRel(chargeDensity(src, [0.8, 0, 0]), rhoB, 4 * EPS, 'inside b');
    expectNear(chargeDensity(src, [2, 0, 0]), 0, 0, 'outside');
  });

  it('integrates to q over all space (radial integral along random rays)', () => {
    const c: PointCharge = { pos: [0.3, -0.1, 0.2], q: -1.7, radius: 0.4 };
    const src = sources([c]);
    const rand = mulberry32(8);
    for (let i = 0; i < 10; i++) {
      const n = randomUnitVector(rand);
      const f = (r: number) => 4 * Math.PI * r * r * chargeDensity(src, add(c.pos, scale(n, r)));
      // Split at r = a (the density jumps there); Simpson is exact for the r²·const integrand.
      const Q = simpson(f, 0, c.radius * (1 - 1e-12), 2) + simpson(f, c.radius * (1 + 1e-12), 2, 2);
      expectRel(Q, c.q, 1e-10, 'total charge');
    }
  });

  it('J = I/(π·a²)·dir inside a wire, 0 outside; its flux through the cross-section is I', () => {
    const w: Wire = { point: [0.5, 0, -0.2], dir: normalize([0, 0.6, 0.8]), current: 2.2, radius: 0.3 };
    const src = sources([], [w]);
    const J0 = 2.2 / (Math.PI * 0.09);
    const e1: Vec3 = [1, 0, 0];
    const inside = currentDensity(src, add(w.point, scale(e1, 0.2)));
    expectVecNear(inside, scale(w.dir, J0), 1e-14 * J0, 'J inside');
    expectVecNear(currentDensity(src, add(w.point, scale(e1, 0.31))), [0, 0, 0], 0, 'J outside');
    const out: Vec3 = [1, 1, 1];
    expect(currentDensity(src, add(w.point, scale(e1, 0.1)), out)).toBe(out);
    // ∫ J·dir dA over the disc, radial integral ∫₀^a 2πρ·J dρ (Simpson exact for ρ·const).
    const f = (r: number) => 2 * Math.PI * r * dot(currentDensity(src, add(w.point, scale(e1, r))), w.dir);
    expectRel(simpson(f, 0, 0.3 * (1 - 1e-12), 2), 2.2, 1e-10, 'current through the cross-section');
  });
});
