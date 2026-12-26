import { add, cross, dot, isVec3, norm, normalize, perpendicular, scale, type Vec3 } from '../../../physics/core/vec3';
import { PARTICLES, type ParticleKind } from '../../../physics/vectors/units';
import type { Constants, FieldSources, SurfaceBump, LoopBump } from '../../../physics/vectors/types';

/**
 * Scene model of Vectors mode. Everything is stored in natural units
 * (1 cm, 1 nC, T₀ = 1 cm / c, E₀, B₀, I₀; see physics/vectors/units.ts).
 * The UI converts to SI for display.
 */
export interface ChargeObj {
  kind: 'charge';
  id: string;
  pos: Vec3;
  q: number;
  radius: number;
  locked?: boolean;
}

export interface WireObj {
  kind: 'wire';
  id: string;
  point: Vec3;
  dir: Vec3;
  current: number;
  radius: number;
  locked?: boolean;
}

/** A uniform field filling all space; `pos` only places its gizmo. */
export interface UniformObj {
  kind: 'uniformE' | 'uniformB';
  id: string;
  pos: Vec3;
  dir: Vec3;
  magnitude: number;
  locked?: boolean;
}

/** A single CPU-integrated (float64) test particle with a trail. */
export interface ParticleObj {
  kind: 'particle';
  id: string;
  pos: Vec3;
  dir: Vec3;
  /** Launch speed as a fraction of c (β). */
  speed: number;
  species: ParticleKind;
  locked?: boolean;
}

/** An emitter of many particles, integrated on the GPU (float32). */
export interface GunObj {
  kind: 'gun';
  id: string;
  pos: Vec3;
  dir: Vec3;
  speed: number;
  species: ParticleKind;
  /** Cone half-angle of the beam in radians. */
  spread: number;
  locked?: boolean;
}

export interface SurfaceObj {
  kind: 'surface';
  id: string;
  center: Vec3;
  radius: number;
  axes: Vec3;
  bumps: SurfaceBump[];
  locked?: boolean;
}

export interface LoopObj {
  kind: 'loop';
  id: string;
  center: Vec3;
  normal: Vec3;
  radius: number;
  stretch: [number, number];
  bumps: LoopBump[];
  locked?: boolean;
}

/** Challenge props: a ring the particle must pass, and a point where E must vanish. */
export interface GateObj {
  kind: 'gate';
  id: string;
  center: Vec3;
  normal: Vec3;
  radius: number;
  locked: true;
}

export interface TargetObj {
  kind: 'target';
  id: string;
  pos: Vec3;
  locked: true;
}

export type VObject = ChargeObj | WireObj | UniformObj | ParticleObj | GunObj | SurfaceObj | LoopObj | GateObj | TargetObj;
export type VKind = VObject['kind'];

export type LineMode = '3d' | 'plane';
export type SliceOverlay = 'none' | 'potential' | 'div' | 'curl' | 'grad';
export type TracerField = 'E' | 'B' | 'off';

export interface ViewSettings {
  eLines: boolean;
  bLines: boolean;
  lineMode: LineMode;
  /** Field lines per nC (E) or per wire (B). */
  lineDensity: number;
  equipotentials: boolean;
  arrows: boolean;
  tracers: TracerField;
  slice: SliceOverlay;
  sliceHeight: number;
  trails: boolean;
  forces: boolean;
}

export interface VectorsState {
  objects: VObject[];
  view: ViewSettings;
  constants: Constants;
  challenge: string | null;
}

export const DEFAULT_VIEW: ViewSettings = {
  eLines: true,
  bLines: true,
  lineMode: 'plane',
  lineDensity: 8,
  equipotentials: false,
  arrows: false,
  tracers: 'E',
  slice: 'none',
  sliceHeight: 0,
  trails: true,
  forces: true,
};

let nextId = 1;
export const newId = (kind: VKind): string => `${kind}-${(nextId++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * How far bump k of a surface or loop goes if it is pulled to `wanted`: from −0.6 to 1.5, and only as deep as the dents next to it allow. Together
 * they could reach the centre; the surface would then pass through itself and have no inside any more, so that Gauss's law seems to fail.
 */
export function limitBump(o: SurfaceObj | LoopObj, k: number, wanted: number): number {
  const centres: Vec3[] = o.kind === 'surface' ? o.bumps.map((b) => b.dir) : o.bumps.map((b) => [Math.cos(b.angle), Math.sin(b.angle), 0]);
  const c = centres[k]!;
  // the radius is looked at all around the bump, 0.1 rad apart; a loop has two sides only
  const [e1, sides]: [Vec3, number] = o.kind === 'surface' ? [perpendicular(c), 36] : [[-c[1], c[0], 0], 2];
  const e2 = cross(c, e1);
  let deepest = -0.6;
  for (let g = 0; g < 2.5 * o.bumps[k]!.width; g += 0.1) {
    for (let j = 0; j < sides; j++) {
      const turn = (2 * Math.PI * j) / sides;
      const n = add(scale(c, Math.cos(g)), add(scale(e1, Math.sin(g) * Math.cos(turn)), scale(e2, Math.sin(g) * Math.sin(turn))));
      const bell = (i: number): number => Math.exp(-(Math.acos(Math.max(-1, Math.min(1, dot(n, centres[i]!)))) ** 2) / (2 * o.bumps[i]!.width ** 2));
      const others = o.bumps.reduce((r, b, i) => (i === k ? r : r + b.amplitude * bell(i)), 1);
      // a tenth of the radius is left at the bump itself, and half of that where it only just reaches, or nothing could be pushed in next to a deep dent
      deepest = Math.max(deepest, (0.05 * (1 + bell(k)) - others) / bell(k));
    }
  }
  // outwards it may always go, also in an old scene that is deeper than this
  return Math.min(1.5, Math.max(wanted, Math.min(deepest, o.bumps[k]!.amplitude)));
}

const isBetween = (x: unknown, least: number, most: number): boolean => Number.isFinite(x) && (x as number) >= least && (x as number) <= most;
/** A length in cm or a factor of one. All that the app makes lies well within; a ball of 1e-9 cm on a surface would keep the integrals busy for minutes. */
const isSize = (x: unknown): boolean => isBetween(x, 1e-3, 1e3);
const pointsSomewhere = (v: unknown): boolean => isVec3(v) && Number.isFinite(norm(v)) && norm(v) > 0;
const areBumps = (bumps: unknown, at: (b: SurfaceBump & LoopBump) => boolean): boolean =>
  Array.isArray(bumps) && bumps.every((b) => !!b && at(b) && Number.isFinite(b.amplitude) && isBetween(b.width, 0.1, 3)); // rad; the app makes 0.35 and 0.45

/** Is `o` (from a file) an object with everything its kind needs? Its id is not looked at. */
export function isObject(o: VObject | null | undefined): o is VObject {
  switch (o?.kind) {
    case 'charge':
      return isVec3(o.pos) && Number.isFinite(o.q) && isSize(o.radius);
    case 'wire':
      return isVec3(o.point) && pointsSomewhere(o.dir) && Number.isFinite(o.current) && isSize(o.radius);
    case 'uniformE':
    case 'uniformB':
      return isVec3(o.pos) && pointsSomewhere(o.dir) && Number.isFinite(o.magnitude);
    case 'particle':
    case 'gun':
      return isVec3(o.pos) && pointsSomewhere(o.dir) && Number.isFinite(o.speed) && o.speed >= 0 && o.speed < 1 && Object.hasOwn(PARTICLES, o.species) && (o.kind === 'particle' || Number.isFinite(o.spread));
    case 'surface':
      return isVec3(o.center) && isSize(o.radius) && isVec3(o.axes) && o.axes.every(isSize) && areBumps(o.bumps, (b) => pointsSomewhere(b.dir));
    case 'loop':
      return (
        isVec3(o.center) && pointsSomewhere(o.normal) && isSize(o.radius) && Array.isArray(o.stretch) && o.stretch.length === 2 && o.stretch.every(isSize) &&
        areBumps(o.bumps, (b) => Number.isFinite(b.angle))
      );
    case 'gate':
      return isVec3(o.center) && pointsSomewhere(o.normal) && isSize(o.radius);
    case 'target':
      return isVec3(o.pos);
    default:
      return false;
  }
}

/** Make the directions of `o` unit vectors: one typed by hand counts by where it points. Those that are unit vectors keep every bit. */
export function straighten(o: VObject): void {
  const directions = 'dir' in o ? [o.dir] : 'normal' in o ? [o.normal] : o.kind === 'surface' ? o.bumps.map((b) => b.dir) : [];
  for (const v of directions) if (Math.abs(norm(v) - 1) > 1e-12) normalize(v, v);
}

/** Build the physics sources from the scene objects. */
export function fieldSources(objects: VObject[]): FieldSources {
  const src: FieldSources = { charges: [], wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0] };
  for (const o of objects) {
    if (o.kind === 'charge') src.charges.push({ pos: o.pos, q: o.q, radius: o.radius });
    else if (o.kind === 'wire') src.wires.push({ point: o.point, dir: o.dir, current: o.current, radius: o.radius });
    else if (o.kind === 'uniformE') {
      src.uniformE[0] += o.dir[0] * o.magnitude;
      src.uniformE[1] += o.dir[1] * o.magnitude;
      src.uniformE[2] += o.dir[2] * o.magnitude;
    } else if (o.kind === 'uniformB') {
      src.uniformB[0] += o.dir[0] * o.magnitude;
      src.uniformB[1] += o.dir[1] * o.magnitude;
      src.uniformB[2] += o.dir[2] * o.magnitude;
    }
  }
  return src;
}

export const MAX_CHARGES = 16;
export const MAX_WIRES = 8;
export const MAX_GUNS = 4;

/** The point an object is placed and moved by. */
export function anchorOf(o: VObject): Vec3 {
  switch (o.kind) {
    case 'wire':
      return o.point;
    case 'surface':
    case 'loop':
    case 'gate':
      return o.center;
    default:
      return o.pos;
  }
}

export function setAnchor(o: VObject, p: Vec3): void {
  switch (o.kind) {
    case 'wire':
      o.point = p;
      break;
    case 'surface':
    case 'loop':
    case 'gate':
      o.center = p;
      break;
    default:
      o.pos = p;
  }
}
