import { adaptiveGK } from '../core/quadrature';
import { cross, perpendicular, type Vec3 } from '../core/vec3';
import { magneticField } from './fields';
import type { ClosedLoop, Constants, FieldSources } from './types';

const TWO_PI = 2 * Math.PI;
const wrapAngle = (a: number): number => a - TWO_PI * Math.round(a / TWO_PI);

/** In-plane basis (e₁, e₂) = (perpendicular(n), n × e₁), right-handed about n. */
export function planeBasis(normal: Vec3): [Vec3, Vec3] {
  const e1 = perpendicular(normal);
  return [e1, cross(normal, e1)];
}

function radialAt(l: ClosedLoop, t: number): number {
  let r = 1;
  for (let i = 0; i < l.bumps.length; i++) {
    const b = l.bumps[i];
    const d = wrapAngle(t - b.angle);
    r += b.amplitude * Math.exp(-(d * d) / (2 * b.width * b.width));
  }
  return r;
}

/** Loop point X(t), closed form. */
export function loopPoint(l: ClosedLoop, t: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const [e1, e2] = planeBasis(l.normal);
  const r = l.radius * radialAt(l, t);
  const u = r * l.stretch[0] * Math.cos(t);
  const v = r * l.stretch[1] * Math.sin(t);
  out[0] = l.center[0] + u * e1[0] + v * e2[0];
  out[1] = l.center[1] + u * e1[1] + v * e2[1];
  out[2] = l.center[2] + u * e1[2] + v * e2[2];
  return out;
}

/** dX/dt in closed form (counter-clockwise about +normal). */
export function loopTangent(l: ClosedLoop, t: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const [e1, e2] = planeBasis(l.normal);
  let r = 1;
  let dr = 0;
  for (let i = 0; i < l.bumps.length; i++) {
    const b = l.bumps[i];
    const d = wrapAngle(t - b.angle);
    const w2 = b.width * b.width;
    const e = b.amplitude * Math.exp(-(d * d) / (2 * w2));
    r += e;
    dr -= (e * d) / w2;
  }
  const c = Math.cos(t);
  const s = Math.sin(t);
  const u = l.radius * (dr * l.stretch[0] * c - r * l.stretch[0] * s);
  const v = l.radius * (dr * l.stretch[1] * s + r * l.stretch[1] * c);
  out[0] = u * e1[0] + v * e2[0];
  out[1] = u * e1[1] + v * e2[1];
  out[2] = u * e1[2] + v * e2[2];
  return out;
}

const P: Vec3 = [0, 0, 0];
const T: Vec3 = [0, 0, 0];
const B: Vec3 = [0, 0, 0];

/** Is the in-plane point centre + (px, py, pz) inside the loop? The loop is star-shaped about its centre. */
function insideLoop(l: ClosedLoop, e1: Vec3, e2: Vec3, px: number, py: number, pz: number): boolean {
  const u = (px * e1[0] + py * e1[1] + pz * e1[2]) / l.stretch[0];
  const v = (px * e2[0] + py * e2[1] + pz * e2[2]) / l.stretch[1];
  return Math.hypot(u, v) < l.radius * radialAt(l, Math.atan2(v, u));
}

/** Samples of the loop curve, tested for their distance to a wire's axis. */
const CURVE_SAMPLES = 1024;
/** Samples of the rim of a wire's cross-section in the loop plane, tested for being inside the loop. */
const RIM_SAMPLES = 256;

/**
 * Circulation ∮B·dX = ∫₀^{2π} B(X(t))·X′(t) dt by adaptive Gauss–Kronrod G7/K15 (default tol 1e-9,
 * absolute). errorEstimate is the quadrature's own |K15 − G7| sum; never computed from the current.
 */
export function magneticCirculation(
  l: ClosedLoop,
  src: FieldSources,
  k: Constants,
  tol = 1e-9,
): { circulation: number; errorEstimate: number; evaluations: number } {
  const r = adaptiveGK(
    (t) => {
      loopPoint(l, t, P);
      loopTangent(l, t, T);
      magneticField(src, k, P, B);
      return B[0] * T[0] + B[1] * T[1] + B[2] * T[2];
    },
    0,
    TWO_PI,
    tol,
  );
  return { circulation: r.value, errorEstimate: r.error, evaluations: r.evaluations };
}

/**
 * Current threading the loop, positive along +normal. A wire not touching the loop contributes ±I
 * (if its axis pierces the loop's interior) or 0. If the loop meets a wire's cross-section (`cut`),
 * the enclosed part is I/(π·a²)·(dir·n)·area(region ∩ cross-section), computed by polar-in-plane
 * quadrature with analytic radial integral (≈1e-9 relative).
 * A cut is detected two ways, by sampling: a point of the loop curve inside the wire (catches a thin
 * part of the loop reaching into the wire), or rim points of the cross-section (the ellipse where the
 * wire meets the loop plane) on both sides of the curve (catches a large loop whose curve samples
 * are farther apart than the wire is thick). Only a sliver cut off by less than about one rim
 * sample spacing, or by a loop feature thinner than the curve sample spacing, can be missed.
 */
export function enclosedCurrent(l: ClosedLoop, src: FieldSources): { current: number; cut: boolean } {
  const [e1, e2] = planeBasis(l.normal);
  const n = l.normal;
  let current = 0;
  let cut = false;
  const sx = l.stretch[0];
  const sy = l.stretch[1];
  const R = l.radius;
  for (const w of src.wires) {
    const dn = w.dir[0] * n[0] + w.dir[1] * n[1] + w.dir[2] * n[2];
    const a = w.radius;
    // Does the loop curve enter the wire's cross-section? (dense sampling of the distance to the axis)
    let minRho = Infinity;
    for (let i = 0; i < CURVE_SAMPLES; i++) {
      loopPoint(l, (TWO_PI * i) / CURVE_SAMPLES, P);
      const dx = P[0] - w.point[0];
      const dy = P[1] - w.point[1];
      const dz = P[2] - w.point[2];
      const al = dx * w.dir[0] + dy * w.dir[1] + dz * w.dir[2];
      const rho = Math.hypot(dx - al * w.dir[0], dy - al * w.dir[1], dz - al * w.dir[2]);
      if (rho < minRho) minRho = rho;
    }
    // Where the axis pierces the plane, relative to the loop centre (none if the wire is parallel to it).
    const pierces = Math.abs(dn) >= 1e-300;
    let ax = 0;
    let ay = 0;
    let az = 0;
    if (pierces) {
      const s = ((l.center[0] - w.point[0]) * n[0] + (l.center[1] - w.point[1]) * n[1] + (l.center[2] - w.point[2]) * n[2]) / dn;
      ax = w.point[0] + s * w.dir[0] - l.center[0];
      ay = w.point[1] + s * w.dir[1] - l.center[1];
      az = w.point[2] + s * w.dir[2] - l.center[2];
    }
    let cutHere = minRho < a;
    if (!cutHere && pierces) {
      // Rim of the cross-section in the plane: an ellipse with semi-axis a/|dn| along m₁ (the in-plane
      // part of dir) and a along m₂ = n × m₁; its points are at distance a from the axis.
      let m1x = w.dir[0] - dn * n[0];
      let m1y = w.dir[1] - dn * n[1];
      let m1z = w.dir[2] - dn * n[2];
      const m1n = Math.hypot(m1x, m1y, m1z);
      if (m1n > 1e-12) {
        m1x /= m1n;
        m1y /= m1n;
        m1z /= m1n;
      } else {
        [m1x, m1y, m1z] = e1; // wire ⟂ plane: the rim is a circle, any in-plane m₁ will do
      }
      const m2x = n[1] * m1z - n[2] * m1y;
      const m2y = n[2] * m1x - n[0] * m1z;
      const m2z = n[0] * m1y - n[1] * m1x;
      const a1 = a / Math.abs(dn);
      const centreIn = insideLoop(l, e1, e2, ax, ay, az);
      for (let i = 0; i < RIM_SAMPLES && !cutHere; i++) {
        const c = a1 * Math.cos((TWO_PI * i) / RIM_SAMPLES);
        const s = a * Math.sin((TWO_PI * i) / RIM_SAMPLES);
        if (insideLoop(l, e1, e2, ax + c * m1x + s * m2x, ay + c * m1y + s * m2y, az + c * m1z + s * m2z) !== centreIn) cutHere = true;
      }
    }
    if (cutHere) {
      cut = true;
      // Projection onto the plane ⟂ dir of the in-plane vectors.
      const wx = l.center[0] - w.point[0];
      const wy = l.center[1] - w.point[1];
      const wz = l.center[2] - w.point[2];
      const proj = (x: number, y: number, z: number, out: Vec3): void => {
        const al = x * w.dir[0] + y * w.dir[1] + z * w.dir[2];
        out[0] = x - al * w.dir[0];
        out[1] = y - al * w.dir[1];
        out[2] = z - al * w.dir[2];
      };
      const p0: Vec3 = [0, 0, 0];
      const q1: Vec3 = [0, 0, 0];
      const q2: Vec3 = [0, 0, 0];
      const v: Vec3 = [0, 0, 0];
      proj(wx, wy, wz, p0);
      proj(e1[0], e1[1], e1[2], q1);
      proj(e2[0], e2[1], e2[2], q2);
      // The ray from the loop centre at polar angle t, projected ⟂ dir: ρ(σ) = p0 + σ·v(t).
      const ray = (t: number): void => {
        const c = Math.cos(t);
        const s = Math.sin(t);
        v[0] = R * (sx * c * q1[0] + sy * s * q2[0]);
        v[1] = R * (sx * c * q1[1] + sy * s * q2[1]);
        v[2] = R * (sx * c * q1[2] + sy * s * q2[2]);
      };
      const C = p0[0] * p0[0] + p0[1] * p0[1] + p0[2] * p0[2] - a * a; // < 0: loop centre inside the wire
      // Only rays that meet the cross-section contribute. An adaptive rule over all of [0, 2π] can miss a
      // thin wire's narrow window entirely (all 15 nodes give 0, so does the error estimate), so integrate
      // over that window alone. If the loop centre lies outside the wire, the rays that meet the convex
      // cross-section form one interval of t around the direction of its centre (where the axis pierces
      // the plane); its ends are found by bisection on "the forward ray meets the cylinder".
      let tLo = 0;
      let tHi = TWO_PI;
      if (C > 0 && pierces) {
        const tc = Math.atan2((ax * e2[0] + ay * e2[1] + az * e2[2]) / sy, (ax * e1[0] + ay * e1[1] + az * e1[2]) / sx);
        const meets = (t: number): boolean => {
          ray(t);
          const Bq = p0[0] * v[0] + p0[1] * v[1] + p0[2] * v[2];
          return Bq < 0 && Bq * Bq - (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) * C > 0;
        };
        // meets(tc) holds and meets(tc ± π) fails (that ray points away from the cross-section).
        let inLo = tc;
        let inHi = tc;
        tLo = tc - Math.PI;
        tHi = tc + Math.PI;
        for (let i = 0; i < 64; i++) {
          const mLo = 0.5 * (inLo + tLo);
          if (meets(mLo)) inLo = mLo;
          else tLo = mLo;
          const mHi = 0.5 * (inHi + tHi);
          if (meets(mHi)) inHi = mHi;
          else tHi = mHi;
        }
      }
      const area = adaptiveGK(
        (t) => {
          // Points of the ray with |ρ(σ)| < a form [σ1, σ2]; the loop region is σ ≤ r(t).
          ray(t);
          const A = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
          const Bq = p0[0] * v[0] + p0[1] * v[1] + p0[2] * v[2];
          const rmax = radialAt(l, t);
          let lo: number;
          let hi: number;
          if (A < 1e-300) {
            if (C >= 0) return 0;
            lo = 0;
            hi = rmax;
          } else {
            const disc = Bq * Bq - A * C;
            if (disc <= 0) return 0;
            const sq = Math.sqrt(disc);
            lo = Math.max(0, (-Bq - sq) / A);
            hi = Math.min(rmax, (-Bq + sq) / A);
          }
          return hi > lo ? 0.5 * (hi * hi - lo * lo) : 0;
        },
        tLo,
        tHi,
        1e-10 * Math.max(1e-3, Math.PI * a * a / (R * R * sx * sy)),
      ).value;
      // dA = R²·sx·sy·σ dσ dt
      current += ((w.current * dn) / (Math.PI * a * a)) * R * R * sx * sy * area;
    } else if (pierces && insideLoop(l, e1, e2, ax, ay, az)) {
      current += dn > 0 ? w.current : -w.current;
    }
  }
  return { current, cut };
}
