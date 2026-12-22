/**
 * The Matrices simulation without any view (VISION.md, blueprint 4.2 and 6.1): a matrix chain acting
 * on the region's contents, flow particles of ẋ = A·x stepped exactly on the CPU in float64, the
 * analysis (det, eigen, SVD, flow kind), challenge judging and persistence. Dimensionless units.
 *
 * After changing the factors or an object in place, call `changed()`. Typed edits that can be refused
 * return an `ActionResult`.
 */
import { norm, type Vec3 } from '../../../physics/core/vec3';
import { toLocal, type Region } from '../../../physics/core/region';
import { signedVolume, unitCubeMesh } from '../../../physics/core/mesh';
import { column, det3, frobenius3, identity3, mat3InputProblem, type Mat3, mul3, mulVec3, trace3, transpose3 } from '../../../physics/matrices/mat3';
import { eigen3, type Eigen3 } from '../../../physics/matrices/eigen';
import { inverse3, svd3, svdPath, type Svd3 } from '../../../physics/matrices/svd';
import { expm3, flowKind, type FlowKind } from '../../../physics/matrices/expm';
import {
  CHALLENGES, COMMUTE_STRETCH, COMMUTE_TOLERANCE, DEFAULT_FLOW, FLAT_THICKNESS, FLAT_WIDTH, MATCH_TOLERANCE,
  MAX_FACTORS, MAX_FLOW_PARTICLES, MAX_OBJECTS, PRESETS, rng,
  type Challenge, type FlowSetup, type MObject, type MatricesScene,
} from './model';

/** Fixed step of the flow: 1/60 time unit, 60 steps per real second at 1× (one time unit per second). */
export const DT = 1 / 60;
export const STEPS_PER_SECOND = 60;

/** The sandbox: a cube of ±4 units at the world origin, 3 world units per unit (24 world units across, like Vectors). */
export const SANDBOX_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 4, worldPerUnit: 3 };

/** A basis image can be dragged through another matrix of the chain only if that one can be undone: σ₃/σ₁ above this. */
const DRAG_MIN_RCOND = 1e-3;
/** The carried flow map is held once ‖F‖_F passes this (everything has long left the region; keeps it finite). */
export const FLOW_MAP_LIMIT = 1e6;

/** How the map is played from the identity to A: its SVD, or one matrix of the chain after the other. */
export type StagePath = 'svd' | 'factors';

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
  /** What the solvers leave over, relative: ‖A·v − λ·v‖/‖A‖ (worst eigenvector), ‖A − U·Σ·Vᵀ‖/‖A‖, |measured volume − det A|/‖A‖³. */
  residuals: { eigen: number; svd: number; volume: number };
  /** ‖A₁·A₂ − A₂·A₁‖/(‖A₁‖·‖A₂‖) in Frobenius norms: 0 when the order does not matter (or for one matrix). */
  commutator: number;
  /** A = λ·I (to rounding): every direction is an eigenvector, and `eigen.real` is an arbitrary choice of three. */
  everyDirection: boolean;
}

/** Volume scale of the carried flow map: measured det F against e^(∫ tr A dt) (Liouville's formula). */
export interface FlowVolume {
  measured: number;
  expected: number;
  /** |measured − expected| over the product of F's column lengths (the largest |det| those columns allow). */
  drift: number;
}

/** Saved form, `v: 1`. The region is not saved: the host places the sim. */
export interface MatricesState {
  v: 1;
  factors: Mat3[];
  objects: MObject[];
  flow: FlowSetup;
  challenge: string | null;
}

/** The running state of a save: with the setup (`MatricesState`) it continues exactly where the saved sim was. */
export interface MatricesRun {
  stepIndex: number;
  positions: Float64Array;
  stopAt: Int32Array;
  flowMap: Mat3;
  logVolume: number;
  flowMapStop: number;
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

/** ‖A − B‖_F. */
const distance3 = (A: Mat3, B: Mat3): number => Math.hypot(...A.map((x, i) => x - B[i]));

/** The reflection that turns v around and fixes the plane perpendicular to it: I − 2·v·vᵀ/|v|². */
function mirrorOf(v: Vec3): Mat3 {
  const H = identity3();
  const n2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) H[3 * i + j] -= (2 * v[i] * v[j]) / n2;
  return H;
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

/** Worst ‖A·v − λ·v‖ over the real eigenvectors and the complex pair (A·(p + i·q) = (a + i·b)·(p + i·q)). */
function eigenResidual(A: Mat3, e: Eigen3): number {
  let worst = 0;
  for (const { lambda, v } of e.real) {
    const w = mulVec3(A, v);
    worst = Math.max(worst, Math.hypot(w[0] - lambda * v[0], w[1] - lambda * v[1], w[2] - lambda * v[2]));
  }
  if (e.complex) {
    const { lambda, re, im } = e.complex;
    const p = mulVec3(A, re);
    const q = mulVec3(A, im);
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      sum += (p[i] - lambda.re * re[i] + lambda.im * im[i]) ** 2 + (q[i] - lambda.re * im[i] - lambda.im * re[i]) ** 2;
    }
    worst = Math.max(worst, Math.sqrt(sum));
  }
  return worst;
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
  /** F: where the flow has carried every point of space since t = 0, x(t) = F·x₀ (= e^(A·t) while A stays fixed). */
  flowMap: Mat3 = identity3();
  /** ∫ tr A dt since t = 0. */
  private logVolume = 0;
  /** Step at which F passed FLOW_MAP_LIMIT and was held (−1 while it moves): reversible, like `stopAt`. */
  private flowMapStop = -1;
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

  /**
   * Move the image A·eⱼ to `q` by changing factor `f` alone; the images of the other two basis vectors
   * stay. With A = L·F·R: F' = F + L⁻¹·(q − A·eⱼ)·(row j of R⁻¹). Refused when a matrix that has to be
   * undone flattens space.
   */
  dragColumn(f: number, j: 0 | 1 | 2, q: Vec3): ActionResult {
    const F = this.factors[f];
    if (!F) return { ok: false, reason: `There is no factor ${f + 1}.` };
    const next = [...F] as Mat3;
    if (this.factors.length === 1) {
      for (let i = 0; i < 3; i++) next[3 * i + j] = q[i];
      return this.setFactor(f, next);
    }
    const old = column(this.A, j);
    let d: Vec3 = [q[0] - old[0], q[1] - old[1], q[2] - old[2]];
    let row: Vec3 = [j === 0 ? 1 : 0, j === 1 ? 1 : 0, j === 2 ? 1 : 0];
    for (let g = 0; g < this.factors.length; g++) {
      if (g === f) continue;
      const inv = inverse3(this.factors[g]!, DRAG_MIN_RCOND);
      if (!inv) {
        return { ok: false, reason: `A${'₁₂'[g]} flattens space, so no change of A${'₁₂'[f]} alone can put A·e${'₁₂₃'[j]} there. Edit A${'₁₂'[g]} first.` };
      }
      // with two factors, L is the other one when it comes first, R when it comes second
      if (g < f) d = mulVec3(inv, d);
      else row = mulVec3(transpose3(inv), row);
    }
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) next[3 * i + k] += d[i] * row[k];
    return this.setFactor(f, next);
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

  find(id: string | null): MObject | undefined {
    return this.objects.find((o) => o.id === id);
  }

  add(o: MObject): ActionResult {
    if (this.objects.length >= MAX_OBJECTS) return { ok: false, reason: `At most ${MAX_OBJECTS} objects.` };
    this.objects.push(o);
    this.changed();
    return { ok: true };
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
    this.stepFlowMap(dir, M, next);
    this.stepIndex = next;
    return true;
  }

  /** F ← M·F, held past FLOW_MAP_LIMIT and released again at the same step when running backwards. */
  private stepFlowMap(dir: 1 | -1, M: Mat3, next: number): void {
    if (this.flowMapStop >= 0) {
      if (dir > 0 || this.flowMapStop !== this.stepIndex) return;
      this.flowMapStop = -1;
    }
    this.flowMap = mul3(M, this.flowMap);
    this.logVolume += dir * DT * trace3(this.A);
    if (dir > 0 && frobenius3(this.flowMap) > FLOW_MAP_LIMIT) this.flowMapStop = next;
  }

  get flowMapHeld(): boolean {
    return this.flowMapStop >= 0;
  }

  private resetFlowMap(): void {
    this.flowMap = identity3();
    this.logVolume = 0;
    this.flowMapStop = -1;
  }

  /** The volume scale of the carried space, measured and by Liouville's formula. */
  volume(): FlowVolume {
    const F = this.flowMap;
    const measured = det3(F);
    const expected = Math.exp(this.logVolume);
    const lengths = norm(column(F, 0)) * norm(column(F, 1)) * norm(column(F, 2));
    return { measured, expected, drift: Math.abs(measured - expected) / Math.max(lengths, Number.MIN_VALUE) };
  }

  /** Back to t = 0: every particle at its start. */
  reset(): void {
    this.positions.set(this.x0);
    this.stopAt.fill(-1);
    this.resetFlowMap();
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
    this.resetFlowMap();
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
    const det = det3(A);
    const measuredVolume = signedVolume(mapped, cube.triangles);
    const eigen = eigen3(A);
    const svd = svd3(A);
    const size = frobenius3(A) || 1; // the zero matrix: every residual is 0
    this.cached = {
      A,
      det,
      measuredVolume,
      eigen,
      svd,
      flow: flowKind(A),
      residuals: {
        eigen: eigenResidual(A, eigen) / size,
        svd: distance3(A, svdPath(svd, 3)) / size,
        volume: Math.abs(measuredVolume - det) / size ** 3,
      },
      commutator: this.commutator(),
      everyDirection: distance3(A, [A[0], 0, 0, 0, A[0], 0, 0, 0, A[0]]) <= 16 * Number.EPSILON * size,
    };
    return this.cached;
  }

  private commutator(): number {
    const [P, Q] = this.factors;
    if (!P || !Q) return 0;
    return distance3(mul3(P, Q), mul3(Q, P)) / (frobenius3(P) * frobenius3(Q) || 1);
  }

  /** Length of a stage path: s runs from 0 (identity) to this (A). */
  stageCount(path: StagePath): number {
    return path === 'svd' ? 3 : this.factors.length;
  }

  /**
   * The map part-way from the identity to A, for playing it: 'svd' is rotate, stretch, rotate
   * (`svdPath`); 'factors' applies one matrix after the other, the rightmost first, each by its own SVD.
   */
  mapStage(path: StagePath, s: number): Mat3 {
    const end = this.stageCount(path);
    if (s >= end) return [...this.A];
    if (path === 'svd') return svdPath(this.analysis().svd, s);
    const done = Math.floor(Math.max(0, s));
    let D = identity3();
    for (let i = 0; i < done; i++) D = mul3(this.factors[end - 1 - i]!, D);
    return mul3(svdPath(svd3(this.factors[end - 1 - done]!), 3 * (Math.max(0, s) - done)), D);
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
    } else if (id === 'mirror') {
      const H = mirrorOf(ch.mark!);
      const e = distance3(this.A, H) / frobenius3(H);
      ok = e <= MATCH_TOLERANCE;
      this.progress = ok ? 'Mirrored' : det3(this.A) >= 0 ? 'Space is not turned inside out yet (det A ≥ 0)' : `Inside out, but off the mirror by ${(100 * e).toFixed(1)} %`;
    } else if (id === 'flatten') {
      const v = ch.mark!;
      const w = this.mapAt(v);
      const moved = Math.hypot(w[0] - v[0], w[1] - v[1], w[2] - v[2]) / norm(v);
      const { sigma } = svd3(this.A);
      const thin = Math.abs(sigma[2]) <= FLAT_THICKNESS;
      const wide = sigma[1] >= FLAT_WIDTH;
      ok = thin && wide && moved <= MATCH_TOLERANCE;
      this.progress = ok
        ? 'Flat, and the arrow stayed'
        : !thin
          ? `Space is still ${Math.abs(sigma[2]).toFixed(2)} thick`
          : !wide
            ? 'Too flat: a line or a point, not a plane'
            : `Flat, but the arrow moved by ${(100 * moved).toFixed(1)} %`;
    } else if (id === 'commute') {
      const R = ch.given!;
      const kept = this.factors.findIndex((F) => distance3(F, R) <= MATCH_TOLERANCE * frobenius3(R));
      const other = this.factors[1 - kept];
      const { sigma } = svd3(other ?? identity3());
      const stretches = sigma[0] >= COMMUTE_STRETCH * Math.abs(sigma[2]);
      const c = this.commutator();
      ok = this.factors.length === 2 && kept >= 0 && stretches && c <= COMMUTE_TOLERANCE;
      this.progress = ok
        ? 'Same result in either order'
        : this.factors.length < 2 || kept < 0
          ? 'The 30° rotation has to stay in the chain, with a second matrix'
          : !stretches
            ? 'The other matrix does not change any shape yet'
            : `The two orders still differ by ${(100 * c).toFixed(1)} % (within ${100 * COMMUTE_TOLERANCE} % counts)`;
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

  /** The running state, as a copy. The setup is `serialize()`. */
  running(): MatricesRun {
    return {
      stepIndex: this.stepIndex,
      positions: this.positions.slice(),
      stopAt: this.stopAt.slice(),
      flowMap: [...this.flowMap] as Mat3,
      logVolume: this.logVolume,
      flowMapStop: this.flowMapStop,
    };
  }

  /**
   * Continue from a saved running state, after `deserialize` has loaded its setup. False, with nothing changed,
   * if `run` is damaged or belongs to another setup.
   */
  resume(run: unknown): boolean {
    const r = run as Partial<MatricesRun> | null;
    const n = this.stopAt.length;
    const ok =
      !!r && Number.isInteger(r.stepIndex) && r.stepIndex! >= 0 &&
      r.positions instanceof Float64Array && r.positions.length === 3 * n && r.positions.every(Number.isFinite) &&
      r.stopAt instanceof Int32Array && r.stopAt.length === n &&
      Array.isArray(r.flowMap) && r.flowMap.length === 9 && r.flowMap.every(Number.isFinite) &&
      Number.isFinite(r.logVolume) && Number.isInteger(r.flowMapStop);
    if (!ok) return false;
    const s = r as MatricesRun;
    this.stepIndex = s.stepIndex;
    this.positions = s.positions.slice();
    this.stopAt = s.stopAt.slice();
    this.flowMap = [...s.flowMap] as Mat3;
    this.logVolume = s.logVolume;
    this.flowMapStop = s.flowMapStop;
    this.epoch++;
    return true;
  }
}
