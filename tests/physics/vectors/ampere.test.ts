import { describe, expect, it } from 'vitest';
import {
  enclosedCurrent,
  loopPoint,
  loopTangent,
  magneticCirculation,
  planeBasis,
} from '../../../src/physics/vectors/ampere';
import { add, cross, dot, norm, normalize, perpendicular, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import {
  OUR_UNIVERSE,
  mu0,
  type ClosedLoop,
  type FieldSources,
  type LoopBump,
  type Wire,
} from '../../../src/physics/vectors/types';
import { EPS, diff4Vec, expectNear, expectVecNear, mulberry32, simpson, uniform } from '../helpers';

// ---------------------------------------------------------------------------------------------
// Independent reference for the loop of types.ts:
//   X(t) = center + radius·r(t)·(sx·cos t·e₁ + sy·sin t·e₂),  r(t) = 1 + Σ aₖ·exp(−δₖ²/(2wₖ²)).
// ---------------------------------------------------------------------------------------------
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const radial = (bumps: LoopBump[], t: number) =>
  bumps.reduce((r, b) => r + b.amplitude * Math.exp(-(wrap(t - b.angle) ** 2) / (2 * b.width ** 2)), 1);
function basis(n: Vec3): [Vec3, Vec3] {
  const e1 = perpendicular(n);
  return [e1, cross(n, e1)];
}
function refPoint(l: ClosedLoop, t: number): Vec3 {
  const [e1, e2] = basis(l.normal);
  const r = l.radius * radial(l.bumps, t);
  return add(add(l.center, scale(e1, r * l.stretch[0] * Math.cos(t))), scale(e2, r * l.stretch[1] * Math.sin(t)));
}
/** Is the point where the wire crosses the loop plane inside the loop? (The loop is star-shaped.) */
function piercesInside(l: ClosedLoop, w: Wire): boolean {
  const s = dot(sub(l.center, w.point), l.normal) / dot(w.dir, l.normal);
  const p = sub(add(w.point, scale(w.dir, s)), l.center);
  const [e1, e2] = basis(l.normal);
  const u = dot(p, e1) / l.stretch[0];
  const v = dot(p, e2) / l.stretch[1];
  const t = Math.atan2(v, u);
  return Math.hypot(u, v) < l.radius * radial(l.bumps, t);
}
/** Smallest distance from the wire axis to the loop (sampled densely), to keep wires uncut. */
function clearance(l: ClosedLoop, w: Wire): number {
  let m = Infinity;
  for (let i = 0; i < 4000; i++) {
    const d = sub(refPoint(l, (2 * Math.PI * i) / 4000), w.point);
    m = Math.min(m, norm(sub(d, scale(w.dir, dot(d, w.dir)))));
  }
  return m;
}

/**
 * Area of a disk of radius a whose centre is at distance d from the centre of a circle of radius R,
 * inside that circle (|d − R| < a), as two circular segments cut off by the common chord: x = distance
 * from the circle's centre to the chord, h = half the chord. Written so that nothing cancels for
 * a ≪ R (R − x and d − x in closed form); θ − sin θ·cos θ ≈ ⅔θ³ then loses only ε/θ² relative.
 */
function diskInsideCircle(R: number, a: number, d: number): number {
  const delta = d - R;
  const x = R - (a * a - delta * delta) / (2 * d);
  const dx = (delta * (d + R) + a * a) / (2 * d); // d − x
  const h = Math.sqrt(((a * a - delta * delta) / (2 * d)) * (R + x));
  const t1 = Math.atan2(h, x);
  const t2 = Math.atan2(h, dx);
  return R * R * (t1 - (h / R) * (x / R)) + a * a * (t2 - (h / a) * (dx / a));
}

const sources = (wires: Wire[], uniformB: Vec3 = [0, 0, 0]): FieldSources => ({
  charges: [{ pos: [0.1, 0.1, 0.1], q: 3, radius: 0.1 }], // a charge, which must not matter
  wires,
  uniformE: [0.5, 0, 0],
  uniformB,
});

const L0: ClosedLoop = { center: [0.2, -0.1, 0.3], normal: [0, 0, 1], radius: 1, stretch: [1, 1], bumps: [] };
const L1: ClosedLoop = {
  center: [0.1, 0, 0.2],
  normal: normalize([0.2, 0.1, 1]),
  radius: 1.1,
  stretch: [1.6, 0.7],
  bumps: [
    { angle: 0.5, amplitude: 0.3, width: 0.3 },
    { angle: 2.5, amplitude: -0.2, width: 0.4 },
    { angle: -1.8, amplitude: 0.5, width: 0.25 },
  ],
};
const L2: ClosedLoop = {
  center: [-0.3, 0.4, 0],
  normal: normalize([-0.7, 0.2, 0.68]),
  radius: 0.9,
  stretch: [0.6, 1.5],
  bumps: [{ angle: 1.2, amplitude: 0.4, width: 0.5 }],
};

const tol = 1e-9;

describe('planeBasis, loopPoint, loopTangent', () => {
  it('planeBasis: e₁ = perpendicular(n), e₂ = n × e₁, orthonormal and right-handed', () => {
    const rand = mulberry32(21);
    for (let i = 0; i < 50; i++) {
      const n = normalize([uniform(rand, -1, 1), uniform(rand, -1, 1), uniform(rand, -1, 1)]);
      const [e1, e2] = planeBasis(n);
      expectVecNear(e1, perpendicular(n), 4 * EPS, 'e₁');
      expectVecNear(e2, cross(n, e1), 4 * EPS, 'e₂');
      expectNear(dot(e1, n), 0, 4 * EPS, 'e₁·n');
      expectNear(dot(e2, n), 0, 4 * EPS, 'e₂·n');
      expectNear(norm(e2), 1, 4 * EPS, '|e₂|');
      expectVecNear(cross(e1, e2), n, 8 * EPS, 'e₁ × e₂ = n');
    }
  });

  it('loopPoint follows the formula of types.ts', () => {
    const rand = mulberry32(22);
    for (const l of [L0, L1, L2]) {
      for (let i = 0; i < 100; i++) {
        const t = uniform(rand, 0, 2 * Math.PI);
        expectVecNear(loopPoint(l, t), refPoint(l, t), 1e-13, 'X(t)');
      }
      const out: Vec3 = [0, 0, 0];
      expect(loopPoint(l, 1, out)).toBe(out);
    }
  });

  it('loopTangent = dX/dt (vs 4th-order differences) and runs counter-clockwise about +normal', () => {
    const rand = mulberry32(23);
    for (const l of [L0, L1, L2]) {
      for (let i = 0; i < 100; i++) {
        const t = uniform(rand, 0, 2 * Math.PI);
        const h = 1e-3;
        const ref = diff4Vec((s) => refPoint(l, s), t, h);
        // Truncation h⁴·|X⁽⁵⁾|/30. The 5th derivative of a Gaussian bump is He₅(δ/w)·e^(−δ²/(2w²))/w⁵ with
        // max |He₅(x)·e^(−x²/2)| ≈ 5.8, so |X⁽⁵⁾| ≲ R·max(s)·|a|·6/w⁵ ≈ 1.1·1.6·0.5·6/0.25⁵ ≈ 5400
        // ⇒ ≈ 2e-10; round-off ε·|X|/h ≈ 1e-12. Tolerance 1e-9.
        expectVecNear(loopTangent(l, t), ref, 1e-9, 'dX/dt');
        const T = loopTangent(l, t);
        expect(dot(cross(sub(loopPoint(l, t), l.center), T), l.normal)).toBeGreaterThan(0);
      }
    }
  });
});

describe('magneticCirculation (Ampère’s law)', () => {
  const I = 2.3;
  const wireAt = (l: ClosedLoop, offset: [number, number], dir: Vec3, current = I, radius = 0.05): Wire => {
    const [e1, e2] = basis(l.normal);
    return { point: add(add(l.center, scale(e1, offset[0])), scale(e2, offset[1])), dir: normalize(dir), current, radius };
  };

  const check = (l: ClosedLoop, wires: Wire[], expectedCurrent: number, what: string, uniformB: Vec3 = [0, 0, 0]) => {
    for (const w of wires) expect(clearance(l, w), `precondition: wire not cut (${what})`).toBeGreaterThan(w.radius);
    const r = magneticCirculation(l, sources(wires, uniformB), OUR_UNIVERSE, tol);
    const exact = mu0(OUR_UNIVERSE) * expectedCurrent;
    // Ampère’s law is exact; the only error is the adaptive quadrature, targeted at tol.
    expectNear(r.circulation, exact, tol, what);
    expect(Math.abs(r.circulation - exact), `honest estimate (${what})`).toBeLessThanOrEqual(r.errorEstimate + 1e-14);
    expect(r.errorEstimate).toBeLessThanOrEqual(tol);
    expect(r.evaluations).toBeGreaterThan(0);
  };

  it('circle around a wire along +normal: Γ = μ₀·I; reversed wire: −μ₀·I', () => {
    check(L0, [wireAt(L0, [0, 0], L0.normal)], I, 'coaxial');
    check(L0, [wireAt(L0, [0, 0], scale(L0.normal, -1))], -I, 'coaxial, reversed');
  });

  it('off-centre and tilted-but-piercing wires: Γ = ±μ₀·I (sign of dir·normal)', () => {
    const cases: [ClosedLoop, [number, number], Vec3][] = [
      [L0, [0.55, -0.4], [0, 0, 1]],
      [L0, [-0.3, 0.6], [0.6, -0.5, 1]],
      [L0, [0.2, 0.2], [1.5, 0.4, -0.3]], // strongly tilted, current crosses the plane downwards
      [L1, [0.9, 0.1], [0.3, 0.2, 1]],
      [L1, [-0.4, -0.3], [-1, 0.5, -0.8]],
      [L2, [0.1, 0.6], [0.5, -0.5, 1]],
    ];
    for (const [l, off, dir] of cases) {
      const w = wireAt(l, off, dir);
      expect(piercesInside(l, w), 'precondition: wire pierces the loop').toBe(true);
      check(l, [w], Math.sign(dot(w.dir, l.normal)) * I, `wire at ${off} dir ${dir}`);
    }
  });

  it('is unchanged when the loop is stretched, bumped and tilted (same linked current)', () => {
    const w: Wire = { point: [0.25, -0.08, -3], dir: normalize([0.02, 0.01, 1]), current: I, radius: 0.04 };
    const variants: ClosedLoop[] = [
      L0,
      { ...L0, stretch: [1.7, 0.6] },
      { ...L0, stretch: [0.8, 1.3], bumps: L1.bumps },
      { ...L0, normal: normalize([0.4, -0.3, 1]), stretch: [1.2, 0.9], bumps: [{ angle: 2, amplitude: -0.3, width: 0.6 }] },
      { ...L0, normal: normalize([-0.9, 0.2, 0.5]), stretch: [1.5, 1], bumps: L2.bumps },
    ];
    const values = variants.map((l) => {
      expect(piercesInside(l, w), 'precondition: wire pierces the loop').toBe(true);
      check(l, [w], I, 'deformed loop');
      return magneticCirculation(l, sources([w]), OUR_UNIVERSE, tol).circulation;
    });
    for (const v of values) expectNear(v, values[0], 2 * tol, 'same circulation for every shape');
  });

  it('a wire outside the loop gives zero, also when it passes close by', () => {
    for (const [l, off] of [
      [L0, [1.5, 0.3]],
      [L0, [1.08, 0]], // gap 0.08 − 0.05 = 0.03 outside the circle
      [L1, [0.2, 1.5]],
      [L2, [-1.2, -0.2]],
    ] as [ClosedLoop, [number, number]][]) {
      const w = wireAt(l, off, [0.2, 0.3, 1]);
      expect(piercesInside(l, w), 'precondition: wire misses the loop').toBe(false);
      check(l, [w], 0, `outside wire ${off}`);
    }
  });

  it('a wire just inside the loop (gap 0.03) gives μ₀·I: sharply peaked integrand', () => {
    check(L0, [wireAt(L0, [0, 0.92], L0.normal)], I, 'wire just inside');
  });

  it('two wires with opposite currents: both inside cancel, one inside counts alone', () => {
    const a = wireAt(L1, [0.5, 0], L1.normal, 3);
    const b = wireAt(L1, [-0.5, 0.1], scale(L1.normal, -1), 3);
    expect(piercesInside(L1, a) && piercesInside(L1, b)).toBe(true);
    check(L1, [a, b], 0, 'opposite currents, both inside');
    const c = wireAt(L1, [-0.5, 0.1], scale(L1.normal, -1), 1.5);
    check(L1, [a, c], 3 - 1.5, 'unequal opposite currents');
    const outside = wireAt(L1, [0, 2.2], scale(L1.normal, -1), 3);
    expect(piercesInside(L1, outside)).toBe(false);
    check(L1, [a, outside], 3, 'one inside, one outside');
  });

  it('a uniform B has zero circulation', () => {
    check(L1, [], 0, 'uniform B', [0.4, -0.3, 0.9]);
  });

  it('scales with μ₀ = 1/(ε₀·c²) in a "What if?" universe', () => {
    const w = wireAt(L1, [0.2, 0.1], L1.normal);
    for (const k of [
      { eps0: 1, c: 2 },
      { eps0: 3, c: 1 },
      { eps0: 0.5, c: 0.7 },
    ]) {
      const r = magneticCirculation(L1, sources([w]), k, tol);
      expectNear(r.circulation, mu0(k) * I, tol, `μ₀ = ${mu0(k)}`);
    }
  });

  it('inside a thick wire it measures only the enclosed current I·(loop area)/(π·a²)', () => {
    const a = 0.8;
    const w: Wire = { point: [0, 0, -1], dir: [0, 0, 1], current: I, radius: a };
    const small: ClosedLoop = { center: [0.05, -0.02, 0], normal: [0, 0, 1], radius: 0.3, stretch: [1.4, 0.8], bumps: [{ angle: 0.3, amplitude: 0.2, width: 0.4 }] };
    for (let i = 0; i < 2000; i++) expect(norm(sub(refPoint(small, (2 * Math.PI * i) / 2000), [0, 0, 0]))).toBeLessThan(a);
    // Area enclosed = ½∮(x·dy − y·dx); in the (e₁, e₂) plane this is ½∫ R²·r(t)²·sx·sy dt.
    const area = 0.5 * simpson((t) => (0.3 * radial(small.bumps, t)) ** 2 * 1.4 * 0.8, 0, 2 * Math.PI, 20000);
    const r = magneticCirculation(small, sources([w]), OUR_UNIVERSE, tol);
    expectNear(r.circulation, (mu0(OUR_UNIVERSE) * I * area) / (Math.PI * a * a), tol, 'partial current');
  });
});

describe('enclosedCurrent', () => {
  it('counts wires that pierce the loop, positive along +normal, cut = false', () => {
    const wires: Wire[] = [
      { point: add(L1.center, [0.1, 0.1, 0]), dir: normalize([0.1, 0.3, 1]), current: 2, radius: 0.05 },
      { point: add(L1.center, [-0.3, 0.2, 0]), dir: normalize([0.4, 0, -1]), current: 0.7, radius: 0.05 },
      { point: add(L1.center, [3, 0, 0]), dir: [0, 0, 1], current: 10, radius: 0.05 },
    ];
    for (const w of wires) expect(clearance(L1, w)).toBeGreaterThan(w.radius);
    expect(wires.map((w) => piercesInside(L1, w))).toEqual([true, true, false]);
    const r = enclosedCurrent(L1, sources(wires));
    expect(r.cut).toBe(false);
    expectNear(r.current, 2 - 0.7, 4 * EPS * 3, 'I_enclosed');
  });

  it('flags a wire whose cross-section crosses the loop and returns the enclosed part', () => {
    const a = 0.5;
    const w: Wire = { point: [0, 0, 0], dir: [0, 0, 1], current: 4, radius: a };
    const loop: ClosedLoop = { center: [0, 0, 0], normal: [0, 0, 1], radius: 0.3, stretch: [1, 1], bumps: [] };
    const r = enclosedCurrent(loop, sources([w]));
    expect(r.cut).toBe(true);
    // Uniform current density: enclosed I·(πr²)/(πa²). The contract fixes no accuracy for the
    // cut case; the UI compares μ₀·I_enc with Γ to 6 significant digits.
    expectNear(r.current, (4 * 0.09) / 0.25, 1e-6 * 4, 'partial current');
    const half: ClosedLoop = { center: [0.5, 0, 0], normal: [0, 0, 1], radius: 0.5, stretch: [1, 1], bumps: [] };
    expect(enclosedCurrent(half, sources([w])).cut).toBe(true);
  });

  it('returns the enclosed part of a thin wire wherever it crosses the loop (narrow integrand)', () => {
    // The Vectors mode's defaults: loop R = 2.5 (normal +y), wire radius a = 0.12 along the normal.
    // Seen from the loop centre the wire covers only ≈ 2a/R ≈ 0.1 rad of the 2π of polar angle, so a
    // quadrature over all angles must find that window before it can integrate over it.
    const loop: ClosedLoop = { center: [0, 0, 0], normal: [0, 1, 0], radius: 2.5, stretch: [1, 1], bumps: [] };
    const R = 2.5;
    const a = 0.12;
    const I = 1;
    for (const t of [0.3, 1, 2, 3, 4.4, 5.9]) {
      const onCurve = loopPoint(loop, t);
      for (const delta of [0, 0.08, -0.08]) {
        const d = R + delta;
        const w: Wire = { point: scale(onCurve, d / R), dir: [0, 1, 0], current: I, radius: a };
        const r = enclosedCurrent(loop, sources([w]));
        expect(r.cut, `t = ${t}, δ = ${delta}`).toBe(true);
        // Same accuracy target as the cut case above (the UI compares μ₀·I_enc with Γ to 6 digits);
        // the reference is good to ~1e-12 here (θ ≈ 0.05 in diskInsideCircle).
        expectNear(r.current, (I * diskInsideCircle(R, a, d)) / (Math.PI * a * a), 1e-6 * I, `I_enc, t = ${t}, δ = ${delta}`);
      }
    }
  });

  it('flags a thin wire crossed by a large loop between two curve samples', () => {
    // Slider extremes of the Vectors mode: loop size R = 8 with stretch 2.5 on both axes (a circle of
    // radius 20), wire radius a = 0.05. Evenly spaced samples of the curve, N of them, are 2π·20/N
    // apart, more than 2a for N < 1257, so a wire can sit between two samples without touching any.
    // The axis lies at the polar angle halfway between the samples of a 1024-point sampling, at
    // distance d = 20 + δ from the centre: on the curve (δ = 0) and grazing it from either side.
    const loop: ClosedLoop = { center: [0, 0, 0], normal: [0, 0, 1], radius: 8, stretch: [2.5, 2.5], bumps: [] };
    const R = 20;
    const a = 0.05;
    const I = 4;
    const mid = loopPoint(loop, Math.PI / 1024);
    for (const delta of [0, 0.04, -0.04]) {
      const d = R + delta;
      const w: Wire = { point: scale(mid, d / R), dir: [0, 0, 1], current: I, radius: a };
      const r = enclosedCurrent(loop, sources([w]));
      expect(r.cut, `δ = ${delta}`).toBe(true);
      // Same 1e-6·I target as above; the reference loses ε/θ² ≈ 4e-11 relative (θ ≈ 2.5e-3).
      expectNear(r.current, (I * diskInsideCircle(R, a, d)) / (Math.PI * a * a), 1e-6 * I, `I_enc, δ = ${delta}`);
    }
  });
});
