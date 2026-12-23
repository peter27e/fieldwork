import { fmt } from '../../../physics/core/format';
import type { Region } from '../../../physics/core/region';
import { addScaled, cross, norm, normalize, scale, type Vec3 } from '../../../physics/core/vec3';
import {
  advanceBody, advanceLight, bodyEnergy, bodyMomentum, CENTRE, hoverThrust, launch, lightEnergy, lightMomentum, shootLight, type FallingBody, type LightRay,
} from '../../../physics/relativity/fall';
import { betaOf, celerity } from '../../../physics/relativity/lorentz';
import { restBeta } from '../../../physics/relativity/photon';
import { circularSpeed, periapsisAdvance, staticRate, turningPoints } from '../../../physics/relativity/schwarzschild';
import { C_SI, SUN_LENGTH_M, SUN_TIME_S } from '../../../physics/relativity/units';
import type { ActionResult } from './flightSim';
export type { ActionResult };
import {
  EYE_PHI, HOLE_CHALLENGES, HOLE_DT, HOLE_SETTINGS, inPlane, LIGHT_TURNS, MAX_ITEMS, MAX_MASS, MAX_PUSH, MAX_R, MAX_SPEED, MIN_MASS, MIN_R, RATE_GOAL, RATE_WITHIN, ROUND_WITHIN, SGR_A, SIDEWAYS,
  type EyeSpec, type ItemSpec,
} from './holeModel';

/** Local unit: GM/c². */
export const HOLE_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: MAX_R, worldPerUnit: 1 };

/** Values per entry of an item's history: T, x, z, own time. */
export const PAST = 4;
/** Entries kept: about 700 GM/c³ at full pace. */
export const PAST_ENTRIES = 4200;

export interface Item {
  id: number;
  spec: ItemSpec;
  /** T at which it started. */
  since: number;
  body: FallingBody | null;
  light: LightRay | null;
  tau: number;
  /** 'far': light that has left the picture. */
  state: 'moving' | 'centre' | 'far';
  /** Where it was: T, x, z, own time, one entry per step, the newest last. */
  past: number[];
  /** Angle gone round the hole since the start, positive the way the disk turns. */
  swept: number;
  rMin: number;
  rMax: number;
  /** Conserved quantities at the start, and the largest drift since. */
  E: number;
  L: number;
  drift: number;
  /** T and own time when the last full turn was complete, and the clock's mean rate and the range of r during it. */
  lap: { swept: number; T: number; tau: number; rMin: number; rMax: number };
  lapRate: number | null;
  lapRound: number;
  /** Angles (as `swept`) of the closest points passed, the newest last. */
  closest: number[];
}

export interface HoleSetup {
  v: 1;
  mass: number;
  disk: boolean;
  eye: EyeSpec;
  thrust: number;
  items: ItemSpec[];
  challenge: string | null;
}

interface SavedItem extends Omit<Item, 'past' | 'spec'> {
  past: Float64Array;
}

export interface HoleRun {
  stepIndex: number;
  T: number;
  eye: { held: boolean; body: FallingBody; E: number; drift: number; horizonTau: number | null; ended: boolean };
  items: SavedItem[];
}

const TWO_PI = 2 * Math.PI;

/** Someone near a black hole that does not turn, with clocks, thrown bodies and flashes of light. G = c = M = 1; the mass only sets the scale of the read-outs. No view. */
export class HoleSim {
  mass = SGR_A;
  disk = true;
  eye: EyeSpec = { ...HOLE_SETTINGS.look!.eye };
  /** Thrust the keys give, c⁴/(GM). */
  thrust = 0.05;
  items: Item[] = [];
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  /** Time of clocks far away. */
  T = 0;
  /** Where the eye is and how it moves; held in place, or free. */
  held = true;
  body!: FallingBody;
  /** Direction the engine pushes in, on the axes of the eye; zero: off. Input, not saved. */
  steer: Vec3 = [0, 0, 0];
  /** The eye has come to the centre: nothing goes on for it. */
  ended = false;
  /** Own time of the eye when it crossed the horizon. */
  horizonTau: number | null = null;
  /** Counts every change except the passing of time. */
  revision = 0;
  private eyeEnergy = 1;
  private eyeDrift = 0;
  private nextId = 1;

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('look');
  }

  // ------------------------------------------------------------------ the eye
  private placeOf(e: EyeSpec): Vec3 {
    const flat = inPlane(e.r * Math.cos(e.lift), EYE_PHI);
    return [flat[0], e.r * Math.sin(e.lift), flat[2]];
  }

  /** Unit vector of a circular orbit through x, the way the disk turns. */
  private along(x: Vec3): Vec3 {
    const t = cross([0, 1, 0], x);
    return norm(t) > 1e-9 * norm(x) ? normalize(t) : [1, 0, 0];
  }

  private startEye(tau = 0): void {
    const x = this.placeOf(this.eye);
    this.held = this.eye.start === 'held';
    this.body = launch(x, this.eye.start === 'orbit' ? scale(this.along(x), circularSpeed(this.eye.r)) : [0, 0, 0]);
    this.body.tau = tau;
    this.ended = false;
    this.horizonTau = null;
    this.watchEye();
  }

  private watchEye(): void {
    this.eyeEnergy = bodyEnergy(this.body);
    this.eyeDrift = 0;
  }

  /** Distance of the eye from the centre. */
  radius(): number {
    return norm(this.body.x);
  }

  /** Velocity of the eye relative to space that falls in. */
  beta(): Vec3 {
    return betaOf(this.body.p);
  }

  /** The eye's own time. */
  time(): number {
    return this.body.tau;
  }

  /** How fast the eye's clock runs against clocks far away. */
  rate(): number {
    return this.held ? staticRate(this.radius()) : this.ended ? 0 : 1 / Math.hypot(1, ...this.body.p);
  }

  /** Part of the full time step taken now: shorter for a falling eye close to the hole, so that the last moments can be watched. */
  pace(): number {
    return this.held || this.ended ? 1 : Math.min(1, (this.radius() / 12) ** 1.5);
  }

  /** Put the eye somewhere and hold it there; what is not given stays as it is now. */
  setEye(e: Partial<Pick<EyeSpec, 'r' | 'lift'>>): void {
    const { x } = this.body;
    // as long as it has not moved, its start says where it is, without rounding
    const moved = norm(addScaled(x, this.placeOf(this.eye), -1)) > 1e-9;
    const now = moved ? { r: norm(x), lift: Math.asin(Math.min(1, Math.max(-1, x[1] / norm(x)))) } : this.eye;
    const r = Math.min(MAX_R, Math.max(MIN_R, Number.isFinite(e.r) ? e.r! : now.r));
    const lift = Math.min(1.5, Math.max(-1.5, Number.isFinite(e.lift) ? e.lift! : now.lift));
    this.eye = { r, lift, start: 'held' };
    this.startEye(this.body.tau);
    this.revision++;
  }

  /** Hold still where the eye is. */
  hold(): ActionResult {
    const r = this.radius();
    if (r <= 2) return { ok: false, reason: 'Nothing can hold still inside the horizon. Space itself falls in faster than light there. Press R to start again.' };
    if (r < MIN_R) return { ok: false, reason: `Too close: holding still below r = ${MIN_R} takes more thrust than this engine has.` };
    const { x } = this.body;
    this.held = true;
    this.body.p = celerity(restBeta(x));
    this.watchEye();
    this.revision++;
    return { ok: true };
  }

  /** Engine off: fall from here. */
  release(): ActionResult {
    if (this.ended) return { ok: false, reason: 'The fall is over. Press R to start again.' };
    if (!this.held) return { ok: false, reason: 'You are already moving freely.' };
    this.held = false;
    this.watchEye();
    this.revision++;
    return { ok: true };
  }

  /** From here onto a circular orbit. */
  orbit(): ActionResult {
    const r = this.radius();
    if (r <= 3) return { ok: false, reason: 'There is no orbit at r ≤ 3 GM/c²: it would have to be as fast as light.' };
    const { tau, T, x } = this.body;
    this.body = { ...launch(x, scale(this.along(x), circularSpeed(r))), tau, T };
    this.held = false;
    this.watchEye();
    this.revision++;
    return { ok: true };
  }

  setThrust(a: number): void {
    if (Number.isFinite(a)) this.thrust = Math.min(MAX_PUSH, Math.max(0, a));
    this.revision++;
  }

  // ------------------------------------------------------------------ time
  step(): void {
    const dT = HOLE_DT * this.pace();
    this.moveEye(dT);
    this.T += dT;
    this.stepIndex++;
    for (const i of this.items) this.moveItem(i, dT);
    this.judge();
  }

  private moveEye(dT: number): void {
    const { body } = this;
    const push = this.steer.every(Number.isFinite) ? norm(this.steer) : 0;
    if (push > 0 && this.held && !this.ended) this.held = false;
    if (this.ended) return;
    if (this.held) {
      body.tau += dT * staticRate(norm(body.x));
      body.T += dT;
      return;
    }
    const before = body.tau;
    const outside = norm(body.x) > 2;
    const fate = push > 0 ? advanceBody(body, dT, scale(this.steer, this.thrust / Math.max(1, push))) : advanceBody(body, dT);
    if (push > 0) this.watchEye();
    else this.eyeDrift = Math.max(this.eyeDrift, Math.abs(bodyEnergy(body) - this.eyeEnergy) / Math.hypot(1, ...body.p));
    if (outside && norm(body.x) <= 2) this.horizonTau = 0.5 * (before + body.tau);
    if (fate === 'centre') this.ended = true;
  }

  private moveItem(i: Item, dT: number): void {
    if (i.state !== 'moving') return;
    if (i.spec.kind === 'held') {
      i.tau += dT * staticRate(i.spec.r);
      this.remember(i, i.past[i.past.length - 3]!, i.past[i.past.length - 2]!);
      return;
    }
    const o = (i.body ?? i.light)!;
    const x0 = o.x;
    if (i.body) {
      if (advanceBody(i.body, dT) === 'centre') i.state = 'centre';
      i.tau = i.body.tau;
    } else if (advanceLight(i.light!, dT) === 'centre') i.state = 'centre';
    const { x } = o;
    const r = norm(x);
    i.swept += Math.atan2(-(x0[0] * x[2] - x0[2] * x[0]), x0[0] * x[0] + x0[2] * x[2]);
    this.check(i, r);
    this.follow(i, norm(x0), r);
    this.remember(i, x[0], x[2]);
    if (r > 3 * MAX_R) i.state = 'far';
  }

  /** Conserved: energy and angular momentum, relative to what the body carries here. */
  private check(i: Item, r: number): void {
    const E = i.body ? bodyEnergy(i.body) : lightEnergy(i.light!);
    const L = (i.body ? bodyMomentum(i.body) : lightMomentum(i.light!))[1];
    const size = i.body ? Math.hypot(1, ...i.body.p) : norm(i.light!.k);
    i.drift = Math.max(i.drift, Math.abs(E - i.E) / size, Math.abs(L - i.L) / (size * Math.max(r, 1)));
  }

  /** Turns, turning points and the clock's rate over whole turns. */
  private follow(i: Item, before: number, r: number): void {
    const n = i.past.length;
    if (i.body && n >= 2 * PAST) {
      // three radii in a row with the middle one smallest: the closest point, from the parabola through them
      const older = Math.hypot(i.past[n - 2 * PAST + 1]!, i.past[n - 2 * PAST + 2]!);
      if (before < older && before <= r) {
        const bend = older - 2 * before + r;
        const step = this.sweptSince(i);
        i.closest.push(i.swept - step + (bend > 0 ? (0.5 * (older - r)) / bend : 0) * step);
        if (i.closest.length > 50) i.closest.shift();
      }
    }
    i.rMin = Math.min(i.rMin, r);
    i.rMax = Math.max(i.rMax, r);
    i.lap.rMin = Math.min(i.lap.rMin, r);
    i.lap.rMax = Math.max(i.lap.rMax, r);
    const gone = Math.abs(i.swept - i.lap.swept);
    if (gone < TWO_PI) return;
    // the moment inside this step at which the turn was complete
    const part = 1 - (gone - TWO_PI) / Math.abs(this.sweptSince(i));
    const T0 = i.past[n - PAST]!;
    const tau0 = i.past[n - 1]!;
    const T = T0 + part * ((i.body ?? i.light)!.T + i.since - T0);
    const tau = tau0 + part * (i.tau - tau0);
    i.lapRate = i.body ? (tau - i.lap.tau) / (T - i.lap.T) : null;
    i.lapRound = (i.lap.rMax - i.lap.rMin) / (i.lap.rMax + i.lap.rMin);
    i.lap = { swept: i.lap.swept + Math.sign(i.swept - i.lap.swept) * TWO_PI, T, tau, rMin: r, rMax: r };
  }

  /** Angle of the step just made. */
  private sweptSince(i: Item): number {
    const n = i.past.length;
    const [x, z] = [i.past[n - 3]!, i.past[n - 2]!];
    const now = (i.body ?? i.light)!.x;
    return Math.atan2(-(x * now[2] - z * now[0]), x * now[0] + z * now[2]);
  }

  private remember(i: Item, x: number, z: number): void {
    const T = i.body ? i.since + i.body.T : i.light ? i.since + i.light.T : this.T;
    i.past.push(T, x, z, i.tau);
    if (i.past.length > PAST * PAST_ENTRIES * 1.1) i.past.splice(0, i.past.length - PAST * PAST_ENTRIES);
  }

  /** Everything from the beginning: the eye where it started, all things sent off again. */
  reset(): void {
    this.stepIndex = 0;
    this.T = 0;
    this.startEye();
    this.items = this.items.map((i) => this.make(i.spec, i.id));
    this.revision++;
  }

  // ------------------------------------------------------------------ things near the hole
  private make(spec: ItemSpec, id = this.nextId++): Item {
    const x = inPlane(spec.r, spec.phi);
    const out = inPlane(1, spec.phi);
    const round = inPlane(1, spec.phi + Math.PI / 2);
    const dir: Vec3 = [out[0] * Math.cos(spec.angle) + round[0] * Math.sin(spec.angle), 0, out[2] * Math.cos(spec.angle) + round[2] * Math.sin(spec.angle)];
    const body = spec.kind === 'body' ? launch(x, scale(dir, spec.speed)) : null;
    const light = spec.kind === 'light' ? shootLight(x, normalize(dir)) : null;
    return {
      id, spec: { ...spec }, since: this.T, body, light, tau: 0, state: 'moving', past: [this.T, x[0], x[2], 0], swept: 0, rMin: spec.r, rMax: spec.r,
      E: body ? bodyEnergy(body) : light ? lightEnergy(light) : staticRate(spec.r), L: body ? bodyMomentum(body)[1] : light ? lightMomentum(light)[1] : 0, drift: 0,
      lap: { swept: 0, T: this.T, tau: 0, rMin: spec.r, rMax: spec.r }, lapRate: null, lapRound: 0, closest: [],
    };
  }

  /** Put something near the hole, now. */
  add(spec: ItemSpec): ActionResult & { id?: number } {
    if (this.items.length >= MAX_ITEMS) return { ok: false, reason: `${MAX_ITEMS} things are the limit. Remove one first.` };
    const s = tidy(spec);
    if (!s) return { ok: false, reason: `Nothing can start at r ≤ 2 GM/c², and an engine needs r ≥ ${MIN_R}.` };
    const i = this.make(s);
    this.items.push(i);
    this.revision++;
    return { ok: true, id: i.id };
  }

  /** Another start for this thing; it sets off again now. */
  change(id: number, spec: Partial<ItemSpec>): ActionResult {
    const k = this.items.findIndex((i) => i.id === id);
    if (k < 0) return { ok: false, reason: 'That is gone.' };
    const s = tidy({ ...this.items[k]!.spec, ...spec });
    if (!s) return { ok: false, reason: `Nothing can start at r ≤ 2 GM/c², and an engine needs r ≥ ${MIN_R}.` };
    this.items[k] = this.make(s, id);
    this.revision++;
    return { ok: true };
  }

  remove(id: number): void {
    this.items = this.items.filter((i) => i.id !== id);
    this.revision++;
  }

  clear(): void {
    this.items = [];
    this.revision++;
  }

  item(id: number | null): Item | null {
    return this.items.find((i) => i.id === id) ?? null;
  }

  // ------------------------------------------------------------------ read-outs
  setMass(m: number): void {
    if (Number.isFinite(m)) this.mass = Math.min(MAX_MASS, Math.max(MIN_MASS, m));
    this.revision++;
  }

  /** Metres per GM/c², seconds per GM/c³. */
  metres(): number {
    return this.mass * SUN_LENGTH_M;
  }

  seconds(): number {
    return this.mass * SUN_TIME_S;
  }

  /** What it takes to hold still at the eye's place, m/s²; null inside. */
  holdThrust(): number | null {
    return this.radius() > 2 ? (norm(hoverThrust(this.body.x)) * C_SI * C_SI) / this.metres() : null;
  }

  /** Largest drift of energy or angular momentum of everything that moves freely. */
  drift(): number {
    return Math.max(this.eyeDrift, ...this.items.map((i) => i.drift));
  }

  /** How far the closest point moves on per round, radians: measured over the last two passes, and from the exact formula. Null without two passes. */
  advance(i: Item): { measured: number; exact: number } | null {
    const n = i.closest.length;
    if (!i.body || n < 2) return null;
    const ends = turningPoints(i.E, i.L);
    // on a circle there is no closest point, only rounding
    if (!ends || ends[1] - ends[0] < 1e-4 * (ends[0] + ends[1])) return null;
    return { measured: Math.abs(i.closest[n - 1]! - i.closest[n - 2]!) - TWO_PI, exact: periapsisAdvance(...ends) };
  }

  // ------------------------------------------------------------------ challenges and presets
  loadPreset(id: string): boolean {
    if (!Object.hasOwn(HOLE_SETTINGS, id)) return false;
    this.challenge = null;
    this.setUp(HOLE_SETTINGS[id]!);
    return true;
  }

  private setUp(s: { eye: EyeSpec; items: ItemSpec[]; disk: boolean }): void {
    this.eye = { ...s.eye };
    this.disk = s.disk;
    this.stepIndex = 0;
    this.T = 0;
    this.nextId = 1;
    this.items = s.items.map((i) => this.make(tidy(i)!));
    this.startEye();
    this.revision++;
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    if (!Object.hasOwn(HOLE_CHALLENGES, id)) return false;
    this.setUp(HOLE_CHALLENGES[id]!);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge === 'photonOrbit') {
      const rays = this.items.filter((i) => i.light);
      if (rays.length === 0) return { met: false, text: 'Send a flash of light' };
      // light from far away can also go round the hole; only a flash sent sideways has to start at the right radius
      const sideways = (i: Item): boolean => Math.abs(Math.sin(i.spec.angle)) > SIDEWAYS;
      const best = rays.reduce((a, b) => (Number(sideways(b)) - Number(sideways(a)) || Math.abs(b.swept) - Math.abs(a.swept)) > 0 ? b : a);
      if (!sideways(best)) return { met: false, text: 'Send it sideways: at 90° to the direction away from the hole' };
      const turns = Math.abs(best.swept) / TWO_PI;
      const lost = best.state === 'centre' ? ' · fell in' : best.state === 'far' ? ' · escaped' : '';
      return { met: turns >= LIGHT_TURNS, text: `Best flash: from r = ${fmt(best.spec.r, 4)}, ${turns.toFixed(2)} of ${LIGHT_TURNS} turns${lost}` };
    }
    if (this.challenge === 'clockRate') {
      const ships = this.items.filter((i) => i.body);
      if (ships.length === 0) return { met: false, text: 'Throw a clock into orbit' };
      const off = (i: Item): number => (i.lapRate === null ? Infinity : Math.abs(i.lapRate - RATE_GOAL));
      const round = (i: Item): boolean => i.lapRate !== null && i.lapRound <= ROUND_WITHIN;
      const best = ships.reduce((a, b) => (round(a) === round(b) ? off(b) < off(a) : round(b)) ? b : a);
      if (best.lapRate === null) return { met: false, text: best.state === 'moving' ? `First turn: ${Math.min(99, (100 * Math.abs(best.swept)) / TWO_PI).toFixed(0)} %` : 'It fell in. Start it faster or further out' };
      const text = `Its clock ran at ${(100 * best.lapRate).toFixed(1)} % over the last turn (goal ${100 * RATE_GOAL} %)`;
      if (best.lapRound > ROUND_WITHIN) return { met: false, text: `${text} · the orbit is not round enough` };
      return { met: off(best) <= RATE_WITHIN, text };
    }
    return { met: false, text: '' };
  }

  private judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): HoleSetup {
    return structuredClone({ v: 1, mass: this.mass, disk: this.disk, eye: this.eye, thrust: this.thrust, items: this.items.map((i) => i.spec), challenge: this.challenge } as const) as HoleSetup;
  }

  /** Load a setup. What is already there with the same start goes on; the rest starts now (Undo of a thrown clock). Refuses what is not a setup and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<HoleSetup> | null;
    const bad = { ok: false, reason: 'This save is not a black hole.' } as const;
    if (!s || typeof s !== 'object' || s.v !== 1 || !Number.isFinite(s.mass) || !Number.isFinite(s.thrust) || typeof s.disk !== 'boolean') return bad;
    const e = s.eye;
    if (!e || typeof e !== 'object' || !Number.isFinite(e.r) || !Number.isFinite(e.lift) || !['held', 'falling', 'orbit'].includes(e.start)) return bad;
    if (!Array.isArray(s.items) || s.items.length > MAX_ITEMS) return bad;
    const specs = s.items.map((i) => (isSpec(i) ? tidy(i) : null));
    if (specs.some((i) => i === null)) return bad;
    const old = [...this.items];
    this.mass = Math.min(MAX_MASS, Math.max(MIN_MASS, s.mass!));
    this.disk = s.disk;
    this.thrust = Math.min(MAX_PUSH, Math.max(0, s.thrust!));
    this.challenge = typeof s.challenge === 'string' && Object.hasOwn(HOLE_CHALLENGES, s.challenge) ? s.challenge : null;
    const found = (specs as ItemSpec[]).map((spec) => {
      const k = old.findIndex((i) => JSON.stringify(i.spec) === JSON.stringify(spec));
      return k >= 0 ? old.splice(k, 1)[0]! : null;
    });
    // as many others as before: the same things from another start (Undo), so they keep their numbers
    const others = found.filter((i) => !i).length === old.length ? old.map((i) => i.id) : [];
    this.items = (specs as ItemSpec[]).map((spec, k) => found[k] ?? this.make(spec, others.shift()));
    const eye: EyeSpec = { r: Math.min(MAX_R, Math.max(e.start === 'orbit' ? 3.01 : MIN_R, e.r)), lift: Math.min(1.5, Math.max(-1.5, e.lift)), start: e.start };
    if (JSON.stringify(eye) !== JSON.stringify(this.eye)) {
      this.eye = eye;
      this.startEye(this.body.tau);
    }
    this.revision++;
    return { ok: true };
  }

  running(): HoleRun {
    const items = this.items.map(({ spec, past, ...rest }): SavedItem => {
      void spec; // it is in the setup
      return { ...structuredClone(rest), past: Float64Array.from(past) };
    });
    const { stepIndex, T, held, ended, horizonTau } = this;
    return { stepIndex, T, eye: { held, body: structuredClone(this.body), E: this.eyeEnergy, drift: this.eyeDrift, horizonTau, ended }, items };
  }

  /** Continue from a saved run of the setup that is loaded. */
  resume(run: unknown): boolean {
    const r = run as Partial<HoleRun> | null;
    const e = r?.eye;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || r.stepIndex! < 0 || !Number.isFinite(r.T) || !e || !isBody(e.body)) return false;
    if (![e.E, e.drift].every(Number.isFinite) || !(e.horizonTau === null || Number.isFinite(e.horizonTau))) return false;
    if (typeof e.held !== 'boolean' || typeof e.ended !== 'boolean' || (e.held && norm(e.body.x) <= 2)) return false;
    if (!Array.isArray(r.items) || r.items.length !== this.items.length || !r.items.every((i, k) => isItem(i, this.items[k]!.spec.kind))) return false;
    if (new Set(r.items.map((i) => i.id)).size !== r.items.length) return false;
    this.stepIndex = r.stepIndex!;
    this.T = r.T!;
    this.held = e.held;
    this.ended = e.ended;
    this.horizonTau = e.horizonTau;
    this.body = structuredClone(e.body);
    this.eyeEnergy = e.E;
    this.eyeDrift = e.drift;
    this.items = r.items.map((i, k) => ({ ...structuredClone({ ...i, past: null }), spec: this.items[k]!.spec, past: [...i.past] }));
    this.nextId = 1 + Math.max(0, ...this.items.map((i) => i.id));
    this.revision++;
    return true;
  }
}

/** A start that is possible, inside the limits; null if there is none at this place. */
function tidy(s: ItemSpec): ItemSpec | null {
  if (!isSpec(s) || !(s.r > 2) || (s.kind === 'held' && s.r < MIN_R)) return null;
  const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  return { kind: s.kind, r: Math.min(MAX_R, s.r), phi: turn(s.phi), speed: s.kind === 'light' ? 1 : s.kind === 'held' ? 0 : Math.min(MAX_SPEED, Math.max(0, s.speed)), angle: turn(s.angle) };
}

const isSpec = (i: unknown): i is ItemSpec => {
  const s = i as Partial<ItemSpec> | null;
  return !!s && typeof s === 'object' && ['held', 'body', 'light'].includes(s.kind as string) && [s.r, s.phi, s.speed, s.angle].every(Number.isFinite);
};

const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

const isBody = (b: unknown): b is FallingBody => {
  const s = b as Partial<FallingBody> | null;
  return !!s && typeof s === 'object' && isVec(s.x) && norm(s.x) >= 0.99 * CENTRE && isVec(s.p) && Number.isFinite(s.T) && Number.isFinite(s.tau);
};

function isItem(i: unknown, kind: ItemSpec['kind']): i is SavedItem {
  const s = i as Partial<SavedItem> | null;
  if (!s || typeof s !== 'object' || !Number.isSafeInteger(s.id) || s.id! < 1 || !['moving', 'centre', 'far'].includes(s.state as string)) return false;
  if (![s.since, s.tau, s.swept, s.rMin, s.rMax, s.E, s.L, s.drift, s.lapRound, s.lap?.swept, s.lap?.T, s.lap?.tau, s.lap?.rMin, s.lap?.rMax].every(Number.isFinite)) return false;
  if (s.lapRate !== null && !Number.isFinite(s.lapRate)) return false;
  if (!Array.isArray(s.closest) || s.closest.length > 50 || !s.closest.every(Number.isFinite)) return false;
  if (!(s.past instanceof Float64Array) || s.past.length === 0 || s.past.length % PAST !== 0 || s.past.length > 1.2 * PAST * PAST_ENTRIES || !s.past.every(Number.isFinite)) return false;
  if ((kind === 'body') !== (s.body !== null) || (kind === 'light') !== (s.light !== null)) return false;
  const l = s.light;
  return (kind !== 'body' || isBody(s.body)) && (kind !== 'light' || (!!l && typeof l === 'object' && isVec(l.x) && isVec(l.k) && Number.isFinite(l.T)));
}
