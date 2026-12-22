/** The position experiment: where a detector finds the particle, drawn from |ψ|². */
import { nextNormalPair, nextRandom, type RandomState } from '../core/random';

/** Index j with probability weights[j]/Σweights, from u ∈ [0, 1); −1 if every weight is 0. */
export function sampleIndex(weights: ArrayLike<number>, u: number): number {
  let total = 0;
  for (let j = 0; j < weights.length; j++) total += weights[j]!;
  const target = u * total;
  let sum = 0;
  let last = -1;
  for (let j = 0; j < weights.length; j++) {
    const p = weights[j]!;
    if (!(p > 0)) continue;
    sum += p;
    last = j;
    if (sum > target) return j;
  }
  return last; // u·total rounded up to the total
}

export type Detection =
  /** Found by the detector. */
  | { where: 'sheet'; x: number; y: number }
  /** The absorbing edge had taken it, in this cell. */
  | { where: 'edge'; x: number; y: number }
  | null;

/**
 * One run of the experiment on the wave `psi` (re, im alternating; `lost`: what each cell has absorbed). The detector has the resolution s: it
 * reports the place with a normal error of that standard deviation in x and in y, which is what makes `collapse` with the same s the
 * matching state after it. The place is wrapped back into the square.
 */
export function detect(psi: ArrayLike<number>, lost: ArrayLike<number> | null, n: number, L: number, s: number, r: RandomState): Detection {
  const cells = n * n;
  const dx = L / n;
  const p = new Float64Array(cells);
  let here = 0;
  for (let j = 0; j < cells; j++) {
    p[j] = (psi[2 * j]! ** 2 + psi[2 * j + 1]! ** 2) * dx * dx;
    here += p[j]!;
  }
  let gone = 0;
  if (lost) for (let j = 0; j < cells; j++) gone += lost[j]!;
  if (!(here + gone > 0)) return null;
  const atEdge = nextRandom(r) * (here + gone) >= here;
  const j = sampleIndex(atEdge ? lost! : p, nextRandom(r));
  const wrap = (c: number): number => {
    const q = c - L * Math.floor(c / L + 0.5);
    return q >= L / 2 ? q - L : q;
  };
  const x = ((j % n) - n / 2 + nextRandom(r) - 0.5) * dx;
  const y = (Math.floor(j / n) - n / 2 + nextRandom(r) - 0.5) * dx;
  if (atEdge) return { where: 'edge', x: wrap(x), y: wrap(y) };
  const [ex, ey] = nextNormalPair(r);
  return { where: 'sheet', x: wrap(x + s * ex), y: wrap(y + s * ey) };
}
