/**
 * The classical motion that belongs to a state of the string (docs/contracts/milestone6-physics.md), in units of √α′: two waves whose level and spin are those of the state.
 * It is seen in the time of light-cone coordinates, in which the directions across are free waves: any vibrations may be added.
 */
import type { Vec3 } from '../core/vec3';

export interface Vibration {
  side: 'left' | 'right';
  /** Overtone, from 1. */
  n: number;
  /** Round the plane one sees, one way or the other; 0: to and fro in the hidden direction. */
  turn: 1 | -1 | 0;
  count: number;
}

export function levelsOf(v: readonly Vibration[]): [number, number] {
  const level = (side: Vibration['side']): number => v.reduce((sum, x) => (x.side === side ? sum + x.n * x.count : sum), 0);
  return [level('left'), level('right')];
}

export const spinOf = (v: readonly Vibration[]): number => v.reduce((sum, x) => sum + x.turn * x.count, 0);

/** Made up, and different for each overtone, so that they do not all start with the same swing. */
const phase = (n: number): number => 1.1 * (n - 1);

/** The sum over one wave; `slope`: its derivative. */
function sum(v: readonly Vibration[], open: boolean, side: 'left' | 'right', u: number, slope: boolean, out: Vec3): Vec3 {
  out[0] = out[1] = out[2] = 0;
  // to the right runs what depends on t − σ = −u; the free ends of an open string throw its one wave back that way
  const way = side === 'left' ? 1 : -1;
  for (const x of v) {
    if (!open && x.side !== side) continue;
    const a = Math.sqrt(x.count / x.n);
    const angle = x.n * way * u + phase(x.n);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const k = a * x.n * way;
    if (x.turn === 0) out[2] += Math.SQRT2 * (slope ? -k * s : a * c);
    else {
      out[0] += slope ? -k * s : a * c;
      out[1] += x.turn * (slope ? k * c : a * s);
    }
  }
  return out;
}

export const running = (v: readonly Vibration[], open: boolean, side: 'left' | 'right', u: number, out: Vec3 = [0, 0, 0]): Vec3 => sum(v, open, side, u, false, out);
export const runningSlope = (v: readonly Vibration[], open: boolean, side: 'left' | 'right', u: number, out: Vec3 = [0, 0, 0]): Vec3 => sum(v, open, side, u, true, out);
