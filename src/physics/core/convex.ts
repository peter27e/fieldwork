/** A convex body as what several planes leave of space. */
import { add, addScaled, cross, dot, norm, normalize, perpendicular, scale, sub, type Vec3 } from './vec3';

/** The body lies where n·x ≤ w; n has the length 1. */
export interface Plane {
  n: Vec3;
  w: number;
}

/** Corners closer together than this share of the body's size are one. */
const SAME = 1e-9;

/**
 * The faces of the body, each with the number of its plane and its corners, against the clock seen from outside. Planes that touch it in an edge or a corner at most have none.
 * Each plane starts as a square far larger than the body, and every other plane cuts off what lies beyond it. Throws a RangeError if the body has no end on some side.
 */
export function convexFaces(planes: readonly Plane[]): { plane: number; corners: Vec3[] }[] {
  const size = Math.max(0, ...planes.map((p) => Math.abs(p.w)));
  if (!(size > 0)) throw new RangeError('no planes');
  const far = 1e3 * size;
  const same = SAME * size;
  const faces: { plane: number; corners: Vec3[] }[] = [];
  planes.forEach((p, i) => {
    const u = scale(normalize(perpendicular(p.n)), far);
    const v = cross(p.n, u);
    const o = scale(p.n, p.w);
    let corners: Vec3[] = [add(add(o, u), v), add(sub(o, u), v), sub(sub(o, u), v), sub(add(o, u), v)];
    planes.forEach((q, j) => {
      if (j === i || corners.length === 0) return;
      const over = corners.map((c) => dot(q.n, c) - q.w);
      // the same plane twice: the first one keeps the face
      if (over.every((d) => Math.abs(d) < same)) {
        if (j < i) corners = [];
        return;
      }
      corners = corners.flatMap((c, k) => {
        const next = (k + 1) % corners.length;
        const [a, b] = [over[k]!, over[next]!];
        const kept = a <= 0 ? [c] : [];
        return a <= 0 === b <= 0 ? kept : [...kept, addScaled(c, sub(corners[next]!, c), a / (a - b))];
      });
    });
    corners = corners.filter((c, k) => norm(sub(c, corners[(k + 1) % corners.length]!)) > same);
    if (corners.length < 3) return;
    if (corners.some((c) => norm(c) > far / 2)) throw new RangeError('the planes leave the body open');
    faces.push({ plane: i, corners });
  });
  return faces;
}
