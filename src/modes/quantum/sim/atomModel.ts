import { hydrogenEnergy, normaliseComponents, type Component, type Quantum } from '../../../physics/quantum/hydrogen';

/** As many states as one texture lookup can return (RGBA), and more than a mixture needs to stay readable. */
export const MAX_COMPONENTS = 4;
export const MAX_ATOM_HITS = 6000;
export const ATOM_STEPS_PER_SECOND = 240;
/** The fastest beat of a mixture takes this long on the screen at ×1. Beats range from 0.4 fs (1s with 2p) to 41 fs (n = 6 with 7). */
export const BEAT_SECONDS = 5;
/** The picture shows a ball that holds the electron with at least this probability. */
export const SHOWN_SHARE = 0.999;

export const LETTERS = ['s', 'p', 'd', 'f', 'g', 'h', 'i'];

export const stateName = (q: Quantum): string => `${q.n}${LETTERS[q.l]}`;

/** Real and imaginary part from a probability and a phase in degrees. */
export function part(n: number, l: number, m: number, share = 1, phase = 0): Component {
  const a = Math.sqrt(share);
  const p = (phase * Math.PI) / 180;
  // whole right angles exactly, so a preset has no 1e-17 leftovers
  const [c, s] = phase % 90 === 0 ? [[1, 0], [0, 1], [-1, 0], [0, -1]][(((phase / 90) % 4) + 4) % 4]! : [Math.cos(p), Math.sin(p)];
  return { n, l, m, re: a * c!, im: a * s! };
}

/** Total probability 1; numbers that already have it stay as they are, bit for bit. */
export function tidy(cs: readonly Component[]): Component[] {
  const norm = cs.reduce((s, c) => s + c.re * c.re + c.im * c.im, 0);
  return Math.abs(norm - 1) < 1e-12 ? cs.map((c) => ({ ...c })) : normaliseComponents(cs);
}

/** Angular frequency of the fastest change the picture shows: the largest difference of two energies, or the turning phase of a single one. */
export function fastest(cs: readonly Component[]): number {
  const E = cs.map((c) => hydrogenEnergy(c.n));
  const spread = Math.max(...E) - Math.min(...E);
  return spread > 0 ? spread : Math.abs(E[0]!);
}

export const ATOM_PRESETS: Record<string, { title: string; components: Component[] }> = {
  ground: { title: 'Ground state', components: [part(1, 0, 0)] },
  beat: { title: 'Beating atom', components: [part(1, 0, 0, 0.5), part(2, 1, 0, 0.5)] },
  dumbbell: { title: 'Dumbbell (2p along x)', components: [part(2, 1, -1, 0.5), part(2, 1, 1, 0.5, 180)] },
  hybrid: { title: 'Lopsided (2s + 2p)', components: [part(2, 0, 0, 0.5), part(2, 1, 0, 0.5)] },
  shells: { title: 'Shells (5s)', components: [part(5, 0, 0)] },
  clover: { title: 'Clover (3d)', components: [part(3, 2, 2, 0.5), part(3, 2, -2, 0.5)] },
  ring: { title: 'Turning ring (4f)', components: [part(4, 3, 3)] },
  rydberg: { title: 'Almost a planet', components: [part(4, 3, 3, 0.15), part(5, 4, 4, 0.35), part(6, 5, 5, 0.35), part(7, 6, 6, 0.15)] },
};

export const ATOM_PRESET_ORDER = ['beat', 'ground', 'dumbbell', 'hybrid', 'clover', 'ring', 'shells', 'rydberg'];

/** The red line: the electron must swing by at least this much (Bohr radii) at the beat of n = 2 with n = 3 … */
export const SWING = 1;
/** … and by less than this at every other beat. */
export const SWING_OTHER = 0.1;

export const ATOM_CHALLENGES: Record<string, { title: string; goal: string; components: Component[] }> = {
  redline: {
    title: 'The red line',
    goal: 'Hydrogen glows red because its electron swings with the beat of red light, 656 nm. Mix states so that the mean position swings by at least 1 Bohr radius at that beat, and at no other.',
    components: [part(1, 0, 0, 0.5), part(2, 1, 0, 0.5)],
  },
};

export const ATOM_CHALLENGE_ORDER = ['redline'];
