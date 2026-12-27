/** The shape of a diamond with the brilliant cut, as the planes of its facets: 1 wide, y up. */
import type { Plane } from '../physics/core/convex';
import { cross, dot, normalize, scale, sub, type Vec3 } from '../physics/core/vec3';

const DEG = Math.PI / 180;
/** Proportions after Tolkowsky (1919), in widths of the stone: height of the crown, angles of the kites and of the mains below; and how far stars and lower halves reach. */
export const BRILLIANT = { crown: 0.162, kites: 34.5 * DEG, mains: 40.75 * DEG, waist: 0.022, stars: 0.5, halves: 0.77 } as const;

const RADIUS = 0.5;
const EIGHTH = Math.PI / 4;

/** 57 facets and 16 faces round the waist. */
export function brilliantPlanes(): Plane[] {
  const { crown, kites, mains, waist, stars, halves } = BRILLIANT;
  const at = (r: number, phi: number, y: number): Vec3 => [r * Math.cos(phi), y, r * Math.sin(phi)];
  /** The plane through three points, with the middle of the stone on its inner side. */
  const through = (a: Vec3, b: Vec3, c: Vec3): Plane => {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    const w = dot(n, a);
    return w < 0 ? { n: scale(n, -1), w: -w } : { n, w };
  };
  /** Height, counted from the waist, of the edge in which two neighbours of slope `angle` meet, at the distance r from the axis. */
  const edge = (r: number, angle: number): number => (RADIUS - r * Math.cos(EIGHTH / 2)) * Math.tan(angle);
  const top = waist / 2;
  const table = RADIUS - crown / Math.tan(kites);
  const flat = table * Math.cos(EIGHTH / 2);
  const star = flat + stars * (RADIUS - flat);
  const tail = RADIUS * (1 - halves);
  const out: Plane[] = [{ n: [0, 1, 0], w: top + crown }];
  for (let k = 0; k < 8; k++) {
    const phi = k * EIGHTH;
    const between = phi + EIGHTH / 2;
    out.push({ n: at(Math.sin(kites), phi, Math.cos(kites)), w: RADIUS * Math.sin(kites) + top * Math.cos(kites) });
    out.push({ n: at(Math.sin(mains), phi, -Math.cos(mains)), w: RADIUS * Math.sin(mains) + top * Math.cos(mains) });
    const tip = at(star, between, top + edge(star, kites));
    const end = at(tail, between, -top - edge(tail, mains));
    out.push(through(at(table, phi, top + crown), at(table, phi + EIGHTH, top + crown), tip));
    for (const side of [phi, phi + EIGHTH]) {
      out.push(through(tip, at(RADIUS, side, top), at(RADIUS, between, top)));
      out.push(through(end, at(RADIUS, side, -top), at(RADIUS, between, -top)));
      out.push(through(at(RADIUS, side, top), at(RADIUS, between, top), at(RADIUS, between, -top)));
    }
  }
  return out;
}

/** The stone looks the same in each of its 16 sectors. These planes bound the one between 0 and π/8 round the axis: one of each kind. */
export const sectorPlanes = (): Plane[] =>
  brilliantPlanes().filter(({ n }) => {
    const phi = Math.atan2(n[2], n[0]);
    return Math.hypot(n[0], n[2]) < 1e-9 || (phi > -1e-9 && phi < EIGHTH / 2 + 1e-9);
  });

/** So many steps `leaveStone` takes at the most (counted for 200 000 rays; two or three are enough for nearly all). */
export const LEAVE_STEPS = 5;
/** Farther than any way through the stone. */
export const BEYOND = 1.3;

const SECTOR = sectorPlanes();

/**
 * How far a ray from p, inside, along d is from leaving the stone, and the normal of the facet it leaves through. How far a point is beyond the facet it is farthest beyond is a convex function along the ray, made of straight
 * pieces: Newton's method from outside runs down to its zero and ends there exactly, without testing all facets. `gem.ts` does the same on the graphics card.
 */
export function leaveStone(p: Vec3, d: Vec3): { way: number; facet: Vec3 } {
  let way = BEYOND;
  let facet: Vec3 = [0, 1, 0];
  for (let step = 0; step < LEAVE_STEPS; step++) {
    const [x, z] = [p[0] + way * d[0], p[2] + way * d[2]];
    // axes in which the point lies in the first sector: mirrored, swapped, mirrored at the line at π/8
    let a: [number, number] = [x < 0 ? -1 : 1, 0];
    let b: [number, number] = [0, z < 0 ? -1 : 1];
    if (Math.abs(z) > Math.abs(x)) [a, b] = [b, a];
    if (Math.min(Math.abs(x), Math.abs(z)) > Math.tan(EIGHTH / 2) * Math.max(Math.abs(x), Math.abs(z))) {
      [a, b] = [[(a[0] + b[0]) * Math.SQRT1_2, (a[1] + b[1]) * Math.SQRT1_2], [(a[0] - b[0]) * Math.SQRT1_2, (a[1] - b[1]) * Math.SQRT1_2]];
    }
    const local = (v: Vec3): Vec3 => [v[0] * a[0] + v[2] * a[1], v[1], v[0] * b[0] + v[2] * b[1]];
    const [q, e] = [local(p), local(d)];
    let plane = SECTOR[0]!;
    let most = -Infinity;
    for (const s of SECTOR) {
      const out = dot(s.n, q) + way * dot(s.n, e) - s.w;
      if (out > most) [most, plane] = [out, s];
    }
    way = (plane.w - dot(plane.n, q)) / dot(plane.n, e);
    facet = [plane.n[0] * a[0] + plane.n[2] * b[0], plane.n[1], plane.n[0] * a[1] + plane.n[2] * b[1]];
  }
  return { way, facet };
}
