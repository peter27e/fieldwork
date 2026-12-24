/** What the three Tensors sims share: results of actions, the player's axes, checks of loaded data. */
import { addScaled, cross, dot, norm, normalize, perpendicular, type Vec3 } from '../../../physics/core/vec3';
import { identity3, type Mat3 } from '../../../physics/matrices/mat3';

export type ActionResult = { ok: true } | { ok: false; reason: string };
export const OK: ActionResult = { ok: true };
export const no = (reason: string): ActionResult => ({ ok: false, reason });

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
export const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNumber);
/** An entry of a table by a name from outside; undefined also for names that every object has (`constructor`). */
export const entry = <T>(table: Record<string, T>, id: unknown): T | undefined => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : undefined);
export const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

export function unit(v: Vec3): Vec3 | null {
  const l = norm(v);
  if (!Number.isFinite(l) || l < 1e-9) return null;
  return Math.abs(l - 1) < 1e-12 ? [...v] : [v[0] / l, v[1] / l, v[2] / l];
}

/** Row i of the axes: its unit vector. */
export const axisOf = (R: Mat3, i: number): Vec3 => [R[3 * i]!, R[3 * i + 1]!, R[3 * i + 2]!];

/** v turned about the unit vector k. */
export function rotated(v: Vec3, k: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = cross(k, v);
  const d = dot(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}

const fromRows = (x: Vec3, y: Vec3): Mat3 => {
  const e1 = normalize(x);
  const e2 = normalize(addScaled(y, e1, -dot(y, e1)));
  return [...e1, ...e2, ...cross(e1, e2)];
};

/** The axes turned by the smallest rotation that makes axis i point along `to`. */
export function aimAxis(R: Mat3, i: number, to: Vec3): Mat3 {
  const from = axisOf(R, i);
  const d = unit(to);
  if (!d) return [...R];
  const k = cross(from, d);
  const sin = norm(k);
  const angle = Math.atan2(sin, dot(from, d));
  if (angle < 1e-12) return [...R];
  const about = sin > 1e-9 ? normalize(k) : perpendicular(from);
  return fromRows(rotated(axisOf(R, 0), about, angle), rotated(axisOf(R, 1), about, angle));
}

/** The axes turned about their own third one. */
export function spunAxes(R: Mat3, angle: number): Mat3 {
  if (angle === 0) return [...R];
  const z = axisOf(R, 2);
  return fromRows(rotated(axisOf(R, 0), z, angle), rotated(axisOf(R, 1), z, angle));
}

/** Axes from a save: nine numbers that are a rotation, straightened; null for anything else. */
export function readAxes(x: unknown): Mat3 | null {
  if (!Array.isArray(x) || x.length !== 9 || !x.every(isNumber)) return null;
  const R = x as Mat3;
  const [a, b, c] = [axisOf(R, 0), axisOf(R, 1), axisOf(R, 2)];
  const off = Math.max(Math.abs(dot(a, a) - 1), Math.abs(dot(b, b) - 1), Math.abs(dot(a, b)), norm([c[0] - cross(a, b)[0], c[1] - cross(a, b)[1], c[2] - cross(a, b)[2]]));
  if (!(off < 1e-6)) return null;
  return off < 1e-14 ? [...R] : fromRows(a, b);
}

export const sameNumbers = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
export const isIdentity = (R: Mat3): boolean => sameNumbers(R, identity3());
