/** Results of actions and checks of loaded data, for the sims of Strings. */
import { norm, scale, type Vec3 } from '../../../physics/core/vec3';

export type ActionResult = { ok: true } | { ok: false; reason: string };
export const OK: ActionResult = { ok: true };
export const no = (reason: string): ActionResult => ({ ok: false, reason });

export const clamp = (x: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, x));
export const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
export const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNumber);
/** An entry of a table by a name from outside; undefined also for names that every object has (`constructor`). */
export const entry = <T>(table: Record<string, T>, id: unknown): T | undefined => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : undefined);

export function unit(v: Vec3): Vec3 | null {
  const l = norm(v);
  if (!Number.isFinite(l) || l < 1e-9) return null;
  return Math.abs(l - 1) < 1e-12 ? [...v] : scale(v, 1 / l);
}
