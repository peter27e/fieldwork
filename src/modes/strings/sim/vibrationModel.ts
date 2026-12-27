/** Vibrations as particles (scene B): what a state is made of, presets and challenges. Lengths in units of √α′, the length of a string. */
import type { Vibration } from '../../../physics/strings/swing';

export type Side = Vibration['side'];
export type Turn = Vibration['turn'];

export interface VibrationExperiment {
  open: boolean;
  /** Dimensions of space and time together. */
  dimensions: number;
  /** Every kind at most once. An open string has only those on the left: its ends throw them back. */
  vibrations: Vibration[];
}

/** The dimensions in which the theory holds together. */
export const CRITICAL = 26;
export const DIMENSIONS = [4, 30] as const;
export const OVERTONES = 4;
/** The top of the ladder: no wave gets a higher level. */
export const MAX_LEVEL = 6;

export const SIDES: readonly Side[] = ['left', 'right'];
export const TURNS: readonly Turn[] = [1, -1, 0];
export const KINDS: readonly { side: Side; n: number; turn: Turn }[] =
  SIDES.flatMap((side) => Array.from({ length: OVERTONES }, (_, i) => i + 1).flatMap((n) => TURNS.map((turn) => ({ side, n, turn }))));

/** What a state is as a particle, seen from our four dimensions. `misfit`: its mass and its number of directions contradict each other. */
export type ParticleKind = 'unmatched' | 'misfit' | 'tachyon' | 'photon' | 'scalar' | 'graviton' | 'dilaton' | 'hiddenPhoton' | 'hiddenScalar' | 'heavy';

const left = (n: number, turn: Turn, count = 1): Vibration => ({ side: 'left', n, turn, count });
const right = (n: number, turn: Turn, count = 1): Vibration => ({ side: 'right', n, turn, count });
const closed = (...vibrations: Vibration[]): VibrationExperiment => ({ open: false, dimensions: CRITICAL, vibrations });
const open = (...vibrations: Vibration[]): VibrationExperiment => ({ open: true, dimensions: CRITICAL, vibrations });

export const VIBRATION_PRESETS: Record<string, VibrationExperiment> = {
  propeller: closed(left(2, 1), right(1, 1, 2)),
  photon: open(left(1, 1)),
  dilaton: closed(left(1, 1), right(1, -1)),
  hidden: closed(left(1, 1), right(1, 0)),
  heavy: closed(left(1, 1, 2), right(1, 1, 2)),
  star: closed(left(4, 1), right(1, 1, 4)),
  chord: open(left(1, 1), left(2, -1), left(3, 1)),
  tachyon: closed(),
  tooFew: { ...open(left(1, 1)), dimensions: 10 },
};
export const VIBRATION_PRESET_ORDER = ['propeller', 'photon', 'dilaton', 'hidden', 'heavy', 'star', 'chord', 'tachyon', 'tooFew'];

export const VIBRATION_CHALLENGES: Record<string, VibrationExperiment> = {
  graviton: { open: true, dimensions: 10, vibrations: [] },
};
export const VIBRATION_CHALLENGE_ORDER = ['graviton'];
