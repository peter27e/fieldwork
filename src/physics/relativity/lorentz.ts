/**
 * Special relativity in units with c = 1 (docs/contracts/milestone4-physics.md). β is the observer's velocity in the rest frame of the
 * stars; boosts are pure. (γ − 1)/β² is written as γ²/(γ + 1), so nothing cancels at small speed.
 */
import { add, addScaled, dot, norm, normSq, normalize, scale, sub, type Vec3 } from '../core/vec3';

export type SpacetimeEvent = [t: number, x: number, y: number, z: number];

export function gammaOf(beta: Vec3): number {
  const b2 = normSq(beta);
  if (!(b2 < 1)) throw new RangeError('|β| must be below 1');
  return 1 / Math.sqrt(1 - b2);
}

export const celerity = (beta: Vec3): Vec3 => scale(beta, gammaOf(beta));

export const betaOf = (u: Vec3): Vec3 => scale(u, 1 / Math.sqrt(1 + normSq(u)));

export function boost(e: SpacetimeEvent, beta: Vec3): SpacetimeEvent {
  const g = gammaOf(beta);
  const bx = beta[0] * e[1] + beta[1] * e[2] + beta[2] * e[3];
  const k = ((g * g) / (g + 1)) * bx - g * e[0];
  return [g * (e[0] - bx), e[1] + k * beta[0], e[2] + k * beta[1], e[3] + k * beta[2]];
}

export function interval(a: SpacetimeEvent, b: SpacetimeEvent): number {
  return (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2 + (b[3] - a[3]) ** 2 - (b[0] - a[0]) ** 2;
}

/** u ⊕ v = (u + v/γ + γ/(γ+1)·(u·v)·u)/(1 + u·v), γ = γ(u). v may be light, |v| = 1. */
export function addVelocities(u: Vec3, v: Vec3): Vec3 {
  const g = gammaOf(u);
  if (!(normSq(v) <= 1 + 1e-12)) throw new RangeError('|v| must not exceed 1');
  const uv = dot(u, v);
  const sum = add(u, addScaled(scale(v, 1 / g), u, (g / (g + 1)) * uv));
  return scale(sum, 1 / (1 + uv));
}

export function seenAt(x: Vec3, beta: Vec3): Vec3 {
  const g = gammaOf(beta);
  return addScaled(x, beta, ((g * g) / (g + 1)) * dot(beta, x) + g * norm(x));
}

export const aberrate = (n: Vec3, beta: Vec3): Vec3 => normalize(seenAt(n, beta));

export const doppler = (n: Vec3, beta: Vec3): number => gammaOf(beta) * (1 + dot(beta, n));

export function measuredAt(x: Vec3, beta: Vec3): Vec3 {
  const g = gammaOf(beta);
  return addScaled(x, beta, (-g / (g + 1)) * dot(beta, x));
}

/** The root t ≤ 0 of |x + w·t|² = t²: (1 − w²)t² − 2(x·w)t − x² = 0. */
export function retardedTime(x: Vec3, w: Vec3): number {
  const a = 1 - normSq(w);
  if (!(a > 0)) throw new RangeError('|w| must be below 1');
  const xw = dot(x, w);
  const root = Math.sqrt(xw * xw + a * normSq(x));
  // t = (x·w − root)/a, or without cancellation when x·w > 0: −x²/(x·w + root)
  return xw > 0 ? -normSq(x) / (xw + root) : (xw - root) / a;
}

/** γ = 10⁶: beyond it 1 − β is lost in rounding. */
const MAX_RAPIDITY = Math.acosh(1e6);

export function warpBeta(beta: Vec3, warp: number): Vec3 {
  const b = norm(beta);
  if (!(b < 1)) throw new RangeError('|β| must be below 1');
  return b === 0 ? [0, 0, 0] : scale(beta, Math.tanh(Math.min(MAX_RAPIDITY, warp * Math.atanh(b))) / b);
}

export function simultaneousFrame(a: SpacetimeEvent, b: SpacetimeEvent): Vec3 | null {
  const dt = b[0] - a[0];
  const dx = sub([b[1], b[2], b[3]], [a[1], a[2], a[3]]);
  const d2 = normSq(dx);
  return Math.abs(dt) < Math.sqrt(d2) ? scale(dx, dt / d2) : null;
}
