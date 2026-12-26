/**
 * Minimal 3-vector helpers on plain tuples. Pure float64, no rendering imports.
 * Functions that take an `out` argument write into it and return it, so hot
 * loops can avoid allocation.
 */
export type Vec3 = [number, number, number];

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => [x, y, z];

/** Is `v` (from a file) three finite numbers? */
export const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

export const add = (a: Vec3, b: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => {
  out[0] = a[0] + b[0];
  out[1] = a[1] + b[1];
  out[2] = a[2] + b[2];
  return out;
};

export const sub = (a: Vec3, b: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => {
  out[0] = a[0] - b[0];
  out[1] = a[1] - b[1];
  out[2] = a[2] - b[2];
  return out;
};

export const scale = (a: Vec3, s: number, out: Vec3 = [0, 0, 0]): Vec3 => {
  out[0] = a[0] * s;
  out[1] = a[1] * s;
  out[2] = a[2] * s;
  return out;
};

/** out := a + s·b */
export const addScaled = (a: Vec3, b: Vec3, s: number, out: Vec3 = [0, 0, 0]): Vec3 => {
  out[0] = a[0] + s * b[0];
  out[1] = a[1] + s * b[1];
  out[2] = a[2] + s * b[2];
  return out;
};

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Cross product a × b. Safe when out aliases a or b. */
export const cross = (a: Vec3, b: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
};

export const norm = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

export const normSq = (a: Vec3): number => a[0] * a[0] + a[1] * a[1] + a[2] * a[2];

export const distance = (a: Vec3, b: Vec3): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Unit vector along a; returns the zero vector for a zero input. */
export const normalize = (a: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => {
  const n = norm(a);
  if (n === 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return out;
  }
  return scale(a, 1 / n, out);
};

export const copy = (a: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => {
  out[0] = a[0];
  out[1] = a[1];
  out[2] = a[2];
  return out;
};

/** Any unit vector perpendicular to the unit vector n. */
export const perpendicular = (n: Vec3, out: Vec3 = [0, 0, 0]): Vec3 => {
  const helper: Vec3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  cross(n, helper, out);
  return normalize(out, out);
};
