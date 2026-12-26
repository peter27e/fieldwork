import type { Region } from '../../../physics/core/region';
import { dual, roundSpeed, woundMass2, woundSpectrum, type Wound } from '../../../physics/strings/circle';
import { running, runningSlope, type Vibration } from '../../../physics/strings/swing';
import { CIRCLE_CHALLENGES, CIRCLE_PRESETS, MORE, RHO, TOP, WHOLE, type CircleExperiment } from './circleModel';
import { clamp, entry, isNumber, no, OK, type ActionResult } from './common';

/** Local unit: √α′, the length of a string. */
export const CIRCLE_REGION: Region = { center: [0, 0, 0], halfSize: 5, worldPerUnit: 1 };
/** A step, in √α′/c. */
export const STEP = 1 / 128;
const TAU = 2 * Math.PI;

/** The circle, or its partner: the same string at radius 1/R, with momentum and winding exchanged. */
export type Which = 0 | 1;

export interface CircleSetup extends CircleExperiment {
  v: 1;
  challenge: string | null;
}

/** A spot of the string on its tube: along it (√α′), and round it. */
export interface Spot {
  along: number;
  angle: number;
}

/** What makes up the mass: α′·M² = momentum + winding + vibration − 4. */
export interface Parts {
  momentum: number;
  winding: number;
  vibration: number;
}

export interface CircleRun {
  stepIndex: number;
  /** Step of the last change, and where the string was then: its own time, and how far it had gone round on both sides. */
  since: number;
  tau: number;
  round: [number, number];
}

/** One closed string with one direction of space rolled up, told in two ways at once: with the circle and with its partner. No view. */
export class CircleSim {
  setup!: Readonly<CircleExperiment>;
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  /** Counts every change except the passing of time. */
  revision = 0;
  private start: Omit<CircleRun, 'stepIndex'> = { since: 0, tau: 0, round: [0, 0] };
  private list: { rho: number; rungs: { mass2: number; states: Wound[] }[] } | null = null;

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('spiral');
  }

  // ------------------------------------------------------------------ the state
  radius(side: Which): number {
    return side === 0 ? this.setup.rho : 1 / this.setup.rho;
  }

  state(side: Which): Wound {
    const { n, w, more } = this.setup;
    const s = { n, w, N: Math.max(n * w, 0) + more, Nt: Math.max(-n * w, 0) + more };
    return side === 0 ? s : dual(s);
  }

  /** α′·M², the same on both sides. */
  mass2(): number {
    return woundMass2(this.state(0), this.setup.rho);
  }

  parts(side: Which): Parts {
    const { n, w, N, Nt } = this.state(side);
    const R = this.radius(side);
    return { momentum: (n / R) ** 2, winding: (w * R) ** 2, vibration: 2 * (N + Nt) };
  }

  /** All masses there are with this circle, up to `TOP`, and the states that have them. */
  rungs(): readonly { mass2: number; states: Wound[] }[] {
    const { rho } = this.setup;
    if (this.list?.rho !== rho) this.list = { rho, rungs: woundSpectrum(rho, TOP) };
    return this.list.rungs;
  }

  /** The own rung, or −1 above the top. */
  rung(): number {
    return this.rungs().findIndex((r) => r.states.some((s) => this.is(s)));
  }

  private is(s: Wound): boolean {
    const own = this.state(0);
    return s.n === own.n && s.w === own.w && s.N === own.N;
  }

  // ------------------------------------------------------------------ changes
  /** The string goes on from where it is. */
  private change(next: CircleExperiment): ActionResult {
    if (this.setup) this.start = { since: this.stepIndex, ...this.phase() };
    this.setup = next;
    this.revision++;
    return OK;
  }

  set(patch: Partial<CircleExperiment>): ActionResult {
    const e = { ...this.setup, ...patch };
    if (![e.rho, e.n, e.w, e.more].every(isNumber)) return no('This is not a number.');
    // + 0: no −0
    const whole = (x: number, lo: number, hi: number): number => Math.round(clamp(x, [lo, hi])) + 0;
    return this.change({ rho: clamp(e.rho, RHO), n: whole(e.n, -WHOLE, WHOLE), w: whole(e.w, -WHOLE, WHOLE), more: whole(e.more, 0, MORE) });
  }

  /** The partner becomes the circle. */
  swap(): void {
    const { rho, n, w, more } = this.setup;
    this.change({ rho: 1 / rho, n: w, w: n, more });
    this.start.round.reverse();
  }

  /** The next state on this rung of the ladder. */
  pick(rung: number): ActionResult {
    if (this.challenge) return no('In a challenge you find it yourself.');
    const states = this.rungs()[rung]?.states.filter((s) => Math.max(Math.abs(s.n), Math.abs(s.w)) <= WHOLE && Math.min(s.N, s.Nt) <= MORE) ?? [];
    if (states.length === 0) return no('The sliders do not go as far as this state.');
    const { n, w, N, Nt } = states[(states.findIndex((s) => this.is(s)) + 1) % states.length]!;
    return this.set({ n, w, more: Math.min(N, Nt) });
  }

  // ------------------------------------------------------------------ time and motion
  /** In √α′/c, `part` of a step from now. */
  time(part = 0): number {
    return (this.stepIndex + part) * STEP;
  }

  step(direction: 1 | -1): void {
    this.stepIndex += direction;
  }

  reset(): void {
    this.stepIndex = 0;
    this.start = { since: 0, tau: 0, round: [0, 0] };
    this.revision++;
  }

  /** Energy of the moving string in 1/√α′, without the part of quantum theory that is there at rest. */
  energy(): number {
    const { momentum, winding, vibration } = this.parts(0);
    return Math.sqrt(momentum + winding + vibration);
  }

  /** How fast it goes round, in c. */
  speed(side: Which): number {
    return roundSpeed(this.state(side), this.radius(side));
  }

  private phase(part = 0): { tau: number; round: [number, number] } {
    const { start } = this;
    const E = this.energy();
    const passed = (this.stepIndex - start.since + part) * STEP;
    const round = ([0, 1] as const).map((side) => start.round[side] + (this.speed(side) * passed) / this.radius(side)) as [number, number];
    return { tau: start.tau + (E > 0 ? passed / E : 0), round };
  }

  /** Vibrations along the tube. What momentum and winding ask for is one quantum of a high overtone; the further pairs are of the lowest. */
  private waves(): Vibration[] {
    const { N, Nt } = this.state(0);
    const { more } = this.setup;
    return ([['left', N - more], ['right', Nt - more]] as const).flatMap(([side, n]) => {
      const lowest = more + (n === 1 ? 1 : 0);
      return [...(lowest > 0 ? [{ side, n: 1, turn: 0 as const, count: lowest }] : []), ...(n > 1 ? [{ side, n, turn: 0 as const, count: 1 }] : [])];
    });
  }

  /** The string on one of the tubes, as a function of σ from 0 to 2π. Wound against σ, so that N − Ñ = n·w keeps it from sliding along itself. */
  string(side: Which, part = 0): (sigma: number) => Spot {
    const { tau, round } = this.phase(part);
    const waves = this.waves();
    const { w } = this.state(side);
    return (sigma) => ({ along: running(waves, false, 'left', sigma + tau)[2] + running(waves, false, 'right', sigma - tau)[2], angle: round[side] - w * sigma });
  }

  place(side: Which, sigma: number, part = 0): Spot {
    return this.string(side, part)(sigma);
  }

  /** The largest difference between the masses on both sides; and for the moving string: how much it slides along itself, and its energy added up along it. All relative. */
  checks(): { ladders: number; slide: number; energy: number } {
    let ladders = 0;
    for (const { states } of this.rungs()) {
      for (const s of states) {
        const size = 4 + (s.n / this.radius(0)) ** 2 + (s.w * this.radius(0)) ** 2 + 2 * (s.N + s.Nt);
        ladders = Math.max(ladders, Math.abs(woundMass2(s, this.radius(0)) - woundMass2(dual(s), this.radius(1))) / size);
      }
    }
    const E2 = this.energy() ** 2;
    const waves = this.waves();
    const { tau } = this.phase();
    const spots = 64;
    let [slide, energy] = [0, 0];
    for (const side of [0, 1] as const) {
      const { n, w } = this.state(side);
      const R = this.radius(side);
      const [p, stretch] = [n / R, -w * R];
      let [along, sum] = [p * stretch, p * p + stretch * stretch];
      for (let i = 0; i < spots; i++) {
        const s = (TAU * i) / spots;
        const [l, r] = [runningSlope(waves, false, 'left', s + tau)[2], runningSlope(waves, false, 'right', s - tau)[2]];
        along += ((l - r) * (l + r)) / spots;
        sum += ((l - r) ** 2 + (l + r) ** 2) / spots;
      }
      slide = Math.max(slide, Math.abs(along) / Math.max(1, E2));
      energy = Math.max(energy, Math.abs(sum - E2) / Math.max(1, E2));
    }
    return { ladders, slide, energy };
  }

  // ------------------------------------------------------------------ setups and challenges
  private load(e: CircleExperiment, challenge: string | null): boolean {
    this.challenge = challenge;
    this.setup = e;
    this.reset();
    return true;
  }

  loadPreset(id: string): boolean {
    const p = entry(CIRCLE_PRESETS, id);
    return p !== undefined && this.load(p, null);
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = entry(CIRCLE_CHALLENGES, id);
    return c !== undefined && this.load(c, id);
  }

  status(): { met: boolean; text: string } {
    const { rho, w } = this.setup;
    const { N, Nt } = this.state(0);
    const short = (x: number): string => String(Number(x.toFixed(2))).replace('-', '−');
    if (this.challenge === 'own') return { met: Math.abs(Math.log(rho)) < 0.005, text: `Circle ${short(rho)} √α′, partner ${short(1 / rho)} √α′ · needed: the same` };
    if (this.challenge !== 'massless') return { met: false, text: '' };
    const mass2 = this.mass2();
    const vibrates = N + Nt > 0;
    return { met: w !== 0 && vibrates && Math.abs(mass2) < 0.005, text: `α′M² = ${short(mass2)}, ${w === 0 ? 'not wound' : 'wound'}, ${vibrates ? 'vibrates' : 'does not vibrate'} · needed: 0, wound, vibrates` };
  }

  /** Called by the host after a change. */
  judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): CircleSetup {
    return { v: 1, ...this.setup, challenge: this.challenge };
  }

  /** Load a setup; the string goes on from where it is. Refuses anything that is not one and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<CircleSetup> | null;
    if (!s || typeof s !== 'object' || s.v !== 1 || ![s.rho, s.n, s.w, s.more].every(isNumber)) return no('This save is not a string on a circle.');
    this.set({ rho: s.rho!, n: s.n!, w: s.w!, more: s.more! });
    this.challenge = entry(CIRCLE_CHALLENGES, s.challenge) ? s.challenge! : null;
    return OK;
  }

  running(): CircleRun {
    const { since, tau, round } = this.start;
    return { stepIndex: this.stepIndex, since, tau, round: [...round] };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<CircleRun> | null;
    if (!r || !Number.isSafeInteger(r.stepIndex) || !Number.isSafeInteger(r.since) || !isNumber(r.tau) || !Array.isArray(r.round) || r.round.length !== 2 || !r.round.every(isNumber)) return false;
    this.stepIndex = r.stepIndex!;
    this.start = { since: r.since!, tau: r.tau, round: [r.round[0], r.round[1]] };
    this.revision++;
    return true;
  }
}
