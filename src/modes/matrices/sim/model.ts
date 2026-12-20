/**
 * Scene types, presets and challenges of the Matrices sim (no view). Dimensionless units throughout
 * (docs/contracts/milestone2-physics.md): lengths and times have no physical scale.
 */
import type { Vec3 } from '../../../physics/core/vec3';
import type { Mat3 } from '../../../physics/matrices/mat3';

/** Things placed in the region; the map x ↦ A·x acts on all of them about the region's centre. */
export type MObject =
  | { kind: 'cube'; id: string; center: Vec3; size: number }
  | { kind: 'sphere'; id: string; center: Vec3; radius: number }
  | { kind: 'cloud'; id: string; center: Vec3; radius: number; count: number; seed: number }
  | { kind: 'vector'; id: string; v: Vec3 };
export type MKind = MObject['kind'];

/** Flow particles for ẋ = A·x: `count` points uniform in the cube ±spread around the centre. */
export interface FlowSetup {
  count: number;
  spread: number;
  seed: number;
}

/** A matrix chain: x ↦ A₁·A₂·x (A₂ acts first). At most MAX_FACTORS factors. */
export const MAX_FACTORS = 2;
export const MAX_FLOW_PARTICLES = 50_000;

export interface MatricesScene {
  factors: Mat3[];
  objects: MObject[];
  flow: FlowSetup;
}

export const DEFAULT_FLOW: FlowSetup = { count: 4000, spread: 3, seed: 1 };

const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const unitCube: MObject = { kind: 'cube', id: 'unit-cube', center: [0.5, 0.5, 0.5], size: 1 };
/** The challenge cube [−½, ½]³, centred on the origin: its 48 symmetries fix it in place (see matchError). */
const centredCube: MObject = { kind: 'cube', id: 'cube', center: [0, 0, 0], size: 1 };
const sphere: MObject = { kind: 'sphere', id: 'unit-sphere', center: [0, 0, 0], radius: 1 };

export interface Preset {
  title: string;
  scene: () => MatricesScene;
}

const scene = (factors: Mat3[], objects: MObject[] = [unitCube, sphere]): MatricesScene => ({
  factors: factors.map((f) => [...f] as Mat3),
  objects: objects.map((o) => structuredClone(o)),
  flow: { ...DEFAULT_FLOW },
});

const c = Math.cos(Math.PI / 6);
const s = Math.sin(Math.PI / 6);

export const PRESETS: Record<string, Preset> = {
  identity: { title: 'Identity', scene: () => scene([I]) },
  shear: { title: 'Shear (defective: one eigen-direction short)', scene: () => scene([[1, 1, 0, 0, 1, 0, 0, 0, 1]]) },
  stretch: { title: 'Stretch along the axes', scene: () => scene([[2, 0, 0, 0, 0.5, 0, 0, 0, 1]]) },
  rotation: { title: 'Rotation by 30° about z', scene: () => scene([[c, -s, 0, s, c, 0, 0, 0, 1]]) },
  reflection: { title: 'Reflection (det < 0)', scene: () => scene([[1, 0, 0, 0, 1, 0, 0, 0, -1]]) },
  flatten: { title: 'Flatten (det = 0)', scene: () => scene([[1, 0, 0, 0, 1, 0, 0, 0, 0]]) },
  spiral: { title: 'Spiral sink (ẋ = A·x)', scene: () => scene([[-0.2, -1, 0, 1, -0.2, 0, 0, 0, -0.5]]) },
  saddle: { title: 'Saddle (one direction grows)', scene: () => scene([[0.4, 0, 0, 0, -0.6, 0, 0, 0, -0.3]]) },
  noncommuting: {
    title: 'A·B ≠ B·A (swap the factors)',
    scene: () => scene([[c, -s, 0, s, c, 0, 0, 0, 1], [1.6, 0, 0, 0, 0.7, 0, 0, 0, 1]]),
  },
};
export const PRESET_ORDER = Object.keys(PRESETS);

export interface Challenge {
  title: string;
  goal: string;
  /** Matching challenge: the target the chain must turn the unit cube into (up to the cube's symmetries). */
  target?: Mat3;
  scene: () => MatricesScene;
}

/**
 * Game tolerance (not a numerical one) for "match a target shape": the player drags or types entries,
 * so a match within 3 % of ‖T‖_F counts; the info panel names it.
 */
export const MATCH_TOLERANCE = 0.03;

export const CHALLENGES: Record<string, Challenge> = {
  match: {
    title: 'Match the shape',
    goal: 'Turn the unit cube into the outlined shape with at most two matrices.',
    // R₃₀(z)·S with the shear-and-stretch S = [[1, 0.8, 0], [0, 1, 0], [0, 0, 1.5]]
    target: [c, 0.8 * c - s, 0, s, 0.8 * s + c, 0, 0, 0, 1.5],
    scene: () => scene([I], [centredCube]),
  },
  spiral: {
    title: 'Spiral into the origin',
    goal: 'Design A so that every particle spirals into the origin.',
    scene: () => scene([I], []),
  },
};
export const CHALLENGE_ORDER = Object.keys(CHALLENGES);

let idCounter = 0;
export function newId(kind: MKind): string {
  idCounter++;
  return `${kind}-${idCounter}`;
}
