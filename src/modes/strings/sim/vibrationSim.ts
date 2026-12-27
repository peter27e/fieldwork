import type { Region } from '../../../physics/core/region';
import { add, dot, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { closedMass2, openMass2, statesAt, statesBySpin } from '../../../physics/strings/spectrum';
import { levelsOf, running, runningSlope, spinOf, type Vibration } from '../../../physics/strings/swing';
import { clamp, entry, isNumber, no, OK, type ActionResult } from './common';
import {
  CRITICAL, DIMENSIONS, KINDS, MAX_LEVEL, OVERTONES, SIDES, TURNS, VIBRATION_CHALLENGES, VIBRATION_PRESETS, type ParticleKind, type Side, type Turn, type VibrationExperiment,
} from './vibrationModel';

/** Local unit: √α′, the length of a string. */
export const VIBRATION_REGION: Region = { center: [0, 0, 0], halfSize: 5, worldPerUnit: 1 };
/** Steps in one period of the lowest overtone. */
export const PERIOD_STEPS = 1024;
const TAU = 2 * Math.PI;

export interface VibrationSetup extends VibrationExperiment {
  v: 1;
  challenge: string | null;
}

/** One level: its mass (α′·M²) and its number of states, also by spin from −N to N (open) or −2N to 2N (closed). */
export interface Rung {
  level: number;
  mass2: number;
  states: number;
  spins: number[];
}

/** One quantum string: which vibrations it has decides which particle it is. The motion is the classical one with the same level and spin. No view. */
export class VibrationSim {
  setup!: Readonly<VibrationExperiment>;
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  /** Counts every change except the passing of time. */
  revision = 0;
  private rungs: { key: string; list: Rung[] } | null = null;

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('propeller');
  }

  private change(next: Partial<VibrationExperiment>): ActionResult {
    this.setup = { ...this.setup, ...next };
    this.revision++;
    return OK;
  }

  // ------------------------------------------------------------------ the state
  /** N of the wave to the left and Ñ of the one to the right (0 for an open string, which has only one). */
  levels(): [number, number] {
    return levelsOf(this.setup.vibrations);
  }

  /** No place on a closed string is special. That is so only if both waves have the same level; otherwise it is no state at all. */
  matched(): boolean {
    const [N, Nt] = this.levels();
    return this.setup.open || N === Nt;
  }

  /** α′·M², or null if it is no state. */
  mass2(): number | null {
    const [N, Nt] = this.levels();
    const { open, dimensions } = this.setup;
    return this.matched() ? (open ? openMass2(N, dimensions) : closedMass2(N, Nt, dimensions)) : null;
  }

  /** Spin in the plane one sees. */
  spin(): number {
    return spinOf(this.setup.vibrations);
  }

  /** How many states have this mass. */
  states(): number | null {
    return this.matched() ? this.ladder()[this.levels()[0]]!.states : null;
  }

  kind(): ParticleKind {
    if (!this.matched()) return 'unmatched';
    const { open, dimensions } = this.setup;
    const [N] = this.levels();
    if (N === 0) return 'tachyon';
    if (N > 1) return 'heavy';
    if (dimensions !== CRITICAL) return 'misfit';
    const spin = Math.abs(this.spin());
    if (open) return spin === 1 ? 'photon' : 'scalar';
    return spin === 2 ? 'graviton' : spin === 1 ? 'hiddenPhoton' : this.setup.vibrations.some((v) => v.turn === 0) ? 'hiddenScalar' : 'dilaton';
  }

  /** All levels, from the lightest. */
  ladder(): Rung[] {
    const { open, dimensions } = this.setup;
    const key = `${open} ${dimensions}`;
    if (this.rungs?.key !== key) {
      const d = dimensions - 2;
      const list = Array.from({ length: MAX_LEVEL + 1 }, (_, level): Rung => {
        const one = statesBySpin(level, d);
        const n = statesAt(level, d);
        if (open) return { level, mass2: openMass2(level, dimensions), states: n, spins: one };
        // any state of one wave with any of the other
        const spins = new Array<number>(4 * level + 1).fill(0);
        one.forEach((a, i) => one.forEach((b, j) => (spins[i + j] = spins[i + j]! + a * b)));
        return { level, mass2: closedMass2(level, level, dimensions), states: n * n, spins };
      });
      this.rungs = { key, list };
    }
    return this.rungs.list;
  }

  // ------------------------------------------------------------------ building
  count(side: Side, n: number, turn: Turn): number {
    return this.setup.vibrations.find((v) => v.side === side && v.n === n && v.turn === turn)?.count ?? 0;
  }

  /** `by` more quanta of one vibration, or fewer. */
  add(side: Side, n: number, turn: Turn, by: number): ActionResult {
    if (!SIDES.includes(side) || !TURNS.includes(turn) || !Number.isSafeInteger(n) || n < 1 || n > OVERTONES || !Number.isSafeInteger(by)) return no('There is no such vibration.');
    const { open, dimensions, vibrations } = this.setup;
    if (open && side === 'right') return no('An open string has one wave: its ends throw it back.');
    if (turn === 0 && dimensions === 4) return no('With four dimensions there is no hidden direction.');
    const count = this.count(side, n, turn) + by;
    if (count < 0) return no('This vibration is not there.');
    const others = vibrations.filter((v) => !(v.side === side && v.n === n && v.turn === turn));
    const next = count === 0 ? others : [...others, { side, n, turn, count }];
    if (levelsOf(next).some((N) => N > MAX_LEVEL)) return no(`The ladder ends here: at most level ${MAX_LEVEL} per wave.`);
    return this.change({ vibrations: inOrder(next) });
  }

  clear(): void {
    this.change({ vibrations: [] });
  }

  /** The motion goes on: an open string is a closed one that lies on itself. */
  setOpen(open: boolean): ActionResult {
    if (typeof open !== 'boolean') return no('A string is open or closed.');
    if (open === this.setup.open) return OK;
    const one = this.setup.vibrations.filter((v) => v.side === 'left');
    return this.change({ open, vibrations: open ? one : [...one, ...one.map((v) => ({ ...v, side: 'right' as const }))] });
  }

  setDimensions(D: number): ActionResult {
    if (!isNumber(D)) return no('A number of dimensions is a number.');
    const dimensions = Math.round(clamp(D, DIMENSIONS));
    return this.change({ dimensions, ...(dimensions === 4 && { vibrations: this.setup.vibrations.filter((v) => v.turn !== 0) }) });
  }

  /** A simple state with this level and spin. */
  build(level: number, spin: number): ActionResult {
    if (this.challenge) return no('In a challenge you build it yourself.');
    const none = no('There is no such state.');
    if (!(level <= MAX_LEVEL)) return none;
    const { open, dimensions } = this.setup;
    const hidden = dimensions > 4;
    if (open) {
      const one = simple(level, spin, hidden);
      return one ? this.change({ vibrations: inOrder(one) }) : none;
    }
    // shared out as evenly as it can be
    const shares = Array.from({ length: 2 * level + 1 }, (_, i) => i - level).sort((a, b) => Math.abs(2 * a - spin) - Math.abs(2 * b - spin));
    for (const J of shares) {
      const [a, b] = [simple(level, J, hidden), simple(level, spin - J, hidden)];
      if (a && b) return this.change({ vibrations: inOrder([...a, ...b.map((v) => ({ ...v, side: 'right' as const }))]) });
    }
    return none;
  }

  // ------------------------------------------------------------------ time and motion
  /** In periods of the lowest overtone, `part` of a step from now. */
  time(part = 0): number {
    return (this.stepIndex + part) / PERIOD_STEPS;
  }

  step(direction: 1 | -1): void {
    this.stepIndex += direction;
  }

  reset(): void {
    this.stepIndex = 0;
    this.revision++;
  }

  /** Where the string ends: σ runs from 0 to π (open) or to 2π, where a closed one is back at its beginning. */
  length(): number {
    return this.setup.open ? Math.PI : TAU;
  }

  /** The time as an angle of the lowest overtone. */
  angle(part = 0): number {
    return TAU * this.time(part);
  }

  /** The spot σ in units of √α′: two directions one sees and a hidden one. */
  place(sigma: number, part = 0): Vec3 {
    const { open, vibrations } = this.setup;
    const t = this.angle(part);
    return add(running(vibrations, open, 'left', sigma + t), running(vibrations, open, 'right', sigma - t));
  }

  velocityOf(sigma: number, part = 0): Vec3 {
    return sub(...this.slopes(sigma, part));
  }

  private slopes(sigma: number, part = 0): [Vec3, Vec3] {
    const { open, vibrations } = this.setup;
    const t = this.angle(part);
    return [runningSlope(vibrations, open, 'left', sigma + t), runningSlope(vibrations, open, 'right', sigma - t)];
  }

  /** Level and spin added up along the string as it moves now, against those of the state; relative to the level. */
  checks(): { levels: number; spin: number } {
    const n = 64;
    const both = this.setup.open;
    let [l, r, spin] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      // once round: an open string is passed there and back
      const s = (TAU * i) / n;
      const v = this.velocityOf(s);
      const x = this.place(s);
      const along = add(...this.slopes(s));
      // the two waves, taken from what the string does: Ẋ + X′ and Ẋ − X′
      const [a, b] = [scale(add(v, along), 0.5), scale(sub(v, along), 0.5)];
      l += dot(a, a) / n;
      r += dot(b, b) / n;
      spin += (x[0] * v[1] - x[1] * v[0]) / n;
    }
    const [N, Nt] = this.levels();
    const size = Math.max(1, N, Nt);
    return { levels: Math.max(Math.abs(l - N), Math.abs(r - (both ? N : Nt))) / size, spin: Math.abs(spin / (both ? 2 : 1) - this.spin()) / size };
  }

  // ------------------------------------------------------------------ setups and challenges
  private load(e: VibrationExperiment, challenge: string | null): boolean {
    this.challenge = challenge;
    this.stepIndex = 0;
    this.change(e);
    return true;
  }

  loadPreset(id: string): boolean {
    const p = entry(VIBRATION_PRESETS, id);
    return p !== undefined && this.load(p, null);
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = entry(VIBRATION_CHALLENGES, id);
    return c !== undefined && this.load(c, id);
  }

  status(): { met: boolean; text: string } {
    if (this.challenge !== 'graviton') return { met: false, text: '' };
    const mass2 = this.mass2();
    if (mass2 === null) return { met: false, text: `This is no particle yet: level ${this.levels().join(' to the left, ')} to the right` };
    const spin = Math.abs(this.spin());
    return { met: this.kind() === 'graviton', text: `α′M² = ${Number(mass2.toFixed(3))}, spin ${spin} · needed: 0 and 2` };
  }

  /** Called by the host after a change. */
  judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): VibrationSetup {
    return structuredClone({ v: 1 as const, ...this.setup, challenge: this.challenge });
  }

  /** Load a setup; the clock runs on. Refuses anything that is not one and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<VibrationSetup> | null;
    const bad = no('This save is not a vibrating string.');
    if (!s || typeof s !== 'object' || s.v !== 1 || typeof s.open !== 'boolean' || !isNumber(s.dimensions) || !Array.isArray(s.vibrations)) return bad;
    const dimensions = Math.round(clamp(s.dimensions, DIMENSIONS));
    const vibrations: Vibration[] = [];
    for (const v of s.vibrations as (Partial<Vibration> | null)[]) {
      const kind = KINDS.find((k) => k.side === v?.side && k.n === v.n && k.turn === v.turn);
      if (!kind || !Number.isSafeInteger(v!.count) || v!.count! < 1 || vibrations.some((x) => x.side === kind.side && x.n === kind.n && x.turn === kind.turn)) return bad;
      if ((s.open && kind.side === 'right') || (dimensions === 4 && kind.turn === 0)) return bad;
      vibrations.push({ ...kind, count: v!.count! });
    }
    if (levelsOf(vibrations).some((N) => N > MAX_LEVEL)) return bad;
    this.challenge = entry(VIBRATION_CHALLENGES, s.challenge) ? s.challenge! : null;
    return this.change({ open: s.open, dimensions, vibrations: inOrder(vibrations) });
  }

  running(): { stepIndex: number } {
    return { stepIndex: this.stepIndex };
  }

  resume(run: unknown): boolean {
    const at = (run as { stepIndex?: unknown } | null)?.stepIndex;
    if (!Number.isSafeInteger(at)) return false;
    this.stepIndex = at as number;
    this.revision++;
    return true;
  }
}

/** In the order of `KINDS`, so that the same state is always written the same way. */
const inOrder = (v: readonly Vibration[]): Vibration[] => KINDS.flatMap((k) => v.filter((x) => x.side === k.side && x.n === k.n && x.turn === k.turn));

/** A wave with this level and spin, or null if there is none. The highest overtones come first, so it needs few quanta. */
function simple(level: number, spin: number, hidden: boolean): Vibration[] | null {
  const kinds = KINDS.filter((k) => k.side === 'left' && (hidden || k.turn !== 0)).reverse();
  const go = (i: number, N: number, J: number): Vibration[] | null => {
    if (N === 0) return J === 0 ? [] : null;
    const k = kinds[i];
    if (!k) return null;
    for (let count = Math.floor(N / k.n); count >= 0; count--) {
      const rest = go(i + 1, N - count * k.n, J - count * k.turn);
      if (rest) return count > 0 ? [{ ...k, count }, ...rest] : rest;
    }
    return null;
  };
  return go(0, level, spin);
}
