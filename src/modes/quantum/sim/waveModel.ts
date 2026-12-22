/** Presets and challenges of the wave lab, in its own units: nm, ħ²/(mₑ·nm²) ≈ 0.0762 eV, mₑ·nm²/ħ ≈ 8.64 fs. */
import { WAVE_ENERGY_EV } from '../../../physics/quantum/units';
import type { Packet, Rect } from '../../../physics/quantum/wave2d';
import type { Shape } from './shapes';

/** Grid of the app: 512² cells of 48/512 = 0.09375 nm (exact in binary), so walls placed on multiples of a cell are whole cells wide. */
export const GRID = 512;
export const SHEET = 48;
export const CELL = SHEET / GRID;
/** Fixed step, about 34 as, and steps per real second at ×1 (1.56 time units, 13.5 fs per second). */
export const DT = 1 / 256;
export const STEPS_PER_SECOND = 400;
/**
 * The absorbing edge: W = EDGE_STRENGTH·(1 − d/EDGE_WIDTH)². Measured on what is left of a packet that ran into it: 2 % at k = 1.5 /nm
 * (0.09 eV), 3e-6 at 3 /nm, 5e-5 at 12 /nm. Slower waves are partly thrown back.
 */
export const EDGE_WIDTH = 6;
export const EDGE_STRENGTH = 15;
/** Fastest and narrowest packets that the grid resolves well (5.6 cells per wavelength at 12 /nm). */
export const MAX_K = 12;
export const SIGMA_RANGE: [number, number] = [0.5, 4];
export const RESOLUTION_RANGE: [number, number] = [0.3, 3];
export const MAX_PACKETS = 4;
export const MAX_HITS = 6000;

export const eV = (x: number): number => x / WAVE_ENERGY_EV;

export interface WaveExperiment {
  packets: Packet[];
  shapes: Shape[];
  edge?: boolean;
}

const wall = (value: number, x0: number, cells: number, y0 = -SHEET / 2, y1 = SHEET / 2): Shape => ({ kind: 'rect', x0, y0, x1: x0 + cells * CELL, y1, value });

function ring(radius: number, thickness: number, value: number): Shape {
  const points: number[] = [];
  for (let i = 0; i <= 72; i++) points.push(Number((radius * Math.cos((i * Math.PI) / 36)).toFixed(3)), Number((radius * Math.sin((i * Math.PI) / 36)).toFixed(3)));
  return { kind: 'stroke', points, radius: thickness / 2, value };
}

/** A wall across the sheet, 8 cells (0.75 nm) thick and far too high to tunnel through. */
const SOLID = wall(eV(9), -10 * CELL, 8);
const slit = (y: number, width: number): Shape => ({ kind: 'rect', x0: -10 * CELL, y0: y - width / 2, x1: -2 * CELL, y1: y + width / 2, value: 0 });
/** Two slits of 10 cells, their middles 3 nm apart. */
const SLITS: Shape[] = [SOLID, slit(16 * CELL, 10 * CELL), slit(-16 * CELL, 10 * CELL)];
const SLIT_PACKET: Packet = { x: -11, y: 0, sigma: 2.4, kx: 6, ky: 0 };

export const WAVE_PRESETS: Record<string, WaveExperiment & { title: string }> = {
  slits: { title: 'Double slit', packets: [SLIT_PACKET], shapes: SLITS },
  tunnel: { title: 'Tunnelling', packets: [{ x: -9, y: 0, sigma: 2, kx: 4.4, ky: 0 }], shapes: [wall(eV(1), 0, 3)] },
  bowl: { title: 'Bowl', packets: [{ x: -5, y: 0, sigma: Math.SQRT1_2, kx: 0, ky: 3 }], shapes: [{ kind: 'bowl', x: 0, y: 0, radius: 10, depth: 50 }] },
  corral: { title: 'Corral', packets: [{ x: -3, y: -2, sigma: 1, kx: 4, ky: 2.5 }], shapes: [ring(9, 1.2, eV(5))] },
  free: { title: 'Free packet', packets: [{ x: -10, y: 0, sigma: 0.9, kx: 3, ky: 0 }], shapes: [] },
  crossing: {
    title: 'Two waves crossing',
    packets: [{ x: -9, y: -6, sigma: 1.8, kx: 4, ky: 2.7 }, { x: -9, y: 6, sigma: 1.8, kx: 4, ky: -2.7 }],
    shapes: [],
  },
};
export const WAVE_PRESET_ORDER = ['slits', 'tunnel', 'bowl', 'corral', 'crossing', 'free'];

export interface WaveChallenge extends WaveExperiment {
  title: string;
  goal: string;
  /** Where the probability is judged. */
  window: Rect;
}

const HALF = SHEET / 2;
/** Tunnel: this much more has to get through than a classical particle of the packet would. */
export const TUNNEL_SHARE = 0.2;
/** Trap: this much has to be in the box after TRAP_TIME, from a packet with at least TRAP_ENERGY of kinetic energy. */
export const TRAP_SHARE = 0.8;
export const TRAP_TIME = 5;
export const TRAP_ENERGY = eV(0.3);
/** Fringes: hits needed beyond the wall. */
export const FRINGE_HITS = 300;

export const WAVE_CHALLENGES: Record<string, WaveChallenge> = {
  tunnel: {
    title: 'Through the wall',
    goal: 'Get at least 20 % of a packet through a wall that is higher than its energy.',
    packets: [{ x: -9, y: 0, sigma: 1.2, kx: 3, ky: 0 }],
    shapes: [wall(eV(1), 0, 8)],
    window: { x0: 2, y0: -HALF, x1: HALF, y1: HALF },
  },
  trap: {
    title: 'Trap it',
    goal: 'Keep at least 80 % of a moving packet inside the square, from the start until 43 fs.',
    packets: [{ x: 0, y: 0, sigma: 1.2, kx: 4, ky: 0 }],
    shapes: [],
    window: { x0: -6, y0: -6, x1: 6, y1: 6 },
  },
  fringes: {
    title: 'Two ways at once',
    goal: 'Cut two slits into the wall and collect at least 300 hits behind it that show stripes.',
    packets: [SLIT_PACKET],
    shapes: [SOLID],
    window: { x0: 2, y0: -HALF, x1: HALF, y1: HALF },
  },
};
export const WAVE_CHALLENGE_ORDER = ['tunnel', 'trap', 'fringes'];
