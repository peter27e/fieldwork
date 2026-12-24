import type { Vec3 } from '../../../physics/core/vec3';
import { identity3, type Mat3 } from '../../../physics/matrices/mat3';

/** Seconds per step. The fastest body here turns by 0.06 rad in it; the error of the method is of fourth order in that. */
export const BODY_DT = 0.001;
export const BODY_STEPS_PER_SECOND = 1000;
/** Edge of a cube, m. */
export const EDGE = 0.1;
export const MAX_CUBES = 60;
/** Cubes sit at whole numbers from −SPAN to SPAN. */
export const SPAN = 5;
/** rad/s. */
export const MAX_SPEED = 25;
export const MAX_OMEGA = 60;
/** The motor switches itself off when the body turns this fast, rad/s. */
export const MOTOR_SPEED = 50;
/** N·s */
export const MAX_PUSH = 20;
/** N·m */
export const MAX_TORQUE = 2;
/** m/s² */
export const MAX_GRAVITY = 25;
export const G_EARTH = 9.81;

export interface Stuff {
  name: string;
  /** kg/m³ */
  density: number;
}
export const STUFF: Record<string, Stuff> = {
  wood: { name: 'Wood', density: 600 },
  aluminium: { name: 'Aluminium', density: 2700 },
  steel: { name: 'Steel', density: 7850 },
  lead: { name: 'Lead', density: 11340 },
};
export const STUFF_ORDER = ['wood', 'aluminium', 'steel', 'lead'];
/** kg */
export const cubeMass = (id: string): number => STUFF[id]!.density * EDGE ** 3;

export interface Brick {
  /** Whole numbers: place on the grid of the body. */
  at: Vec3;
  stuff: string;
}

/** Throw about the principal axis with the smallest, middle or largest moment of inertia, or about a direction of the player's own. */
export type SpinAxis = 'small' | 'middle' | 'large' | 'own';

export interface Throw {
  axis: SpinAxis;
  /** Unit vector in the body's axes, for 'own'. */
  own: Vec3;
  /** rad/s */
  speed: number;
  /** Degrees beside that axis. */
  off: number;
  /** Degrees by which the body leans over at the start. */
  lean: number;
}

export interface BodyExperiment {
  bricks: Brick[];
  /** The point that is held, in grid units of the body; null for a body that floats. */
  pivot: Vec3 | null;
  /** m/s², acts only on a body that is held. */
  gravity: number;
  /** Motor about the vertical, N·m. */
  torque: number;
  start: Throw;
  /** Rows: the player's axes, in the body's axes or in space. */
  axes: Mat3;
  axesOn: 'body' | 'space';
}

const brick = (stuff: string, ...at: [number, number, number][]): Brick[] => at.map((a) => ({ at: a, stuff }));
/** All whole points of a box. */
const box = (stuff: string, x: [number, number], y: [number, number], z: [number, number]): Brick[] => {
  const out: Brick[] = [];
  for (let i = x[0]; i <= x[1]; i++) for (let j = y[0]; j <= y[1]; j++) for (let k = z[0]; k <= z[1]; k++) out.push({ at: [i, j, k], stuff });
  return out;
};

const floating = { pivot: null, gravity: G_EARTH, torque: 0, axes: identity3(), axesOn: 'body' as const };
const spin = (axis: SpinAxis, speed: number, off = 1, lean = 0): Throw => ({ axis, own: [0, 1, 0], speed, off, lean });

/** A wing nut: a crossbar on a short stem. */
const wingNut = [...box('steel', [-2, 2], [0, 0], [0, 0]), ...box('steel', [0, 0], [1, 2], [0, 0])];
/** A disc of five cubes across on a short axle, held at the lower end of the axle. Low and wide, so that it can stand upright while it spins fast. */
const wheel = [...box('steel', [-2, 2], [1, 1], [-2, 2]).filter((b) => Math.abs(b.at[0] * b.at[2]) < 4), ...brick('wood', [0, 0, 0], [0, 2, 0])];

export const BODY_PRESETS: Record<string, BodyExperiment & { title: string }> = {
  wingnut: { ...floating, title: 'Wing nut', bricks: wingNut, start: spin('middle', 7) },
  book: { ...floating, title: 'Book, about the middle axis', bricks: box('wood', [-1, 1], [-2, 2], [0, 0]), start: spin('middle', 6, 2) },
  stable: { ...floating, title: 'Book, the calm way', bricks: box('wood', [-1, 1], [-2, 2], [0, 0]), start: spin('large', 6, 8, 60) },
  top: { ...floating, title: 'Spinning top', bricks: wheel, pivot: [0, -0.5, 0], start: spin('own', 25, 0, 25) },
  gyroscope: { ...floating, title: 'Wheel on its axle', bricks: wheel, pivot: [0, -0.5, 0], start: spin('own', 25, 0, 90) },
  pendulum: { ...floating, title: 'Pendulum', bricks: [...box('wood', [0, 0], [-3, 0], [0, 0]), ...brick('lead', [0, -4, 0])], pivot: [0, 0.5, 0], start: spin('own', 0, 0, 50) },
  dumbbell: { ...floating, title: 'Lopsided dumbbell', bricks: [...box('wood', [-1, 1], [0, 0], [0, 0]), ...brick('lead', [-2, 0, 0]), ...brick('steel', [2, 0, 0], [2, 1, 0])], start: spin('own', 6, 0) },
};
export const BODY_PRESET_ORDER = ['wingnut', 'book', 'stable', 'top', 'gyroscope', 'pendulum', 'dumbbell'];

/** Flip: at most this far beside the axis at the start, degrees; over this many times; at least this fast, rad/s. */
export const FLIP_OFF = 3;
export const FLIP_COUNT = 2;
export const FLIP_SPEED = 2;
/** Alike: the largest moment of inertia is at most this much above the smallest. */
export const ALIKE = 0.01;

export const LEAD_BAR = brick('lead', [-1, 0, 0], [0, 0, 0], [1, 0, 0]);

export const BODY_CHALLENGES: Record<string, BodyExperiment & { title: string; goal: string }> = {
  flip: {
    ...floating,
    title: 'Build a body that flips',
    goal: 'A plain bar never turns over. Change the body and the throw so that it does so twice, all by itself: thrown about one of its main axes, at most 3° beside it, and not poked.',
    bricks: box('steel', [-1, 1], [0, 0], [0, 0]),
    start: spin('large', 6),
  },
  alike: {
    ...floating,
    title: 'Alike in every direction',
    goal: 'Leave the bar of lead where it is and build on it until all main moments of inertia are equal to within 1 %. A plain cube does not count.',
    bricks: LEAD_BAR,
    start: spin('small', 4, 10),
  },
};
export const BODY_CHALLENGE_ORDER = ['flip', 'alike'];
