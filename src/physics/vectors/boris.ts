import type { Vec3 } from '../core/vec3';
import { electricField, electricPotential, magneticField } from './fields';
import type { Constants, FieldSources, ParticleState } from './types';

const Ebuf: Vec3 = [0, 0, 0];
const Bbuf: Vec3 = [0, 0, 0];

/** γ = √(1 + |u|²/c²) for the proper velocity u = γ·v. */
export function gammaFromU(u: Vec3, c: number): number {
  return Math.sqrt(1 + (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]) / (c * c));
}

/**
 * Boris kick over a time `dt` (either sign): half E kick, rotation about B by the Cayley map with γ of
 * the half-kicked u, half E kick. Norm-preserving rotation ⇒ kick(−dt) is the exact inverse of kick(dt).
 * `uOut` may alias `u`.
 */
function kick(
  u: Vec3,
  pos: Vec3,
  src: FieldSources,
  k: Constants,
  q: number,
  m: number,
  dt: number,
  uOut: Vec3,
): void {
  electricField(src, k, pos, Ebuf);
  magneticField(src, k, pos, Bbuf);
  const h = (q * dt) / (2 * m);
  const mx = u[0] + h * Ebuf[0];
  const my = u[1] + h * Ebuf[1];
  const mz = u[2] + h * Ebuf[2];
  const gamma = Math.sqrt(1 + (mx * mx + my * my + mz * mz) / (k.c * k.c));
  const f = h / gamma; // = q·dt/(2·m·γ)
  const tx = f * Bbuf[0];
  const ty = f * Bbuf[1];
  const tz = f * Bbuf[2];
  const sf = 2 / (1 + tx * tx + ty * ty + tz * tz);
  // w = u⁻ + u⁻ × t
  const wx = mx + (my * tz - mz * ty);
  const wy = my + (mz * tx - mx * tz);
  const wz = mz + (mx * ty - my * tx);
  // u⁺ = u⁻ + (w × t)·sf
  const px = mx + sf * (wy * tz - wz * ty);
  const py = my + sf * (wz * tx - wx * tz);
  const pz = mz + sf * (wx * ty - wy * tx);
  uOut[0] = px + h * Ebuf[0];
  uOut[1] = py + h * Ebuf[1];
  uOut[2] = pz + h * Ebuf[2];
}

/** Moves u from time t to t − dt/2 (one backward half-length kick), so `u` is staggered behind `pos`. */
export function borisInit(s: ParticleState, src: FieldSources, k: Constants, dt: number): void {
  kick(s.u, s.pos, src, k, s.q, s.m, -dt / 2, s.u);
}

function drift(s: ParticleState, k: Constants, dt: number): void {
  const g = gammaFromU(s.u, k.c);
  s.pos[0] += (dt * s.u[0]) / g;
  s.pos[1] += (dt * s.u[1]) / g;
  s.pos[2] += (dt * s.u[2]) / g;
}

/**
 * One relativistic Boris step, second order. dt > 0: kick then drift; dt < 0: drift then kick, which is the
 * exact inverse of the dt > 0 step up to round-off. The magnetic rotation conserves |u|. With B = 0 the
 * step is Störmer–Verlet, which is symplectic; with B it is not symplectic in general (Qin et al. 2013
 * show the non-relativistic scheme preserves phase-space volume instead).
 */
export function borisStep(s: ParticleState, src: FieldSources, k: Constants, dt: number): void {
  if (dt >= 0) {
    kick(s.u, s.pos, src, k, s.q, s.m, dt, s.u);
    drift(s, k, dt);
  } else {
    drift(s, k, dt);
    kick(s.u, s.pos, src, k, s.q, s.m, dt, s.u);
  }
}

/** Proper velocity at the time of `pos` (half kick forward from the staggered u). */
export function synchronizedU(
  s: ParticleState,
  src: FieldSources,
  k: Constants,
  dt: number,
  out: Vec3 = [0, 0, 0],
): Vec3 {
  kick(s.u, s.pos, src, k, s.q, s.m, dt / 2, out);
  return out;
}

const usync: Vec3 = [0, 0, 0];

/** (γ − 1)·m·c² + q·φ(pos); γ − 1 evaluated as |u|²/c²/(γ + 1) to avoid cancellation. */
export function particleEnergy(s: ParticleState, src: FieldSources, k: Constants, dt: number): number {
  synchronizedU(s, src, k, dt, usync);
  const u2 = (usync[0] * usync[0] + usync[1] * usync[1] + usync[2] * usync[2]) / (k.c * k.c);
  const gamma = Math.sqrt(1 + u2);
  return (u2 / (gamma + 1)) * s.m * k.c * k.c + s.q * electricPotential(src, k, s.pos);
}
