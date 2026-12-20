/**
 * The Matrices simulation without any view (VISION.md, blueprint 4.2 and 6.1): a matrix chain acting
 * on the region's contents, flow particles of ẋ = A·x stepped exactly on the CPU in float64, the
 * analysis (det, eigen, SVD, flow kind), challenge judging and persistence. Dimensionless units.
 *
 * After changing the factors or an object in place, call `changed()`. Typed edits that can be refused
 * return an `ActionResult`.
 */
import type { Vec3 } from '../../../physics/core/vec3';
import { toLocal, type Region } from '../../../physics/core/region';
import { signedVolume, unitCubeMesh } from '../../../physics/core/mesh';
import { det3, frobenius3, identity3, mat3InputProblem, type Mat3, mul3, mulVec3 } from '../../../physics/matrices/mat3';
import { eigen3, type Eigen3 } from '../../../physics/matrices/eigen';
import { svd3, type Svd3 } from '../../../physics/matrices/svd';
import { expm3, flowKind, type FlowKind } from '../../../physics/matrices/expm';
import {
  CHALLENGES, DEFAULT_FLOW, MATCH_TOLERANCE, MAX_FACTORS, MAX_FLOW_PARTICLES, PRESETS,
  type Challenge, type FlowSetup, type MObject, type MatricesScene,
} from './model';

/** Fixed step of the flow: 1/60 time unit, 60 steps per real second at 1× (one time unit per second). */
export const DT = 1 / 60;
export const STEPS_PER_SECOND = 60;

/** The sandbox: a cube of ±4 units at the world origin, 3 world units per unit (24 world units across, like Vectors). */
export const SANDBOX_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 4, worldPerUnit: 3 };

export type ActionResult = { ok: true } | { ok: false; reason: string };

export interface Analysis {
  /** The full map A = A₁·A₂ (A₂ acts first). */
  A: Mat3;
  det: number;
  /** Signed volume of the mapped unit cube by the divergence theorem: the independent check of det. */
  measuredVolume: number;
  eigen: Eigen3;
  svd: Svd3;
  flow: FlowKind;
}

/** Saved form, `v: 1`. The region is not saved: the host places the sim. */
export interface MatricesState {
  v: 1;
  factors: Mat3[];
  objects: MObject[];
  flow: FlowSetup;
  challenge: string | null;
}

export interface SimEvents {
  /** A challenge was passed for the first time. */
  passed?(id: string): void;
}

/** 48 symmetries of the cube about its centre as signed permutation matrices (det ±1). */
const CUBE_SYMMETRIES: Mat3[] = (() => {
  const out: Mat3[] = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const p of perms) {
    for (let signs = 0; signs < 8; signs++) {
      const S: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 3; i++) S[3 * i + p[i]!] = signs & (1 << i) ? -1 : 1;
      out.push(S);
    }
  }
  return out;
})();

/** mulberry32: small seeded PRNG so a saved flow setup always gives the same particles. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Count into 0…MAX_FLOW_PARTICLES (NaN → 0), spread ≥ 0 and finite. */
function clampFlow(f: FlowSetup): FlowSetup {
  const count = Number.isFinite(f.count) ? Math.min(MAX_FLOW_PARTICLES, Math.max(0, Math.floor(f.count))) : 0;
  const spread = Number.isFinite(f.spread) ? Math.max(0, f.spread) : 0;
  return { count, spread, seed: Number.isFinite(f.seed) ? f.seed : 0 };
}

const isVec3 = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const isNum = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);

/** A saved object must have a known kind, a string id and finite numbers (the view builds meshes from them). */
function objectProblem(o: unknown): string | null {
  const m = o as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || typeof m.id !== 'string') return 'An object in this save is not valid.';
  const ok =
    m.kind === 'cube' ? isVec3(m.center) && isNum(m.size) :
    m.kind === 'sphere' ? isVec3(m.center) && isNum(m.radius) :
    m.kind === 'cloud' ? isVec3(m.center) && isNum(m.radius) && isNum(m.count) && isNum(m.seed) :
    m.kind === 'vector' ? isVec3(m.v) :
    false;
  return ok ? null : 'An object in this save is not valid.';
}

export class MatricesSim {
  factors: Mat3[] = [identity3()];
  objects: MObject[] = [];
  flow: FlowSetup = { ...DEFAULT_FLOW };
  /** Bumped by every `changed()`. */
  revision = 0;
  /** Bumped by `load()`, `reset()` and a new flow setup: views restart anything they accumulate. */
  epoch = 0;
  stepIndex = 0;

  /** Flow particle positions xₙ (local units), 3 per particle; `x0` holds the start. */
  positions = new Float64Array(0);
  private x0 = new Float64Array(0);
  /** Step index at which a particle left the region and stopped (−1 while inside): reversible. */
  stopAt = new Int32Array(0);

  challenge: string | null = null;
  passed = new Set<string>();
  progress = '';

  private A: Mat3 = identity3();
  /** e^(A·DT) and e^(−A·DT): one exact flow step forwards and backwards. */
  private M: Mat3 = identity3();
  private Minv: Mat3 = identity3();
  private cached: Analysis | null = null;

  constructor(
    readonly region: Readonly<Region> = SANDBOX_REGION,
    private events: SimEvents = {},
  ) {
    this.respawn();
    this.changed();
  }

  // ------------------------------------------------------------------ scene
  /** The current map A = A₁·A₂. */
  matrix(): Mat3 {
    return this.A;
  }

  /** Call after any change to the factors or the objects. */
  changed(): void {
    let A = identity3();
    for (const F of this.factors) A = mul3(A, F);
    this.A = A;
    expm3(A, DT, this.M);
    expm3(A, -DT, this.Minv);
    this.cached = null;
    this.revision++;
    this.judge();
  }

  /** Replace the scene and start the clock at 0. */
  load(scene: MatricesScene): void {
    this.factors = scene.factors.map((f) => [...f] as Mat3);
    this.objects = scene.objects.map((o) => structuredClone(o));
    this.flow = clampFlow(scene.flow);
    this.respawn();
    this.changed();
  }

  loadPreset(id: string): boolean {
    const p = PRESETS[id];
    if (!p) return false;
    this.challenge = null;
    this.progress = '';
    this.load(p.scene());
    return true;
  }

  /** Set entry (row, col) of factor `f`. Refused, with a message for the player, if not a finite number. */
  setEntry(f: number, row: number, col: number, value: number): ActionResult {
    const F = this.factors[f];
    if (!F) return { ok: false, reason: `There is no factor ${f + 1}.` };
    const next = [...F] as Mat3;
    next[3 * row + col] = value;
    return this.setFactor(f, next);
  }

  /** Replace factor `f` (e.g. after dragging a basis vector: its column j is A·eⱼ). */
  setFactor(f: number, M: readonly number[]): ActionResult {
    if (!this.factors[f]) return { ok: false, reason: `There is no factor ${f + 1}.` };
    const problem = mat3InputProblem(M);
    if (problem) return { ok: false, reason: problem };
    this.factors[f] = [...M] as Mat3;
    this.changed();
    return { ok: true };
  }

  /** Append the identity as a new first factor (it acts last), so the chain is A_new·A. */
  addFactor(): ActionResult {
    if (this.factors.length >= MAX_FACTORS) return { ok: false, reason: `At most ${MAX_FACTORS} matrices in the chain.` };
    this.factors.unshift(identity3());
    this.changed();
    return { ok: true };
  }

  removeFactor(f: number): ActionResult {
    if (this.factors.length <= 1) return { ok: false, reason: 'The chain needs at least one matrix.' };
    if (!this.factors[f]) return { ok: false, reason: `There is no factor ${f + 1}.` };
    this.factors.splice(f, 1);
    this.changed();
    return { ok: true };
  }

  /** A·B → B·A: the order matters (AB ≠ BA in general). */
  swapFactors(): ActionResult {
    if (this.factors.length < 2) return { ok: false, reason: 'Swapping needs two matrices.' };
    this.factors.reverse();
    this.changed();
    return { ok: true };
  }

  add(o: MObject): void {
    this.objects.push(o);
    this.changed();
  }

  remove(id: string): boolean {
    const n = this.objects.length;
    this.objects = this.objects.filter((o) => o.id !== id);
    if (this.objects.length === n) return false;
    this.changed();
    return true;
  }

  /** New flow particles (count clamped to MAX_FLOW_PARTICLES); the clock restarts at 0. */
  setFlow(flow: FlowSetup): void {
    this.flow = clampFlow(flow);
    this.respawn();
  }

  // ------------------------------------------------------------------ time
  time(): number {
    return this.stepIndex * DT;
  }

  /**
   * One exact step of ẋ = A·x: xₙ₊₁ = e^(A·DT)·xₙ (backwards with e^(−A·DT), the inverse up to roundoff).
   * A particle that leaves the region stops there and records the step, so reversing restores it.
   * Returns false at t = 0 going backwards.
   */
  step(dir: 1 | -1): boolean {
    if (dir < 0 && this.stepIndex <= 0) return false;
    const next = this.stepIndex + dir;
    const M = dir > 0 ? this.M : this.Minv;
    const L = this.region.halfSize;
    const x = this.positions;
    for (let i = 0, n = this.stopAt.length; i < n; i++) {
      const stop = this.stopAt[i]!;
      if (dir > 0 && stop >= 0) continue;
      if (dir < 0 && stop >= 0) {
        if (stop !== this.stepIndex) continue;
        this.stopAt[i] = -1;
      }
      const k = 3 * i;
      const a = x[k]!;
      const b = x[k + 1]!;
      const c = x[k + 2]!;
      x[k] = M[0] * a + M[1] * b + M[2] * c;
      x[k + 1] = M[3] * a + M[4] * b + M[5] * c;
      x[k + 2] = M[6] * a + M[7] * b + M[8] * c;
      if (dir > 0 && (Math.abs(x[k]!) > L || Math.abs(x[k + 1]!) > L || Math.abs(x[k + 2]!) > L)) this.stopAt[i] = next;
    }
    this.stepIndex = next;
    return true;
  }

  /** Back to t = 0: every particle at its start. */
  reset(): void {
    this.positions.set(this.x0);
    this.stopAt.fill(-1);
    this.stepIndex = 0;
    this.epoch++;
  }

  private respawn(): void {
    const { count, spread, seed } = this.flow;
    const r = rng(seed);
    this.x0 = new Float64Array(3 * count);
    for (let i = 0; i < 3 * count; i++) this.x0[i] = (2 * r() - 1) * spread;
    this.positions = new Float64Array(this.x0);
    this.stopAt = new Int32Array(count).fill(-1);
    this.stepIndex = 0;
    this.epoch++;
  }

  // ------------------------------------------------------------------ queries
  /** Image of a local point under the map, A·p (the deformation). */
  mapAt(p: Vec3, out?: Vec3): Vec3 {
    return mulVec3(this.A, p, out);
  }

  /** Velocity of the flow at a local point, ẋ = A·p (local units per time unit). */
  velocityAt(p: Vec3, out?: Vec3): Vec3 {
    return mulVec3(this.A, p, out);
  }

  /** Velocity at a world point, in world units per time unit (the region's scale applies to it). */
  velocityAtWorld(world: Vec3): Vec3 {
    const v = this.velocityAt(toLocal(this.region, world));
    const s = this.region.worldPerUnit;
    return [v[0] * s, v[1] * s, v[2] * s];
  }

  /** det, the measured cube volume, eigen, SVD and flow kind of the current A (cached per revision). */
  analysis(): Analysis {
    if (this.cached) return this.cached;
    const A = this.A;
    const cube = unitCubeMesh();
    const mapped = cube.positions.map((p) => mulVec3(A, p));
    this.cached = {
      A,
      det: det3(A),
      measuredVolume: signedVolume(mapped, cube.triangles),
      eigen: eigen3(A),
      svd: svd3(A),
      flow: flowKind(A),
    };
    return this.cached;
  }

  /** Particles still inside the region. */
  activeCount(): number {
    let n = 0;
    for (const s of this.stopAt) if (s < 0) n++;
    return n;
  }

  // ------------------------------------------------------------------ challenges
  startChallenge(id: string): Challenge | null {
    const ch = CHALLENGES[id];
    if (!ch) return null;
    this.challenge = id;
    this.load(ch.scene());
    return ch;
  }

  endChallenge(): void {
    this.challenge = null;
    this.progress = '';
  }

  /**
   * Distance of the chain's image of the challenge cube [−½, ½]³ (centred on the origin) from the target
   * T·[−½, ½]³, relative to ‖T‖_F: each of the cube's 48 symmetries S maps it onto itself in place, so
   * A·cube = T·cube exactly when A = T·S for one of them; the view draws the outline as T·cube.
   */
  matchError(T: Mat3): number {
    let best = Infinity;
    const TS = identity3();
    for (const S of CUBE_SYMMETRIES) {
      mul3(T, S, TS);
      let d = 0;
      for (let i = 0; i < 9; i++) d += (this.A[i] - TS[i]) ** 2;
      best = Math.min(best, Math.sqrt(d));
    }
    return best / frobenius3(T);
  }

  private judge(): void {
    const id = this.challenge;
    if (!id) return;
    const ch = CHALLENGES[id]!;
    let ok = false;
    if (ch.target) {
      const e = this.matchError(ch.target);
      ok = this.factors.length <= MAX_FACTORS && e <= MATCH_TOLERANCE;
      this.progress = ok ? 'Matched' : `Off by ${(100 * e).toFixed(1)} % (within ${100 * MATCH_TOLERANCE} % counts)`;
    } else if (id === 'spiral') {
      const f = flowKind(this.A);
      ok = f.spiralsIn;
      this.progress = ok
        ? 'Every particle spirals in'
        : f.growth >= 0
          ? 'Some particles do not reach the origin (an eigenvalue has Re λ ≥ 0)'
          : 'Particles reach the origin, but straight in (no complex eigenvalue pair)';
    }
    if (ok && !this.passed.has(id)) {
      this.passed.add(id);
      this.events.passed?.(id);
    }
  }

  // ------------------------------------------------------------------ persistence
  serialize(): MatricesState {
    return {
      v: 1,
      factors: this.factors.map((f) => [...f] as Mat3),
      objects: this.objects.map((o) => structuredClone(o)),
      flow: { ...this.flow },
      challenge: this.challenge,
    };
  }

  /** Load a saved state; refused (state unchanged) if it is not a valid `v: 1` save. */
  deserialize(s: unknown): ActionResult {
    const st = s as Partial<MatricesState> | null;
    if (!st || st.v !== 1 || !Array.isArray(st.factors) || !Array.isArray(st.objects) || !st.flow) {
      return { ok: false, reason: 'Not a Matrices save (v: 1).' };
    }
    if (st.factors.length < 1 || st.factors.length > MAX_FACTORS) return { ok: false, reason: `A save needs 1 to ${MAX_FACTORS} matrices.` };
    for (const f of st.factors) {
      const problem = mat3InputProblem(f);
      if (problem) return { ok: false, reason: problem };
    }
    for (const o of st.objects) {
      const problem = objectProblem(o);
      if (problem) return { ok: false, reason: problem };
    }
    const { count, spread, seed } = st.flow;
    if (![count, spread, seed].every((x) => typeof x === 'number' && Number.isFinite(x))) {
      return { ok: false, reason: 'The flow setup in this save is not valid.' };
    }
    this.challenge = typeof st.challenge === 'string' && CHALLENGES[st.challenge] ? st.challenge : null;
    this.load({ factors: st.factors, objects: st.objects, flow: st.flow });
    return { ok: true };
  }
}
