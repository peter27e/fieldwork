import { toLocal, toWorld, type Region } from '../../../physics/core/region';
import { add, addScaled, cross, distance, dot, norm, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { knock } from '../../../physics/strings/knock';
import {
  angularMomentum, centre, cusps, driftOf, lengthOf, measured, nearest, nearestToRay, periodOf, position, tangent, velocity, type Cusp, type Strand,
} from '../../../physics/strings/strand';
import { clamp, entry, isNumber, isVec, no, OK, unit, type ActionResult } from './common';
import { DT, Film, type Life } from './film';
import { C, MOTION_CHALLENGES, MOTION_PRESETS, SLIDERS, STOP_KNOCKS, STOP_SPEED, strandOf, traced, type Curve, type MotionExperiment } from './motionModel';

/** Local unit: 1 m. */
export const MOTION_REGION: Region = { center: [0, 0, 0], halfSize: 10, worldPerUnit: 1 };

/** Loading a save plays all knocks again, a few milliseconds each. */
export const MAX_KNOCKS = 100;
/** Metres of string at rest that the energy would be enough for. */
export const MAX_LENGTH = 200;
const WIDTH = [0.1, 20] as const;
/** Points of a drawn curve in a save. */
const MAX_DRAWN = 500;

export interface MotionSetup extends MotionExperiment {
  v: 1;
  challenge: string | null;
}

/** A knock: in which step, which string of the film, where, and the momentum it offers over a stretch of ± width (in units of tension · metre / c). */
export interface Knock {
  step: number;
  string: number;
  sigma: number;
  impulse: Vec3;
  width: number;
}

export interface MotionRun {
  stepIndex: number;
  knocks: Knock[];
}

/** The nearest spot of any string: places, distances and lengths in units of the world, the velocity in c. */
export interface Spot {
  string: number;
  sigma: number;
  at: Vec3;
  velocity: Vec3;
  distance: number;
}

type Which = 'left' | 'right';

/** Strings that move freely and can be knocked. Exact at any time, so a step only moves the clock. No view. */
export class MotionSim {
  setup!: Readonly<MotionExperiment>;
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  film!: Film;
  /** What has been knocked, with the momentum the string really took in. */
  knocks: (Knock & { taken: Vec3 })[] = [];
  /** Counts every change except the passing of time. */
  revision = 0;
  private readonly found = new WeakMap<Strand, { flashes: Cusp[]; lasting: boolean }>();

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('circles');
  }

  // ------------------------------------------------------------------ the strings
  /** The strings that are there now. */
  strings(): Life[] {
    return this.film.alive(this.stepIndex);
  }

  /** Where the spot σ of a string is, `part` of a step from now. */
  place(life: Life, sigma: number, part = 0): Vec3 {
    return position(life.strand, this.film.own(life, this.stepIndex, part), sigma);
  }

  velocityOf(life: Life, sigma: number, part = 0): Vec3 {
    return velocity(life.strand, this.film.own(life, this.stepIndex, part), sigma);
  }

  cuspsOf(life: Life): { flashes: Cusp[]; lasting: boolean } {
    let c = this.found.get(life.strand);
    if (!c) this.found.set(life.strand, (c = cusps(life.strand)));
    return c;
  }

  /** A film of the string of this setup, without knocks. */
  private static filmOf(e: MotionExperiment): Film {
    const strand = strandOf(e);
    return new Film([{ strand, clock: e.start * periodOf(strand) }]);
  }

  /** Another string at the step `at`, or false and no change if the setup makes none. */
  private change(e: MotionExperiment, at: number): boolean {
    let film: Film;
    try {
      film = MotionSim.filmOf(e);
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
    this.setup = e;
    this.film = film;
    this.knocks = [];
    this.stepIndex = at;
    this.revision++;
    return true;
  }

  setCurve(which: Which, c: Partial<Curve>): ActionResult {
    if (which !== 'left' && which !== 'right') return no('There is no such wave.');
    const next = tidyCurve({ ...this.setup[which], drawn: null, corners: false, ...c });
    return next && this.change({ ...this.setup, [which]: next }, this.stepIndex) ? OK : no('That is no curve.');
  }

  /** A curve drawn by hand: directions in the order they were drawn. */
  draw(which: Which, stroke: readonly Vec3[]): ActionResult {
    const drawn = traced(stroke);
    return drawn ? this.setCurve(which, { drawn }) : no('Draw a longer line on the ball.');
  }

  setOpen(open: boolean): ActionResult {
    if (typeof open !== 'boolean') return no('A string is open or closed.');
    if (open !== this.setup.open) this.change({ ...this.setup, open }, 0);
    return OK;
  }

  /** The clock moves on or back with the length, so that the string is as far in its period as before. */
  setLength(length: number): ActionResult {
    if (!isNumber(length)) return no('A length is a number.');
    const next = clamp(length, SLIDERS.length);
    this.change({ ...this.setup, length: next }, Math.round((this.stepIndex * next) / this.setup.length));
    return OK;
  }

  /** Energy and momentum follow; the motion does not depend on it. */
  setTension(tension: number): ActionResult {
    if (!isNumber(tension)) return no('A tension is a number.');
    this.setup = { ...this.setup, tension: clamp(tension, SLIDERS.tension) };
    this.revision++;
    return OK;
  }

  setSpeed(speed: number): ActionResult {
    if (!isNumber(speed)) return no('A speed is a number.');
    this.change({ ...this.setup, speed: clamp(speed, SLIDERS.speed) }, 0);
    return OK;
  }

  // ------------------------------------------------------------------ time
  /** Metres of light since the film began, `part` of a step from now. */
  time(part = 0): number {
    return (this.stepIndex + part) * DT;
  }

  step(direction: 1 | -1): void {
    this.stepIndex += direction;
    this.judge();
  }

  /** The same string from the start, without knocks. */
  reset(): void {
    this.change(this.setup, 0);
  }

  // ------------------------------------------------------------------ what acts on a string
  /**
   * A short blow now: `impulse` in units of tension · metre / c, spread over ± `width` metres around the spot σ. Only what acts across the string counts.
   * The string is replaced by a new one that was in the same place; what was knocked later in the film is forgotten.
   */
  knock(string: number, sigma: number, impulse: Vec3, width: number): ActionResult {
    if (!isNumber(sigma) || !isVec(impulse) || !isNumber(width) || !(width > 0)) return no('A knock needs a place, a direction and a width.');
    const past = this.knocks.filter((k) => k.step <= this.stepIndex);
    if (past.length >= MAX_KNOCKS) return no(`${MAX_KNOCKS} knocks are the limit. [R] starts again.`);
    const event: Knock = { step: this.stepIndex, string, sigma, impulse: [...impulse], width: clamp(width, WIDTH) };
    const taken = play(this.film, event);
    if (typeof taken === 'string') return no(taken);
    this.knocks = [...past, { ...event, taken }];
    this.revision++;
    this.judge();
    return OK;
  }

  // ------------------------------------------------------------------ energy, momentum, checks
  /** Energy in J, momentum in N·s, angular momentum about the centre of energy in J·s. */
  totals(): { energy: number; momentum: Vec3; angular: Vec3; speed: number } {
    const { energy, momentum, angular } = this.sums();
    const T = this.setup.tension;
    return { energy: T * energy, momentum: scale(momentum, T / C), angular: scale(angular, T / C), speed: norm(momentum) / energy };
  }

  /** The same in metres of string: tension and c are 1. */
  private sums(): { energy: number; momentum: Vec3; angular: Vec3 } {
    let [energy, momentum, about, turning]: [number, Vec3, Vec3, Vec3] = [0, [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const life of this.strings()) {
      const { strand } = life;
      const E = lengthOf(strand);
      energy += E;
      momentum = addScaled(momentum, driftOf(strand), E);
      about = addScaled(about, centre(strand, this.film.own(life, this.stepIndex)), E);
      turning = add(turning, angularMomentum(strand));
    }
    return { energy, momentum, angular: sub(turning, cross(scale(about, 1 / energy), momentum)) };
  }

  /** The centre of energy of all strings, `part` of a step from now. */
  centre(part = 0): Vec3 {
    let sum: Vec3 = [0, 0, 0];
    let energy = 0;
    for (const life of this.strings()) {
      const E = lengthOf(life.strand);
      sum = addScaled(sum, centre(life.strand, this.film.own(life, this.stepIndex, part)), E);
      energy += E;
    }
    return scale(sum, 1 / energy);
  }

  /**
   * How well the rules of a string hold at this moment. `rules`: the most by which Ẋ² + X′² = 1 or Ẋ·X′ = 0 is missed anywhere.
   * `momentum`: summed over the string, against that of the start plus all knocks, relative to the energy. `angular`: summed over the string, against the closed formula, relative to energy · size.
   */
  checks(): { rules: number; momentum: number; angular: number } {
    let rules = 0;
    let [p, j, energy, size]: [Vec3, Vec3, number, number] = [[0, 0, 0], [0, 0, 0], 0, 0];
    for (const life of this.strings()) {
      const { strand } = life;
      const t = this.film.own(life, this.stepIndex);
      const L = lengthOf(strand);
      for (let i = 0; i < 64; i++) {
        const [v, x] = [velocity(strand, t, (i * L) / 64), tangent(strand, t, (i * L) / 64)];
        rules = Math.max(rules, Math.abs(dot(v, v) + dot(x, x) - 1), Math.abs(dot(v, x)));
      }
      const m = measured(strand, t);
      p = add(p, m.momentum);
      j = add(j, sub(m.angular, angularMomentum(strand)));
      energy += L;
      size = Math.max(size, norm(centre(strand, t)) + L);
    }
    const start = this.setup.length / Math.sqrt(1 - this.setup.speed ** 2);
    const want = this.knocks.filter((k) => k.step <= this.stepIndex).reduce((sum, k) => add(sum, k.taken), scale(this.setup.heading, this.setup.speed * start));
    return { rules, momentum: distance(p, want) / energy, angular: norm(j) / (energy * size) };
  }

  // ------------------------------------------------------------------ questions of a host
  private spot(life: Life, sigma: number, off: number): Spot {
    return { string: life.id, sigma, at: toWorld(this.region, this.place(life, sigma)), velocity: this.velocityOf(life, sigma), distance: off * this.region.worldPerUnit };
  }

  /** The spot of a string that is nearest to a place in the world. */
  nearest(p: Vec3): Spot | null {
    if (!isVec(p)) return null;
    const x = toLocal(this.region, p);
    let best: Spot | null = null;
    for (const life of this.strings()) {
      const n = nearest(life.strand, this.film.own(life, this.stepIndex), x);
      if (!best || n.distance * this.region.worldPerUnit < best.distance) best = this.spot(life, n.sigma, n.distance);
    }
    return best;
  }

  /** The spot of a string that is nearest to a ray in the world; `along`: how far along the ray that is. */
  nearestToRay(origin: Vec3, dir: Vec3): (Spot & { along: number }) | null {
    const d = isVec(dir) ? unit(dir) : null;
    if (!d || !isVec(origin)) return null;
    const from = toLocal(this.region, origin);
    let best: (Spot & { along: number }) | null = null;
    for (const life of this.strings()) {
      const n = nearestToRay(life.strand, this.film.own(life, this.stepIndex), from, d);
      if (!best || n.distance * this.region.worldPerUnit < best.distance) best = { ...this.spot(life, n.sigma, n.distance), along: n.along * this.region.worldPerUnit };
    }
    return best;
  }

  // ------------------------------------------------------------------ setups and challenges
  loadPreset(id: string): boolean {
    const p = entry(MOTION_PRESETS, id);
    if (!p) return false;
    this.challenge = null;
    return this.change(structuredClone(p), 0);
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = entry(MOTION_CHALLENGES, id);
    if (!c) return false;
    this.challenge = id;
    return this.change(structuredClone(c), 0);
  }

  status(): { met: boolean; text: string } {
    const { setup, challenge } = this;
    const start = entry(MOTION_CHALLENGES, challenge);
    if (challenge === 'twoCusps') {
      const strings = this.strings();
      const n = strings.reduce((sum, l) => sum + this.cuspsOf(l).flashes.length, 0);
      const text = `${n === 1 ? '1 cusp' : `${n} cusps`} per period, exactly 2 are needed`;
      if (setup.open) return { met: false, text: `${text} · the string has to be closed` };
      if (strings.some((l) => this.cuspsOf(l).lasting)) return { met: false, text: `${text} · a part of it is at c for longer than a moment` };
      const byHand = (w: Which): boolean => setup[w].drawn !== null && String(setup[w].drawn) !== String(start![w].drawn);
      if (!byHand('left') && !byHand('right')) return { met: false, text: `${text} · draw a curve on the ball` };
      if (this.knocks.length > 0) return { met: false, text: `${text} · without knocks: press R` };
      return { met: n === 2, text };
    }
    if (challenge === 'stop') {
      const { speed } = this.totals();
      const n = this.knocks.filter((k) => k.step <= this.stepIndex).length;
      const text = `It flies at ${speed.toFixed(3)} c, below ${STOP_SPEED} c is needed · ${n} of ${STOP_KNOCKS} knocks`;
      if (setup.speed < start!.speed) return { met: false, text: `${text} · it has to start with ${start!.speed} c` };
      if (n > STOP_KNOCKS) return { met: false, text: `${text} · too many: press R` };
      return { met: speed < STOP_SPEED, text };
    }
    return { met: false, text: '' };
  }

  /** Also called by the host after a change, so that a string can pass while the clock stands. */
  judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): MotionSetup {
    return structuredClone({ v: 1 as const, ...this.setup, challenge: this.challenge });
  }

  /**
   * Load a setup. Another tension changes nothing about the motion. Other curves or another length (Undo of a slider) begin without knocks but at the same time; a string that is open instead of closed,
   * or flies otherwise, begins at time 0. Refuses anything that is not a setup and changes nothing then.
   */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<MotionSetup> | null;
    const bad = no('This save is not a string.');
    if (!s || typeof s !== 'object' || s.v !== 1 || typeof s.open !== 'boolean' || !isNumber(s.length) || !isNumber(s.tension) || !isNumber(s.speed) || !isNumber(s.start) || !isVec(s.heading)) return bad;
    const heading = unit(s.heading);
    const [left, right] = [tidyCurve(s.left), tidyCurve(s.right)];
    if (!heading || !left || !right) return bad;
    const next: MotionExperiment = {
      open: s.open, length: clamp(s.length, SLIDERS.length), tension: clamp(s.tension, SLIDERS.tension), speed: clamp(s.speed, SLIDERS.speed), heading, start: clamp(s.start, [0, 1]), left, right,
    };
    const challenge = entry(MOTION_CHALLENGES, s.challenge) ? s.challenge! : null;
    const same = (...keys: (keyof MotionExperiment)[]): boolean => keys.every((k) => JSON.stringify(next[k]) === JSON.stringify(this.setup[k]));
    const goesOn = challenge === this.challenge && same('open', 'speed', 'heading', 'start');
    if (goesOn && same('length', 'left', 'right')) this.setTension(next.tension);
    else if (!this.change(next, goesOn ? this.stepIndex : 0)) return bad;
    this.challenge = challenge;
    return OK;
  }

  running(): MotionRun {
    return structuredClone({ stepIndex: this.stepIndex, knocks: this.knocks.map(({ step, string, sigma, impulse, width }) => ({ step, string, sigma, impulse, width })) });
  }

  /** Go on from a running state of the same setup: every knock is played again. Refuses a damaged one and changes nothing then. */
  resume(run: unknown): boolean {
    const r = run as Partial<MotionRun> | null;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || !Array.isArray(r.knocks) || r.knocks.length > MAX_KNOCKS) return false;
    const film = MotionSim.filmOf(this.setup);
    const knocks: typeof this.knocks = [];
    for (const k of r.knocks as (Partial<Knock> | null)[]) {
      if (!k || !Number.isSafeInteger(k.step) || k.step! < (knocks.at(-1)?.step ?? -Infinity) || !isNumber(k.sigma) || !isVec(k.impulse) || !isNumber(k.width) || k.width !== clamp(k.width, WIDTH)) return false;
      const event: Knock = { step: k.step!, string: k.string!, sigma: k.sigma, impulse: [...k.impulse], width: k.width };
      const taken = play(film, event);
      if (typeof taken === 'string') return false;
      knocks.push({ ...event, taken });
    }
    this.film = film;
    this.knocks = knocks;
    this.stepIndex = r.stepIndex!;
    this.revision++;
    return true;
  }
}

/** Puts a knock into the film. The momentum it gave the string, or the reason why nothing has changed. */
function play(film: Film, k: Knock): Vec3 | string {
  const life = film.alive(k.step).find((l) => l.id === k.string);
  if (!life) return 'This string is not there any more.';
  let hit: ReturnType<typeof knock>;
  try {
    hit = knock(life.strand, film.own(life, k.step), k);
  } catch (error) {
    if (error instanceof RangeError) return 'These numbers make no string.'; // only from a damaged save
    throw error;
  }
  if (!hit) return 'This string has too many corners to be knocked again.';
  if (lengthOf(hit.strand) > MAX_LENGTH) return `That is too hard: with so much energy it could be ${MAX_LENGTH} m long.`;
  film.event(k.step, k.string, [hit.strand]);
  return hit.taken;
}

/** A curve within its limits, or null if it is none. */
function tidyCurve(c: Partial<Curve> | null | undefined): Curve | null {
  if (!c || typeof c !== 'object' || typeof c.corners !== 'boolean' || ![c.turns, c.waves, c.height, c.tilt].every(isNumber)) return null;
  const { drawn } = c;
  if (drawn !== null && (!Array.isArray(drawn) || drawn.length % 2 !== 0 || drawn.length < 6 || drawn.length > 2 * MAX_DRAWN || !drawn.every(isNumber))) return null;
  return {
    turns: Math.round(clamp(c.turns!, SLIDERS.turns)), waves: Math.round(clamp(c.waves!, SLIDERS.waves)), height: clamp(c.height!, SLIDERS.height), tilt: clamp(c.tilt!, SLIDERS.tilt),
    drawn: drawn && [...drawn], corners: c.corners,
  };
}
