import { nextRandom, randomState, type RandomState } from '../../../physics/core/random';
import { gaussLegendre } from '../../../physics/core/quadrature';
import type { Region } from '../../../physics/core/region';
import type { Vec3 } from '../../../physics/core/vec3';
import { sampleIndex } from '../../../physics/quantum/sampling';
import { PositionSampler, profile, radiusHolding } from '../../../physics/quantum/atomSampling';
import { MAX_N, dipole, hydrogenEnergy, meanEnergy, meanPosition, superposition, type Component, type Quantum } from '../../../physics/quantum/hydrogen';
import {
  ATOM_CHALLENGES, ATOM_PRESETS, ATOM_STEPS_PER_SECOND, BEAT_SECONDS, MAX_ATOM_HITS, MAX_COMPONENTS, SHOWN_SHARE, SWING, SWING_OTHER, fastest, tidy,
} from './atomModel';
import type { ActionResult } from './waveSim';

/**
 * Local unit: 1/8 of the radius of the atom in the picture. Atoms from 0.6 nm to 14 nm across are magnified to the same size; `extent()`
 * gives the Bohr radii that fill the region.
 */
export const ATOM_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 8, worldPerUnit: 1 };

/** Two levels of the mixture whose energies differ: |ψ|² changes with this beat. */
export interface Beat {
  low: number;
  high: number;
  /** Atomic units of time. */
  period: number;
  /** Amplitude of the swing of the mean position at this beat, Bohr radii. 0: the picture changes, but its middle stays. */
  swing: number;
}

export interface AtomSetup {
  v: 1;
  components: Component[];
  challenge: string | null;
}

export interface AtomRun {
  stepIndex: number;
  /** The level found by a measurement of the energy. */
  level: number | null;
  /** x, y, z of each found position, Bohr radii. */
  hits: Float64Array;
  hitsAt: number;
  random: number;
}

const R_NODES = 96;
const C_NODES = 24;
const PHI_NODES = 16;

/** A hydrogen atom in a mixture of bound states: closed form, so any moment can be shown at once. No view. */
export class AtomSim {
  components: Component[] = [];
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  /** After "measure energy": only the states of this level are left. */
  level: number | null = null;
  hits: Vec3[] = [];
  /** Step at which the dots were found. */
  hitsAt = 0;
  /** Counts every change except the passing of time. */
  revision = 0;
  private random: RandomState;
  private grid: { r: Float64Array; c: Float64Array; w: Float64Array; f: Float64Array[]; z: Float64Array; s: Float64Array } | null = null;
  private derived: { extent: number; exposure: number; dt: number; beats: Beat[] } | null = null;

  constructor(readonly region: Region, seed: number, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.random = randomState(seed);
    this.loadPreset('beat');
  }

  // ------------------------------------------------------------------ time
  /** Atomic units per step: the fastest beat takes BEAT_SECONDS. */
  get dt(): number {
    return this.facts().dt;
  }

  time(): number {
    return this.stepIndex * this.dt;
  }

  step(direction: 1 | -1): void {
    this.stepIndex += direction;
  }

  /** The same mixture from t = 0, before any measurement. The dots stay: they belong to the same experiment. */
  reset(): void {
    this.stepIndex = 0;
    this.level = null;
    this.revision++;
  }

  // ------------------------------------------------------------------ state
  /** What is left of the mixture now: everything, or the level that was measured. */
  present(): Component[] {
    if (this.level === null) return this.components;
    return tidy(this.components.filter((c) => c.n === this.level));
  }

  setComponents(cs: readonly Component[]): ActionResult {
    if (cs.length === 0) return { ok: false, reason: 'An atom needs at least one state.' };
    if (cs.length > MAX_COMPONENTS) return { ok: false, reason: `At most ${MAX_COMPONENTS} states at a time.` };
    if (!cs.every(isState)) return { ok: false, reason: 'There is no such state.' };
    if (new Set(cs.map(key)).size < cs.length) return { ok: false, reason: 'That state is already in the mixture.' };
    const next = tidy(cs);
    if (next.length < cs.length) return { ok: false, reason: 'Every state needs a share above 0.' };
    this.components = next;
    this.stepIndex = 0;
    this.level = null;
    this.hits = [];
    this.grid = null;
    this.derived = null;
    this.revision++;
    this.judge();
    return { ok: true };
  }

  /** Give state i another n, l, m; l and m are moved into their range. */
  setState(i: number, q: Partial<Quantum>): ActionResult {
    const c = this.components[i];
    if (!c) return { ok: false, reason: 'There is no such state.' };
    const n = q.n ?? c.n;
    const l = Math.min(q.l ?? c.l, n - 1);
    const m = Math.max(-l, Math.min(l, q.m ?? c.m));
    if (n === c.n && l === c.l && m === c.m) return { ok: true }; // the button that is already lit: the run goes on
    return this.setComponents(this.components.map((o, j) => (j === i ? { ...o, n, l, m } : o)));
  }

  /** State i gets this probability, the others share the rest as before. */
  setShare(i: number, share: number): ActionResult {
    const c = this.components[i];
    if (!c || this.components.length < 2) return { ok: false, reason: 'A single state always has the share 1.' };
    const p = Math.max(0.01, Math.min(0.99, share));
    const now = c.re * c.re + c.im * c.im;
    const own = Math.sqrt(p / now);
    const rest = Math.sqrt((1 - p) / (1 - now));
    return this.setComponents(this.components.map((o, j) => ({ ...o, re: o.re * (j === i ? own : rest), im: o.im * (j === i ? own : rest) })));
  }

  setPhase(i: number, degrees: number): ActionResult {
    const c = this.components[i];
    if (!c) return { ok: false, reason: 'There is no such state.' };
    const a = Math.hypot(c.re, c.im);
    const p = (degrees * Math.PI) / 180;
    return this.setComponents(this.components.map((o, j) => (j === i ? { ...o, re: a * Math.cos(p), im: a * Math.sin(p) } : o)));
  }

  /** Add the lowest state that is not in the mixture yet, with an equal share. */
  addState(): ActionResult {
    if (this.components.length >= MAX_COMPONENTS) return { ok: false, reason: `At most ${MAX_COMPONENTS} states at a time.` };
    const have = new Set(this.components.map(key));
    for (let n = 1; n <= MAX_N; n++) {
      for (let l = 0; l < n; l++) {
        if (have.has(key({ n, l, m: 0 }))) continue;
        const k = this.components.length;
        const f = Math.sqrt(k / (k + 1));
        return this.setComponents([...this.components.map((c) => ({ ...c, re: c.re * f, im: c.im * f })), { n, l, m: 0, re: Math.sqrt(1 / (k + 1)), im: 0 }]);
      }
    }
    return { ok: false, reason: 'There is no such state.' };
  }

  removeState(i: number): ActionResult {
    return this.setComponents(this.components.filter((_, j) => j !== i));
  }

  loadPreset(id: string): boolean {
    const p = ATOM_PRESETS[id];
    if (!p) return false;
    this.challenge = null;
    return this.setComponents(p.components).ok;
  }

  // ------------------------------------------------------------------ what follows from the state
  private facts(): NonNullable<AtomSim['derived']> {
    if (this.derived) return this.derived;
    const cs = this.components;
    // of the largest state alone, so the picture keeps its size while shares change
    const extent = Math.max(...cs.map((c) => radiusHolding([{ ...c, re: 1, im: 0 }], SHOWN_SHARE)));
    const dt = (2 * Math.PI) / fastest(cs) / (BEAT_SECONDS * ATOM_STEPS_PER_SECOND);
    const beats: Beat[] = [];
    const levels = [...new Set(cs.map((c) => c.n))].sort((a, b) => a - b);
    for (const low of levels) {
      for (const high of levels) {
        if (high <= low) continue;
        const w = hydrogenEnergy(high) - hydrogenEnergy(low);
        beats.push({ low, high, period: (2 * Math.PI) / w, swing: this.swing(low, high) });
      }
    }
    this.derived = { extent, dt, beats, exposure: this.typicalDensity() };
    return this.derived;
  }

  /** ⟨r⟩ has the part Re(D·e^(−iωt)) at this beat; its largest length over time. */
  private swing(low: number, high: number): number {
    const D: [number, number][] = [[0, 0], [0, 0], [0, 0]];
    for (const a of this.components.filter((c) => c.n === low)) {
      for (const b of this.components.filter((c) => c.n === high)) {
        const d = dipole(a, b);
        const re = a.re * b.re + a.im * b.im;
        const im = a.re * b.im - a.im * b.re;
        d.forEach(([x, y], k) => {
          D[k]![0] += 2 * (re * x - im * y);
          D[k]![1] += 2 * (re * y + im * x);
        });
      }
    }
    // |Re(D·e^(−iα))|² = (|D|² + Re(D·D·e^(−2iα)))/2, largest when the second part is |D·D|
    const size = D.reduce((s, [x, y]) => s + x * x + y * y, 0);
    const re = D.reduce((s, [x, y]) => s + x * x - y * y, 0);
    const im = D.reduce((s, [x, y]) => s + 2 * x * y, 0);
    return Math.sqrt(0.5 * (size + Math.hypot(re, im)));
  }

  /** Bohr radii from the nucleus to the border of the picture. */
  extent(): number {
    return this.facts().extent;
  }

  /** |ψ|² drawn at full brightness, per cubic Bohr radius: the electron is found in denser places with probability 1/4. */
  exposure(): number {
    return this.facts().exposure;
  }

  beats(): Beat[] {
    return this.facts().beats;
  }

  /** |ψ|² does not change with time. */
  still(): boolean {
    return new Set(this.present().map((c) => c.n)).size === 1;
  }

  psiAt(p: Vec3): [number, number] {
    return superposition(this.present(), this.time(), p);
  }

  mean(): Vec3 {
    return meanPosition(this.present(), this.time());
  }

  /** Mean energy, hartree. */
  energy(): number {
    return meanEnergy(this.present());
  }

  /** Probability of each level, before a measurement. */
  levels(): { n: number; share: number }[] {
    const out = new Map<number, number>();
    for (const c of this.present()) out.set(c.n, (out.get(c.n) ?? 0) + c.re * c.re + c.im * c.im);
    return [...out].sort((a, b) => a[0] - b[0]).map(([n, share]) => ({ n, share }));
  }

  private nodes(): NonNullable<AtomSim['grid']> {
    if (this.grid) return this.grid;
    const reach = 30 * Math.max(...this.components.map((c) => c.n));
    const gr = gaussLegendre(R_NODES);
    const gc = gaussLegendre(C_NODES);
    const count = R_NODES * C_NODES;
    const g = { r: new Float64Array(count), c: new Float64Array(count), w: new Float64Array(count), z: new Float64Array(count), s: new Float64Array(count), f: this.components.map(() => new Float64Array(count)) };
    for (let i = 0; i < R_NODES; i++) {
      const u = 0.5 * (1 + gr.nodes[i]!); // r = reach·u², so the points crowd at the nucleus
      const r = reach * u * u;
      for (let j = 0; j < C_NODES; j++) {
        const k = i * C_NODES + j;
        g.r[k] = r;
        g.c[k] = gc.nodes[j]!;
        g.z[k] = r * gc.nodes[j]!;
        g.s[k] = r * Math.sqrt(1 - gc.nodes[j]! ** 2);
        g.w[k] = gr.weights[i]! * reach * u * r * r * gc.weights[j]!;
        this.components.forEach((c, q) => (g.f[q]![k] = profile(c, r, Math.acos(gc.nodes[j]!))));
      }
    }
    this.grid = g;
    return g;
  }

  private typicalDensity(): number {
    const g = this.nodes();
    const rho = Array.from(g.w, (_, k) => this.components.reduce((s, c, q) => s + (c.re * c.re + c.im * c.im) * g.f[q]![k]! ** 2, 0));
    const order = rho.map((_, k) => k).sort((a, b) => rho[b]! - rho[a]!);
    let p = 0;
    for (const k of order) {
      p += 2 * Math.PI * g.w[k]! * rho[k]!;
      if (p >= 0.25) return rho[k]!;
    }
    return rho[order[0]!]!;
  }

  /**
   * |ψ|² and r·|ψ|² added up over space right now, without using that the states are normalised or how their dipoles come out: an
   * independent check of the closed forms.
   */
  integrate(): { norm: number; mean: Vec3 } {
    const g = this.nodes();
    const present = this.present();
    const t = this.time();
    const parts = present.map((c) => {
      const a = -hydrogenEnergy(c.n) * t;
      const q = this.components.findIndex((o) => key(o) === key(c));
      return { f: g.f[q]!, m: c.m, re: c.re * Math.cos(a) - c.im * Math.sin(a), im: c.re * Math.sin(a) + c.im * Math.cos(a) };
    });
    let norm = 0;
    const mean: Vec3 = [0, 0, 0];
    const h = (2 * Math.PI) / PHI_NODES; // equal steps in φ are exact up to |m − m′| + 1 = 13 < 16
    for (let j = 0; j < PHI_NODES; j++) {
      const phi = h * j;
      const turned = parts.map((p) => {
        const c = Math.cos(p.m * phi);
        const s = Math.sin(p.m * phi);
        return { f: p.f, re: p.re * c - p.im * s, im: p.re * s + p.im * c };
      });
      const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
      for (let k = 0; k < g.w.length; k++) {
        let re = 0;
        let im = 0;
        for (const p of turned) {
          re += p.re * p.f[k]!;
          im += p.im * p.f[k]!;
        }
        const d = h * g.w[k]! * (re * re + im * im);
        norm += d;
        mean[0] += d * g.s[k]! * cos;
        mean[1] += d * g.s[k]! * sin;
        mean[2] += d * g.z[k]!;
      }
    }
    return { norm, mean };
  }

  // ------------------------------------------------------------------ measuring
  /** Finds one of the levels, by chance. The mixture is reduced to it; its parts keep their phases. */
  measureEnergy(): number {
    const levels = this.levels();
    const i = sampleIndex(levels.map((l) => l.share), nextRandom(this.random));
    this.level = levels[i]!.n;
    this.revision++;
    return this.level;
  }

  /**
   * Many atoms prepared alike and looked at once each, at this moment. Dots from another moment are taken away first, unless the picture
   * stands still anyway.
   */
  repeat(count: number): ActionResult {
    if (this.level !== null) return { ok: false, reason: 'The energy was measured in this run. Press R to prepare the mixture again.' };
    if (this.hits.length > 0 && this.hitsAt !== this.stepIndex && !this.still()) this.hits = [];
    const free = MAX_ATOM_HITS - this.hits.length;
    if (free <= 0) return { ok: false, reason: `${MAX_ATOM_HITS} dots are the limit. Clear them to go on.` };
    const sampler = new PositionSampler(this.components);
    const t = this.time();
    for (let i = 0; i < Math.min(free, count); i++) this.hits.push(sampler.draw(t, this.random));
    this.hitsAt = this.stepIndex;
    this.revision++;
    return { ok: true };
  }

  clearHits(): void {
    this.hits = [];
    this.revision++;
  }

  // ------------------------------------------------------------------ challenges
  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = ATOM_CHALLENGES[id];
    if (!c) return false;
    this.challenge = null;
    this.setComponents(c.components);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge !== 'redline') return { met: false, text: '' };
    const red = this.beats().find((b) => b.low === 2 && b.high === 3)?.swing ?? 0;
    const other = Math.max(0, ...this.beats().filter((b) => b.low !== 2 || b.high !== 3).map((b) => b.swing));
    return {
      met: red >= SWING && other <= SWING_OTHER,
      text: `Swing at 656 nm: ${red.toFixed(2)} of ${SWING} a₀ · at other beats: ${other.toFixed(2)} a₀ (at most ${SWING_OTHER})`,
    };
  }

  private judge(): void {
    if (!this.challenge || this.passed.has(this.challenge) || !this.status().met) return;
    this.passed.add(this.challenge);
    this.events.passed(this.challenge);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): AtomSetup {
    return structuredClone({ v: 1, components: this.components, challenge: this.challenge } as const) as AtomSetup;
  }

  /** Load a setup; the same mixture runs on, another one starts at t = 0. Refuses anything else and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<AtomSetup> | null;
    if (!s || typeof s !== 'object' || s.v !== 1 || !Array.isArray(s.components)) return { ok: false, reason: 'This save is not an atom.' };
    const components = (s.components as unknown[]).map((c) => {
      const { n, l, m, re, im } = (c ?? {}) as Component;
      return { n, l, m, re, im };
    });
    const before = this.challenge;
    this.challenge = null; // a loaded solution does not count as solved
    if (JSON.stringify(components) !== JSON.stringify(this.components)) {
      const r = this.setComponents(components);
      if (!r.ok) {
        this.challenge = before;
        return r;
      }
    }
    this.challenge = typeof s.challenge === 'string' && ATOM_CHALLENGES[s.challenge] ? s.challenge : null;
    this.revision++;
    return { ok: true };
  }

  running(): AtomRun {
    return { stepIndex: this.stepIndex, level: this.level, hits: Float64Array.from(this.hits.flat()), hitsAt: this.hitsAt, random: this.random.s };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<AtomRun> | null;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || !Number.isSafeInteger(r.hitsAt)) return false;
    if (r.level !== null && !this.components.some((c) => c.n === r.level)) return false;
    if (!(r.hits instanceof Float64Array) || r.hits.length % 3 !== 0 || r.hits.length > 3 * MAX_ATOM_HITS || !r.hits.every(Number.isFinite)) return false;
    if (!Number.isInteger(r.random) || r.random! < 0 || r.random! > 0xffffffff) return false;
    this.stepIndex = r.stepIndex!;
    this.level = r.level!;
    this.hitsAt = r.hitsAt!;
    this.random.s = r.random!;
    this.hits = [];
    for (let i = 0; i < r.hits.length; i += 3) this.hits.push([r.hits[i]!, r.hits[i + 1]!, r.hits[i + 2]!]);
    this.revision++;
    return true;
  }
}

const key = (q: Quantum): string => `${q.n} ${q.l} ${q.m}`;

const isState = (c: Component): boolean =>
  [c.n, c.l, c.m].every(Number.isInteger) && c.n >= 1 && c.n <= MAX_N && c.l >= 0 && c.l < c.n && Math.abs(c.m) <= c.l && Number.isFinite(c.re) && Number.isFinite(c.im);
