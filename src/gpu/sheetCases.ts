import { add, type Vec3 } from '../physics/core/vec3';
import { knock } from '../physics/strings/knock';
import type { Strand } from '../physics/strings/strand';
import type { Vibration } from '../physics/strings/swing';
import { SHEET, woven, wovenSwing } from '../modes/strings/sheetTable';
import { MOTION_PRESETS, MOTION_PRESET_ORDER, strandOf } from '../modes/strings/sim/motionModel';
import type { Swept } from '../modes/strings/worldsheet';

/**
 * Inputs of the CPU-vs-GPU cross-check of the veil behind the strings (`src/modes/strings/worldsheet.ts`), shared by the harness page and `tests/gpu/veil.spec.ts`.
 */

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

/** One picture. They follow each other on the same buffers, as in the program. */
export interface SheetFrame {
  name: string;
  swept: Swept[];
  reach: number;
  up: number;
  lift: number;
  eye: Vec3;
}

/** A state for the swinging string, and its size in the picture. */
export const STATE: { v: Vibration[]; size: number } = {
  v: [{ side: 'left', n: 1, turn: 1, count: 2 }, { side: 'right', n: 2, turn: -1, count: 1 }, { side: 'left', n: 3, turn: 0, count: 1 }],
  size: 1.7,
};

/** So many strings fit into one picture; of more, the newest. */
export const MOST = 12;

export function sheetFrames(): SheetFrame[] {
  const random = rng(77);
  const between = (a: number, b: number): number => a + (b - a) * random();
  const always = { from: -Infinity, to: Infinity };
  const presets = MOTION_PRESET_ORDER.map((id) => strandOf(MOTION_PRESETS[id]!));
  const eye: Vec3 = [13, 7, 21];
  const flat = { up: 0, lift: 0, eye };
  const seen = (s: Strand, periods: number): Swept => ({ string: woven(s), now: periods * s.left.period, ...always });

  // two of them are knocked at the time 0: one string ends, and a new one begins on a clock of its own
  const cut: Swept[] = [];
  const later: Swept[] = [];
  const now = 1.3;
  for (const s of [presets[0]!, presets[3]!]) {
    const t = 0.37 * s.left.period;
    const hit = knock(s, t, { sigma: 4, impulse: [3, 5, -2], width: 1.5 })!;
    cut.push({ string: woven(s), now: t + now, from: -Infinity, to: t }, { string: woven(hit.strand), now, from: 0, to: Infinity });
    later.push({ string: woven(hit.strand), now: 3 * hit.strand.left.period + 0.5, from: 0, to: 3 * hit.strand.left.period + 0.1 });
  }
  const many = Array.from({ length: 15 }, (_, i) => {
    const s = presets[i % presets.length]!;
    return { ...seen({ ...s, at: add(s.at, [i, -i, 2 * i]) }, between(-2, 2)), ...(i === 9 ? { to: -1e4 } : i === 11 ? { from: 1e4 } : {}) };
  });
  const drawn = presets.map((s) => seen(s, between(-3, 3)));
  return [
    { name: 'presets', swept: drawn, reach: 3, ...flat },
    { name: 'the same a little later', swept: drawn.map((s) => ({ ...s, now: s.now + 0.4 })), reach: 3, ...flat },
    { name: 'knocked', swept: cut, reach: 4, ...flat },
    { name: 'knocked again after three periods', swept: later, reach: 4, ...flat },
    { name: 'more than fit', swept: many, reach: 2, ...flat },
    { name: 'after a million periods', swept: presets.map((s) => seen(s, 1e6 + between(0, 1))), reach: 3, ...flat },
    { name: 'time points up', swept: drawn, reach: 8, up: 1, lift: 4, eye },
    { name: 'turning', swept: drawn, reach: 5, up: 0.37, lift: 0.9, eye },
    { name: 'a vibrating string', swept: [{ string: wovenSwing(STATE, STATE.v, false, STATE.size), now: 40.2, ...always }], reach: 3.1, up: 0.8, lift: 1.2, eye: [3, 2, 5] },
    { name: 'the longest veil it can have', swept: [{ string: wovenSwing(STATE, STATE.v, false, STATE.size), now: 5.7, ...always }], reach: 3 * Math.PI, up: 1, lift: 1.5, eye: [3, 2, 5] },
    { name: 'the same in space', swept: [{ string: wovenSwing(STATE, STATE.v, false, STATE.size), now: 5.7, ...always }], reach: 3 * Math.PI, up: 0, lift: 0, eye: [3, 2, 5] },
    { name: 'the same while it turns', swept: [{ string: wovenSwing(STATE, STATE.v, false, STATE.size), now: 5.7, ...always }], reach: 3 * Math.PI, up: 0.3, lift: 0.4, eye: [3, 2, 5] },
    { name: 'a veil far longer than its string', swept: [seen(presets[0]!, 0.4)], reach: 5 * presets[0]!.left.period, up: 1, lift: 4, eye },
  ];
}

/** Corners of cells: instance (a place along a string), the cell, counted from the oldest on, and 0 or 1 for this place or the next. */
export function sheetPoints(shown: number, deep: number): [number, number, 0 | 1][] {
  const random = rng(5 * shown + deep);
  const out: [number, number, 0 | 1][] = Array.from({ length: 1500 }, () => [Math.floor(random() * shown * SHEET), Math.floor(random() * (deep + 1)), random() < 0.5 ? 0 : 1]);
  // both ends in time, and the seam along the string
  for (let s = 0; s < shown; s++) for (let n = 0; n < SHEET; n += 7) for (const i of [0, deep]) out.push([s * SHEET + n, i, 0]);
  for (let s = 0; s < shown; s++) out.push([s * SHEET, 0, 0], [(s + 1) * SHEET - 1, 0, 1]);
  return out;
}

/** Strings side by side, seen along −x with time pointing up: every row of the picture is one moment. One picture for each length of the veil; ages of the beginning and the end of each string. */
export const SHEET_ROWS = { width: 96, height: 256, half: 20, length: 16, reaches: [8, 20, 40], ages: [[Infinity, -Infinity], [3, -Infinity], [Infinity, 3], [6, 1.5]] as [number, number][] };

export function sheetRows(): Swept[] {
  const { ages, half, length } = SHEET_ROWS;
  const { left, right } = MOTION_PRESETS.circles!;
  // seen along x this one is never narrower than 2.5 m: 6 pixels
  const ring = strandOf({ ...MOTION_PRESETS.circles!, length, left: { ...left, tilt: 0 }, right: { ...right, tilt: 90 } });
  const wide = (2 * half) / ages.length;
  const now = 5.3;
  return ages.map(([first, last], i) => ({ string: woven({ ...ring, at: add(ring.at, [0, 0, half - (i + 0.5) * wide]) }), now, from: now - first, to: now - last }));
}

/** Twelve numbers a point: place, age; u, v, how it faces the eye, weight; time since the beginning, time to the end, 0, 0. */
export interface SheetCheck {
  frames: { shown: number; deep: number; points: number[] }[];
  /** Per picture: light per row and string, from the top. */
  rows: number[][][];
}
