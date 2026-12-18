import type { Vec3 } from '../../../physics/core/vec3';
import { normalize } from '../../../physics/core/vec3';
import { DEFAULT_VIEW, newId, type VObject, type ViewSettings, type VKind } from './model';

/** Natural units throughout: cm, nC, I₀ ≈ 29.98 A, B₀ ≈ 3.767 mT, E₀ ≈ 1.129 MV/m, speeds as β. */
export interface SceneSetup {
  objects: VObject[];
  view: Partial<ViewSettings>;
}

const n = (v: Vec3): Vec3 => normalize([...v] as Vec3);
const R = 0.25; // charge ball radius, cm
const WR = 0.12; // wire radius, cm

const charge = (pos: Vec3, q: number, locked = false): VObject => ({ kind: 'charge', id: newId('charge'), pos, q, radius: R, ...(locked ? { locked } : {}) });
const wire = (point: Vec3, dir: Vec3, current: number, locked = false): VObject => ({ kind: 'wire', id: newId('wire'), point, dir: n(dir), current, radius: WR, ...(locked ? { locked } : {}) });
const uniform = (kind: 'uniformE' | 'uniformB', pos: Vec3, dir: Vec3, magnitude: number, locked = false): VObject => ({ kind, id: newId(kind), pos, dir: n(dir), magnitude, ...(locked ? { locked } : {}) });
const electron = (pos: Vec3, dir: Vec3, speed: number, locked = false): VObject => ({ kind: 'particle', id: newId('particle'), pos, dir: n(dir), speed, species: 'electron', ...(locked ? { locked } : {}) });

export const PRESETS: Record<string, () => SceneSetup> = {
  dipole: () => ({
    objects: [
      charge([-3, 0, 0], 2),
      charge([3, 0, 0], -2),
      { kind: 'gun', id: newId('gun'), pos: [-9, 0, 5], dir: [1, 0, 0], speed: 0.03, species: 'electron', spread: 0.06 },
    ],
    view: { equipotentials: true, lineMode: 'plane', tracers: 'E' },
  }),
  gauss: () => ({
    objects: [
      charge([-2, 0, 0], 2),
      charge([1.5, 0, 0.8], -1),
      charge([7, 0, -3], 1.5),
      {
        kind: 'surface',
        id: newId('surface'),
        center: [-0.3, 0, 0.3],
        radius: 4,
        axes: [1.25, 0.85, 1],
        bumps: [{ dir: n([0.3, 0.2, 1]), amplitude: 0.35, width: 0.45 }],
      },
    ],
    view: { lineMode: 'plane', tracers: 'off', equipotentials: false },
  }),
  wires: () => ({
    objects: [
      wire([-2.5, 0, 0], [0, 1, 0], 1),
      wire([2.5, 0, 0], [0, 1, 0], -1),
      { kind: 'loop', id: newId('loop'), center: [-2.5, 0, 0], normal: [0, 1, 0], radius: 2, stretch: [1.2, 0.9], bumps: [] },
    ],
    view: { lineMode: 'plane', tracers: 'B', eLines: true },
  }),
  cyclotron: () => ({
    objects: [
      uniform('uniformB', [-9, -6, -9], [0, 1, 0], 0.25),
      electron([0, 0, 0], [1, 0, 0], 0.01),
      electron([0, 0, 0], [1, 0, 0], 0.02),
      electron([0, 0, 0], [1, 0, 0], 0.03),
    ],
    view: { lineMode: 'plane', tracers: 'off', forces: true },
  }),
  exb: () => ({
    objects: [
      uniform('uniformB', [9, -6, -9], [0, 1, 0], 0.25),
      uniform('uniformE', [9, -6, -6], [0, 0, 1], 0.00125),
      electron([7, 0, 0], [1, 0, 0], 0.0005),
      electron([7, 0, 3], [1, 0, 0], 0.005),
      electron([7, 0, -3], [-1, 0, 0], 0.008),
      { kind: 'gun', id: newId('gun'), pos: [8, 0, -7], dir: [0, 0, 1], speed: 0.008, species: 'electron', spread: 0.25 },
    ],
    view: { lineMode: 'plane', tracers: 'off', eLines: false, bLines: false },
  }),
  trap: () => ({
    objects: [
      uniform('uniformB', [-9, -6, -9], [0, 1, 0], 2),
      charge([0, 4, 0], -3),
      charge([0, -4, 0], -3),
      electron([1, 0, 0], [0, 0.6, 0.8], 0.01),
    ],
    view: { lineMode: '3d', tracers: 'off', bLines: false, lineDensity: 6 },
  }),
  quadrupole: () => ({
    objects: [charge([3, 0, 0], 1), charge([-3, 0, 0], 1), charge([0, 0, 3], -1), charge([0, 0, -3], -1)],
    view: { lineMode: 'plane', arrows: true, tracers: 'E', lineDensity: 10 },
  }),
  empty: () => ({ objects: [], view: {} }),
};

export const PRESET_ORDER = ['dipole', 'gauss', 'wires', 'cyclotron', 'exb', 'trap', 'quadrupole', 'empty'];

// ------------------------------------------------------------------ challenges

export interface ChallengeSetup extends SceneSetup {
  /** Palette items allowed while the challenge runs. */
  palette: string[];
  /** Kinds the player may not edit (in addition to locked objects). */
  frozenKinds?: VKind[];
}

export const TRAP_RADIUS = 4;
export const TRAP_TIME_NS = 500;
export const CYCLOTRON_TARGET_NS = 20;

export const CHALLENGES: Record<string, () => ChallengeSetup> = {
  // Circle of radius 12 cm from (−8, 0, −6) heading +x reaches (4, 0, 6) heading +z: B ≈ 0.075 B₀ along −y does it.
  gate: () => ({
    objects: [
      electron([-8, 0, -6], [1, 0, 0], 0.02, true),
      { kind: 'gate', id: 'gate', center: [4, 0, 6], normal: [0, 0, 1], radius: 1.2, locked: true },
    ],
    view: { tracers: 'off', eLines: false, bLines: true, lineMode: 'plane', forces: true },
    palette: ['wire', 'uniformB'],
  }),
  null: () => ({
    objects: [charge([-3, 0, 0], 2, true), { kind: 'target', id: 'target', pos: [2, 0, 2], locked: true }],
    view: { tracers: 'E', lineMode: 'plane', arrows: false },
    palette: ['charge+', 'charge-', 'uniformE'],
  }),
  trap: () => ({
    objects: [electron([1.5, 0, 0], [0, 0.6, 0.8], 0.01, true)],
    view: { tracers: 'off', lineMode: '3d', forces: true },
    palette: ['charge+', 'charge-', 'wire', 'uniformE', 'uniformB'],
  }),
  'zero-flux': () => ({
    objects: [
      charge([-2, 0, 0], 2, true),
      charge([2, 0, 0.5], 1, true),
      { kind: 'surface', id: newId('surface'), center: [0, 0, 0.2], radius: 4.2, axes: [1.2, 0.8, 0.9], bumps: [] },
    ],
    view: { tracers: 'off', lineMode: 'plane' },
    palette: ['charge+', 'charge-'],
  }),
  ampere: () => ({
    objects: [
      wire([-1.5, 0, 0.5], [0, 1, 0], 1, true),
      { kind: 'loop', id: newId('loop'), center: [0, 0, 0], normal: [0, 1, 0], radius: 4, stretch: [1, 1], bumps: [] },
    ],
    view: { tracers: 'off', lineMode: 'plane', eLines: false },
    palette: ['wire'],
  }),
  cyclotron: () => ({
    objects: [uniform('uniformB', [-9, -6, -9], [0, 1, 0], 0.2), electron([0, 0, 0], [1, 0, 0], 0.02)],
    view: { tracers: 'off', lineMode: 'plane', forces: true },
    palette: ['uniformB'],
    frozenKinds: [],
  }),
};

export const CHALLENGE_ORDER = ['gate', 'null', 'trap', 'zero-flux', 'ampere', 'cyclotron'];

export function viewWith(over: Partial<ViewSettings>): ViewSettings {
  return { ...DEFAULT_VIEW, ...over };
}
