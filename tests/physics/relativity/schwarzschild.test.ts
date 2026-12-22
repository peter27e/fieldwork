import { describe, expect, it } from 'vitest';
import {
  CRITICAL_IMPACT,
  HORIZON,
  ISCO,
  PHOTON_SPHERE,
  circularEnergy,
  circularMomentum,
  circularRate,
  circularSpeed,
  closestApproach,
  deflection,
  diskShift,
  flamm,
  orbitalRate,
  periapsisAdvance,
  rainSpeed,
  rainTime,
  staticRate,
} from '../../../src/physics/relativity/schwarzschild';
import { AU_M, C_SI, GM_SUN, SUN_LENGTH_M, SUN_TIME_S } from '../../../src/physics/relativity/units';
import { EPS, diff4, expectNear, expectRel, simpson } from '../helpers';

const BC = 3 * Math.sqrt(3);

// ---------------------------------------------------------------- independent reference functions

/** Largest root of r³ − b²r + 2b² by bisection between the cubic's minimum b/√3 and b. */
function turningRadius(b: number): number {
  let lo = b / Math.sqrt(3);
  let hi = b;
  for (let i = 0; i < 200; i++) {
    const m = 0.5 * (lo + hi);
    if (m * m * m - b * b * m + 2 * b * b > 0) hi = m;
    else lo = m;
  }
  return 0.5 * (lo + hi);
}

/**
 * Deflection 2∫₀^{u0} du/√(1/b² − u² + 2u³) − π. With u = u0(1 − s²) the root singularity cancels:
 * the integrand is 2√u0/√g, g = u0 + u − 2(u0² + u0·u + u²), smooth on [0, 1]. Also returns the
 * Richardson estimate of the Simpson error.
 */
function deflectionQuadrature(b: number): { value: number; error: number } {
  const u0 = 1 / turningRadius(b);
  const f = (s: number): number => {
    const u = u0 * (1 - s * s);
    return (2 * Math.sqrt(u0)) / Math.sqrt(u0 + u - 2 * (u0 * u0 + u0 * u + u * u));
  };
  const coarse = 2 * simpson(f, 0, 1, 20000) - Math.PI;
  const fine = 2 * simpson(f, 0, 1, 40000) - Math.PI;
  return { value: fine, error: Math.abs(fine - coarse) };
}

/** 1/h² of the orbit with turning points u1 < u2 (roots of the cubic in (du/dφ)²; the third root is ½ − u1 − u2). */
const inverseH2 = (u1: number, u2: number): number => u1 * u2 + (u1 + u2) * (0.5 - u1 - u2);

/** Angle between two successive closest points from u'' + u = 1/h² + 3u² (RK4), minus 2π. */
function advanceByOde(rMin: number, rMax: number, steps: number): number {
  const k = inverseH2(1 / rMax, 1 / rMin);
  const acc = (u: number): number => k + 3 * u * u - u;
  const step = (u: number, v: number, h: number): [number, number] => {
    const a1 = acc(u);
    const u2 = u + 0.5 * h * v, v2 = v + 0.5 * h * a1;
    const a2 = acc(u2);
    const u3 = u + 0.5 * h * v2, v3 = v + 0.5 * h * a2;
    const a3 = acc(u3);
    const u4 = u + h * v3, v4 = v + h * a3;
    const a4 = acc(u4);
    return [u + (h / 6) * (v + 2 * v2 + 2 * v3 + v4), v + (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4)];
  };
  const h = (2 * Math.PI) / steps;
  let u = 1 / rMin, v = 0, phi = 0;
  let risen = false;
  for (let i = 0; i < 100 * steps; i++) {
    const [nu, nv] = step(u, v, h);
    if (nv > 0) risen = true; // past the farthest point, on the way back in
    if (risen && nv <= 0) {
      // u' = 0 inside this step: Newton on the step length, d(u')/dh = u''.
      let s = (h * v) / (v - nv);
      for (let j = 0; j < 5; j++) {
        const [su, sv] = step(u, v, s);
        s -= sv / acc(su);
      }
      return phi + s - 2 * Math.PI;
    }
    u = nu;
    v = nv;
    phi += h;
  }
  throw new Error('advanceByOde: no second closest point');
}

/** (dr/dτ)² = E² − (1 − 2/r)(1 + h²/r²). */
const potential = (r: number, h: number): number => (1 - 2 / r) * (1 + (h * h) / (r * r));

// ---------------------------------------------------------------- tests

describe('known radii and clocks', () => {
  it('has the horizon, photon sphere, innermost stable orbit and critical impact', () => {
    expect(HORIZON).toBe(2);
    expect(PHOTON_SPHERE).toBe(3);
    expect(ISCO).toBe(6);
    // One square root and one product: at most 2 ulp.
    expectRel(CRITICAL_IMPACT, Math.sqrt(27), 4 * EPS, '3√3');
    // b(r) = r/√(1 − 2/r) of a tangential ray is least on the photon sphere, where it is the critical impact.
    const b = (r: number) => r / Math.sqrt(1 - 2 / r);
    expectRel(CRITICAL_IMPACT, b(PHOTON_SPHERE), 8 * EPS, 'b at r = 3');
    expect(b(2.99)).toBeGreaterThan(CRITICAL_IMPACT);
    expect(b(3.01)).toBeGreaterThan(CRITICAL_IMPACT);
  });

  it('clock rates of resting and circling clocks', () => {
    for (const r of [2.5, 3.5, 6, 20, 1e4]) {
      // A few roundings, amplified by at most 1/(1 − 3/r) ≤ 7 in the subtraction.
      expectRel(staticRate(r), Math.sqrt(1 - 2 / r), 32 * EPS, 'static');
      if (r > 3) {
        expectRel(circularRate(r), Math.sqrt(1 - 3 / r), 32 * EPS, 'circular');
        // dτ/dt = staticRate·√(1 − v²) with the locally measured speed.
        const v = circularSpeed(r);
        expectRel(circularRate(r), staticRate(r) * Math.sqrt(1 - v * v), 64 * EPS, 'time dilation product');
        // v = r·dφ/dt over the rate of a clock at rest.
        expectRel(v, (r * orbitalRate(r)) / staticRate(r), 64 * EPS, 'speed from Ω');
      }
      expectRel(orbitalRate(r), r ** -1.5, 8 * EPS, 'Ω');
    }
    for (const r of [2, 1.5, 0.1]) expect(staticRate(r)).toBe(0);
    for (const r of [3, 2.5, 1]) {
      expect(circularRate(r)).toBe(0);
      expect(circularSpeed(r)).toBeNaN();
      expect(circularEnergy(r)).toBeNaN();
      expect(circularMomentum(r)).toBeNaN();
    }
  });

  it('circular energy and momentum solve the radial equation and its derivative', () => {
    for (const r of [3.5, 4, 6, 10, 100]) {
      const E = circularEnergy(r), h = circularMomentum(r);
      expectRel(E, (1 - 2 / r) / Math.sqrt(1 - 3 / r), 32 * EPS, 'E');
      expectRel(h, Math.sqrt(r) / Math.sqrt(1 - 3 / r), 32 * EPS, 'h');
      // E² = V(r): a dozen roundings of numbers of size E² ≤ 4.
      expectNear(E * E, potential(r, h), 64 * EPS * E * E, 'E² = V');
      // V'(r) = 0, fourth-order difference with step 1e-3·r: truncation (step/r)⁴·V ≈ 1e-12/r, rounding ε·V/step ≈ 2e-13/r.
      expectNear(diff4((x) => potential(x, h), r, 1e-3 * r), 0, (1e-10 * E * E) / r, "V'");
    }
  });

  it('the innermost stable orbit is where the second derivative vanishes', () => {
    const second = (r: number, h: number) => {
      const d = 1e-2;
      const f = (x: number) => potential(x, h);
      return (-f(r + 2 * d) + 16 * f(r + d) - 30 * f(r) + 16 * f(r - d) - f(r - 2 * d)) / (12 * d * d);
    };
    // Truncation d⁴·V⁽⁶⁾/90 ≈ 1e-12, rounding 64ε/(12 d²) ≈ 1e-11.
    expectNear(second(ISCO, circularMomentum(ISCO)), 0, 1e-9, "V'' at 6");
    expect(second(5, circularMomentum(5))).toBeLessThan(-1e-4); // unstable inside
    expect(second(8, circularMomentum(8))).toBeGreaterThan(1e-4); // stable outside
    for (const r of [5.9, 6.1]) {
      expect(circularEnergy(r)).toBeGreaterThan(circularEnergy(ISCO));
      expect(circularMomentum(r)).toBeGreaterThan(circularMomentum(ISCO));
    }
    expectRel(circularEnergy(ISCO), Math.sqrt(8 / 9), 8 * EPS, 'E at 6');
  });
});

describe('light', () => {
  it('closest approach is the largest root of the cubic', () => {
    for (const b of [BC * (1 + 1e-6), 5.3, 6, 10, 100, 1e6]) {
      const r = closestApproach(b);
      // Residual of a root known to a few ulp: the terms are of size r³, so 64ε·r³.
      expectNear(r ** 3 - b * b * r + 2 * b * b, 0, 64 * EPS * r ** 3, `cubic at b = ${b}`);
      expect(r).toBeGreaterThan(3);
      expect(r).toBeGreaterThan(b / Math.sqrt(3)); // the outer of the two positive roots
    }
    expect(closestApproach(CRITICAL_IMPACT * (1 - 1e-12))).toBeNaN();
    expect(closestApproach(1)).toBeNaN();
  });

  it('deflection agrees with a direct quadrature', () => {
    for (const b of [BC * 1.001, BC * 1.05, 6, 10, 30, 1000]) {
      const ref = deflectionQuadrature(b);
      // Rounding of b and of the turning point is amplified by 1/(b/b_c − 1); plus the Simpson estimate.
      const delta = Math.min(1, b / BC - 1);
      const tol = (256 * EPS * (Math.PI + ref.value)) / delta + ref.error;
      expectNear(deflection(b), ref.value, tol, `deflection(${b})`);
    }
  });

  it('far out it is 4/b + 15π/(4b²)', () => {
    for (const b of [100, 1000]) {
      const two = 4 / b + (15 * Math.PI) / (4 * b * b);
      // Next term of the series: 128/(3b³), then 3465π/(64b⁴); twice the latter covers the rest.
      const three = two + 128 / (3 * b ** 3);
      expectNear(deflection(b), three, (2 * 3465 * Math.PI) / (64 * b ** 4) + 64 * EPS * Math.PI, `b = ${b}`);
    }
  });

  it('grows like −ln(b − b_c) near the critical impact and is infinite below', () => {
    // Darwin's limit: −ln(b/b_c − 1) + ln(216·(7 − 4√3)) − π, left out: O(δ·ln δ).
    for (const d of [1e-4, 1e-6, 1e-8]) {
      const want = -Math.log(d) + Math.log(216 * (7 - 4 * Math.sqrt(3))) - Math.PI;
      // 2δ·ln(1/δ) for the limit, 64ε/δ for the rounding of b.
      expectNear(deflection(BC * (1 + d)), want, 2 * d * Math.log(1 / d) + (64 * EPS) / d, `δ = ${d}`);
    }
    expect(deflection(CRITICAL_IMPACT)).toBe(Infinity);
    expect(deflection(4)).toBe(Infinity);
  });
});

describe('advance of the closest point', () => {
  it('agrees with the integrated orbit equation', () => {
    for (const [a, b] of [[10, 20], [7, 30], [20, 200], [50, 60]]) {
      const ref = advanceByOde(a, b, 4000);
      // RK4 with h = 2π/4000: error ≈ h⁴ ≈ 6e-12 of the angle, ×10 for the constant.
      expectNear(periapsisAdvance(a, b), ref, 1e-10, `(${a}, ${b})`);
    }
  });

  it('becomes the circular value for a nearly circular orbit', () => {
    for (const r of [7, 10, 100]) {
      // Small oscillations about a circle turn by 2π/√(1 − 6/r) per period; the width 1e-7 changes it by O(1e-7).
      const want = 2 * Math.PI * (1 / Math.sqrt(1 - 6 / r) - 1);
      expectRel(periapsisAdvance(r, r * (1 + 1e-7)), want, 1e-5, `r = ${r}`);
    }
  });

  it('far out is 6π/(a(1 − e²)), without cancellation', () => {
    for (const [p, e] of [[1e4, 0.2], [1e8, 0.6], [1e12, 0.9]]) {
      // Semi-latus rectum p = a(1 − e²); second order: 3π(18 + e²)/(2p²), third relative O((10/p)²).
      const want = (6 * Math.PI) / p + (3 * Math.PI * (18 + e * e)) / (2 * p * p);
      const got = periapsisAdvance(p / (1 + e), p / (1 - e));
      expectRel(got, want, (20 / p) ** 2 + 256 * EPS, `p = ${p}`);
    }
  });

  it('is NaN without a bound orbit', () => {
    expect(periapsisAdvance(4, 5)).toBeNaN(); // 1 − 2/5 − 4/4 < 0
    expect(periapsisAdvance(4.5, 8)).toBeNaN(); // 1 − 0.25 − 0.889 < 0
  });

  it('gives Mercury 43 arcseconds per century', () => {
    const a = 5.7909e10, e = 0.20563, days = 87.969;
    const adv = periapsisAdvance((a * (1 - e)) / SUN_LENGTH_M, (a * (1 + e)) / SUN_LENGTH_M);
    const perCentury = adv * (36525 / days) * (180 / Math.PI) * 3600;
    const first = (6 * Math.PI * GM_SUN) / (C_SI * C_SI * a * (1 - e * e));
    // Second order relative to first is about 4.5/p ≈ 1.2e-7.
    expectRel(adv, first, 5e-7, 'per orbit');
    // The textbook figure is 42.98″; the constants given are good to 5 digits.
    expectNear(perCentury, 42.98, 0.01, 'arcsec per century');
  });
});

describe('units', () => {
  it('has the constants and the solar length and time', () => {
    expect(C_SI).toBe(299792458);
    expect(GM_SUN).toBe(1.32712440018e20);
    expect(AU_M).toBe(1.495978707e11);
    expectRel(SUN_LENGTH_M, 1.32712440018e20 / 299792458 ** 2, 4 * EPS, 'GM/c²');
    expectRel(SUN_TIME_S, 1.32712440018e20 / 299792458 ** 3, 4 * EPS, 'GM/c³');
    expectNear(SUN_LENGTH_M, 1476.625, 1e-3, 'length'); // the quoted digits
    expectNear(SUN_TIME_S, 4.92549e-6, 1e-11, 'time');
  });
});

describe('disk, surfaces and rain', () => {
  it('disk redshift face-on, approaching and receding', () => {
    for (const r of [6, 10, 40]) {
      expectRel(diskShift(r, 0), Math.sqrt(1 - 3 / r), 16 * EPS, 'face-on');
      // Light sent along (or against) the motion, tangential for a resting observer, has λ = ±r/√(1 − 2/r);
      // the shift is then special-relativistic Doppler at speed v times the gravitational √(1 − 2/r).
      const v = 1 / Math.sqrt(r - 2);
      const grav = Math.sqrt(1 - 2 / r);
      const lambda = r / grav;
      expectRel(diskShift(r, lambda), grav * Math.sqrt((1 + v) / (1 - v)), 64 * EPS, 'approaching');
      expectRel(diskShift(r, -lambda), grav * Math.sqrt((1 - v) / (1 + v)), 64 * EPS, 'receding');
      expect(diskShift(r, 2)).toBeGreaterThan(diskShift(r, 0));
      expect(diskShift(r, -2)).toBeLessThan(diskShift(r, 0));
    }
  });

  it('Flamm paraboloid', () => {
    for (const r of [2.01, 3, 6, 50]) {
      expectRel(flamm(r), 2 * Math.sqrt(2 * (r - 2)), 8 * EPS, 'height');
      // Its arc length element is that of space: 1 + z'² = 1/(1 − 2/r). Difference error (1e-3)⁴ ≈ 1e-12.
      const slope = diff4(flamm, r, 1e-3 * (r - 2));
      expectRel(1 + slope * slope, 1 / (1 - 2 / r), 1e-9, 'metric');
    }
    expect(flamm(2)).toBe(0);
    expect(flamm(1)).toBe(0);
  });

  it('rain speed and fall time', () => {
    for (const r of [0.5, 2, 8]) expectRel(rainSpeed(r), Math.sqrt(2 / r), 8 * EPS, 'speed');
    for (const [r1, r2] of [[10, 2], [2, 0.5], [100, 30]]) {
      expectRel(rainTime(r1, r2), (Math.SQRT2 / 3) * (r1 ** 1.5 - r2 ** 1.5), 32 * EPS, 'closed form');
      // ∫ dr/√(2/r): Simpson with 2000 intervals on a √r integrand away from 0, error below 1e-10 relative.
      expectRel(rainTime(r1, r2), simpson((r) => Math.sqrt(r / 2), r2, r1, 2000), 1e-10, 'quadrature');
    }
  });
});
