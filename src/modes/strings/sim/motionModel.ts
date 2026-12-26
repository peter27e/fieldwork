/** The moving string (scene A): how its two waves are given, and the strings to begin with. c = 1 and the tension 1 inside; lengths and times in metres. */
import { add, addScaled, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { centre, closedStrand, openStrand, periodOf, type Strand } from '../../../physics/strings/strand';
import { balanced, boosted, Wave, waveThrough } from '../../../physics/strings/wave';
import { unit } from './common';

/** Metres per second. */
export const C = 299_792_458;

/** A closed curve on the ball: the directions of one wave. */
export interface Curve {
  /** From sliders: it goes round the vertical axis `turns` times while its height swings `waves` times by `height` degrees, and is then tilted by `tilt` degrees about x. */
  turns: number;
  waves: number;
  height: number;
  tilt: number;
  /** Instead of the sliders: points drawn by hand, longitude and latitude in turn, in tenths of a degree. */
  drawn: number[] | null;
  /** The wave stays at each drawn point and jumps to the next: a string with straight sides. */
  corners: boolean;
}

export interface MotionExperiment {
  open: boolean;
  /** Length at rest, m. */
  length: number;
  /** N */
  tension: number;
  /** Velocity of the string as a whole: in c, and where to (a unit vector). */
  speed: number;
  heading: Vec3;
  /** Where in its period the film begins, 0 … 1. */
  start: number;
  /** Curves of the wave that runs to the left and of the one that runs to the right. An open string has only one wave, which its ends throw back; it uses `left`. */
  left: Curve;
  right: Curve;
}

type Range = readonly [number, number];
export const SLIDERS = {
  length: [4, 40], tension: [0.1, 10], speed: [0, 0.9], turns: [1, 3], waves: [0, 6], height: [0, 80], tilt: [0, 360],
} as const satisfies Record<string, Range>;

const DEG = Math.PI / 180;
const TENTH = DEG / 10;

/** Longitude about the vertical axis y, from x towards −z, and latitude. */
const direction = (lon: number, lat: number): Vec3 => [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];

/** Points on a curve from sliders: steps of at most 4.5° even three times round. */
const SEAM_POINTS = 240;

export function pointsOf(c: Curve): Vec3[] {
  const { drawn, turns, waves, height, tilt } = c;
  if (drawn) return Array.from({ length: drawn.length / 2 }, (_, i) => direction(drawn[2 * i]! * TENTH, drawn[2 * i + 1]! * TENTH));
  const [cos, sin] = [Math.cos(tilt * DEG), Math.sin(tilt * DEG)];
  return Array.from({ length: SEAM_POINTS }, (_, i) => {
    const x = (2 * Math.PI * i) / SEAM_POINTS;
    const [a, b, d] = direction(turns * x, height * DEG * Math.sin(waves * x));
    return [a, b * cos - d * sin, b * sin + d * cos];
  });
}

// ------------------------------------------------------------------ drawing by hand

export const TRACE_POINTS = 64;
/** Points of a stroke closer together than this (radians; a few pixels) are the shaking of the hand. */
const SHAKE = 0.04;
/** A stroke has to get this far (radians) from its middle to be a curve. */
const SMALLEST = 0.08;

const between = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));

/** n points at equal distances along the closed line through p. */
function evenly(p: readonly Vec3[], n: number): Vec3[] {
  const steps = p.map((x, i) => between(x, p[(i + 1) % p.length]!));
  const total = steps.reduce((a, b) => a + b, 0);
  const out: Vec3[] = [];
  let i = 0;
  let before = 0;
  for (let k = 0; k < n; k++) {
    const s = (k * total) / n;
    while (i < p.length - 1 && before + steps[i]! <= s) before += steps[i++]!;
    const x = steps[i]! > 0 ? (s - before) / steps[i]! : 0;
    out.push(normalize(addScaled(scale(p[i]!, 1 - x), p[(i + 1) % p.length]!, x)));
  }
  return out;
}

const smoothed = (p: readonly Vec3[]): Vec3[] =>
  p.map((x, i) => normalize(add(add(p[(i + p.length - 1) % p.length]!, p[(i + 1) % p.length]!), scale(x, 2))));

const written = (p: readonly Vec3[]): number[] => p.flatMap((x) => [Math.round(Math.atan2(-x[2], x[0]) / TENTH), Math.round(Math.asin(Math.min(1, Math.max(-1, x[1]))) / TENTH)]);

/** What the hand drew (directions, in the order drawn) as a closed curve for `Curve.drawn`, or null if it is none. */
export function traced(stroke: readonly Vec3[]): number[] | null {
  const kept: Vec3[] = [];
  for (const v of stroke) {
    const x = unit(v);
    if (!x) return null;
    if (kept.length === 0 || between(x, kept.at(-1)!) > SHAKE) kept.push(x);
  }
  if (kept.length < 3) return null;
  const middle = scale(kept.reduce((a, b) => add(a, b)), 1 / kept.length);
  if (Math.max(...kept.map((x) => norm(sub(x, middle)))) < SMALLEST) return null;
  return written(evenly(smoothed(smoothed(evenly(kept, TRACE_POINTS))), TRACE_POINTS));
}

// ------------------------------------------------------------------ the string of a setup

/** The wave with these directions, seen from where the string is at rest. Throws a RangeError if the points make no curve. */
function waveOf(c: Curve, period: number): Wave {
  const p = pointsOf(c);
  return balanced(c.corners ? new Wave(p.map((d) => ({ from: d, to: d, length: period / p.length }))) : waveThrough(p, period));
}

/** The string as it is on its own clock; the film begins at `start` of its period, with the centre of its energy at the origin. */
export function strandOf(e: MotionExperiment): Strand {
  const flying = (c: Curve): Wave => {
    const w = waveOf(c, e.open ? 2 * e.length : e.length);
    return e.speed === 0 ? w : boosted(w, scale(e.heading, -e.speed));
  };
  const s = e.open ? openStrand(flying(e.left)) : closedStrand(flying(e.left), flying(e.right));
  return { ...s, at: scale(centre(s, e.start * periodOf(s)), -1) };
}

// ------------------------------------------------------------------ presets and challenges

const curve = (c: Partial<Curve>): Curve => ({ turns: 1, waves: 0, height: 0, tilt: 0, drawn: null, corners: false, ...c });
const string = (e: Partial<MotionExperiment>): MotionExperiment => ({ open: false, length: 20, tension: 1, speed: 0, heading: [1, 0, 0], start: 0, left: curve({}), right: curve({}), ...e });

/** The seam of a tennis ball, and the same line moved a little to one side: they never cross. */
const seam = pointsOf(curve({ waves: 2, height: 54, tilt: 60 }));
const beside = seam.map((x, i) => normalize(addScaled(x, normalize(cross(x, seam[(i + 1) % seam.length]!)), 0.12)));

export const MOTION_PRESETS: Record<string, MotionExperiment> = {
  circles: string({ left: curve({ tilt: 20 }), right: curve({ tilt: 110 }) }),
  ring: string({ start: 0.5, left: curve({ tilt: 60 }), right: curve({ tilt: 60 }) }),
  rod: string({ left: curve({ tilt: 70 }), right: curve({ tilt: 250 }) }),
  openRod: string({ open: true, length: 14, left: curve({ tilt: 70 }) }),
  square: string({ left: curve({ drawn: [0, 0, 0, 900, 1800, 0, 0, -900], corners: true }), right: curve({ drawn: [1800, 0, 0, -900, 0, 0, 0, 900], corners: true }) }),
  smooth: string({ left: curve({ drawn: written(evenly(seam, TRACE_POINTS)) }), right: curve({ drawn: written(evenly(beside, TRACE_POINTS)) }) }),
  whip: string({ open: true, length: 16, left: curve({ turns: 2, waves: 3, height: 50, tilt: 30 }) }),
  flying: string({ length: 16, speed: 0.55, left: curve({ waves: 2, height: 30 }), right: curve({ tilt: 80 }) }),
};
export const MOTION_PRESET_ORDER = ['circles', 'ring', 'rod', 'openRod', 'square', 'smooth', 'whip', 'flying'];

/** The string counts as stopped below this speed (in c), with at most so many knocks. */
export const STOP_SPEED = 0.05;
export const STOP_KNOCKS = 4;

export const MOTION_CHALLENGES: Record<string, MotionExperiment> = {
  twoCusps: MOTION_PRESETS.smooth!,
  stop: string({ length: 12, speed: 0.5, left: curve({ tilt: 20 }), right: curve({ tilt: 110 }) }),
};
export const MOTION_CHALLENGE_ORDER = ['twoCusps', 'stop'];
