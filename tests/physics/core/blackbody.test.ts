import { describe, expect, it } from 'vitest';
import { blackbodyColor, blackbodyXYZ, cie1931, planck, xyzToLinearSrgb } from '../../../src/physics/core/blackbody';
import type { Vec3 } from '../../../src/physics/core/vec3';
import { EPS, expectNear, expectRel, expectVecNear, simpson } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

/** Exact SI values (2019 redefinition). */
const H = 6.62607015e-34;
const CL = 299792458;
const KB = 1.380649e-23;

/** x = hc/(λkT) with λ in nm. */
const exponent = (nm: number, T: number): number => (H * CL) / (nm * 1e-9 * KB * T);
/** 2hc²/λ⁵ / (eˣ − 1), per nm instead of per m. */
const planckRef = (nm: number, T: number): number => ((2 * H * CL * CL) / (nm * 1e-9) ** 5 / Math.expm1(exponent(nm, T))) * 1e-9;

/** eˣ multiplies the relative round-off of x by x; λ⁵ and the constants add a few units. */
const planckRel = (nm: number, T: number): number => (32 + 8 * exponent(nm, T)) * EPS;

/** Wyman, Sloan, Shirley, "Simple analytic approximations to the CIE XYZ color matching functions", JCGT 2 (2013), multi-lobe fit with the inverse widths printed in its Table 1. */
const lobe = (l: number, mu: number, a: number, b: number): number => Math.exp(-0.5 * ((l - mu) * (l < mu ? a : b)) ** 2);
const cieRef = (l: number): Vec3 => [
  1.056 * lobe(l, 599.8, 0.0264, 0.0323) + 0.362 * lobe(l, 442.0, 0.0624, 0.0374) - 0.065 * lobe(l, 501.1, 0.049, 0.0382),
  0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322),
  1.217 * lobe(l, 437.0, 0.0845, 0.0278) + 0.681 * lobe(l, 459.0, 0.0385, 0.0725),
];

/** 683·∫B·cmf over 360..830 nm, Simpson with 0.05 nm: far more accurate than the tolerance it is used with. */
const xyzRef = (T: number): Vec3 =>
  [0, 1, 2].map((i) => 683 * simpson((l) => planckRef(l, T) * cieRef(l)[i], 360, 830, 9400)) as Vec3;

/**
 * The contract does not fix the quadrature. Any rule of second order or better with a step of at most 1 nm has a relative error
 * below h²/(12σ²), σ = 11.8 nm the narrowest lobe: 6·10⁻⁴.
 */
const QUAD_REL = 1 / (12 * 11.8 ** 2);

/** Linear sRGB matrix from its definition: primaries of IEC 61966-2-1 and the D65 white point (0.3127, 0.3290). */
function srgbFromXyz(v: Vec3): Vec3 {
  const column = (x: number, y: number): Vec3 => [x / y, 1, (1 - x - y) / y];
  const P = [column(0.64, 0.33), column(0.3, 0.6), column(0.15, 0.06)];
  const det = (a: Vec3, b: Vec3, c: Vec3): number =>
    a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]);
  const solve = (r: Vec3): Vec3 => {
    const d = det(P[0], P[1], P[2]);
    return [det(r, P[1], P[2]) / d, det(P[0], r, P[2]) / d, det(P[0], P[1], r) / d];
  };
  // Each primary is scaled so that (1, 1, 1) gives white.
  const white = solve(column(0.3127, 0.329));
  const s = solve(v);
  return [s[0] / white[0], s[1] / white[1], s[2] / white[2]];
}

/**
 * The published four-decimal matrices differ from each other and from the exact one by up to about 5·10⁻⁴ per entry, because the
 * white point is quoted as (x, y) = (0.3127, 0.3290) or as rounded XYZ values: a column then differs by at most 10⁻³.
 */
const MATRIX_TOL = 1e-3;

// ---------------------------------------------------------------- tests

describe('planck', () => {
  it('is Planck’s law per nm', () => {
    for (const T of [300, 1000, 2042, 5772, 30000, 1e6]) {
      for (const nm of [100, 360, 500, 830, 2000, 10000]) {
        expectRel(planck(nm, T), planckRef(nm, T), planckRel(nm, T), `B(${nm}, ${T})`);
      }
    }
  });

  it('integrates over all wavelengths to σT⁴/π (Stefan–Boltzmann)', () => {
    const sigma = 5.670374419e-8; // W m⁻² K⁻⁴, CODATA 2018, ten digits
    for (const T of [300, 5772]) {
      // In s = ln λ the integrand is smooth and dies off at both ends. λ from 1/40 to 2000 of the peak:
      // the Rayleigh–Jeans tail left out is ~(2000)⁻³ ≈ 1·10⁻¹⁰.
      const peak = 2.897771955e6 / T;
      const total = simpson((s) => planck(Math.exp(s), T) * Math.exp(s), Math.log(peak / 40), Math.log(peak * 2000), 4000);
      expectRel(total, (sigma * T ** 4) / Math.PI, 2e-9, 'radiance');
    }
  });

  it('peaks where Wien’s law says', () => {
    for (const T of [1000, 5772, 20000]) {
      const peak = 2.897771955e6 / T; // nm, CODATA 2018
      const at = planck(peak, T);
      // 10⁻³ away the value is lower by about 10·10⁻⁶ relative, far above round-off.
      expect(at).toBeGreaterThan(planck(peak * 1.001, T));
      expect(at).toBeGreaterThan(planck(peak * 0.999, T));
    }
  });

  it('a Doppler factor D turns T into D·T exactly: B(λ/D, DT) = D⁵·B(λ, T)', () => {
    for (const D of [0.1, 0.5, 2, 7]) {
      for (const nm of [400, 550, 700]) {
        const T = 5000;
        // Both sides carry the round-off of the same exponent.
        expectRel(planck(nm / D, D * T), D ** 5 * planck(nm, T), 2 * planckRel(nm, T), `D = ${D}`);
      }
    }
  });

  it('is 0 for T ≤ 0', () => {
    expect(planck(500, 0)).toBe(0);
    expect(planck(500, -5000)).toBe(0);
  });

  it('does not overflow or give NaN for small nm·T', () => {
    for (const [nm, T] of [[360, 1], [1, 100], [500, 1e-9], [1e-3, 1e-3]]) {
      expect(planck(nm, T)).toBe(0);
    }
    // x ≈ 700: the value is representable although eˣ is nearly the largest double.
    const T = 40;
    expectRel(planck(514, T), planckRef(514, T), planckRel(514, T), 'x = 700');
  });
});

describe('cie1931', () => {
  it('is the multi-lobe fit of Wyman, Sloan and Shirley', () => {
    for (let nm = 360; nm <= 830; nm += 3.7) {
      // Values ≤ 2; a Gaussian e^(−q) carries a relative error of q·ε and q·e^(−q) is bounded.
      expectVecNear(cie1931(nm), cieRef(nm), 32 * EPS, `cmf(${nm})`);
    }
  });

  it('has ȳ near 1 at 555 nm, the peak of the eye', () => {
    // CIE table: ȳ(555) = 1.0000. The fit is published as good to about 1 % of the peak.
    expectNear(cie1931(555)[1], 1, 0.02, 'ȳ(555)');
  });
});

describe('blackbodyXYZ', () => {
  it('is 683 lm/W times the integral of B·(x̄, ȳ, z̄) from 360 to 830 nm', () => {
    for (const T of [1000, 2042, 5772, 20000]) {
      const got = blackbodyXYZ(T);
      const ref = xyzRef(T);
      for (let i = 0; i < 3; i++) {
        // z of a cool body is small and steep, so the error is taken relative to the whole colour.
        expectNear(got[i], ref[i], QUAD_REL * (ref[0] + ref[1] + ref[2]), `XYZ[${i}] at ${T} K`);
      }
    }
  });

  it('gives 6·10⁵ cd/m² at the freezing point of platinum (the old candela)', () => {
    // 60 cd/cm² = 6.00·10⁵ cd/m². The fit of ȳ is good to about 1 %, and 2042 K against 2041.4 K moves the luminance by 0.4 %.
    expectRel(blackbodyXYZ(2042)[1], 6e5, 0.02, 'luminance');
  });

  it('is zero for T ≤ 0 and grows with T in every part', () => {
    expectVecNear(blackbodyXYZ(0), [0, 0, 0], 0);
    expectVecNear(blackbodyXYZ(-10), [0, 0, 0], 0);
    let last: Vec3 = [0, 0, 0];
    for (const T of [500, 1000, 3000, 6000, 12000, 1e5]) {
      const now = blackbodyXYZ(T);
      for (let i = 0; i < 3; i++) expect(now[i]).toBeGreaterThan(last[i]);
      last = now;
    }
  });
});

describe('xyzToLinearSrgb', () => {
  it('is the inverse of the sRGB primaries with D65 white', () => {
    const cases: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.95047, 1, 1.08883], [0.3, 0.6, 0.1]];
    for (const v of cases) expectVecNear(xyzToLinearSrgb(v), srgbFromXyz(v), MATRIX_TOL, `rgb of ${v}`);
  });

  it('maps D65 white to (1, 1, 1)', () => {
    expectVecNear(xyzToLinearSrgb([0.95047, 1, 1.08883]), [1, 1, 1], MATRIX_TOL);
  });

  it('keeps negative parts outside the gamut, is linear and leaves its argument alone', () => {
    const green: Vec3 = [0.0633, 0.71, 0.0782]; // 520 nm, a spectral colour
    const rgb = xyzToLinearSrgb(green);
    expect(rgb[0]).toBeLessThan(0);
    expect(green).toEqual([0.0633, 0.71, 0.0782]);
    const tripled = xyzToLinearSrgb([3 * green[0], 3 * green[1], 3 * green[2]]);
    // Entries of the matrix ≤ 3.3, a few operations.
    expectVecNear(tripled, [3 * rgb[0], 3 * rgb[1], 3 * rgb[2]], 64 * EPS);
  });
});

describe('blackbodyColor', () => {
  it('is the sRGB colour with negative parts set to 0 and the largest part 1', () => {
    for (const T of [800, 1500, 3000, 6504, 15000, 1e5]) {
      const rgb = xyzToLinearSrgb(blackbodyXYZ(T)).map((v) => Math.max(0, v));
      const top = Math.max(...rgb);
      const got = blackbodyColor(T);
      // The matrix can cancel by a factor of about 5 before the division.
      expectVecNear(got, rgb.map((v) => v / top), 128 * EPS, `colour at ${T} K`);
      expect(Math.max(...got)).toBe(1);
      for (const v of got) expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it('runs from red over white to blue', () => {
    const cool = blackbodyColor(1000);
    expect(cool[0]).toBe(1);
    expect(cool[1]).toBeLessThan(0.3);
    expect(cool[2]).toBe(0);
    // Near the colour temperature of D65 the colour is close to white (the Planckian locus passes slightly off it).
    for (const v of blackbodyColor(6504)) expect(v).toBeGreaterThan(0.85);
    const hot = blackbodyColor(30000);
    expect(hot[2]).toBe(1);
    expect(hot[0]).toBeLessThan(0.7);
  });

  it('is black for T ≤ 0 and never NaN for a very cold body', () => {
    expectVecNear(blackbodyColor(0), [0, 0, 0], 0);
    expectVecNear(blackbodyColor(-1), [0, 0, 0], 0);
    for (const T of [1e-3, 1, 30]) {
      for (const v of blackbodyColor(T)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});
