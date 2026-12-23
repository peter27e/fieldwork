import type { Vec3 } from '../../../physics/core/vec3';
import { AU_M, C_SI } from '../../../physics/relativity/units';

/** Lengths in AU (the distance from the earth to the sun), times in years, masses in suns. Then G·(one sun) is 4π² (Kepler). */
export const GM_ONE = 4 * Math.PI ** 2;
const YEAR_S = 365.25 * 86400;
/** Kilometres per second in one AU per year. */
export const KMS = AU_M / YEAR_S / 1000;

export const MASSES_DT = 1 / 960;
/** A year takes four seconds on the screen. */
export const MASSES_STEPS_PER_SECOND = 240;

/** Slowed speed of light, km/s: at the real one all of this would be ten million times weaker and nothing could be seen. */
export const SLOW_C_KMS = 250;
export const MIN_C_KMS = 150;
export const REAL_C_KMS = C_SI / 1000;

export const MAX_BODIES = 10;
/** Bodies are put within this distance of the middle. */
export const FIELD = 10;
export const MIN_SUNS = 0;
export const MAX_SUNS = 5;
export const MIN_RADIUS = 0.05;
export const MAX_RADIUS = 1;
export const MAX_SPEED_KMS = 100;
/** Beyond this distance from the middle a body is no longer followed. */
export const LOST = 200;
/** Two bodies closer than this part of the sum of their radii become one. */
export const TOUCH = 0.7;

/** Largest Φ/c² and v²/c² up to which the first order is a fair picture; the next one is of the size of its square. */
export const WEAK = 0.1;

export interface BodySpec {
  /** Mass in suns. 0: a ship with a clock, which attracts nothing. */
  suns: number;
  /** Radius, AU. */
  radius: number;
  /** Temperature of its light; 0: it does not shine. */
  kelvin: number;
  x: Vec3;
  /** AU per year. */
  v: Vec3;
}

export interface MassesSetting {
  title: string;
  bodies: BodySpec[];
  c?: number;
  merge?: boolean;
  /** Camera: place, and what it looks at. */
  view?: { eye: Vec3; target: Vec3 };
  /** What is drawn at the start. */
  rays?: boolean;
  clocks?: boolean;
}

const star = (suns: number, x: Vec3, v: Vec3 = [0, 0, 0], kelvin = 5800, radius = 0.3 * Math.cbrt(suns)): BodySpec => ({ suns, radius, kelvin, x, v });
const planet = (r: number, deg: number, around: number, radius = 0.09): BodySpec => {
  const a = (deg * Math.PI) / 180;
  const v = Math.sqrt((GM_ONE * around) / r);
  return { suns: 3e-6, radius, kelvin: 0, x: [r * Math.cos(a), 0, -r * Math.sin(a)], v: [-v * Math.sin(a), 0, -v * Math.cos(a)] };
};
/** A star on a circle around the mass `around` in the middle, seen from above against the clock. */
const circling = (suns: number, r: number, deg: number, around: number, kelvin: number): BodySpec => ({ ...star(suns, [0, 0, 0], [0, 0, 0], kelvin), x: planet(r, deg, around).x, v: planet(r, deg, around).v });
const ship = (r: number, deg: number, around: number): BodySpec => ({ ...planet(r, deg, around, MIN_RADIUS), suns: 0 });

/** Two stars on circles around their common centre. */
function pair(m1: number, m2: number, d: number): BodySpec[] {
  const w = Math.sqrt((GM_ONE * (m1 + m2)) / d ** 3);
  const r1 = (d * m2) / (m1 + m2);
  const r2 = d - r1;
  return [star(m1, [r1, 0, 0], [0, 0, -w * r1], 5200), star(m2, [-r2, 0, 0], [0, 0, w * r2], 8500)];
}

/** Three equal masses that chase each other along a figure eight (Chenciner and Montgomery, 2000), for G = m = 1 stretched to the size L. */
function figureEight(L: number): BodySpec[] {
  const s = Math.sqrt(GM_ONE / L);
  const x: [number, number] = [0.97000436, -0.24308753];
  const v: [number, number] = [-0.93240737, -0.86473146];
  return [
    star(1, [L * x[0], 0, L * x[1]], [(-s * v[0]) / 2, 0, (-s * v[1]) / 2], 4200),
    star(1, [-L * x[0], 0, -L * x[1]], [(-s * v[0]) / 2, 0, (-s * v[1]) / 2], 6200),
    star(1, [0, 0, 0], [s * v[0], 0, s * v[1]], 9500),
  ];
}

const FACE: { eye: Vec3; target: Vec3 } = { eye: [0.55, 0, 11], target: [0.55, 0, 0] };

export const MASSES_SETTINGS: Record<string, MassesSetting> = {
  ring: {
    title: 'A star passes behind', view: FACE,
    bodies: [star(1.2, [0, 0, 0], [0, 0, 0], 4600, 0.28), star(0, [-3.2, 0.06, -13], [1.6, 0, 0], 9500, 0.32)],
  },
  pair: { title: 'Two stars and a planet', bodies: [...pair(1, 0.8, 1.6), planet(5, 40, 1.8)] },
  clocks: { title: 'Clocks in orbit', bodies: [star(1.2, [0, 0, 0]), ship(0.8, 200, 1.2), ship(2, -40, 1.2), planet(4, 100, 1.2)], clocks: true },
  eight: { title: 'Three on a figure eight', bodies: figureEight(2.6) },
  beam: { title: 'Light between stars', bodies: [star(2, [0, 0, 0]), circling(0.5, 2.4, 150, 2.5, 8200), circling(0.3, 6, -60, 2.8, 3600)], rays: true },
  crowd: {
    title: 'They fall together',
    bodies: [star(1, [3, 0, 0], [0, 0, -1.6], 5200), star(0.7, [-2.4, 0, 2], [0.8, 0, 1.4], 6800), star(0.5, [-1, 0, -3.2], [-1.7, 0, 0.3], 9200), star(0.4, [1.2, 0, 3.6], [1.5, 0, 0.6], 3800), star(0.8, [0, 0, 0.4], [0, 0, 0], 4500)],
    merge: true,
  },
};

export const MASSES_ORDER = ['ring', 'pair', 'clocks', 'beam', 'eight', 'crowd'];

/** The ring: the source no further from the line than this part of the ring's radius, and the ring this much larger than the star in front. */
export const RING_WITHIN = 0.12;
export const RING_CLEAR = 1.3;

export const MASSES_CHALLENGES: Record<string, MassesSetting & { goal: string }> = {
  ring: {
    title: 'Einstein ring',
    goal: 'Move yourself until the blue star far behind turns into a closed ring around the star in front.',
    // the blue one moves straight away, a little slower than it would have to for good: the line stays, and it takes decades to fall back
    bodies: [star(1.2, [0, 0, 0], [0, 0, 0], 4600, 0.28), star(0, [-7, -4, -11], [-1.13, -0.6457142857142857, -1.7757142857142858], 12000, 0.32)],
    view: { eye: [-2.5, 5, 10.5], target: [0, 0, 0] },
  },
};
export const MASSES_CHALLENGE_ORDER = ['ring'];
