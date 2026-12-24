import { addScaled, cross, normalize, scale, type Vec3 } from '../../../physics/core/vec3';
import { Surface, type Hill, type Shape } from '../../../physics/tensors/surface';

/** Seconds per step; paths run one unit of length per second. */
export const SURFACE_DT = 0.01;
export const SURFACE_STEPS_PER_SECOND = 200;

/** The base shapes. One unit of length stands for 1 m. */
export const SHAPES: Record<string, { name: string; shape: Shape }> = {
  plane: { name: 'Plane', shape: { kind: 'plane', half: 3 } },
  saddle: { name: 'Saddle', shape: { kind: 'saddle', half: 2.6, a: 2.5 } },
  sphere: { name: 'Sphere', shape: { kind: 'sphere', R: 2 } },
  torus: { name: 'Ring', shape: { kind: 'torus', R: 2, r: 0.85 } },
};
export const SHAPE_ORDER = ['plane', 'saddle', 'sphere', 'torus'];
/** The bare shapes, for coordinates. */
export const BARE: Record<string, Surface> = Object.fromEntries(Object.entries(SHAPES).map(([id, s]) => [id, new Surface(s.shape)]));

export const MAX_HILLS = 24;
export const MAX_HEIGHT = 1.2;
export const MIN_WIDTH = 0.2;
export const MAX_WIDTH = 1.2;
/** Steepest hill: height over width. */
export const MAX_STEEP = 4;
export const MAX_LAUNCHES = 8;
export const MAX_ROW = 15;
/** Longest path. */
export const MAX_LENGTH = 40;
/** Points of a path for the picture: one per PATH_EVERY steps. */
export const PATH_EVERY = 4;
export const MAX_RADIUS = 3;
/** Eye above the ground, and walking speed per second. */
export const EYE = 0.16;
export const WALK_SPEED = 0.8;
/** Longest walk of one call, s. */
export const MAX_WALK = 60;
/** The coordinates of the sphere break down at the poles: the place where they are read keeps this angle from them. */
export const FROM_POLE = 0.06;

export interface Launch {
  /** Base point. */
  at: Vec3;
  /** Direction along the base, unit vector. */
  dir: Vec3;
  /** Paths side by side, and the distance between them. */
  count: number;
  gap: number;
}

export type Loop = { kind: 'circle'; at: Vec3; radius: number } | { kind: 'drawn'; points: Vec3[] };

export interface SurfaceExperiment {
  shape: string;
  hills: Hill[];
  launches: Launch[];
  loop: Loop | null;
  /** Where the player's axes stand, and the axes: (∂u, ∂v) := J·(∂u′, ∂v′), row by row. */
  place: Vec3;
  J: [number, number, number, number];
}

const on = (shape: string, u: number, v: number): Vec3 => BARE[shape]!.fromCoords(u, v);
/** Unit vectors along u and v on a bare base. */
export function frameAt(s: Surface, at: Vec3): [Vec3, Vec3] {
  const [, v] = s.tangents(...s.coords(at));
  const f = normalize(v);
  return [cross(f, s.normal(at)), f];
}
/** Direction at an angle from the u direction towards the v direction: a unit vector along the base. */
export function towards(s: Surface, at: Vec3, degrees: number): Vec3 {
  const [e, f] = frameAt(s, at);
  const a = (degrees * Math.PI) / 180;
  return normalize(addScaled(scale(e, Math.cos(a)), f, Math.sin(a)));
}
const launch = (shape: string, u: number, v: number, degrees: number, count = 1, gap = 0.12): Launch => ({ at: on(shape, u, v), dir: towards(BARE[shape]!, on(shape, u, v), degrees), count, gap });
const hill = (shape: string, u: number, v: number, height: number, width: number): Hill => ({ at: on(shape, u, v), height, width });

const plain = { hills: [], launches: [], loop: null };

export const SURFACE_PRESETS: Record<string, SurfaceExperiment & { title: string }> = {
  hill: {
    ...plain, title: 'A hill as a lens', shape: 'plane', hills: [hill('plane', 0, 0, 0.9, 0.6)], launches: [launch('plane', -2.8, 0, 0, 11, 0.2)], place: on('plane', -0.9, -1.2), J: [1, 0, 0, 1],
  },
  dent: {
    ...plain, title: 'Two hills and a dent', shape: 'plane', hills: [hill('plane', -0.6, 0.9, 0.7, 0.5), hill('plane', -0.4, -1, 0.7, 0.5), hill('plane', 1.2, 0, -0.8, 0.6)],
    launches: [launch('plane', -2.8, 0, 0, 13, 0.18)], place: on('plane', 1.2, 0), J: [1, 0, 0, 1],
  },
  sphere: {
    ...plain, title: 'Carry an arrow round', shape: 'sphere', loop: { kind: 'circle', at: on('sphere', -1.1, 0.5), radius: 1.1 }, place: on('sphere', -1.9, 0.3), J: [1, 0, 0, 1],
  },
  planet: {
    ...plain, title: 'A small planet', shape: 'sphere',
    hills: [hill('sphere', -1.2, 0.35, 0.5, 0.4), hill('sphere', -0.4, 0.9, 0.35, 0.3), hill('sphere', -1.9, -0.3, -0.35, 0.45), hill('sphere', 0.8, 0.2, 0.55, 0.5), hill('sphere', 2.2, -0.4, 0.4, 0.35),
      hill('sphere', -0.6, -0.7, 0.3, 0.3), hill('sphere', 1.6, 0.9, -0.3, 0.4), hill('sphere', 2.9, 0.4, 0.45, 0.4)],
    launches: [launch('sphere', -1.6, -0.5, 60, 5, 0.12)], place: on('sphere', -1.5, 0.7), J: [1, 0, 0, 1],
  },
  ring: {
    ...plain, title: 'Around a ring', shape: 'torus', launches: [launch('torus', -2.6, 0, 0, 7, 0.12), launch('torus', -2.2, Math.PI, 0, 7, 0.03)], place: on('torus', -0.9, 0.9), J: [1, 0, 0, 1],
  },
  saddle: {
    ...plain, title: 'Paths that part', shape: 'saddle', launches: [launch('saddle', -2.4, 0, 0, 9, 0.12)], loop: null, place: on('saddle', 0.9, -1), J: [1, 0, 0, 1],
  },
};
export const SURFACE_PRESET_ORDER = ['hill', 'sphere', 'saddle', 'ring', 'dent', 'planet'];

/** Quarter: how close to 90° the arrow has to come back, degrees. */
export const QUARTER_OFF = 1;
/** Flag: how close a path has to come. */
export const FLAG_NEAR = 0.1;
export const FLAG: Vec3 = on('plane', 2.2, 0.5);

export const SURFACE_CHALLENGES: Record<string, SurfaceExperiment & { title: string; goal: string; flag?: Vec3 }> = {
  quarter: {
    ...plain, title: 'A quarter turn', shape: 'sphere',
    goal: 'Find a loop from which the carried arrow comes back turned by 90°, to within one degree. Let the arrow go round once.',
    loop: { kind: 'circle', at: on('sphere', -1.1, 0.5), radius: 0.7 }, place: on('sphere', -1.9, 0.3), J: [1, 0, 0, 1],
  },
  flag: {
    ...plain, title: 'Straight to the flag', shape: 'plane', flag: FLAG,
    goal: 'Hit the flag behind the hills with a single straightest path from the marked start. Only its direction is yours: aiming straight at the flag does not work.',
    hills: [hill('plane', -0.4, 0.15, 1, 0.5), hill('plane', 0.9, 1.1, 0.6, 0.45), hill('plane', 1, -0.9, -0.7, 0.5)],
    launches: [launch('plane', -2.6, -0.6, 13)], place: on('plane', -1.6, -1.9), J: [1, 0, 0, 1],
  },
};
export const SURFACE_CHALLENGE_ORDER = ['quarter', 'flag'];
