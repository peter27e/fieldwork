/** Random numbers whose state is one unsigned 32-bit integer, so a simulation can save it and continue. */
export interface RandomState {
  s: number;
}

export const randomState = (seed: number): RandomState => ({ s: seed >>> 0 });

/** Mulberry32: advances the state and returns a multiple of 2⁻³² in [0, 1). */
export function nextRandom(r: RandomState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Two independent standard normal numbers (Box–Muller). 1 − u ∈ (0, 1], so the logarithm is finite. */
export function nextNormalPair(r: RandomState): [number, number] {
  const radius = Math.sqrt(-2 * Math.log(1 - nextRandom(r)));
  const angle = 2 * Math.PI * nextRandom(r);
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}
