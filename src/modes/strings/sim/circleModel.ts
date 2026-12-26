/** A string and a hidden circle (scene C): settings, presets and challenges. Lengths in units of √α′, the length of a string. */

export interface CircleExperiment {
  /** Radius of the circle. Its partner has 1/rho. */
  rho: number;
  /** Momentum along the circle, in units of 1/radius. */
  n: number;
  /** How often the string is wound round it. */
  w: number;
  /** Further vibrations: so many pairs, one quantum on each wave. */
  more: number;
}

export const RHO = [0.2, 5] as const;
/** Largest number for momentum and winding, both ways. */
export const WHOLE = 4;
export const MORE = 3;
/** Top of the ladder of masses, α′·M². */
export const TOP = 12;

export const CIRCLE_PRESETS: Record<string, CircleExperiment> = {
  spiral: { rho: 1.25, n: 1, w: 2, more: 0 },
  wound: { rho: 1.5, n: 0, w: 1, more: 1 },
  runner: { rho: 0.7, n: 1, w: 0, more: 1 },
  crown: { rho: 1.5, n: 3, w: 1, more: 0 },
  wide: { rho: 4, n: 2, w: 0, more: 1 },
  narrow: { rho: 0.25, n: 0, w: 2, more: 1 },
  special: { rho: 1, n: 1, w: 1, more: 0 },
  unaware: { rho: 1.6, n: 0, w: 0, more: 1 },
};
export const CIRCLE_PRESET_ORDER = ['spiral', 'wound', 'runner', 'crown', 'wide', 'narrow', 'special', 'unaware'];

export const CIRCLE_CHALLENGES: Record<string, CircleExperiment> = {
  own: { rho: 2.6, n: 1, w: 0, more: 1 },
  massless: { rho: 2.4, n: 0, w: 1, more: 1 },
};
export const CIRCLE_CHALLENGE_ORDER = ['own', 'massless'];
