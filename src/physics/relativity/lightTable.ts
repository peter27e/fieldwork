/**
 * All ways of light from one place around a black hole in a table, G = c = M = 1 (docs/contracts/milestone4-physics.md). For an eye at radius r a path depends only on the
 * angle ψ between the outward direction and the start of the way back. The columns are values of ψ, evenly spaced in s = ln(d/(D − d)): d is the distance to the edge of the
 * shadow, D the width of that side of it. The rows are angles φ around the hole, π/32 apart, with u = 1/r and w = du/dφ of the path there. Between columns a cubic is laid
 * through four of them; from a row to an angle in between leads one step of RK4.
 *
 * Layout for the GPU (float32, vec4):
 *   bend[4j …] = bend of the columns j − 1, j, j + 1, j + 2 (sky side only), so one load is enough for the cubic;
 *   nodes[4·((side·columns + j)·ROWS + i) …] = u and w of column j, u and w of column j + 1, in row i; two loads for the cubic. Side 0: sky, side 1: hole.
 */
import { addScaled, cross, dot, norm, scale, type Vec3 } from '../core/vec3';

export const ROWS = 128;
export const ROW = Math.PI / 32;
/**
 * s runs from S_MIN to S_MAX: from 1e-9·D next to the edge to 5e-5·D next to the radial direction. So close to the edge because ψ hardly changes with the direction for an eye
 * far inside: at r = 0.3 light that misses the edge by a hundred-thousandth of b does so by 2e-9 in ψ.
 */
export const S_MIN = Math.log(1e-9);
export const S_MAX = Math.log(2e4);
/** A path on its way in is not followed beyond this u: whatever ring is asked for lies outside. */
const CAUGHT = 1;
const MAX_ANGLE = 20 * Math.PI;
/** Terms of the Taylor series. */
const ORDER = 12;

/** cot ψ_c·(−1/r): the slope du/dφ with which light on the edge of the shadow starts. */
export const edgeSlope = (u: number): number => (1 - 3 * u) * Math.sqrt((1 + 6 * u) / 27);

/** u″ = 3·strength·u² − u; beyond the sky (u < 0) a straight line. */
const pull = (u: number, s3: number): number => (u > 0 ? u * (s3 * u - 1) : -u);

export class LightTable {
  readonly bend: Float32Array;
  readonly nodes: Float32Array;
  r = 0;
  strength = 1;
  /** ψ_c and its slope. */
  edge = 0;
  slope = 0;
  /** Where the path being followed is, and its Taylor series there. */
  private readonly c = new Float64Array(ORDER + 1);
  private u = 0;
  private w = 0;

  constructor(readonly columns = 320) {
    this.bend = new Float32Array(4 * columns);
    this.nodes = new Float32Array(4 * 2 * columns * ROWS);
  }

  set(r: number, strength = 1): boolean {
    if (r === this.r && strength === this.strength) return false;
    if (!(r > 0)) throw new RangeError('the eye has to be at r > 0');
    this.r = r;
    this.strength = strength;
    const u0 = 1 / r;
    this.slope = edgeSlope(u0);
    this.edge = Math.atan2(u0, -this.slope);
    const n = this.columns;
    const bend = new Float64Array(n);
    for (let side = 0; side < 2; side++) for (let j = 0; j < n; j++) {
      const b = this.follow(side, j, u0);
      if (side === 0) bend[j] = b;
    }
    for (let j = 0; j < n; j++) for (let k = 0; k < 4; k++) this.bend[4 * j + k] = bend[Math.min(n - 1, Math.max(0, j - 1 + k))]!;
    return true;
  }

  /** Taylor coefficients of u around the present place, from u″ = s3·u² − u: c[k+2] = (s3·Σ c[i]·c[k−i] − c[k])/((k + 1)(k + 2)). */
  private expand(s3: number): void {
    const { c } = this;
    c[0] = this.u;
    c[1] = this.w;
    for (let k = 0; k <= ORDER - 2; k++) {
      let sum = 0;
      for (let i = 0; 2 * i < k; i++) sum += c[i]! * c[k - i]!;
      sum *= 2;
      if (k % 2 === 0) sum += c[k / 2]! * c[k / 2]!;
      c[k + 2] = (s3 * sum - c[k]!) / ((k + 1) * (k + 2));
    }
  }

  private advance(h: number): void {
    const { c } = this;
    let u = c[ORDER]!;
    let w = 0;
    for (let k = ORDER - 1; k >= 0; k--) {
      w = w * h + u;
      u = u * h + c[k]!;
    }
    this.u = u;
    this.w = w;
  }

  /** One column: writes its rows and returns the bend (sky side). */
  private follow(side: number, j: number, u0: number): number {
    const D = side === 0 ? this.edge : Math.PI - this.edge;
    const s = S_MIN + ((S_MAX - S_MIN) * j) / (this.columns - 1);
    const d = D / (1 + Math.exp(-s));
    /** Distance to the radial direction. */
    const e = D / (1 + Math.exp(s));
    const s3 = 3 * this.strength;
    this.u = u0;
    this.w = (side === 0 ? -u0 : u0) / Math.tan(e);
    // 1/b² = w² + u² − 2u³ from the distance to the edge: exact also where the sum is a small difference of large numbers
    const off = ((side === 0 ? -1 : 1) * u0 * Math.sin(d)) / (Math.sin(e) * Math.sin(this.edge));
    const K = 1 / 27 + off * (this.w + this.slope);
    const inside = this.strength === 1 && u0 > 0.5 && K > 0;
    let phi = 0;
    for (let row = 0; row < ROWS || (side === 0 && phi < MAX_ANGLE); row++) {
      this.write(side, j, row);
      const next = (row + 1) * ROW;
      while (phi < next) {
        const { u, w } = this;
        // The series converges up to the singularity u → ∞, about 2(u + ∛(w²/2))/|w| away; at 0.2 of that the first term left out is 0.2¹³ = 1e-9 of the first.
        const far = (0.4 * (u + Math.cbrt(0.5 * w * w))) / Math.abs(w);
        const last = !(far < next - phi);
        const h = last ? next - phi : far;
        this.expand(s3);
        this.advance(h);
        if (this.u <= 0) {
          let part = (h * u) / (u - this.u);
          for (let k = 0; k < 6; k++) {
            this.advance(part);
            part -= this.u / this.w;
          }
          this.leave(side, j, row + 1, phi + part, this.w);
          return phi + part - e;
        }
        if (inside && this.u > 0.5 && this.w < 0) this.w = -Math.sqrt(Math.max(0, K + this.u * this.u * (2 * this.u - 1)));
        phi = last ? next : phi + h;
        if (this.w > 0 && this.u > CAUGHT) {
          this.u = CAUGHT;
          this.w = 0;
          for (let i = row + 1; i < ROWS; i++) this.write(side, j, i);
          return 0;
        }
      }
    }
    return phi - e;
  }

  /** Past the sky a straight line. Only its first rows are ever read: by columns close by, whose light arrives from a little further on. */
  private leave(side: number, j: number, row: number, end: number, slope: number): void {
    for (let i = row; i < Math.min(ROWS, row + 10); i++) {
      this.u = slope * Math.sin(i * ROW - end);
      this.w = slope * Math.cos(i * ROW - end);
      this.write(side, j, i);
    }
  }

  private write(side: number, j: number, row: number): void {
    if (row >= ROWS) return;
    const { u, w } = this;
    const at = 4 * ((side * this.columns + j) * ROWS + row);
    this.nodes[at] = u;
    this.nodes[at + 1] = w;
    if (j > 0) this.nodes.set([u, w], at - 4 * ROWS + 2);
    if (j === this.columns - 1) this.nodes.set([u, w], at + 2);
  }
}

/** Weights of the cubic through the points −1, 0, 1, 2 at t in [0, 1]. */
const weights = (t: number): [number, number, number, number] => [
  (-t * (t - 1) * (t - 2)) / 6, ((t + 1) * (t - 1) * (t - 2)) / 2, (-(t + 1) * t * (t - 2)) / 2, ((t + 1) * t * (t - 1)) / 6,
];

/** Where a line of sight enters the table. */
export interface Aim {
  seen: boolean;
  E: number;
  side: Vec3;
  /** The start of the way back, outwards and across. */
  vr: number;
  vt: number;
  psi: number;
  /** Distances in ψ: to the edge of the shadow, and to the radial direction. */
  d: number;
  e: number;
}

export function aim(t: LightTable, out: Vec3, n: Vec3): Aim {
  const { r } = t;
  const V = Math.sqrt(2 / r);
  const nr = dot(n, out);
  const E = 1 + V * nr;
  const vt = Math.max(norm(cross(n, out)), 1e-12);
  const vr = nr + V;
  const h = r * vt;
  const wide = h * h >= 27 * E * E;
  const seen = E > 0 && (wide ? r >= 3 : vr >= 0);
  const psi = Math.atan2(vt, vr);
  let away = t.edge - psi;
  // where ψ hardly changes with the direction (an eye far inside), the distance to the edge follows better from E² − h²/27
  if (r < 2.5 && Math.abs(away) < 0.5) {
    away = Math.asin(((E - h / Math.sqrt(27)) * (E + h / Math.sqrt(27)) * Math.sin(t.edge)) / (Math.hypot(vr, vt) * (vr - r * t.slope * vt)));
  }
  return {
    seen, E, side: scale(addScaled(n, out, -nr), 1 / vt), vr, vt, psi,
    d: Math.max(seen ? away : -away, 1e-9 * (seen ? t.edge : Math.PI - t.edge)),
    e: Math.max(seen ? psi : Math.atan2(vt, -vr), 1e-9),
  };
}

/** The angle φ the light arrives from, and u = 1/r where the path meets the angles `meet` + k·π (k < 4) on its way. */
export function read(t: LightTable, a: Aim, meet?: number): { phi: number; hits: { angle: number; u: number }[] } {
  const { seen, d, e, vr, vt } = a;
  const { columns } = t;
  const D = seen ? t.edge : Math.PI - t.edge;
  const x = Math.min(columns - 1.01, Math.max(0, ((Math.log(d / e) - S_MIN) / (S_MAX - S_MIN)) * (columns - 1)));
  const j = Math.floor(x);
  const c = weights(x - j);
  let phi = a.psi;
  if (seen) {
    let bend = 0;
    for (let k = 0; k < 4; k++) bend += c[k]! * t.bend[4 * j + k]!;
    phi += bend * Math.min(1, (e / D) * Math.exp(S_MAX));
  }
  const hits: { angle: number; u: number }[] = [];
  // light with E ≤ 0 has never been outside
  if (meet === undefined || a.E <= 0) return { phi, hits };
  for (let k = 0, angle = meet; k < 4; k++, angle += Math.PI) {
    const row = Math.floor(angle / ROW);
    if (row >= ROWS || (seen && angle >= phi)) break;
    let u = 1 / t.r;
    let w = (-u * vr) / vt;
    if (row > 0) {
      u = w = 0;
      for (let q = 0; q < 4; q++) {
        const col = Math.min(columns - 1, Math.max(0, j - 1 + q));
        const o = 4 * (((seen ? 0 : 1) * columns + col) * ROWS + row);
        u += c[q]! * t.nodes[o]!;
        w += c[q]! * t.nodes[o + 1]!;
      }
    }
    if (!seen && w >= 0 && u > 0.4) break;
    const s = angle - row * ROW;
    const s3 = 3 * t.strength;
    const a1 = pull(u, s3);
    const a2 = pull(u + 0.5 * s * w, s3);
    const a3 = pull(u + 0.5 * s * w + 0.25 * s * s * a1, s3);
    hits.push({ angle, u: u + s * w + ((s * s) / 6) * (a1 + a2 + a3) });
  }
  return { phi, hits };
}

/** The first angle, in (0, π], at which a path in the plane of `out` and `side` meets the plane through the centre with this normal. */
export function meeting(out: Vec3, side: Vec3, normal: Vec3): number {
  const angle = Math.atan2(-dot(out, normal), dot(side, normal));
  return angle <= 0 ? angle + Math.PI : angle;
}

/** What the shader does with the table (src/gpu/lightTable.ts), in float64. */
export function lookUp(t: LightTable, out: Vec3, n: Vec3, ring?: { normal: Vec3; inner: number; outer: number }): { seen: boolean; sky: Vec3; crossings: Vec3[] } {
  const a = aim(t, out, n);
  const { phi, hits } = read(t, a, ring && meeting(out, a.side, ring.normal));
  const at = (angle: number): Vec3 => addScaled(scale(out, Math.cos(angle)), a.side, Math.sin(angle));
  const on = ring ? hits.filter(({ u }) => u >= 1 / ring.outer && u <= 1 / ring.inner) : [];
  return { seen: a.seen, sky: at(phi), crossings: on.map(({ angle, u }) => scale(at(angle), 1 / u)) };
}
