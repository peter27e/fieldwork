/**
 * A spin ½ in a magnetic field. The state is a spinor and every step is a rotation of it, so its length is kept to rounding, for any step
 * size. Units: mT and ns.
 */
import type { Vec3 } from '../core/vec3';
import { GAMMA_E } from './units';

/** a|↑⟩ + b|↓⟩ along z as [Re a, Im a, Re b, Im b]. */
export type Spinor = [number, number, number, number];

function unit(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
}

/** The larger of the two amplitudes is taken real, so nothing is divided by a small number near ±z. */
export function spinUpAlong(n: Vec3): Spinor {
  const [x, y, z] = unit(n);
  if (z >= 0) {
    const a = Math.sqrt(0.5 * (1 + z));
    return [a, 0, x / (2 * a), y / (2 * a)];
  }
  const b = Math.sqrt(0.5 * (1 - z));
  return [x / (2 * b), -y / (2 * b), b, 0];
}

export function blochVector(s: Spinor): Vec3 {
  const [ar, ai, br, bi] = s;
  return [2 * (ar * br + ai * bi), 2 * (ar * bi - ai * br), ar * ar + ai * ai - br * br - bi * bi];
}

export function rotateSpinor(s: Spinor, w: Vec3): Spinor {
  const angle = Math.hypot(w[0], w[1], w[2]);
  if (angle === 0) return [...s];
  const c = Math.cos(0.5 * angle);
  const f = Math.sin(0.5 * angle) / angle;
  const x = f * w[0];
  const y = f * w[1];
  const z = f * w[2];
  const [ar, ai, br, bi] = s;
  // (cos − i·sin·n̂·σ)·χ
  return [
    c * ar + z * ai + x * bi - y * br,
    c * ai - z * ar - x * br - y * bi,
    c * br - z * bi + x * ai + y * ar,
    c * bi + z * br - x * ar + y * ai,
  ];
}

export function probabilityUp(s: Spinor, axis: Vec3): number {
  const n = unit(axis);
  const b = blochVector(s);
  return Math.min(1, Math.max(0, 0.5 * (1 + b[0] * n[0] + b[1] * n[1] + b[2] * n[2])));
}

export function measureSpin(s: Spinor, axis: Vec3, u: number): { outcome: 1 | -1; state: Spinor } {
  if (u < probabilityUp(s, axis)) return { outcome: 1, state: spinUpAlong(axis) };
  const n = unit(axis);
  return { outcome: -1, state: spinUpAlong([-n[0], -n[1], -n[2]]) };
}

export interface SpinField {
  /** Static field. */
  b0: Vec3;
  /** Size of the field turning about +z … */
  b1: number;
  /** … its angular frequency … */
  w: number;
  /** … and its angle to +x at t = 0. */
  phase: number;
}

export function fieldAt(f: SpinField, t: number): Vec3 {
  const a = f.w * t + f.phase;
  return [f.b0[0] + f.b1 * Math.cos(a), f.b0[1] + f.b1 * Math.sin(a), f.b0[2]];
}

const GAUSS = Math.sqrt(3) / 6;

export function spinStep(s: Spinor, f: SpinField, t: number, dt: number): Spinor {
  // the field at the two Gauss points of the step; the second term makes up for rotations about different axes not commuting
  const p = fieldAt(f, t + (0.5 - GAUSS) * dt);
  const q = fieldAt(f, t + (0.5 + GAUSS) * dt);
  const g = GAMMA_E * dt;
  const c = 0.5 * GAUSS * g * g;
  return rotateSpinor(s, [
    0.5 * g * (p[0] + q[0]) - c * (p[1] * q[2] - p[2] * q[1]),
    0.5 * g * (p[1] + q[1]) - c * (p[2] * q[0] - p[0] * q[2]),
    0.5 * g * (p[2] + q[2]) - c * (p[0] * q[1] - p[1] * q[0]),
  ]);
}

export function rabi(b0: number, b1: number, w: number, t: number): number {
  const drive = GAMMA_E * b1;
  const off = w - GAMMA_E * b0;
  const rate2 = drive * drive + off * off;
  if (rate2 === 0) return 0;
  return ((drive * drive) / rate2) * Math.sin(0.5 * t * Math.sqrt(rate2)) ** 2;
}
