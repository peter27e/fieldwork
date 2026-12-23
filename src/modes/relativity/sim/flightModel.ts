import { nextRandom, randomState } from '../../../physics/core/random';
import type { Vec3 } from '../../../physics/core/vec3';
import { C_SI } from '../../../physics/relativity/units';

/** Seconds of the pilot's own time per step. Thrust steps are exact, so this only sets how often the engine can change its mind. */
export const FLIGHT_DT = 1 / 120;
export const FLIGHT_STEPS_PER_SECOND = 120;

/** Slowed speed of light, m/s: a fast cyclist's speed is a good part of it. */
export const SLOW_C = 20;
export const MIN_C = 5;
export const MAX_C = C_SI;
export const MAX_THRUST = 60;
/** Fastest speed that can be asked for, in units of c (γ ≈ 22). The engine alone can go beyond it. */
export const MAX_BETA = 0.999;
/** The engine stops pushing forwards here (β = 0.99995). Not physics: beyond it the numbers of the picture run out of digits. */
export const MAX_GAMMA = 100;
export const MAX_WARP = 3;

/** Something on the course that glows like a hot body. x runs along the course, y up, z to the right. */
export interface Body {
  kind: 'box' | 'ball' | 'arch';
  /** Middle of the body, metres. For a moving one: at t = 0. */
  x: Vec3;
  /** Full extents, metres (its own rest frame). */
  size: Vec3;
  /** Temperature of its light. */
  kelvin: number;
  /** Bright lines on the surface: none, a grid of squares with this side in metres, or windows. */
  pattern: 'plain' | 'grid' | 'windows';
  /** Speed along x in units of c. */
  beta: number;
  /** Part of the lamp of this flash: it stands where the flash happens, x counts from there. */
  lamp?: 0 | 1;
}

export interface Course {
  title: string;
  bodies: Body[];
  /** The course repeats after this many metres; 0: it does not. */
  period: number;
  /** Moving bodies come back after this many metres. */
  loop: number;
  road: boolean;
  /** Start: height above the road, speed along x (units of c), and the speed the autopilot heads for (null: engine off). */
  start: { x: number; y: number; beta: number; cruise: number | null };
  thrust: number;
  /** Direction the camera looks at the start: angle from the course, degrees. Negative is to the left, where the course runs from left to right as in the diagram. */
  look: number;
  /** Home clock at x = 0 and a turning point there. */
  beacon: number | null;
  /** Two flashes: time in seconds and place along the course in metres. */
  flashes: [Flash, Flash] | null;
}

export interface Flash {
  t: number;
  x: number;
}

const box = (x: number, z: number, size: Vec3, kelvin: number, pattern: Body['pattern'] = 'windows'): Body => ({ kind: 'box', x: [x, size[1] / 2, z], size, kelvin, pattern, beta: 0 });
const ball = (x: Vec3, d: number, kelvin: number, pattern: Body['pattern'] = 'grid'): Body => ({ kind: 'ball', x, size: [d, d, d], kelvin, pattern, beta: 0 });
const arch = (x: number, kelvin: number): Body => ({ kind: 'arch', x: [x, 0, 0], size: [1, 11, 16], kelvin, pattern: 'plain', beta: 0 });

/** Towers on both sides of a road, an arch every 40 m. */
function city(): Body[] {
  const r = randomState(7);
  const out: Body[] = [];
  for (let x = 6; x < 240; x += 12) {
    for (const side of [-1, 1]) {
      const h = 5 + 20 * nextRandom(r) ** 2;
      const w = 5 + 4 * nextRandom(r);
      const t = nextRandom(r);
      out.push(box(x + 2 * nextRandom(r), side * (10 + 5 * nextRandom(r)), [w, h, w], t < 0.6 ? 2600 + 1500 * nextRandom(r) : 5000 + 4500 * nextRandom(r)));
    }
  }
  for (let x = 20; x < 240; x += 40) out.push(arch(x, 7500));
  return out;
}

/** Balls and cubes scattered in space. */
function drift(): Body[] {
  const r = randomState(21);
  const out: Body[] = [];
  for (let i = 0; i < 70; i++) {
    const a = 2 * Math.PI * nextRandom(r);
    const d = 5 + 32 * Math.sqrt(nextRandom(r));
    const x: Vec3 = [240 * nextRandom(r), d * Math.sin(a), d * Math.cos(a)];
    const s = 1 + 3.5 * nextRandom(r) ** 2;
    const kelvin = 2600 + 7000 * nextRandom(r) ** 2;
    out.push(i % 2 ? ball(x, s * 1.2, kelvin) : { kind: 'box', x, size: [s, s, s], kelvin, pattern: 'grid', beta: 0 });
  }
  return out;
}

function gallery(): Body[] {
  const out: Body[] = [];
  for (let i = 0; i < 12; i++) {
    const x = 20 * i + 10;
    out.push({ kind: 'box', x: [x, 2, -9], size: [4, 4, 4], kelvin: 3000 + 500 * (i % 4), pattern: 'grid', beta: 0 });
    out.push(ball([x + 10, 2, -9], 4, 5500));
  }
  return out;
}

function train(): Body[] {
  const out: Body[] = [];
  for (let i = 0; i < 5; i++) out.push({ kind: 'box', x: [-22 - 13 * i, 2, -9], size: [12, 3.2, 3], kelvin: i === 0 ? 6500 : 3400, pattern: 'windows', beta: 0.8 });
  // posts beside the track, at rest, 5 m apart: a ruler
  for (let x = -100; x <= 100; x += 5) out.push({ kind: 'box', x: [x, 0.6, -6.5], size: [0.2, 1.2, 0.2], kelvin: x % 25 === 0 ? 9000 : 2600, pattern: 'plain', beta: 0 });
  return out;
}

const lampPost = (lamp: 0 | 1, kelvin: number): Body[] => [
  { kind: 'box', x: [0, 3, -45], size: [0.6, 6, 0.6], kelvin: 2400, pattern: 'plain', beta: 0, lamp },
  { ...ball([0, 8, -45], 5, kelvin, 'plain'), lamp },
];

/** Where the lamps of the two flashes stand, seen from the road: height and distance to the right. */
export const LAMP: [y: number, z: number] = [8, -45];

const NO_FLASH = { beacon: null, flashes: null } as const;

export const COURSES: Record<string, Course> = {
  warp: { title: 'Warp run', bodies: city(), period: 240, loop: 0, road: true, start: { x: 0, y: 3, beta: 0, cruise: 0.95 }, thrust: 5, look: 0, ...NO_FLASH },
  drift: { title: 'Among the stars', bodies: drift(), period: 240, loop: 0, road: false, start: { x: 0, y: 0, beta: 0.6, cruise: null }, thrust: 6, look: 0, ...NO_FLASH },
  gallery: { title: 'Turned, not squashed', bodies: gallery(), period: 240, loop: 0, road: true, start: { x: 0, y: 2, beta: 0.85, cruise: null }, thrust: 6, look: -62, ...NO_FLASH },
  train: { title: 'Passing train', bodies: train(), period: 0, loop: 700, road: true, start: { x: 0, y: 2.4, beta: 0, cruise: null }, thrust: 6, look: -90, ...NO_FLASH },
  twins: { title: 'Twins', bodies: [box(-9, 9, [6, 8, 6], 3000), box(109, 9, [6, 14, 6], 8000), arch(0, 3000), arch(100, 8500), ...rowOfPosts(100)], period: 0, loop: 0, road: true, start: { x: 0, y: 3, beta: 0, cruise: null }, thrust: 20, look: 0, beacon: 100, flashes: null },
  flashes: { title: 'Two flashes', bodies: [...lampPost(0, 4200), ...lampPost(1, 4200), ...rowOfPosts(60, -65)], period: 0, loop: 0, road: true, start: { x: 0, y: 2.4, beta: 0, cruise: null }, thrust: 10, look: -90, beacon: null, flashes: [{ t: 2, x: -20 }, { t: 2, x: 20 }] },
};

function rowOfPosts(to: number, from = 0): Body[] {
  const out: Body[] = [];
  for (let x = from + 10; x < to; x += 10) for (const z of [-4, 4]) out.push({ kind: 'box', x: [x, 0.8, z], size: [0.25, 1.6, 0.25], kelvin: 4200, pattern: 'plain', beta: 0 });
  return out;
}

export const COURSE_ORDER = ['warp', 'drift', 'gallery', 'train', 'twins', 'flashes'];

/** Younger than the twin: this many seconds, back within this many metres and slower than this part of c. */
export const TWIN_GAIN = 4;
export const HOME_RANGE = 5;
export const HOME_SPEED = 0.1;
/** Same moment: the flashes are no further apart than this in the pilot's frame, seconds. */
export const SAME_MOMENT = 0.03;
/** Less than this between the flashes, seconds, is told as no time at all: the last digit shown is larger. */
export const SAME = 5e-4;

export const FLIGHT_CHALLENGES: Record<string, { title: string; goal: string; course: string; c: number; thrust: number; flashes?: [Flash, Flash] }> = {
  twin: {
    title: 'The younger twin',
    goal: `Fly to the blue gate 100 m away and come back home to rest, at least ${TWIN_GAIN} s younger than your twin who stayed there. Only the engine counts, no jumps in speed.`,
    course: 'twins',
    c: SLOW_C,
    thrust: 12,
  },
  sameMoment: {
    title: 'The same moment',
    goal: 'At home lamp A flashes 0.9 s before lamp B. Find the speed at which both flash at the same moment for you, and coast at it.',
    course: 'flashes',
    c: SLOW_C,
    thrust: 10,
    flashes: [{ t: 2, x: -20 }, { t: 2.9, x: 20 }],
  },
};

export const FLIGHT_CHALLENGE_ORDER = ['twin', 'sameMoment'];
