/**
 * Closed forms around a black hole that does not turn, G = c = M = 1 (docs/contracts/milestone4-physics.md).
 * Orbits and light obey (du/dφ)² = 2(u − u₁)(u₂ − u)(u₃ − u) with u = 1/r and u₁ + u₂ + u₃ = 1/2.
 */
export const HORIZON = 2;
export const PHOTON_SPHERE = 3;
export const ISCO = 6;
export const CRITICAL_IMPACT = 3 * Math.sqrt(3);

export const staticRate = (r: number): number => (r > 2 ? Math.sqrt(1 - 2 / r) : 0);
export const circularRate = (r: number): number => (r > 3 ? Math.sqrt(1 - 3 / r) : 0);
export const circularSpeed = (r: number): number => (r > 3 ? 1 / Math.sqrt(r - 2) : NaN);
export const orbitalRate = (r: number): number => Math.pow(r, -1.5);
export const circularEnergy = (r: number): number => (r > 3 ? (1 - 2 / r) / Math.sqrt(1 - 3 / r) : NaN);
export const circularMomentum = (r: number): number => (r > 3 ? Math.sqrt(r) / Math.sqrt(1 - 3 / r) : NaN);
export const diskShift = (r: number, lambda: number): number => Math.sqrt(1 - 3 / r) / (1 - orbitalRate(r) * lambda);
/** The cubic with u = v + 1/6 in trigonometric form; its three real roots are u₁ ≤ u₂ ≤ u₃, and the body moves between the first two. */
export function turningPoints(E: number, L: number): [rMin: number, rMax: number] | null {
  if (!(E < 1) || !(E > 0) || !(L * L > 0)) return null;
  const il = 1 / (L * L);
  const p = il - 1 / 12; // v³ + p·v + q = 0
  const q = -1 / 108 + il / 6 + (0.5 * (E * E - 1)) * il;
  if (p >= 0) return null;
  const m = 2 * Math.sqrt(-p / 3);
  const c = (3 * q) / (p * m);
  // rounding on a circular orbit may push the cosine just past 1
  if (Math.abs(c) > 1 + 1e-9) return null;
  const a = Math.acos(Math.min(1, Math.max(-1, c))) / 3;
  const v = [0, 1, 2].map((k) => m * Math.cos(a - (2 * Math.PI * k) / 3) + 1 / 6).sort((x, y) => x - y);
  return v[0]! > 0 ? [1 / v[1]!, 1 / v[0]!] : null;
}

export const flamm = (r: number): number => (r > 2 ? 2 * Math.sqrt(2 * (r - 2)) : 0);
export const rainSpeed = (r: number): number => Math.sqrt(2 / r);
export const rainTime = (r1: number, r2: number): number => (Math.SQRT2 / 3) * (r1 ** 1.5 - r2 ** 1.5);

/** Largest root of r³ − b²r + 2b² = 0, by the cosine formula for three real roots. */
export function closestApproach(b: number): number {
  if (!(b > CRITICAL_IMPACT)) return NaN;
  return ((2 * b) / Math.sqrt(3)) * Math.cos(Math.acos(-CRITICAL_IMPACT / b) / 3);
}

/** Carlson's R_F(x, y, z) by duplication; stops where the fifth-order series is exact to rounding (error ≈ 0.02·δ⁶ with δ < 0.0015). */
function carlsonRF(x: number, y: number, z: number): number {
  for (;;) {
    const mean = (x + y + z) / 3;
    const dx = 1 - x / mean;
    const dy = 1 - y / mean;
    const dz = -(dx + dy);
    if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < 0.0015) {
      const e2 = dx * dy - dz * dz;
      const e3 = dx * dy * dz;
      return (1 - e2 / 10 + e3 / 14 + (e2 * e2) / 24 - (3 * e2 * e3) / 44) / Math.sqrt(mean);
    }
    const l = Math.sqrt(x * y) + Math.sqrt(y * z) + Math.sqrt(z * x);
    x = 0.25 * (x + l);
    y = 0.25 * (y + l);
    z = 0.25 * (z + l);
  }
}

/** α = 2∫₀^{u₂} du/√(1/b² − u² + 2u³) − π. With u = u₁ + (u₂ − u₁)·sin²χ this is an elliptic integral of the first kind. */
export function deflection(b: number): number {
  if (!(b > CRITICAL_IMPACT)) return Infinity;
  const u2 = 1 / closestApproach(b);
  const root = Math.sqrt((0.5 - u2) * (0.5 + 3 * u2));
  const u3 = 0.5 * (0.5 - u2 + root);
  const u1 = (-u2 * (0.5 - u2)) / u3; // product of the two roots; no cancellation
  const k2 = (u2 - u1) / (u3 - u1);
  const m1 = (u3 - u2) / (u3 - u1); // 1 − k²
  const sin2 = -u1 / (u2 - u1);
  const complete = carlsonRF(0, m1, 1);
  const partial = Math.sqrt(sin2) * carlsonRF(1 - sin2, 1 - k2 * sin2, 1);
  return (4 / Math.sqrt(2 * (u3 - u1))) * (complete - partial) - Math.PI;
}

/** The integrand is smooth and periodic in t, so the midpoint rule converges exponentially: 1 − y stays well above 0 except close to the last bound orbits. */
export function periapsisAdvance(rMin: number, rMax: number): number {
  const u1 = 1 / rMax;
  const u2 = 1 / rMin;
  const gap = 1 - 2 * u1 - 4 * u2;
  if (!(gap > 0) || !(rMin > 0) || !(rMax >= rMin)) return NaN;
  const mean = 0.5 * (u1 + u2);
  const half = 0.5 * (u2 - u1);
  // The nearest singularity lies where y(t) = 1, at the complex distance arcosh((1 − 6·mean)/(2·half)) from the real axis; the error is e^(−2n·distance).
  const q = half > 0 ? (1 - 6 * mean) / (2 * half) : Infinity;
  const n = Math.min(200_000, Math.max(16, Math.ceil(20 / Math.acosh(Math.max(q, 1 + 1e-12)))));
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const y = 2 * (u1 + u2 + mean + half * Math.sin(-0.5 * Math.PI + ((i + 0.5) * Math.PI) / n));
    const s = Math.sqrt(1 - y);
    sum += y / (s * (1 + s)); // 1/√(1 − y) − 1
  }
  return (2 * Math.PI * sum) / n;
}
