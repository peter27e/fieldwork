import type { Vec3 } from '../../../physics/core/vec3';
import { GAMMA_E } from '../../../physics/quantum/units';

/** Nanoseconds per step. A field of MAX_B0 turns the spin by 0.044 rad per step; the error of the turning drive field is of fourth order in that. */
export const SPIN_DT = 0.05;
/** 20 ns of the spin's time per second on the screen at ×1: a field of 1 mT turns the spin once in 1.8 s. */
export const SPIN_STEPS_PER_SECOND = 400;
export const MAX_B0 = 5;
export const MAX_B1 = 0.5;
export const MAX_MHZ = 160;
export const MAX_PULSE = 1000;
export const MAX_PULSES = 200;

/** Frequency in MHz at which a field of `mT` turns the spin. */
export const larmorMHz = (mT: number): number => (1000 * GAMMA_E * mT) / (2 * Math.PI);

export interface Drive {
  /** Size of the turning field, mT. */
  b1: number;
  /** Turns about +z per microsecond. */
  mhz: number;
  /** Length of a pulse, ns. */
  length: number;
  /** On all the time instead of in pulses. */
  always: boolean;
}

export interface SpinExperiment {
  /** Direction of the spin at t = 0, unit vector. */
  start: Vec3;
  /** Static field, mT. */
  b0: Vec3;
  drive: Drive;
  /** Axis of the measurement, unit vector. */
  axis: Vec3;
}

const tilted = (degrees: number): Vec3 => [Math.sin((degrees * Math.PI) / 180), 0, Math.cos((degrees * Math.PI) / 180)];
const UP: Vec3 = [0, 0, 1];
const quiet: Drive = { b1: 0.1, mhz: larmorMHz(1), length: 100, always: false };

export const SPIN_PRESETS: Record<string, SpinExperiment & { title: string }> = {
  precession: { title: 'Circling', start: tilted(60), b0: [0, 0, 1], drive: quiet, axis: UP },
  resonance: { title: 'Resonance', start: UP, b0: [0, 0, 1], drive: { ...quiet, always: true }, axis: UP },
  detuned: { title: 'Out of step', start: UP, b0: [0, 0, 1], drive: { ...quiet, mhz: 31, always: true }, axis: UP },
  sterngerlach: { title: 'Measuring in a row', start: UP, b0: [0, 0, 0], drive: quiet, axis: [1, 0, 0] },
  sideways: { title: 'Field from the side', start: UP, b0: [1, 0, 0], drive: quiet, axis: UP },
};

export const SPIN_PRESET_ORDER = ['resonance', 'precession', 'detuned', 'sideways', 'sterngerlach'];

/** Flip: this probability of ↓ once the pulse is over. */
export const FLIP_SHARE = 0.98;
/** Flip: the static field that has to stay on, mT. */
export const FLIP_FIELD = 0.5;

export const SPIN_CHALLENGES: Record<string, SpinExperiment & { title: string; goal: string }> = {
  flip: {
    title: 'Flip the spin',
    goal: 'The spin points up, along the field. Turn it over with one pulse: when the pulse is over, a measurement must give ↓ with at least 98 %. The static field stays as it is.',
    start: UP,
    b0: [0, 0, 1],
    drive: { b1: 0.1, mhz: 20, length: 60, always: false },
    axis: UP,
  },
};

export const SPIN_CHALLENGE_ORDER = ['flip'];
