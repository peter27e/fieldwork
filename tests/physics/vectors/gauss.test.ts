import { describe, expect, it } from 'vitest';
import {
  electricFlux,
  enclosedCharge,
  enclosedVolume,
  isInsideSurface,
  surfaceArea,
  surfaceNormalArea,
  surfacePoint,
} from '../../../src/physics/vectors/gauss';
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import {
  OUR_UNIVERSE,
  type ClosedSurface,
  type FieldSources,
  type PointCharge,
  type SurfaceBump,
} from '../../../src/physics/vectors/types';
import {
  EPS,
  diff4Vec,
  expectNear,
  expectVecNear,
  fibonacciDirections,
  mulberry32,
  simpson,
  uniform,
} from '../helpers';

// ---------------------------------------------------------------------------------------------
// Independent reference for the surface of types.ts:
//   X(θ, φ) = center + radius · diag(axes) · ( r(n̂)·n̂ ),  r(n̂) = 1 + Σ aₖ·exp(−γₖ²/(2wₖ²)).
// ---------------------------------------------------------------------------------------------
const angleBetween = (a: Vec3, b: Vec3) => Math.atan2(norm(cross(a, b)), dot(a, b));
const radial = (bumps: SurfaceBump[], n: Vec3) =>
  bumps.reduce((r, b) => r + b.amplitude * Math.exp(-(angleBetween(n, b.dir) ** 2) / (2 * b.width ** 2)), 1);
const nHat = (theta: number, phi: number): Vec3 => [
  Math.sin(theta) * Math.cos(phi),
  Math.sin(theta) * Math.sin(phi),
  Math.cos(theta),
];
function refPoint(s: ClosedSurface, theta: number, phi: number): Vec3 {
  const n = nHat(theta, phi);
  const r = radial(s.bumps, n) * s.radius;
  return [s.center[0] + s.axes[0] * r * n[0], s.center[1] + s.axes[1] * r * n[1], s.center[2] + s.axes[2] * r * n[2]];
}
/** The surface is star-shaped about its centre, so inside ⇔ |local| < r(local/|local|). */
function refInside(s: ClosedSurface, p: Vec3): boolean {
  const l: Vec3 = [
    (p[0] - s.center[0]) / (s.axes[0] * s.radius),
    (p[1] - s.center[1]) / (s.axes[1] * s.radius),
    (p[2] - s.center[2]) / (s.axes[2] * s.radius),
  ];
  const d = norm(l);
  if (d === 0) return true;
  return d < radial(s.bumps, scale(l, 1 / d));
}
/** Precondition helper: the whole ball lies on one side of the surface (checked on 2000 points). */
function ballSide(s: ClosedSurface, c: PointCharge): 'inside' | 'outside' | 'cut' {
  const dirs = fibonacciDirections(2000);
  const inside = refInside(s, c.pos);
  for (const d of dirs) if (refInside(s, add(c.pos, scale(d, c.radius))) !== inside) return 'cut';
  return inside ? 'inside' : 'outside';
}

const sources = (charges: PointCharge[], uniformE: Vec3 = [0, 0, 0]): FieldSources => ({
  charges,
  wires: [],
  uniformE,
  uniformB: [0, 0, 0],
});

const sphere = (center: Vec3, radius: number): ClosedSurface => ({ center, radius, axes: [1, 1, 1], bumps: [] });

const S0 = sphere([0.1, -0.2, 0.05], 1.5);
/** S0 deformed: stretched axes and three bumps (one inward), same centre. */
const S1: ClosedSurface = {
  center: [0.1, -0.2, 0.05],
  radius: 1.5,
  axes: [1.3, 0.8, 1.1],
  bumps: [
    { dir: normalize([1, 1, 0]), amplitude: 0.3, width: 0.4 },
    { dir: [0, 0, -1], amplitude: -0.25, width: 0.5 },
    { dir: normalize([-1, 0.5, 0.3]), amplitude: 0.4, width: 0.3 },
  ],
};
/** S0 squashed hard along y with a deep dent: still encloses the inner charges. */
const S2: ClosedSurface = {
  center: [0.1, -0.2, 0.05],
  radius: 1.5,
  axes: [1.6, 0.55, 0.9],
  bumps: [
    { dir: normalize([0, 0.3, 1]), amplitude: 0.6, width: 0.35 },
    { dir: [1, 0, 0], amplitude: -0.3, width: 0.6 },
  ],
};

const inner: PointCharge[] = [
  { pos: [0.3, 0.0, -0.1], q: 2, radius: 0.05 },
  { pos: [-0.4, -0.1, 0.3], q: -0.7, radius: 0.08 },
  { pos: [0.5, -0.35, 0.2], q: 1.3, radius: 0.04 },
];
const outer: PointCharge[] = [
  { pos: [3, 0.2, 0], q: 5, radius: 0.1 },
  { pos: [0.1, 2.6, -1.9], q: -3, radius: 0.2 },
  { pos: [-2.4, -2, 2], q: 1.1, radius: 0.1 },
];
const Qin = inner.reduce((s, c) => s + c.q, 0);

describe('surfacePoint and surfaceNormalArea', () => {
  const surfaces = { S0, S1, S2 };

  it('surfacePoint follows the formula of types.ts', () => {
    const rand = mulberry32(11);
    for (const [name, s] of Object.entries(surfaces)) {
      for (let i = 0; i < 100; i++) {
        const th = uniform(rand, 0, Math.PI);
        const ph = uniform(rand, 0, 2 * Math.PI);
        // ~20 operations on O(1) numbers.
        expectVecNear(surfacePoint(s, th, ph), refPoint(s, th, ph), 1e-13, `${name} X(θ, φ)`);
      }
      const out: Vec3 = [0, 0, 0];
      expect(surfacePoint(s, 1, 2, out)).toBe(out);
    }
  });

  it('surfaceNormalArea = ∂X/∂θ × ∂X/∂φ (vs 4th-order differences), pointing outward', () => {
    const rand = mulberry32(12);
    for (const [name, s] of Object.entries(surfaces)) {
      for (let i = 0; i < 60; i++) {
        const th = uniform(rand, 0.05, Math.PI - 0.05);
        const ph = uniform(rand, 0, 2 * Math.PI);
        const h = 1e-3;
        const Xt = diff4Vec((t) => refPoint(s, t, ph), th, h) as Vec3;
        const Xp = diff4Vec((p) => refPoint(s, th, p), ph, h) as Vec3;
        const ref = cross(Xt, Xp);
        const N = surfaceNormalArea(s, th, ph);
        // Truncation h⁴·|X⁽⁵⁾|/30. The 5th derivative of e^(−γ²/(2w²)) is He₅(γ/w)·e^(−γ²/(2w²))/w⁵ with
        // max |He₅(x)·e^(−x²/2)| ≈ 5.8, so |X⁽⁵⁾| ≲ R·max(axes)·|a|·6/w⁵ ≈ 2000 (S1: a = 0.4, w = 0.3;
        // S2: a = 0.6, w = 0.35) ⇒ ≈ 7e-11 per derivative, times the other factor |X_θ|, |X_φ| ≲ 3 in the
        // cross product ⇒ ≈ 2e-10; round-off ε·|X|/h ≈ 5e-13. Tolerance 1e-9·(1 + |N|).
        expectVecNear(N, ref, 1e-9 * (1 + norm(ref)), `${name} N(θ, φ)`);
        // Outward: the surface is star-shaped about its centre.
        const X = surfacePoint(s, th, ph);
        expect(dot(N, sub(X, s.center))).toBeGreaterThan(0);
      }
      // At the poles ∂X/∂φ = 0, so N = 0.
      expect(norm(surfaceNormalArea(s, 0, 0.7))).toBeLessThan(1e-12);
      expect(norm(surfaceNormalArea(s, Math.PI, 2.1))).toBeLessThan(1e-12);
    }
  });

  it('for a plain sphere N = R²·sin θ·n̂', () => {
    const s = sphere([1, 2, 3], 0.7);
    for (const [th, ph] of [
      [0.3, 0.1],
      [1.2, 4],
      [2.9, 5.5],
    ]) {
      expectVecNear(surfaceNormalArea(s, th, ph), scale(nHat(th, ph), 0.49 * Math.sin(th)), 1e-15, 'sphere N');
    }
  });
});

describe('isInsideSurface', () => {
  it('agrees with the star-shaped reference at random points and just inside/outside the surface', () => {
    const rand = mulberry32(13);
    for (const s of [S0, S1, S2]) {
      expect(isInsideSurface(s, s.center)).toBe(true);
      expect(isInsideSurface(s, [50, 50, 50])).toBe(false);
      for (let i = 0; i < 300; i++) {
        const p: Vec3 = [uniform(rand, -2.5, 2.5), uniform(rand, -2.5, 2.5), uniform(rand, -2.5, 2.5)];
        expect(isInsideSurface(s, p)).toBe(refInside(s, p));
      }
      for (let i = 0; i < 100; i++) {
        const X = refPoint(s, uniform(rand, 0.01, Math.PI - 0.01), uniform(rand, 0, 2 * Math.PI));
        const d = sub(X, s.center);
        expect(isInsideSurface(s, add(s.center, scale(d, 1 - 1e-6)))).toBe(true);
        expect(isInsideSurface(s, add(s.center, scale(d, 1 + 1e-6)))).toBe(false);
      }
    }
  });
});

describe('surfaceArea and enclosedVolume', () => {
  const tol = 1e-10;

  it('sphere: 4π·R² and 4/3·π·R³', () => {
    const s = sphere([0.3, 0.1, -2], 1.7);
    // Adaptive quadrature to absolute tolerance tol.
    expectNear(surfaceArea(s, tol), 4 * Math.PI * 1.7 ** 2, tol, 'area');
    expectNear(enclosedVolume(s, tol), (4 / 3) * Math.PI * 1.7 ** 3, tol, 'volume');
  });

  it('ellipsoid volume 4/3·π·abc (any axes)', () => {
    const s: ClosedSurface = { center: [0, 0, 0], radius: 1.2, axes: [1.3, 0.8, 1.1], bumps: [] };
    expectNear(enclosedVolume(s, tol), (4 / 3) * Math.PI * 1.2 ** 3 * 1.3 * 0.8 * 1.1, tol, 'ellipsoid volume');
  });

  it('spheroid areas match the closed forms (prolate and oblate, symmetry axis along z or x)', () => {
    const R = 1.1;
    // Prolate (c > a): A = 2πa²·(1 + c/(a·e)·asin e), e = √(1 − a²/c²).
    const ap = 0.7 * R;
    const cp = 1.6 * R;
    const ep = Math.sqrt(1 - (ap * ap) / (cp * cp));
    const Aprolate = 2 * Math.PI * ap * ap * (1 + (cp / (ap * ep)) * Math.asin(ep));
    // Oblate (c < a): A = 2πa²·(1 + (1 − e²)/e · atanh e), e = √(1 − c²/a²).
    const ao = 1.4 * R;
    const co = 0.5 * R;
    const eo = Math.sqrt(1 - (co * co) / (ao * ao));
    const Aoblate = 2 * Math.PI * ao * ao * (1 + ((1 - eo * eo) / eo) * Math.atanh(eo));
    const mk = (axes: Vec3): ClosedSurface => ({ center: [1, -1, 0.5], radius: R, axes, bumps: [] });
    expectNear(surfaceArea(mk([0.7, 0.7, 1.6]), tol), Aprolate, tol, 'prolate (z)');
    expectNear(surfaceArea(mk([1.6, 0.7, 0.7]), tol), Aprolate, tol, 'prolate (x)');
    expectNear(surfaceArea(mk([1.4, 1.4, 0.5]), tol), Aoblate, tol, 'oblate (z)');
    expectNear(surfaceArea(mk([0.5, 1.4, 1.4]), tol), Aoblate, tol, 'oblate (x)');
  });

  it('a bumped sphere matches the surface-of-revolution integrals (independent Simpson reference)', () => {
    // One bump along d, no stretch: axisymmetric about d with radius ρ(γ) = R·(1 + A·e^(−γ²/(2w²))).
    const R = 0.9;
    const A = 0.45;
    const w = 0.4;
    const d = normalize([0.3, -0.5, 0.8]);
    const s: ClosedSurface = { center: [0.2, 0.2, 0.2], radius: R, axes: [1, 1, 1], bumps: [{ dir: d, amplitude: A, width: w }] };
    const rho = (g: number) => R * (1 + A * Math.exp(-(g * g) / (2 * w * w)));
    const drho = (g: number) => R * A * Math.exp(-(g * g) / (2 * w * w)) * (-g / (w * w));
    // V = (2π/3)∫ρ³ sin γ dγ,  A = 2π∫ρ·sin γ·√(ρ² + ρ′²) dγ.
    // Simpson with 40 000 panels: error ≲ π·(π/4e4)⁴·max|f⁗|/180 with f⁗ ~ 1/w⁴ ≈ 40 ⇒ < 1e-14.
    const Vref = ((2 * Math.PI) / 3) * simpson((g) => rho(g) ** 3 * Math.sin(g), 0, Math.PI, 40000);
    const Aref = 2 * Math.PI * simpson((g) => rho(g) * Math.sin(g) * Math.hypot(rho(g), drho(g)), 0, Math.PI, 40000);
    // The bump profile has a kink of size A·e^(−π²/(2w²)) ≈ 2e-14 at the antipode: negligible.
    expectNear(enclosedVolume(s, tol), Vref, 2 * tol, 'bumped volume');
    expectNear(surfaceArea(s, tol), Aref, 2 * tol, 'bumped area');
  });
});

describe('electricFlux (Gauss’s law)', () => {
  const tol = 1e-8;

  for (const [name, s] of Object.entries({ S0, S1, S2 })) {
    it(`${name}: flux of several inside and outside charges equals Q_enclosed/ε₀`, () => {
      for (const c of inner) expect(ballSide(s, c), `precondition: inner charge inside ${name}`).toBe('inside');
      for (const c of outer) expect(ballSide(s, c), `precondition: outer charge outside ${name}`).toBe('outside');
      const r = electricFlux(s, sources([...inner, ...outer]), OUR_UNIVERSE, tol);
      // Gauss’s law is exact; the only error is the quadrature, targeted at tol (absolute).
      expectNear(r.flux, Qin, tol, `${name} flux`);
      expect(Math.abs(r.flux - Qin), 'honest error estimate').toBeLessThanOrEqual(r.errorEstimate + 1e-13);
      expect(r.errorEstimate).toBeLessThanOrEqual(tol);
      expect(r.evaluations).toBeGreaterThan(0);
    });
  }

  it('is unchanged when the surface is deformed without crossing a charge', () => {
    const src = sources([...inner, ...outer]);
    const fluxes = [S0, S1, S2].map((s) => electricFlux(s, src, OUR_UNIVERSE, tol).flux);
    // Each is within tol of Q/ε₀, so pairwise within 2·tol.
    expectNear(fluxes[1], fluxes[0], 2 * tol, 'S1 vs S0');
    expectNear(fluxes[2], fluxes[0], 2 * tol, 'S2 vs S0');
  });

  it('a charge outside gives zero flux, however close it is', () => {
    for (const s of [S0, S1]) {
      for (const c of outer) {
        const r = electricFlux(s, sources([c]), OUR_UNIVERSE, tol);
        expectNear(r.flux, 0, tol, 'outside charge');
      }
    }
    // Just outside S0 (gap 0.05 between the ball and the surface): sharply peaked integrand.
    const near: PointCharge = { pos: add(S0.center, scale(normalize([1, 2, -1]), 1.6)), q: 3, radius: 0.05 };
    expect(ballSide(S0, near)).toBe('outside');
    expectNear(electricFlux(S0, sources([near]), OUR_UNIVERSE, tol).flux, 0, tol, 'charge just outside');
  });

  it('the largest surface (R = 10): a ball just outside or inside is never missed, though its peak is narrow in (θ, φ)', () => {
    const big: ClosedSurface = { center: [0, 0, 0], radius: 10, axes: [1, 1, 1], bumps: [] };
    const golden = Math.PI * (3 - Math.sqrt(5)); // spread over the sphere, poles included
    for (let i = 0; i < 120; i++) {
      const z = 1 - (2 * i) / 119;
      const dir: Vec3 = [Math.sqrt(1 - z * z) * Math.cos(golden * i), Math.sqrt(1 - z * z) * Math.sin(golden * i), z];
      const inside = i % 2 === 0;
      const gap = [0.3, 0.05, 0.01][i % 3]!;
      const ball: PointCharge = { pos: scale(dir, inside ? 10 - gap - 0.05 : 10 + gap + 0.05), q: 1, radius: 0.05 };
      const { flux } = electricFlux(big, sources([ball]), OUR_UNIVERSE, tol);
      expectNear(flux, inside ? 1 / OUR_UNIVERSE.eps0 : 0, tol, `ball ${i}, gap ${gap}, ${inside ? 'inside' : 'outside'}`);
    }
  });

  it('an off-centre charge just inside (gap 0.08), also near the parameter pole, gives q/ε₀', () => {
    const cs: PointCharge[] = [
      { pos: add(S0.center, scale(normalize([-1, 0.5, 0.2]), 1.4)), q: -2.2, radius: 0.02 },
      { pos: add(S0.center, [0.01, -0.02, 1.4]), q: 1.5, radius: 0.02 }, // near θ = 0
    ];
    for (const c of cs) {
      expect(ballSide(S0, c)).toBe('inside');
      const r = electricFlux(S0, sources([c]), OUR_UNIVERSE, tol);
      expectNear(r.flux, c.q, tol, 'charge just inside');
      expect(Math.abs(r.flux - c.q)).toBeLessThanOrEqual(r.errorEstimate + 1e-13);
    }
  });

  it('a uniform field has zero net flux', () => {
    const r = electricFlux(S1, sources([], [0.3, -1.2, 0.7]), OUR_UNIVERSE, tol);
    expectNear(r.flux, 0, tol, 'uniform field');
  });

  it('ε₀ = 2 halves the flux', () => {
    const r = electricFlux(S1, sources([...inner, ...outer]), { eps0: 2, c: 1 }, tol);
    expectNear(r.flux, Qin / 2, tol, 'flux with ε₀ = 2');
  });

  it('when the surface cuts a ball, the flux is the enclosed part of its charge (lens volume)', () => {
    // Unit sphere surface, ball radius a = 0.3 centred at distance d = 0.9: they intersect.
    const R = 1;
    const a = 0.3;
    const d = 0.9;
    const s = sphere([0, 0, 0], R);
    const c: PointCharge = { pos: scale(normalize([1, 1, 1]), d), q: 2, radius: a };
    // Volume of the intersection of two balls (radii R, a; centre distance d):
    // V = π(R + a − d)²·(d² + 2da − 3a² + 2dR + 6aR − 3R²)/(12d).
    const lens = (Math.PI * (R + a - d) ** 2 * (d * d + 2 * d * a - 3 * a * a + 2 * d * R + 6 * a * R - 3 * R * R)) / (12 * d);
    const Qenc = (c.q * lens) / ((4 / 3) * Math.PI * a ** 3);
    const r = electricFlux(s, sources([c]), OUR_UNIVERSE, 1e-7);
    expectNear(r.flux, Qenc, 1e-7, 'flux through a cut ball');
  });

  it('without a tol argument still returns an honest error estimate', () => {
    const r = electricFlux(S1, sources([...inner, ...outer]), OUR_UNIVERSE);
    expect(Math.abs(r.flux - Qin)).toBeLessThanOrEqual(r.errorEstimate + 1e-13);
    // The default must at least be good enough to display 6 significant digits.
    expect(Math.abs(r.flux - Qin)).toBeLessThanOrEqual(1e-6 * Math.abs(Qin));
  });
});

describe('enclosedCharge', () => {
  it('sums the charges whose balls lie inside, exactly, with cut = false', () => {
    for (const s of [S0, S1, S2]) {
      const r = enclosedCharge(s, sources([...inner, ...outer]));
      expect(r.cut).toBe(false);
      // Plain sum of three numbers.
      expectNear(r.charge, Qin, 4 * EPS * 4, 'Q_enclosed');
    }
    expectNear(enclosedCharge(S0, sources(outer)).charge, 0, 0, 'no charge inside');
  });

  it('when a sphere cuts a ball, returns q·V_lens/V_ball and cut = true', () => {
    const R = 1.2;
    const s = sphere([0.5, 0, 0], R);
    for (const [a, d] of [
      [0.3, 1.1],
      [0.5, 1.0],
      [0.2, 1.35],
    ]) {
      const c: PointCharge = { pos: add(s.center, scale(normalize([0.2, -1, 0.4]), d)), q: -1.5, radius: a };
      const lens = (Math.PI * (R + a - d) ** 2 * (d * d + 2 * d * a - 3 * a * a + 2 * d * R + 6 * a * R - 3 * R * R)) / (12 * d);
      const ref = (c.q * lens) / ((4 / 3) * Math.PI * a ** 3);
      const r = enclosedCharge(s, sources([c]));
      expect(r.cut).toBe(true);
      // The contract gives no tolerance for this quadrature; the UI shows Q_enc beside Φ·ε₀ to
      // 6 significant digits, so require 1e-6 relative to |q|.
      expectNear(r.charge, ref, 1e-6 * Math.abs(c.q), `lens charge a = ${a}, d = ${d}`);
    }
  });

  it('agrees with ε₀·Φ when a deformed surface cuts a ball (Gauss’s law, two independent routes)', () => {
    const c: PointCharge = { pos: refPoint(S1, 1.1, 0.6), q: 1.8, radius: 0.15 };
    expect(ballSide(S1, c)).toBe('cut');
    const Q = enclosedCharge(S1, sources([c]));
    expect(Q.cut).toBe(true);
    const flux = electricFlux(S1, sources([c]), OUR_UNIVERSE, 1e-8).flux;
    expectNear(Q.charge, flux, 1e-6 * Math.abs(c.q) + 1e-8, 'Q_enc vs ε₀·Φ');
    // The ball's centre sits on the surface, so a genuine fraction of q is inside.
    expect(Q.charge / c.q).toBeGreaterThan(0.2);
    expect(Q.charge / c.q).toBeLessThan(0.8);
  });
});
