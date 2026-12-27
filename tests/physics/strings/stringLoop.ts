/** A family of closed strings in one closed formula: a reference for the strings made of arcs. */
import type { Vec3 } from '../../../src/physics/core/vec3';

export interface StringLoop {
  m: number;
  n: number;
  psi: number;
}

/**
 * Exact closed string X(t, σ) = ½[a(σ − t) + b(σ + t)], c = 1, with zero-mean antiderivatives
 * a(u) = (sin mu, −cos mu, 0)/m, b(v) = (cos ψ·sin nv, −cos nv, sin ψ·sin nv)/n. Error: round-off only.
 */
export function stringPosition(l: StringLoop, t: number, sigma: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const u = sigma - t;
  const v = sigma + t;
  const sn = Math.sin(l.n * v) / l.n;
  out[0] = 0.5 * (Math.sin(l.m * u) / l.m + Math.cos(l.psi) * sn);
  out[1] = 0.5 * (-Math.cos(l.m * u) / l.m - Math.cos(l.n * v) / l.n);
  out[2] = 0.5 * (Math.sin(l.psi) * sn);
  return out;
}

/** ∂X/∂t = ½(b′(σ + t) − a′(σ − t)). */
export function stringVelocity(l: StringLoop, t: number, sigma: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const u = sigma - t;
  const v = sigma + t;
  const cn = Math.cos(l.n * v);
  out[0] = 0.5 * (Math.cos(l.psi) * cn - Math.cos(l.m * u));
  out[1] = 0.5 * (Math.sin(l.n * v) - Math.sin(l.m * u));
  out[2] = 0.5 * Math.sin(l.psi) * cn;
  return out;
}

/** ∂X/∂σ = ½(a′(σ − t) + b′(σ + t)). */
export function stringTangent(l: StringLoop, t: number, sigma: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const u = sigma - t;
  const v = sigma + t;
  const cn = Math.cos(l.n * v);
  out[0] = 0.5 * (Math.cos(l.psi) * cn + Math.cos(l.m * u));
  out[1] = 0.5 * (Math.sin(l.n * v) + Math.sin(l.m * u));
  out[2] = 0.5 * Math.sin(l.psi) * cn;
  return out;
}
