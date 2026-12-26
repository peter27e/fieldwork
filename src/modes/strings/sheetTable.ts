/** What the picture of a string needs to know of it, as numbers for the graphics card: points along both waves, and places along the string. */
import type { Vec3 } from '../../physics/core/vec3';
import { lengthOf, type Strand } from '../../physics/strings/strand';
import { running, runningSlope, type Vibration } from '../../physics/strings/swing';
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

/** A string as the surface needs it: X = at + ½·[L(σ + t) − R(σ − t)], two waves with the same period and the same mean slope. */
export interface Woven {
  /** Stands for the two waves: their table is made once. */
  key: object;
  open: boolean;
  period: number;
  mean: Vec3;
  at: Vec3;
  /** Four lists of SHEET × (x, y, z, w): L with the place u, its slope l, R with the place v, its slope r. A period later L and R have grown by period · mean. */
  table(): Float32Array;
}

export const woven = (s: Strand): Woven => ({ key: s, open: s.open, period: s.left.period, mean: s.left.mean, at: s.at, table: () => sheetTable(s) });

/** The motion of a state in units of `size`·√α′, so that its waves move about as fast as those of a free string. Local axes: x, the hidden direction upwards, −y. */
export function wovenSwing(key: object, v: readonly Vibration[], open: boolean, size: number): Woven {
  const table = (): Float32Array => {
    const out = new Float32Array(16 * SHEET);
    for (const [k, side] of (['left', 'right'] as const).entries()) {
      // X = left + right = ½·(L − R)
      const f = (k === 0 ? 2 : -2) / size;
      for (let i = 0; i < SHEET; i++) {
        const u = (SWING * i) / SHEET;
        const [p, q] = [running(v, open, side, u), runningSlope(v, open, side, u)];
        out.set([f * p[0], f * p[2], -f * p[1], u], 4 * (2 * k * SHEET + i));
        out.set([f * q[0], f * q[2], -f * q[1]], 4 * ((2 * k + 1) * SHEET + i));
      }
    }
    return out;
  };
  return { key, open, period: SWING, mean: [0, 0, 0], at: [0, 0, 0], table };
}
/** Period of the waves of a state. */
const SWING = 2 * Math.PI;

function sheetTable(s: Strand): Float32Array {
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

