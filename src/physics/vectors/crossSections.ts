/**
 * Gauss's and Ampère's laws in differential form: ∇·E = ρ/ε₀ inside the charged balls, ∇×B = μ₀·J inside the wires and exactly 0 everywhere else;
 * and the places where a level plane cuts these sources.
 */
import { addScaled, cross, distance, dot, norm, sub, type Vec3 } from '../core/vec3';
import { mu0, type Constants, type FieldSources, type PointCharge, type Wire } from './types';

type P2 = [number, number];

export interface CrossSection {
  /** Its outline in the plane, x and z in order, cut off at the edge of the square |x|, |z| ≤ half. */
  outline: P2[];
  /** A point inside: the centroid of the outline. */
  center: Vec3;
  /** Balls: ρ/ε₀ there. Wires: (μ₀·J)·ŷ there. */
  value: number;
  /** A wire that runs along the plane: its curl lies in the plane and has no ŷ part. */
  along: boolean;
}

/** Corners of a round outline. */
const CORNERS = 64;

const density = (c: PointCharge, k: Constants): number => c.q / ((4 / 3) * Math.PI * c.radius ** 3 * k.eps0);

/** ρ/ε₀ at p: the sum over the balls that hold p. */
export function chargeDensity(src: FieldSources, k: Constants, p: Vec3): number {
  let sum = 0;
  for (const c of src.charges) if (distance(p, c.pos) < c.radius) sum += density(c, k);
  return sum;
}

/** μ₀·J at p: the sum over the wires that hold p. */
export function currentDensity(src: FieldSources, k: Constants, p: Vec3, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = out[1] = out[2] = 0;
  for (const w of src.wires) {
    if (norm(cross(sub(p, w.point), w.dir)) >= w.radius) continue;
    const j = (mu0(k) * w.current) / (Math.PI * w.radius ** 2);
    for (const i of [0, 1, 2] as const) out[i] += j * w.dir[i];
  }
  return out;
}

/** The part of a convex polygon inside |x|, |z| ≤ half (Sutherland and Hodgman). */
function clip(outline: P2[], half: number): P2[] {
  let poly = outline;
  for (const axis of [0, 1] as const) for (const side of [1, -1]) {
    const next: P2[] = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length]!;
      const [da, db] = [half - side * a[axis], half - side * b[axis]];
      if (da >= 0) next.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        const t = da / (da - db);
        const c: P2 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        c[axis] = side * half; // exactly on the edge
        next.push(c);
      }
    });
    poly = next;
  }
  return poly;
}

/** Centroid of a convex polygon, or null if it has no area. */
function centroid(poly: P2[]): P2 | null {
  if (poly.length < 3) return null;
  const [ox, oz] = poly[0]!; // from one of its corners, so that a small one far out loses no digits
  let [area, x, z] = [0, 0, 0];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    const [ax, az, bx, bz] = [a[0] - ox, a[1] - oz, b[0] - ox, b[1] - oz];
    const w = ax * bz - bx * az;
    area += w;
    x += w * (ax + bx);
    z += w * (az + bz);
  });
  return Math.abs(area) > 0 ? [ox + x / (3 * area), oz + z / (3 * area)] : null;
}

/** An ellipse around (x, z) with one half-axis `a` along the unit vector e and the other, `b`, across it. */
const ellipse = (x: number, z: number, e: P2, a: number, b: number): P2[] =>
  Array.from({ length: CORNERS }, (_, i) => {
    const t = (2 * Math.PI * i) / CORNERS;
    const [c, s] = [a * Math.cos(t), b * Math.sin(t)];
    return [x + c * e[0] - s * e[1], z + c * e[1] + s * e[0]];
  });

function section(outline: P2[], height: number, half: number, value: (p: Vec3) => number, along = false): CrossSection[] {
  const cut = clip(outline, half);
  const m = centroid(cut);
  if (!m) return [];
  const center: Vec3 = [m[0], height, m[1]];
  return [{ outline: cut, center, value: value(center), along }];
}

/** Where the plane y = height cuts the balls. One that only touches the plane is left out. */
export function cutCharges(src: FieldSources, k: Constants, height: number, half: number): CrossSection[] {
  return src.charges.flatMap((c) => {
    const r2 = c.radius ** 2 - (height - c.pos[1]) ** 2;
    if (!(r2 > 1e-12 * c.radius ** 2)) return [];
    const r = Math.sqrt(r2);
    return section(ellipse(c.pos[0], c.pos[2], [1, 0], r, r), height, half, (p) => chargeDensity(src, k, p));
  });
}

/** Where the plane y = height cuts the wires: ellipses, or a strip for a level wire. */
export function cutWires(src: FieldSources, k: Constants, height: number, half: number): CrossSection[] {
  const curl = (p: Vec3): number => currentDensity(src, k, p)[1];
  return src.wires.flatMap((w) => level(w) ? strip(w, height, half, curl) : slanted(w, height, half, curl));
}

/** So nearly level that the plane is not left within any square that is drawn. */
const level = (w: Wire): boolean => Math.abs(w.dir[1]) < 1e-9;

function slanted(w: Wire, height: number, half: number, curl: (p: Vec3) => number): CrossSection[] {
  const p = addScaled(w.point, w.dir, (height - w.point[1]) / w.dir[1]);
  const flat = Math.hypot(w.dir[0], w.dir[2]);
  const e: P2 = flat > 0 ? [w.dir[0] / flat, w.dir[2] / flat] : [1, 0];
  return section(ellipse(p[0], p[2], e, w.radius / Math.abs(w.dir[1]), w.radius), height, half, curl);
}

function strip(w: Wire, height: number, half: number, curl: (p: Vec3) => number): CrossSection[] {
  const r2 = w.radius ** 2 - (height - w.point[1]) ** 2;
  if (!(r2 > 1e-12 * w.radius ** 2)) return [];
  const r = Math.sqrt(r2);
  // from the point of the wire nearest to the middle of the square to beyond its corners on both sides
  const near = addScaled(w.point, w.dir, -dot(w.point, w.dir));
  const far = 2 * half;
  const at = (l: number, q: number): P2 => [near[0] + l * w.dir[0] - q * w.dir[2], near[2] + l * w.dir[2] + q * w.dir[0]];
  return section([at(-far, -r), at(far, -r), at(far, r), at(-far, r)], height, half, curl, true);
}
