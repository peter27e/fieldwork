import { adaptiveGK } from '../core/quadrature';
import { cross, perpendicular, type Vec3 } from '../core/vec3';
import { electricField } from './fields';
import type { ClosedSurface, Constants, FieldSources, PointCharge } from './types';

// Scratch outputs of evalSurface (single-threaded, not reentrant across calls of evalSurface).
const SX: Vec3 = [0, 0, 0];
const SN: Vec3 = [0, 0, 0];
const EV: Vec3 = [0, 0, 0];

/** Radial factor r(n̂) of the surface at unit direction (nx, ny, nz). */
function radialFactor(s: ClosedSurface, nx: number, ny: number, nz: number): number {
  let r = 1;
  for (let i = 0; i < s.bumps.length; i++) {
    const b = s.bumps[i];
    const d = b.dir;
    const cx = ny * d[2] - nz * d[1];
    const cy = nz * d[0] - nx * d[2];
    const cz = nx * d[1] - ny * d[0];
    const g = Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), nx * d[0] + ny * d[1] + nz * d[2]);
    r += b.amplitude * Math.exp(-(g * g) / (2 * b.width * b.width));
  }
  return r;
}

/** Fills SX = X(θ, φ) and SN = ∂X/∂θ × ∂X/∂φ analytically (bump gradient via γ/sin γ, regular at γ → 0). */
function evalSurface(s: ClosedSurface, theta: number, phi: number): void {
  const st = Math.sin(theta);
  const ct = Math.cos(theta);
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);
  const nx = st * cp;
  const ny = st * sp;
  const nz = ct;
  const tx = ct * cp;
  const ty = ct * sp;
  const tz = -st; // ∂n/∂θ
  const px = -st * sp;
  const py = st * cp;
  // ∂n/∂φ = (px, py, 0)
  let r = 1;
  let rt = 0;
  let rp = 0;
  for (let i = 0; i < s.bumps.length; i++) {
    const b = s.bumps[i];
    const d = b.dir;
    const cx = ny * d[2] - nz * d[1];
    const cy = nz * d[0] - nx * d[2];
    const cz = nx * d[1] - ny * d[0];
    const sg = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const cg = nx * d[0] + ny * d[1] + nz * d[2];
    const g = Math.atan2(sg, cg);
    const w2 = b.width * b.width;
    const e = b.amplitude * Math.exp(-(g * g) / (2 * w2));
    r += e;
    // γ/sin γ → 1 at γ → 0; near γ = π the Gaussian is negligible (width < ~1).
    const ratio = sg > 1e-9 ? g / sg : cg > 0 ? 1 : 0;
    const f = (e * ratio) / w2;
    rt += f * (tx * d[0] + ty * d[1] + tz * d[2]);
    rp += f * (px * d[0] + py * d[1]);
  }
  const a0 = s.axes[0];
  const a1 = s.axes[1];
  const a2 = s.axes[2];
  const R = s.radius;
  SX[0] = s.center[0] + R * a0 * r * nx;
  SX[1] = s.center[1] + R * a1 * r * ny;
  SX[2] = s.center[2] + R * a2 * r * nz;
  const ux = a0 * (rt * nx + r * tx);
  const uy = a1 * (rt * ny + r * ty);
  const uz = a2 * (rt * nz + r * tz);
  const vx = a0 * (rp * nx + r * px);
  const vy = a1 * (rp * ny + r * py);
  const vz = a2 * (rp * nz);
  const R2 = R * R;
  SN[0] = R2 * (uy * vz - uz * vy);
  SN[1] = R2 * (uz * vx - ux * vz);
  SN[2] = R2 * (ux * vy - uy * vx);
}

/** Point X(θ, φ) on the surface (closed form). */
export function surfacePoint(s: ClosedSurface, theta: number, phi: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const st = Math.sin(theta);
  const nx = st * Math.cos(phi);
  const ny = st * Math.sin(phi);
  const nz = Math.cos(theta);
  const r = s.radius * radialFactor(s, nx, ny, nz);
  out[0] = s.center[0] + s.axes[0] * r * nx;
  out[1] = s.center[1] + s.axes[1] * r * ny;
  out[2] = s.center[2] + s.axes[2] * r * nz;
  return out;
}

/** ∂X/∂θ × ∂X/∂φ in closed form (outward, zero at the poles). */
export function surfaceNormalArea(s: ClosedSurface, theta: number, phi: number, out: Vec3 = [0, 0, 0]): Vec3 {
  evalSurface(s, theta, phi);
  out[0] = SN[0];
  out[1] = SN[1];
  out[2] = SN[2];
  return out;
}

/** The surface is star-shaped about its centre: p is inside iff |l| < r(l/|l|), l the unstretched local vector. */
export function isInsideSurface(s: ClosedSurface, p: Vec3): boolean {
  const lx = (p[0] - s.center[0]) / (s.axes[0] * s.radius);
  const ly = (p[1] - s.center[1]) / (s.axes[1] * s.radius);
  const lz = (p[2] - s.center[2]) / (s.axes[2] * s.radius);
  const d = Math.sqrt(lx * lx + ly * ly + lz * lz);
  if (d === 0) return true;
  return d < radialFactor(s, lx / d, ly / d, lz / d);
}

interface Integral2D {
  value: number;
  error: number;
  evaluations: number;
}

/**
 * ∫₀^θmax∫₀^{2π} f(θ, φ) dφ dθ (θmax = π: the whole sphere) by nested adaptive Gauss–Kronrod. The
 * inner tolerance is tol/(8·θmax), so the inner errors add at most tol/8 to the outer integral; the
 * outer tolerance is tol/2. The reported error is outer error + θmax·(largest inner error), a
 * rigorous-style bound on what the estimates claim.
 */
function integrateSphere(
  f: (theta: number, phi: number) => number,
  tol: number,
  thetaMax = Math.PI,
): Integral2D {
  const tolIn = tol / (8 * Math.max(thetaMax, 1e-3));
  let maxInner = 0;
  let evals = 0;
  const outer = adaptiveGK(
    (theta) => {
      const r = adaptiveGK((phi) => f(theta, phi), 0, 2 * Math.PI, tolIn);
      evals += r.evaluations;
      if (r.error > maxInner) maxInner = r.error;
      return r.value;
    },
    0,
    thetaMax,
    tol / 2,
  );
  return { value: outer.value, error: outer.error + thetaMax * maxInner, evaluations: evals };
}

/** Surface area ∬|∂X/∂θ × ∂X/∂φ| dθ dφ by adaptive quadrature (default tol 1e-9, absolute). */
export function surfaceArea(s: ClosedSurface, tol = 1e-9): number {
  return integrateSphere((th, ph) => {
    evalSurface(s, th, ph);
    return Math.hypot(SN[0], SN[1], SN[2]);
  }, tol).value;
}

/** Volume by the divergence theorem, ⅓∬(X − centre)·N dθ dφ, adaptive quadrature (default tol 1e-9). */
export function enclosedVolume(s: ClosedSurface, tol = 1e-9): number {
  return (
    integrateSphere((th, ph) => {
      evalSurface(s, th, ph);
      return (
        ((SX[0] - s.center[0]) * SN[0] + (SX[1] - s.center[1]) * SN[1] + (SX[2] - s.center[2]) * SN[2]) / 3
      );
    }, tol).value
  );
}

/**
 * Flux ∬ E·dA of the full field over the surface by nested adaptive quadrature in (θ, φ); never
 * from the enclosed charge. Error ≤ errorEstimate (the quadrature's own estimate), targeted at tol
 * (default 1e-8, absolute).
 */
export function electricFlux(
  s: ClosedSurface,
  src: FieldSources,
  k: Constants,
  tol = 1e-8,
): { flux: number; errorEstimate: number; evaluations: number } {
  const r = integrateSphere((th, ph) => {
    evalSurface(s, th, ph);
    electricField(src, k, SX, EV);
    return EV[0] * SN[0] + EV[1] * SN[1] + EV[2] * SN[2];
  }, tol);
  return { flux: r.value, errorEstimate: r.error, evaluations: r.evaluations };
}

type Side = 'inside' | 'outside' | 'cut';
const FIB_N = 400;
const fib: Float64Array = (() => {
  const a = new Float64Array(3 * FIB_N);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < FIB_N; i++) {
    const z = 1 - (2 * (i + 0.5)) / FIB_N;
    const sr = Math.sqrt(1 - z * z);
    a[3 * i] = sr * Math.cos(golden * i);
    a[3 * i + 1] = sr * Math.sin(golden * i);
    a[3 * i + 2] = z;
  }
  return a;
})();
const GRID_T = 48;
const GRID_P = 96;
const probe: Vec3 = [0, 0, 0];

/** Classifies a charge ball against the surface: sampling of the ball surface plus of the surface near the ball. */
function classify(s: ClosedSurface, c: PointCharge): Side {
  let pos = 0;
  let neg = 0;
  for (const b of s.bumps) {
    if (b.amplitude > 0) pos += b.amplitude;
    else neg += b.amplitude;
  }
  const amax = Math.max(s.axes[0], s.axes[1], s.axes[2]);
  const amin = Math.min(s.axes[0], s.axes[1], s.axes[2]);
  const rMax = s.radius * amax * (1 + pos);
  const rMin = s.radius * amin * Math.max(0, 1 + neg);
  const d = Math.hypot(c.pos[0] - s.center[0], c.pos[1] - s.center[1], c.pos[2] - s.center[2]);
  if (d + c.radius < rMin) return 'inside';
  if (d - c.radius > rMax) return 'outside';
  const centreIn = isInsideSurface(s, c.pos);
  for (let i = 0; i < FIB_N; i++) {
    probe[0] = c.pos[0] + c.radius * fib[3 * i];
    probe[1] = c.pos[1] + c.radius * fib[3 * i + 1];
    probe[2] = c.pos[2] + c.radius * fib[3 * i + 2];
    if (isInsideSurface(s, probe) !== centreIn) return 'cut';
  }
  const a2 = c.radius * c.radius;
  for (let i = 0; i < GRID_T; i++) {
    const th = (Math.PI * (i + 0.5)) / GRID_T;
    for (let j = 0; j < GRID_P; j++) {
      surfacePoint(s, th, (2 * Math.PI * j) / GRID_P, probe);
      const dx = probe[0] - c.pos[0];
      const dy = probe[1] - c.pos[1];
      const dz = probe[2] - c.pos[2];
      if (dx * dx + dy * dy + dz * dz < a2) return 'cut';
    }
  }
  return centreIn ? 'inside' : 'outside';
}

/**
 * Charge of one ball inside the surface when it is cut: q/V_ball·∭ over ball ∩ region, in spherical
 * coordinates (α, β) about the surface centre with polar axis towards the ball centre, so the
 * integrand lives on the cone α ≤ asin(a/D) that actually meets the ball. Along a ray the radial
 * integral of ρ² over the chord ball ∩ [0, ρ_s(ω)] is analytic; ρ_s is the star-shaped surface
 * radius along the physical direction ω. Adaptive nested quadrature to ≈1e-9 relative.
 */
function cutCharge(s: ClosedSurface, c: PointCharge): number {
  const R = s.radius;
  const wx = c.pos[0] - s.center[0];
  const wy = c.pos[1] - s.center[1];
  const wz = c.pos[2] - s.center[2];
  const D = Math.hypot(wx, wy, wz);
  const a = c.radius;
  const e: Vec3 = D > 1e-12 ? [wx / D, wy / D, wz / D] : [0, 0, 1];
  const f1 = perpendicular(e);
  const f2 = cross(e, f1);
  const alphaMax = D > a ? Math.asin(a / D) : Math.PI;
  const vol = (4 / 3) * Math.PI * a * a * a;
  const a0 = s.axes[0];
  const a1 = s.axes[1];
  const a2 = s.axes[2];
  const integral = integrateSphere(
    (al, be) => {
      const sa = Math.sin(al);
      const ca = Math.cos(al);
      const cb = Math.cos(be) * sa;
      const sb = Math.sin(be) * sa;
      const ox = ca * e[0] + cb * f1[0] + sb * f2[0];
      const oy = ca * e[1] + cb * f1[1] + sb * f2[1];
      const oz = ca * e[2] + cb * f1[2] + sb * f2[2];
      const disc = a * a - D * D * sa * sa;
      if (disc <= 0) return 0;
      const sq = Math.sqrt(disc);
      const lo = Math.max(0, D * ca - sq);
      // Surface radius along ω: n̂ ∝ A⁻¹ω, ρ_s = R·r(n̂)·|A n̂|.
      let mx = ox / a0;
      let my = oy / a1;
      let mz = oz / a2;
      const mn = Math.sqrt(mx * mx + my * my + mz * mz);
      mx /= mn;
      my /= mn;
      mz /= mn;
      const rs = R * radialFactor(s, mx, my, mz) * Math.hypot(a0 * mx, a1 * my, a2 * mz);
      const hi = Math.min(rs, D * ca + sq);
      if (hi <= lo) return 0;
      return ((hi * hi * hi - lo * lo * lo) / 3) * sa;
    },
    1e-9 * vol,
    alphaMax,
  ).value;
  return (c.q * integral) / vol;
}

/**
 * Total charge inside the surface. Balls entirely inside count fully, entirely outside not at all;
 * `cut` is true if any ball crosses the surface, whose enclosed part is then computed by quadrature
 * (≈1e-9 relative).
 */
export function enclosedCharge(s: ClosedSurface, src: FieldSources): { charge: number; cut: boolean } {
  let charge = 0;
  let cut = false;
  for (const c of src.charges) {
    const side = classify(s, c);
    if (side === 'inside') charge += c.q;
    else if (side === 'cut') {
      cut = true;
      charge += cutCharge(s, c);
    }
  }
  return { charge, cut };
}
