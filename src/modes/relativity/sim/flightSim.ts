import { fmt } from '../../../physics/core/format';
import type { Region } from '../../../physics/core/region';
import { addScaled, dot, norm, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { addVelocities, betaOf, boost, celerity, doppler, gammaOf, measuredAt, retardedTime, seenAt, simultaneousFrame, type SpacetimeEvent } from '../../../physics/relativity/lorentz';
import { thrustStep, type Pilot } from '../../../physics/relativity/pilot';
import {
  COURSES, FLIGHT_CHALLENGES, FLIGHT_DT, HOME_RANGE, HOME_SPEED, MAX_BETA, MAX_C, MAX_GAMMA, MAX_THRUST, MIN_C, SAME, SAME_MOMENT, SLOW_C, TWIN_GAIN, type Body, type Course, type Flash,
} from './flightModel';

/** Local unit: metre. The course has no end; the size only says how far it can be seen. */
export const FLIGHT_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 300, worldPerUnit: 1 };

export const TRAIL_EVERY = 12;
export const TRAIL_POINTS = 1500;

export type ActionResult = { ok: true } | { ok: false; reason: string };

export interface FlightSetup {
  v: 1;
  course: string;
  c: number;
  thrust: number;
  flashes: [Flash, Flash] | null;
  challenge: string | null;
}

export interface FlightRun {
  stepIndex: number;
  x: Vec3;
  u: Vec3;
  t: number;
  tau: number;
  /** Celerity the autopilot heads for. */
  target: Vec3 | null;
  /** Zero of the flashes' times and of the spacetime diagram. */
  epoch: Flash;
  trail: Float64Array;
  /** Own time added up as ∫ dt/γ, and the engine's work, both by the trapezoid rule. */
  clock: number;
  work: number;
  effort: number;
  gammaStart: number;
  tauStart: number;
  /** Largest thrust·Δτ/c so far. */
  roughness: number;
  jumped: boolean;
  turned: boolean;
}

/** Someone with an engine on a course where light is slow. The world is at rest in the home frame; nothing here knows how it is drawn. */
export class FlightSim {
  c = SLOW_C;
  /** Proper acceleration of the engine, m/s²: what the pilot feels. */
  thrust = 6;
  courseId = 'warp';
  flashes: [Flash, Flash] | null = null;
  challenge: string | null = null;
  readonly passed = new Set<string>();
  /** x in metres, u = γβ, t and tau in seconds. */
  readonly pilot: Pilot = { x: [0, 0, 0], u: [0, 0, 0], t: 0, tau: 0 };
  /** Direction the engine pushes in, on the pilot's axes; zero: off. Input, not saved. */
  steer: Vec3 = [0, 0, 0];
  target: Vec3 | null = null;
  /** The engine was cut in the last step because of MAX_GAMMA. */
  limited = false;
  epoch: Flash = { t: 0, x: 0 };
  stepIndex = 0;
  /** The pilot's worldline along the course: t, x, the newest last. */
  trail: number[] = [];
  /** Counts every change except the passing of time. */
  revision = 0;
  private clock = 0;
  private work = 0;
  private effort = 0;
  private gammaStart = 1;
  private tauStart = 0;
  private roughness = 0;
  private jumped = false;
  /** Motions (γβ) that a slow light has cut, with the speed before, m/s. Not saved: it only helps while the slider is moved. */
  private cut: { u: Vec3; v: Vec3 }[] = [];
  private turned = false;

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('warp');
  }

  get course(): Course {
    return COURSES[this.courseId]!;
  }

  // ------------------------------------------------------------------ state
  /** The pilot's own time. */
  time(): number {
    return this.pilot.tau;
  }

  beta(): Vec3 {
    return betaOf(this.pilot.u);
  }

  gamma(): number {
    return Math.hypot(1, ...this.pilot.u);
  }

  /** Speed in the home frame, m/s. */
  speed(): number {
    return this.c * norm(this.beta());
  }

  // ------------------------------------------------------------------ time
  step(): void {
    const { pilot, c } = this;
    let a = this.push();
    const before = { gamma: this.gamma(), power: dot(a, pilot.u), t: pilot.t };
    // lengths in light-seconds for the solver
    const start = (): Pilot => ({ ...pilot, x: scale(pilot.x, 1 / c), u: [...pilot.u] });
    let p = start();
    thrustStep(p, a, FLIGHT_DT);
    const after = Math.hypot(1, ...p.u);
    this.limited = after > MAX_GAMMA && after > before.gamma;
    if (this.limited) {
      a = [0, 0, 0];
      before.power = 0;
      thrustStep((p = start()), a, FLIGHT_DT);
    }
    pilot.x = scale(p.x, c);
    pilot.u = p.u;
    pilot.t = p.t;
    pilot.tau = p.tau;
    if (this.target && norm(sub(this.target, pilot.u)) < 1e-9 * this.gamma()) {
      pilot.u = [...this.target];
      this.target = null;
    }
    this.stepIndex++;
    this.clock += 0.5 * (pilot.t - before.t) * (1 / before.gamma + 1 / this.gamma());
    // dγ/dτ = a·u on the axes of the start of the step, where the thrust is constant: γ(τ) = γ₀·cosh(aτ) + (a·u₀)/a·sinh(aτ), so this is its slope at the end
    const s = norm(a) * FLIGHT_DT;
    const w = 0.5 * FLIGHT_DT * (before.power + before.power * Math.cosh(s) + before.gamma * norm(a) * Math.sinh(s));
    this.work += w;
    this.effort += Math.abs(w);
    this.roughness = Math.max(this.roughness, s);
    if (this.stepIndex % TRAIL_EVERY === 0) this.mark();
    if (this.course.beacon !== null && pilot.x[0] >= this.course.beacon) this.turned = true;
    this.judge();
  }

  /** Thrust of the coming step in units of c per second: by hand, or towards the autopilot's speed and no further. */
  private push(): Vec3 {
    const full = this.thrust / this.c;
    const s = norm(this.steer);
    if (s > 0) {
      this.target = null;
      return scale(this.steer, full / Math.max(1, s));
    }
    if (!this.target) return [0, 0, 0];
    const w = addVelocities(scale(this.beta(), -1), betaOf(this.target)); // the wanted velocity as the pilot sees it
    const size = norm(w);
    if (size === 0) return [0, 0, 0];
    return scale(w, Math.min(full, Math.atanh(size) / FLIGHT_DT) / size);
  }

  private mark(): void {
    this.trail.push(this.pilot.t, this.pilot.x[0]);
    if (this.trail.length > 2 * TRAIL_POINTS) this.trail.splice(0, this.trail.length - 2 * TRAIL_POINTS);
  }

  /** Back to the start of the course. */
  reset(): void {
    const { start } = this.course;
    this.stepIndex = 0;
    Object.assign(this.pilot, { x: [start.x, start.y, 0], u: celerity([start.beta, 0, 0]), t: 0, tau: 0 });
    this.target = start.cruise === null ? null : celerity([start.cruise, 0, 0]);
    this.epoch = { t: 0, x: start.x };
    this.trail = [];
    this.jumped = false;
    this.turned = false;
    this.mark();
    this.restartChecks();
    this.revision++;
  }

  private restartChecks(): void {
    this.clock = 0;
    this.work = 0;
    this.effort = 0;
    this.roughness = 0;
    this.gammaStart = this.gamma();
    this.tauStart = this.pilot.tau;
  }

  // ------------------------------------------------------------------ what the player does
  /** Another speed of light. The speed in m/s stays, if it is still below c; if not, it comes back once light is fast enough again. */
  setC(c: number): void {
    if (!Number.isFinite(c)) return;
    const next = Math.min(MAX_C, Math.max(MIN_C, c));
    if (next === this.c) return;
    const cut: typeof this.cut = [];
    const keep = (u: Vec3): Vec3 => {
      const v = this.cut.find((s) => s.u.every((x, i) => x === u[i]))?.v ?? scale(betaOf(u), this.c);
      const size = norm(v) / next;
      const now = celerity(scale(v, (size > MAX_BETA ? MAX_BETA / size : 1) / next));
      if (size > MAX_BETA) cut.push({ u: now, v });
      return now;
    };
    this.pilot.u = keep(this.pilot.u);
    if (this.target) this.target = keep(this.target);
    this.cut = cut;
    this.c = next;
    this.jumped = true;
    this.changed();
  }

  setThrust(a: number): void {
    if (!Number.isFinite(a)) return;
    this.thrust = Math.min(MAX_THRUST, Math.max(0, a));
    this.revision++;
  }

  /** At once another speed along the present direction (along the course from rest). Negative: backwards. A change of frame, not a flight. */
  jump(beta: number): void {
    if (!Number.isFinite(beta)) return;
    const b = Math.min(MAX_BETA, Math.max(-MAX_BETA, beta));
    this.pilot.u = celerity(scale(this.heading(), b));
    this.target = null;
    this.jumped = true;
    this.changed();
  }

  /** Unit vector of the present motion, never pointing backwards along the course. */
  heading(): Vec3 {
    const { u } = this.pilot;
    const s = norm(u);
    if (s < 1e-9) return [1, 0, 0];
    return scale(u, (u[0] < 0 ? -1 : 1) / s);
  }

  /** Speed along `heading`, in units of c. */
  along(): number {
    return dot(this.beta(), this.heading());
  }

  /** The engine takes the pilot to this speed along the course and then stops; 0 brakes to rest. */
  cruise(beta: number): void {
    if (!Number.isFinite(beta)) return;
    this.target = celerity([Math.min(MAX_BETA, Math.max(-MAX_BETA, beta)), 0, 0]);
    this.revision++;
  }

  /** Both lamps flash again, counted from now and from where the pilot is along the course: the lamps stand there from now on. */
  flashAgain(): ActionResult {
    if (!this.flashes) return { ok: false, reason: 'There are no flashes on this course.' };
    this.epoch = { t: this.pilot.t, x: this.pilot.x[0] };
    this.trail = [];
    this.mark();
    this.revision++;
    return { ok: true };
  }

  setFlash(i: 0 | 1, f: Flash): ActionResult {
    if (!this.flashes) return { ok: false, reason: 'There are no flashes on this course.' };
    if (this.challenge) return { ok: false, reason: 'In this challenge the flashes stay as they are. Change your speed.' };
    if (!Number.isFinite(f.t) || !Number.isFinite(f.x)) return { ok: false, reason: 'That is not an event.' };
    this.flashes[i] = { t: Math.min(20, Math.max(-20, f.t)), x: Math.min(200, Math.max(-200, f.x)) };
    this.revision++;
    return { ok: true };
  }

  loadPreset(id: string): boolean {
    if (!Object.hasOwn(COURSES, id)) return false;
    const course = COURSES[id]!;
    this.challenge = null;
    this.setUp(id, SLOW_C, course.thrust, course.flashes);
    return true;
  }

  private setUp(course: string, c: number, thrust: number, flashes: [Flash, Flash] | null): void {
    this.courseId = course;
    this.c = c;
    this.thrust = thrust;
    this.flashes = flashes && [{ ...flashes[0] }, { ...flashes[1] }];
    this.reset();
  }

  private changed(): void {
    this.restartChecks();
    this.revision++;
  }

  // ------------------------------------------------------------------ what the pilot sees and measures
  /** Where a body of the course is at home time t, metres. */
  bodyAt(b: Body, t = this.pilot.t): Vec3 {
    if (b.lamp !== undefined && this.flashes) return [this.epoch.x + this.flashes[b.lamp].x, b.x[1], b.x[2]];
    if (b.beta === 0) return b.x;
    const { loop } = this.course;
    const x = b.x[0] + b.beta * this.c * t;
    return [loop > 0 ? x - loop * Math.round(x / loop) : x, b.x[1], b.x[2]];
  }

  /** Where the pilot sees a point of the home frame that moves with velocity w (units of c): place in the pilot's frame (metres from the eye) and D, received over sent frequency.
   *  `beta`: another velocity of the pilot's, for a picture with a different warp. */
  seen(p: Vec3, w: Vec3 = [0, 0, 0], beta = this.beta()): { at: Vec3; D: number } {
    const x = scale(sub(p, this.pilot.x), 1 / this.c);
    const e = addScaled(x, w, retardedTime(x, w));
    const d = norm(e);
    const n: Vec3 = d > 0 ? scale(e, 1 / d) : [1, 0, 0];
    return { at: scale(seenAt(e, beta), this.c), D: doppler(n, beta) / (gammaOf(w) * (1 + dot(w, n))) };
  }

  /** Where the pilot measures a point at rest in the home frame at this moment of the pilot's time, metres from the eye. */
  measured(p: Vec3, beta = this.beta()): Vec3 {
    return measuredAt(sub(p, this.pilot.x), beta);
  }

  /** The two flashes as events (t in seconds, x in light-seconds) in the home frame or that of the pilot, from the epoch. */
  flashEvents(frame: 'home' | 'pilot'): [SpacetimeEvent, SpacetimeEvent] | null {
    if (!this.flashes) return null;
    const e = this.flashes.map((f): SpacetimeEvent => [f.t, f.x / this.c, 0, 0]);
    return (frame === 'home' ? e : e.map((q) => boost(q, this.beta()))) as [SpacetimeEvent, SpacetimeEvent];
  }

  /** Time from flash A to flash B for the pilot, seconds. */
  flashGap(): number | null {
    const e = this.flashEvents('pilot');
    return e && e[1][0] - e[0][0];
  }

  /** How long ago (home time) the light that arrives now from flash i's lamp was sent, relative to its flash; negative: before the flash. */
  sinceFlash(i: 0 | 1, lamp: Vec3): number | null {
    const f = this.flashes?.[i];
    if (!f) return null;
    return this.pilot.t - norm(sub(lamp, this.pilot.x)) / this.c - (this.epoch.t + f.t);
  }

  // ------------------------------------------------------------------ checks
  /** Own time against ∫ dt/γ, relative. The trapezoid rule is off by at most (aΔτ/c)²/6 of it. */
  clockCheck(): { drift: number; limit: number } {
    const own = this.pilot.tau - this.tauStart;
    return { drift: own > 0 ? (this.clock - own) / own : 0, limit: this.roughness ** 2 / 6 + 1e-9 };
  }

  /** Energy γ against the work of the engine, relative. The trapezoid rule is off by at most (aΔτ/c)²/12 of the work done. */
  energyCheck(): { drift: number; limit: number } {
    const g = this.gamma();
    return { drift: (g - this.gammaStart - this.work) / g, limit: ((this.roughness ** 2 / 12) * this.effort) / g + 1e-9 };
  }

  /** How much more the clock at home shows than the pilot's. */
  ahead(): number {
    return this.pilot.t - this.pilot.tau;
  }

  // ------------------------------------------------------------------ challenges
  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    if (!Object.hasOwn(FLIGHT_CHALLENGES, id)) return false;
    const q = FLIGHT_CHALLENGES[id]!;
    this.setUp(q.course, q.c, q.thrust, q.flashes ?? COURSES[q.course]!.flashes);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    const s = (x: number): string => `${fmt(x, 3)} s`;
    if (this.challenge === 'twin') {
      const gain = this.ahead();
      const text = `You ${s(this.pilot.tau)} · twin ${s(this.pilot.t)} · younger by ${s(gain)} of ${TWIN_GAIN} s`;
      if (this.c !== SLOW_C) return { met: false, text: `${text} · light must be at ${SLOW_C} m/s` };
      if (this.jumped) return { met: false, text: `${text} · speed or light was changed by hand: press R` };
      if (!this.turned) return { met: false, text: `${text} · ${fmt(COURSES.twins!.beacon! - this.pilot.x[0], 3)} m to the blue gate` };
      const home = Math.abs(this.pilot.x[0]) <= HOME_RANGE;
      if (!home) return { met: false, text: `${text} · ${fmt(Math.abs(this.pilot.x[0]), 3)} m from home` };
      if (norm(this.beta()) > HOME_SPEED) return { met: false, text: `${text} · home: now stop (X)` };
      return { met: gain >= TWIN_GAIN, text: `${text} · home${gain >= TWIN_GAIN ? '' : ': fly faster, press R'}` };
    }
    if (this.challenge === 'sameMoment') {
      const gap = this.flashGap()!;
      const text = Math.abs(gap) < SAME ? 'For you both flash at the same moment' : `For you B flashes ${s(Math.abs(gap))} ${gap >= 0 ? 'after' : 'before'} A`;
      if (this.engineOn()) return { met: false, text: `${text} · engine on` };
      return { met: Math.abs(gap) <= SAME_MOMENT, text };
    }
    return { met: false, text: '' };
  }

  /** Speed (units of c, along the course) at which the flashes happen at the same moment; null if no frame does that. */
  sameMomentBeta(): number | null {
    const e = this.flashEvents('home');
    return e && (simultaneousFrame(e[0], e[1])?.[0] ?? null);
  }

  engineOn(): boolean {
    return this.target !== null || norm(this.steer) > 0;
  }

  private judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): FlightSetup {
    return structuredClone({ v: 1, course: this.courseId, c: this.c, thrust: this.thrust, flashes: this.flashes, challenge: this.challenge } as const) as FlightSetup;
  }

  /** Load a setup. On the same course the flight goes on and only the settings change; on another one it starts anew. Refuses what is not a setup and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<FlightSetup> | null;
    const bad = { ok: false, reason: 'This save is not a flight.' } as const;
    if (!s || typeof s !== 'object' || s.v !== 1 || typeof s.course !== 'string' || !Object.hasOwn(COURSES, s.course)) return bad;
    if (!Number.isFinite(s.c) || !Number.isFinite(s.thrust)) return bad;
    const isFlash = (f: unknown): f is Flash => typeof f === 'object' && f !== null && Number.isFinite((f as Flash).t) && Number.isFinite((f as Flash).x);
    if (s.flashes !== null && !(Array.isArray(s.flashes) && s.flashes.length === 2 && s.flashes.every(isFlash))) return bad;
    if ((s.flashes === null) !== (COURSES[s.course]!.flashes === null)) return bad;
    const other = s.course !== this.courseId;
    const id = s.challenge;
    const goal = typeof id === 'string' && Object.hasOwn(FLIGHT_CHALLENGES, id) && FLIGHT_CHALLENGES[id]!.course === s.course ? FLIGHT_CHALLENGES[id]! : null;
    const flashes = goal?.flashes ?? s.flashes; // a challenge keeps its own
    this.courseId = s.course;
    this.flashes = flashes && [{ ...flashes[0] }, { ...flashes[1] }];
    this.setC(s.c!);
    this.setThrust(s.thrust!);
    this.challenge = goal ? id! : null;
    if (other) this.reset();
    this.revision++;
    return { ok: true };
  }

  running(): FlightRun {
    const { stepIndex, target, epoch, clock, work, effort, gammaStart, tauStart, roughness, jumped, turned } = this;
    return { ...structuredClone({ stepIndex, ...this.pilot, target, epoch }), trail: Float64Array.from(this.trail), clock, work, effort, gammaStart, tauStart, roughness, jumped, turned };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<FlightRun> | null;
    const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || r.stepIndex! < 0 || !vec(r.x) || !vec(r.u)) return false;
    if (r.target !== null && !vec(r.target)) return false;
    if ([r.u, r.target ?? r.u].some((u) => Math.hypot(1, ...u) > MAX_GAMMA * (1 + 1e-9))) return false;
    if (typeof r.jumped !== 'boolean' || typeof r.turned !== 'boolean') return false;
    if (![r.t, r.tau, r.clock, r.work, r.effort, r.gammaStart, r.tauStart, r.roughness, r.epoch?.t, r.epoch?.x].every(Number.isFinite)) return false;
    if (!(r.trail instanceof Float64Array) || r.trail.length % 2 !== 0 || r.trail.length > 2 * TRAIL_POINTS || !r.trail.every(Number.isFinite)) return false;
    this.stepIndex = r.stepIndex!;
    Object.assign(this.pilot, { x: [...r.x], u: [...r.u], t: r.t, tau: r.tau });
    this.target = r.target && [...r.target];
    this.epoch = { t: r.epoch!.t, x: r.epoch!.x };
    this.trail = [...r.trail];
    this.clock = r.clock!;
    this.work = r.work!;
    this.effort = r.effort!;
    this.gammaStart = r.gammaStart!;
    this.tauStart = r.tauStart!;
    this.roughness = r.roughness!;
    this.jumped = r.jumped;
    this.turned = r.turned;
    this.revision++;
    return true;
  }
}
