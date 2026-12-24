import { normalize, type Vec3 } from '../../../physics/core/vec3';
import { identity3, type Mat3 } from '../../../physics/matrices/mat3';
import type { Elastic } from '../../../physics/tensors/stress';
import type { Sym3 } from '../../../physics/tensors/symmetric';

export const STRESS_DT = 0.01;
export const STRESS_STEPS_PER_SECOND = 100;
/** Half the edge of the block, cm. */
export const HALF = 5;
/** Largest component of the stress, in units of the strength of the material. */
export const MAX_LOAD = 4;
export const MAX_TURN = 90;

export interface Material extends Elastic {
  name: string;
  /** MPa: yield strength of a metal; for rubber the load up to which Hooke's law still fits. */
  limit: number;
  /** What is reached at the limit. */
  word: 'yield' | 'model';
  /** Exaggeration of the deformation that suits it. */
  zoom: number;
}

/** Usual values: structural steel S235, aluminium 6061-T6, titanium Ti-6Al-4V, soft copper, natural rubber. */
export const MATERIALS: Record<string, Material> = {
  steel: { name: 'Steel', E: 210000, nu: 0.3, limit: 235, word: 'yield', zoom: 150 },
  aluminium: { name: 'Aluminium', E: 69000, nu: 0.33, limit: 276, word: 'yield', zoom: 40 },
  titanium: { name: 'Titanium', E: 114000, nu: 0.34, limit: 880, word: 'yield', zoom: 20 },
  copper: { name: 'Copper, soft', E: 120000, nu: 0.34, limit: 70, word: 'yield', zoom: 250 },
  rubber: { name: 'Rubber', E: 5, nu: 0.499, limit: 0.5, word: 'model', zoom: 1.5 },
};
export const MATERIAL_ORDER = ['steel', 'aluminium', 'titanium', 'copper', 'rubber'];

export type Turning = 'still' | 'cut' | 'axes';

export interface StressExperiment {
  /** MPa, in the axes of the block: xx, yy, zz, yz, zx, xy. */
  sigma: Sym3;
  material: string;
  /** Rows: the player's axes. */
  axes: Mat3;
  /** Unit normal of the cut. */
  cut: Vec3;
  turning: Turning;
  /** Degrees per second. */
  speed: number;
}

const tilted = (degrees: number): Vec3 => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180), 0];
const rest = { material: 'steel', axes: identity3(), turning: 'still' as Turning, speed: 20 };

export const STRESS_PRESETS: Record<string, StressExperiment & { title: string }> = {
  pull: { ...rest, title: 'Pull', sigma: [150, 0, 0, 0, 0, 0], cut: tilted(30), turning: 'cut' },
  shear: { ...rest, title: 'Shear', sigma: [0, 0, 0, 0, 0, 90], cut: tilted(45) },
  pressure: { ...rest, title: 'Under water', sigma: [-150, -150, -150, 0, 0, 0], cut: tilted(25), turning: 'cut' },
  bend: { ...rest, title: 'Pull and twist', sigma: [110, 0, 0, 0, 0, 80], cut: tilted(60), turning: 'axes' },
  general: { ...rest, title: 'All at once', sigma: [120, -60, 40, 30, -45, 55], cut: [0.48, 0.6, 0.64] },
  rubber: { ...rest, title: 'Rubber', material: 'rubber', sigma: [0.35, 0, 0, 0, 0, 0.15], cut: tilted(35) },
};
export const STRESS_PRESET_ORDER = ['pull', 'shear', 'pressure', 'bend', 'general', 'rubber'];

/** No shear: what is left of it, as a part of the largest shear in the block. */
export const CLEAN = 0.03;
/** Squeeze: every face is pushed with at least this many times the yield strength. */
export const SQUEEZE = 2;

export const STRESS_CHALLENGES: Record<string, StressExperiment & { title: string; goal: string }> = {
  noshear: {
    ...rest,
    title: 'A cut without shear',
    goal: 'The load is fixed. Turn the cut until the force on it is a pure pull or push: less than 3 % of the largest shear in the block may be left. The main directions are hidden.',
    sigma: [110, -50, 20, 45, -60, 50],
    cut: normalize([-1, 2, 0]), // the ball n stands free in the first view
  },
  squeeze: {
    ...rest,
    title: 'Squeeze it hard',
    goal: 'Push on every face of the steel block with at least 470 MPa, twice its yield strength, without making it yield.',
    sigma: [-100, 0, 0, 0, 0, 0],
    cut: tilted(45),
  },
};
export const STRESS_CHALLENGE_ORDER = ['noshear', 'squeeze'];
