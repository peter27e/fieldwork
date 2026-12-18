/** One ray hit, nearest first, reduced to what the choice needs. */
export interface RayHit<T> {
  pick: T;
  id: string;
  /** A translucent closed Gauss surface (double-sided, so the ray hits it on entry and on exit). */
  surface: boolean;
  distance: number;
}

/**
 * Which object a click selects. Gauss surfaces are translucent: objects in front of or inside the
 * nearest surface stay clickable through it, but an object behind it (beyond the point where the ray
 * leaves the surface) must not steal the click. With `preferSurface` (Alt held) the surface wins.
 * `hits` must be sorted by distance, as three.js returns them.
 */
export function choosePick<T>(hits: RayHit<T>[], preferSurface: boolean): T | null {
  let surface: RayHit<T> | null = null;
  let exit = Infinity;
  let other: RayHit<T> | null = null;
  for (const h of hits) {
    if (h.surface) {
      surface ??= h;
      // the nearest surface's last hit is where the ray leaves it (camera inside: its only hit)
      if (h.id === surface.id) exit = h.distance;
    } else {
      other ??= h;
    }
  }
  if (preferSurface) return (surface ?? other)?.pick ?? null;
  if (other && (!surface || other.distance <= exit)) return other.pick;
  return (surface ?? other)?.pick ?? null;
}
