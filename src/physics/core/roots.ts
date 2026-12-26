/**
 * Where a smooth function of one variable is zero or lowest on [a, b]. It is looked at in n equal steps first and may turn at most once within
 * two of them. It is never asked beyond the ends: many functions here are mirrored there, so that a second dip would lie next to the first.
 */

/** Halvings of at most two steps: to 1e-9 of a step. */
const HALVINGS = 32;
/** Golden sections of at most two steps: to 1e-5 of a step. There a parabola has risen by 1e-10 of what it rises over a step. */
const SECTIONS = 26;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/** The lowest point of f between a and b, where f turns once. Any point where f is below `enough` will do. */
function bottom(f: (x: number) => number, a: number, b: number, enough = -Infinity): { x: number; y: number } {
  let x1 = b - GOLDEN * (b - a);
  let x2 = a + GOLDEN * (b - a);
  let y1 = f(x1);
  let y2 = f(x2);
  for (let i = 0; i < SECTIONS && Math.min(y1, y2) >= enough; i++) {
    if (y1 < y2) {
      b = x2;
      x2 = x1;
      y2 = y1;
      x1 = b - GOLDEN * (b - a);
      y1 = f(x1);
    } else {
      a = x1;
      x1 = x2;
      y1 = y2;
      x2 = a + GOLDEN * (b - a);
      y2 = f(x2);
    }
  }
  return y1 < y2 ? { x: x1, y: y1 } : { x: x2, y: y2 };
}

/** The ends of n equal steps from a to b: n + 1 places. */
export const places = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => (i < n ? a + (i * (b - a)) / n : b));

/**
 * May f, known as y in equal steps, fall below `level` next to step i? It has to turn there, so step i lies lower than its neighbours; and in
 * between a parabola goes down by at most an eighth of the second difference, a corner by half of it. At an end the nearest one inside counts.
 */
function mayDip(y: readonly number[], i: number, level: number): boolean {
  const last = y.length - 1;
  if ((i > 0 && y[i] >= y[i - 1]) || (i < last && y[i] > y[i + 1])) return false;
  const j = Math.min(Math.max(i, 1), last - 1);
  return y[i] - Math.abs(y[j - 1] - 2 * y[j] + y[j + 1]) < level;
}

/**
 * Where f changes sign in [a, b), in order, each to 1e-9 of a step (b − a)/n, n ≥ 2. Two of them closer together than a step are found as
 * well: where f comes close to zero without a change of sign on the steps, its turning point is searched.
 */
export function signChanges(f: (x: number) => number, a: number, b: number, n: number): number[] {
  const x = places(a, b, n);
  const y = x.map(f);
  const minus = y.map((v) => -v);
  const found: number[] = [];
  /** f changes sign once between lo and hi; `low`: it is negative at lo. */
  const halve = (lo: number, hi: number, low: boolean): void => {
    for (let k = 0; k < HALVINGS; k++) {
      const m = 0.5 * (lo + hi);
      if (f(m) < 0 === low) lo = m;
      else hi = m;
    }
    if (hi < b) found.push(hi);
  };
  for (let i = 0; i <= n; i++) {
    const low = y[i] < 0;
    const l = Math.max(0, i - 1);
    const r = Math.min(n, i + 1);
    if (y[r] < 0 !== low) halve(x[i], x[r], low);
    if (y[l] < 0 !== low || y[r] < 0 !== low || !mayDip(low ? minus : y, i, 0)) continue;
    const turn = bottom(low ? (t) => -f(t) : f, x[l], x[r], 0);
    if (turn.y >= 0) continue;
    halve(x[l], turn.x, low);
    halve(turn.x, x[r], !low);
  }
  return found.sort((p, q) => p - q);
}

/** The lowest point of f on [a, b], n ≥ 2. */
export function lowest(f: (x: number) => number, a: number, b: number, n: number): { x: number; y: number } {
  const x = places(a, b, n);
  const y = x.map(f);
  let best = { x: a, y: Infinity };
  y.forEach((v, i) => {
    if (v < best.y) best = { x: x[i], y: v };
  });
  for (let i = 0; i <= n; i++) {
    if (!mayDip(y, i, best.y)) continue;
    const turn = bottom(f, x[Math.max(0, i - 1)], x[Math.min(n, i + 1)]);
    if (turn.y < best.y) best = turn;
  }
  return best;
}

/** The least value of f on [a, b], n ≥ 2. */
export const least = (f: (x: number) => number, a: number, b: number, n: number): number => lowest(f, a, b, n).y;
