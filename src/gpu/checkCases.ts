import type { WaveObservation } from '../physics/quantum/backend';
import type { GpuMemory } from '../render/gpuMemory';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources, ParticleState } from '../physics/vectors/types';
import type { SwarmGun } from './gpuSwarm';
import type { LightCheck, LensCheck, WarpCheck } from './relativityCases';
import type { SheetCheck } from './sheetCases';

/**
 * Small known cases for the CPU-vs-GPU cross-checks. Shared by the harness page (gpu-check.html,
 * browser) and the Playwright specs (Node), so both sides run exactly the same inputs.
 *
 * Every number the GPU receives directly (positions, radii, charges, currents, dt, initial states,
 * sample points) is rounded to float32 here, so the CPU (float64) sees the very same inputs and the
 * comparison measures only the GPU's arithmetic, not input rounding.
 */

const f = Math.fround;
const v3 = (x: number, y: number, z: number): Vec3 => [f(x), f(y), f(z)];
const unit = (x: number, y: number, z: number): Vec3 => {
  const n = Math.hypot(x, y, z);
  return v3(x / n, y / n, z / n);
};

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDir(r: () => number): [number, number, number] {
  const z = 2 * r() - 1;
  const a = 2 * Math.PI * r();
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}

export const OUR: Constants = { eps0: 1, c: 1 };
export const BOUNDS = 12;

const ZERO: Vec3 = [0, 0, 0];

/** Three charges (one far from the origin), a vertical and an oblique wire, uniform E and B. */
export const MIXED_SOURCES: FieldSources = {
  charges: [
    { pos: v3(1.5, -2, 0.5), q: 3, radius: 0.6 },
    { pos: v3(-3.25, 1, -1.5), q: -2, radius: 0.4 },
    { pos: v3(7.3, 8.1, -6.7), q: 0.5, radius: 0.25 },
  ],
  wires: [
    { point: v3(-2, -3, 0), dir: [0, 0, 1], current: 4, radius: 0.3 },
    // Axis through (1, 0, 2); `point` is given 9 cm further along it, to exercise the re-anchoring.
    { point: v3(7, 6, -1), dir: unit(2, 2, -1), current: -2.5, radius: 0.5 },
  ],
  uniformE: v3(0.01, -0.02, 0.005),
  uniformB: v3(0.03, 0, -0.01),
};

function mixedPoints(seed: number, nRandom: number, special: boolean): Vec3[] {
  const r = rng(seed);
  const pts: Vec3[] = [];
  for (let i = 0; i < nRandom; i++) pts.push(v3((2 * r() - 1) * BOUNDS, (2 * r() - 1) * BOUNDS, (2 * r() - 1) * BOUNDS));
  if (!special) return pts;
  for (const c of MIXED_SOURCES.charges) {
    pts.push([...c.pos]); // centre: E contribution exactly 0
    for (const s of [0.3, 0.95, 1.05, 2]) {
      const d = randomDir(r);
      pts.push(v3(c.pos[0] + s * c.radius * d[0], c.pos[1] + s * c.radius * d[1], c.pos[2] + s * c.radius * d[2]));
    }
  }
  for (const w of MIXED_SOURCES.wires) {
    const len = Math.hypot(...w.dir);
    const s: Vec3 = [w.dir[0] / len, w.dir[1] / len, w.dir[2] / len];
    // two unit vectors ⊥ s
    const h: Vec3 = Math.abs(s[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1n: Vec3 = [s[1] * h[2] - s[2] * h[1], s[2] * h[0] - s[0] * h[2], s[0] * h[1] - s[1] * h[0]];
    const l1 = Math.hypot(...e1n);
    const e1: Vec3 = [e1n[0] / l1, e1n[1] / l1, e1n[2] / l1];
    const e2: Vec3 = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    for (const rho of [0, 0.5, 0.99, 1.01, 3]) {
      const t = (2 * r() - 1) * 4; // along the axis
      const a = 2 * Math.PI * r();
      const off = rho * w.radius;
      pts.push(
        v3(
          w.point[0] + t * s[0] + off * (Math.cos(a) * e1[0] + Math.sin(a) * e2[0]),
          w.point[1] + t * s[1] + off * (Math.cos(a) * e1[1] + Math.sin(a) * e2[1]),
          w.point[2] + t * s[2] + off * (Math.cos(a) * e1[2] + Math.sin(a) * e2[2]),
        ),
      );
    }
  }
  return pts;
}

export interface FieldCase {
  name: string;
  src: FieldSources;
  k: Constants;
  points: Vec3[];
}

const DIPOLE: FieldSources = {
  charges: [
    { pos: v3(-1, 0, 0), q: 2, radius: 0.3 },
    { pos: v3(1, 0, 0), q: -2, radius: 0.3 },
  ],
  wires: [],
  uniformE: ZERO,
  uniformB: ZERO,
};

function dipolePlanePoints(): Vec3[] {
  const r = rng(7);
  const pts: Vec3[] = [];
  // On the symmetry plane x = 0, φ = 0 and E ∥ x̂ exactly: the worst case for cancellation.
  for (let i = 0; i < 40; i++) pts.push(v3(0, (2 * r() - 1) * 6, (2 * r() - 1) * 6));
  for (let i = 0; i < 20; i++) pts.push(v3((r() < 0.5 ? -1 : 1) * 1e-3, (2 * r() - 1) * 6, (2 * r() - 1) * 6));
  return pts;
}

export const FIELD_CASES: FieldCase[] = [
  { name: 'mixed', src: MIXED_SOURCES, k: OUR, points: mixedPoints(1, 160, true) },
  // "What if?" constants: ε₀ = 2.5, c = 0.5, so μ₀ = 1/(ε₀·c²) = 1.6.
  { name: 'what-if', src: MIXED_SOURCES, k: { eps0: 2.5, c: 0.5 }, points: mixedPoints(2, 40, true) },
  { name: 'dipole-plane', src: DIPOLE, k: OUR, points: dipolePlanePoints() },
];

export interface BorisCase {
  name: string;
  src: FieldSources;
  k: Constants;
  dt: number;
  /** Total step counts at which the state is compared (ascending). */
  checkpoints: number[];
  /** Initial states; `u` is already the staggered u(−dt/2), so neither side calls borisInit. */
  particles: ParticleState[];
}

const onlyB = (B: Vec3): FieldSources => ({ charges: [], wires: [], uniformE: ZERO, uniformB: B });

const relB = v3(0.1, 0.2, 0.4);
const relU = ((): Vec3 => {
  // |u⊥| = 2 (β ≈ 0.89, γ ≈ 2.24) perpendicular to B, plus u∥ = 0.05 along B̂.
  const b = Math.hypot(...relB);
  const bh = [relB[0] / b, relB[1] / b, relB[2] / b];
  const p = [0, relB[2], -relB[1]]; // B × x̂
  const pn = Math.hypot(p[0]!, p[1]!, p[2]!);
  return v3(
    (2 * p[0]!) / pn + 0.05 * bh[0]!,
    (2 * p[1]!) / pn + 0.05 * bh[1]!,
    (2 * p[2]!) / pn + 0.05 * bh[2]!,
  );
})();

export const BORIS_CASES: BorisCase[] = [
  {
    // Non-relativistic gyration: R = m·|u⊥|/(|q|·B) = 2 cm, ω·dt = 0.1, 600 steps ≈ 9.5 turns.
    name: 'cyclotron',
    src: onlyB(v3(0, 0, 0.05)),
    k: OUR,
    dt: f(2),
    checkpoints: [1, 10, 100, 600],
    particles: [{ pos: v3(1, 0.5, 0.25), u: v3(0.1, 0, 0.004), q: 1, m: 1 }],
  },
  {
    // Relativistic gyration about an oblique B, negative charge: R ≈ 4.4 cm, ω·dt ≈ 0.051.
    name: 'cyclotron-relativistic',
    src: onlyB(relB),
    k: OUR,
    dt: f(0.25),
    checkpoints: [1, 10, 100, 600],
    particles: [{ pos: v3(0.5, -1, 0.3), u: relU, q: -1, m: 1 }],
  },
  {
    // Uniform E only: hyperbolic motion, u grows linearly; γ goes from 1.04 to 2.4.
    name: 'hyperbolic',
    src: { charges: [], wires: [], uniformE: v3(0.1, 0, 0), uniformB: ZERO },
    k: OUR,
    dt: f(0.05),
    checkpoints: [1, 10, 100, 440],
    particles: [{ pos: v3(-10, -2, 0), u: v3(0, 0.3, 0), q: 1, m: 1 }],
  },
  {
    // Crossed fields: cycloid drifting with E × B/B² = 0.2·c along +x.
    name: 'ExB',
    src: { charges: [], wires: [], uniformE: v3(0, 0.02, 0), uniformB: v3(0, 0, 0.1) },
    k: OUR,
    dt: f(0.2),
    checkpoints: [1, 10, 100, 500],
    particles: [{ pos: v3(-10, 1, 0), u: v3(0, 0, 0), q: 1, m: 1 }],
  },
  {
    // Bound orbit around a ball charge (a ≈ 2.76 cm, e ≈ 0.09, period ≈ 72), ~2.8 turns.
    name: 'kepler',
    src: { charges: [{ pos: v3(0, 0, 0), q: 20, radius: 0.3 }], wires: [], uniformE: ZERO, uniformB: ZERO },
    k: OUR,
    dt: f(0.1),
    checkpoints: [1, 10, 100, 1000, 2000],
    particles: [{ pos: v3(3, 0, 0), u: v3(0, 0.22, 0.02), q: -1, m: 10 }],
  },
  {
    // Inside a uniformly charged ball the force is harmonic: an ellipse that never leaves the ball.
    name: 'inside-ball',
    src: { charges: [{ pos: v3(0.5, -0.5, 0.25), q: 5, radius: 1.5 }], wires: [], uniformE: ZERO, uniformB: ZERO },
    k: OUR,
    dt: f(0.1),
    checkpoints: [1, 10, 100, 1000],
    particles: [{ pos: v3(1.5, -0.5, 0.25), u: v3(0, 0.08, 0.03), q: -1, m: 2 }],
  },
  {
    // Heavy particles flying through all source kinds at once (gentle deflections, no close passes).
    name: 'flyby',
    src: MIXED_SOURCES,
    k: OUR,
    dt: f(0.1),
    checkpoints: [1, 10, 100, 600],
    particles: [
      { pos: v3(-11, 0.5, 0.2), u: v3(0.25, 0.02, -0.01), q: 1, m: 30 },
      { pos: v3(-11, -6, 4), u: v3(0.3, 0.1, -0.05), q: -1, m: 20 },
    ],
  },
];

/** Forward n steps, then n steps with −dt, on the GPU only. */
export const REVERSAL_CASES: { name: string; steps: number }[] = [
  { name: 'cyclotron-relativistic', steps: 600 },
  { name: 'kepler', steps: 1000 },
  { name: 'flyby', steps: 600 },
];

/** Emission in empty space: straight lines from the guns, so every particle's state is predictable. */
export const EMISSION_CASE = {
  side: 32,
  maxAge: 40,
  dt: 0.25,
  /** Two runs with different splits of the same 300 steps. */
  chunksA: [37, 64, 100, 99],
  chunksB: [300],
  guns: [
    { pos: [-6, 0, 0], dir: [1, 0.2, 0], speed: 0.6, q: 1, m: 1, spread: 0.25 },
    { pos: [5, 4, -2], dir: [-1, -1, 0.5], speed: 0.3, q: -2, m: 3, spread: 0 },
  ] as SwarmGun[],
};

export const TRACER_CASES = {
  side: 32,
  speed: 2,
  E: { charges: [{ pos: [0, 0, 0] as Vec3, q: 2, radius: 0.5 }], wires: [], uniformE: ZERO, uniformB: ZERO } as FieldSources,
  B: { charges: [], wires: [{ point: [0, 0, 0] as Vec3, dir: [0, 0, 1] as Vec3, current: 3, radius: 0.4 }], uniformE: ZERO, uniformB: ZERO } as FieldSources,
};

export interface ParticleSnapshot {
  step: number;
  pos: Vec3[];
  u: Vec3[];
  alive: boolean[];
}

export interface SwarmDump {
  pos: Vec3[];
  u: Vec3[];
  age: number[];
  alive: boolean[];
  qm: number[];
}

/** The wave solver against the float64 one (`src/gpu/waveCheck.ts`). Distances are relative, ‖a − b‖/‖b‖. */
export interface WaveCheck {
  agreement: {
    n: number;
    steps: number;
    psi: number;
    lost: number;
    gpu: WaveObservation;
    cpu: WaveObservation;
    /** Numbers that differ between one batch of steps and the same steps one by one. */
    batching: number;
  }[];
  /** A few changed rows of the potential: how much they matter, and numbers that differ from uploading all rows. */
  paint: { effect: number; differing: number };
  reversal: { steps: number; distance: number };
  /** Norm minus its start and relative change of the energy per particle, at four times up to `steps`. */
  drift: { steps: number; start: number; norm: number[]; energy: number[] };
  msPerStep: number;
  leaks: { before: GpuMemory; after: GpuMemory };
}

export interface GpuCheckResult {
  /** Only on `gpu-check.html?part=wave`, which runs nothing else. */
  wave: WaveCheck;
  /** Only on `?part=light` and `?part=warp`, likewise. */
  light: LightCheck;
  warp: WarpCheck;
  lens: LensCheck;
  /** Only on `?part=veil`. */
  veil: SheetCheck;
  ready: boolean;
  error?: string;
  renderer: string;
  fields: { name: string; E: Vec3[]; B: Vec3[]; phi: number[] }[];
  boris: { name: string; snapshots: ParticleSnapshot[] }[];
  reversal: { name: string; steps: number; start: ParticleSnapshot; end: ParticleSnapshot }[];
  emission: { time: number; a: SwarmDump; b: SwarmDump; aRepeat: SwarmDump };
  tracers: {
    field: 'E' | 'B';
    dt: number;
    before: { pos: Vec3; age: number }[];
    after: { pos: Vec3; age: number }[];
  }[];
  leaks: {
    before: GpuMemory;
    after: GpuMemory;
    cycles: number;
  };
  /** What became of reads that were under way when their owner was disposed, and of reads made after it. */
  readAfterDispose: { pending: string[]; late: string[] };
  /** A beam captured, restored into a swarm of another size, and both run on: slots that differ in any number. */
  resume: {
    differing: number;
    alive: number;
    /** Particles younger than the time since the capture. */
    born: number;
    time: [number, number];
    sides: { before: number; restored: number; sameQuality: number; otherQuality: number };
    accepted: boolean[];
  };
  timing: { particles: number; substeps: number; frames: number; msPerFrame: number };
  /** The floor grid rendered at the sandbox placement and at GRID_CASE.moved (RGBA bytes, row-major). */
  grid: { size: number; identity: number[]; moved: number[] };
}

/**
 * Floor grid placement check: the same grid and camera (in the region's local cm) rendered with the region
 * group at the identity and moved and scaled. A grid drawn in the region's own coordinates gives the same
 * picture; one drawn in world coordinates does not.
 */
export const GRID_CASE = {
  size: 96,
  halfSize: 12,
  camera: { pos: [15, 13, 19] as Vec3, target: [0, 0, 0] as Vec3, fov: 42, near: 0.05, far: 400 },
  moved: { center: [40, -3, -25] as Vec3, worldPerUnit: 0.5 },
};
