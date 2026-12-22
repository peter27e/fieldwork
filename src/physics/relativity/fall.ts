/**
 * Bodies around a black hole, G = c = M = 1, in coordinates that fall in with space (docs/contracts/milestone4-physics.md). Nothing special
 * happens at r = 2: H = γ + p·V(x) is conserved from far away to the centre.
 */
import { addScaled, cross, dot, norm, normSq, scale, type Vec3 } from '../core/vec3';
import { dopri5Step } from '../core/ode';
import { addVelocities, betaOf, celerity } from './lorentz';
import { restBeta } from './photon';

export interface FallingBody {
  x: Vec3;
  /** Momentum per mass in the rain's frame, γβ. */
  p: Vec3;
  T: number;
  tau: number;
}

export function bodyEnergy(b: FallingBody): number {
  const r = norm(b.x);
  return Math.sqrt(1 + normSq(b.p)) - (Math.sqrt(2 / r) * dot(b.p, b.x)) / r;
}

export const bodyMomentum = (b: FallingBody): Vec3 => cross(b.x, b.p);

export function launch(x: Vec3, v: Vec3): FallingBody {
  return { x: [...x], p: celerity(addVelocities(restBeta(x), v)), T: 0, tau: 0 };
}

export function velocityAtRest(b: FallingBody): Vec3 | null {
  return norm(b.x) > 2 ? addVelocities(scale(restBeta(b.x), -1), betaOf(b.p)) : null;
}

export const CENTRE = 0.02;

const y = new Float64Array(7);
const next = new Float64Array(7);
const err = new Float64Array(7);
const NONE: Vec3 = [0, 0, 0];

/** Moves x and p of something with mass 1 or 0 (light) by dT; own time runs only with mass. */
function advance(b: { x: Vec3; p: Vec3; T: number }, mass: 0 | 1, dT: number, thrust: Vec3, tol: number): { fate: 'moving' | 'centre'; own: number } {
  if (norm(b.x) <= CENTRE) return { fate: 'centre', own: 0 };
  const [ax, ay, az] = thrust;
  const f = (_t: number, s: Float64Array, d: Float64Array): void => {
    const x = s[0]!, yy = s[1]!, z = s[2]!, px = s[3]!, py = s[4]!, pz = s[5]!;
    const r2 = x * x + yy * yy + z * z;
    const k = Math.SQRT2 * r2 ** -0.75; // √2·r^(−3/2)
    const g = Math.sqrt(mass + px * px + py * py + pz * pz);
    const q = (1.5 * (px * x + py * yy + pz * z)) / r2;
    const pa = (px * ax + py * ay + pz * az) / (g + 1);
    d[0] = px / g - k * x;
    d[1] = py / g - k * yy;
    d[2] = pz / g - k * z;
    d[3] = k * (px - q * x) + (ax + px * pa) / g;
    d[4] = k * (py - q * yy) + (ay + py * pa) / g;
    d[5] = k * (pz - q * z) + (az + pz * pa) / g;
    d[6] = mass / g;
  };
  y.set(b.x, 0);
  y.set(b.p, 3);
  y[6] = 0; // own time of this call, so that a long life does not eat digits
  let done = 0;
  let centre = false;
  let h = Math.min(dT, 0.05 * norm(b.x) ** 1.5); // a fraction of the time to fall from here
  while (done < dT && !centre) {
    h = Math.min(h, dT - done);
    dopri5Step(f, 0, y, h, next, err);
    const r = Math.hypot(y[0]!, y[1]!, y[2]!);
    const p = mass + Math.hypot(y[3]!, y[4]!, y[5]!);
    const e = Math.max(Math.hypot(err[0]!, err[1]!, err[2]!) / r, Math.hypot(err[3]!, err[4]!, err[5]!) / p, Math.abs(err[6]!) / h) / tol;
    if (!(e <= 1)) {
      h *= Number.isFinite(e) ? Math.max(0.2, 0.9 * e ** -0.2) : 0.2;
      continue;
    }
    if (Math.hypot(next[0]!, next[1]!, next[2]!) < CENTRE) {
      // Halve towards the step that ends at the centre's edge.
      let lo = 0;
      let hi = h;
      for (let i = 0; i < 50; i++) {
        const mid = 0.5 * (lo + hi);
        dopri5Step(f, 0, y, mid, next, err);
        if (Math.hypot(next[0]!, next[1]!, next[2]!) < CENTRE) hi = mid;
        else lo = mid;
      }
      h = hi;
      dopri5Step(f, 0, y, h, next, err);
      centre = true;
    }
    y.set(next);
    done += h;
    if (dT - done < 1e-14 * dT) done = dT; // what is left is rounding
    h *= Math.min(5, 0.9 * Math.max(e, 1e-8) ** -0.2);
  }
  b.x = [y[0]!, y[1]!, y[2]!];
  b.p = [y[3]!, y[4]!, y[5]!];
  if (centre) b.x = scale(b.x, CENTRE / norm(b.x)); // on the edge, so that the next call stops at once
  b.T += done;
  return { fate: centre ? 'centre' : 'moving', own: y[6]! };
}

export function advanceBody(b: FallingBody, dT: number, thrust: Vec3 = NONE, tol = 1e-10): 'moving' | 'centre' {
  const { fate, own } = advance(b, 1, dT, thrust, tol);
  b.tau += own;
  return fate;
}

export interface LightRay {
  x: Vec3;
  /** Momentum in the rain's frame; only its direction and its relative size matter. */
  k: Vec3;
  T: number;
}

export function shootLight(x: Vec3, dir: Vec3): LightRay {
  const k = addVelocities(restBeta(x), dir);
  return { x: [...x], k: scale(k, 1 / norm(k)), T: 0 };
}

export const lightEnergy = (l: LightRay): number => norm(l.k) - (Math.sqrt(2) * dot(l.k, l.x)) / norm(l.x) ** 1.5;
export const lightMomentum = (l: LightRay): Vec3 => cross(l.x, l.k);

export function advanceLight(l: LightRay, dT: number, tol = 1e-10): 'moving' | 'centre' {
  const b = { x: l.x, p: l.k, T: l.T };
  const { fate } = advance(b, 0, dT, NONE, tol);
  l.x = b.x;
  l.k = b.p;
  l.T = b.T;
  return fate;
}

export function hoverThrust(x: Vec3): Vec3 {
  const r = norm(x);
  if (!(r > 2)) throw new RangeError('nothing can stay in place at r ≤ 2');
  return addScaled([0, 0, 0], x, 1 / (r * r * r * Math.sqrt(1 - 2 / r)));
}
