/** Stripes in a set of hits, judged without knowing the experiment: how strongly their y repeats with some period. */

/** Two equal slits give up to ½ once the wave has reached the edge. */
const MIN_CONTRAST = 0.35;

export interface Fringes {
  /** |Σ e^(iqy)|/N at the best q: 0 for no pattern, ½ for perfect cos² stripes. */
  contrast: number;
  /** Distance of the stripes in nm. */
  period: number;
}

/**
 * |S(q)| of a single broad heap of hits falls off with q and does not come back; stripes with period p give a separate peak at q = 2π/p.
 * So the best q is the highest S that stands well above a valley at some smaller q (at most 60 % of it). It has to reach MIN_CONTRAST: a single
 * slit has faint stripes of its own (up to 0.27 behind the wall of the wave lab), and a field of view cut off at both ends gives 0.22. It also
 * has to stand out of the noise: for N hits at random |S| is about 1/√N, and four times that is not reached by chance.
 */
export function findFringes(ys: readonly number[]): Fringes | null {
  const N = ys.length;
  if (N < 10) return null;
  const floor = Math.max(MIN_CONTRAST, 4 / Math.sqrt(N));
  let valley = Infinity;
  let best: Fringes | null = null;
  for (let q = 0.05; q < 2 * Math.PI / 0.5; q += 0.04) {
    let c = 0;
    let s = 0;
    for (const y of ys) {
      c += Math.cos(q * y);
      s += Math.sin(q * y);
    }
    const S = Math.hypot(c, s) / N;
    if (S >= floor && valley <= 0.6 * S && S > (best?.contrast ?? 0)) best = { contrast: S, period: (2 * Math.PI) / q };
    valley = Math.min(valley, S);
  }
  return best;
}
