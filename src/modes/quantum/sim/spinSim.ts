import { nextRandom, randomState, type RandomState } from '../../../physics/core/random';
import type { Region } from '../../../physics/core/region';
import type { Vec3 } from '../../../physics/core/vec3';
import { blochVector, fieldAt, measureSpin, probabilityUp, rabi, spinStep, spinUpAlong, type SpinField, type Spinor } from '../../../physics/quantum/spin';
import { GAMMA_E } from '../../../physics/quantum/units';
import {
  FLIP_FIELD, FLIP_SHARE, MAX_B0, MAX_B1, MAX_MHZ, MAX_PULSE, MAX_PULSES, SPIN_CHALLENGES, SPIN_DT, SPIN_PRESETS, type Drive, type SpinExperiment,
} from './spinModel';
import type { ActionResult } from './waveSim';

/** Local unit: the radius of the sphere of directions. It is a map of the state, not a place, so its size is free. */
export const SPIN_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 2, worldPerUnit: 4 };

/** Points of the path kept for the picture: one per TRAIL_EVERY steps. */
export const TRAIL_POINTS = 900;
export const TRAIL_EVERY = 4;

export interface SpinSetup extends SpinExperiment {
  v: 1;
  challenge: string | null;
}

/** Results of many measurements of the same state along the same axis. */
export interface Tally {
  up: number;
  down: number;
}

export interface SpinRun {
  stepIndex: number;
  state: Spinor;
  /** First and last step (exclusive) of each pulse that was sent. */
  pulses: [number, number][];
  /** Results of the single measurements in this run, +1 or −1. */
  results: number[];
  tally: Tally;
  tallyOf: string;
  /** Steps taken since t = 0, back and forth. */
  steps: number;
  /** Something other than the present settings made the state what it is: a field changed on the way, or a measurement. */
  touched: boolean;
  /** Any setting was changed during the run, or the spin measured. */
  altered: boolean;
  /** Null while the turning field works. */
  energyStart: number | null;
  trail: Float64Array;
  random: number;
}

/** A spin ½ in a magnetic field: a static part the player turns, a turning part (always on or in pulses), and measurements. No view. */
export class SpinSim {
  start: Vec3 = [0, 0, 1];
  b0: Vec3 = [0, 0, 1];
  drive: Drive = { ...SPIN_PRESETS.resonance!.drive };
  axis: Vec3 = [0, 0, 1];
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  state: Spinor = [1, 0, 0, 0];
  pulses: [number, number][] = [];
  results: number[] = [];
  tally: Tally = { up: 0, down: 0 };
  /** The path: x, y, z of the direction and the step it belongs to, the newest last. */
  trail: number[] = [];
  /** Counts every change except the passing of time. */
  revision = 0;
  private touched = false;
  private steps = 0;
  private altered = false;
  /** The state and axis that the tally belongs to. */
  private tallyOf = '';
  /** Energy when the field last changed; NaN while the turning field works. */
  private energyStart = 0;
  private random: RandomState;

  constructor(readonly region: Region, seed: number, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.random = randomState(seed);
    this.loadPreset('resonance');
  }

  // ------------------------------------------------------------------ time
  time(): number {
    return this.stepIndex * SPIN_DT;
  }

  /** The turning field during the step that begins at step i. */
  driven(i = this.stepIndex): boolean {
    return this.drive.b1 > 0 && (this.drive.always || this.pulses.some(([a, b]) => i >= a && i < b));
  }

  private field(on: boolean): SpinField {
    return { b0: this.b0, b1: on ? this.drive.b1 : 0, w: (2 * Math.PI * this.drive.mhz) / 1000, phase: 0 };
  }

  /** Magnetic field now, mT: static and turning part. */
  fields(): { b0: Vec3; b1: Vec3; on: boolean } {
    const all = fieldAt({ ...this.field(true), b0: [0, 0, 0] }, this.time());
    return { b0: this.b0, b1: all, on: this.driven() };
  }

  /** One step forwards or back. A step back undoes a step exactly up to rounding: it turns by the same angle about the same axis. */
  step(direction: 1 | -1): void {
    const i = direction === 1 ? this.stepIndex : this.stepIndex - 1;
    const before = this.driven(i - direction);
    const on = this.driven(i);
    if (on !== before) this.energyStart = NaN;
    this.state = spinStep(this.state, this.field(on), this.time(), direction * SPIN_DT);
    this.stepIndex += direction;
    this.steps++;
    if (this.stepIndex % TRAIL_EVERY === 0) this.mark();
    if (Number.isNaN(this.energyStart) && !on) this.energyStart = this.energy();
    this.judge();
  }

  private mark(): void {
    this.trail.push(...blochVector(this.state), this.stepIndex);
    if (this.trail.length > 4 * TRAIL_POINTS) this.trail.splice(0, this.trail.length - 4 * TRAIL_POINTS);
  }

  /** The same spin again from t = 0, before any pulse or measurement. The tally stays while it still describes this state. */
  reset(): void {
    this.stepIndex = 0;
    this.state = spinUpAlong(this.start);
    this.pulses = [];
    this.results = [];
    this.trail = [];
    this.mark();
    this.touched = false;
    this.altered = false;
    this.steps = 0;
    this.energyStart = this.energy();
    this.revision++;
  }

  // ------------------------------------------------------------------ setting up
  setStart(v: Vec3): ActionResult {
    const u = unit(v);
    if (!u) return { ok: false, reason: 'A spin needs a direction.' };
    this.start = u;
    this.reset();
    return { ok: true };
  }

  /** The static field, also while the spin is turning. */
  setField(b: Vec3): ActionResult {
    if (!b.every(Number.isFinite)) return { ok: false, reason: 'That is not a field.' };
    const l = Math.hypot(...b);
    const f = l > MAX_B0 ? MAX_B0 / l : 1;
    const next: Vec3 = [b[0] * f, b[1] * f, b[2] * f];
    if (next.every((x, k) => x === this.b0[k])) return { ok: true };
    this.b0 = next;
    this.changed(true);
    return { ok: true };
  }

  setDrive(d: Partial<Drive>): void {
    const old = this.drive;
    const next = tidyDrive({ ...old, ...d });
    if (next.b1 === old.b1 && next.mhz === old.mhz && next.length === old.length && next.always === old.always) return;
    this.drive = next;
    // before the first pulse the settings of a pulse have done nothing to the spin yet
    this.changed(old.always || next.always || this.pulses.length > 0);
  }

  setAxis(v: Vec3): ActionResult {
    const u = unit(v);
    if (!u) return { ok: false, reason: 'An axis needs a direction.' };
    this.axis = u;
    this.revision++;
    return { ok: true };
  }

  /** A field that changes during the run: the energy starts anew, and what needs an untouched run no longer applies. */
  private changed(acts: boolean): void {
    if (this.stepIndex !== 0) {
      this.altered = true;
      if (acts) this.touched = true;
    }
    this.energyStart = this.energy();
    this.revision++;
  }

  /** Send a pulse of the set length, beginning now. */
  pulse(): ActionResult {
    if (this.drive.always) return { ok: false, reason: 'The turning field is on all the time. Switch it to pulses first.' };
    if (this.drive.b1 === 0) return { ok: false, reason: 'The turning field has the size 0.' };
    if (this.driven()) return { ok: false, reason: 'A pulse is still running.' };
    if (this.pulses.length >= MAX_PULSES) return { ok: false, reason: `${MAX_PULSES} pulses are the limit in one run. Press R to start again.` };
    this.pulses.push([this.stepIndex, this.stepIndex + Math.max(1, Math.round(this.drive.length / SPIN_DT))]);
    this.revision++;
    return { ok: true };
  }

  loadPreset(id: string): boolean {
    const p = SPIN_PRESETS[id];
    if (!p) return false;
    this.challenge = null;
    this.setUp(p);
    return true;
  }

  private setUp(p: SpinExperiment): void {
    this.start = [...p.start];
    this.b0 = [...p.b0];
    this.drive = { ...p.drive };
    this.axis = [...p.axis];
    this.tally = { up: 0, down: 0 };
    this.tallyOf = '';
    this.reset();
  }

  // ------------------------------------------------------------------ what follows from the state
  direction(): Vec3 {
    return blochVector(this.state);
  }

  norm(): number {
    return this.state.reduce((s, x) => s + x * x, 0);
  }

  /** What rounding can do to the length: at most 16 units in the last place per step, and equal steps round alike, so it adds up. */
  normLimit(): number {
    return Math.max(1e-10, 16 * Number.EPSILON * this.steps);
  }

  /** Chance to find the spin with the axis. */
  chance(axis: Vec3 = this.axis): number {
    return probabilityUp(this.state, axis);
  }

  /** ⟨H⟩/ħ in rad/ns, in the static field alone. */
  energy(): number {
    const s = this.direction();
    return 0.5 * GAMMA_E * (s[0] * this.b0[0] + s[1] * this.b0[1] + s[2] * this.b0[2]);
  }

  /** Change of the energy since the field last changed, relative to ½γB; null while the turning field works on the spin. */
  energyDrift(): number | null {
    const scale = 0.5 * GAMMA_E * Math.hypot(...this.b0);
    if (this.driven() || scale === 0 || Number.isNaN(this.energyStart)) return null;
    return (this.energy() - this.energyStart) / scale;
  }

  /** Rabi's formula for the chance of ↓ right now, where it applies: from ↑, static field along z, drive untouched since t = 0. */
  formula(): number | null {
    const alongZ = this.b0[0] === 0 && this.b0[1] === 0;
    if (!this.drive.always || this.altered || this.pulses.length > 0 || !alongZ || this.start[2] !== 1) return null;
    return rabi(this.b0[2], this.drive.b1, (2 * Math.PI * this.drive.mhz) / 1000, this.time());
  }

  // ------------------------------------------------------------------ measuring
  /** One measurement along the axis: with it (+1) or against it (−1). The spin points along the answer afterwards. */
  measure(): 1 | -1 {
    const { outcome, state } = measureSpin(this.state, this.axis, nextRandom(this.random));
    this.state = state;
    this.results.push(outcome);
    if (this.results.length > 1000) this.results.shift();
    this.mark();
    this.touched = true;
    this.altered = true;
    this.energyStart = this.energy();
    this.revision++;
    return outcome;
  }

  /** Many spins in the present state, each measured once along the axis. The tally starts anew when state or axis are others than last time. */
  repeat(count: number): void {
    const p = this.chance();
    if (!this.tallyFits()) this.tally = { up: 0, down: 0 };
    this.tallyOf = this.asked();
    for (let i = 0; i < count; i++) {
      if (nextRandom(this.random) < p) this.tally.up++;
      else this.tally.down++;
    }
    this.revision++;
  }

  private asked(): string {
    return `${this.chance().toPrecision(12)} ${this.axis.join(' ')}`;
  }

  /** The tally was measured in the present state along the present axis. */
  tallyFits(): boolean {
    return this.tallyOf === this.asked();
  }

  // ------------------------------------------------------------------ challenges
  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = SPIN_CHALLENGES[id];
    if (!c) return false;
    this.setUp(c);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge !== 'flip') return { met: false, text: '' };
    const down = 1 - this.chance([0, 0, 1]);
    const text = `Chance of ↓: ${(100 * down).toFixed(1)} % of ${100 * FLIP_SHARE} %`;
    if (this.start[2] !== 1) return { met: false, text: `${text} · the spin has to start pointing up` };
    if (this.b0[0] !== 0 || this.b0[1] !== 0 || this.b0[2] < FLIP_FIELD) return { met: false, text: `${text} · needs the field along z, at least ${FLIP_FIELD} mT` };
    if (this.drive.always) return { met: false, text: `${text} · needs pulses, not a field that is always on` };
    if (this.touched) return { met: false, text: `${text} · measured or changed on the way: press R` };
    if (this.pulses.length > 1) return { met: false, text: `${text} · one pulse only: press R` };
    if (this.pulses.length === 0) return { met: false, text: `${text} · send a pulse (T)` };
    if (this.driven() || this.stepIndex < this.pulses[0]![1]) return { met: false, text: `${text} · pulse running` };
    return { met: down >= FLIP_SHARE, text: `${text} · pulse over` };
  }

  private judge(): void {
    if (this.challenge !== 'flip' || this.passed.has('flip') || this.pulses.length === 0 || !this.status().met) return;
    this.passed.add('flip');
    this.events.passed('flip');
  }

  // ------------------------------------------------------------------ persistence
  serialize(): SpinSetup {
    return structuredClone({ v: 1, start: this.start, b0: this.b0, drive: this.drive, axis: this.axis, challenge: this.challenge } as const) as SpinSetup;
  }

  /**
   * Load a setup. With the same start the spin turns on and only the fields and the axis change (Undo of a turned field); with another one it
   * starts at t = 0. Refuses anything that is not a setup and changes nothing then.
   */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<SpinSetup> | null;
    const bad = { ok: false, reason: 'This save is not a spin.' } as const;
    if (!s || typeof s !== 'object' || s.v !== 1 || !isVec(s.start) || !isVec(s.b0) || !isVec(s.axis) || !s.drive || typeof s.drive !== 'object') return bad;
    const { b1, mhz, length } = s.drive;
    const start = unit(s.start);
    const axis = unit(s.axis);
    if (!start || !axis || ![b1, mhz, length].every(Number.isFinite)) return bad;
    const sameStart = JSON.stringify(start) === JSON.stringify(this.start);
    this.challenge = typeof s.challenge === 'string' && SPIN_CHALLENGES[s.challenge] ? s.challenge : null;
    this.axis = axis;
    const drive = tidyDrive(s.drive);
    if (JSON.stringify(s.b0) !== JSON.stringify(this.b0)) this.setField(s.b0);
    if (JSON.stringify(drive) !== JSON.stringify(this.drive)) this.setDrive(drive);
    if (!sameStart) {
      this.start = start;
      this.reset();
    }
    this.revision++;
    return { ok: true };
  }

  running(): SpinRun {
    const { stepIndex, state, pulses, results, tally, tallyOf, steps, touched, altered, energyStart, trail } = this;
    return { ...structuredClone({ stepIndex, state, pulses, results, tally, tallyOf, steps, touched, altered }), energyStart: Number.isNaN(energyStart) ? null : energyStart, trail: Float64Array.from(trail), random: this.random.s };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<SpinRun> | null;
    const count = (x: unknown): boolean => Number.isSafeInteger(x) && (x as number) >= 0;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || !Array.isArray(r.state) || r.state.length !== 4 || !r.state.every(Number.isFinite)) return false;
    if (Math.abs(r.state.reduce((s, x) => s + x * x, 0) - 1) > 1e-6) return false;
    if (!Array.isArray(r.pulses) || r.pulses.length > MAX_PULSES || !r.pulses.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isSafeInteger))) return false;
    if (!Array.isArray(r.results) || r.results.length > 1000 || !r.results.every((x) => x === 1 || x === -1)) return false;
    if (!r.tally || !count(r.tally.up) || !count(r.tally.down) || typeof r.tallyOf !== 'string' || r.tallyOf.length > 200) return false;
    if (r.energyStart !== null && !Number.isFinite(r.energyStart)) return false;
    if (!(r.trail instanceof Float64Array) || r.trail.length % 4 !== 0 || r.trail.length > 4 * TRAIL_POINTS || !r.trail.every(Number.isFinite)) return false;
    if (!count(r.random) || r.random! > 0xffffffff || !count(r.steps)) return false;
    this.steps = r.steps!;
    this.stepIndex = r.stepIndex!;
    this.state = [...r.state] as Spinor;
    this.pulses = r.pulses.map(([a, b]) => [a, b]);
    this.results = [...r.results];
    this.tally = { up: r.tally.up, down: r.tally.down };
    this.touched = r.touched === true;
    this.altered = r.altered === true;
    this.trail = [...r.trail];
    this.random.s = r.random!;
    this.tallyOf = r.tallyOf;
    this.energyStart = r.energyStart ?? NaN;
    this.revision++;
    return true;
  }
}

function unit(v: Vec3): Vec3 | null {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(l) || l < 1e-9) return null;
  return Math.abs(l - 1) < 1e-12 ? [...v] : [v[0] / l, v[1] / l, v[2] / l];
}

const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

const clamp = (x: number, hi: number): number => Math.min(hi, Math.max(0, x));

const tidyDrive = (d: Drive): Drive => ({ b1: clamp(d.b1, MAX_B1), mhz: Math.max(-MAX_MHZ, Math.min(MAX_MHZ, d.mhz)), length: clamp(d.length, MAX_PULSE), always: d.always === true });
