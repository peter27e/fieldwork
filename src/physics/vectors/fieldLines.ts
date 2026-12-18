import { dopri5Step, type Deriv } from '../core/ode';
import { cross, norm, perpendicular, type Vec3 } from '../core/vec3';
import { electricField, magneticField } from './fields';
import { mu0, type Constants, type FieldSources } from './types';

export interface FieldLineOptions {
  field: 'E' | 'B';
  direction: 1 | -1;
  maxLength: number;
  tol: number;
  /** Half-size of the axis-aligned cube centred on the origin. */
  bounds: number;
  maxPoints?: number;
}
export type LineEnd = 'sink' | 'source' | 'bounds' | 'length' | 'closed' | 'null';
export interface FieldLine {
  points: Float64Array;
  count: number;
  end: LineEnd;
}

const DEFAULT_MAX_POINTS = 20000;
/** 'null' when |F| ≤ NULL_REL · Σ|Fᵢ| (the sum of the magnitudes of the individual contributions). */
const NULL_REL = 1e-6;
/** A step is at most this fraction of the distance to the nearest source (not below its radius) … */
const SOURCE_STEP_FRACTION = 0.2;
/** … and at most this fraction of `bounds`, so lines far from every source are still drawn smoothly. */
const BOUNDS_STEP_FRACTION = 1 / 8;

/**
 * Traces dx/ds = ±F/|F| with adaptive Dormand–Prince 5(4): per-step max-norm position error ≤ tol
 * (local error of the embedded solution, 5th-order accurate result kept), step also limited to
 * 0.2× the distance to the nearest source so curved lines stay well resolved. Terminal steps
 * (bounds, absorbing ball, maxLength) are shortened by root-finding so the line ends on the boundary.
 * A line that starts outside the bounds cube is just its start point, ending 'bounds'.
 */
export function traceFieldLine(
  src: FieldSources,
  k: Constants,
  start: Vec3,
  opts: FieldLineOptions,
): FieldLine {
  const maxPoints = Math.max(2, opts.maxPoints ?? DEFAULT_MAX_POINTS);
  let cap = Math.min(maxPoints, 256);
  let pts = new Float64Array(3 * cap);
  let count = 0;
  const push = (x: number, y: number, z: number): void => {
    if (count === cap) {
      cap = Math.min(maxPoints, cap * 2);
      const n = new Float64Array(3 * cap);
      n.set(pts);
      pts = n;
    }
    pts[3 * count] = x;
    pts[3 * count + 1] = y;
    pts[3 * count + 2] = z;
    count++;
  };
  const finish = (end: LineEnd): FieldLine => ({ points: pts, count, end });

  const isE = opts.field === 'E';
  const dir = opts.direction;
  const pv: Vec3 = [0, 0, 0];
  const Fv: Vec3 = [0, 0, 0];

  const field = (y: Float64Array): number => {
    pv[0] = y[0];
    pv[1] = y[1];
    pv[2] = y[2];
    if (isE) electricField(src, k, pv, Fv);
    else magneticField(src, k, pv, Fv);
    return norm(Fv);
  };
  const f: Deriv = (_t, y, d) => {
    const m = field(y);
    const s = m > 0 ? dir / m : 0;
    d[0] = Fv[0] * s;
    d[1] = Fv[1] * s;
    d[2] = Fv[2] * s;
  };

  /** Magnitude scale of the individual contributions at y, for the null test. */
  const fieldScale = (y: Float64Array): number => {
    let s = 0;
    if (isE) {
      s = norm(src.uniformE);
      for (const c of src.charges) {
        const r = Math.max(Math.hypot(y[0] - c.pos[0], y[1] - c.pos[1], y[2] - c.pos[2]), c.radius);
        s += Math.abs(c.q) / (4 * Math.PI * k.eps0 * r * r);
      }
    } else {
      s = norm(src.uniformB);
      const m0 = mu0(k);
      for (const w of src.wires) {
        const dx = y[0] - w.point[0];
        const dy = y[1] - w.point[1];
        const dz = y[2] - w.point[2];
        const al = dx * w.dir[0] + dy * w.dir[1] + dz * w.dir[2];
        const rho = Math.max(Math.hypot(dx - al * w.dir[0], dy - al * w.dir[1], dz - al * w.dir[2]), w.radius);
        s += (m0 * Math.abs(w.current)) / (2 * Math.PI * rho);
      }
    }
    return s;
  };
  /** Largest allowed step: SOURCE_STEP_FRACTION × distance to the nearest source, ≤ BOUNDS_STEP_FRACTION × bounds. */
  const stepCap = (y: Float64Array): number => {
    let r = Infinity;
    if (isE) {
      for (const c of src.charges) {
        const d = Math.max(Math.hypot(y[0] - c.pos[0], y[1] - c.pos[1], y[2] - c.pos[2]), c.radius);
        if (d < r) r = d;
      }
    } else {
      for (const w of src.wires) {
        const dx = y[0] - w.point[0];
        const dy = y[1] - w.point[1];
        const dz = y[2] - w.point[2];
        const al = dx * w.dir[0] + dy * w.dir[1] + dz * w.dir[2];
        const d = Math.max(Math.hypot(dx - al * w.dir[0], dy - al * w.dir[1], dz - al * w.dir[2]), w.radius);
        if (d < r) r = d;
      }
    }
    return Math.min(SOURCE_STEP_FRACTION * r, BOUNDS_STEP_FRACTION * opts.bounds);
  };

  const y = Float64Array.of(start[0], start[1], start[2]);
  const y0 = new Float64Array(3);
  const yn = new Float64Array(3);
  const yt = new Float64Array(3);
  const err = new Float64Array(3);
  const sx = start[0];
  const sy = start[1];
  const sz = start[2];
  push(sx, sy, sz);

  const maxAbs = (a: Float64Array): number => Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2]));
  // A start outside the cube (a seed on a ball that sticks out of it) has no part inside: end at
  // once. The boundary search below needs an inside start and would otherwise land behind it.
  if (maxAbs(y) > opts.bounds) return finish('bounds');

  /** Root of g(h) on (0, hHi] where g(0) < 0 ≤ g(hHi), by Illinois false position; leaves yt = y(h*). */
  const shorten = (g: (v: Float64Array) => number, hHi: number, gHi: number, absTol: number): void => {
    let a = 0;
    let ga = g(y0);
    let b = hHi;
    let gb = gHi;
    let side = 0;
    let h = hHi;
    for (let it = 0; it < 60; it++) {
      h = gb === ga ? 0.5 * (a + b) : b - (gb * (b - a)) / (gb - ga);
      dopri5Step(f, 0, y0, h, yt, err);
      const gh = g(yt);
      if (Math.abs(gh) <= absTol) return;
      if (gh > 0) {
        b = h;
        gb = gh;
        if (side === 1) ga *= 0.5;
        side = 1;
      } else {
        a = h;
        ga = gh;
        if (side === -1) gb *= 0.5;
        side = -1;
      }
    }
    dopri5Step(f, 0, y0, h, yt, err);
  };

  let s = 0;
  let h = 0.5 * stepCap(y);
  let armed = false;
  let maxSeg = 0;
  const hMin = 1e-14 * Math.max(opts.bounds, 1);

  for (let iter = 0; iter < 1_000_000; iter++) {
    const sc = fieldScale(y);
    if (field(y) <= NULL_REL * sc) return finish('null');
    if (count >= maxPoints) return finish('length');
    // s is the arc-length parameter of the ODE; the last step is cut to land on maxLength, so the
    // remainder after it is round-off, which must not be mistaken for a step-size collapse below.
    const remaining = opts.maxLength - s;
    if (remaining <= hMin) return finish('length');

    const hc = stepCap(y);
    let hTry = Math.min(h, hc, remaining);
    if (hTry < hMin) return finish('null');
    y0.set(y);
    dopri5Step(f, 0, y0, hTry, yn, err);
    const e = maxAbs(err);
    if (e > opts.tol && hTry > hMin) {
      h = hTry * Math.max(0.2, 0.9 * Math.pow(opts.tol / e, 0.2));
      continue;
    }
    const grow = e > 0 ? Math.min(5, 0.9 * Math.pow(opts.tol / e, 0.2)) : 5;

    // Absorbing ball entered?
    let absorb: { cx: number; cy: number; cz: number; a: number } | null = null;
    if (isE) {
      for (const c of src.charges) {
        if (dir * c.q < 0) {
          const d = Math.hypot(yn[0] - c.pos[0], yn[1] - c.pos[1], yn[2] - c.pos[2]);
          if (d < c.radius) {
            absorb = { cx: c.pos[0], cy: c.pos[1], cz: c.pos[2], a: c.radius };
            break;
          }
        }
      }
    }
    if (absorb) {
      const ab = absorb;
      const g = (v: Float64Array): number => ab.a - Math.hypot(v[0] - ab.cx, v[1] - ab.cy, v[2] - ab.cz);
      const g0 = g(y0);
      if (g0 < 0) {
        shorten(g, hTry, g(yn), 1e-13 * ab.a);
        push(yt[0], yt[1], yt[2]);
      } else push(yn[0], yn[1], yn[2]);
      return finish(dir > 0 ? 'sink' : 'source');
    }

    // Left the cube?
    const B = opts.bounds;
    if (maxAbs(yn) > B) {
      const g = (v: Float64Array): number => maxAbs(v) - B;
      shorten(g, hTry, g(yn), 1e-13 * B);
      push(yt[0], yt[1], yt[2]);
      return finish('bounds');
    }

    // Closed loop (returned to the start)?
    const seg = Math.hypot(yn[0] - y0[0], yn[1] - y0[1], yn[2] - y0[2]);
    if (seg > maxSeg) maxSeg = seg;
    if (!isE && seg > 0) {
      const dStart = Math.hypot(yn[0] - sx, yn[1] - sy, yn[2] - sz);
      if (dStart > 3 * maxSeg) armed = true;
      if (armed) {
        // Closest approach of the chord y0 → yn to the start point.
        const vx = yn[0] - y0[0];
        const vy = yn[1] - y0[1];
        const vz = yn[2] - y0[2];
        const tt = ((sx - y0[0]) * vx + (sy - y0[1]) * vy + (sz - y0[2]) * vz) / (seg * seg);
        if (tt >= 0 && tt <= 1) {
          const d = Math.hypot(y0[0] + tt * vx - sx, y0[1] + tt * vy - sy, y0[2] + tt * vz - sz);
          if (d <= 0.25 * seg) {
            push(sx, sy, sz);
            return finish('closed');
          }
        }
      }
    }

    y.set(yn);
    // Advance the parameter by the step, not by the chord: |dx/ds| = 1, so the step is the arc
    // length; the chord is shorter by ≈ h³·κ²/24, and counting chords let s lag behind maxLength.
    s += hTry;
    push(y[0], y[1], y[2]);
    h = hTry * grow;
  }
  return finish('length');
}

/**
 * Start points on the charge balls' surfaces, round(linesPerUnitCharge·|q|) per charge on a Fibonacci
 * sphere; direction +1 (follow E) for q > 0, −1 (trace backwards) for q < 0.
 */
export function seedElectricLines(
  src: FieldSources,
  linesPerUnitCharge: number,
): { start: Vec3; direction: 1 | -1 }[] {
  const out: { start: Vec3; direction: 1 | -1 }[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (const c of src.charges) {
    const n = Math.round(linesPerUnitCharge * Math.abs(c.q));
    const direction: 1 | -1 = c.q >= 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const z = 1 - (2 * (i + 0.5)) / n;
      const sr = Math.sqrt(Math.max(0, 1 - z * z));
      const ph = golden * i;
      out.push({
        start: [
          c.pos[0] + c.radius * sr * Math.cos(ph),
          c.pos[1] + c.radius * sr * Math.sin(ph),
          c.pos[2] + c.radius * z,
        ],
        direction,
      });
    }
  }
  return out;
}

/** perWire start points around each wire, in its normal plane at distances (1.5 + i)·a, golden-angle azimuths. */
export function seedMagneticLines(src: FieldSources, perWire: number): Vec3[] {
  const out: Vec3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (const w of src.wires) {
    const e1 = perpendicular(w.dir);
    const e2 = cross(w.dir, e1);
    for (let i = 0; i < perWire; i++) {
      const rho = w.radius * (1.5 + i);
      const ph = golden * i;
      const c = Math.cos(ph) * rho;
      const s = Math.sin(ph) * rho;
      out.push([
        w.point[0] + c * e1[0] + s * e2[0],
        w.point[1] + c * e1[1] + s * e2[1],
        w.point[2] + c * e1[2] + s * e2[2],
      ]);
    }
  }
  return out;
}
