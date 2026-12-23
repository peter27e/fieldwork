import type { Vec3 } from '../physics/core/vec3';
import { cross, normalize, scale, add } from '../physics/core/vec3';

/**
 * Inputs of the CPU-vs-GPU cross-checks of the relativity shaders (`lightTable.ts`, `render/warp.ts`, `weakLens.ts`), shared by the harness page and the specs.
 * Every number is rounded to float32 here, so both sides see the same inputs.
 */

const f = Math.fround;
const f3 = (a: Vec3): Vec3 => [f(a[0]), f(a[1]), f(a[2])];

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDir(r: () => number): Vec3 {
  const z = 2 * r() - 1;
  const a = 2 * Math.PI * r();
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}

// ---------------------------------------------------------------- light

export const EYE_RADII = [0.3, 1, 1.9, 2.05, 2.5, 3, 4, 6, 10, 25, 60];
/** Radii of the disk handed to the shader: from the smallest the table is made for to practically infinity. */
export const DISK_INNER = 4;
export const DISK_OUTER = 1e4;
export const SHADOW = 3 * Math.sqrt(3);

export interface LightRayCase {
  kind: 'sphere' | 'edge' | 'radial';
  /** Unit vector from the hole to the eye. */
  out: Vec3;
  r: number;
  n: Vec3;
  /** Normal of the disk's plane. */
  normal: Vec3;
  /** For 'edge': b/(3√3) − 1 aimed at. */
  off?: number;
}

export function lightRays(): LightRayCase[] {
  const rays: LightRayCase[] = [];
  EYE_RADII.forEach((radius, e) => {
    const random = rng(100 + e);
    const r = f(radius);
    const out = f3(randomDir(random));
    const normal = f3(randomDir(random));
    const side = normalize(cross(out, randomDir(random)));
    const third = cross(out, side);
    /** Direction at the angle theta to the outward one, at the azimuth az around it. */
    const dir = (theta: number, az: number): Vec3 =>
      f3(add(scale(out, Math.cos(theta)), scale(add(scale(side, Math.cos(az)), scale(third, Math.sin(az))), Math.sin(theta))));
    // spread evenly over the sphere (Fibonacci)
    for (let i = 0; i < 300; i++) rays.push({ kind: 'sphere', out, r, n: dir(Math.acos(1 - (2 * i + 1) / 300), i * 2.399963229728653), normal });
    // b = r·sin θ/(1 + V·cos θ)  ⇔  r·sin θ − b·V·cos θ = b
    const V = Math.sqrt(2 / r);
    for (const size of [1e-2, 1e-3, 1e-4]) {
      for (const off of [size, -size]) {
        const b = SHADOW * (1 + off);
        const s = b / Math.hypot(r, b * V);
        if (s > 1) continue;
        const shift = Math.atan2(b * V, r);
        for (const theta of [shift + Math.asin(s), shift + Math.PI - Math.asin(s)]) {
          if (!(theta > 0 && theta < Math.PI && 1 + V * Math.cos(theta) > 0)) continue;
          for (let k = 0; k < 20; k++) rays.push({ kind: 'edge', out, r, n: dir(theta, 0.4 + 1.7 * k), normal, off });
        }
      }
    }
    for (const t of [0, 1e-6, 5e-5, 2e-4, 1e-3, 1e-2]) {
      for (const theta of [t, Math.PI - t]) rays.push({ kind: 'radial', out, r, n: dir(theta, 1.1), normal });
    }
  });
  return rays;
}

/** Angles for the check of the device's sin, cos and atan2, and small numbers for its asin. */
export const TRIG_ANGLES: number[] = Array.from({ length: 4096 }, (_, i) => f((i / 4095) * 14 - 1));
export const ASIN_OF: number[] = TRIG_ANGLES.map((_, i) => f((i % 2 ? -1 : 1) * 10 ** (-9 + (8.6 * i) / 4095)));

export interface LightRayResult {
  seen: number;
  E: number;
  L: Vec3;
  sky: Vec3;
  /** Calls of `cross`, at most four. */
  count: number;
  crossings: { r: number; position: Vec3 }[];
}

export interface LightCheck {
  /** strength 1 and strength 0, in the order of `lightRays()`. */
  bent: LightRayResult[];
  straight: LightRayResult[];
  /** cos, sin of TRIG_ANGLES, atan2(sin, cos) of them (as the GPU computed both), and asin of ASIN_OF. */
  trig: { cos: number[]; sin: number[]; atan: number[]; asin: number[] };
}

// ---------------------------------------------------------------- warp

export const BETAS = [0, 1e-4, 0.1, 0.5, 0.9, 0.99, 0.999];

export interface WarpPoint {
  p: Vec3;
  w: Vec3;
  /** A direction for `skyAt`. */
  n: Vec3;
}

export interface WarpCase {
  beta: Vec3;
  seen: boolean;
  points: WarpPoint[];
}

export function warpCases(): WarpCase[] {
  const cases: WarpCase[] = [];
  const random = rng(5);
  const axes: Vec3[] = [[1, 0, 0], normalize([1, -2, 2])];
  for (const size of BETAS) {
    for (const axis of axes) {
      const beta = f3(scale(axis, size));
      const points: WarpPoint[] = [];
      for (let i = 0; i < 300; i++) {
        const far = 0.5 * 2000 ** random();
        // a third of the points and directions near the line of motion, ahead and behind, where the cancellations are
        const near = (): Vec3 => normalize(add(scale(axis, random() < 0.5 ? 1 : -1), scale(randomDir(random), 0.03)));
        const d = i % 3 === 0 ? near() : randomDir(random);
        const speed = i % 2 === 0 ? 0 : [0.3, 0.9, 0.999][(i >> 1) % 3]! * (i % 5 === 0 ? 1 : random());
        points.push({
          p: f3(scale(d, far)),
          w: f3(scale(i % 7 === 1 ? near() : randomDir(random), speed)),
          n: f3(i % 3 === 0 ? near() : randomDir(random)),
        });
      }
      for (const seen of [true, false]) cases.push({ beta, seen, points });
    }
  }
  return cases;
}

export interface WarpResult {
  at: Vec3;
  from: Vec3;
  shift: number;
  sky: Vec3;
}

export type WarpCheck = WarpResult[][];

// ---------------------------------------------------------------- lens

export const LENS_MAX = 8;

export interface LensRay {
  /** Line of sight: a unit vector as far as float32 allows. */
  n: Vec3;
  /** Distance to which `lensShift` goes. */
  D: number;
}

export interface LensCase {
  /** 1 to LENS_MAX masses: place relative to the eye, and 2·G·M/c². */
  masses: { at: Vec3; w: number }[];
  rays: LensRay[];
}

/** Impact distances aimed at. */
const LENS_B = [0.05, 0.1, 0.5, 2];

export function lensCases(): LensCase[] {
  const random = rng(17);
  const cases: LensCase[] = [];
  for (let count = 1; count <= LENS_MAX; count++) {
    const masses = Array.from({ length: count }, (_, k) => ({
      at: f3(scale(randomDir(random), k === 0 ? 20 : 1 + 19 * random())),
      // the second is a ship: it bends nothing
      w: k === 1 ? 0 : f(0.4 * random() + 0.001),
    }));
    const rays: LensRay[] = [];
    for (let i = 0; i < 300; i++) {
      const q = masses[i % count]!.at;
      const far = Math.hypot(...q);
      const to = normalize(q);
      const side = normalize(cross(to, randomDir(random)));
      // by turns: the mass ahead near the line, behind the eye near the line, beside the eye, anywhere
      const kind = Math.floor(i / count) % 4;
      const b = LENS_B[Math.floor(i / (4 * count)) % LENS_B.length]!;
      const tilt = Math.asin(Math.min(1, b / far));
      let n: Vec3;
      if (kind === 0 || kind === 1) n = scale(add(scale(to, Math.cos(tilt)), scale(side, Math.sin(tilt))), kind === 0 ? 1 : -1);
      else if (kind === 2) n = add(side, scale(to, [0, 1e-6, -1e-6, 1e-2][i % 4]!));
      else n = randomDir(random);
      n = f3(normalize(n));
      const s = q[0] * n[0] + q[1] * n[1] + q[2] * n[2];
      const along = Math.abs(s) > 0.1 ? Math.abs(s) : far;
      // the source in front of the lens, at it, behind it, far behind, and where d = D·s/d, at which the formula changes its form
      const D = [0, 0.5 * along, along, 1.001 * along, 2 * along, 40, s > 0.1 ? (far * far) / s : 3 * along][i % 7]!;
      rays.push({ n, D: f(D) });
    }
    cases.push({ masses, rays });
  }
  // a mass exactly on the line, ahead and behind, on an axis so that nothing is rounded: it adds nothing
  cases.push({ masses: [{ at: [0, 0, -20], w: f(0.3) }, { at: [0, 0, 5], w: f(0.3) }], rays: Array.from({ length: 300 }, (_, i) => ({ n: [0, 0, -1] as Vec3, D: i % 50 })) });
  return cases;
}

export interface LensResult {
  bend: Vec3;
  /** How far the light can be bent at all. */
  most: number;
  shift: Vec3;
}

export type LensCheck = LensResult[][];
