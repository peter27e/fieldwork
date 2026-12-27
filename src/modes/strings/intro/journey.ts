/**
 * The script of the film that opens Strings: from a diamond to a string, through 33 powers of ten. How far in at which moment, what is said, and the sizes of what is seen, which are real;
 * the looks are made up.
 */
/** Metres across: the stone; an atom in it (as wide as the way to its neighbour); a carbon nucleus and a proton (by their charge); a string, if there are any: an estimate near the Planck length. */
export const SIZES = { stone: 1e-2, atom: 1.54e-10, nucleus: 4.94e-15, proton: 1.68e-15, string: 1e-35 } as const;
/** The cells of the diamond lattice, m. */
export const CELL = 3.567e-10;

/** What no experiment has seen: from the smallest distance the large colliders resolve down to a string. */
export const DARK = { from: 1e-19, to: 1e-35 } as const;

export interface Caption {
  id: string;
  text: string;
  /** Seconds. */
  from: number;
  to: number;
}

const caption = (id: string, from: number, to: number, text: string): Caption => ({ id, text, from, to });

export const CAPTIONS: readonly Caption[] = [
  caption('stone', 0.4, 2.5, 'A diamond, one centimetre wide.'),
  caption('lattice', 3.5, 6.7, 'Carbon atoms, 40 million from one side to the other.'),
  caption('atom', 7.1, 10.2, 'One atom: a cloud of six electrons around a point.'),
  caption('nucleus', 10.9, 14.9, 'The point is the nucleus, 30\u202f000 times smaller: protons and neutrons.'),
  caption('quarks', 15.2, 19.6, 'In a proton: three quarks. As closely as anyone has looked, they are points.'),
  caption('edge', 19.9, 22.7, 'No experiment has ever seen anything smaller.'),
  caption('dark', 23.2, 27.3, '16 powers of ten in the dark: as many as from you to the nearest stars.'),
  caption('string', 28.2, 33, 'The idea: the point is a tiny string. How it vibrates decides which particle it is.'),
  caption('unconfirmed', 33.3, 35.9, 'No experiment has confirmed it so far.'),
];

/** Seconds. */
export const END = 36.4;

/** Moment, height of the picture as a power of ten of a metre, and its change per second. */
const KEYS: readonly (readonly [number, number, number])[] = [
  [0, -1.6, -0.03],
  [2.3, -1.7, -0.1],
  [4, -8.62, -0.25],
  [6.4, -8.85, -0.1],
  [7.6, -9.5, -0.1],
  [10, -9.7, -0.1],
  [11.6, -13.92, -0.08],
  [14.6, -14.04, -0.08],
  [15.5, -14.47, -0.06],
  [17.4, -14.6, -0.1],
  [19.7, -18.55, -0.1],
  [22.4, -18.72, -0.12],
  [23.6, -20.2, -2.6],
  [27.2, -30.1, -2.6],
  [28.9, -34.42, -0.08],
  [END, -34.72, -0.02],
];

/** The height of the picture at the time t, as a power of ten of a metre: a cubic between two keys. */
export function heightAt(t: number): number {
  const x = Math.min(END, Math.max(0, t));
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]![0] <= x) i++;
  const [[t0, z0, v0], [t1, z1, v1]] = [KEYS[i]!, KEYS[i + 1]!];
  const h = t1 - t0;
  const s = (x - t0) / h;
  const r = 1 - s;
  return r * r * (1 + 2 * s) * z0 + s * s * (1 + 2 * r) * z1 + h * s * r * (r * v0 - s * v1);
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** Seconds in which a text comes and goes. */
const FADE = 0.3;

export function captionAt(t: number): { caption: Caption | null; light: number } {
  const c = CAPTIONS.find((x) => x.from <= t && t <= x.to) ?? null;
  return { caption: c, light: c ? clamp01(Math.min(t - c.from, c.to - t) / FADE) : 0 };
}

/** The film as a row of pictures that stand still, one from the middle of each text, with darkness between them. */
export function stillAt(t: number): { height: number; light: number } {
  let i = 0;
  let gap = Infinity;
  CAPTIONS.forEach((c, k) => {
    if (k === 0) return;
    const change = (CAPTIONS[k - 1]!.to + c.from) / 2;
    if (t >= change) i = k;
    gap = Math.min(gap, Math.abs(t - change));
  });
  const shown = CAPTIONS[i]!;
  return { height: heightAt((shown.from + shown.to) / 2), light: clamp01(gap / FADE) };
}

/** Marks on the scale beside the picture. */
export const LANDMARKS: readonly { power: number; text: string }[] = [
  { power: Math.log10(SIZES.stone), text: 'diamond' },
  { power: Math.log10(SIZES.atom), text: 'atom' },
  { power: Math.log10(SIZES.nucleus), text: 'nucleus' },
  { power: Math.log10(DARK.from), text: 'smallest ever seen' },
  { power: Math.log10(SIZES.string), text: 'string?' },
];
