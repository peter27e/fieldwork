import { fmt } from '../../../physics/core/format';
import type { Region } from '../../../physics/core/region';
import { addScaled, cross, dot, norm, normalize, normSq, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { clockRate, einsteinAngle, nbodyStep, potential, totalAngularMomentum, totalEnergy, totalMomentum, traceLight, type Mass } from '../../../physics/relativity/weakField';
import type { ActionResult } from './flightSim';
import {
  FIELD, GM_ONE, KMS, LOST, MASSES_CHALLENGES, MASSES_DT, MASSES_SETTINGS, MAX_BODIES, MAX_RADIUS, MAX_SPEED_KMS, MAX_SUNS, MIN_C_KMS, MIN_RADIUS, MIN_SUNS, REAL_C_KMS, RING_CLEAR, RING_WITHIN,
  SLOW_C_KMS, TOUCH, type BodySpec, type MassesSetting,
} from './massesModel';

/** Local unit: AU. */
export const MASSES_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: FIELD, worldPerUnit: 1 };

/** Every so many steps a point is added to the path of a body. */
export const PATH_EVERY = 8;
export const PATH_POINTS = 900;

/**
 * Where two bodies start or stop to overlap, the pull has a kink: its slope jumps by J = 3(m₁ + m₂)/R³ (from 2m/R³ outside to −m/R³ inside). The three kicks of
 * Forest and Ruth, at 0.3244, 0.5 and 0.6756 of a step with weights 1.3512, −1.7024 and 1.3512, then miss at most 0.112·J·v·dt² of the velocity (largest for a
 * kink in the middle of the step). In energy that is 0.112·3·(dt²·m/R³)·v² per reduced mass, and `size` is at least v² per reduced mass.
 */
const KINK = 0.34;

export interface Star {
  id: number;
  /** How it starts. */
  spec: BodySpec;
  /** Where it is: x in AU, v in AU per year, m = G·M in AU³/year². */
  mass: Mass;
  kelvin: number;
  /** Its own time since it was put there, years. */
  tau: number;
  /** x, y, z of the way it came, the newest last. */
  path: number[];
}

export interface MassesSetup {
  v: 1;
  /** Speed of light, km/s. */
  c: number;
  merge: boolean;
  bodies: BodySpec[];
  challenge: string | null;
}

interface SavedStar extends Omit<Star, 'spec' | 'path'> {
  /** Which of the setup's bodies it is. */
  of: number;
  path: Float64Array;
}

export interface MassesRun {
  stepIndex: number;
  bodies: SavedStar[];
  /** Bodies of the setup that have become part of another one or have left. */
  gone: number;
  start: { E: number; P: Vec3; L: Vec3; size: number };
  roughness: number;
  kinks: number;
  merged: number;
}

/** Stars, planets and ships that attract each other, with light and clocks in their field to first order in Φ/c². No view. */
export class MassesSim {
  /** Speed of light, km/s. */
  c = SLOW_C_KMS;
  merge = true;
  bodies: Star[] = [];
  /** Bodies of the setup that are no longer there; `reset` brings them back. */
  private lost: { id: number; spec: BodySpec }[] = [];
  challenge: string | null = null;
  readonly passed = new Set<string>();
  /** Where the light is seen from. Input, not saved here. */
  eye: Vec3 = [0, 0, 12];
  stepIndex = 0;
  /** How many have merged since the start. */
  merged = 0;
  /** Counts every change except the passing of time. */
  revision = 0;
  private start = { E: 0, P: [0, 0, 0] as Vec3, L: [0, 0, 0] as Vec3, size: 1 };
  /** Largest angle (radians) that a pair turned by, or would have turned by, in one step. */
  private roughness = 0;
  /** Energy lost or won, at most, where two bodies slid into or out of each other (see `measure`). */
  private kinks = 0;
  private nextId = 1;

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('ring');
  }

  /** AU per year. */
  speedOfLight(): number {
    return this.c / KMS;
  }

  time(): number {
    return this.stepIndex * MASSES_DT;
  }

  private masses(): Mass[] {
    return this.bodies.map((b) => b.mass);
  }

  // ------------------------------------------------------------------ time
  step(): void {
    const masses = this.masses();
    const before = this.bodies.map((_, i) => this.rateOf(i));
    const inside = this.overlaps();
    nbodyStep(masses, MASSES_DT);
    this.stepIndex++;
    this.bodies.forEach((b, i) => {
      b.tau += 0.5 * MASSES_DT * (before[i]! + this.rateOf(i));
      if (this.stepIndex % PATH_EVERY === 0) {
        b.path.push(...b.mass.x);
        if (b.path.length > 3 * PATH_POINTS) b.path.splice(0, b.path.length - 3 * PATH_POINTS);
      }
    });
    this.measure();
    this.overlaps().forEach((now, k) => {
      if (now !== inside[k]) this.kinks += KINK * this.turn(k) ** 2;
    });
    if (this.merge) this.join();
    if (this.bodies.some((b) => norm(b.mass.x) > LOST)) {
      for (const b of this.bodies) if (norm(b.mass.x) > LOST) this.lost.push({ id: b.id, spec: b.spec });
      this.bodies = this.bodies.filter((b) => norm(b.mass.x) <= LOST);
      this.restartChecks();
      this.revision++;
    }
    this.judge();
  }

  /** How fast the clock on body i runs against one far away: the pull of all others, and its own motion. */
  rateOf(i: number): number {
    const b = this.bodies[i]!.mass;
    return clockRate(b.x, b.v, this.masses().filter((q) => q !== b), this.speedOfLight());
  }

  /** All pairs, always in the same order. */
  private pairs(): [Mass, Mass][] {
    return this.bodies.flatMap(({ mass }, i) => this.bodies.slice(i + 1).map((b): [Mass, Mass] => [mass, b.mass]));
  }

  private overlaps(): boolean[] {
    return this.pairs().map(([a, b]) => norm(sub(a.x, b.x)) < a.radius + b.radius);
  }

  /** Angle by which pair k turns in one step when the two just touch. */
  private turn(k: number): number {
    const [a, b] = this.pairs()[k]!;
    return MASSES_DT * Math.sqrt((a.m + b.m) / (a.radius + b.radius) ** 3);
  }

  private measure(): void {
    for (const [a, b] of this.pairs()) {
      const r = Math.max(norm(sub(a.x, b.x)), a.radius + b.radius);
      this.roughness = Math.max(this.roughness, MASSES_DT * Math.sqrt((a.m + b.m) / r ** 3));
    }
  }

  /** Bodies that touch become one: mass and momentum stay, energy goes into heat. */
  private join(): void {
    for (let i = 0; i < this.bodies.length; i++) {
      for (let j = i + 1; j < this.bodies.length; j++) {
        const [a, b] = [this.bodies[i]!, this.bodies[j]!];
        const [p, q] = [a.mass, b.mass];
        if (norm(sub(p.x, q.x)) > TOUCH * (p.radius + q.radius)) continue;
        const [big, small] = p.m >= q.m ? [a, b] : [b, a];
        const m = p.m + q.m;
        const part = m > 0 ? small.mass.m / m : 0;
        const between = (x: Vec3, y: Vec3): Vec3 => addScaled(scale(x, 1 - part), y, part);
        big.mass = { x: between(big.mass.x, small.mass.x), v: between(big.mass.v, small.mass.v), m, radius: Math.cbrt(p.radius ** 3 + q.radius ** 3) };
        big.kelvin = (1 - part) * big.kelvin + part * small.kelvin;
        this.bodies = this.bodies.filter((s) => s !== small);
        this.lost.push({ id: small.id, spec: small.spec });
        this.merged++;
        this.restartChecks();
        this.revision++;
        return this.join();
      }
    }
  }

  /** Everything again from where it was put. */
  reset(): void {
    this.stepIndex = 0;
    this.merged = 0;
    this.bodies = [...this.bodies.map(({ id, spec }) => ({ id, spec })), ...this.lost].sort((a, b) => a.id - b.id).map(({ id, spec }) => this.make(spec, id));
    this.lost = [];
    this.restartChecks();
    this.revision++;
  }

  // ------------------------------------------------------------------ bodies
  private make(spec: BodySpec, id = this.nextId++): Star {
    return {
      id, spec: structuredClone(spec), kelvin: spec.kelvin, tau: 0, path: [...spec.x],
      mass: { x: [...spec.x], v: [...spec.v], m: GM_ONE * spec.suns, radius: spec.radius },
    };
  }

  body(id: number | null): Star | null {
    return this.bodies.find((b) => b.id === id) ?? null;
  }

  add(spec: BodySpec): ActionResult & { id?: number } {
    const s = tidy(spec);
    if (!s) return { ok: false, reason: 'That is not a body.' };
    if (this.bodies.length + this.lost.length >= MAX_BODIES) return { ok: false, reason: `${MAX_BODIES} bodies are the limit. Remove one first.` };
    const b = this.make(s);
    this.bodies.push(b);
    this.restartChecks();
    this.revision++;
    return { ok: true, id: b.id };
  }

  /** Another mass, size or light takes effect where the body is now; another start puts it there. */
  change(id: number, spec: Partial<BodySpec>): ActionResult {
    const k = this.bodies.findIndex((b) => b.id === id);
    if (k < 0) return { ok: false, reason: 'That is gone.' };
    const b = this.bodies[k]!;
    const s = tidy({ ...b.spec, ...spec });
    if (!s) return { ok: false, reason: 'That is not a body.' };
    if (spec.x || spec.v) this.bodies[k] = this.make(s, id);
    else {
      b.spec = s;
      b.kelvin = s.kelvin;
      b.mass.m = GM_ONE * s.suns;
      b.mass.radius = s.radius;
    }
    this.restartChecks();
    this.revision++;
    return { ok: true };
  }

  remove(id: number): void {
    this.bodies = this.bodies.filter((b) => b.id !== id);
    this.restartChecks();
    this.revision++;
  }

  clear(): void {
    this.bodies = [];
    this.lost = [];
    this.restartChecks();
    this.revision++;
  }

  /** Velocity for a circle around everything else, for a body at x in the plane with this normal; null if nothing attracts it. */
  circleAt(x: Vec3, except: number | null = null, normal: Vec3 = [0, 1, 0]): Vec3 | null {
    const others = this.bodies.filter((b) => b.id !== except && b.mass.m > 0);
    const m = others.reduce((s, b) => s + b.mass.m, 0);
    if (m === 0) return null;
    const middle = others.reduce<Vec3>((s, b) => addScaled(s, b.mass.x, b.mass.m / m), [0, 0, 0]);
    const drift = others.reduce<Vec3>((s, b) => addScaled(s, b.mass.v, b.mass.m / m), [0, 0, 0]);
    const d = sub(x, middle);
    const r = norm(d);
    const way = cross(normal, d); // against the clock, seen from where the normal points
    if (!(norm(way) > 1e-6)) return null;
    // The pull of all masses in one point: near several of them only a start, not a circle.
    return addScaled(drift, normalize(way), Math.sqrt(m / r));
  }

  setC(kms: number): void {
    if (Number.isFinite(kms)) this.c = Math.min(REAL_C_KMS, Math.max(MIN_C_KMS, kms));
    this.revision++;
  }

  setMerge(on: boolean): void {
    this.merge = on;
    this.revision++;
  }

  // ------------------------------------------------------------------ light
  /** Φ/c² at a point, all bodies at their present places. */
  depth(p: Vec3): number {
    return potential(p, this.masses()) / this.speedOfLight() ** 2;
  }

  /** The way of light from x along n through the field of this moment. */
  ray(x: Vec3, n: Vec3, length: number, steps: number): Vec3[] {
    return traceLight(x, n, this.masses(), this.speedOfLight(), length, steps);
  }

  /** The body behind the one with the largest ring for the eye: how far beside the line it is and how large the ring around the star in front would be, radians. */
  lens(): { front: Star; back: Star; beside: number; ring: number; disc: number } | null {
    let best: ReturnType<MassesSim['lens']> = null;
    for (const front of this.bodies) {
      const to = sub(front.mass.x, this.eye);
      const dL = norm(to);
      if (!(front.mass.m > 0) || dL <= front.mass.radius) continue;
      for (const back of this.bodies) {
        const away = sub(back.mass.x, this.eye);
        const dS = norm(away);
        const cos = dot(to, away) / (dL * dS);
        // the formula counts distances along the line of sight
        const ring = einsteinAngle(front.mass.m, this.speedOfLight(), dL, dS * cos);
        if (back === front || !(ring > 0)) continue;
        const beside = Math.atan2(norm(sub(normalize(away), scale(normalize(to), cos))), cos);
        if (!best || ring / (ring + beside) > best.ring / (best.ring + best.beside)) best = { front, back, beside, ring, disc: Math.asin(front.mass.radius / dL) };
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ checks
  private restartChecks(): void {
    const m = this.masses();
    this.start = { E: totalEnergy(m), P: totalMomentum(m), L: totalAngularMomentum(m), size: this.size() };
    this.roughness = 0;
    this.kinks = 0;
    this.measure();
  }

  /** Kinetic energy and the size of the potential one, so that a total near zero does not make the drift look large. */
  private size(): number {
    const kinetic = this.bodies.reduce((s, { mass }) => s + 0.5 * mass.m * normSq(mass.v), 0);
    return 2 * kinetic + Math.abs(totalEnergy(this.masses())) + 1e-12;
  }

  /** Energy against its value at the last change, relative to kinetic + potential energy. The method is of fourth order in the angle per step. */
  energyCheck(): { value: number; drift: number; limit: number } {
    const E = totalEnergy(this.masses());
    this.start.size = Math.max(this.start.size, this.size());
    return { value: E / GM_ONE, drift: (E - this.start.E) / this.start.size, limit: 0.2 * this.roughness ** 4 + this.kinks + 1e-11 };
  }

  /** Momentum and angular momentum: kept exactly by the method, so only rounding is left. */
  momentumCheck(): { drift: number; limit: number } {
    const m = this.masses();
    const p = m.reduce((s, q) => s + q.m * norm(q.v), 0) + 1e-12;
    const l = m.reduce((s, q) => s + q.m * norm(q.v) * norm(q.x), 0) + 1e-12;
    const drift = Math.max(norm(sub(totalMomentum(m), this.start.P)) / p, norm(sub(totalAngularMomentum(m), this.start.L)) / l);
    return { drift, limit: 1e-10 };
  }

  /** The largest Φ/c² (at the surface of a body) or v²/c²: what is left out is of the size of its square. */
  weakness(): number {
    const c2 = this.speedOfLight() ** 2;
    const masses = this.masses();
    let worst = 0;
    for (const q of masses) {
      const others = masses.filter((o) => o !== q);
      worst = Math.max(worst, -(potential(q.x, others) - (q.m > 0 ? q.m / q.radius : 0)) / c2, normSq(q.v) / c2);
    }
    return worst;
  }

  // ------------------------------------------------------------------ challenges and presets
  loadPreset(id: string): boolean {
    if (!Object.hasOwn(MASSES_SETTINGS, id)) return false;
    this.challenge = null;
    this.setUp(MASSES_SETTINGS[id]!);
    return true;
  }

  private setUp(s: MassesSetting): void {
    this.c = s.c ?? SLOW_C_KMS;
    this.merge = s.merge ?? true;
    this.stepIndex = 0;
    this.merged = 0;
    this.nextId = 1;
    this.lost = [];
    this.bodies = s.bodies.map((b) => this.make(b));
    this.restartChecks();
    this.revision++;
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    if (!Object.hasOwn(MASSES_CHALLENGES, id)) return false;
    this.setUp(MASSES_CHALLENGES[id]!);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge !== 'ring') return { met: false, text: '' };
    const l = this.lens();
    const deg = (a: number): string => `${fmt((a * 180) / Math.PI, 2)}°`;
    if (!l) return { met: false, text: 'No star is in front of another one' };
    const text = `The star behind is ${deg(l.beside)} beside the line, the ring would be ${deg(l.ring)} wide`;
    if (l.ring < RING_CLEAR * l.disc) return { met: false, text: `${text} · hidden by the star in front: go further away` };
    return { met: l.beside <= RING_WITHIN * l.ring, text };
  }

  /** Also when time stands still: here the player moves, not the stars. */
  judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  private specs(): { id: number; spec: BodySpec }[] {
    return [...this.bodies.map(({ id, spec }) => ({ id, spec })), ...this.lost].sort((a, b) => a.id - b.id);
  }

  serialize(): MassesSetup {
    return structuredClone({ v: 1, c: this.c, merge: this.merge, bodies: this.specs().map((s) => s.spec), challenge: this.challenge } as const) as MassesSetup;
  }

  /** Load a setup. Bodies with an unchanged start go on from where they are (Undo). Refuses what is not a setup and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<MassesSetup> | null;
    const bad = { ok: false, reason: 'This save is not a set of masses.' } as const;
    if (!s || typeof s !== 'object' || s.v !== 1 || !Number.isFinite(s.c) || typeof s.merge !== 'boolean' || !Array.isArray(s.bodies) || s.bodies.length > MAX_BODIES) return bad;
    const specs = s.bodies.map((b) => (isSpec(b) ? tidy(b) : null));
    if (specs.some((b) => b === null)) return bad;
    const live = [...this.bodies];
    const away = [...this.lost];
    const same = (a: BodySpec, b: BodySpec): boolean => JSON.stringify(a) === JSON.stringify(b);
    this.setC(s.c!);
    this.merge = s.merge;
    this.challenge = typeof s.challenge === 'string' && Object.hasOwn(MASSES_CHALLENGES, s.challenge) ? s.challenge : null;
    this.bodies = [];
    this.lost = [];
    // new numbers in the order of the setup, so that a save and its copy agree
    this.nextId = 1;
    for (const spec of specs as BodySpec[]) {
      const id = this.nextId++;
      const k = live.findIndex((b) => same(b.spec, spec));
      const j = away.findIndex((b) => same(b.spec, spec));
      if (k >= 0) this.bodies.push({ ...live.splice(k, 1)[0]!, id });
      else if (j >= 0) this.lost.push({ ...away.splice(j, 1)[0]!, id });
      else this.bodies.push(this.make(spec, id));
    }
    this.restartChecks();
    this.revision++;
    return { ok: true };
  }

  running(): MassesRun {
    const order = this.specs().map((s) => s.id);
    const bodies = this.bodies.map(({ spec, path, ...rest }): SavedStar => {
      void spec; // it is in the setup
      return { ...structuredClone(rest), of: order.indexOf(rest.id), path: Float64Array.from(path) };
    });
    return { stepIndex: this.stepIndex, bodies, gone: this.lost.length, start: structuredClone(this.start), roughness: this.roughness, kinks: this.kinks, merged: this.merged };
  }

  /** Continue from a saved run of the setup that is loaded. */
  resume(run: unknown): boolean {
    const r = run as Partial<MassesRun> | null;
    const specs = this.specs();
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || r.stepIndex! < 0 || !Number.isSafeInteger(r.merged) || r.merged! < 0 || !(r.roughness! >= 0) || !(r.kinks! >= 0) || !Number.isFinite(r.roughness! + r.kinks!)) return false;
    const s = r.start;
    if (!s || !Number.isFinite(s.E) || !isVec(s.P) || !isVec(s.L) || !(s.size > 0) || !Number.isFinite(s.size)) return false;
    if (!Array.isArray(r.bodies) || !r.bodies.every((b) => isSaved(b, specs.length)) || r.bodies.length + (r.gone ?? NaN) !== specs.length) return false;
    if (new Set(r.bodies.map((b) => b.of)).size !== r.bodies.length) return false;
    this.stepIndex = r.stepIndex!;
    this.merged = r.merged!;
    this.roughness = r.roughness!;
    this.kinks = r.kinks!;
    this.start = structuredClone(s);
    this.lost = specs.filter((_, k) => !r.bodies!.some((b) => b.of === k));
    this.bodies = r.bodies.map(({ of, path, id, ...rest }) => {
      void id; // numbers follow the setup
      return { ...structuredClone(rest), id: specs[of]!.id, spec: specs[of]!.spec, path: [...path] };
    });
    this.revision++;
    return true;
  }
}

const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

const isSpec = (b: unknown): b is BodySpec => {
  const s = b as Partial<BodySpec> | null;
  return !!s && typeof s === 'object' && [s.suns, s.radius, s.kelvin].every(Number.isFinite) && isVec(s.x) && isVec(s.v);
};

function isSaved(b: unknown, of: number): b is SavedStar {
  const s = b as Partial<SavedStar> | null;
  if (!s || typeof s !== 'object' || !Number.isSafeInteger(s.of) || s.of! < 0 || s.of! >= of) return false;
  const m = s.mass;
  if (!m || !isVec(m.x) || !isVec(m.v) || !Number.isFinite(m.m) || m.m < 0 || !(m.radius > 0) || !Number.isFinite(m.radius)) return false;
  return Number.isFinite(s.kelvin) && Number.isFinite(s.tau) && s.path instanceof Float64Array && s.path.length % 3 === 0 && s.path.length <= 3 * PATH_POINTS && s.path.every(Number.isFinite);
}

/** Inside the limits; null if it is not a body. */
function tidy(b: BodySpec): BodySpec | null {
  if (!isSpec(b)) return null;
  const inside = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
  const shorten = (v: Vec3, max: number): Vec3 => (norm(v) > max ? scale(v, max / norm(v)) : [...v]);
  return {
    suns: inside(b.suns, MIN_SUNS, MAX_SUNS), radius: inside(b.radius, MIN_RADIUS, MAX_RADIUS), kelvin: b.kelvin <= 0 ? 0 : inside(b.kelvin, 1500, 30000),
    x: shorten(b.x, 2 * FIELD), v: shorten(b.v, MAX_SPEED_KMS / KMS),
  };
}
