/**
 * Light around a black hole, G = c = M = 1 (docs/contracts/milestone4-physics.md). A path lies in a plane through the centre and obeys
 * u″ + u = 3u² with u = 1/r and the angle φ around the centre, inside the horizon too. Paths are followed backwards, from the eye.
 */
import { addScaled, cross, dot, norm, normalize, perpendicular, scale, type Vec3 } from '../core/vec3';
import { dopri5Step, type Deriv } from '../core/ode';
import { rainSpeed } from './schwarzschild';

export interface Sight {
  fate: 'sky' | 'hole';
  sky: Vec3 | null;
  E: number;
  L: Vec3;
  crossings: Vec3[];
}

export function restBeta(x: Vec3): Vec3 {
  const r = norm(x);
  if (!(r > 2)) throw new RangeError('nothing can be at rest at r ≤ 2');
  return scale(x, rainSpeed(r) / r);
}

const orbit: Deriv = (_t, s, d) => {
  d[0] = s[1]!;
  d[1] = s[0]! * (3 * s[0]! - 1);
};

/**
 * Energy of the light for the rain at u, for energy E at infinity, angular momentum h and ṙ = h·u′. From E = ε − V·p_r and ṙ = p_r − V·ε:
 * ε = (E + Vṙ)/(1 − V²) = (ṙ² + h²u²)/(E − Vṙ). Where the signs of E and ṙ differ the first form loses its digits (0/0 at the horizon), where they agree the second one does.
 */
function rainEnergy(E: number, h: number, u: number, rdot: number): number {
  const V = Math.sqrt(2 * u);
  return E * rdot < 0 ? (rdot * rdot + h * h * u * u) / (E - V * rdot) : (E + V * rdot) / (1 - V * V);
}

/**
 * The orbit with the time T the light needs. At the horizon dT/dφ grows without limit for light on its way out, and next to it only rounding would be left of
 * 1 − 2u. So T is split into the retarded time t − r* (light on its way out: E and ṙ of the same sign) or the advanced time t + r* (on its way in), whose slope
 * h/(E ± ṙ) is harmless there, and a function of r in closed form that carries the logarithm. Each step uses the split that suits its start.
 */
class Timed {
  private out = true;
  constructor(private readonly E: number, private readonly h: number) {}

  readonly slope: Deriv = (_t, s, d) => {
    const rdot = this.h * s[1]!;
    d[0] = s[1]!;
    d[1] = s[0]! * (3 * s[0]! - 1);
    d[2] = this.h / (this.out ? this.E + rdot : this.E - rdot);
  };

  choose(w: number): void {
    this.out = this.E * w >= 0;
  }

  /** What the closed part adds between the radii 1/u (nearer the eye) and 1/v. */
  closed(u: number, v: number): number {
    const c = this.out ? -1 : 1;
    return -c * (alongRadius(1 / u, c) - alongRadius(1 / v, c));
  }
}

/** One adaptive stretch of u″ = 3u² − u; the error counts relative to √(u² + u′²), so it is an error in angle even for nearly radial paths. */
class Path {
  readonly s: Float64Array;
  private readonly next: Float64Array;
  private readonly err: Float64Array;
  phi = 0;
  private h: number;

  constructor(u: number, w: number, private readonly tol: number, private readonly f: Deriv = orbit) {
    const n = f === orbit ? 2 : 3;
    this.s = new Float64Array(n);
    this.next = new Float64Array(n);
    this.err = new Float64Array(n);
    this.s[0] = u;
    this.s[1] = w;
    this.h = Math.min(0.1, (0.1 * (u + 0.1)) / Math.abs(w));
  }

  /** The state after `h` more, without moving. */
  peek(h: number): Float64Array {
    dopri5Step(this.f, 0, this.s, h, this.next, this.err);
    return this.next;
  }

  /** Next step, at most up to `limit`: its length, with the new state in `next`; `take` accepts it. */
  propose(limit: number): number {
    for (;;) {
      const h = Math.min(this.h, limit);
      dopri5Step(this.f, 0, this.s, h, this.next, this.err);
      let e = Math.hypot(this.err[0]!, this.err[1]!) / Math.hypot(this.s[0]!, this.s[1]!);
      if (this.s.length > 2) e = Math.max(e, Math.abs(this.err[2]!) / Math.max(Math.abs(this.next[2]!), 1));
      e /= this.tol * Math.max(h, 1e-3);
      const factor = Number.isFinite(e) ? 0.9 * Math.max(e, 1e-8) ** -0.2 : 0.2;
      // a step this short cannot get any better, whatever the estimate says
      if (e <= 1 || h < 1e-14) {
        this.h = h * Math.min(4, factor);
        return h;
      }
      this.h = h * Math.max(0.2, Math.min(0.9, factor));
    }
  }

  get proposed(): number {
    return this.next[0]!;
  }

  /** Does the proposed state lead inwards? */
  get inwards(): boolean {
    return this.next[1]! >= 0;
  }

  take(h: number): void {
    this.s.set(this.next);
    this.phi += h;
  }

  /** Length of the step (≤ h) after which u reaches `target`, by Newton with the slope of the path, kept inside the bracket. */
  stepTo(target: number, h: number): number {
    let lo = 0;
    let hi = h;
    const from = Math.sign(this.s[0]! - target);
    let x = (h * (target - this.s[0]!)) / (this.proposed - this.s[0]!);
    for (let i = 0; i < 60; i++) {
      const s = this.peek(x);
      const f = s[0]! - target;
      if (Math.sign(f) === from) lo = x;
      else hi = x;
      const step = x - f / s[1]!;
      const nextX = step > lo && step < hi ? step : 0.5 * (lo + hi);
      if (Math.abs(nextX - x) <= 1e-15 * h) return nextX;
      x = nextX;
    }
    return x;
  }
}

/** Beyond this many turns a path hugs the photon sphere so closely that rounding decides its fate. */
const MAX_ANGLE = 20 * Math.PI;
/** No path takes nearly as many steps. The limit is there so that none can run forever, whatever happens to it. */
const MAX_STEPS = 20_000;

export function traceSight(x: Vec3, n: Vec3, plane?: Vec3, tol = 1e-10): Sight {
  const r = norm(x);
  const out = scale(x, 1 / r);
  const V = rainSpeed(r);
  const nr = dot(n, out);
  const E = 1 + V * nr;
  const L = scale(cross(x, n), -1);
  const across = addScaled(n, out, -nr);
  const vt = norm(across);
  const vr = nr + V;
  const hole = (crossings: Vec3[] = []): Sight => ({ fate: 'hole', sky: null, E, L, crossings });
  if (!(E > 0)) return hole();
  if (vt < 1e-14) return vr > 0 ? { fate: 'sky', sky: out, E, L, crossings: [] } : hole();
  const side = scale(across, 1 / vt);
  const at = (phi: number): Vec3 => addScaled(scale(out, Math.cos(phi)), side, Math.sin(phi));

  // Angles at which the path's plane meets the plane asked for.
  let nextCross = Infinity;
  if (plane) {
    const a = dot(out, plane);
    const b = dot(side, plane);
    if (Math.hypot(a, b) > 1e-14 * norm(plane)) {
      nextCross = Math.atan2(-a, b);
      while (nextCross <= 1e-13) nextCross += Math.PI;
      while (nextCross > Math.PI + 1e-13) nextCross -= Math.PI;
    }
  }
  const crossings: Vec3[] = [];
  const path = new Path(1 / r, -vr / (r * vt), tol);
  let outside = r > 2;
  for (let i = 0; i < MAX_STEPS && path.phi < MAX_ANGLE; i++) {
    const h = path.propose(nextCross - path.phi);
    const u = path.proposed;
    if (u <= 0) {
      const phi = path.phi + path.stepTo(0, h);
      return { fate: 'sky', sky: at(phi), E, L, crossings };
    }
    // Inside, every way back leads outwards. One that leads inwards again has been outside for less than this step, or the error has eaten its energy: it belongs to
    // the hole, and would run into the centre with ever shorter steps.
    if (u >= 0.5 && (outside || path.inwards)) return hole(crossings);
    if (u < 0.5) outside = true;
    path.take(h);
    if (nextCross - path.phi <= 1e-14) {
      if (u < 0.5 && crossings.length < 4) crossings.push(scale(at(nextCross), 1 / u));
      nextCross += Math.PI;
    }
  }
  return hole(crossings);
}

// ---------------------------------------------------------------- where things are seen

/** Rays of the table and steps in the angle around the hole. */
const RAYS = 512;
const STEPS = 192;
const D_PSI = Math.PI / STEPS;
/** The table does not follow a path deeper than this u. */
const DEEP = 60;

export interface SeenMap {
  readonly r: number;
  /** Starting slope of each ray as q = −u′/u (cotangent of the angle to the outward direction for a straight line), increasing. */
  readonly q: Float64Array;
  /** u and u′ of ray k at angle j·D_PSI: entry j·RAYS + k. u falls with k at fixed j: below 0 past the sky, DEEP for a path that has fallen in. */
  readonly u: Float64Array;
  readonly w: Float64Array;
}

/** u″ = 3u² − u. Below 0, past the sky, the path goes on as a straight line: the full equation would swing it back up and spoil the order of the rays. */
const pull = (u: number): number => (u > 0 ? u * (3 * u - 1) : -u);

/** Follow a path over `angle` in RK4 steps short enough that u changes by at most 0.04·(u + 0.1) in each. */
function follow(u: number, w: number, angle: number): [number, number] {
  let left = angle;
  while (left > 0) {
    const h = Math.min(left, 0.03, (0.04 * (Math.abs(u) + 0.1)) / (Math.abs(w) + 1e-300));
    const a1 = pull(u);
    const u2 = u + 0.5 * h * w;
    const a2 = pull(u2);
    const u3 = u2 + 0.25 * h * h * a1;
    const a3 = pull(u3);
    const u4 = u + h * w + 0.5 * h * h * a2;
    const a4 = pull(u4);
    u += h * w + ((h * h) / 6) * (a1 + a2 + a3);
    w += (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
    left -= h;
    if (u > DEEP) return [DEEP, 0];
  }
  return [u, w];
}

export function seenMap(r: number): SeenMap {
  const V = rainSpeed(r);
  const u0 = 1 / r;
  const q = new Float64Array(RAYS);
  const u = new Float64Array(RAYS * (STEPS + 1));
  const w = new Float64Array(RAYS * (STEPS + 1));
  // Inside the horizon every way back leads outwards, with q ≥ √(V² − 1).
  const from = V > 1 ? Math.atan(Math.sqrt(V * V - 1)) : -0.5 * Math.PI;
  const span = 0.5 * Math.PI - from;
  for (let k = 0; k < RAYS; k++) {
    q[k] = V > 1 ? Math.tan(from + (span * k) / RAYS) : Math.tan(from + (span * (k + 0.5)) / RAYS);
    let s: [number, number] = [u0, -u0 * q[k]!];
    u[k] = s[0];
    w[k] = s[1];
    for (let j = 1; j <= STEPS; j++) {
      if (s[0] < DEEP) s = follow(s[0], s[1], D_PSI);
      u[j * RAYS + k] = s[0];
      w[j * RAYS + k] = s[1];
    }
  }
  return { r, q, u, w };
}

/** Direction of sight for the slope q: n = c·(outwards) + s·(sideways) with (c + V)/s = q. `inner`: the solution with E < 0, which exists inside the horizon. */
function directionOf(q: number, V: number, inner = false): [c: number, s: number] {
  const root = Math.sqrt(Math.max(0, 1 + q * q - V * V));
  const c = (-V + (inner ? -q : q) * root) / (1 + q * q);
  // s = (Vq ± root)/(1 + q²), each written without a difference of nearly equal numbers, so that nearly radial directions keep their digits
  const s = inner ? (V * V - 1) / (V * q + root) : q < 0 ? (1 - V * V) / (root - V * q) : (V * q + root) / (1 + q * q);
  return [c, Math.max(0, s)];
}

/** Slope q of the path that starts at radius m.r and passes radius 1/target at the angle psi. */
function slopeTo(m: SeenMap, target: number, psi: number): number {
  const u0 = 1 / m.r;
  if (psi < 1.5 * D_PSI) {
    // Close to the radial line the table is too coarse: shoot, starting from the straight line, with the secant method.
    let w0 = (target - u0 * Math.cos(psi)) / Math.sin(psi);
    let f0 = follow(u0, w0, psi)[0] - target;
    let w1 = w0 - f0 / Math.sin(psi);
    for (let i = 0; i < 40; i++) {
      const f1 = follow(u0, w1, psi)[0] - target;
      if (Math.abs(f1) < 1e-12 || f1 === f0) break;
      const w2 = w1 - (f1 * (w1 - w0)) / (f1 - f0);
      w0 = w1;
      f0 = f1;
      w1 = w2;
    }
    return -w1 / u0;
  }
  const j = Math.min(STEPS - 1, Math.floor(psi / D_PSI));
  const t = psi / D_PSI - j;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = (t3 - 2 * t2 + t) * D_PSI;
  const h01 = 3 * t2 - 2 * t3;
  const h11 = (t3 - t2) * D_PSI;
  const at = (k: number): number => {
    const a = j * RAYS + k;
    const b = a + RAYS;
    if (m.u[a]! >= 2 || m.u[b]! >= 2) return Math.max(m.u[a]!, m.u[b]!); // steep: only its order matters
    return h00 * m.u[a]! + h10 * m.w[a]! + h01 * m.u[b]! + h11 * m.w[b]!;
  };
  let lo = 0;
  let hi = RAYS - 1;
  if (at(lo) < target) return m.q[lo]!;
  if (at(hi) > target) return m.q[hi]!;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at(mid) >= target) lo = mid;
    else hi = mid;
  }
  // Inverse cubic through four rays (Lagrange), or a line where a neighbour is steep.
  const ks = [lo - 1, lo, hi, hi + 1].filter((k) => k >= 0 && k < RAYS && at(k) < 2);
  const us = ks.map(at);
  const xs = ks.map((k) => Math.atan(m.q[k]!));
  let sum = 0;
  for (let a = 0; a < ks.length; a++) {
    let l = 1;
    for (let b = 0; b < ks.length; b++) if (b !== a) l *= (target - us[b]!) / (us[a]! - us[b]!);
    sum += l * xs[a]!;
  }
  const loX = Math.atan(m.q[lo]!);
  const hiX = Math.atan(m.q[hi]!);
  return Math.tan(sum >= loX && sum <= hiX ? sum : loX + ((hiX - loX) * (at(lo) - target)) / (at(lo) - at(hi)));
}

/** As `slopeTo` without a table: halving over all slopes, with coarse paths. Good to about 1e-4 of the slope, as a start for the exact search. */
function roughSlope(r: number, target: number, psi: number, V: number): number {
  let lo = V > 1 ? Math.atan(Math.sqrt(V * V - 1)) : -0.5 * Math.PI;
  let hi = 0.5 * Math.PI;
  for (let i = 0; i < 18; i++) {
    const mid = 0.5 * (lo + hi);
    if (follow(1 / r, -Math.tan(mid) / r, psi)[0] >= target) lo = mid;
    else hi = mid;
  }
  return Math.tan(0.5 * (lo + hi));
}

/** Plane of eye, point and centre: unit vectors outwards at the eye and sideways towards p, and the angle between x and p. */
function planeOf(x: Vec3, p: Vec3): { out: Vec3; side: Vec3; psi: number; rp: number } {
  const out = normalize(x);
  const rp = norm(p);
  const along = dot(p, out);
  const across = addScaled(p, out, -along);
  const a = norm(across);
  return { out, side: a > 1e-12 * rp ? scale(across, 1 / a) : perpendicular(out), psi: Math.atan2(a, along), rp };
}

const visible = (r: number, rp: number): boolean => (r > 2 ? rp > 2 : rp > r);

export function seenDirection(m: SeenMap, x: Vec3, p: Vec3): Vec3 | null {
  const { out, side, psi, rp } = planeOf(x, p);
  if (!visible(m.r, rp)) return null;
  if (psi < 1e-9) return scale(out, rp > m.r ? 1 : -1);
  const [c, s] = directionOf(slopeTo(m, 1 / rp, psi), rainSpeed(m.r));
  return addScaled(scale(out, c), side, s);
}

export interface SeenLight {
  /** Direction of sight in the rain's frame. */
  n: Vec3;
  /** Time T between leaving p and reaching the eye. */
  delay: number;
  /** Momentum of this light at p in the rain's frame there, for energy 1 in the rain's frame at the eye. */
  sent: Vec3;
}

/**
 * As `seenDirection`, followed exactly instead of read from the table, with the time the light takes. Two answers for a point inside the
 * horizon seen from further in: light sent outwards and light sent inwards both end up at the eye, sent at different times. None where no path is found.
 * The table gives the first guess. For a few points per place of the eye it is quicker to go without (null).
 */
export function seenLight(m: SeenMap | null, x: Vec3, p: Vec3): SeenLight[] {
  const { out, side, psi, rp } = planeOf(x, p);
  const r = m?.r ?? norm(x);
  if (!visible(r, rp)) return [];
  const V = rainSpeed(r);
  const target = 1 / rp;
  const branches = r < 2 && rp < 2 ? [false, true] : [false];
  if (psi < 1e-9) {
    return branches.map((inner) => {
      const c = inner || rp < r ? -1 : 1;
      // H = |k| + k·V is the same at both ends, with k = ∓|k|·(outwards)
      const Vp = rainSpeed(rp);
      const energy = rp === r ? 1 : (1 + c * V) / (1 + c * Vp);
      return { n: scale(out, c), delay: radialDelay(r, rp, c), sent: scale(out, -c * energy) };
    });
  }
  const u0 = 1 / r;
  /** The state at the angle psi for the slope q, and the time on the way there. Ordinary paths take 20 to 200 steps. */
  const reach = (q: number, timed?: Timed): Float64Array => {
    const path = new Path(u0, -u0 * q, 1e-10, timed?.slope);
    let closed = 0;
    for (let i = 0; i < 5000 && path.phi < psi * (1 - 1e-15); i++) {
      timed?.choose(path.s[1]!);
      const h = path.propose(psi - path.phi);
      if (!(path.proposed > 0) || path.proposed > DEEP) return path.peek(h);
      if (timed) closed += timed.closed(path.s[0]!, path.proposed);
      path.take(h);
    }
    if (timed) path.s[2]! += closed;
    return path.s;
  };
  // Inside the horizon only slopes from √(V² − 1) on are light at all. If even that one passes p further out, no light gets from there to here.
  if (V > 1 && reach(Math.sqrt(V * V - 1))[0]! < target) return [];
  const q0 = solveSlope((q) => reach(q)[0]! - target, m ? slopeTo(m, target, psi) : roughSlope(r, target, psi, V), V);
  if (q0 === null) return [];
  return branches.map((inner) => {
    const [c, s] = directionOf(q0, V, inner);
    const h = r * s;
    const E = 1 + V * c;
    const end = reach(q0, new Timed(E, h));
    // At p: p_r = ṙ + V·ε with ṙ = h·u′, and sideways against the way back.
    const u = end[0]!;
    const radial = h * end[1]! + Math.sqrt(2 * u) * rainEnergy(E, h, u, h * end[1]!);
    const outP = addScaled(scale(out, Math.cos(psi)), side, Math.sin(psi));
    const sideP = addScaled(scale(side, Math.cos(psi)), out, -Math.sin(psi));
    return { n: addScaled(scale(out, c), side, s), delay: end[2]!, sent: addScaled(scale(outP, radial), sideP, -h * u) };
  });
}

/** The search aims for a miss of HIT (in u). From deep inside, where u starts large, the paths themselves are not that exact: there it takes the best it can get, up to NEAR_HIT. */
const HIT = 1e-11;
const NEAR_HIT = 1e-8;

/** Zero of `miss`, which falls with the slope q. The secant from a good guess; where that fails (paths that almost fall in), a bracket over all slopes that can be. */
function solveSlope(miss: (q: number) => number, guess: number, V: number): number | null {
  let [q0, f0] = [guess, miss(guess)];
  let best: number | null = null;
  let least = NEAR_HIT;
  const note = (q: number, f: number): boolean => {
    const better = Math.abs(f) < least;
    if (better) [best, least] = [q, Math.abs(f)];
    return better;
  };
  note(q0, f0);
  let q1 = q0 * (1 + 1e-6) + 1e-6;
  let worse = 0;
  for (let i = 0; i < 12 && least > HIT && worse < 2; i++) {
    const f1 = miss(q1);
    const had = best !== null;
    if (!note(q1, f1) && had) worse++;
    const next = f1 === f0 ? q1 : q1 - (f1 * (q1 - q0)) / (f1 - f0);
    [q0, f0] = [q1, f1];
    q1 = next;
  }
  if (best !== null) return best;
  let lo = V > 1 ? Math.atan(Math.sqrt(V * V - 1)) : -0.5 * Math.PI;
  let hi = 0.5 * Math.PI;
  for (let i = 0; i < 60 && least > HIT; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid === lo || mid === hi) break;
    const q = Math.tan(mid);
    const f = miss(q);
    note(q, f);
    if (f > 0) lo = mid;
    else hi = mid;
  }
  return best;
}

/** Time T of light along the radius, up to a constant: ∫ dr/(1 ± √(2/r)) in closed form, with s = √r. c > 0: light on its way in, c < 0: on its way out. */
function alongRadius(r: number, c: number): number {
  const s = Math.sqrt(r);
  return c > 0 ? r - 2 * Math.SQRT2 * s + 4 * Math.log(s + Math.SQRT2) : r + 2 * Math.SQRT2 * s + 4 * Math.log(Math.abs(s - Math.SQRT2));
}

/** T for light along the radius from rp to r, seen in direction ±outwards: dr/dT = ∓1 − √(2/r). */
const radialDelay = (r: number, rp: number, c: number): number => Math.abs(alongRadius(rp, c) - alongRadius(r, c));
