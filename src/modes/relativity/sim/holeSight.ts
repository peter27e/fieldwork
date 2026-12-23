import { addScaled, dot, norm, scale, type Vec3 } from '../../../physics/core/vec3';
import { celerity, doppler } from '../../../physics/relativity/lorentz';
import { seenLight, seenMap, type SeenLight, type SeenMap } from '../../../physics/relativity/photon';
import { rainSpeed } from '../../../physics/relativity/schwarzschild';
import { PAST, type HoleSim, type Item } from './holeSim';

export interface Sighting {
  /** Direction in which the eye sees it, in the frame of space that falls in (before aberration). */
  n: Vec3;
  /** Received over sent frequency: also how fast its clock is seen to run. */
  D: number;
  /** What its clock shows in the picture. */
  tau: number;
  /** Where it was then. */
  at: Vec3;
}

/** A table of rays serves as a first guess for the exact path while the eye is still near the radius it was made for. */
const MAP_REACH = 0.02;

/** Where the eye sees the clocks: light needs time, so each is seen where it was, by the light that arrives now. Only the first of its pictures. */
export class HoleSight {
  private map: SeenMap | null = null;
  /** Time at which each thing sent the light that arrives now, from the last call. */
  private readonly sent = new Map<number, number>();

  constructor(private readonly sim: HoleSim) {}

  private light(eye: Vec3, p: Vec3): SeenLight | null {
    const r = norm(eye);
    if (!this.map || Math.abs(r / this.map.r - 1) > MAP_REACH || r < 2 !== this.map.r < 2) this.map = seenMap(r);
    return seenLight(this.map.r === r ? this.map : { ...this.map, r }, eye, p)[0] ?? null;
  }

  /** Null for light itself, and for what the eye cannot see. */
  see(i: Item): Sighting | null {
    if (i.spec.kind === 'light') return null;
    const { sim } = this;
    const eye = sim.body.x;
    const now = sim.T;
    if (i.spec.kind === 'held') {
      const at = i.body?.x ?? placeOf(i, i.past.length - PAST);
      const l = this.light(eye, at);
      if (!l) return null;
      const P = rest(at);
      const tau = Math.max(0, i.tau - ((now - Math.max(i.since, now - l.delay)) * i.tau) / Math.max(1e-12, now - i.since));
      return { n: l.n, D: this.shift(l, P), tau, at };
    }
    // Before its start it waited there. T_sent + delay(T_sent) grows with T_sent, so bisection cannot fail; the secant makes it quick.
    const last = i.past[i.past.length - PAST]!;
    const late = (T: number): { gap: number; l: SeenLight | null } => {
      const l = this.light(eye, this.where(i, T).at);
      return { gap: l ? T + l.delay - now : Infinity, l };
    };
    let lo = i.past[0]!;
    let atLo = late(lo);
    if (!atLo.l) return null;
    if (atLo.gap >= 0) {
      const { at } = this.where(i, lo);
      return { n: atLo.l.n, D: this.shift(atLo.l, rest(at)), tau: i.past[3]!, at };
    }
    let hi = Math.min(last, now);
    let atHi = late(hi);
    if (atHi.gap < 0) [lo, atLo] = [hi, atHi]; // it stopped before the light left: its last moment
    let T = this.sent.get(i.id) ?? lo;
    for (let k = 0; k < 40 && hi - lo > 1e-4; k++) {
      if (!(T > lo && T < hi)) T = 0.5 * (lo + hi);
      const f = late(T);
      if (f.gap < 0) [lo, atLo] = [T, f];
      else [hi, atHi] = [T, f];
      if (Math.abs(f.gap) < 1e-4) break;
      const line = Number.isFinite(atHi.gap) ? lo - (atLo.gap * (hi - lo)) / (atHi.gap - atLo.gap) : NaN;
      // every third step halves, so that a steep end (the horizon) cannot hold the secant up
      T = k % 3 === 2 || !Number.isFinite(line) ? 0.5 * (lo + hi) : line;
    }
    this.sent.set(i.id, lo);
    const { at, tau, P } = this.where(i, lo);
    const l = atLo.l!;
    return { n: l.n, D: this.shift(l, P), tau, at };
  }

  /** Frequency at the eye over that at a body with momentum P per mass. */
  private shift(l: SeenLight, P: Vec3): number {
    return doppler(l.n, this.sim.beta()) / (Math.hypot(1, ...P) * norm(l.sent) - dot(P, l.sent));
  }

  /** Place, reading and momentum of a body at the time T, between the entries of its history. */
  private where(i: Item, T: number): { at: Vec3; tau: number; P: Vec3 } {
    const { past } = i;
    let lo = 0;
    let hi = past.length / PAST - 1;
    if (hi === 0) return { at: placeOf(i, 0), tau: past[3]!, P: rest(placeOf(i, 0)) };
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (past[PAST * mid]! <= T) lo = mid;
      else hi = mid;
    }
    const a = PAST * lo;
    const b = a + PAST;
    const dT = past[b]! - past[a]!;
    const f = Math.min(1, Math.max(0, (T - past[a]!) / dT));
    const from = placeOf(i, a);
    const way: Vec3 = [past[b + 1]! - from[0], 0, past[b + 2]! - from[2]];
    const at = addScaled(from, way, f);
    const r = norm(at);
    // relative to space that falls in, never quite as fast as light in spite of the straight line between two entries
    const v = addScaled(scale(way, 1 / dT), at, rainSpeed(r) / r);
    const s = norm(v);
    return { at, tau: past[a + 3]! + f * (past[b + 3]! - past[a + 3]!), P: celerity(s < 0.99999 ? v : scale(v, 0.99999 / s)) };
  }
}

const placeOf = (i: Item, k: number): Vec3 => [i.past[k + 1]!, 0, i.past[k + 2]!];

/** Momentum of something at rest at x. */
function rest(x: Vec3): Vec3 {
  const r = norm(x);
  return r > 2 ? celerity(scale(x, rainSpeed(r) / r)) : [0, 0, 0];
}
