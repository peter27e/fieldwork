import type { Region } from '../../../physics/core/region';
import { toLocal } from '../../../physics/core/region';
import type { Vec3 } from '../../../physics/core/vec3';
import { identity3, type Mat3 } from '../../../physics/matrices/mat3';
import { maxShear, strain, traction, vonMises, type Traction } from '../../../physics/tensors/stress';
import { apply, fromAxes, inAxes, principal, type Principal, type Sym3 } from '../../../physics/tensors/symmetric';
import { aimAxis, axisOf, clamp, entry, isCount, isNumber, isVec, no, OK, readAxes, rotated, sameNumbers, spunAxes, unit, type ActionResult } from './common';
import {
  CLEAN, HALF, MATERIALS, MAX_LOAD, MAX_TURN, SQUEEZE, STRESS_CHALLENGES, STRESS_DT, STRESS_PRESETS, type Material, type StressExperiment, type Turning,
} from './stressModel';

/** Local unit: 1 cm. */
export const STRESS_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 14, worldPerUnit: 0.45 };

export interface StressSetup extends StressExperiment {
  v: 1;
  challenge: string | null;
}

export interface StressRun {
  stepIndex: number;
  since: number;
}

const DEG = Math.PI / 180;
/** Index into `Sym3` of the component in row i, column j. */
const AT = [[0, 5, 4], [5, 1, 3], [4, 3, 2]] as const;

/** A block under a uniform stress that the player sets, a cut through it, and the player's axes. No view. */
export class StressSim {
  sigma: Sym3 = [0, 0, 0, 0, 0, 0];
  materialId = 'steel';
  /** The axes and the cut when the turning began (`since`). */
  private axes0: Mat3 = identity3();
  private cut0: Vec3 = [1, 0, 0];
  turning: Turning = 'still';
  speed = 20;
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  private since = 0;
  /** Counts every change except the passing of time. */
  revision = 0;

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('pull');
  }

  get material(): Material {
    return MATERIALS[this.materialId]!;
  }

  // ------------------------------------------------------------------ time: only the cut or the axes turn
  time(): number {
    return this.stepIndex * STRESS_DT;
  }

  step(direction: 1 | -1): void {
    this.stepIndex += direction;
  }

  /** Time starts again, with the cut and the axes as they were last set. */
  reset(): void {
    this.stepIndex = 0;
    this.since = 0;
    this.revision++;
  }

  private angle(): number {
    return this.speed * DEG * STRESS_DT * (this.stepIndex - this.since);
  }

  /** Unit normal of the cut now. It turns about the player's z axis. */
  cut(): Vec3 {
    return this.turning === 'cut' ? rotated(this.cut0, axisOf(this.axes0, 2), this.angle()) : this.cut0;
  }

  axes(): Mat3 {
    return this.turning === 'axes' ? spunAxes(this.axes0, this.angle()) : this.axes0;
  }

  /** What turned so far becomes the new start, so that a change does not make it jump. */
  private fold(): void {
    this.cut0 = [...this.cut()];
    this.axes0 = [...this.axes()];
    this.since = this.stepIndex;
  }

  // ------------------------------------------------------------------ setting up
  private changed(): ActionResult {
    this.revision++;
    this.judge();
    return OK;
  }

  maxLoad(): number {
    return MAX_LOAD * this.material.limit;
  }

  /** The limit for a load that does not depend on the axes: six components at `maxLoad` give a main stress of three times that. */
  private tooMuch(sigma: Sym3, m: Material = this.material): boolean {
    const [a, , c] = principal(sigma).values;
    return !(Math.max(Math.abs(a), Math.abs(c)) <= 3 * MAX_LOAD * m.limit * (1 + 1e-9)); // 1e-9: rounding of a load at the limit
  }

  private load(sigma: Sym3): ActionResult {
    if (this.tooMuch(sigma)) return no('That is more than any material bears. Nothing was changed.');
    this.sigma = sigma;
    return this.changed();
  }

  /** Component in row i, column j of the player's axes, MPa; the mirrored one follows. */
  setComponent(i: number, j: number, value: number): ActionResult {
    const max = this.maxLoad();
    if (!Number.isFinite(value) || Math.abs(value) > max) return no(`Stresses from −${max} to ${max} MPa here; nothing was changed.`);
    const c = this.components();
    c[AT[i]![j]!] = value;
    return this.load(fromAxes(c, this.axes()));
  }

  /** The force per area on the face towards block axis k, MPa. Its neighbours get the same shear, or the block would start to spin. */
  setFace(k: number, t: Vec3): ActionResult {
    if (!t.every(Number.isFinite)) return no('That is not a load.');
    const max = this.maxLoad();
    const next: Sym3 = [...this.sigma];
    for (let i = 0; i < 3; i++) next[AT[k]![i]!] = clamp(t[i]!, -max, max);
    return this.load(next);
  }

  /** The load keeps its share of the strength, so that steel and rubber can be compared. */
  setMaterial(id: string): ActionResult {
    const m = entry(MATERIALS, id);
    if (!m) return no('This material does not exist.');
    const f = m.limit / this.material.limit;
    if (f !== 1) this.sigma = this.sigma.map((x) => x * f) as Sym3;
    this.materialId = id;
    return this.changed();
  }

  setCut(n: Vec3): ActionResult {
    const u = unit(n);
    if (!u) return no('A cut needs a direction.');
    this.fold();
    this.cut0 = u;
    return this.changed();
  }

  setAxes(R: Mat3): void {
    if (!readAxes(R)) return;
    this.fold();
    this.axes0 = [...R];
    this.changed();
  }

  aimAxis(i: number, to: Vec3): void {
    this.setAxes(aimAxis(this.axes(), i, to));
  }

  setTurning(t: Turning): void {
    this.fold();
    this.turning = t;
    this.changed();
  }

  setSpeed(degrees: number): void {
    if (!isNumber(degrees)) return;
    this.fold();
    this.speed = clamp(degrees, -MAX_TURN, MAX_TURN);
    this.changed();
  }

  loadPreset(id: string): boolean {
    const p = entry(STRESS_PRESETS, id);
    if (!p) return false;
    this.challenge = null;
    this.setUp(p);
    return true;
  }

  private setUp(p: StressExperiment): void {
    this.sigma = [...p.sigma];
    this.materialId = p.material;
    this.axes0 = [...p.axes];
    this.cut0 = unit(p.cut)!;
    this.turning = p.turning;
    this.speed = p.speed;
    this.reset();
  }

  // ------------------------------------------------------------------ what follows
  /** The stress in the player's axes. */
  components(): Sym3 {
    return inAxes(this.sigma, this.axes());
  }

  principal(): Principal {
    return principal(this.sigma);
  }

  /** Force per area on a cut with this normal, MPa. */
  traction(n: Vec3 = this.cut()): Traction {
    return traction(this.sigma, n);
  }

  vonMises(): number {
    return vonMises(this.sigma);
  }

  /** Equivalent stress over the strength of the material: from 1 on it yields. */
  share(): number {
    return this.vonMises() / this.material.limit;
  }

  strain(): Sym3 {
    return strain(this.sigma, this.material);
  }

  // ------------------------------------------------------------------ queries for a host
  /** The stress at a point of the world, MPa, or null outside the block. */
  stressAtWorld(p: Vec3): Sym3 | null {
    return toLocal(this.region, p).every((x) => Math.abs(x) <= HALF) ? [...this.sigma] : null;
  }

  /** Force in newtons on a flat patch of `area` cm² with the unit normal n: what the side towards n exerts on the other side. */
  forceOn(n: Vec3, area: number): Vec3 {
    // 1 MPa = 100 N/cm²
    return apply(this.sigma, n).map((x) => 100 * area * x) as Vec3;
  }

  /** How far a point of the block (cm from its middle) has moved, cm, true to scale. */
  displacementAt(p: Vec3): Vec3 {
    return apply(this.strain(), p);
  }

  // ------------------------------------------------------------------ challenges
  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = entry(STRESS_CHALLENGES, id);
    if (!c) return false;
    this.setUp(c);
    this.challenge = id;
    return true;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge === 'noshear') {
      const left = this.traction().tau / maxShear(this.sigma);
      const text = `Shear left: ${(100 * left).toFixed(1)} % of the largest one, at most ${100 * CLEAN} %`;
      const given = STRESS_CHALLENGES.noshear!.sigma;
      // each change of the material rounds the load twice, 2.2e-16 each time: 1e-12 is over two thousand changes, and far less than any change a hand can make
      const same = this.sigma.every((x, i) => Math.abs(x - given[i]!) <= 1e-12 * MATERIALS.steel!.limit);
      if (!same || this.materialId !== 'steel') return { met: false, text: 'The load was changed. Start the challenge again.' };
      if (this.turning === 'cut') return { met: false, text: `${text} · the cut has to stand still` };
      return { met: left <= CLEAN, text };
    }
    if (this.challenge === 'squeeze') {
      const need = SQUEEZE * MATERIALS.steel!.limit;
      const weakest = -Math.max(this.sigma[0], this.sigma[1], this.sigma[2]);
      const share = this.share();
      const text = `Weakest push on a face: ${Math.max(0, weakest).toFixed(0)} of ${need} MPa · von Mises stress ${(100 * share).toFixed(0)} % of the yield strength`;
      if (this.materialId !== 'steel') return { met: false, text: `${text} · it has to be steel` };
      return { met: weakest >= need && share < 1, text };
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
  serialize(): StressSetup {
    return {
      v: 1, sigma: [...this.sigma], material: this.materialId, axes: [...this.axes0], cut: [...this.cut0], turning: this.turning, speed: this.speed, challenge: this.challenge,
    };
  }

  /** Load a setup; the clock runs on, and what turns goes on if only something else has changed (Undo of a load). Refuses anything that is not one and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<StressSetup> | null;
    const bad = no('This save is not a block under stress.');
    if (!s || typeof s !== 'object' || s.v !== 1 || !Array.isArray(s.sigma) || s.sigma.length !== 6 || !s.sigma.every(isNumber)) return bad;
    const m = entry(MATERIALS, s.material);
    const axes = readAxes(s.axes);
    const cut = isVec(s.cut) ? unit(s.cut) : null;
    if (!m || !axes || !cut || !isNumber(s.speed) || !['still', 'cut', 'axes'].includes(s.turning as string)) return bad;
    if (this.tooMuch(s.sigma as Sym3, m)) return bad;
    const speed = clamp(s.speed, -MAX_TURN, MAX_TURN);
    if (s.turning !== this.turning || speed !== this.speed || !sameNumbers(cut, this.cut0) || !sameNumbers(axes, this.axes0)) this.since = this.stepIndex;
    this.sigma = [...s.sigma] as Sym3;
    this.materialId = s.material!;
    this.axes0 = axes;
    this.cut0 = cut;
    this.turning = s.turning!;
    this.speed = speed;
    this.challenge = entry(STRESS_CHALLENGES, s.challenge) ? s.challenge! : null;
    this.revision++;
    return OK;
  }

  running(): StressRun {
    return { stepIndex: this.stepIndex, since: this.since };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<StressRun> | null;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || !Number.isSafeInteger(r.since) || !isCount(Math.abs(r.stepIndex! - r.since!))) return false;
    this.stepIndex = r.stepIndex!;
    this.since = r.since!;
    this.revision++;
    return true;
  }
}
