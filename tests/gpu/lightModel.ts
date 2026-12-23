import type { Vec3 } from '../../src/physics/core/vec3';
import { addScaled, cross, dot, norm, scale } from '../../src/physics/core/vec3';
import { DISK_INNER, DISK_OUTER, type LightRayCase } from '../../src/gpu/relativityCases';
import { U } from './errorModel';

/**
 * A float64 copy of the algorithm of `src/gpu/lightPath.ts`, and a first-order bound on its errors.
 *
 * Errors made at single steps reach the result through the path's own sensitivity: with g = ∂(result)/∂(u, w) at a step (backwards through
 * the Jacobians of the RK4 steps, the step lengths held), an error (δu, δw) made there moves the result by ≤ |g_u|·δu + |g_w|·δw. Near the
 * photon sphere g grows like e^(angle), which is the amplification; nothing else is assumed about it. Two kinds of δ:
 *
 * Method (RK4, step h): the error of a single step, measured against eight steps of h/8 from the same state, which are 8⁴ = 4096 times more exact.
 *   (An estimate from the linearised equation δu″ = (6u − 1)·δu is too small inside the horizon, where u grows like 2/ψ².) The values between steps are a cubic Hermite polynomial: ≤ h⁴·|u⁗|/384,
 *   u⁗ = (6u − 1)·u″ + 6·w² (for bending strength s: (6su − 1)·u″ + 6s·w²).
 * Rounding (float32, u = 2⁻²⁴): a step adds at most four terms to u and to w, each of at most four rounded operations, and each sum is
 *   rounded: δu ≤ 4u·(|u| + h|w| + h²·P), δw ≤ 4u·(|w| + h·P), P = |u|·(3|u| + 1) the size of u″. The angle is a running sum: u·φ per step.
 *
 * For an eye inside the horizon w is set anew after every step up to the horizon: w = −√(1/b² + u²(2u − 1)). So w is a function of u there, and errors go on
 * only through u, with dw/du = (3u² − u)/w; what is new is the rounding of 1/b² = E²/h² and of the two terms under the root.
 */

/** Sin, cos and atan2 of the device: within 8u. WGSL allows far more (2⁻¹¹ absolute, 4096 ULP); light.spec.ts asserts this assumption. */
export const TRIG = 8 * U;
export const MAX_STEPS = 144;

type State = [u: number, w: number];

function rk4(u: number, w: number, h: number, s: number): State {
  const pull = (x: number): number => x * (3 * s * x - 1);
  const a1 = pull(u);
  const u2 = u + 0.5 * h * w;
  const a2 = pull(u2);
  const u3 = u2 + 0.25 * h * h * a1;
  const a3 = pull(u3);
  const u4 = u + h * w + 0.5 * h * h * a2;
  const a4 = pull(u4);
  return [u + h * w + ((h * h) / 6) * (a1 + a2 + a3), w + (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4)];
}

/** Error of one step in u and in w. The fine steps keep 1/4096 of it (a local error ∝ h⁵, eight times), so the difference is short by that part. */
function stepError(from: State, h: number, s: number): State {
  const one = rk4(from[0], from[1], h, s);
  let fine = from;
  for (let k = 0; k < 8; k++) fine = rk4(fine[0], fine[1], h / 8, s);
  return [Math.abs(one[0] - fine[0]) * (4096 / 4095), Math.abs(one[1] - fine[1]) * (4096 / 4095)];
}

function between(a: State, b: State, h: number, t: number): number {
  const q = 1 - t;
  return a[0] * q * q * (2 * t + 1) + b[0] * t * t * (3 - 2 * t) + a[1] * h * t * q * q - b[1] * h * t * t * q;
}

/** The part of the step after which u = 0: two Newton steps from the straight line, as the shader does. */
function skyPart(a: State, b: State, h: number): number {
  let t = a[0] / (a[0] - b[0]);
  for (let k = 0; k < 2; k++) {
    const slope = a[1] * h * (1 - 4 * t + 3 * t * t) + b[1] * h * (3 * t * t - 2 * t) + (b[0] - a[0]) * (6 * t - 6 * t * t);
    t -= between(a, b, h, t) / slope;
  }
  return t;
}

interface Step {
  from: State;
  to: State;
  h: number;
  /** Angle at the start. */
  phi: number;
  /** Inside the horizon: w after this step, from E and L instead of from the step. */
  anew?: number;
}

export interface Crossing {
  /** 1/r there. */
  u: number;
  angle: number;
  position: Vec3;
  step: number;
  part: number;
}

export interface Path {
  seen: number;
  E: number;
  L: Vec3;
  V: number;
  vr: number;
  /** As the shader has it (at least 1e-4), and the true one. */
  vt: number;
  vtTrue: number;
  out: Vec3;
  side: Vec3;
  steps: Step[];
  end: 'sky' | 'hole' | 'steps';
  /** Angle where the path ends. */
  phi: number;
  sky: Vec3;
  crossings: Crossing[];
  meet: number;
  /** Size of the disk normal's part in the plane of the path. */
  tilt: number;
  strength: number;
}

/** `lightPath` in float64. `finer` divides every step, `limit` is the number of steps allowed (of the coarse size). */
export function follow(ray: LightRayCase, strength = 1, finer = 1, limit = MAX_STEPS): Path {
  const { out, r, n, normal } = ray;
  const V = Math.sqrt(2 / r);
  const nr = dot(n, out);
  const E = V * nr + 1;
  const L = scale(cross(n, out), r);
  const across = addScaled(n, out, -nr);
  const vtTrue = norm(across);
  const vt = Math.max(vtTrue, 1e-4);
  const side = scale(across, 1 / vt);
  const vr = nr + V;
  const h2 = r * r * vt * vt;
  const wide = h2 >= E * E * 27;
  const seen = E <= 0 ? 0 : wide ? (r < 3 ? 0 : 1) : vr < 0 ? 0 : 1;
  const at = (angle: number): Vec3 => addScaled(scale(out, Math.cos(angle)), side, Math.sin(angle));
  const a = dot(out, normal);
  const b = dot(side, normal);
  let meet = 1e9;
  if (Math.abs(a) + Math.abs(b) > 1e-6) {
    meet = Math.atan2(-a, b);
    if (meet <= 0) meet += Math.PI;
  }
  const firstMeet = meet;
  let state: State = [1 / r, -((1 / r) * vr) / vt];
  let phi = 0;
  let outside = r > 2;
  let end: Path['end'] = 'steps';
  const steps: Step[] = [];
  const crossings: Crossing[] = [];
  for (let i = 0; E > 0 && i < limit * finer; i++) {
    const [u, w] = state;
    const h = Math.min(0.12, ((u + 0.1) * 0.12) / Math.max(Math.abs(w), 1e-9)) / finer;
    const next = rk4(u, w, h, strength);
    steps.push({ from: state, to: next, h, phi });
    if (phi + h >= meet) {
      const part = (meet - phi) / h;
      const uc = between(state, next, h, part);
      const rc = 1 / Math.max(uc, 1e-6);
      if (uc > 0 && rc >= DISK_INNER && rc <= DISK_OUTER) crossings.push({ u: uc, angle: meet, position: scale(at(meet), rc), step: i, part });
      meet += Math.PI;
    }
    if (next[0] <= 0) {
      phi += h * skyPart(state, next, h);
      end = 'sky';
      break;
    }
    if (outside && next[0] >= 0.5) {
      end = 'hole';
      break;
    }
    state = next;
    if (!outside) {
      outside = next[0] < 0.5;
      if (Math.abs(strength - 1) < 1e-6) {
        const w1 = -Math.sqrt(Math.max(0, (E * E) / h2 + next[0] * next[0] * (2 * next[0] - 1)));
        steps[steps.length - 1]!.anew = w1;
        state = [next[0], w1];
      }
    }
    phi += h;
  }
  return { seen, E, L, V, vr, vt, vtTrue, out, side, steps, end, phi, sky: at(phi), crossings, meet: firstMeet, tilt: Math.hypot(a, b), strength };
}

/** ∂/∂(u, w) of f at the state x, central differences. */
function gradient(f: (x: State) => number, x: State): State {
  const d = (k: 0 | 1): number => {
    const e = 1e-7 * (Math.abs(x[k]) + (k === 0 ? 1e-3 : 1e-2));
    const p: State = [...x];
    const m: State = [...x];
    p[k] += e;
    m[k] -= e;
    return (f(p) - f(m)) / (2 * e);
  };
  return [d(0), d(1)];
}

export interface Bound {
  method: number;
  rounding: number;
}

/**
 * Carries the errors of all steps before `step`, and of the start, to a result with gradient g at the start of that step.
 * `initial` is the rounding of the shader's starting state.
 */
function propagate(p: Path, step: number, g: State): Bound & { g0: State } {
  let method = 0;
  let rounding = 0;
  let [gu, gw] = g;
  const s = p.strength;
  for (let k = step - 1; k >= 0; k--) {
    const { from, to, h, phi, anew } = p.steps[k]!;
    const [u, w] = from;
    if (anew !== undefined) {
      const [v] = to;
      const r = 1 / p.steps[0]!.from[0];
      const dK = (p.E / (r * p.vt)) ** 2 * undecidable(p); // `undecidable` is the relative rounding of b²
      rounding += (Math.abs(gw) * (dK + 6 * U * v * v)) / (2 * Math.abs(anew));
      gu += (gw * (3 * v * v - v)) / anew;
      gw = 0;
    }
    // errors made in step k appear in its end state, where the gradient is (gu, gw)
    const [eu, ew] = stepError(from, h, s);
    method += Math.abs(gu) * eu + Math.abs(gw) * ew;
    const P = Math.abs(u) * (3 * s * Math.abs(u) + 1);
    rounding += Math.abs(gu) * 4 * U * (Math.abs(u) + h * Math.abs(w) + h * h * P) + Math.abs(gw) * 4 * U * (Math.abs(w) + h * P);
    // the angle's running sum moves the result like a shift along the path
    rounding += Math.abs(gu * w + gw * u * (3 * s * u - 1)) * U * (phi + h);
    const du = gradient((x) => rk4(x[0], x[1], h, s)[0], from);
    const dw = gradient((x) => rk4(x[0], x[1], h, s)[1], from);
    [gu, gw] = [gu * du[0] + gw * dw[0], gu * du[1] + gw * dw[1]];
  }
  return { method, rounding, g0: [gu, gw] };
}

/** Rounding of the angle α = atan2(vt, vr) at which the path starts: V by 11u, n·out by 3u, the length of the part across by 5u + 9u·vt. */
function startAngle(p: Path): number {
  const dvr = U * (3 + 11 * p.V + Math.abs(p.vr));
  const dvt = U * (5 + 9 * p.vt);
  return (dvr * p.vt + dvt * Math.abs(p.vr)) / (p.vr ** 2 + p.vt ** 2);
}

/** Adds the start: u0 = 1/r to 5u, w0 = −u0·cot α, and the shader taking vt ≥ 1e-4 (a term of the method). */
function withStart(p: Path, b: Bound & { g0: State }): Bound {
  const [u0, w0] = p.steps[0]!.from;
  const sin2 = p.vt ** 2 / (p.vr ** 2 + p.vt ** 2);
  const perAngle = Math.abs(b.g0[1]) * (u0 / sin2);
  const clamp = p.vtTrue < p.vt ? Math.abs(Math.atan2(p.vt, p.vr) - Math.atan2(p.vtTrue, p.vr)) : 0;
  return {
    method: b.method + perAngle * clamp,
    rounding: b.rounding + Math.abs(b.g0[0]) * 5 * U * u0 + Math.abs(b.g0[1]) * 8 * U * Math.abs(w0) + perAngle * startAngle(p),
  };
}

/** |u⁗| on the path, for the error of the Hermite cubic. */
const fourth = ([u, w]: State, s: number): number => Math.abs((6 * s * u - 1) * u * (3 * s * u - 1) + 6 * s * w * w);

const hermite = (st: Step, s: number): number => (st.h ** 4 / 384) * Math.max(fourth(st.from, s), fourth(st.to, s));

/** The rounding of a value of the cubic. */
const cubicRounding = (st: Step): number => 8 * U * (Math.abs(st.from[0]) + Math.abs(st.to[0]) + st.h * (Math.abs(st.from[1]) + Math.abs(st.to[1])));

/** Turning of the sideways vector (cancellation in n − (n·out)·out, and its length) seen at the angle `angle`. */
const sideError = (p: Path, angle: number): number => Math.abs(Math.sin(angle)) * U * (5 / p.vt + 10);

/** Bounds on the angle between the computed and the true direction on the sky. The path must end in the sky. */
export function skyBound(p: Path): Bound {
  const k = p.steps.length - 1;
  const st = p.steps[k]!;
  const g = gradient((x) => st.phi + st.h * skyPart(x, rk4(x[0], x[1], st.h, p.strength), st.h), st.from);
  const b = withStart(p, propagate(p, k, g));
  const t = (p.phi - st.phi) / st.h;
  const slope = Math.abs(st.from[1] + t * (st.to[1] - st.from[1]));
  // the last step's own error of u, and that of the cubic, moved to an angle by the slope there
  const [local] = stepError(st.from, st.h, p.strength);
  // Newton: from the straight line the root is off by at most h²·max|u″|/(8·slope); each of the two steps squares that, times |u″|/(2·slope)
  const bend = Math.max(Math.abs(st.from[0] * (3 * p.strength * st.from[0] - 1)), Math.abs(st.to[0] * (3 * p.strength * st.to[0] - 1)));
  const c = bend / (2 * slope);
  const newton = c ** 3 * ((st.h * st.h * bend) / (8 * slope)) ** 4;
  const clampedSide = p.vtTrue < p.vt ? (1 - p.vtTrue / p.vt) * Math.abs(Math.sin(p.phi)) : 0;
  return {
    method: b.method + (local + hermite(st, p.strength)) / slope + newton + clampedSide,
    rounding: b.rounding + cubicRounding(st) / slope + U * p.phi + sideError(p, p.phi) + 2 * TRIG,
  };
}

/** Bounds for one crossing: on u = 1/r there, and on the angle between the computed and the true position. */
export function crossingBound(p: Path, c: Crossing): { u: Bound; angle: number } {
  const st = p.steps[c.step]!;
  const g = gradient((x) => between(x, rk4(x[0], x[1], st.h, p.strength), st.h, c.part), st.from);
  const b = withStart(p, propagate(p, c.step, g));
  // the angle of the meeting: atan2 of two dot products (3u each), the second with the turned sideways vector
  const meet = TRIG + (U * (6 + 5 / p.vt + 10)) / p.tilt + U * c.angle;
  const slope = Math.abs(st.from[1]) + Math.abs(st.to[1] - st.from[1]);
  const [local] = stepError(st.from, st.h, p.strength);
  return {
    u: { method: b.method + local + hermite(st, p.strength), rounding: b.rounding + cubicRounding(st) + slope * meet },
    angle: meet + sideError(p, c.angle) + 2 * TRIG,
  };
}

/** |b²/27 − 1| below this cannot be decided in float32: b² = h²/E², h = r·vt, E = 1 + V·(n·out). */
export function undecidable(p: Path): number {
  const dvt = U * (5 + 9 * p.vt);
  const dE = U * (14 * p.V + Math.abs(p.E) + 2);
  return 2 * (dvt / p.vt + dE / Math.abs(p.E)) + 6 * U;
}
