/**
 * A rigid body made of cubes: its inertia tensor, and its rotation, free or on a pivot under gravity. SI units. The state is the angular momentum in the
 * body's axes and the orientation. Contract: docs/contracts/milestone5-physics.md.
 */
import { addScaled, cross, dot, type Vec3 } from '../core/vec3';
import type { Mat3 } from '../matrices/mat3';
import { principal, type Principal, type Sym3 } from './symmetric';

export interface Cube {
  /** Centre. */
  at: Vec3;
  edge: number;
  mass: number;
}

export interface MassProps {
  mass: number;
  com: Vec3;
  /** About the centre of mass, in the axes of `at`. */
  I: Sym3;
}

/** Solid, uniform cubes with edges along the axes. */
export function massOf(cubes: readonly Cube[]): MassProps {
  if (cubes.length === 0) throw new RangeError('a body needs at least one cube');
  let mass = 0;
  const sum: Vec3 = [0, 0, 0];
  for (const c of cubes) {
    if (!(c.mass > 0) || !(c.edge > 0) || !Number.isFinite(c.mass * c.edge) || !c.at.every(Number.isFinite)) throw new RangeError('a cube needs a place, a mass and an edge above 0');
    mass += c.mass;
    addScaled(sum, c.at, c.mass, sum);
  }
  const com: Vec3 = [sum[0] / mass, sum[1] / mass, sum[2] / mass];
  let I: Sym3 = [0, 0, 0, 0, 0, 0];
  for (const c of cubes) {
    const own = (c.mass * c.edge * c.edge) / 6;
    const moved = shiftInertia([own, own, own, 0, 0, 0], c.mass, [c.at[0] - com[0], c.at[1] - com[1], c.at[2] - com[2]]);
    I = I.map((x, i) => x + moved[i]!) as Sym3;
  }
  return { mass, com, I };
}

/** Steiner: the tensor about a point at the distance vector d from the centre of mass, I + m·(d²·1 − d·dᵀ). */
export const shiftInertia = (I: Sym3, m: number, [x, y, z]: Vec3): Sym3 => [
  I[0] + m * (y * y + z * z), I[1] + m * (z * z + x * x), I[2] + m * (x * x + y * y), I[3] - m * y * z, I[4] - m * z * x, I[5] - m * x * y,
];

/** w, x, y, z: turns vectors of the body into space. */
export type Quat = [number, number, number, number];

/** v + 2w·(r × v) + 2·r × (r × v), with q = (w, r). */
function turned(w: number, x: number, y: number, z: number, v: Vec3): Vec3 {
  const a = 2 * (y * v[2] - z * v[1]);
  const b = 2 * (z * v[0] - x * v[2]);
  const c = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a];
}

export const toSpace = (q: Quat, v: Vec3): Vec3 => turned(q[0], q[1], q[2], q[3], v);
export const toBody = (q: Quat, v: Vec3): Vec3 => turned(q[0], -q[1], -q[2], -q[3], v);

export interface Top {
  /** About the point that is held, or about the centre of mass of a body that floats. */
  readonly I: Sym3;
  readonly principal: Principal;
  /** m·g·(centre of mass − pivot) in body axes. */
  readonly weight: Vec3;
}

export function makeTop(I: Sym3, weight: Vec3 = [0, 0, 0]): Top {
  const p = principal(I);
  if (!(p.values[2] > 0) || !p.values.every(Number.isFinite)) throw new RangeError('an inertia tensor has three positive principal values');
  return { I: [...I], principal: p, weight: [...weight] };
}

export interface TopState {
  /** Angular momentum in body axes. */
  L: Vec3;
  q: Quat;
}

const axis = (A: Mat3, i: number): Vec3 => [A[3 * i]!, A[3 * i + 1]!, A[3 * i + 2]!];

/** I⁻¹·L in body axes. */
export function omega(s: TopState, top: Top): Vec3 {
  const w: Vec3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const e = axis(top.principal.axes, i);
    addScaled(w, e, dot(e, s.L) / top.principal.values[i]!, w);
  }
  return w;
}

/** ½·ω·L. */
export const kinetic = (s: TopState, top: Top): number => 0.5 * dot(omega(s, top), s.L);

const UP: Vec3 = [0, 1, 0];

/** Height of the centre of mass above the pivot times the weight. */
export const potential = (s: TopState, top: Top): number => dot(top.weight, toBody(s.q, UP));

/** Exact motion with the energy (eᵢ·L)²/(2Iᵢ) alone: L turns about the principal axis eᵢ by −φ, the body by +φ. */
function spin(s: TopState, e: Vec3, I: number, dt: number): void {
  const along = dot(e, s.L);
  const phi = (along / I) * dt;
  if (phi === 0) return;
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  const x = cross(e, s.L);
  const k = along * (1 - c);
  for (let i = 0; i < 3; i++) s.L[i] = s.L[i]! * c - x[i]! * sn + e[i]! * k;
  const h = Math.cos(0.5 * phi);
  const f = Math.sin(0.5 * phi);
  const [a, b, d] = [f * e[0], f * e[1], f * e[2]];
  const [qw, qx, qy, qz] = s.q;
  s.q[0] = qw * h - qx * a - qy * b - qz * d;
  s.q[1] = qw * a + qx * h + qy * d - qz * b;
  s.q[2] = qw * b - qx * d + qy * h + qz * a;
  s.q[3] = qw * d + qx * b - qy * a + qz * h;
}

/** Exact motion with the torques alone: the body stands still and L grows. The weight turns by ŷ × weight, which leaves L·ŷ as it is. */
function kick(s: TopState, top: Top, torque: Vec3 | undefined, dt: number): void {
  addScaled(s.L, cross(toBody(s.q, UP), top.weight), dt, s.L);
  if (torque) addScaled(s.L, toBody(s.q, torque), dt, s.L);
}

/** Suzuki's composition: five symmetric steps of second order whose errors of third order cancel. */
const P = 1 / (4 - Math.cbrt(4));
const PARTS = [P, P, 1 - 4 * P, P, P];

/**
 * Euler's equation I·ω̇ + ω × (I·ω) = τ and q̇ = ½·q ⊗ ω for a step dt (may be negative), in place; `torque` is constant in space. The energy is split into
 * parts whose motion is an exact rotation, put together symmetrically: fourth order, reversible, |L| kept to rounding without torque.
 */
export function stepTop(s: TopState, top: Top, dt: number, torque?: Vec3): void {
  const { values, axes } = top.principal;
  const e = [axis(axes, 0), axis(axes, 1), axis(axes, 2)] as const;
  const pushed = torque !== undefined || top.weight.some((x) => x !== 0);
  for (const part of PARTS) {
    const h = part * dt;
    if (pushed) kick(s, top, torque, 0.5 * h);
    spin(s, e[0], values[0], 0.5 * h);
    spin(s, e[1], values[1], 0.5 * h);
    spin(s, e[2], values[2], h);
    spin(s, e[1], values[1], 0.5 * h);
    spin(s, e[0], values[0], 0.5 * h);
    if (pushed) kick(s, top, torque, 0.5 * h);
  }
  const inv = 1 / Math.hypot(...s.q);
  for (let i = 0; i < 4; i++) s.q[i] = s.q[i]! * inv;
}
