import type { Vec3 } from '../../src/physics/core/vec3';
import type { Constants, FieldSources } from '../../src/physics/vectors/types';

/**
 * Round-off model for the float32 GPU code in src/gpu/ (fieldsTSL.ts, gpuSwarm.ts), used to derive
 * every tolerance in tests/gpu/. Nothing here is tuned to make a test pass: each constant is an
 * operation count times the per-operation error that WGSL (§15.7.4, "Floating Point Accuracy") allows for f32:
 *   +, −, ×           correctly rounded        ≤ u relative
 *   a/b, 1/b          2.5 ULP                  ≤ 5u
 *   inverseSqrt       2 ULP                    ≤ 4u
 *   sqrt              inherited from 1/inverseSqrt ≤ 9u
 * with u := 2⁻²⁴ (unit round-off of float32; 1 ULP ≤ 2u relative).
 *
 * All inputs the harness sends (positions, radii, charges, currents, sample points, initial states)
 * are exact float32 numbers (checkCases.ts), so input rounding is not counted, except for values
 * packFieldUniforms derives in float64 and rounds (q/(4π·ε₀), a², 1/a², μ₀·I/(2π), the unit wire
 * direction and the re-anchored wire point), which are counted below.
 */
export const U = 2 ** -24;

const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export interface FieldErrorBound {
  /** Bounds on |E_gpu − E_exact|, |B_gpu − B_exact|, |φ_gpu − φ_exact| at the point. */
  E: number;
  B: number;
  phi: number;
  /** Σ of the magnitudes of all contributions (the scale that cancellation is measured against). */
  scaleE: number;
  scaleB: number;
  scalePhi: number;
  /** Field-gradient scales for trajectory sensitivity: Σ 2·|q|/(4π·ε₀·R³) and Σ 2·μ₀·|I|/(2π·R²). */
  gradE: number;
  gradB: number;
}

/**
 * Charge i, d = p − centre, R = max(|d|, a), ir = inversesqrt(max(d·d, a²)):
 *   E_i = (kq·ir·ir·ir)·d: d (u), d·d (3 products + 2 sums, plus 2u from d: 7u), inversesqrt (4u + ½·7u),
 *   three products and kq's rounding (≈ 3·7.5u + 4u), times d (2u): ≈ 29u. Counted as 32u·|E_i|.
 *   φ_i outside = kq·inversesqrt(d·d): 2u + 4u + ½·7u + u ≈ 11u; inside = s·(3 − d·d/a²) with the
 *   bracket ≥ 2: ≈ 12u. Counted as 12u·|φ_i|.
 * Wire j, d = p − w₀, c = ŝ × d, B_j = K·c / max(c·c, a²):
 *   |δc| ≤ u·(5·|d| + |w₀|) from the anchor's rounding (u·|w₀|), the subtraction (u·|d|), ŝ's rounding
 *   (2u·|d|, also covering |ŝ| ≠ 1) and the cross product (2u·|d|). The map c ↦ c/max(|c|², a²) has
 *   Jacobian norm ≤ 1/max(|c|², a²), counted twice for safety: 2·K·|δc|/max(ρ², a²). Remaining
 *   arithmetic (dot 5u, division 5u, K's rounding u, product u): 12u·|B_j|. The |d|/ρ factor in
 *   |δc|/ρ is the inherent cancellation near a wire far from its anchor; it is real, not slack.
 * Sums: each of the n + 1 additions (n sources plus the uniform field) errs by ≤ u·(Σ magnitudes).
 * −E₀·p: a 3-term dot product, ≤ 3u·|E₀|·|p|, plus E₀'s own rounding u·|E₀|·|p|.
 */
export function fieldErrorBound(src: FieldSources, k: Constants, p: Vec3): FieldErrorBound {
  const mu0 = 1 / (k.eps0 * k.c * k.c);
  let sE = 0;
  let eE = 0;
  let sPhi = 0;
  let ePhi = 0;
  let sB = 0;
  let eB = 0;
  let gradE = 0;
  let gradB = 0;
  for (const c of src.charges) {
    const kq = Math.abs(c.q) / (4 * Math.PI * k.eps0);
    const a = c.radius;
    const r = len(sub(p, c.pos));
    const R = Math.max(r, a);
    const E = (kq * r) / R ** 3;
    const phi = r >= a ? kq / r : (kq * (3 - (r * r) / (a * a))) / (2 * a);
    sE += E;
    eE += 32 * U * E;
    sPhi += phi;
    ePhi += 12 * U * phi;
    gradE += (2 * kq) / R ** 3;
  }
  for (const w of src.wires) {
    const K = (mu0 * Math.abs(w.current)) / (2 * Math.PI);
    const s: Vec3 = [w.dir[0] / len(w.dir), w.dir[1] / len(w.dir), w.dir[2] / len(w.dir)];
    const t = w.point[0] * s[0] + w.point[1] * s[1] + w.point[2] * s[2];
    const w0: Vec3 = [w.point[0] - t * s[0], w.point[1] - t * s[1], w.point[2] - t * s[2]];
    const d = sub(p, w0);
    const rho = len(cross(s, d));
    const R2 = Math.max(rho * rho, w.radius * w.radius);
    const B = (K * rho) / R2;
    sB += B;
    eB += 12 * U * B + (2 * K * U * (5 * len(d) + len(w0))) / R2;
    gradB += (2 * K) / R2;
  }
  const E0 = len(src.uniformE);
  const B0 = len(src.uniformB);
  const pn = len(p);
  const nq = src.charges.length + 1;
  const nw = src.wires.length + 1;
  return {
    E: eE + nq * U * (sE + E0) + U * E0,
    B: eB + nw * U * (sB + B0) + U * B0,
    phi: ePhi + nq * U * (sPhi + E0 * pn) + 4 * U * E0 * pn,
    scaleE: sE + E0,
    scaleB: sB + B0,
    scalePhi: sPhi + E0 * pn,
    gradE,
    gradB,
  };
}

/**
 * Per-step round-off of one GPU Boris step (gpuSwarm.ts), given maxima along the path.
 *
 * Drift x += (dt/γ)·u: γ = sqrt(1 + u·u/c²) ≤ 9u (sqrt) + ½·7u ≈ 13u; dt/γ 5u more; times u: u.
 *   So the increment errs by ≤ 19u·|Δx| and the sum by ≤ u·|x|:   εx = u·X + 19u·dt·V.
 * Kick (h = ½·(q/m)·dt): the three vector updates (u + h·E, + u⁻ × t, + u′ × s, + h·E) each round
 *   by ≤ u·|u| (plus 2u·|h·E| for the E products): 5u·U + 8u·|q/m|·dt·E. The rotation angle
 *   θ = 2·atan|t| depends on t = (h/γ)·B (γ 13u, h/γ 5u, h 3u, product u: 22u) and s = 2t/(1 + t²)
 *   (8u more): ≤ 30u relative, i.e. 30u·θ·U. Field errors enter as the force error:
 *   |q/m|·dt·(δE + V·δB).
 *   So  εv = 5u·U + 30u·θ·U + 8u·|q/m|·dt·Emax + |q/m|·dt·(δE + V·δB).
 */
export interface PathMaxima {
  X: number; // max |x|
  U: number; // max |u|
  V: number; // max |v|
  E: number; // max |E| at the particle
  theta: number; // max rotation angle per step, |q/m|·dt·|B|/γ
  dE: number; // max field error bound at the particle
  dB: number;
  omega2: number; // max |q/m|·(gradE + V·gradB): rate² at which position errors turn into velocity errors
}

export function stepErrors(m: PathMaxima, qm: number, dt: number): { ex: number; ev: number } {
  const h = Math.abs(qm * dt);
  const ex = U * m.X + 19 * U * Math.abs(dt) * m.V;
  const ev = 5 * U * m.U + 30 * U * m.theta * m.U + 8 * U * h * m.E + h * (m.dE + m.V * m.dB);
  return { ex, ev };
}

/**
 * Accumulation over n steps of regular (non-chaotic) motion, worst case with all errors aligned:
 *   |δx(n)| ≤ n·εx + C·|dt|·εv·n·(n + 1)/2,
 * the second term being velocity errors integrated into position. C = 3 covers the worst shear among
 * the cases: in a bound orbit an energy error changes the period, δT/T = (3/2)·δa/a = 3·δv/v, and the
 * along-track drift grows like 3·δv·t (Kepler); rotation and free drift need C ≤ 1.
 *   |δu(n)| ≤ C·n·εv + n·|dt|·Ω²·|δx(n)|,
 * the second term being position errors turned into force errors by the field gradient.
 */
export const SHEAR = 3;

export function trajectoryBound(ex: number, ev: number, n: number, dt: number, omega2: number): { x: number; u: number } {
  const x = n * ex + SHEAR * Math.abs(dt) * ev * ((n * (n + 1)) / 2);
  const u = SHEAR * n * ev + n * Math.abs(dt) * omega2 * x;
  return { x, u };
}
