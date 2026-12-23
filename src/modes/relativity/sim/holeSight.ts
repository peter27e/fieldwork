import { addScaled, dot, norm, scale, type Vec3 } from '../../../physics/core/vec3';
import { celerity, doppler } from '../../../physics/relativity/lorentz';
import { seenLight, type SeenLight } from '../../../physics/relativity/photon';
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

/** Where the eye sees the clocks: light needs time, so each is seen where it was, by the light that arrives now. Only the first of its pictures. */
export class HoleSight {
  /** From the last call: when each thing sent the light that arrived then, and how fast that moment moves on. */
  private readonly sent = new Map<number, { T: number; now: number; rate: number }>();

  constructor(private readonly sim: HoleSim) {}


  /** Null for light itself, and for what the eye cannot see. */
  see(i: Item): Sighting | null {
    if (i.spec.kind === 'light') return null;
    const { sim } = this;
    const eye = sim.body.x;
    const now = sim.T;
    if (i.spec.kind === 'held') {
      const at = i.body?.x ?? placeOf(i, i.past.length - PAST);
      const l = seenLight(null, eye, at)[0];
      if (!l) return null;
      const P = rest(at);
      const tau = Math.max(0, i.tau - ((now - Math.max(i.since, now - l.delay)) * i.tau) / Math.max(1e-12, now - i.since));
      return { n: l.n, D: this.shift(l, P), tau, at };
    }
    // Before its start it waited there. T_sent + delay(T_sent) grows with T_sent, so a bracket cannot lose the answer; the secant makes it quick.
    const last = i.past[i.past.length - PAST]!;
    // Inside the horizon light from one place comes on two ways, sent outwards or inwards. No thing can rest there, so what happens at that place can be seen from here
    // only between the two moments: too early for the way outwards (the quicker one), too late for the way inwards. The gap is the nearer of the two ends.
    const late = (T: number): { gap: number; l: SeenLight | null } => {
      const [outwards, inwards] = seenLight(null, eye, this.where(i, T).at);
      if (!outwards) return { gap: Infinity, l: null };
      const gap = T + outwards.delay - now;
      const other = inwards ? now - T - inwards.delay : -Infinity;
      return other > gap ? { gap: other, l: inwards! } : { gap, l: outwards };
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
    // The answer is a little later than last time: a short bracket from there on, or back from there where rounding has gone past it.
    const before = this.sent.get(i.id);
    if (before && before.T > lo && before.T < hi) {
      const start = late(before.T);
      const on = start.gap <= 0;
      if (on) [lo, atLo] = [before.T, start];
      else [hi, atHi] = [before.T, start];
      for (let d = Math.max(1e-9, on ? 1.5 * before.rate * (now - before.now) : 0); on ? lo + d < hi : hi - d > lo; d *= 8) {
        const T = on ? lo + d : hi - d;
        const f = late(T);
        if (f.gap <= 0) [lo, atLo] = [T, f];
        else [hi, atHi] = [T, f];
        if (f.gap <= 0 !== on) break;
      }
    }
    if (atHi.gap <= 0) [lo, atLo] = [hi, atHi]; // it stopped before the light left: its last moment
    // Near the horizon the arrival rises like −4·ln of the time left to it. In 1 − e^(−gap/4) that is a straight line, so the secant works there too.
    const straight = (gap: number): number => 1 - Math.exp(-0.25 * gap);
    let fLo = straight(atLo.gap);
    let fHi = straight(atHi.gap);
    let side = 0;
    for (let k = 0; k < 80 && Math.min(-atLo.gap, atHi.gap) > 1e-7; k++) {
      const line = lo - (fLo * (hi - lo)) / (fHi - fLo);
      // every fourth step halves, so that no end can hold the secant up
      const T = k % 4 === 3 || !(line > lo && line < hi) ? 0.5 * (lo + hi) : line;
      // closer than this in T nothing can be told apart: a clock seen at 1e-6 of its pace stands still
      if (Math.min(T - lo, hi - T) <= 1e-10) break;
      const f = late(T);
      if (f.gap <= 0) {
        [lo, atLo, fLo] = [T, f, straight(f.gap)];
        if (side < 0) fHi *= 0.5; // the same end twice: the other one counts half (Illinois)
        side = -1;
      } else {
        [hi, atHi, fHi] = [T, f, straight(f.gap)];
        if (side > 0) fLo *= 0.5;
        side = 1;
      }
    }
    const [T, found] = -atLo.gap <= atHi.gap || !atHi.l ? [lo, atLo] : [hi, atHi];
    this.sent.set(i.id, { T, now, rate: before && now > before.now ? Math.max(0, T - before.T) / (now - before.now) : 1 });
    const { at, tau, P } = this.where(i, T);
    const l = found.l!;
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
    /** Value `k` of the history and its slope: the cubic through both entries with the slopes there. */
    const curve = (k: number): [number, number] => {
      const [u, v] = [past[a + k]!, past[b + k]!];
      const [su, sv] = [dT * slopeAt(past, a, k), dT * slopeAt(past, b, k)];
      const c = 3 * (v - u) - 2 * su - sv;
      const d = su + sv - 2 * (v - u);
      return [u + f * (su + f * (c + f * d)), (su + f * (2 * c + 3 * f * d)) / dT];
    };
    const [[x, vx], [z, vz], [tau]] = [curve(1), curve(2), curve(3)] as const;
    const at: Vec3 = [x, 0, z];
    const r = norm(at);
    // relative to space that falls in, never quite as fast as light in spite of the interpolation
    const v = addScaled([vx, 0, vz], at, rainSpeed(r) / r);
    const s = norm(v);
    return { at, tau, P: celerity(s < 0.99999 ? v : scale(v, 0.99999 / s)) };
  }
}

const placeOf = (i: Item, k: number): Vec3 => [i.past[k + 1]!, 0, i.past[k + 2]!];

/** Slope of value `k` at the entry `e`, from the parabola through it and its neighbours (at an end: through the nearest three). */
function slopeAt(past: readonly number[], e: number, k: number): number {
  const n = past.length;
  if (n < 3 * PAST) return (past[n - PAST + k]! - past[k]!) / (past[n - PAST]! - past[0]!);
  const m = Math.min(n - 2 * PAST, Math.max(PAST, e)); // the middle one
  const h0 = past[m]! - past[m - PAST]!;
  const h1 = past[m + PAST]! - past[m]!;
  const s0 = (past[m + k]! - past[m - PAST + k]!) / h0;
  const s1 = (past[m + PAST + k]! - past[m + k]!) / h1;
  const bend = (s1 - s0) / (h0 + h1);
  return (h1 * s0 + h0 * s1) / (h0 + h1) + 2 * bend * (past[e]! - past[m]!);
}

/** Momentum of something at rest at x. */
function rest(x: Vec3): Vec3 {
  const r = norm(x);
  return r > 2 ? celerity(scale(x, rainSpeed(r) / r)) : [0, 0, 0];
}
