/**
 * A curved surface: hills and dents on a plane, a saddle, a sphere or a torus. X(b) = b + f(b)·N(b) with b on the bare base shape, N its unit normal and f a sum of
 * Gaussian hills. All derivatives are formulas. Contract: docs/contracts/milestone5-physics.md.
 */
import { add, addScaled, cross, dot, norm, normalize, perpendicular, scale, sub, type Vec3 } from '../core/vec3';
import { adaptiveCells } from '../core/quadrature';

export type Shape =
  | { kind: 'plane'; half: number }
  | { kind: 'saddle'; half: number; a: number }
  | { kind: 'sphere'; R: number }
  | { kind: 'torus'; R: number; r: number };

export interface Hill {
  /** Base point. */
  at: Vec3;
  height: number;
  width: number;
}

type Three = [number, number, number];

/** The surface to second order at one point. Index 1, 2: along the orthonormal base tangents t1, t2, with t1 × t2 = N. */
export interface Jet {
  b: Vec3;
  X: Vec3;
  /** Unit normal, on the side of N. */
  n: Vec3;
  t1: Vec3;
  t2: Vec3;
  X1: Vec3;
  X2: Vec3;
  /** First fundamental form: X₁·X₁, X₁·X₂, X₂·X₂. */
  g: Three;
  /** Second fundamental form: n·X₁₁, n·X₁₂, n·X₂₂. */
  h: Three;
  /** Gaussian curvature. */
  K: number;
}

export interface Metric {
  /** g_uu, g_uv, g_vv. */
  g: Three;
  /** Γᵘ_uu, Γᵘ_uv, Γᵘ_vv, Γᵛ_uu, Γᵛ_uv, Γᵛ_vv. */
  gamma: [number, number, number, number, number, number];
  K: number;
}

/** The bare base at a point: normal, tangents, and how the normal turns. */
interface Frame {
  N: Vec3;
  t1: Vec3;
  t2: Vec3;
  /** b₁₁·N and b₂₂·N; b₁₂·N = 0 in this frame. */
  k1: number;
  k2: number;
  /** Covariant derivative of that form: the components 112, 121, 211; all others are 0 on these shapes. */
  c: number;
}

interface Full extends Jet {
  X11: Vec3;
  X12: Vec3;
  X22: Vec3;
}

const Y: Vec3 = [0, 1, 0];
/** Beyond d² = FAR·width² a hill is lower than e^(−40) ≈ 4·10⁻¹⁸ of its height, less than the rounding of a coordinate, and is left out. */
const FAR = 80;

export class Surface {
  readonly hills: readonly Hill[];
  /** Radius of a ball around the origin that holds the whole surface. */
  private readonly reach: number;
  /** Upper bound for the slope of f. */
  private readonly slope: number;
  /** For each hill the length over which the ground bends there, with everything that stands on the same spot. */
  private readonly bends: readonly number[];

  constructor(readonly shape: Shape, hills: readonly Hill[] = []) {
    this.hills = hills.map((h) => ({ at: [...h.at] as Vec3, height: h.height, width: h.width }));
    const up = this.hills.reduce((s, h) => s + Math.abs(h.height), 0);
    const s = shape;
    const size = s.kind === 'sphere' ? s.R : s.kind === 'torus' ? s.R + s.r : Math.SQRT2 * s.half + (s.kind === 'saddle' ? (s.half * s.half) / (2 * Math.abs(s.a)) : 0);
    this.reach = 1.001 * (size + up);
    const steep = s.kind === 'saddle' ? (Math.SQRT2 * s.half) / Math.abs(s.a) : 0;
    // a hill is steepest at the distance of its width: height/width·e^(−1/2)
    this.slope = steep + this.hills.reduce((q, h) => q + (Math.abs(h.height) / h.width) * Math.exp(-0.5), 0);
    const round = s.kind === 'sphere' ? s.R : s.kind === 'torus' ? s.r : Infinity;
    this.bends = this.hills.map((h) => {
      const here = this.hills.filter((x) => norm(sub(x.at, h.at)) < 2 * (x.width + h.width));
      const depth = here.reduce((q, x) => q + Math.max(0, -x.height), 0);
      // a dent in a round base lies nearer to its middle, where everything is narrower
      const width = h.width * Math.max(0.1, 1 - depth / round);
      // and a steep hill bends within less than its width
      return width / Math.sqrt(1 + (here.reduce((q, x) => q + (Math.abs(x.height) * h.width) / x.width, 0) / width) ** 2);
    });
  }

  // ------------------------------------------------------------------ the base shape
  /** Unit normal of the base. */
  normal(b: Vec3): Vec3 {
    const s = this.shape;
    if (s.kind === 'sphere') return normalize(b);
    if (s.kind === 'torus') {
      const d = Math.hypot(b[0], b[2]);
      return normalize([b[0] - (s.R * b[0]) / d, b[1], b[2] - (s.R * b[2]) / d]);
    }
    return [...Y];
  }

  private frame(b: Vec3): Frame {
    const s = this.shape;
    const N = this.normal(b);
    if (s.kind === 'sphere') {
      const t1 = perpendicular(N);
      return { N, t1, t2: cross(N, t1), k1: -1 / s.R, k2: -1 / s.R, c: 0 };
    }
    if (s.kind === 'torus') {
      const rho = Math.hypot(b[0], b[2]);
      const t1: Vec3 = [b[2] / rho, 0, -b[0] / rho];
      const cos = N[0] * (b[0] / rho) + N[2] * (b[2] / rho);
      return { N, t1, t2: cross(N, t1), k1: -cos / rho, k2: -1 / s.r, c: (s.R * N[1]) / (s.r * rho * rho) };
    }
    return { N, t1: [1, 0, 0], t2: [0, 0, -1], k1: 0, k2: 0, c: 0 };
  }

  /** The base point closest to p. */
  onBase(p: Vec3): Vec3 {
    const s = this.shape;
    if (s.kind === 'sphere') {
      const l = norm(p);
      return l > 0 ? scale(p, s.R / l) : [0, s.R, 0];
    }
    if (s.kind === 'torus') {
      const d = Math.hypot(p[0], p[2]);
      const middle: Vec3 = d > 0 ? [(s.R * p[0]) / d, 0, (s.R * p[2]) / d] : [s.R, 0, 0];
      const out = sub(p, middle);
      const l = norm(out);
      return l > 0 ? addScaled(middle, out, s.r / l) : [middle[0] * (1 + s.r / s.R), 0, middle[2] * (1 + s.r / s.R)];
    }
    return [p[0], 0, p[2]];
  }

  /** False beyond the edge of a plane or saddle. */
  inside(b: Vec3): boolean {
    const s = this.shape;
    return s.kind === 'sphere' || s.kind === 'torus' || (Math.abs(b[0]) <= s.half && Math.abs(b[2]) <= s.half);
  }

  // ------------------------------------------------------------------ the surface
  /** Height f above the base. */
  height(b: Vec3): number {
    const s = this.shape;
    let f = s.kind === 'saddle' ? (b[0] * b[0] - b[2] * b[2]) / (2 * s.a) : 0;
    for (const { at, height, width } of this.hills) {
      const [x, y, z] = [b[0] - at[0], b[1] - at[1], b[2] - at[2]];
      const q = (x * x + y * y + z * z) / (width * width);
      if (q < FAR) f += height * Math.exp(-0.5 * q);
    }
    return f;
  }

  point(b: Vec3): Vec3 {
    return addScaled(b, this.normal(b), this.height(b));
  }

  jet(b: Vec3): Jet {
    return this.full(b, this.frame(b));
  }

  private full(b: Vec3, { N, t1, t2, k1, k2, c }: Frame): Full {
    const s = this.shape;
    // f, its slopes along t1, t2 and N, and its second derivatives in space along t1, t2
    let [f, f1, f2, fN, f11, f12, f22] = [0, 0, 0, 0, 0, 0, 0];
    if (s.kind === 'saddle') {
      f = (b[0] * b[0] - b[2] * b[2]) / (2 * s.a);
      f1 = b[0] / s.a;
      f2 = b[2] / s.a;
      f11 = 1 / s.a;
      f22 = -1 / s.a;
    }
    for (const { at, height, width } of this.hills) {
      const [x, y, z] = [b[0] - at[0], b[1] - at[1], b[2] - at[2]];
      const w = 1 / (width * width);
      const q = (x * x + y * y + z * z) * w;
      if (q >= FAR) continue;
      const F = height * Math.exp(-0.5 * q);
      const d1 = -w * (x * t1[0] + y * t1[1] + z * t1[2]);
      const d2 = -w * (x * t2[0] + y * t2[1] + z * t2[2]);
      f += F;
      f1 += F * d1;
      f2 += F * d2;
      fN -= F * w * (x * N[0] + y * N[1] + z * N[2]);
      f11 += F * (d1 * d1 - w);
      f12 += F * d1 * d2;
      f22 += F * (d2 * d2 - w);
    }
    // along the base itself: the path bends towards N by k
    f11 += k1 * fN;
    f22 += k2 * fN;
    // X_i = t_i + f_i·N + f·N_i with N_i = −k_i·t_i, and once more; the base's own derivatives are b_ii = k_i·N
    const a1 = 1 - f * k1;
    const a2 = 1 - f * k2;
    const mix = (p: number, q: number, r: number): Vec3 => [p * t1[0] + q * t2[0] + r * N[0], p * t1[1] + q * t2[1] + r * N[1], p * t1[2] + q * t2[2] + r * N[2]];
    const X1 = mix(a1, 0, f1);
    const X2 = mix(0, a2, f2);
    const X11 = mix(-2 * f1 * k1, -f * c, k1 + f11 - f * k1 * k1);
    const X12 = mix(-f2 * k1 - f * c, -f1 * k2, f12);
    const X22 = mix(0, -2 * f2 * k2, k2 + f22 - f * k2 * k2);
    const n = normalize(mix(-f1 * a2, -f2 * a1, a1 * a2));
    const g: Three = [dot(X1, X1), dot(X1, X2), dot(X2, X2)];
    const h: Three = [dot(n, X11), dot(n, X12), dot(n, X22)];
    const K = (h[0] * h[2] - h[1] * h[1]) / (g[0] * g[2] - g[1] * g[1]);
    return { b: [...b], X: addScaled(b, N, f), n, t1, t2, X1, X2, X11, X12, X22, g, h, K };
  }

  /** dX of a tangent vector of the base. */
  push(j: Jet, db: Vec3): Vec3 {
    return addScaled(scale(j.X1, dot(db, j.t1)), j.X2, dot(db, j.t2));
  }

  /** The tangent vector of the base that `push` sends to v; a part of v along the normal is left out. */
  pull(j: Jet, v: Vec3): Vec3 {
    const [p, q] = components(j, v);
    return addScaled(scale(j.t1, p), j.t2, q);
  }

  // ------------------------------------------------------------------ curves on the base
  /** Shortest curve on the bare base from a to c, at t ∈ [0, 1], and its derivative by t. */
  between(a: Vec3, c: Vec3, t: number): { b: Vec3; db: Vec3 } {
    const s = this.shape;
    if (s.kind === 'sphere') {
      const [p, q] = [normalize(a), normalize(c)];
      const angle = Math.atan2(norm(cross(p, q)), dot(p, q));
      if (angle < 1e-12) return { b: scale(p, s.R), db: scale(sub(q, p), s.R) };
      // the direction at p towards q; any one if they are opposite
      let m = addScaled(q, p, -dot(p, q));
      m = norm(m) > 1e-12 ? normalize(m) : perpendicular(p);
      const [cos, sin] = [Math.cos(angle * t), Math.sin(angle * t)];
      return { b: scale(add(scale(p, cos), scale(m, sin)), s.R), db: scale(sub(scale(m, cos), scale(p, sin)), s.R * angle) };
    }
    if (s.kind === 'torus') {
      const [u0, v0] = this.coords(a);
      const [du, dv] = this.stepUV(a, c);
      const [bu, bv] = this.tangents(u0 + du * t, v0 + dv * t);
      return { b: this.fromCoords(u0 + du * t, v0 + dv * t), db: addScaled(scale(bu, du), bv, dv) };
    }
    const db = sub(c, a);
    return { b: addScaled(a, db, t), db };
  }

  /** Change of the coordinates of a torus from a to c, each the short way round. */
  private stepUV(a: Vec3, c: Vec3): [number, number] {
    const [u0, v0] = this.coords(a);
    const [u1, v1] = this.coords(c);
    return [wrap(u1 - u0), wrap(v1 - v0)];
  }

  // ------------------------------------------------------------------ coordinates
  coords(b: Vec3): [number, number] {
    const s = this.shape;
    if (s.kind === 'sphere') return [Math.atan2(-b[2], b[0]), Math.atan2(b[1], Math.hypot(b[0], b[2]))];
    if (s.kind === 'torus') return [Math.atan2(-b[2], b[0]), Math.atan2(b[1], Math.hypot(b[0], b[2]) - s.R)];
    return [b[0], -b[2]];
  }

  fromCoords(u: number, v: number): Vec3 {
    const s = this.shape;
    if (s.kind === 'plane' || s.kind === 'saddle') return [u, 0, -v];
    const rho = s.kind === 'sphere' ? s.R * Math.cos(v) : s.R + s.r * Math.cos(v);
    return [rho * Math.cos(u), (s.kind === 'sphere' ? s.R : s.r) * Math.sin(v), -rho * Math.sin(u)];
  }

  /** ∂b/∂u and ∂b/∂v. */
  tangents(u: number, v: number): [Vec3, Vec3] {
    const s = this.shape;
    if (s.kind === 'plane' || s.kind === 'saddle') return [[1, 0, 0], [0, 0, -1]];
    const rho = s.kind === 'sphere' ? s.R * Math.cos(v) : s.R + s.r * Math.cos(v);
    const r = s.kind === 'sphere' ? s.R : s.r;
    return [[-rho * Math.sin(u), 0, -rho * Math.cos(u)], [-r * Math.sin(v) * Math.cos(u), r * Math.cos(v), r * Math.sin(v) * Math.sin(u)]];
  }

  metric(u: number, v: number): Metric {
    const s = this.shape;
    const b = this.fromCoords(u, v);
    const frame = this.frame(b);
    const flat = s.kind === 'plane' || s.kind === 'saddle';
    if (!flat) {
      frame.t1 = [-Math.sin(u), 0, -Math.cos(u)];
      frame.t2 = cross(frame.N, frame.t1);
    }
    const j = this.full(b, frame);
    // coordinate steps along t1 and t2, and the Christoffel symbols of the bare base in u, v
    const rho = flat ? 1 : s.kind === 'sphere' ? s.R * Math.cos(v) : s.R + s.r * Math.cos(v);
    const r = flat ? 1 : s.kind === 'sphere' ? s.R : s.r;
    const drho = flat ? 0 : -r * Math.sin(v);
    const E = rho * rho * j.g[0];
    const F = rho * r * j.g[1];
    const G = r * r * j.g[2];
    const det = E * G - F * F;
    const raise = (X: Vec3, size: number): [number, number] => {
      const p = dot(j.X1, X) * rho * size;
      const q = dot(j.X2, X) * r * size;
      return [(G * p - F * q) / det, (E * q - F * p) / det];
    };
    const [uu, uv, vv] = [raise(j.X11, rho * rho), raise(j.X12, rho * r), raise(j.X22, r * r)];
    return { g: [E, F, G], gamma: [uu[0], uv[0] + drho / rho, vv[0], uu[1] - (rho * drho) / (r * r), uv[1], vv[1]], K: j.K };
  }

  // ------------------------------------------------------------------ rays
  /** Height of p above the surface along the normal of the base; below it negative. */
  private above(p: Vec3): number {
    const s = this.shape;
    const b = this.onBase(p);
    const d = s.kind === 'sphere' ? norm(p) - s.R : s.kind === 'torus' ? Math.hypot(Math.hypot(p[0], p[2]) - s.R, p[1]) - s.r : p[1];
    return d - this.height(b);
  }

  /** First point of the surface on a ray (`dir` a unit vector), within `max`. */
  hit(origin: Vec3, dir: Vec3, max = Infinity): { b: Vec3; distance: number } | null {
    // only the part inside the ball around everything counts
    const near = -dot(origin, dir);
    const h2 = this.reach ** 2 - (dot(origin, origin) - near * near);
    if (h2 <= 0) return null;
    let t = Math.max(0, near - Math.sqrt(h2));
    const end = Math.min(max, near + Math.sqrt(h2));
    const at = (x: number): Vec3 => addScaled(origin, dir, x);
    // `above` cannot fall faster than this along the ray; below the bare base of a closed shape it can, there the smallest step has to do
    const steep = Math.hypot(1, this.slope);
    const least = this.reach / 2000;
    let value = this.above(at(t));
    while (t < end) {
      const next = Math.min(end, t + Math.max(least, Math.abs(value) / steep));
      const then = this.above(at(next));
      if (value > 0 !== then > 0) {
        let [lo, hi] = [t, next];
        for (let i = 0; i < 60 && hi - lo > 1e-14 * this.reach; i++) {
          const mid = 0.5 * (lo + hi);
          if (this.above(at(mid)) > 0 === value > 0) lo = mid;
          else hi = mid;
        }
        const b = this.onBase(at(hi));
        if (this.inside(b)) return { b, distance: hi };
      }
      t = next;
      value = then;
    }
    return null;
  }

  // ------------------------------------------------------------------ the whole surface
  /** ∬K dA over the whole surface. */
  totalCurvature(): number {
    const s = this.shape;
    // first cells in which no hill can hide; they are divided where the ground bends more sharply
    const count = (length: number): number => Math.max(2, Math.ceil(length / (2 * this.finest())));
    const at = (b: Vec3, weight: number): number => {
      const j = this.jet(b);
      return weight * j.K * Math.sqrt(j.g[0] * j.g[2] - j.g[1] * j.g[1]);
    };
    const tol = 1e-10; // for each of up to some thousand cells
    if (s.kind === 'sphere') {
      // the six sides of a cube blown up into the sphere: no poles, where coordinates would bunch up
      const n = count((Math.PI / 2) * s.R);
      let sum = 0;
      for (let k = 0; k < 3; k++) for (const side of [-1, 1]) {
        sum += adaptiveCells((x) => (y) => {
          const p: Vec3 = [0, 0, 0];
          [p[k], p[(k + 1) % 3], p[(k + 2) % 3]] = [side, 2 * x - 1, 2 * y - 1];
          const l = norm(p);
          return at(scale(p, s.R / l), (4 * s.R * s.R) / l ** 3);
        }, n, n, tol);
      }
      return sum;
    }
    if (s.kind === 'torus') {
      const turn = 2 * Math.PI;
      return adaptiveCells((x) => (y) => at(this.fromCoords(turn * x, turn * y), turn * turn * s.r * (s.R + s.r * Math.cos(turn * y))), count(turn * (s.R + s.r)), count(turn * s.r), tol);
    }
    const n = count(2 * s.half);
    return adaptiveCells((x) => (z) => at([s.half * (2 * x - 1), 0, s.half * (2 * z - 1)], 4 * s.half * s.half), n, n, tol);
  }

  /** Length over which the surface changes: the narrowest hill, or the base shape. */
  finest(): number {
    const s = this.shape;
    const base = s.kind === 'sphere' ? s.R : s.kind === 'torus' ? s.r : s.kind === 'saddle' ? Math.abs(s.a) : s.half;
    return Math.min(base, ...this.hills.map((h) => h.width));
  }

  /**
   * How many equal parts a step of this length from b has to be cut into. RK4 in steps of h over ground that bends within ℓ is off by about 0.005·(h/ℓ)⁵ for each hill it
   * crosses (measured: 2·10⁻⁶ for h = 0.01, ℓ = 0.05); h ≤ ℓ/9 keeps that below 10⁻⁷. Only near hills: the bare shapes bend within 0.85 or more.
   */
  parts(b: Vec3, length: number): number {
    let n = 1;
    this.hills.forEach((h, i) => {
      const need = Math.ceil((9 * length) / this.bends[i]!);
      if (need > n && norm(sub(h.at, b)) < 4 * h.width + length) n = need;
    });
    return n;
  }

  /** Coordinates of a closed loop on the unrolled torus, or null if it does not close there. */
  unrolled(loop: readonly Vec3[]): [number, number][] | null {
    const first = this.coords(loop[0]!);
    const out: [number, number][] = [first];
    let [u, v] = first;
    for (let i = 0; i < loop.length; i++) {
      const [du, dv] = this.stepUV(loop[i]!, loop[(i + 1) % loop.length]!);
      u += du;
      v += dv;
      if (i < loop.length - 1) out.push([u, v]);
    }
    return Math.hypot(u - first[0], v - first[1]) < 1e-6 ? out : null;
  }
}

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Components of the tangent part of v along X₁ and X₂. */
export function components(j: Jet, v: Vec3): [number, number] {
  const p = dot(v, j.X1);
  const q = dot(v, j.X2);
  const [E, F, G] = j.g;
  const det = E * G - F * F;
  return [(G * p - F * q) / det, (E * q - F * p) / det];
}

/** The same metric in coordinates u′, v′ with (u, v)ᵀ = J·(u′, v′)ᵀ, J = [a, b, c, d] row by row: g′ = Jᵀ·g·J, Γ′ = J⁻¹·Γ·(J, J). K stays. */
export function changeCoords(m: Metric, J: readonly [number, number, number, number]): Metric {
  const [a, b, c, d] = J;
  const pair = ([x, y, z]: readonly number[], p: number, q: number, r: number, s: number): number => x! * p * r + y! * (p * s + q * r) + z! * q * s;
  const both = (t: readonly number[]): Three => [pair(t, a, c, a, c), pair(t, a, c, b, d), pair(t, b, d, b, d)];
  const [U, V] = [both(m.gamma.slice(0, 3)), both(m.gamma.slice(3))];
  const det = a * d - b * c;
  const up = U.map((x, i) => (d * x - b * V[i]!) / det);
  const down = U.map((x, i) => (a * V[i]! - c * x) / det);
  return { g: both(m.g), gamma: [...up, ...down] as Metric['gamma'], K: m.K };
}
