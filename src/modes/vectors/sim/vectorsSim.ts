import type { Vec3 } from '../../../physics/core/vec3';
import { normalize, norm, sub, dot } from '../../../physics/core/vec3';
import { OUR_UNIVERSE, type Constants, type FieldSources } from '../../../physics/vectors/types';
import { toSI } from '../../../physics/vectors/units';
import { electricField, electricPotential, magneticField } from '../../../physics/vectors/fields';
import { isInsideSurface } from '../../../physics/vectors/gauss';
import { planeBasis } from '../../../physics/vectors/ampere';
import { mu0 } from '../../../physics/vectors/types';
import { fmt } from '../../../physics/core/format';
import { SimParticle, isParticleRun, type ParticleRun } from './particlesSim';
import type { FieldResponse } from './fieldCompute';
import {
  MAX_CHARGES, MAX_GUNS, MAX_WIRES, anchorOf, fieldSources, newId, setAnchor,
  type LoopObj, type ParticleObj, type SurfaceObj, type VKind, type VObject,
} from './model';
import { clampToRegion, toLocal, type Region } from '../../../physics/core/region';

/** The sandbox: a 24 cm cube at the world origin, 1 world unit = 1 cm (Vectors' local unit). */
export const SANDBOX_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 12, worldPerUnit: 1 };
/** Objects stay this far (cm) inside the region's cube. */
export const REGION_MARGIN_CM = 0.2;
import { CHALLENGES, CYCLOTRON_TARGET_NS, TRAP_RADIUS, TRAP_TIME_NS, type ChallengeSetup } from './presets';

/** Fixed step: 0.25 · (1 cm / c) ≈ 8.34 ps. */
export const DT = 0.25;
/** 3000 steps per real second at 1× ≈ 25 ns of simulated time per second. */
export const STEPS_PER_SECOND = 3000;
/** Null challenge: every charge stays this far (plus its radius) from the target, in cm. */
export const NULL_CLEARANCE = 0.5;

/** Fields at one point, natural units. */
export interface FieldSample {
  E: Vec3;
  B: Vec3;
  phi: number;
}

/** Gauss and Ampère integrals of one scene revision (from `computeField`, usually in a worker). */
export interface Integrals {
  flux: FieldResponse['flux'];
  circulation: FieldResponse['circulation'];
}

/** What a saved scene holds of the simulation (the mode adds view settings and palette). */
export interface SimState {
  objects: VObject[];
  constants: Constants;
  challenge: string | null;
}

/** The running state of a save: with the setup (`SimState`) it continues exactly where the saved sim was. */
export interface VectorsRun {
  stepIndex: number;
  /** Every particle, with the step at which it left the box (null while inside). */
  particles: (ParticleRun & { stopAt: number | null })[];
  trapEscapedAt: number | null;
  lap: LapTimer;
  progress: string;
}

export interface SimEvents {
  /** A challenge was passed for the first time. */
  passed?(id: string): void;
}

const ns = (t: number): number => toSI.time(t) * 1e9;

/**
 * The Vectors simulation without any view: scene objects, constants of nature, CPU test particles
 * on a fixed step, challenge judging and persistence. It answers "what is the field or force here?"
 * at any point. Natural units (1 cm, 1 nC, 1 cm / c) throughout.
 *
 * After changing an object or a constant in place, call `changed()`.
 */
export class VectorsSim {
  objects: VObject[] = [];
  k: Constants = { ...OUR_UNIVERSE };
  src: FieldSources = fieldSources([]);
  /** Bumped by every `changed()`: integrals computed for an older revision are not judged. */
  revision = 0;
  /** Bumped by `load()` and `reset()`: anything that cannot be stepped back (the GPU beam) starts over. */
  epoch = 0;
  /** Forward steps taken since construction (never decreases): views advance the beam by its growth. */
  forwardSteps = 0;

  sims = new Map<string, SimParticle>();
  stopAt = new Map<string, number>();
  stepIndex = 0;

  challenge: string | null = null;
  passed = new Set<string>();
  progress = '';
  /** Flight time (natural units) at which the trap challenge's electron left the sphere. */
  trapEscapedAt: number | null = null;
  /** Cyclotron challenge: turns of the velocity about B, timed lap by lap. */
  cyc = newLapTimer();

  private simKeys = new Map<string, string>();
  /** `src` and the constants as JSON, to tell edits that change a field from edits that do not. */
  private fieldKey = '';
  private integrals: (Integrals & { revision: number }) | null = null;

  /**
   * @param region where the sim's cube sits in the world (it works in local cm throughout)
   */
  constructor(
    readonly region: Readonly<Region> = SANDBOX_REGION,
    private events: SimEvents = {},
  ) {}

  // ------------------------------------------------------------------ scene
  find(id: string | null): VObject | undefined {
    return id ? this.objects.find((o) => o.id === id) : undefined;
  }

  /** Call after any change to the objects or the constants. */
  changed(): { fieldsChanged: boolean; relaunched: boolean } {
    this.src = fieldSources(this.objects);
    this.revision++;
    const relaunched = this.syncSims();
    const fieldKey = JSON.stringify([this.src, this.k]);
    const fieldsChanged = fieldKey !== this.fieldKey;
    this.fieldKey = fieldKey;
    // Energy is conserved only while the fields stay fixed, so a change of the fields starts a new
    // energy baseline. Edits that carry no field (Gauss surface, loop, gun, a uniform field's gizmo)
    // keep it: resetting it there would hide a drift warning.
    if (fieldsChanged) {
      for (const sp of this.sims.values()) {
        sp.w0 = NaN;
        sp.maxDrift = 0;
      }
    }
    // the orbit measurement restarts with new fields or a relaunched particle
    if (fieldsChanged || relaunched) this.cyc = newLapTimer();
    return { fieldsChanged, relaunched };
  }

  /** Replace all objects and start the clock at 0. */
  load(objects: VObject[]): void {
    this.objects = objects;
    this.sims.clear();
    this.simKeys.clear();
    this.stopAt.clear();
    this.stepIndex = 0;
    this.epoch++;
    this.changed();
  }

  /** The most objects of this kind: the GPU field holds MAX_CHARGES charges and MAX_WIRES wires, the beam MAX_GUNS guns. */
  cap(kind: VKind): number {
    return kind === 'charge' ? MAX_CHARGES : kind === 'wire' ? MAX_WIRES : kind === 'gun' ? MAX_GUNS : Infinity;
  }

  /** True if no more objects of this kind fit. Every way of adding an object checks this. */
  full(kind: VKind): boolean {
    return this.objects.filter((o) => o.kind === kind).length >= this.cap(kind);
  }

  /** Add an object; false (and nothing added) if its kind is full. */
  add(o: VObject): boolean {
    if (this.full(o.kind)) return false;
    this.objects.push(o);
    this.changed();
    return true;
  }

  remove(id: string): void {
    this.objects = this.objects.filter((x) => x.id !== id);
    this.changed();
  }

  /** A copy of the object, 1 cm along x and z, with a new id; null if its kind is full. */
  duplicate(id: string): VObject | null {
    const o = this.find(id);
    if (!o || this.full(o.kind)) return null;
    const c = structuredClone(o);
    c.id = newId(c.kind);
    const a = anchorOf(c);
    setAnchor(c, [clampToRegion(this.region, a[0] + 1, REGION_MARGIN_CM), a[1], clampToRegion(this.region, a[2] + 1, REGION_MARGIN_CM)]);
    this.objects.push(c);
    this.changed();
    return c;
  }

  private particleKey(o: ParticleObj): string {
    return JSON.stringify([o.pos, o.dir, o.speed, o.species, this.k]);
  }

  /** Launch sims for new or edited particles, drop deleted ones; true if anything changed. */
  private syncSims(): boolean {
    let changed = false;
    const live = new Set<string>();
    for (const o of this.objects) {
      if (o.kind !== 'particle') continue;
      live.add(o.id);
      const key = this.particleKey(o);
      if (this.simKeys.get(o.id) !== key) {
        const sp = new SimParticle(o, this.src, this.k, DT, this.stepIndex);
        this.sims.set(o.id, sp);
        this.simKeys.set(o.id, key);
        this.stopAt.delete(o.id);
        if (this.challenge === 'trap') this.trapEscapedAt = null;
        changed = true;
      }
    }
    for (const id of [...this.sims.keys()]) {
      if (!live.has(id)) {
        this.sims.delete(id);
        this.simKeys.delete(id);
        this.stopAt.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  // ------------------------------------------------------------------ time
  time(): number {
    return this.stepIndex * DT;
  }

  /** One fixed step forwards (1) or backwards (−1); false if there is nothing before t = 0. */
  step(dir: 1 | -1): boolean {
    if (dir < 0 && this.stepIndex <= 0) return false;
    const next = this.stepIndex + dir;
    for (const [id, sp] of this.sims) {
      const stop = this.stopAt.get(id);
      if (dir > 0) {
        if (stop !== undefined) continue;
        sp.step(this.src, this.k, 1);
        const p = sp.s.pos;
        const L = this.region.halfSize;
        if (Math.abs(p[0]) > L || Math.abs(p[1]) > L || Math.abs(p[2]) > L) this.stopAt.set(id, next);
      } else {
        if (stop !== undefined) {
          if (stop !== this.stepIndex) continue;
          this.stopAt.delete(id);
        }
        sp.step(this.src, this.k, -1);
      }
    }
    this.stepIndex = next;
    if (dir > 0) {
      this.forwardSteps++;
      this.judgeStep();
    }
    return true;
  }

  /** Back to t = 0 with every particle relaunched. */
  reset(): void {
    this.sims.clear();
    this.simKeys.clear();
    this.stopAt.clear();
    this.stepIndex = 0;
    this.epoch++;
    this.trapEscapedAt = null;
    this.syncSims();
    this.cyc = newLapTimer();
  }

  /** Energy drift of every particle (costs two field evaluations each; the mode calls it every few frames). */
  checkEnergies(): void {
    for (const sp of this.sims.values()) {
      if (Number.isNaN(sp.w0)) sp.rebaseline(this.src, this.k);
      else sp.checkEnergy(this.src, this.k);
    }
  }

  // ------------------------------------------------------------------ queries
  fieldAt(p: Vec3): FieldSample {
    return { E: electricField(this.src, this.k, p), B: magneticField(this.src, this.k, p), phi: electricPotential(this.src, this.k, p) };
  }

  /** Fields at a world point (the region maps it to the sim's local cm). */
  fieldAtWorld(world: Vec3): FieldSample {
    return this.fieldAt(toLocal(this.region, world));
  }

  /** Lorentz force q·(E + v×B) on a charge q moving with velocity v at p. */
  forceOn(q: number, v: Vec3, p: Vec3): Vec3 {
    const { E, B } = this.fieldAt(p);
    return [q * (E[0] + v[1] * B[2] - v[2] * B[1]), q * (E[1] + v[2] * B[0] - v[0] * B[2]), q * (E[2] + v[0] * B[1] - v[1] * B[0])];
  }

  // ------------------------------------------------------------------ challenges
  /** Load a challenge's scene; returns its setup (view and palette for the mode), null if unknown. */
  startChallenge(id: string): ChallengeSetup | null {
    const make = CHALLENGES[id];
    if (!make) return null;
    const s = make();
    this.load(s.objects);
    this.challenge = id;
    this.progress = 'Running…';
    this.trapEscapedAt = null;
    return s;
  }

  /** Leave the challenge: its markers go, the rest stays and is unlocked. */
  endChallenge(): void {
    this.challenge = null;
    this.progress = '';
    this.objects = this.objects.filter((o) => o.kind !== 'gate' && o.kind !== 'target');
    for (const o of this.objects) delete o.locked;
  }

  /** Integrals computed for scene `revision`; judged only while that is still the current scene. */
  setIntegrals(revision: number, r: Integrals): void {
    this.integrals = { revision, flux: r.flux, circulation: r.circulation };
  }

  private pass(id: string): void {
    if (this.passed.has(id)) return;
    this.passed.add(id);
    this.events.passed?.(id);
  }

  /** Per-step judging (particle challenges). */
  private judgeStep(): void {
    const c = this.challenge;
    if (!c) return;
    const sp = this.sims.values().next().value as SimParticle | undefined;
    if (!sp) return;
    const t = this.stepIndex * DT;
    if (c === 'gate') {
      const g = this.objects.find((o) => o.kind === 'gate');
      if (!g || g.kind !== 'gate') return;
      const a = sub(sp.prev, g.center);
      const b = sub(sp.s.pos, g.center);
      const da = dot(a, g.normal);
      const db = dot(b, g.normal);
      if (da < 0 && db >= 0) {
        const f = da / (da - db);
        const hitP: Vec3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        const r = norm(hitP);
        if (r <= g.radius) {
          this.progress = `Through the gate at t = ${fmt(ns(t), 3)} ns.`;
          this.pass('gate');
        } else this.progress = `Crossed the gate plane ${fmt(r - g.radius, 2)} cm outside the ring.`;
      } else if (this.stopAt.has(sp.obj.id) && !this.passed.has('gate')) {
        this.progress = 'The electron left the box. Change the field and press R to relaunch.';
      }
    } else if (c === 'trap') {
      // timed from the electron's launch: changing the constants relaunches it mid-run
      const flight = sp.flightTime();
      const r = norm(sp.s.pos);
      if (this.trapEscapedAt === null && r > TRAP_RADIUS) this.trapEscapedAt = flight;
      if (this.trapEscapedAt !== null) {
        this.progress = `Escaped after ${fmt(ns(this.trapEscapedAt), 3)} ns. Change the fields and press R to relaunch.`;
      } else {
        this.progress = `Inside for ${fmt(ns(flight), 3)} ns of ${TRAP_TIME_NS} ns.`;
        if (ns(flight) >= TRAP_TIME_NS) this.pass('trap');
      }
    } else if (c === 'cyclotron') {
      const Bu = this.src.uniformB;
      const bmag = norm(Bu);
      if (bmag === 0) {
        this.progress = 'There is no uniform B field.';
        return;
      }
      const bh: Vec3 = [Bu[0] / bmag, Bu[1] / bmag, Bu[2] / bmag];
      const [e1, e2] = planeBasis(bh);
      const ang = Math.atan2(dot(sp.s.u, e2), dot(sp.s.u, e1));
      if (Number.isNaN(this.cyc.lastAngle)) {
        this.cyc.t0 = t; // the first sample starts the lap
      } else {
        this.cyc.angle += wrapAngle(ang - this.cyc.lastAngle);
        if (Math.abs(this.cyc.angle) >= 2 * Math.PI) {
          // interpolate the crossing of exactly one turn within the last step
          const over = Math.abs(this.cyc.angle) - 2 * Math.PI;
          const lastInc = Math.abs(wrapAngle(ang - this.cyc.lastAngle)) || 1;
          const tCross = t - DT * (over / lastInc);
          this.cyc.period = tCross - this.cyc.t0;
          this.cyc.t0 = tCross;
          this.cyc.angle = Math.sign(this.cyc.angle) * over;
          this.cyc.laps++;
        }
      }
      this.cyc.lastAngle = ang;
      if (Number.isNaN(this.cyc.period)) this.progress = 'Measuring the first lap…';
      else {
        const T = ns(this.cyc.period);
        const err = (T - CYCLOTRON_TARGET_NS) / CYCLOTRON_TARGET_NS;
        this.progress = `Measured period ${fmt(T, 4)} ns (${err >= 0 ? '+' : '−'}${fmt(Math.abs(err) * 100, 2)} %).`;
        if (Math.abs(err) <= 0.02 && this.cyc.laps >= 1) this.pass('cyclotron');
      }
    }
  }

  /** Judging from fields and integrals (static challenges). The mode does not call it mid-drag. */
  judge(): void {
    const c = this.challenge;
    if (!c) return;
    if (c === 'null') {
      const tgt = this.objects.find((o) => o.kind === 'target');
      const fixed = this.objects.find((o) => o.kind === 'charge' && o.locked);
      if (!tgt || tgt.kind !== 'target' || !fixed || fixed.kind !== 'charge') return;
      const ref = norm(electricField({ charges: [{ pos: fixed.pos, q: fixed.q, radius: fixed.radius }], wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0] }, this.k, tgt.pos));
      const now = norm(electricField(this.src, this.k, tgt.pos));
      const tooClose = this.src.charges.some((q) => norm(sub(q.pos, tgt.pos)) < q.radius + NULL_CLEARANCE);
      const ratio = now / ref;
      this.progress = `|E| at the target: ${fmt(ratio * 100, 3)} % of the fixed charge alone${tooClose ? ' — a charge is too close to the target' : ''}.`;
      if (ratio < 0.01 && !tooClose && this.objects.some((o) => o.kind === 'charge' && !o.locked)) this.pass('null');
      return;
    }
    // The integrals come from the worker; judge them only against the scene they were computed for.
    // A newer request is on its way and judge() runs again when it arrives.
    const r = this.integrals;
    if (!r || r.revision !== this.revision) return;
    if (c === 'zero-flux') {
      const surf = this.objects.find((o): o is SurfaceObj => o.kind === 'surface');
      const f = r.flux.find((x) => x.id === surf?.id);
      if (!surf || !f) return;
      const inside = this.src.charges.filter((q) => isInsideSurface(surf, q.pos)).length;
      const total = this.src.charges.reduce((a, q) => a + Math.abs(q.q), 0) / this.k.eps0;
      const rel = Math.abs(f.flux) / (total || 1);
      this.progress = `Flux ${fmt(rel * 100, 3)} % of Σ|q|/ε₀ with ${inside} charge${inside === 1 ? '' : 's'} inside${f.cut ? ' (a charge is cut by the surface)' : ''}.`;
      if (rel <= 1e-3 && inside >= 2 && !f.cut) this.pass('zero-flux');
    } else if (c === 'ampere') {
      const loop = this.objects.find((o): o is LoopObj => o.kind === 'loop');
      const ci = r.circulation.find((x) => x.id === loop?.id);
      if (!loop || !ci) return;
      const threading = this.src.wires.filter((w) => wireThreadsLoop(loop, w.point, w.dir)).length;
      const total = this.src.wires.reduce((a, w) => a + Math.abs(w.current), 0) * mu0(this.k);
      const rel = Math.abs(ci.circulation) / (total || 1);
      this.progress = `Circulation ${fmt(rel * 100, 3)} % of μ₀·Σ|I| with ${threading} wire${threading === 1 ? '' : 's'} through the loop${ci.cut ? ' (a wire touches the loop)' : ''}.`;
      if (rel <= 1e-3 && threading >= 2 && !ci.cut) this.pass('ampere');
    }
  }

  // ------------------------------------------------------------------ persistence
  serialize(): SimState {
    return { objects: this.objects, constants: this.k, challenge: this.challenge };
  }

  /** Load a saved state; invalid objects are dropped, invalid constants fall back to our universe. */
  deserialize(state: unknown): void {
    const s = state as Partial<SimState> | null;
    if (!s || !Array.isArray(s.objects)) throw new Error('not a Vectors scene');
    const objects = structuredClone(s.objects).filter(validObject);
    this.k = { eps0: positive(s.constants?.eps0, 1), c: positive(s.constants?.c, 1) };
    this.challenge = s.challenge && CHALLENGES[s.challenge] ? s.challenge : null;
    this.progress = this.challenge ? 'Running…' : '';
    this.load(objects);
  }

  /** The running state, as a copy. The setup is `serialize()`. */
  running(): VectorsRun {
    return {
      stepIndex: this.stepIndex,
      particles: [...this.sims.values()].map((sp) => ({ ...sp.running(), stopAt: this.stopAt.get(sp.obj.id) ?? null })),
      trapEscapedAt: this.trapEscapedAt,
      lap: { ...this.cyc },
      progress: this.progress,
    };
  }

  /**
   * Continue from a saved running state, after `deserialize` has loaded its setup. False, with nothing changed,
   * if `run` is damaged or belongs to other objects.
   */
  resume(run: unknown): boolean {
    const r = run as Partial<VectorsRun> | null;
    if (!r || !isStep(r.stepIndex) || !Array.isArray(r.particles) || r.particles.length !== this.sims.size) return false;
    const fits = (p: unknown): boolean => {
      const stop = (p as { stopAt?: unknown } | null)?.stopAt;
      return isParticleRun(p) && this.sims.has(p.id) && (stop === null || isStep(stop));
    };
    if (!r.particles.every(fits) || new Set(r.particles.map((p) => p.id)).size !== r.particles.length) return false;
    if (!isLapTimer(r.lap) || !(r.trapEscapedAt === null || Number.isFinite(r.trapEscapedAt)) || typeof r.progress !== 'string') return false;
    this.stepIndex = r.stepIndex;
    this.stopAt.clear();
    for (const p of r.particles) {
      const sp = new SimParticle(this.sims.get(p.id)!.obj, this.src, this.k, DT, p.launchStep);
      sp.resume(p);
      this.sims.set(p.id, sp);
      if (p.stopAt !== null) this.stopAt.set(p.id, p.stopAt);
    }
    this.trapEscapedAt = r.trapEscapedAt!;
    this.cyc = { ...r.lap };
    this.progress = r.progress;
    return true;
  }
}

// ------------------------------------------------------------------ helpers
/**
 * Lap timer of the cyclotron challenge. `angle` accumulates the turn of the velocity since `t0`, the
 * time of the first sample (or of the last completed lap); `period` is the last lap's duration.
 */
export interface LapTimer {
  angle: number;
  lastAngle: number;
  t0: number;
  period: number;
  laps: number;
}

function newLapTimer(): LapTimer {
  return { angle: 0, lastAngle: NaN, t0: NaN, period: NaN, laps: 0 };
}

/** NaN is allowed: it means "not measured yet". */
function isLapTimer(l: unknown): l is LapTimer {
  const t = l as Partial<LapTimer> | null;
  return !!t && [t.angle, t.lastAngle, t.t0, t.period, t.laps].every((x) => typeof x === 'number');
}

const isStep = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

export function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

/** Does the infinite wire cross the loop's plane strictly inside the loop curve? */
function wireThreadsLoop(l: LoopObj, point: Vec3, dir: Vec3): boolean {
  const n = normalize([...l.normal] as Vec3);
  const dn = dot(dir, n);
  if (Math.abs(dn) < 1e-9) return false;
  const t = dot(sub(l.center, point), n) / dn;
  const x: Vec3 = [point[0] + dir[0] * t, point[1] + dir[1] * t, point[2] + dir[2] * t];
  const [e1, e2] = planeBasis(n);
  const rel = sub(x, l.center);
  const a = dot(rel, e1) / l.stretch[0];
  const b = dot(rel, e2) / l.stretch[1];
  const ang = Math.atan2(b, a);
  let r = 1;
  for (const bp of l.bumps) {
    const d = wrapAngle(ang - bp.angle);
    r += bp.amplitude * Math.exp(-(d * d) / (2 * bp.width * bp.width));
  }
  return Math.hypot(a, b) < l.radius * r;
}

function positive(x: unknown, fallback: number): number {
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : fallback;
}

function validObject(o: VObject): boolean {
  const kinds: VKind[] = ['charge', 'wire', 'uniformE', 'uniformB', 'particle', 'gun', 'surface', 'loop', 'gate', 'target'];
  return !!o && typeof o === 'object' && kinds.includes(o.kind) && typeof o.id === 'string';
}
