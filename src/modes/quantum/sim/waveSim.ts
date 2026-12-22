/**
 * The wave lab without any view (VISION.md): one electron on a flat sheet, i ∂ψ/∂t = −½∇²ψ + Vψ (ħ = mₑ = 1, lengths in nm), with a
 * potential the player paints, an absorbing edge, a position detector, challenge judging and persistence. The wave itself lives in a
 * `WaveBackend` the host passes in: float64 on the CPU or float32 on the GPU. What a backend answers arrives later, so readings are
 * `reading` (the latest there is), and measuring returns a promise.
 *
 * Setup and running state are separate: a changed wall or edge acts on the wave that is there and never restarts it.
 */
import { WAVE_TIME_FS } from '../../../physics/quantum/units';
import type { Region } from '../../../physics/core/region';
import { randomState, type RandomState } from '../../../physics/core/random';
import { interleave, type Reals, type WaveBackend, type WaveObservation } from '../../../physics/quantum/backend';
import { barrierTransmission, packetTransmission, shareAbove } from '../../../physics/quantum/barrier';
import { Detector } from '../../../physics/quantum/sampling';
import { absorbingLayer, collapse, createWave2D, setPackets, type Packet, type Rect, type Wave2D } from '../../../physics/quantum/wave2d';
import { findFringes, type Fringes } from './fringes';
import { lowestPass, MAX_POINTS, MAX_SHAPES, Potential, shapesFrom, type Shape, type Stroke } from './shapes';
import {
  EDGE_STRENGTH, EDGE_WIDTH, FRINGE_HITS, MAX_HITS, MAX_K, MAX_PACKETS, RESOLUTION_RANGE, SHEET, SIGMA_RANGE, TRAP_ENERGY, TRAP_SHARE, TRAP_TIME,
  TUNNEL_SHARE, WAVE_CHALLENGES, WAVE_PRESETS, type WaveExperiment,
} from './waveModel';

/** A sheet 48 nm wide, 24 world units across like the other sandboxes. */
export const WAVE_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: SHEET / 2, worldPerUnit: 0.5 };

export type ActionResult = { ok: true } | { ok: false; reason: string };

/** Where one run of the experiment found the electron. */
export interface Hit {
  x: number;
  y: number;
  /** It had been absorbed by the edge. */
  edge: boolean;
}

/** Saved form, `v: 1`. */
export interface WaveSetup {
  v: 1;
  packets: Packet[];
  shapes: Shape[];
  edge: boolean;
  /** Resolution of the detector, nm. */
  resolution: number;
  challenge: string | null;
}

/** The running state of a save. */
export interface WaveRun {
  stepIndex: number;
  psi: Reals;
  lost: Reals;
  /** x, y, 1 if absorbed by the edge. */
  hits: Float64Array;
  random: number;
  measured: boolean;
  paintedLate: boolean;
  /** Steps were taken without the absorbing edge. */
  open: boolean;
  /** Smallest share inside the window at any reading since t = 0. */
  lowest: number;
  /** Steps taken since t = 0, back and forth. */
  taken: number;
}

export interface WaveEvents {
  passed?(id: string): void;
}

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const clamp = (x: number, [a, b]: readonly [number, number]): number => Math.min(b, Math.max(a, x));

/** A packet inside the sheet, with a width and a momentum that the grid resolves. */
export function tidyPacket(p: Packet): Packet {
  const inside: [number, number] = [-SHEET / 2 + 1, SHEET / 2 - 1];
  const k = Math.hypot(p.kx, p.ky);
  const f = k > MAX_K ? MAX_K / k : 1;
  const out: Packet = { x: clamp(p.x, inside), y: clamp(p.y, inside), sigma: clamp(p.sigma, SIGMA_RANGE), kx: p.kx * f, ky: p.ky * f };
  if (p.weight !== undefined) out.weight = p.weight;
  return out;
}

export class WaveSim {
  packets: Packet[] = [];
  shapes: Shape[] = [];
  edge = true;
  resolution = 0.6;
  challenge: string | null = null;
  readonly passed = new Set<string>();

  stepIndex = 0;
  /** Bumped whenever ψ, V or the hits change. */
  revision = 0;
  /** Bumped when the potential or the edge changes. */
  mediumRevision = 0;
  hits: Hit[] = [];
  /** A measurement has changed the wave since it was launched. */
  measured = false;
  /** Latest sums over the sheet, null until the first answer after a start. */
  reading: WaveObservation | null = null;
  /** Energy per electron when it last had a reason to change, for the drift. */
  energyStart: number | null = null;
  readonly potential: Potential;

  private readonly random: RandomState;
  private readonly scratch: Wave2D;
  private readonly layer: Float64Array;
  /** Steps taken but not yet sent to the backend. */
  private pending = 0;
  /** Bumped when ψ is replaced (start, load): answers asked for before that are void. */
  private epoch = 0;
  /** Bumped when the experiment changes: hits of the old one do not belong to the new one. */
  private experiment = 0;
  private busy = false;
  private asking = false;
  private readAt = -1;
  /** The potential was changed while the wave was running: then a particle can have gained energy from it. */
  private paintedLate = false;
  /** Steps were taken without the absorbing edge: a part of the wave may have come around from the other side. */
  private open = false;
  /** Smallest share inside the window at any reading since t = 0. */
  private lowest = 1;
  private taken = 0;
  private stroke: Stroke | null = null;
  private pass: { at: number; height: number } | null = null;
  /** Verdict on the present hits, once it is worked out. */
  private found: { fringes: Fringes | null } | null = null;
  private disposed = false;

  constructor(private readonly backend: WaveBackend, readonly region: Readonly<Region>, seed: number, private readonly events: WaveEvents = {}) {
    const { n, L } = backend;
    this.random = randomState(seed);
    this.scratch = createWave2D(n, L);
    this.potential = new Potential(n, L);
    this.layer = absorbingLayer(n, L, EDGE_WIDTH, EDGE_STRENGTH);
    this.loadPreset('slits');
  }

  get n(): number {
    return this.backend.n;
  }

  get dt(): number {
    return this.backend.dt;
  }

  time(): number {
    return this.stepIndex * this.backend.dt;
  }

  /** The edge swallows probability for good, so time cannot run backwards with it. */
  get reversible(): boolean {
    return !this.edge;
  }

  // ------------------------------------------------------------------ running
  /** One step; false while a measurement is being worked out, or backwards with an absorbing edge. */
  step(direction: 1 | -1): boolean {
    if (this.busy || (direction < 0 && this.edge)) return false;
    if (this.pending * direction < 0) this.flush();
    this.pending += direction;
    this.stepIndex += direction;
    this.taken++;
    if (!this.edge) this.open = true;
    this.revision++;
    return true;
  }

  /** Send the steps taken so far to the backend. */
  flush(): void {
    if (this.pending === 0) return;
    this.backend.step(this.pending);
    this.pending = 0;
  }

  /** Back to t = 0 with the same packets. The hits stay: they are results of the same experiment. */
  reset(): void {
    this.pending = 0;
    this.epoch++;
    this.stepIndex = 0;
    this.measured = false;
    this.paintedLate = false;
    this.open = false;
    this.lowest = 1;
    this.taken = 0;
    setPackets(this.scratch, this.packets);
    this.backend.load(interleave(this.scratch), null);
    this.reading = null;
    this.energyStart = null;
    this.revision++;
  }

  /** Ask the backend for fresh sums unless they are up to date or on their way. */
  refresh(): void {
    if (this.asking || this.busy || this.disposed || this.readAt === this.revision) return;
    void this.look();
  }

  private async look(): Promise<void> {
    this.flush();
    this.asking = true;
    const { epoch, revision, mediumRevision } = this;
    try {
      const o = await this.backend.observe(this.window(), true);
      if (epoch !== this.epoch || this.disposed) return;
      this.reading = o;
      this.readAt = revision;
      this.lowest = Math.min(this.lowest, o.inside);
      if (this.energyStart === null && mediumRevision === this.mediumRevision && o.norm > 0) this.energyStart = this.energy();
      this.judge();
    } catch (e) {
      if (!this.disposed) throw e;
    } finally {
      this.asking = false;
    }
  }

  /** Readings are of the present state and nothing is being worked out. */
  settled(): boolean {
    return !this.asking && !this.busy && this.readAt === this.revision;
  }

  /** Fresh sums of the present state (tests and hosts that can wait). */
  async readNow(): Promise<WaveObservation> {
    while (!this.settled()) {
      this.refresh();
      await new Promise((r) => setTimeout(r, 0));
    }
    return this.reading!;
  }

  /**
   * What rounding can do to the total probability on the GPU: at most 5.2e-8 per step (half of what √½ in 32 bits loses, see `stepLoss` in
   * `src/gpu/waveSolver.ts`), and it adds up. Up to 20 000 steps a thousandth is allowed.
   */
  normLimit(): number {
    return Math.max(1e-3, 5.2e-8 * this.taken);
  }

  /** ⟨H⟩ per electron that is still on the sheet, or null. */
  energy(): number | null {
    const r = this.reading;
    return r && r.norm > 1e-6 && r.kinetic !== null ? (r.kinetic + r.potential) / r.norm : null;
  }

  /** Where `reading.inside` counts. */
  window(): Rect {
    const c = this.challenge ? WAVE_CHALLENGES[this.challenge] : undefined;
    return c?.window ?? { x0: 2, y0: -SHEET / 2, x1: SHEET / 2, y1: SHEET / 2 };
  }

  // ------------------------------------------------------------------ the setup
  /** Other hits belong to another experiment. */
  private changed(): void {
    this.experiment++;
    this.hits = [];
    this.found = null;
    this.revision++;
  }

  private setMedium(rows?: readonly [number, number]): void {
    this.flush(); // the steps so far were taken in the old potential
    this.backend.setMedium(this.potential.V, this.edge ? this.layer : null, rows);
    this.mediumRevision++;
    this.energyStart = null;
    this.changed();
  }

  /** Start the wave anew from these packets. */
  launch(packets: readonly Packet[]): ActionResult {
    if (packets.length > MAX_PACKETS) return { ok: false, reason: `At most ${MAX_PACKETS} packets.` };
    this.packets = packets.map(tidyPacket);
    this.changed();
    this.reset();
    return { ok: true };
  }

  setEdge(on: boolean): void {
    if (on === this.edge) return;
    this.edge = on;
    this.setMedium();
  }

  setShapes(shapes: readonly Shape[]): void {
    this.shapes = structuredClone(shapes) as Shape[];
    this.stroke = null;
    this.potential.rebuild(this.shapes);
    if (this.stepIndex !== 0) this.paintedLate = true;
    this.setMedium();
  }

  /** Put the brush down. */
  beginStroke(x: number, y: number, radius: number, value: number): ActionResult {
    if (this.shapes.length >= MAX_SHAPES) return { ok: false, reason: 'That is a lot of paint. Clear some walls first.' };
    this.stroke = { kind: 'stroke', points: [round2(x), round2(y)], radius, value };
    this.shapes.push(this.stroke);
    this.potential.begin();
    this.paint(0);
    return { ok: true };
  }

  /** Move it. Points closer together than a quarter of the brush are left out. */
  continueStroke(x: number, y: number): void {
    const s = this.stroke;
    if (!s || s.points.length >= 2 * MAX_POINTS) return;
    const i = s.points.length;
    if (Math.hypot(x - s.points[i - 2]!, y - s.points[i - 1]!) < 0.25 * s.radius) return;
    s.points.push(round2(x), round2(y));
    this.paint(i);
  }

  endStroke(): void {
    this.stroke = null;
  }

  private paint(i: number): void {
    const rows = this.potential.extend(this.stroke!, i);
    if (!rows) return;
    if (this.stepIndex !== 0) this.paintedLate = true;
    this.setMedium(rows);
  }

  loadPreset(id: string): boolean {
    const p = WAVE_PRESETS[id];
    if (!p) return false;
    this.challenge = null;
    this.load(p);
    return true;
  }

  private load(e: WaveExperiment): void {
    this.edge = e.edge ?? true;
    this.resolution = 0.6;
    this.packets = e.packets.map(tidyPacket);
    this.setShapes(e.shapes);
    this.reset();
  }

  /** The first wall made of one rectangle, for the sliders and for the formula. */
  barrier(): Extract<Shape, { kind: 'rect' }> | null {
    const s = this.shapes[0];
    return s?.kind === 'rect' && s.value > 0 ? s : null;
  }

  /** Exact transmission of the plane waves in the packet through a lone wall across the sheet; null if the experiment is another one. */
  expectedTransmission(): number | null {
    const b = this.barrier();
    const p = this.packets[0];
    if (!b || !p || this.shapes.length !== 1 || this.packets.length !== 1 || b.y1 - b.y0 < SHEET || p.x + 3 * p.sigma > b.x0) return null;
    return packetTransmission(p.kx, p.sigma, b.value, b.x1 - b.x0);
  }

  /** T for the middle of the packet alone. */
  planeTransmission(): number | null {
    const b = this.barrier();
    const p = this.packets[0];
    return b && p ? barrierTransmission(0.5 * p.kx * p.kx, b.value, b.x1 - b.x0) : null;
  }

  // ------------------------------------------------------------------ measuring
  /**
   * Look where the electron is. The wave collapses onto the place found; if the edge had it, nothing is left on the sheet. The sim stands
   * still until the answer is there. Null if there was nothing to measure, or if the wave was replaced meanwhile.
   */
  async measure(): Promise<Hit | null> {
    if (this.busy || this.disposed) return null;
    this.flush();
    this.busy = true;
    const epoch = this.epoch;
    try {
      const { psi, lost } = await this.backend.read();
      if (epoch !== this.epoch || this.disposed) return null;
      const w = this.scratch;
      for (let j = 0; j < w.re.length; j++) {
        w.re[j] = psi[2 * j]!;
        w.im[j] = psi[2 * j + 1]!;
      }
      const detector = new Detector(psi, lost, this.n, SHEET, this.resolution);
      for (let attempt = 0; attempt < 20; attempt++) {
        const d = detector.draw(this.random);
        if (!d) return null;
        if (d.where === 'edge') {
          const gone = new Float64Array(this.n * this.n);
          const cell = (c: number): number => (((Math.round(c / w.dx) + this.n / 2) % this.n) + this.n) % this.n;
          gone[cell(d.y) * this.n + cell(d.x)] = 1;
          this.backend.load(new Float64Array(2 * this.n * this.n), gone);
        } else {
          // the detector's error can point to a place without any wave; that run is drawn again
          if (!collapse(w, d.x, d.y, this.resolution)) continue;
          this.backend.load(interleave(w), null);
        }
        const hit = { x: d.x, y: d.y, edge: d.where === 'edge' };
        this.addHits([hit]);
        this.measured = true;
        this.energyStart = null;
        return hit;
      }
      return null;
    } catch (e) {
      if (this.disposed) return null;
      throw e;
    } finally {
      this.busy = false;
    }
  }

  /** `count` more runs of the same experiment, each looked at after the same time. The wave on the sheet is not touched. */
  async repeat(count: number): Promise<ActionResult> {
    if (this.measured) return { ok: false, reason: 'You have measured this wave, so it is another one now. Press R, let it run, then repeat.' };
    if (this.busy || this.disposed) return { ok: true };
    this.flush();
    const { experiment, epoch } = this;
    const { psi, lost } = await this.backend.read();
    if (experiment !== this.experiment || epoch !== this.epoch || this.disposed) return { ok: true };
    const detector = new Detector(psi, lost, this.n, SHEET, this.resolution);
    const hits: Hit[] = [];
    for (let i = 0; i < count; i++) {
      const d = detector.draw(this.random);
      if (d) hits.push({ x: d.x, y: d.y, edge: d.where === 'edge' });
    }
    this.addHits(hits);
    return { ok: true };
  }

  private addHits(hits: Hit[]): void {
    this.hits = [...this.hits, ...hits].slice(-MAX_HITS);
    this.found = null;
    this.revision++;
  }

  clearHits(): void {
    this.hits = [];
    this.found = null;
    this.revision++;
  }

  // ------------------------------------------------------------------ challenges
  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = WAVE_CHALLENGES[id];
    if (!c) return false;
    this.challenge = id;
    this.load(c);
    return true;
  }

  /** Lowest wall between the packet's start and the counting area. */
  passHeight(): number {
    if (this.pass?.at === this.mediumRevision) return this.pass.height;
    const p = this.packets[0];
    const { n, L } = this.backend;
    const cell = (c: number): number => Math.min(n - 1, Math.max(0, Math.round((c * n) / L + n / 2)));
    const height = p ? lowestPass(this.potential.V, n, cell(p.y) * n + cell(p.x), cell(this.window().x0)) : 0;
    this.pass = { at: this.mediumRevision, height };
    return height;
  }

  /** Share of the packet that has enough energy to climb the wall. Potential energy where it starts (within 2σ) counts too. */
  classicalShare(): number {
    const p = this.packets[0];
    if (!p) return 1;
    const { n, L } = this.backend;
    const reach = Math.ceil((2 * p.sigma * n) / L);
    const [cx, cy] = [Math.round((p.x * n) / L + n / 2), Math.round((p.y * n) / L + n / 2)];
    let start = 0;
    for (let iy = Math.max(0, cy - reach); iy <= Math.min(n - 1, cy + reach); iy++) {
      for (let ix = Math.max(0, cx - reach); ix <= Math.min(n - 1, cx + reach); ix++) start = Math.max(start, this.potential.V[iy * n + ix]!);
    }
    return shareAbove(this.passHeight() - start, p.kx, p.ky, p.sigma);
  }

  /** Stripes in the hits behind the wall, away from the upper and lower edge. */
  fringes(): Fringes | null {
    this.found ??= { fringes: findFringes(this.hitsBeyond()) };
    return this.found.fringes;
  }

  /** Openings along the middle of the wall of the fringes challenge: stretches where V is below the electron's energy. */
  openings(): number {
    const p = this.packets[0];
    const wall = WAVE_CHALLENGES.fringes!.shapes[0]!;
    if (!p || wall.kind !== 'rect') return 0;
    const { n, L } = this.backend;
    const ix = Math.round(((0.5 * (wall.x0 + wall.x1)) * n) / L + n / 2);
    const energy = 0.5 * (p.kx ** 2 + p.ky ** 2);
    let count = 0;
    for (let iy = 0, before = false; iy < n; iy++) {
      const open = this.potential.V[iy * n + ix]! < energy;
      if (open && !before) count++;
      before = open;
    }
    return count;
  }

  private hitsBeyond(): number[] {
    const { x0 } = this.window();
    const clear = SHEET / 2 - EDGE_WIDTH - 1;
    return this.hits.filter((h) => h.x > x0 && Math.abs(h.y) < clear).map((h) => h.y);
  }

  /** How far the active challenge has got, or what is in its way. */
  status(): { done: boolean; text: string } {
    const r = this.reading;
    if (!this.challenge) return { done: false, text: '' };
    if (!r) return { done: false, text: 'Looking …' };
    const percent = (x: number): string => `${(100 * x).toFixed(1)} %`;
    if (!this.edge) return { done: false, text: 'Switch the absorbing edge on: without it the wave comes back from the other side.' };
    if (this.open) return { done: false, text: 'The absorbing edge was off for a while, so a part of the wave may have come around. Press R.' };
    if (this.packets.length !== 1) return { done: false, text: 'Use a single packet.' };
    if (this.challenge === 'fringes') {
      const slits = this.openings();
      if (slits !== 2) return { done: false, text: slits < 2 ? `${slits} of 2 slits cut into the wall` : `${slits} openings in the wall: two are asked for` };
      const n = this.hitsBeyond().length;
      if (n < FRINGE_HITS) return { done: false, text: `${n} of ${FRINGE_HITS} hits behind the wall` };
      const f = this.fringes();
      return f ? { done: true, text: `${n} hits, stripes every ${f.period.toFixed(1)} nm` } : { done: false, text: `${n} hits behind the wall, but no stripes yet` };
    }
    if (this.measured) return { done: false, text: 'A measurement changes the wave. Press R and leave the detector alone.' };
    if (this.challenge === 'tunnel') {
      if (this.paintedLate) return { done: false, text: 'The wall changed while the wave was running, and that can give it energy. Press R.' };
      const through = r.inside + r.lostInside;
      const p = this.packets[0]!;
      // what starts behind the front of the wall (x = 0) has not tunnelled either
      const ahead = shareAbove1D(-p.x, p.sigma);
      const classical = Math.min(1, this.classicalShare() + ahead);
      const gain = through - classical;
      return { done: gain >= TUNNEL_SHARE, text: `${percent(through)} got through; ${percent(classical)} has enough energy to climb over. Tunnelled: ${percent(Math.max(0, gain))}` };
    }
    const p = this.packets[0]!;
    if (0.5 * (p.kx ** 2 + p.ky ** 2) < TRAP_ENERGY) return { done: false, text: 'Too slow to need a trap: launch it with at least 0.3 eV.' };
    const w = this.window();
    const within = (from: number, to: number): number => shareAbove1D(from, p.sigma) - shareAbove1D(to, p.sigma);
    if (within(w.x0 - p.x, w.x1 - p.x) * within(w.y0 - p.y, w.y1 - p.y) < TRAP_SHARE) return { done: false, text: 'It has to start inside the square.' };
    if (this.lowest < TRAP_SHARE) return { done: false, text: `Down to ${percent(this.lowest)} in the square on the way. Change the trap and press R.` };
    const t = this.time();
    return { done: t >= TRAP_TIME && r.inside >= TRAP_SHARE, text: `${percent(r.inside)} in the square · ${Math.min(43, t * WAVE_TIME_FS).toFixed(0)} of 43 fs` };
  }

  private judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().done) return;
    this.passed.add(id);
    this.events.passed?.(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): WaveSetup {
    return structuredClone({ v: 1, packets: this.packets, shapes: this.shapes, edge: this.edge, resolution: this.resolution, challenge: this.challenge } as const) as WaveSetup;
  }

  /**
   * Load a setup. If its packets are those of the present wave, the wave runs on and only what surrounds it changes (Undo of a wall); with
   * `restart`, or with other packets, it starts at t = 0. Refuses anything that is not a setup and changes nothing then.
   */
  deserialize(state: unknown, restart = false): ActionResult {
    const s = state as Partial<WaveSetup> | null;
    const bad = { ok: false, reason: 'This save is not a wave lab scene.' } as const;
    if (!s || typeof s !== 'object' || s.v !== 1 || !Array.isArray(s.packets) || s.packets.length > MAX_PACKETS) return bad;
    const packetOk = (p: Packet | null): boolean =>
      !!p && [p.x, p.y, p.sigma, p.kx, p.ky].every(isNumber) && p.sigma > 0 && (p.weight === undefined || isNumber(p.weight));
    const shapes = shapesFrom(s.shapes);
    if (!s.packets.every(packetOk) || !shapes) return bad;
    const packets = s.packets.map(tidyPacket);
    const same = JSON.stringify(packets) === JSON.stringify(this.packets);
    const challenge = typeof s.challenge === 'string' && WAVE_CHALLENGES[s.challenge] ? s.challenge : null;
    // what a challenge counts begins at t = 0
    const other = challenge !== null && challenge !== this.challenge;
    this.challenge = challenge;
    this.resolution = isNumber(s.resolution) ? clamp(s.resolution, RESOLUTION_RANGE) : 0.6;
    const edge = s.edge !== false;
    if (edge !== this.edge || JSON.stringify(shapes) !== JSON.stringify(this.shapes)) {
      this.edge = edge;
      this.setShapes(shapes);
    }
    if (!same || restart || other) {
      this.packets = packets;
      this.changed();
      this.reset();
    }
    this.revision++;
    return { ok: true };
  }

  /** The running state at the moment of the call; only the copy of the wave is waited for. */
  running(): Promise<WaveRun> {
    this.flush();
    const { stepIndex, measured, paintedLate, open, lowest, taken } = this;
    const random = this.random.s;
    const hits = Float64Array.from(this.hits.flatMap((h) => [h.x, h.y, h.edge ? 1 : 0]));
    return this.backend.read().then(({ psi, lost }) => ({ stepIndex, psi, lost, hits, random, measured, paintedLate, open, lowest, taken }));
  }

  /** Continue from a running state of this setup. False, and nothing changed, if it is damaged or from another grid. */
  resume(run: unknown): boolean {
    const r = run as Partial<WaveRun> | null;
    const cells = this.n * this.n;
    const reals = (a: unknown, length: number): a is Reals => (a instanceof Float32Array || a instanceof Float64Array) && a.length === length && a.every(Number.isFinite);
    if (!r || typeof r !== 'object' || !Number.isInteger(r.stepIndex) || !reals(r.psi, 2 * cells) || !reals(r.lost, cells)) return false;
    if (!(r.hits instanceof Float64Array) || r.hits.length % 3 !== 0 || r.hits.length > 3 * MAX_HITS || !r.hits.every(Number.isFinite)) return false;
    if (!Number.isInteger(r.random) || r.random! < 0 || r.random! > 0xffffffff) return false;
    if (!Number.isFinite(r.lowest) || !Number.isSafeInteger(r.taken) || r.taken! < 0) return false;
    this.pending = 0;
    this.epoch++;
    this.stepIndex = r.stepIndex!;
    this.random.s = r.random!;
    this.measured = r.measured === true;
    this.paintedLate = r.paintedLate === true;
    this.open = r.open === true;
    this.lowest = r.lowest!;
    this.taken = r.taken!;
    this.hits = [];
    for (let i = 0; i < r.hits.length; i += 3) this.hits.push({ x: r.hits[i]!, y: r.hits[i + 1]!, edge: r.hits[i + 2] === 1 });
    this.found = null;
    this.backend.load(r.psi, r.lost);
    this.reading = null;
    this.energyStart = null;
    this.revision++;
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.backend.dispose();
  }
}

/** P(X > d) for a normal distribution with standard deviation sigma around 0. */
function shareAbove1D(d: number, sigma: number): number {
  let s = 0;
  const h = 0.01;
  for (let z = d / sigma + h / 2; z < 8; z += h) if (z > -8) s += Math.exp(-0.5 * z * z) * h;
  return Math.min(1, s / Math.sqrt(2 * Math.PI));
}

const round2 = (x: number): number => Math.round(x * 100) / 100;
