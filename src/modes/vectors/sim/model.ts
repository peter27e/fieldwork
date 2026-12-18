import type { Vec3 } from '../../../physics/core/vec3';
import type { ParticleKind } from '../../../physics/vectors/units';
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

/** Workspace: an axis-aligned cube of half-size BOUNDS cm around the origin. */
export const BOUNDS = 12;
export const MAX_CHARGES = 16;
export const MAX_WIRES = 8;
export const MAX_GUNS = 4;

/** Keep a coordinate 0.2 cm inside the workspace. */
export const clampToBounds = (x: number): number => Math.max(-BOUNDS + 0.2, Math.min(BOUNDS - 0.2, x));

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
