import { adaptiveGK, integratePieces } from '../core/quadrature';
import { least, places, signChanges } from '../core/roots';
import { cross, norm, perpendicular, scale, sub, type Vec3 } from '../core/vec3';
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

const TWO_PI = 2 * Math.PI;
/**
 * Equal steps in which the angles are looked at first; a bump can be drawn 0.45 rad wide, so the surface is smooth on them. Only a cut or a hole narrower
 * than a step in θ, right behind the end of another one in the same quarter, can escape: a cap of radius w cuts off 3/16·κ·w⁴/a³ of a ball that is by
 * κ more curved than the surface, about 1e-7 for κ = 1/a, w = 0.025·a.
 */
const STEPS_THETA = 64;
const STEPS_PHI = 64;

const ascending = (x: number, y: number): number => x - y;

/** More places than one ball can bring on a surface with a few bumps; reached only where rounding makes the rings differ, on a surface that is in part the ball's. */
const MOST_EDGES = 64;

/** What the quadrature has to know about a ball that the surface runs through. */
interface Cut {
  /** (Distance of the surface from the ball's centre)² − a²: as smooth as the surface, negative inside the ball. Where it is zero the integrand has a kink. */
  q: (theta: number, phi: number) => number;
  /** The θ at which the number of kinks on the ring changes. Only there is the integral over the ring not a smooth function of θ. */
  edges: number[];
}

/** The φ at which the ring θ enters or leaves the ball. */
const kinksOn = (q: Cut['q'], theta: number): number[] => signChanges((phi) => q(theta, phi), 0, TWO_PI, STEPS_PHI);

/** The cut for q on 0 ≤ θ ≤ thetaMax; null if q is nowhere negative. It is found however small it is; for a second one, or a hole, next to it see STEPS_THETA. */
function findCut(q: Cut['q'], thetaMax: number): Cut | null {
  // Quarter by quarter: where does a part of the ring begin to lie inside the ball, and where outside? On whole rings the larger cut would hide the smaller one.
  const turns: number[] = [];
  let touched = false;
  for (const sign of [1, -1]) {
    for (let k = 0; k < 4; k++) {
      const lowest = (theta: number): number => least((phi) => sign * q(theta, phi), (k * TWO_PI) / 4, ((k + 1) * TWO_PI) / 4, STEPS_PHI / 4);
      const found = signChanges(lowest, 0, thetaMax, STEPS_THETA);
      turns.push(...found);
      touched ||= found.length > 0 || lowest(0) < 0;
    }
    if (!touched) return null;
  }
  turns.sort(ascending);
  /** The number of kinks; −1 for a ring that lies inside the ball as a whole. */
  const kind = (theta: number): number => kinksOn(q, theta).length || (q(theta, 0) < 0 ? -1 : 0);
  const edges: number[] = [];
  const search = (from: number, to: number, first: number, last: number): void => {
    if (first === last || edges.length >= MOST_EDGES) return;
    const mid = 0.5 * (from + to);
    if (to - from < 1e-6 * thetaMax) {
      edges.push(mid); // beside the true edge a rule misses less than (1e-6)^2.5
      return;
    }
    const between = kind(mid);
    search(from, mid, first, between);
    search(mid, to, between, last);
  };
  const marks = [...places(0, thetaMax, STEPS_THETA), ...turns.slice(1).map((turn, i) => 0.5 * (turns[i] + turn))].sort(ascending);
  const kinds = marks.map(kind);
  for (let i = 1; i < marks.length; i++) search(marks[i - 1], marks[i], kinds[i - 1], kinds[i]);
  return { q, edges };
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
 * rigorous-style bound on what the estimates claim. Along the `cuts` f may have kinks: the inner integral
 * is divided at them, the outer one where their number changes, because a rule that does not know a thin
 * cut can step over it without noticing.
 */
function integrateSphere(
  f: (theta: number, phi: number) => number,
  tol: number,
  thetaMax = Math.PI,
  cuts: readonly Cut[] = [],
): Integral2D {
  const tolIn = tol / (8 * Math.max(thetaMax, 1e-3));
  let maxInner = 0;
  let evals = 0;
  const ring = (theta: number): number => {
    const at = (phi: number): number => f(theta, phi);
    const kinks = cuts.flatMap((c) => kinksOn(c.q, theta));
    const r = kinks.length ? integratePieces(at, [0, ...kinks.sort(ascending), TWO_PI], tolIn) : adaptiveGK(at, 0, TWO_PI, tolIn);
    evals += r.evaluations;
    if (r.error > maxInner) maxInner = r.error;
    return r.value;
  };
  const edges = cuts.flatMap((c) => c.edges);
  const outer = edges.length ? integratePieces(ring, [0, ...edges.sort(ascending), thetaMax], tol / 2) : adaptiveGK(ring, 0, thetaMax, tol / 2);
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
 * (default 1e-8, absolute), but at no less than 1e-13 of all that can go in and out: a uniform field
 * brings thousands that cancel, and rounding leaves about 1e-15 of them.
 */
export function electricFlux(
  s: ClosedSurface,
  src: FieldSources,
  k: Constants,
  tol = 1e-8,
): { flux: number; errorEstimate: number; evaluations: number } {
  const cuts = src.charges.flatMap((c) => {
    if (!mayMeet(s, c)) return [];
    const X: Vec3 = [0, 0, 0];
    const q = (th: number, ph: number): number => {
      surfacePoint(s, th, ph, X);
      return (X[0] - c.pos[0]) ** 2 + (X[1] - c.pos[1]) ** 2 + (X[2] - c.pos[2]) ** 2 - c.radius ** 2;
    };
    return findCut(q, Math.PI) ?? [];
  });
  const most = src.charges.reduce((sum, c) => sum + Math.abs(c.q), 0) / k.eps0 + norm(src.uniformE) * 4 * Math.PI * reach(s).far ** 2;
  const r = integrateSphere(
    (th, ph) => {
      evalSurface(s, th, ph);
      electricField(src, k, SX, EV);
      return EV[0] * SN[0] + EV[1] * SN[1] + EV[2] * SN[2];
    },
    Math.max(tol, 1e-13 * most),
    Math.PI,
    cuts,
  );
  return { flux: r.value, errorEstimate: r.error, evaluations: r.evaluations };
}

/** Distances from the centre between which the surface lies. */
function reach(s: ClosedSurface): { near: number; far: number } {
  let pos = 0;
  let neg = 0;
  for (const b of s.bumps) {
    if (b.amplitude > 0) pos += b.amplitude;
    else neg += b.amplitude;
  }
  return { near: s.radius * Math.min(...s.axes) * Math.max(0, 1 + neg), far: s.radius * Math.max(...s.axes) * (1 + pos) };
}

/**
 * False if the ball lies wholly nearer to the centre than the surface ever comes, or wholly farther away than it ever gets, or if both are the same
 * sphere: rounding alone would then decide where the surface runs inside the ball, and the search for the edges would go after a million of them.
 */
function mayMeet(s: ClosedSurface, c: PointCharge): boolean {
  const { near, far } = reach(s);
  const d = norm(sub(c.pos, s.center));
  const rounding = 1e-10 * c.radius;
  const same = d < rounding && Math.abs(near - c.radius) < rounding && Math.abs(far - c.radius) < rounding;
  return !same && d + c.radius >= near && d - c.radius <= far;
}

/**
 * The part (0 to 1) of a ball that lies inside the surface; null if the surface does not run through it.
 * In directions about the surface's centre, α from the ball's centre and β around it, a ray meets the surface once,
 * at ρ(α, β), and the ball between lo(α) and hi(α). The part inside is ∬⅓·(min(ρ, hi)³ − lo³)·sin α dβ dα over the
 * cone that holds the ball, divided by the volume; 1e-9 of it by adaptive quadrature.
 */
function cutPart(s: ClosedSurface, c: PointCharge): number | null {
  const a = c.radius;
  const w = sub(c.pos, s.center);
  const D = norm(w);
  const e: Vec3 = D > 1e-12 ? scale(w, 1 / D) : [0, 0, 1];
  const f1 = perpendicular(e);
  const f2 = cross(e, f1);
  const rho = (al: number, be: number): number => {
    const sa = Math.sin(al);
    const ca = Math.cos(al);
    const cb = Math.cos(be) * sa;
    const sb = Math.sin(be) * sa;
    // A point R·r(n̂)·A·n̂ of the surface lies in the direction ω if n̂ ∝ A⁻¹ω; its distance is then R·r(n̂)/|A⁻¹ω|.
    const mx = (ca * e[0] + cb * f1[0] + sb * f2[0]) / s.axes[0];
    const my = (ca * e[1] + cb * f1[1] + sb * f2[1]) / s.axes[1];
    const mz = (ca * e[2] + cb * f1[2] + sb * f2[2]) / s.axes[2];
    const m = Math.sqrt(mx * mx + my * my + mz * mz);
    return Math.max(0, (s.radius * radialFactor(s, mx / m, my / m, mz / m)) / m);
  };
  // the law of cosines, written so that nothing cancels where the surface only touches the ball
  const q = (al: number, be: number): number => {
    const r = rho(al, be);
    return (r - D) ** 2 + 4 * r * D * Math.sin(0.5 * al) ** 2 - a * a;
  };
  const alphaMax = D > a ? Math.asin(a / D) : Math.PI;
  const cut = findCut(q, alphaMax);
  if (!cut) return null;
  const vol = (4 / 3) * Math.PI * a * a * a;
  const inside = integrateSphere(
    (al, be) => {
      const sa = Math.sin(al);
      const disc = a * a - D * D * sa * sa;
      if (disc <= 0) return 0;
      const half = Math.sqrt(disc);
      const lo = Math.max(0, D * Math.cos(al) - half);
      const hi = Math.min(rho(al, be), D * Math.cos(al) + half);
      return hi > lo ? ((hi * hi * hi - lo * lo * lo) / 3) * sa : 0;
    },
    1e-9 * vol,
    alphaMax,
    [cut],
  );
  return inside.value / vol;
}

/**
 * Total charge inside the surface. Balls entirely inside count fully, entirely outside not at all;
 * `cut` is true if the surface runs through a ball, however little, and then counts the part of it
 * that lies inside (to 1e-9 of the ball's charge).
 */
export function enclosedCharge(s: ClosedSurface, src: FieldSources): { charge: number; cut: boolean } {
  let charge = 0;
  let cut = false;
  for (const c of src.charges) {
    const part = mayMeet(s, c) ? cutPart(s, c) : null;
    if (part !== null) {
      cut = true;
      charge += c.q * part;
    } else if (isInsideSurface(s, c.pos)) charge += c.q;
  }
  return { charge, cut };
}
