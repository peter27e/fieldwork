/**
 * One free relativistic string, open or closed, with c = 1 and tension 1 (docs/contracts/milestone6-physics.md). Called `Strand` because `String` is taken.
 *
 * X(t, σ) = at + ½·[L(σ + t) − R(σ − t)] with L = ∫l and R = ∫r solves the wave equation. l and r have length 1, so Ẋ = ½(l + r) and X′ = ½(l − r) are at right angles and Ẋ² + X′² = 1:
 * then it is also a solution for a relativistic string, and every piece dσ carries the energy dσ. An open string is a closed one of twice the length that lies on itself: r(u) = l(−u).
 */
import { gaussLegendre } from '../core/quadrature';
import { bottom } from '../core/roots';
import { add, addScaled, cross, distance, dot, norm, normalize, scale, sub, type Vec3 } from '../core/vec3';
import { JOIN, mirrored, type Wave } from './wave';

export interface Strand {
  readonly open: boolean;
  readonly left: Wave;
  readonly right: Wave;
  readonly at: Vec3;
}

export function closedStrand(left: Wave, right: Wave, at: Vec3 = [0, 0, 0]): Strand {
  if (!(Math.abs(left.period - right.period) <= 1e-9 * left.period)) throw new RangeError('both waves need the same period');
  if (!(distance(left.mean, right.mean) <= 1e-9)) throw new RangeError('both waves need the same mean, or the string does not close');
  return { open: false, left, right, at: [...at] };
}

export const openStrand = (left: Wave, at: Vec3 = [0, 0, 0]): Strand => ({ open: true, left, right: mirrored(left), at: [...at] });

/** Both shorter by this factor than what the waves hold: an open string is counted twice there. */
const share = (s: Strand): number => (s.open ? 0.5 : 1);

export const lengthOf = (s: Strand): number => s.left.period * share(s);
export const driftOf = (s: Strand): Vec3 => [...s.left.mean];
export const periodOf = (s: Strand): number => s.left.period / 2;

const L: Vec3 = [0, 0, 0];
const R: Vec3 = [0, 0, 0];

export function position(s: Strand, t: number, sigma: number, out: Vec3 = [0, 0, 0]): Vec3 {
  s.left.integral(sigma + t, L);
  s.right.integral(sigma - t, R);
  for (let k = 0; k < 3; k++) out[k] = s.at[k]! + 0.5 * (L[k]! - R[k]!);
  return out;
}

export function velocity(s: Strand, t: number, sigma: number, out: Vec3 = [0, 0, 0]): Vec3 {
  return scale(add(s.left.value(sigma + t, L), s.right.value(sigma - t, R), out), 0.5, out);
}

export function tangent(s: Strand, t: number, sigma: number, out: Vec3 = [0, 0, 0]): Vec3 {
  return scale(sub(s.left.value(sigma + t, L), s.right.value(sigma - t, R), out), 0.5, out);
}

export const centre = (s: Strand, t: number): Vec3 => addScaled(addScaled(s.at, sub(s.left.middle, s.right.middle), 0.5), s.left.mean, t);

/** The mixed terms ∫(R × l − L × r) add up to the ends of L × R, which are parallel: they cancel. */
export const angularMomentum = (s: Strand): Vec3 => addScaled(cross(s.at, scale(s.left.mean, lengthOf(s))), sub(s.left.area, s.right.area), 0.25 * share(s));

/** Places σ in [0, period], in order, between which neither wave has a join. */
function joinsOf({ left, right }: Strand, t: number): number[] {
  const P = left.period;
  const wrap = (x: number): number => x - P * Math.floor(x / P);
  const joins = [0, P];
  for (let i = 0; i < left.count; i++) joins.push(wrap(left.start(i) - t));
  for (let i = 0; i < right.count; i++) joins.push(wrap(right.start(i) + t));
  return joins.sort((a, b) => a - b);
}

export function measured(s: Strand, t: number): { momentum: Vec3; angular: Vec3 } {
  const joins = joinsOf(s, t);
  const { nodes, weights } = gaussLegendre(8);
  let momentum: Vec3 = [0, 0, 0];
  let angular: Vec3 = [0, 0, 0];
  for (let i = 1; i < joins.length; i++) {
    const half = (joins[i]! - joins[i - 1]!) / 2;
    if (half <= 0) continue;
    const mid = (joins[i]! + joins[i - 1]!) / 2;
    for (let k = 0; k < 8; k++) {
      const sigma = mid + half * nodes[k]!;
      const v = velocity(s, t, sigma);
      momentum = addScaled(momentum, v, half * weights[k]!);
      angular = addScaled(angular, cross(position(s, t, sigma), v), half * weights[k]!);
    }
  }
  return { momentum: scale(momentum, share(s)), angular: scale(angular, share(s)) };
}

// ---------------------------------------------------------------- cusps

export interface Cusp {
  t: number;
  sigma: number;
  at: Vec3;
  dir: Vec3;
}

/** Below this a direction counts as lying on a great circle: rounding of a product of unit vectors, with room. */
const ON = 1e-12;

interface Piece {
  /** Ends, with small gaps to the neighbours closed. */
  a: Vec3;
  b: Vec3;
  /** Normal of its great circle, length 1; zero if it does not turn. */
  n: Vec3;
  mid: Vec3;
  /** Half its angle. */
  half: number;
  start: number;
  length: number;
  /** The arc itself, with its gaps: first value, normal, angle. */
  from: Vec3;
  normal: Vec3;
  turn: number;
}

function pieces(w: Wave): Piece[] {
  const arcs = Array.from({ length: w.count }, (_, i) => w.arc(i));
  const join = (p: Vec3, q: Vec3, own: Vec3): Vec3 => (distance(p, q) < JOIN ? normalize(add(p, q)) : own);
  return arcs.map((arc, i) => {
    const a = join(arcs[(i + arcs.length - 1) % arcs.length]!.to, arc.from, arc.from);
    const b = join(arc.to, arcs[(i + 1) % arcs.length]!.from, arc.to);
    const n = cross(a, b);
    const s = norm(n);
    const normal = cross(arc.from, arc.to);
    const own = norm(normal);
    return {
      a, b, n: s > ON ? scale(n, 1 / s) : [0, 0, 0], mid: normalize(add(a, b)), half: Math.atan2(s, dot(a, b)) / 2, start: w.start(i), length: arc.length,
      from: arc.from, normal: own > ON ? scale(normal, 1 / own) : [0, 0, 0], turn: Math.atan2(own, dot(arc.from, arc.to)),
    };
  });
}

/** Which side of the great circle with the normal n; on it counts as the positive side, everywhere the same. */
const side = (n: Vec3, x: Vec3): number => {
  const d = dot(n, x);
  return Math.abs(d) < ON ? 0 : d;
};

/** The direction in which two arcs cross, or null. Whether they do is decided with closed gaps, so that no crossing slips through one; where they do, with the arcs themselves. */
function crossing(p: Piece, q: Piece): Vec3 | null {
  const [a, b] = [side(p.n, q.a), side(p.n, q.b)];
  const [c, d] = [side(q.n, p.a), side(q.n, p.b)];
  if (a < 0 === b < 0 || c < 0 === d < 0) return null;
  // where q passes the great circle of p, and p that of q: the same end of the line in which the two planes meet?
  const x = addScaled(scale(q.a, Math.abs(b)), q.b, Math.abs(a));
  const y = addScaled(scale(p.a, Math.abs(d)), p.b, Math.abs(c));
  if (!(dot(x, y) > 0)) return null;
  const line = cross(p.normal, q.normal);
  return norm(line) > ON ? scale(normalize(line), Math.sign(dot(line, x))) : normalize(x);
}

/** Where the arc p has the direction x, or its nearest end. */
function placeOn(p: Piece, x: Vec3): number {
  const f = p.turn < ON ? 0.5 : Math.atan2(dot(cross(p.from, x), p.normal), dot(p.from, x)) / p.turn;
  return p.start + p.length * Math.min(1, Math.max(0, f));
}

/** A direction that both arcs hold while they run along each other or one of them stands still, or null. */
function shared(p: Piece, q: Piece): Vec3 | null {
  const holds = (r: Piece, x: Vec3): boolean => (r.half < ON ? distance(r.a, x) < 1e-9 : Math.abs(dot(r.n, x)) < 1e-9 && dot(r.mid, x) > Math.cos(r.half) - 1e-12);
  if (p.half < ON) return holds(q, p.a) ? p.a : null;
  if (q.half < ON) return holds(p, q.a) ? q.a : null;
  if (norm(cross(p.n, q.n)) > 1e-9) return null;
  // the same great circle: the ends that lie on the other arc bound what they have in common
  const common = [q.a, q.b].filter((x) => holds(p, x)).concat([p.a, p.b].filter((x) => holds(q, x)));
  const far = common.find((x) => distance(x, common[0]!) > 1e-9);
  return far ? normalize(add(common[0]!, far)) : null;
}

export function cusps(s: Strand): { flashes: Cusp[]; lasting: boolean } {
  const P = s.left.period;
  const [A, B] = [pieces(s.left), pieces(s.right)];
  const n = A.length;
  const flashes: Cusp[] = [];
  let lasting = false;
  const wrap = (x: number): number => x - P * Math.floor(x / P);
  for (let i = 0; i < n; i++) {
    const p = A[i]!;
    for (let j = 0; j < B.length; j++) {
      const q = B[j]!;
      // too far apart on the sphere to meet
      if (dot(p.mid, q.mid) < Math.cos(Math.min(Math.PI, p.half + q.half + 1e-6))) continue;
      // Of an open string the right wave is the left one backwards. An arc meets itself at the ends of the string, all the time, and a neighbour where they are joined: there, and as both are shorter than half a circle, nowhere else.
      // Where the wave jumps from one to the next they are two arcs like any others
      const own = s.open ? (n - 1 - j - i + 2 * n) % n : -1;
      const near = own === 0 || (own === 1 && distance(p.b, q.b) < ON) || (own === n - 1 && distance(p.a, q.a) < ON);
      const x = near ? null : crossing(p, q);
      if (!x) {
        if (lasting || (near && p.half >= ON && own !== 0)) continue;
        const both = shared(p, q);
        if (!both) continue;
        const [v, u] = [placeOn(p, both), placeOn(q, both)];
        const off = wrap(v + u);
        lasting = !s.open || p.half < ON || Math.min(off, P - off) > 1e-6 * P;
        continue;
      }
      const [v, u] = [placeOn(p, x), placeOn(q, x)];
      // (t, σ) and (t + P/2, σ + P/2) are the same event of two periods
      const k = -Math.floor((v - u) / P);
      const t = (v - u + k * P) / 2;
      const sigma = wrap((v + u + k * P) / 2);
      if (s.open && sigma > P / 2) continue; // the same one, seen on the other layer
      flashes.push({ t, sigma, at: position(s, t, sigma), dir: s.left.value(sigma + t) });
    }
  }
  flashes.sort((a, b) => a.t - b.t);
  return { flashes, lasting };
}

export function nextAt(s: Strand, c: Cusp, t: number): Cusp {
  const T = periodOf(s);
  let k = Math.ceil((t - c.t) / T);
  if (c.t + k * T < t) k++;
  const time = c.t + k * T;
  const whole = s.left.period;
  let sigma = c.sigma + k * T;
  sigma -= whole * Math.floor(sigma / whole);
  if (s.open && sigma > T) sigma = whole - sigma;
  return { t: time, sigma, at: position(s, time, sigma), dir: [...c.dir] };
}

// ---------------------------------------------------------------- the nearest spot

/**
 * The lowest value of f along the string, for an f that changes by at most 1 per length: so does any distance, because |X′| ≤ 1. Between two places it is therefore never lower than their mean
 * less half of what lies between them, and only where that could be the lowest it is searched, one smooth piece at a time: f may have corners, and be constant where the string lies on one spot.
 */
function lowest(s: Strand, t: number, f: (sigma: number) => number): { x: number; y: number } {
  const L = lengthOf(s);
  const at = joinsOf(s, t).filter((x) => x <= L);
  for (let i = 1; i <= 256; i++) at.push((i * L) / 256);
  at.sort((a, b) => a - b);
  const y = at.map(f);
  let best = { x: 0, y: Infinity };
  y.forEach((v, i) => {
    if (v < best.y) best = { x: at[i]!, y: v };
  });
  for (let i = 1; i < at.length; i++) {
    if ((y[i - 1]! + y[i]! - (at[i]! - at[i - 1]!)) / 2 >= best.y) continue;
    const turn = bottom(f, at[i - 1]!, at[i]!);
    if (turn.y < best.y) best = turn;
  }
  return best;
}

export function nearest(s: Strand, t: number, p: Vec3): { sigma: number; distance: number } {
  const x: Vec3 = [0, 0, 0];
  const best = lowest(s, t, (sigma) => distance(position(s, t, sigma, x), p));
  return { sigma: best.x, distance: best.y };
}

export function nearestToRay(s: Strand, t: number, origin: Vec3, dir: Vec3): { sigma: number; distance: number; along: number } {
  const x: Vec3 = [0, 0, 0];
  const y: Vec3 = [0, 0, 0];
  const along = (sigma: number): number => Math.max(0, dot(sub(position(s, t, sigma, x), origin, y), dir));
  const off = (sigma: number): number => {
    const a = along(sigma);
    return norm(addScaled(y, dir, -a, y));
  };
  const best = lowest(s, t, off);
  return { sigma: best.x, distance: best.y, along: along(best.x) };
}
