import type { Vec3 } from '../../../physics/core/vec3';
import type { Constants, FieldSources, ParticleState } from '../../../physics/vectors/types';
import { PARTICLES } from '../../../physics/vectors/units';
import { borisInit, borisStep, gammaFromU, particleEnergy, synchronizedU } from '../../../physics/vectors/boris';
import type { ParticleObj } from './model';

const TRAIL_EVERY = 4;
const TRAIL_MAX = 1800;

/** Running state of one particle in a save: everything `SimParticle` holds besides its scene object. */
export interface ParticleRun {
  id: string;
  pos: Vec3;
  u: Vec3;
  prev: Vec3;
  steps: number;
  launchStep: number;
  /** Energy baseline; NaN while a new one is due. */
  w0: number;
  keMax: number;
  maxDrift: number;
  trail: Float64Array;
  trailStep: Int32Array;
}

const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** Is `r` (from a file) the running state of a particle? */
export function isParticleRun(r: unknown): r is ParticleRun {
  const p = r as Partial<ParticleRun> | null;
  return (
    !!p && typeof p.id === 'string' && isVec3(p.pos) && isVec3(p.u) && isVec3(p.prev) && Number.isInteger(p.steps) && Number.isInteger(p.launchStep) &&
    typeof p.w0 === 'number' && Number.isFinite(p.keMax) && Number.isFinite(p.maxDrift) &&
    p.trail instanceof Float64Array && p.trailStep instanceof Int32Array && p.trailStep.length > 0 && p.trail.length === 3 * p.trailStep.length && p.trail.every(Number.isFinite)
  );
}

/** Runtime state of one CPU (float64) test particle, launched from its scene object. */
export class SimParticle {
  readonly s: ParticleState;
  /** Trail points (xyz) recorded every TRAIL_EVERY steps, with the scene step index of each. */
  trail: number[] = [];
  trailStep: number[] = [];
  /** Scene step index the particle is at (it runs in lock-step with the scene clock). */
  steps: number;
  w0 = 0;
  keMax = 0;
  maxDrift = 0;
  /** Positions at the last two steps, for render interpolation and gate crossing. */
  prev: Vec3 = [0, 0, 0];

  /**
   * @param launchStep scene step index at launch: a particle is (re)launched mid-run whenever it or
   *   the constants change, and its flight time counts from here.
   */
  constructor(
    readonly obj: ParticleObj,
    src: FieldSources,
    k: Constants,
    readonly dt: number,
    readonly launchStep = 0,
  ) {
    this.steps = launchStep;
    const sp = PARTICLES[obj.species];
    const beta = Math.min(obj.speed, 0.999999);
    const g = 1 / Math.sqrt(1 - beta * beta);
    const u: Vec3 = [obj.dir[0] * beta * g * k.c, obj.dir[1] * beta * g * k.c, obj.dir[2] * beta * g * k.c];
    this.s = { pos: [...obj.pos] as Vec3, u, q: sp.q, m: sp.m };
    borisInit(this.s, src, k, dt);
    this.prev = [...this.s.pos] as Vec3;
    this.w0 = particleEnergy(this.s, src, k, dt);
    this.keMax = this.kinetic(src, k);
    this.trail.push(...this.s.pos);
    this.trailStep.push(launchStep);
  }

  /** Time since launch (natural units); negative if the scene was run backwards past the launch. */
  flightTime(): number {
    return (this.steps - this.launchStep) * this.dt;
  }

  kinetic(src: FieldSources, k: Constants): number {
    const u = synchronizedU(this.s, src, k, this.dt);
    return (gammaFromU(u, k.c) - 1) * this.s.m * k.c * k.c;
  }

  step(src: FieldSources, k: Constants, dir: 1 | -1): void {
    this.prev[0] = this.s.pos[0];
    this.prev[1] = this.s.pos[1];
    this.prev[2] = this.s.pos[2];
    borisStep(this.s, src, k, dir * this.dt);
    this.steps += dir;
    if (dir > 0) {
      if (this.steps % TRAIL_EVERY === 0) {
        this.trail.push(this.s.pos[0], this.s.pos[1], this.s.pos[2]);
        this.trailStep.push(this.steps);
        if (this.trailStep.length > TRAIL_MAX) {
          this.trail.splice(0, 3);
          this.trailStep.shift();
        }
      }
    } else {
      while (this.trailStep.length > 1 && this.trailStep[this.trailStep.length - 1]! > this.steps) {
        this.trailStep.pop();
        this.trail.length -= 3;
      }
    }
  }

  /** The running state, as a copy. */
  running(): ParticleRun {
    return {
      id: this.obj.id, pos: [...this.s.pos], u: [...this.s.u], prev: [...this.prev], steps: this.steps, launchStep: this.launchStep,
      w0: this.w0, keMax: this.keMax, maxDrift: this.maxDrift, trail: Float64Array.from(this.trail), trailStep: Int32Array.from(this.trailStep),
    };
  }

  /** Continue from a saved running state (`launchStep` belongs to the constructor). */
  resume(r: ParticleRun): void {
    this.s.pos = [...r.pos];
    this.s.u = [...r.u];
    this.prev = [...r.prev];
    this.steps = r.steps;
    this.w0 = r.w0;
    this.keMax = r.keMax;
    this.maxDrift = r.maxDrift;
    this.trail = Array.from(r.trail);
    this.trailStep = Array.from(r.trailStep);
  }

  /** Start a new energy baseline (after the fields changed). */
  rebaseline(src: FieldSources, k: Constants): void {
    this.w0 = particleEnergy(this.s, src, k, this.dt);
    this.keMax = this.kinetic(src, k);
    this.maxDrift = 0;
  }

  /** Energy check (every few frames; costs two field evaluations). */
  checkEnergy(src: FieldSources, k: Constants): void {
    const w = particleEnergy(this.s, src, k, this.dt);
    this.keMax = Math.max(this.keMax, this.kinetic(src, k));
    const scale = Math.max(this.keMax, 1e-30);
    this.maxDrift = Math.max(this.maxDrift, Math.abs(w - this.w0) / scale);
  }

  speed(src: FieldSources, k: Constants): number {
    const u = synchronizedU(this.s, src, k, this.dt);
    const g = gammaFromU(u, k.c);
    return Math.hypot(u[0], u[1], u[2]) / g / k.c;
  }
}
