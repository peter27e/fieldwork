import type { Region } from '../../../physics/core/region';
import { toLocal } from '../../../physics/core/region';
import { add, addScaled, cross, dot, norm, perpendicular, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { identity3, type Mat3 } from '../../../physics/matrices/mat3';
import { kinetic, makeTop, massOf, omega, potential, shiftInertia, stepTop, toBody, toSpace, type MassProps, type Quat, type Top, type TopState } from '../../../physics/tensors/rigidBody';
import { inAxes, principal, type Principal, type Sym3 } from '../../../physics/tensors/symmetric';
import {
  ALIKE, BODY_CHALLENGES, BODY_DT, BODY_PRESETS, cubeMass, EDGE, FLIP_COUNT, FLIP_OFF, FLIP_SPEED, LEAD_BAR, MAX_CUBES, MAX_GRAVITY, MAX_OMEGA, MAX_PUSH, MAX_SPEED, MAX_TORQUE, MOTOR_SPEED, SPAN, STUFF,
  type BodyExperiment, type Brick, type Throw,
} from './bodyModel';
import { aimAxis, axisOf, clamp, entry, isCount, isNumber, isVec, no, OK, readAxes, unit, type ActionResult } from './common';

/** Local unit: the edge of a cube, 10 cm. The origin is the centre of mass of a floating body, or the point that is held. */
export const BODY_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 8, worldPerUnit: 1.1 };

/** Points of the path kept for the picture: one per TRAIL_EVERY steps. */
export const TRAIL_POINTS = 1200;
export const TRAIL_EVERY = 10;

export interface BodySetup extends BodyExperiment {
  v: 1;
  challenge: string | null;
}

export interface BodyRun {
  stepIndex: number;
  L: Vec3;
  q: Quat;
  /** Angular momentum in space and energy when something last acted from outside, and the step of it. */
  ref: { L: Vec3; energy: number; step: number };
  steps: number;
  poked: boolean;
  /** Counted from the start of time; negative before it. */
  flips: number;
  side: 1 | -1;
  /** The motor works between these steps; null: no end. */
  motor: [number | null, number | null];
  trail: Float64Array;
}

const key = (v: Vec3): string => v.join(' ');
const DEG = Math.PI / 180;
const FACES: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** A rigid body built of cubes that turns freely or on a pivot under gravity. No view. */
export class BodySim {
  bricks: Brick[] = [];
  pivot: Vec3 | null = null;
  gravity = 9.81;
  torque = 0;
  start: Throw = { axis: 'middle', own: [0, 1, 0], speed: 5, off: 1, lean: 0 };
  private axes: Mat3 = identity3();
  axesOn: 'body' | 'space' = 'body';
  challenge: string | null = null;
  readonly passed = new Set<string>();

  stepIndex = 0;
  state: TopState = { L: [0, 0, 0], q: [1, 0, 0, 0] };
  /** Mass, centre of mass and inertia about it; lengths in metres, the body's grid as axes. */
  props!: MassProps;
  top!: Top;
  /** Times the body has turned over since the throw. */
  flips = 0;
  /** Where the spin axis of the throw points in space (3 numbers) and L in the body (3 numbers), the newest last. */
  trail: number[] = [];
  /** Counts every change except the passing of time. */
  revision = 0;
  private side: 1 | -1 = 1;
  private poked = false;
  private steps = 0;
  /** Beyond these steps the motor has switched itself off, forwards and backwards in time, so that a run backwards undoes it. */
  private motor: [number, number] = [-Infinity, Infinity];
  private ref = { L: [0, 0, 0] as Vec3, energy: 0, step: 0 };

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('wingnut');
  }

  // ------------------------------------------------------------------ the body
  private measure(): void {
    this.props = massOf(this.bricks.map((b) => ({ at: scale(b.at, EDGE), edge: EDGE, mass: cubeMass(b.stuff) })));
    const { mass, com, I } = this.props;
    if (!this.pivot) {
      this.top = makeTop(I);
      return;
    }
    const arm = sub(com, scale(this.pivot, EDGE));
    this.top = makeTop(shiftInertia(I, mass, arm), scale(arm, mass * this.gravity));
  }

  /** The point that stays where it is, in grid units of the body. */
  held(): Vec3 {
    return this.pivot ?? scale(this.props.com, 1 / EDGE);
  }

  /** Where a point of the body (grid units) is now, in the local unit. */
  place(p: Vec3): Vec3 {
    return toSpace(this.state.q, sub(p, this.held()));
  }

  /** The point of the body (grid units) that is at p now. */
  bodyPoint(p: Vec3): Vec3 {
    return add(toBody(this.state.q, p), this.held());
  }

  /** Main moments and axes about the centre of mass, also for a body that is held. */
  floating(): Principal {
    return this.pivot ? principal(this.props.I) : this.top.principal;
  }

  brickAt(at: Vec3): Brick | undefined {
    const k = key(at);
    return this.bricks.find((b) => key(b.at) === k);
  }

  /** The body changes: at the start it is thrown as before; while it turns, the angular momentum in space stays. Null, and nothing changed, if it would spin too fast. */
  private rebuilt(bricks: Brick[]): ActionResult | null {
    const { bricks: old, props, top, state } = this;
    const L = toSpace(state.q, state.L);
    this.bricks = bricks;
    this.measure();
    if (this.stepIndex === 0) {
      this.reset();
      return OK;
    }
    this.state = { L: toBody(state.q, L), q: state.q };
    if (this.fast()) {
      Object.assign(this, { bricks: old, props, top, state });
      return null;
    }
    this.poked = true;
    this.acted();
    return OK;
  }

  private fast(): boolean {
    return norm(omega(this.state, this.top)) > MAX_OMEGA;
  }

  add(at: Vec3, stuff: string): ActionResult {
    if (!entry(STUFF, stuff) || !isVec(at) || !at.every(Number.isInteger)) return no('That is not a cube.');
    if (at.some((x) => Math.abs(x) > SPAN)) return no('The body cannot reach further than this.');
    if (this.brickAt(at)) return no('There is a cube already.');
    if (this.bricks.length >= MAX_CUBES) return no(`${MAX_CUBES} cubes are the limit.`);
    if (!FACES.some((f) => this.brickAt(add(at, f)))) return no('A cube has to sit on another one.');
    return this.rebuilt([...this.bricks, { at: [...at], stuff }]) ?? no('It would spin too fast.');
  }

  remove(at: Vec3): ActionResult {
    const rest = this.bricks.filter((b) => key(b.at) !== key(at));
    if (rest.length === this.bricks.length) return no('There is no cube.');
    if (rest.length === 0) return no('The last cube stays.');
    if (!inOnePiece(rest)) return no('The body would fall apart.');
    if (this.pivot && !touches(rest, this.pivot)) return no('The body hangs on this cube.');
    return this.rebuilt(rest) ?? no('What is left would spin too fast.');
  }

  setStuff(at: Vec3, stuff: string): ActionResult {
    const b = this.brickAt(at);
    if (!b) return no('There is no cube.');
    if (!entry(STUFF, stuff)) return no('This material does not exist.');
    if (b.stuff === stuff) return OK;
    return this.rebuilt(this.bricks.map((x) => (x === b ? { at: x.at, stuff } : x))) ?? no('It would spin too fast.');
  }

  /** Hold the body at a point (grid units) on it, or let it float. It starts again. */
  setPivot(p: Vec3 | null): ActionResult {
    if (p && (!isVec(p) || !touches(this.bricks, p))) return no('The body can only be held at a point on it.');
    this.pivot = p ? [...p] : null;
    this.measure();
    this.reset();
    return OK;
  }

  setGravity(g: number): void {
    if (!isNumber(g)) return;
    this.gravity = clamp(g, 0, MAX_GRAVITY);
    this.measure();
    if (this.pivot) this.poked ||= this.stepIndex !== 0;
    this.acted();
  }

  setTorque(t: number): void {
    if (!isNumber(t)) return;
    this.torque = clamp(t, -MAX_TORQUE, MAX_TORQUE);
    this.motor = [-Infinity, Infinity];
    this.poked ||= this.stepIndex !== 0;
    this.acted();
  }

  /** The motor has switched itself off by now. */
  motorOff(): boolean {
    return this.torque !== 0 && (this.stepIndex >= this.motor[1] || this.stepIndex <= this.motor[0]);
  }

  /** Steps from `a` to `b` during which the motor worked. */
  private driven(a: number, b: number): number {
    return clamp(b, ...this.motor) - clamp(a, ...this.motor);
  }

  // ------------------------------------------------------------------ time
  time(): number {
    return this.stepIndex * BODY_DT;
  }

  /** One step forwards or back. A step back undoes a step up to rounding. */
  step(direction: 1 | -1): void {
    const works = this.torque !== 0 && this.driven(this.stepIndex, this.stepIndex + direction) !== 0;
    const before = works ? norm(omega(this.state, this.top)) : 0;
    stepTop(this.state, this.top, direction * BODY_DT, works ? [0, this.torque, 0] : undefined);
    this.stepIndex += direction;
    const now = works ? norm(omega(this.state, this.top)) : 0;
    if (now > MOTOR_SPEED && now > before) this.motor[direction === 1 ? 1 : 0] = this.stepIndex;
    this.steps++;
    if (this.stepIndex % TRAIL_EVERY === 0) this.mark();
    this.watch(direction);
  }

  private mark(): void {
    this.trail.push(...toSpace(this.state.q, this.axis()), ...this.state.L);
    if (this.trail.length > 6 * TRAIL_POINTS) this.trail.splice(0, this.trail.length - 6 * TRAIL_POINTS);
  }

  /** Counts how often the body turns over: the spin, seen from the body, goes from one end of the thrown axis to the other. */
  private watch(direction: 1 | -1): void {
    const w = omega(this.state, this.top);
    const along = dot(w, this.axis()) / norm(w);
    if (this.side * along < -0.7) {
      this.side = -this.side as 1 | -1;
      this.flips += direction;
    }
    this.judge();
  }

  /** The axis of the throw, a unit vector in the body. */
  axis(t: Throw = this.start): Vec3 {
    const i = { small: 2, middle: 1, large: 0, own: -1 }[t.axis];
    return i < 0 ? t.own : axisOf(this.top.principal.axes, i);
  }

  /** Angular velocity of the throw, rad/s, in the body. */
  startOmega(t: Throw = this.start): Vec3 {
    const e = this.axis(t);
    // beside a main axis: towards the next one, so that what follows does not depend on the body's grid
    const next = { small: 1, middle: 0, large: 1, own: -1 }[t.axis];
    const side = next < 0 ? perpendicular(e) : axisOf(this.top.principal.axes, next);
    return addScaled(scale(e, t.speed * Math.cos(t.off * DEG)), side, t.speed * Math.sin(t.off * DEG));
  }

  /** The same throw again from t = 0. */
  reset(): void {
    const w = this.startOmega();
    const a = 0.5 * this.start.lean * DEG;
    // leaning over: turned about z, towards +x
    this.state = { L: momentum(this.top, w), q: [Math.cos(a), 0, 0, -Math.sin(a)] };
    this.stepIndex = 0;
    this.steps = 0;
    this.motor = [-Infinity, Infinity];
    this.flips = 0;
    this.side = 1;
    this.poked = false;
    this.trail = [];
    this.mark();
    this.acted();
  }

  /** Something acted from outside: the conserved quantities count from here. */
  private acted(): void {
    this.ref = { L: this.L(), energy: this.energy(), step: this.stepIndex };
    this.revision++;
  }

  // ------------------------------------------------------------------ throwing and poking
  setThrow(t: Partial<Throw>): ActionResult {
    const next = tidyThrow({ ...this.start, ...t });
    if (!next) return no('A throw needs a direction, a speed and two angles.');
    this.start = next;
    this.reset();
    return OK;
  }

  /** Throw with this angular velocity, in space, from the leaning start. */
  throwWith(w: Vec3): ActionResult {
    const speed = norm(w);
    if (!Number.isFinite(speed)) return no('That is not a rotation.');
    const a = 0.5 * this.start.lean * DEG;
    const own = speed > 1e-6 ? toBody([Math.cos(a), 0, 0, -Math.sin(a)], scale(w, 1 / speed)) : this.start.own;
    return this.setThrow({ axis: 'own', own, speed, off: 0 });
  }

  /** A short push of `strength` N·s at the point p of the body (grid units), along the direction `dir` in the body's axes. */
  poke(p: Vec3, dir: Vec3, strength: number): ActionResult {
    const u = unit(dir);
    if (!u || !isVec(p) || !isNumber(strength)) return no('A push needs a place, a direction and a strength.');
    const arm = scale(sub(p, this.held()), EDGE);
    const before = this.state.L;
    this.state.L = addScaled(before, cross(arm, u), clamp(strength, 0, MAX_PUSH));
    if (this.fast()) {
      this.state.L = before;
      return no('It would spin too fast.');
    }
    this.poked = true;
    this.acted();
    return OK;
  }

  // ------------------------------------------------------------------ the player's axes
  myAxes(): Mat3 {
    return this.axes;
  }

  setMyAxes(R: Mat3): void {
    if (!readAxes(R)) return;
    this.axes = [...R];
    this.revision++;
  }

  aimAxis(i: number, to: Vec3): void {
    this.setMyAxes(aimAxis(this.axes, i, to));
  }

  /** Let the axes turn with the body or stay in space; they do not jump. */
  setAxesOn(on: 'body' | 'space'): void {
    if (on === this.axesOn) return;
    const { q } = this.state;
    this.axes = [0, 1, 2].flatMap((i) => (on === 'body' ? toBody(q, axisOf(this.axes, i)) : toSpace(q, axisOf(this.axes, i)))) as Mat3;
    this.axesOn = on;
    this.revision++;
  }

  /** The player's axes as directions in the body now. */
  axesInBody(): Mat3 {
    if (this.axesOn === 'body') return this.axes;
    return [0, 1, 2].flatMap((i) => toBody(this.state.q, axisOf(this.axes, i))) as Mat3;
  }

  /** The inertia tensor about the held point, in the player's axes, kg·m². */
  components(): Sym3 {
    return inAxes(this.top.I, this.axesInBody());
  }

  // ------------------------------------------------------------------ what follows from the state
  /** Angular velocity in space, rad/s. */
  omega(): Vec3 {
    return toSpace(this.state.q, omega(this.state, this.top));
  }

  /** Angular momentum in space, kg·m²/s. */
  L(): Vec3 {
    return toSpace(this.state.q, this.state.L);
  }

  kinetic(): number {
    return kinetic(this.state, this.top);
  }

  energy(): number {
    return this.kinetic() + potential(this.state, this.top);
  }

  /** Size of the energies that are exchanged, J: the measure for the drift. */
  private energyScale(): number {
    return Math.max(this.kinetic(), norm(this.top.weight), 1e-9);
  }

  /** Change of the energy since something last acted from outside, relative to the energies involved; null with a motor, which works on it. */
  energyDrift(): number | null {
    return this.torque !== 0 ? null : (this.energy() - this.ref.energy) / this.energyScale();
  }

  /** The weight turns L, but never its part along the vertical; without a weight L stays altogether. The motor adds τ·t. Relative to |L|. */
  momentumDrift(): number {
    const L = this.L();
    const want = addScaled(this.ref.L, [0, 1, 0], this.torque * BODY_DT * this.driven(this.ref.step, this.stepIndex));
    const off = this.weighs() ? Math.abs(L[1] - want[1]) : norm(sub(L, want));
    return off / Math.max(norm(L), norm(want), 1e-9);
  }

  /** The weight of the body has a lever. */
  weighs(): boolean {
    return this.top.weight.some((x) => x !== 0);
  }

  /** Rounding of the steps so far: each turns L about twenty times. It adds up in the worst case. */
  roundingLimit(): number {
    return Math.max(1e-10, 64 * Number.EPSILON * this.steps);
  }

  // ------------------------------------------------------------------ queries for a host
  /** Velocity in m/s of the point of the body that is at a point of the world, or null if the body is not there. */
  velocityAtWorld(p: Vec3): Vec3 | null {
    const x = toLocal(this.region, p);
    if (!touches(this.bricks, this.bodyPoint(x))) return null;
    return cross(this.omega(), scale(x, EDGE));
  }

  // ------------------------------------------------------------------ setups and challenges
  loadPreset(id: string): boolean {
    const p = entry(BODY_PRESETS, id);
    if (!p) return false;
    this.challenge = null;
    this.setUp(p);
    return true;
  }

  private setUp(p: BodyExperiment): void {
    this.bricks = p.bricks.map((b) => ({ at: [...b.at], stuff: b.stuff }));
    this.pivot = p.pivot && [...p.pivot];
    this.gravity = p.gravity;
    this.torque = p.torque;
    this.start = { ...p.start, own: [...p.start.own] };
    this.axes = [...p.axes];
    this.axesOn = p.axesOn;
    this.measure();
    this.reset();
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = entry(BODY_CHALLENGES, id);
    if (!c) return false;
    this.setUp(c);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge === 'flip') {
      const n = Math.max(0, this.flips);
      const text = `Turned over ${n === 1 ? 'once' : `${n} times`}, ${FLIP_COUNT} are needed`;
      if (this.pivot) return { met: false, text: `${text} · it has to float` };
      if (this.torque !== 0) return { met: false, text: `${text} · without the motor` };
      if (this.start.axis === 'own') return { met: false, text: `${text} · throw it about one of its main axes` };
      if (this.start.off > FLIP_OFF) return { met: false, text: `${text} · thrown more than ${FLIP_OFF}° beside the axis` };
      if (this.start.speed < FLIP_SPEED) return { met: false, text: `${text} · throw it with at least ${FLIP_SPEED} rad/s` };
      if (this.poked) return { met: false, text: `${text} · changed on the way: press R` };
      return { met: this.flips >= FLIP_COUNT, text };
    }
    if (this.challenge === 'alike') {
      const [a, , c] = this.top.principal.values;
      const spread = (a - c) / a;
      const text = `The smallest moment of inertia is ${(100 * spread).toFixed(1)} % below the largest, at most ${100 * ALIKE} % may be left`;
      if (this.pivot) return { met: false, text: `${text} · it has to float` };
      if (!LEAD_BAR.every((b) => this.brickAt(b.at)?.stuff === 'lead')) return { met: false, text: `${text} · the bar of lead has to stay` };
      if (isPlainCube(this.bricks)) return { met: false, text: `${text} · a plain cube does not count` };
      return { met: spread <= ALIKE, text };
    }
    return { met: false, text: '' };
  }

  /** Also called by the host after a change, so that a body can pass while the clock stands. */
  judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): BodySetup {
    const { bricks, pivot, gravity, torque, start, axes, axesOn, challenge } = this;
    return structuredClone({ v: 1 as const, bricks, pivot, gravity, torque, start, axes, axesOn, challenge });
  }

  /**
   * Load a setup. With the same throw and pivot the motion goes on and only the cubes, the forces and the axes change (Undo of an added cube); otherwise the body is
   * thrown anew. Refuses anything that is not a setup and changes nothing then.
   */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<BodySetup> | null;
    const bad = no('This save is not a body of cubes.');
    if (!s || typeof s !== 'object' || s.v !== 1 || !Array.isArray(s.bricks) || s.bricks.length === 0 || s.bricks.length > MAX_CUBES) return bad;
    const good = (b: Partial<Brick> | null): boolean => !!b && isVec(b.at) && b.at.every((x) => Number.isInteger(x) && Math.abs(x) <= SPAN) && !!entry(STUFF, b.stuff);
    if (!s.bricks.every(good) || new Set(s.bricks.map((b) => key(b.at))).size !== s.bricks.length || !inOnePiece(s.bricks)) return bad;
    const axes = readAxes(s.axes);
    const start = s.start && typeof s.start === 'object' ? tidyThrow(s.start) : null;
    if (!axes || !start || !isNumber(s.gravity) || !isNumber(s.torque) || !['body', 'space'].includes(s.axesOn as string)) return bad;
    const pivot = s.pivot ?? null;
    if (pivot !== null && (!isVec(pivot) || !touches(s.bricks, pivot))) return bad;
    const challenge = entry(BODY_CHALLENGES, s.challenge) ? s.challenge! : null;
    const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
    const other = !same(start, this.start) || !same(pivot, this.pivot) || challenge !== this.challenge;
    const bricks = s.bricks.map((b) => ({ at: [...b.at] as Vec3, stuff: b.stuff }));
    // a body that would spin too fast with these cubes is thrown anew as well
    if (other || (!same(s.bricks, this.bricks) && !this.rebuilt(bricks))) {
      this.setUp({ bricks, pivot, gravity: clamp(s.gravity, 0, MAX_GRAVITY), torque: clamp(s.torque, -MAX_TORQUE, MAX_TORQUE), start, axes, axesOn: s.axesOn! });
    } else {
      if (s.gravity !== this.gravity) this.setGravity(s.gravity);
      if (s.torque !== this.torque) this.setTorque(s.torque);
      this.axes = axes;
      this.axesOn = s.axesOn!;
    }
    this.challenge = challenge;
    this.revision++;
    return OK;
  }

  running(): BodyRun {
    const { stepIndex, state, ref, steps, poked, flips, side, trail } = this;
    const motor = this.motor.map((x) => (Number.isFinite(x) ? x : null)) as BodyRun['motor'];
    return { ...structuredClone({ stepIndex, L: state.L, q: state.q, ref, steps, poked, flips, side, motor }), trail: Float64Array.from(trail) };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<BodyRun> | null;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || !isVec(r.L) || !Array.isArray(r.q) || r.q.length !== 4 || !r.q.every(isNumber)) return false;
    if (Math.abs(Math.hypot(...r.q) - 1) > 1e-9 || !isCount(r.steps) || !Number.isSafeInteger(r.flips) || (r.side !== 1 && r.side !== -1)) return false;
    if (!r.ref || !isVec(r.ref.L) || !isNumber(r.ref.energy) || !Number.isSafeInteger(r.ref.step)) return false;
    if (!(r.trail instanceof Float64Array) || r.trail.length % 6 !== 0 || r.trail.length > 6 * TRAIL_POINTS || !r.trail.every(Number.isFinite)) return false;
    if (!Array.isArray(r.motor) || r.motor.length !== 2 || !r.motor.every((x) => x === null || Number.isSafeInteger(x)) || (r.motor[0] ?? -Infinity) >= (r.motor[1] ?? Infinity)) return false;
    if (norm(omega({ L: r.L, q: r.q as Quat }, this.top)) > 2 * MAX_OMEGA) return false;
    this.stepIndex = r.stepIndex!;
    this.state = { L: [...r.L], q: [...r.q] as Quat };
    this.ref = { L: [...r.ref.L], energy: r.ref.energy, step: r.ref.step };
    this.steps = r.steps;
    this.poked = r.poked === true;
    this.flips = r.flips!;
    this.side = r.side;
    this.motor = [r.motor[0] ?? -Infinity, r.motor[1] ?? Infinity];
    this.trail = [...r.trail];
    this.revision++;
    return true;
  }
}

/** I·ω */
function momentum(top: Top, w: Vec3): Vec3 {
  const [xx, yy, zz, yz, zx, xy] = top.I;
  return [xx * w[0] + xy * w[1] + zx * w[2], xy * w[0] + yy * w[1] + yz * w[2], zx * w[0] + yz * w[1] + zz * w[2]];
}

function tidyThrow(t: Partial<Throw>): Throw | null {
  const own = isVec(t.own) ? unit(t.own) : null;
  if (!own || !['small', 'middle', 'large', 'own'].includes(t.axis as string) || ![t.speed, t.off, t.lean].every(isNumber)) return null;
  return { axis: t.axis!, own, speed: clamp(t.speed!, 0, MAX_SPEED), off: clamp(t.off!, 0, 90), lean: clamp(t.lean!, 0, 180) };
}

/** p lies in or on one of the cubes. */
const touches = (bricks: readonly Brick[], p: Vec3): boolean => bricks.some((b) => b.at.every((x, k) => Math.abs(p[k]! - x) <= 0.5 + 1e-9));

function inOnePiece(bricks: readonly Brick[]): boolean {
  const left = new Set(bricks.map((b) => key(b.at)));
  const queue = [bricks[0]!.at];
  left.delete(key(bricks[0]!.at));
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const f of FACES) {
      const next = add(at, f);
      if (left.delete(key(next))) queue.push(next);
    }
  }
  return left.size === 0;
}

/** A full box with three equal edges. */
function isPlainCube(bricks: readonly Brick[]): boolean {
  const size = [0, 1, 2].map((k) => Math.max(...bricks.map((b) => b.at[k]!)) - Math.min(...bricks.map((b) => b.at[k]!)) + 1);
  return size[0] === size[1] && size[1] === size[2] && bricks.length === size[0]! ** 3;
}

