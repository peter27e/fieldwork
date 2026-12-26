/** The slice of a Calabi–Yau space (scene D): settings and presets. */

export interface ShapeExperiment {
  /** Which mixture of the two imaginary directions the shadow shows, in degrees from 0 to 360. */
  alpha: number;
  /** The first so many of the 25 pieces. */
  pieces: number;
  /** A small copy at every point of a lattice of ordinary space, instead of one large one. */
  everywhere: boolean;
}

export const PIECES = 25;

export const SHAPE_PRESETS: Record<string, ShapeExperiment> = {
  whole: { alpha: 45, pieces: 25, everywhere: false },
  one: { alpha: 45, pieces: 1, everywhere: false },
  flower: { alpha: 60, pieces: 5, everywhere: false },
  everywhere: { alpha: 45, pieces: 25, everywhere: true },
};
export const SHAPE_PRESET_ORDER = ['whole', 'one', 'flower', 'everywhere'];
