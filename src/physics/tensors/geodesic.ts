/**
 * Straightest paths and arrows carried along paths on a `Surface`. They are moved in space, with ẍ = II(ẋ, ẋ)·n and ȧ = II(ẋ, a)·n (II: second fundamental form), which is the
 * geodesic equation and parallel transport without coordinates. Contract: docs/contracts/milestone5-physics.md.
 */
import { add, addScaled, cross, dot, norm, normalize, perpendicular, scale, sub, type Vec3 } from '../core/vec3';
import { adaptiveCells } from '../core/quadrature';
import { components, type Jet, type Surface } from './surface';

export interface Walker {
  b: Vec3;
  /** Velocity in space, tangent to the surface. */
  v: Vec3;
  /** Carried arrow, tangent. */
  a: Vec3 | null;
}

/** II(p, q) of two tangent vectors. */
export function bend(j: Jet, p: Vec3, q: Vec3): number {
  const [p1, p2] = components(j, p);
  const [q1, q2] = components(j, q);
  return j.h[0] * p1 * q1 + j.h[1] * (p1 * q2 + p2 * q1) + j.h[2] * p2 * q2;
}

const flat = (j: Jet, v: Vec3): Vec3 => addScaled(v, j.n, -dot(v, j.n));

/** One step of RK4 along a straightest path, in place (dt may be negative). Nothing is renormalised, so |v|, |a| and the angle between them show the error. */
export function walk(s: Surface, w: Walker, dt: number): void {
  interface Rate { b: Vec3; v: Vec3; a: Vec3 | null }
  const rate = (b: Vec3, v: Vec3, a: Vec3 | null): Rate => {
    const j = s.jet(b);
    return { b: s.pull(j, v), v: scale(j.n, bend(j, v, v)), a: a && scale(j.n, bend(j, v, a)) };
  };
  const { b, v, a } = w;
  const on = (k: Rate, h: number): Rate => rate(s.onBase(addScaled(b, k.b, h)), addScaled(v, k.v, h), a && addScaled(a, k.a!, h));
  const k1 = rate(b, v, a);
  const k2 = on(k1, dt / 2);
  const k3 = on(k2, dt / 2);
  const k4 = on(k3, dt);
  const sum = (x: Vec3, p: Vec3, q: Vec3, r: Vec3, t: Vec3): Vec3 => [0, 1, 2].map((i) => x[i]! + (dt / 6) * (p[i]! + 2 * q[i]! + 2 * r[i]! + t[i]!)) as Vec3;
  w.b = s.onBase(sum(b, k1.b, k2.b, k3.b, k4.b));
  const j = s.jet(w.b);
  w.v = flat(j, sum(v, k1.v, k2.v, k3.v, k4.v));
  w.a = a && flat(j, sum(a, k1.a!, k2.a!, k3.a!, k4.a!));
}

/** A step dt along a straightest path, in as many parts as the ground needs there (`Surface.parts`). It depends only on where the step begins, so the same start gives the same path. */
export function stride(s: Surface, w: Walker, dt: number): void {
  const n = s.parts(w.b, norm(w.v) * Math.abs(dt));
  for (let i = 0; i < n; i++) walk(s, w, dt / n);
}

/** The tangent vector v turned by an angle, anticlockwise seen from the side of n. */
export const turn = (j: Jet, v: Vec3, angle: number): Vec3 => addScaled(scale(v, Math.cos(angle)), cross(j.n, v), Math.sin(angle));

/** Signed angle in (−π, π] from a to c, anticlockwise seen from the side of n. */
export const angleFrom = (j: Jet, a: Vec3, c: Vec3): number => Math.atan2(dot(j.n, cross(a, c)), dot(flat(j, a), flat(j, c)));

/** Carry the arrow a along the curves `between` successive base points, in steps no longer than `step` on the base, shorter near narrow hills. Returns the arrow at each of them. */
export function carry(s: Surface, path: readonly Vec3[], a: Vec3, step = 0.02): Vec3[] {
  const out: Vec3[] = [[...a]];
  let now: Vec3 = [...a];
  for (let i = 0; i + 1 < path.length; i++) {
    const [p, q] = [path[i]!, path[i + 1]!];
    const length = norm(s.between(p, q, 0).db);
    const n = Math.max(1, Math.ceil(length / step), s.parts(p, length));
    const h = 1 / n;
    // ȧ = II(ẋ, a)·n is linear in a
    const at = (t: number): ((x: Vec3) => Vec3) => {
      const { b, db } = s.between(p, q, t);
      const j = s.jet(b);
      const v = s.push(j, db);
      return (x) => scale(j.n, bend(j, v, x));
    };
    let f0 = at(0);
    for (let k = 0; k < n; k++) {
      const f1 = at((k + 0.5) * h);
      const f2 = at((k + 1) * h);
      const k1 = f0(now);
      const k2 = f1(addScaled(now, k1, h / 2));
      const k3 = f1(addScaled(now, k2, h / 2));
      const k4 = f2(addScaled(now, k3, h));
      now = [0, 1, 2].map((c) => now[c]! + (h / 6) * (k1[c]! + 2 * k2[c]! + 2 * k3[c]! + k4[c]!)) as Vec3;
      f0 = f2;
    }
    out.push(flat(s.jet(q), now));
    now = out.at(-1)!;
  }
  return out;
}

/** Error allowed in each cell of ∬K dA: a loop has up to a few thousand cells, and the sum is shown against a limit of 1e-5. */
const CELL_TOL = 1e-9;

/**
 * ∬K dA inside the closed loop through the points, anticlockwise positive, each part counted as often as the loop goes round it. The area is cut into triangles that
 * reach from a middle point to the pieces of the loop. null for a loop that goes round the torus.
 */
export function enclosedCurvature(s: Surface, loop: readonly Vec3[]): number | null {
  if (loop.length < 3) return 0;
  const { shape } = s;
  // first cells in which no hill can hide; they are divided where the ground bends more sharply
  const cell = 2 * s.finest();
  const density = (b: Vec3): number => {
    const j = s.jet(b);
    return j.K * Math.sqrt(j.g[0] * j.g[2] - j.g[1] * j.g[1]);
  };
  const cells = (length: number): number => Math.max(1, Math.ceil(length / cell));
  let sum = 0;
  if (shape.kind === 'sphere') {
    const { R } = shape;
    const c = middle(loop, R);
    /** From the middle c outwards to b: distance as an angle and the direction there. */
    const out = (b: Vec3): { sin: number; angle: number; e: Vec3 } => {
      const e = scale(b, 1 / R);
      const sin = norm(cross(c, e));
      return { sin, angle: Math.atan2(sin, dot(c, e)), e };
    };
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length]!;
      const length = norm(s.between(p, q, 0).db);
      if (length === 0) return;
      sum += adaptiveCells((t) => {
        const { b, db } = s.between(p, q, t);
        const { sin, angle, e } = out(b);
        if (sin < 1e-9) return () => 0;
        // the point at the angle x·angle, area element R²·sin(x·angle)·angle·dx·dφ
        const dphi = dot(c, cross(e, db)) / R / (sin * sin);
        const m = scale(addScaled(e, c, -dot(c, e)), 1 / sin);
        return (x) => {
          const a = x * angle;
          return dphi * angle * Math.sin(a) * R * R * density(scale(add(scale(c, Math.cos(a)), scale(m, Math.sin(a))), R));
        };
      }, cells(length), cells(R * Math.max(out(p).angle, out(q).angle)), CELL_TOL);
    });
    return sum;
  }
  // plane, saddle and the unrolled torus: straight lines in u, v
  const at = shape.kind === 'torus' ? s.unrolled(loop) : loop.map((b) => s.coords(b));
  if (!at) return null;
  const c = at.reduce((m, [u, v]) => [m[0]! + u / at.length, m[1]! + v / at.length], [0, 0]);
  const size = (du: number, dv: number): number => (shape.kind === 'torus' ? Math.hypot((shape.R + shape.r) * du, shape.r * dv) : Math.hypot(du, dv));
  at.forEach(([u0, v0], i) => {
    const [u1, v1] = at[(i + 1) % at.length]!;
    const [du, dv] = [u1 - u0, v1 - v0];
    const length = size(du, dv);
    if (length === 0) return;
    sum += adaptiveCells((t) => {
      const [x, y] = [u0 + du * t - c[0]!, v0 + dv * t - c[1]!];
      return (r) => {
        const [u, v] = [c[0]! + r * x, c[1]! + r * y];
        const area = shape.kind === 'torus' ? shape.r * (shape.R + shape.r * Math.cos(v)) : 1;
        return r * (x * dv - y * du) * area * density(s.fromCoords(u, v));
      };
    }, cells(length), cells(Math.max(size(u0 - c[0]!, v0 - c[1]!), size(u1 - c[0]!, v1 - c[1]!))), CELL_TOL);
  });
  return sum;
}

/** Unit vector to the middle of a loop on the sphere: of its points, or for a loop around a great circle the side it goes round anticlockwise. */
function middle(loop: readonly Vec3[], R: number): Vec3 {
  const sum: Vec3 = [0, 0, 0];
  const around: Vec3 = [0, 0, 0];
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length]!;
    // weighted by the length of the piece, so that uneven points do not pull it aside
    addScaled(sum, add(p, q), norm(sub(q, p)), sum);
    add(around, cross(p, q), around);
  });
  if (norm(sum) > 1e-6 * R * R) return normalize(sum);
  return norm(around) > 0 ? normalize(around) : perpendicular(normalize(loop[0]!));
}
