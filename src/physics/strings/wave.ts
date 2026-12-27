/**
 * What runs along a string in one direction: a periodic function of one length u whose values are unit vectors, as a chain of great-circle arcs
 * (docs/contracts/milestone6-physics.md). Values and integrals are closed formulas, so their only error is rounding.
 */
import { add, addScaled, cross, dot, norm, normalize, perpendicular, scale, sub, type Vec3 } from '../core/vec3';
import { gammaOf } from '../relativity/lorentz';

export interface Arc {
  from: Vec3;
  to: Vec3;
  length: number;
}

const EPS = Number.EPSILON;

const angleBetween = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));

/** sin(x)/x. */
const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(x) / x);

/** (x − sin x)/x². Below 0.2 the series, where the difference would lose digits; its next term is x¹¹/13! < 1e-17. */
const lag = (x: number): number => {
  if (x > 0.2) return (x - Math.sin(x)) / (x * x);
  const q = x * x;
  return (x / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - (q / 72) * (1 - q / 110))));
};

const isUnit = (v: Vec3): boolean => Math.abs(norm(v) - 1) < 1e-9;
/** Length 1 to rounding. A vector that has it already stays as it is, to the last bit: a wave made again from its arcs is the same one. */
const exactly = (v: Vec3): Vec3 => (Math.abs(dot(v, v) - 1) < 4 * EPS ? [...v] : normalize(v));

/** One arc as a formula, from 0 to its length. */
export class Turn {
  readonly angle: number;
  readonly length: number;
  /** First value, and the direction of the turn there. */
  readonly p: Vec3;
  readonly r: Vec3;

  constructor(a: Arc) {
    this.p = exactly(a.from);
    const q = exactly(a.to);
    this.angle = angleBetween(this.p, q);
    this.r = normalize(cross(cross(this.p, q), this.p));
    this.length = a.length;
  }

  value(x: number): Vec3 {
    const a = (this.angle * x) / this.length;
    return addScaled(scale(this.p, Math.cos(a)), this.r, Math.sin(a));
  }

  /** ∫ of the value from a to b: the value in the middle, shorter by sin(h)/h with h half the angle. As exact for a tiny piece as for a large one, where a difference of two integrals from 0 would lose digits. */
  over(a: number, b: number): Vec3 {
    return scale(this.value((a + b) / 2), (b - a) * sinc((this.angle * (b - a)) / (2 * this.length)));
  }
}

/**
 * The value of a minus that of b at x; both arcs have the same length. Put together from what the arcs differ in: two values that are nearly the same leave only their rounding when they are subtracted,
 * and that is another one at every x.
 */
export function apart(a: Turn, b: Turn, x: number): Vec3 {
  const [u, v] = [(a.angle * x) / a.length, (b.angle * x) / a.length];
  // cos u − cos v and sin u − sin v as products
  const s = 2 * Math.sin(((a.angle - b.angle) * x) / (2 * a.length));
  const [m, n] = [-s * Math.sin((u + v) / 2), s * Math.cos((u + v) / 2)];
  const [c, t] = [Math.cos(u), Math.sin(u)];
  return [0, 1, 2].map((k) => c * (a.p[k]! - b.p[k]!) + m * b.p[k]! + t * (a.r[k]! - b.r[k]!) + n * b.r[k]!) as Vec3;
}

export class Wave {
  readonly count: number;
  readonly period: number;
  readonly mean: Vec3;
  readonly middle: Vec3;
  readonly area: Vec3;
  /** Per arc: first and last value, direction of the turn at the first one (at a right angle to it), and the angle. */
  private readonly p: Float64Array;
  private readonly q: Float64Array;
  private readonly r: Float64Array;
  private readonly turn: Float64Array;
  private readonly len: Float64Array;
  /** Where the arcs begin, and the integral up to there. One more entry for the end of the period. */
  private readonly from: Float64Array;
  private readonly sum: Float64Array;

  constructor(arcs: readonly Arc[]) {
    const n = arcs.length;
    if (n === 0) throw new RangeError('a wave needs arcs');
    this.count = n;
    this.p = new Float64Array(3 * n);
    this.q = new Float64Array(3 * n);
    this.r = new Float64Array(3 * n);
    this.turn = new Float64Array(n);
    this.len = new Float64Array(n);
    this.from = new Float64Array(n + 1);
    this.sum = new Float64Array(3 * n + 3);
    let whole: Vec3 = [0, 0, 0];
    let area: Vec3 = [0, 0, 0];
    arcs.forEach((a, i) => {
      if (!(a.length > 0 && a.length < Infinity)) throw new RangeError('an arc needs a length');
      if (!isUnit(a.from) || !isUnit(a.to)) throw new RangeError('the ends of an arc have to be unit vectors');
      const one = new Turn(a);
      const { p, r, angle: turn } = one;
      if (turn > Math.PI - 1e-6) throw new RangeError('between opposite directions an arc could go any way');
      this.p.set(p, 3 * i);
      this.q.set(exactly(a.to), 3 * i);
      this.len[i] = a.length;
      this.r.set(r, 3 * i);
      this.turn[i] = turn;
      this.from[i + 1] = this.from[i]! + a.length;
      const before: Vec3 = [this.sum[3 * i]!, this.sum[3 * i + 1]!, this.sum[3 * i + 2]!];
      const own = one.over(0, a.length);
      this.sum.set(add(before, own), 3 * i + 3);
      // ∫ of the integral over the arc, and ∫ integral × value over it
      const l2 = a.length * a.length;
      whole = add(whole, add(scale(before, a.length), add(scale(p, 0.5 * l2 * sinc(turn / 2) ** 2), scale(r, l2 * lag(turn)))));
      area = add(area, add(cross(before, own), scale(cross(p, r), l2 * lag(turn))));
    });
    const P = (this.period = this.from[n]!);
    this.mean = [this.sum[3 * n]! / P, this.sum[3 * n + 1]! / P, this.sum[3 * n + 2]! / P];
    this.middle = addScaled(scale(whole, 1 / P), this.mean, -P / 2);
    this.area = area;
  }

  /** ∫ of the value over the first `s` of arc i. */
  private inside(i: number, s: number, out: Vec3): Vec3 {
    const { p, r } = this;
    const x = (this.turn[i]! * s) / this.len[i]!;
    const a = s * sinc(x);
    const b = s * Math.sin(x / 2) * sinc(x / 2);
    for (let k = 0; k < 3; k++) out[k] = a * p[3 * i + k]! + b * r[3 * i + k]!;
    return out;
  }

  /** The arc that holds x ∈ [0, period). */
  private index(x: number): number {
    const { from } = this;
    let lo = 0;
    let hi = this.count;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (from[mid]! <= x) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Whole periods in u; the rest is in [0, period). */
  private turns(u: number): number {
    const k = Math.floor(u / this.period);
    const x = u - k * this.period;
    return x < 0 ? k - 1 : x >= this.period ? k + 1 : k;
  }

  private rest(u: number, k: number): number {
    const x = u - k * this.period;
    return x >= 0 && x < this.period ? x : 0; // rounding at the seam
  }

  arc(i: number): Arc {
    const at = (a: Float64Array): Vec3 => [a[3 * i]!, a[3 * i + 1]!, a[3 * i + 2]!];
    return { from: at(this.p), to: at(this.q), length: this.len[i]! };
  }

  start(i: number): number {
    return this.from[i]!;
  }

  value(u: number, out: Vec3 = [0, 0, 0]): Vec3 {
    const x = this.rest(u, this.turns(u));
    const i = this.index(x);
    const angle = (this.turn[i]! * (x - this.from[i]!)) / this.len[i]!;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (let k = 0; k < 3; k++) out[k] = c * this.p[3 * i + k]! + s * this.r[3 * i + k]!;
    return out;
  }

  integral(u: number, out: Vec3 = [0, 0, 0]): Vec3 {
    const k = this.turns(u);
    const x = this.rest(u, k);
    const i = this.index(x);
    this.inside(i, x - this.from[i]!, out);
    const n = 3 * this.count;
    for (let j = 0; j < 3; j++) out[j] = out[j]! + this.sum[3 * i + j]! + k * this.sum[n + j]!;
    return out;
  }

  corners(angle = 0.07): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.count; i++) {
      const before = this.arc((i + this.count - 1) % this.count).to;
      if (angleBetween(before, this.arc(i).from) > angle) out.push(this.from[i]!);
    }
    return out;
  }

  /** The arcs from u0 to u1; see `slice`. */
  cut(u0: number, u1: number): Arc[] {
    // what is shorter than this is rounding, not a piece of the wave
    const tiny = 4 * EPS * (this.period + Math.abs(u0) + Math.abs(u1));
    const out: Arc[] = [];
    const x = this.rest(u0, this.turns(u0));
    let i = this.index(x);
    let s = x - this.from[i]!;
    let left = u1 - u0;
    while (left > tiny) {
      const room = this.len[i]! - s;
      const take = Math.min(room, left);
      if (room > tiny) {
        const whole = this.arc(i);
        const turn = new Turn(whole);
        out.push({ from: s === 0 ? whole.from : turn.value(s), to: take === room ? whole.to : turn.value(s + take), length: take });
      }
      left -= take;
      s = 0;
      i = (i + 1) % this.count;
    }
    return out;
  }
}

export function slice(w: Wave, u0: number, u1: number): Arc[] {
  if (!(u1 > u0)) throw new RangeError('a slice runs from the smaller to the larger end');
  return w.cut(u0, u1);
}

const arcsOf = (w: Wave): Arc[] => Array.from({ length: w.count }, (_, i) => w.arc(i));

export const mirrored = (w: Wave): Wave => new Wave(arcsOf(w).reverse().map((a) => ({ from: a.to, to: a.from, length: a.length })));

/** The same wave, every length multiplied so that it has this period. */
export function stretched(w: Wave, period: number): Wave {
  const k = period / w.period;
  return new Wave(arcsOf(w).map((a) => ({ ...a, length: a.length * k })));
}

export function waveThrough(points: readonly Vec3[], period: number): Wave {
  const p = points.map((x) => normalize(x)).filter((x, i, all) => norm(sub(x, all[(i + all.length - 1) % all.length]!)) > 1e-9);
  const angles = p.map((x, i) => angleBetween(x, p[(i + 1) % p.length]!));
  const total = angles.reduce((a, b) => a + b, 0);
  if (!(total > 0)) throw new RangeError('these points make no curve');
  return new Wave(p.map((x, i) => ({ from: x, to: p[(i + 1) % p.length]!, length: (period * angles[i]!) / total })));
}

/** Two directions that differ by no more are the same, and so are an integral and a length that were summed over a few pieces of one direction. */
const SAME = 8 * EPS;

/** h ≥ 0 with sin(h)/h = q. */
function halfTurn(q: number): number {
  const e = 1 - q;
  if (e < SAME) return 0; // rounding, and no turn by 2e-7
  // sin(h)/h = 1 − h²/6 + h⁴/120 …, turned round. Below 1e-3 that is exact enough, and Newton would divide rounding by rounding
  let h = Math.sqrt(6 * e * (1 + 0.3 * e));
  if (h < 1e-3) return h;
  for (let i = 0; i < 6; i++) h -= (Math.sin(h) - q * h) / (Math.cos(h) - q);
  return h;
}

export function arcWith(integral: Vec3, length: number, along: Vec3): Arc {
  const size = norm(integral);
  const q = size / length;
  // longer than the length by rounding (which a fast frame blows up, see `FASTEST`) is as long as it
  if (!(q <= 1 + 1e-8 && q > 2 / Math.PI)) throw new RangeError('no arc below half a turn has this integral');
  const h = halfTurn(q);
  const mid = scale(integral, 1 / size);
  let side = addScaled(along, mid, -dot(along, mid));
  side = norm(side) > 1e-9 * norm(along) ? normalize(side) : perpendicular(mid);
  return { from: addScaled(scale(mid, Math.cos(h)), side, -Math.sin(h)), to: addScaled(scale(mid, Math.cos(h)), side, Math.sin(h)), length };
}

/** One arc or two with this integral, for any |integral| ≤ length: where a wave turns too far within a stretch for one arc, it jumps once, in the direction of `along`. Where it really jumps, these are its two values. */
export function arcsWith(integral: Vec3, length: number, along: Vec3): Arc[] {
  const mean = scale(integral, 1 / length);
  const q = norm(mean);
  if (q > STRAIGHT) return [arcWith(integral, length, along)];
  const d: Vec3 = norm(along) > 1e-9 ? normalize(along) : q > 0 ? perpendicular(mean) : [1, 0, 0];
  // the values are c ± h·d: the integral says what c is, and how the length is shared out (at least 5 % for each)
  const across = addScaled(mean, d, -dot(mean, d));
  const h = Math.sqrt(1 - dot(across, across));
  return [-1, 1].map((k) => {
    const value = normalize(addScaled(across, d, k * h));
    return { from: value, to: value, length: (length * (1 + (k * dot(mean, d)) / h)) / 2 };
  });
}

/** A stretch of a new wave that is given by formulas: its values at the ends and in the middle, where the middle comes (as a share of the length), and integral and length. */
export interface Stretch {
  first: Vec3;
  mid: Vec3;
  last: Vec3;
  share: number;
  integral: Vec3;
  length: number;
}

/**
 * How far an arc may be from what it stands for, at its ends and in its middle; anywhere else it is less than twice that. A wave that is made anew and then thinned is so off by less than 1e-3.
 */
const CLOSE = 2.5e-4;
/** The same in `fitted`, at the coarsest: 2⁶ times as much. The errors of its passes add up: at a join to 2 + 4 + … + 2⁶ times `CLOSE`, 0.0315, at worst. */
const COARSEST = 0.016;
/**
 * Two arcs next to each other, each that far off, are no further apart than this: a gap between arcs and no corner of the string. A later blow can widen it, where it leaves next to no energy
 * and the directions turn fast. Then it counts as a corner, and a cusp that falls right into it is missed.
 */
export const JOIN = 0.065;

/** Where |integral| is a smaller share of the length than this, a wave turns by more than 90°. */
const STRAIGHT = 0.9;

/** The arc that stands for a stretch, or null if it is too far from it and the stretch has to be cut in two. */
export function arcFor(s: Stretch): Arc | null {
  // still: the values say so exactly. The integral only has to confirm it: where a blow leaves next to no energy, it is the small difference of large numbers
  const still = norm(sub(s.mid, s.first)) < SAME && norm(sub(s.last, s.mid)) < SAME && norm(addScaled(s.integral, s.mid, -s.length)) < 1e-8 * s.length;
  if (still) return { from: s.mid, to: [...s.mid], length: s.length };
  const q = norm(s.integral) / s.length;
  if (dot(s.first, s.mid) < 0.9 || dot(s.mid, s.last) < 0.9 || q < STRAIGHT) return null;
  const a = arcWith(s.integral, s.length, sub(s.last, s.first));
  const h = angleBetween(a.from, a.to);
  const mid = h === 0 ? a.from : addScaled(scale(a.from, Math.sin((1 - s.share) * h) / Math.sin(h)), a.to, Math.sin(s.share * h) / Math.sin(h));
  return norm(sub(a.from, s.first)) < CLOSE && norm(sub(a.to, s.last)) < CLOSE && norm(sub(mid, s.mid)) < CLOSE ? a : null;
}

/** So many arcs become one at most. */
const GROUP = 12;
/** An arc turns by less than 0.2 rad, or it is left alone: the search for cusps is quick only if the arcs are short, and directions that lie so close together always have an arc. */
const small = (from: Vec3, to: Vec3): boolean => dot(from, to) > 0.98;

/** Neighbours that one arc can stand for become one, with the same integral and length. */
export const thinned = (arcs: readonly Arc[], close = CLOSE): Arc[] => inStep([arcs], close)[0]!;

/**
 * The same for waves that are cut at the same places: neighbours become one where one arc will do in each wave, so the waves stay cut at the same places. Then they are rounded off alike,
 * and their difference stays right where it is much smaller than what the rounding takes away.
 */
export function inStep(waves: readonly (readonly Arc[])[], close = CLOSE): Arc[][] {
  const out = waves.map((): Arc[] => []);
  const count = waves[0]!.length;
  for (let i = 0; i < count; ) {
    let best = waves.map((w) => w[i]!);
    const sums = best.map((a) => ({ integral: new Turn(a).over(0, a.length), length: a.length }));
    let n = 1;
    for (; n < GROUP && i + n < count; n++) {
      const longer = waves.map((w, k) => {
        const [first, next, sum] = [w[i]!, w[i + n]!, sums[k]!];
        if (!small(first.from, first.to) || !small(next.from, next.to) || !small(first.from, next.to)) return null;
        sum.integral = add(sum.integral, new Turn(next).over(0, next.length));
        sum.length += next.length;
        const one = arcWith(sum.integral, sum.length, sub(next.to, first.from));
        return standsFor(one, w.slice(i, i + n + 1), close) ? one : null;
      });
      if (longer.includes(null)) break;
      best = longer as Arc[];
    }
    best.forEach((a, k) => out[k]!.push(a));
    i += n;
  }
  return out;
}

/** Where both ends of an arc lie on the one arc, all of it does. And both sides of every join are looked at, so a corner stays one. */
function standsFor(one: Arc, arcs: readonly Arc[], close: number): boolean {
  const turn = new Turn(one);
  let x = 0;
  for (const a of arcs) {
    if (norm(sub(turn.value(x), a.from)) > close || norm(sub(turn.value(x + a.length), a.to)) > close) return false;
    x += a.length;
  }
  return true;
}

export function fitted(arcs: readonly Arc[], most: number): readonly Arc[] {
  for (let close = 2 * CLOSE; arcs.length > most && close <= COARSEST; close *= 2) arcs = thinned(arcs, close);
  return arcs;
}

/** Largest γ of a frame. 1 − v·value loses digits in the direction of v: lengths there are right to 4·γ²·EPS = 8e-9. */
const FASTEST = 3000;

export function boosted(w: Wave, v: Vec3): Wave {
  const g = gammaOf(v);
  if (!(g <= FASTEST)) throw new RangeError('this frame is too fast');
  const f = (g * g) / (g + 1);
  /** What the four-vector (length, integral) becomes. */
  const seen = (length: number, integral: Vec3): { length: number; integral: Vec3 } => {
    const along = dot(v, integral);
    return { length: g * (length - along), integral: addScaled(integral, v, f * along - g * length) };
  };
  const direction = (a: Vec3): Vec3 => normalize(seen(1, a).integral);
  const out: Arc[] = [];
  const piece = (a: Arc, depth: number): void => {
    const one = new Turn(a);
    const half = one.value(a.length / 2);
    const whole = seen(a.length, one.over(0, a.length));
    const first = seen(a.length / 2, one.over(0, a.length / 2));
    const arc = arcFor({ first: direction(a.from), mid: direction(half), last: direction(a.to), share: first.length / whole.length, ...whole });
    if (arc || depth === 0) {
      out.push(...(arc ? [arc] : arcsWith(whole.integral, whole.length, sub(direction(a.to), direction(a.from)))));
      return;
    }
    piece({ from: a.from, to: half, length: a.length / 2 }, depth - 1);
    piece({ from: half, to: a.to, length: a.length / 2 }, depth - 1);
  };
  for (const a of arcsOf(w)) piece(a, 24);
  return new Wave(thinned(out));
}

export function balanced(w: Wave): Wave {
  let b = w;
  // The first pass is exact but for rounding, which a fast frame blows up by γ²; the next ones take that away
  for (let i = 0; i < 4 && norm(b.mean) > 2 * EPS; i++) b = boosted(b, b.mean);
  return stretched(b, w.period);
}
