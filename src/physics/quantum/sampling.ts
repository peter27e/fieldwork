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

/** Running sums of `f(j)`; the first index whose sum passes u·total is the outcome, as in `sampleIndex`. */
class Table {
  readonly total: number;
  private readonly sums: Float64Array;

  constructor(count: number, f: (j: number) => number) {
    this.sums = new Float64Array(count);
    let s = 0;
    for (let j = 0; j < count; j++) this.sums[j] = s += f(j);
    this.total = s;
  }

  pick(u: number): number {
    const target = u * this.total;
    let lo = 0;
    let hi = this.sums.length - 1;
    // u·total can round up to the total: then the last cell that holds something
    if (!(this.sums[hi]! > target)) {
      while (hi > 0 && this.sums[hi - 1] === this.sums[hi]) hi--;
      return hi;
    }
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.sums[mid]! > target) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
}

/**
 * A detector facing the wave `psi` (re, im alternating; `lost`: what each cell has absorbed). It has the resolution s: it reports the place
 * with a normal error of that standard deviation in x and in y, which is what makes `collapse` with the same s the matching state after
 * it. The place is wrapped back into the square. Every `draw` is one run of the same experiment.
 */
export class Detector {
  private readonly here: Table;
  private readonly gone: Table | null;

  constructor(psi: ArrayLike<number>, lost: ArrayLike<number> | null, private readonly n: number, private readonly L: number, private readonly s: number) {
    const area = (L / n) ** 2;
    this.here = new Table(n * n, (j) => (psi[2 * j]! ** 2 + psi[2 * j + 1]! ** 2) * area);
    this.gone = lost ? new Table(n * n, (j) => lost[j]!) : null;
  }

  draw(r: RandomState): Detection {
    const { n, L, s } = this;
    const here = this.here.total;
    const all = here + (this.gone?.total ?? 0);
    if (!(all > 0)) return null;
    const atEdge = nextRandom(r) * all >= here;
    const j = (atEdge ? this.gone! : this.here).pick(nextRandom(r));
    const dx = L / n;
    const x = ((j % n) - n / 2 + nextRandom(r) - 0.5) * dx;
    const y = (Math.floor(j / n) - n / 2 + nextRandom(r) - 0.5) * dx;
    if (atEdge) return { where: 'edge', x: wrap(x, L), y: wrap(y, L) };
    const [ex, ey] = nextNormalPair(r);
    return { where: 'sheet', x: wrap(x + s * ex, L), y: wrap(y + s * ey, L) };
  }
}

function wrap(c: number, L: number): number {
  const q = c - L * Math.floor(c / L + 0.5);
  return q >= L / 2 ? q - L : q;
}

/** One run of the experiment. */
export function detect(psi: ArrayLike<number>, lost: ArrayLike<number> | null, n: number, L: number, s: number, r: RandomState): Detection {
  return new Detector(psi, lost, n, L, s).draw(r);
}
