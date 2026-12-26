import type { Region } from '../../../physics/core/region';
import type { Vec3 } from '../../../physics/core/vec3';
import { leftOut, quinticError, quinticNet, quinticTopology, shadow, type Vec4 } from '../../../physics/strings/quintic';
import { clamp, entry, isNumber, no, OK, type ActionResult } from './common';
import { PIECES, SHAPE_PRESETS, type ShapeExperiment } from './shapeModel';

/** Local unit: the unit of z₁ and z₂. The farthest corner of the slice is 1.6 away from its middle. */
export const SHAPE_REGION: Region = { center: [0, 0, 0], halfSize: 1.7, worldPerUnit: 2.2 };
/** A step turns the shadow by so many degrees. */
export const STEP = 0.1;

export interface ShapeSetup extends ShapeExperiment {
  v: 1;
}

export interface ShapeRun {
  stepIndex: number;
  /** The step at which `alpha` was the angle. */
  since: number;
}

type Net = ReturnType<typeof quinticNet>;
let net: Net | null = null;
/** The points of the slice that are drawn. The same for everyone, never changed. */
export const shapeNet = (): Net => (net ??= quinticNet(40, 20));

/** From 0 up to, but not including, 360. */
function turned(degrees: number): number {
  const a = degrees % 360;
  const b = a < 0 ? a + 360 : a;
  return b < 360 ? b + 0 : 0; // + 0: no −0
}

/** The slice z₁⁵ + z₂⁵ = 1 in four dimensions, and its shadow in three, which turns while time passes. No view. */
export class ShapeSim {
  setup!: Readonly<ShapeExperiment>;
  stepIndex = 0;
  /** Counts every change except the passing of time. */
  revision = 0;
  private since = 0;
  /** The largest error of each piece. */
  private errors: number[] | null = null;

  constructor(readonly region: Region) {
    this.loadPreset('whole');
  }

  // ------------------------------------------------------------------ what there is to see
  /** Of the shadow, in degrees, `part` of a step from now. */
  angle(part = 0): number {
    return turned(this.setup.alpha + (this.stepIndex - this.since + part) * STEP);
  }

  /** Where a point of the slice is seen, in local units. */
  place(z: Vec4, part = 0): Vec3 {
    return shadow(z, (this.angle(part) * Math.PI) / 180);
  }

  /** How far it is out in the direction that one does not see. */
  leftOut(z: Vec4, part = 0): number {
    return leftOut(z, (this.angle(part) * Math.PI) / 180);
  }

  count(): { parts: number; holes: number; ends: number } {
    return quinticTopology(this.setup.pieces);
  }

  /** The largest |z₁⁵ + z₂⁵ − 1| over all points that are drawn. */
  error(): number {
    const { z, points } = shapeNet();
    this.errors ??= Array.from({ length: PIECES }, (_, piece) => {
      let most = 0;
      for (let i = piece * points; i < (piece + 1) * points; i++) most = Math.max(most, quinticError([z[4 * i]!, z[4 * i + 1]!, z[4 * i + 2]!, z[4 * i + 3]!]));
      return most;
    });
    return Math.max(...this.errors.slice(0, this.setup.pieces));
  }

  // ------------------------------------------------------------------ changes and time
  /** A set angle is the one of this moment. Without one, the turning goes on as if nothing had happened. */
  set(patch: Partial<ShapeExperiment>): ActionResult {
    const e = { ...this.setup, ...patch };
    if (!isNumber(e.alpha) || !isNumber(e.pieces) || typeof e.everywhere !== 'boolean') return no('This is not a setting of the shape.');
    this.setup = { alpha: turned(e.alpha), pieces: Math.round(clamp(e.pieces, [1, PIECES])), everywhere: e.everywhere };
    if ('alpha' in patch) this.since = this.stepIndex;
    this.revision++;
    return OK;
  }

  /** Degrees since the start, `part` of a step from now. */
  time(part = 0): number {
    return (this.stepIndex + part) * STEP;
  }

  step(direction: 1 | -1): void {
    this.stepIndex += direction;
  }

  reset(): void {
    this.stepIndex = this.since = 0;
    this.revision++;
  }

  loadPreset(id: string): boolean {
    const p = entry(SHAPE_PRESETS, id);
    if (!p) return false;
    this.setup = p;
    this.reset();
    return true;
  }

  // ------------------------------------------------------------------ persistence
  serialize(): ShapeSetup {
    return { v: 1, ...this.setup };
  }

  /** Load a setup. Refuses anything that is not one and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<ShapeSetup> | null;
    if (!s || typeof s !== 'object' || s.v !== 1) return no('This save is not a hidden shape.');
    // spelled out: a missing entry has to be refused, not taken from what is there
    const others = { pieces: s.pieces!, everywhere: s.everywhere! };
    // Undo of another change must not turn it
    return this.set(s.alpha === this.setup.alpha ? others : { alpha: s.alpha!, ...others });
  }

  running(): ShapeRun {
    return { stepIndex: this.stepIndex, since: this.since };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<ShapeRun> | null;
    if (!r || !Number.isSafeInteger(r.stepIndex) || !Number.isSafeInteger(r.since)) return false;
    this.stepIndex = r.stepIndex!;
    this.since = r.since!;
    this.revision++;
    return true;
  }
}
