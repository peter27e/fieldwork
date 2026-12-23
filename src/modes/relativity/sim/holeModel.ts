import type { Vec3 } from '../../../physics/core/vec3';
import { circularSpeed } from '../../../physics/relativity/schwarzschild';

/** Lengths in GM/c², times in GM/c³. Time step far from the hole; closer in, an eye that moves by itself gets shorter ones (`HoleSim.pace`). */
export const HOLE_DT = 1 / 6;
/** 20 GM/c³ per second on the screen at ×1: an orbit at r = 10 takes ten seconds. */
export const HOLE_STEPS_PER_SECOND = 120;

/** The black hole in the middle of our galaxy, solar masses. */
export const SGR_A = 4.3e6;
export const MIN_MASS = 1;
export const MAX_MASS = 1e11;

export const DISK_INNER = 6;
export const DISK_OUTER = 18;

/** Range of radii one can choose. */
export const MIN_R = 2.05;
export const MAX_R = 60;
export const MAX_SPEED = 0.99;
export const MAX_ITEMS = 12;
/** Largest thrust, c⁴/(GM). Holding still at r = 2.2 takes 0.69. */
export const MAX_PUSH = 1;

/** Something the player put near the hole, always in the plane of the disk. Angles in radians. */
export interface ItemSpec {
  /** A clock an engine holds in place, a clock that moves freely, or a flash of light. */
  kind: 'held' | 'body' | 'light';
  r: number;
  /** Around the hole, the way the disk turns. */
  phi: number;
  /** Measured by someone at rest where it starts, units of c. */
  speed: number;
  /** Direction of the start: 0 is outwards, π/2 the way the disk turns. */
  angle: number;
}

export interface EyeSpec {
  r: number;
  /** Height above the disk as an angle, radians. */
  lift: number;
  /** Held in place by an engine, falling from rest, or on a circular orbit. */
  start: 'held' | 'falling' | 'orbit';
}

export interface HoleSetting {
  title: string;
  eye: EyeSpec;
  items: ItemSpec[];
  disk: boolean;
  /** What the big picture shows: what the eye sees, or space as a surface. */
  show: 'eye' | 'space';
  /** Direction of the first look, degrees to the right of the hole, and the field of view. */
  look?: { yaw: number; fov: number };
}

const DEG = Math.PI / 180;
const held = (r: number, deg: number): ItemSpec => ({ kind: 'held', r, phi: deg * DEG, speed: 0, angle: 0 });
const thrown = (r: number, deg: number, speed: number, angle = 90): ItemSpec => ({ kind: 'body', r, phi: deg * DEG, speed, angle: angle * DEG });
const flash = (r: number, deg: number, angle: number): ItemSpec => ({ kind: 'light', r, phi: deg * DEG, speed: 1, angle: angle * DEG });
/** The eye sits at this angle around the hole. */
export const EYE_PHI = -90 * DEG;

/** Parallel light from the left, at these distances from the line through the hole. */
const BEAM = [-10, -7.5, -5.6, -5.25, -3, 3, 5.25, 5.6, 7.5, 10];

export const HOLE_SETTINGS: Record<string, HoleSetting> = {
  look: { title: 'The black hole', eye: { r: 28, lift: 7 * DEG, start: 'held' }, items: [], disk: true, show: 'eye' },
  clocks: { title: 'Three clocks', eye: { r: 22, lift: 30 * DEG, start: 'held' }, items: [held(2.4, 200), held(4, -60), held(10, 175)], disk: false, show: 'eye' },
  drop: { title: 'A clock falls', eye: { r: 16, lift: 20 * DEG, start: 'held' }, items: [held(8, -150), thrown(8, -80, 0, 0)], disk: false, show: 'eye' },
  fall: { title: 'Fall in', eye: { r: 12, lift: 25 * DEG, start: 'falling' }, items: [], disk: true, show: 'eye', look: { yaw: 42, fov: 84 } },
  orbit: { title: 'In orbit', eye: { r: 10, lift: 12 * DEG, start: 'orbit' }, items: [], disk: true, show: 'eye' },
  rosette: { title: 'An orbit that turns', eye: { r: 34, lift: 50 * DEG, start: 'held' }, items: [thrown(7.5, 90, 0.4555)], disk: false, show: 'space' },
  light: {
    title: 'Light bends', eye: { r: 34, lift: 50 * DEG, start: 'held' }, disk: false, show: 'space',
    items: BEAM.map((y) => {
      const r = Math.hypot(22, y);
      const phi = Math.atan2(y, -22);
      return { kind: 'light' as const, r, phi, speed: 1, angle: -phi };
    }),
  },
};

export const HOLE_ORDER = ['look', 'fall', 'orbit', 'clocks', 'drop', 'light', 'rosette'];

/** Light must go round this often (turns). */
export const LIGHT_TURNS = 1.5;
/** A flash counts as sent sideways within 10° of a right angle to the radius: |sin α| above this. */
export const SIDEWAYS = Math.cos((10 * Math.PI) / 180);
/** Rate of the ship's clock, how close, and how round the orbit has to be. */
export const RATE_GOAL = 0.8;
export const RATE_WITHIN = 0.005;
export const ROUND_WITHIN = 0.05;

export const HOLE_CHALLENGES: Record<string, HoleSetting & { goal: string }> = {
  photonOrbit: {
    title: 'Where light circles',
    goal: `Find the radius at which light can orbit the hole. Send a flash sideways that goes round at least ${LIGHT_TURNS} times.`,
    eye: { r: 28, lift: 50 * DEG, start: 'held' },
    items: [flash(5, 0, 90)],
    disk: false,
    show: 'space',
  },
  clockRate: {
    title: 'A slow clock in orbit',
    goal: `Put a ship on a circular orbit on which its clock runs at ${RATE_GOAL * 100} % of the rate far away. It counts after one full turn.`,
    eye: { r: 28, lift: 50 * DEG, start: 'held' },
    items: [thrown(14, 90, Number(circularSpeed(14).toFixed(3)))],
    disk: false,
    show: 'space',
  },
};

export const HOLE_CHALLENGE_ORDER = ['photonOrbit', 'clockRate'];

/** Point of the disk's plane (y is up); phi grows the way the disk turns, counter-clockwise from above. */
export const inPlane = (r: number, phi: number): Vec3 => [r * Math.cos(phi), 0, -r * Math.sin(phi)];
