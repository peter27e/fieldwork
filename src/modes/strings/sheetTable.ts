/** What the picture of a string needs to know of it, as numbers for the graphics card: points along both waves, and places along the string. */
import { lengthOf, type Strand } from '../../physics/strings/strand';
import type { Wave } from '../../physics/strings/wave';

/** Points along one period of a wave. */
export const SHEET = 384;

/** Places along one period, nearly even, with every corner of the wave on one of them: seen in (σ + t, σ − t) the folds of the surface run along lines of the grid. */
export function nodesOf(w: Wave, n = SHEET): number[] {
  const h = w.period / n;
  const at = Array.from({ length: n }, (_, i) => i * h);
  for (const u of w.corners()) {
    const i = Math.round(u / h);
    at[i % n] = i === n ? u - w.period : u;
  }
  return at;
}

/** Four lists of SHEET × (x, y, z, w): ∫l with the place u, l, ∫r with the place v, r. A period later the integrals have grown by period · drift. */
export function sheetTable(s: Strand): Float32Array {
  const out = new Float32Array(16 * SHEET);
  [s.left, s.right].forEach((w, side) => {
    nodesOf(w).forEach((u, i) => {
      out.set([...w.integral(u), u], 4 * (2 * side * SHEET + i));
      out.set(w.value(u), 4 * ((2 * side + 1) * SHEET + i));
    });
  });
  return out;
}

/** Places σ from 0 to the length of the string at its time t: at least n even steps, and every corner it has then. */
export function outlineOf(s: Strand, t: number, n: number): number[] {
  const L = lengthOf(s);
  const P = s.left.period;
  const wrap = (x: number): number => x - P * Math.floor(x / P);
  // two places closer together than this are one
  const same = 1e-9 * L;
  const inside = Array.from({ length: n - 1 }, (_, i) => ((i + 1) * L) / n);
  for (const x of [...s.left.corners().map((u) => wrap(u - t)), ...s.right.corners().map((v) => wrap(v + t))]) if (x > same && x < L - same) inside.push(x);
  inside.sort((a, b) => a - b);
  return [0, ...inside.filter((x, i) => i === 0 || x - inside[i - 1]! > same), L];
}

