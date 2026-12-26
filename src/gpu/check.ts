import * as THREE from 'three/webgpu';
import type { FieldSources } from '../physics/vectors/types';
import { GpuSwarm, type SwarmGun } from './gpuSwarm';
import { FlowTracers } from './flowTracers';
import { FieldSampler } from './fieldSampler';
import { waveCheck } from './waveCheck';
import { lensCheck, lightCheck, warpCheck } from './relativityCheck';
import { sheetCheck } from './sheetCheck';
import { gpuMemory } from '../render/gpuMemory';
import { makeFloorGrid } from '../render/floorGrid';
import {
  BORIS_CASES,
  BOUNDS,
  EMISSION_CASE,
  FIELD_CASES,
  GRID_CASE,
  OUR,
  REVERSAL_CASES,
  TRACER_CASES,
  type GpuCheckResult,
  type ParticleSnapshot,
  type SwarmDump,
} from './checkCases';

/**
 * GPU harness (gpu-check.html): runs the GPU kernels on the cases in checkCases.ts and publishes
 * the raw results on window.__gpuCheck. The comparison with the CPU solvers and closed forms
 * happens in the Playwright specs (tests/gpu/), in float64. Needs nothing from the main app.
 */

declare global {
  interface Window {
    __gpuCheck?: GpuCheckResult;
    __gpuDemo?: () => Promise<void>;
  }
}

const EMPTY: FieldSources = { charges: [], wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0] };

async function snapshot(swarm: GpuSwarm, n: number, step: number): Promise<ParticleSnapshot> {
  const ps = await swarm.read(n);
  return { step, pos: ps.map((p) => p.pos), u: ps.map((p) => p.u), alive: ps.map((p) => p.alive) };
}

async function dump(swarm: GpuSwarm): Promise<SwarmDump> {
  const ps = await swarm.read(swarm.count);
  return { pos: ps.map((p) => p.pos), u: ps.map((p) => p.u), age: ps.map((p) => p.age), alive: ps.map((p) => p.alive), qm: ps.map((p) => p.qm) };
}

/** A small sequential LUT (dark blue → amber → pale yellow) so the harness exercises the colour-map path. */
function harnessLut(): THREE.DataTexture {
  const stops = [
    [0.02, 0.03, 0.12],
    [0.25, 0.1, 0.45],
    [0.85, 0.35, 0.15],
    [1.0, 0.85, 0.45],
    [1.0, 1.0, 0.9],
  ];
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(x));
    const t = x - k;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(255 * (stops[k]![c]! * (1 - t) + stops[k + 1]![c]! * t));
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Sources with the maximum number of charges and wires, for timing. */
function busySources(): FieldSources {
  const src: FieldSources = { charges: [], wires: [], uniformE: [0.002, 0, 0], uniformB: [0, 0, 0.02] };
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    src.charges.push({ pos: [7 * Math.cos(a), 7 * Math.sin(a), (i % 3) - 1], q: i % 2 ? 1 : -1, radius: 0.4 });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    src.wires.push({ point: [4 * Math.cos(a), 4 * Math.sin(a), 0], dir: [0.2 * Math.sin(a), 0, 1], current: i % 2 ? 2 : -2, radius: 0.3 });
  }
  return src;
}

const BUSY_GUNS: SwarmGun[] = [
  { pos: [-10, 0, 0], dir: [1, 0, 0], speed: 0.5, q: 1, m: 1, spread: 0.1 },
  { pos: [10, 2, 0], dir: [-1, 0, 0], speed: 0.4, q: -1, m: 0.5, spread: 0.2 },
  { pos: [0, -10, 2], dir: [0, 1, 0], speed: 0.6, q: 1, m: 2, spread: 0.05 },
  { pos: [0, 10, -2], dir: [0, -1, 0.1], speed: 0.3, q: -1, m: 1, spread: 0.3 },
];

async function leakCheck(renderer: THREE.WebGPURenderer, lut: THREE.Texture): Promise<GpuCheckResult['leaks']> {
  const target = new THREE.RenderTarget(64, 64);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 40);
  // The harness's own target and LUT live across the cycles: allocate them before the baseline.
  renderer.initRenderTarget(target);
  renderer.initTexture(lut);
  const before = gpuMemory(renderer);
  const cycles = 3;
  for (let i = 0; i < cycles; i++) {
    const swarm = new GpuSwarm(renderer, { side: 32, colormap: i === 0 ? null : lut });
    const tracers = new FlowTracers(renderer, { side: 16, colormap: i === 1 ? null : lut });
    const sampler = new FieldSampler(renderer);
    const src = busySources();
    swarm.setFields(src, OUR);
    swarm.setGuns(BUSY_GUNS);
    tracers.setFields(src, OUR);
    sampler.setFields(src, OUR);
    swarm.step(70, 0.25);
    swarm.setQuality(2); // reallocation must free the old buffers, kernel and material
    swarm.step(5, 0.25);
    tracers.update(1 / 60);
    tracers.setField('B');
    tracers.update(1 / 60);
    await sampler.sample([[1, 2, 3]]);
    const scene = new THREE.Scene();
    scene.add(swarm.points, tracers.points);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    await swarm.read(4);
    await tracers.read(4);
    swarm.dispose();
    tracers.dispose();
    sampler.dispose();
  }
  const after = gpuMemory(renderer);
  target.dispose();
  return { before, after, cycles };
}

/** Renders the floor grid in a region group placed at `center` with scale `s`, the camera placed to match. */
async function renderGrid(renderer: THREE.WebGPURenderer, center: [number, number, number], s: number): Promise<number[]> {
  const { size, halfSize, camera: c } = GRID_CASE;
  const target = new THREE.RenderTarget(size, size, { type: THREE.UnsignedByteType });
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.position.set(...center);
  root.scale.setScalar(s);
  const grid = makeFloorGrid(halfSize);
  root.add(grid);
  scene.add(root);
  const world = (p: [number, number, number]) => new THREE.Vector3(center[0] + s * p[0], center[1] + s * p[1], center[2] + s * p[2]);
  const camera = new THREE.PerspectiveCamera(c.fov, 1, c.near * s, c.far * s);
  camera.position.copy(world(c.pos));
  camera.lookAt(world(c.target));
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  const px = (await renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size)) as Uint8Array;
  grid.geometry.dispose();
  (grid.material as THREE.Material).dispose();
  target.dispose();
  return Array.from(px);
}

/** Leaving a mode disposes its GPU systems while a read may still be on its way: both must settle quietly. */
async function disposeWhileReading(renderer: THREE.WebGPURenderer): Promise<GpuCheckResult['readAfterDispose']> {
  const swarm = new GpuSwarm(renderer, { side: 8, bounds: BOUNDS });
  const tracers = new FlowTracers(renderer, { side: 8, bounds: BOUNDS });
  swarm.setFields(TRACER_CASES.E, OUR);
  tracers.setFields(TRACER_CASES.E, OUR);
  swarm.step(1, 0.25);
  tracers.update(1 / 60);
  const pending = Promise.allSettled([swarm.read(16), tracers.read(16)]);
  swarm.dispose();
  tracers.dispose();
  const late = Promise.allSettled([swarm.read(16), tracers.read(16)]);
  const outcome = (r: PromiseSettledResult<unknown[]>): string => (r.status === 'fulfilled' ? `${r.value.length} slots` : String(r.reason));
  return { pending: (await pending).map(outcome), late: (await late).map(outcome) };
}

/** Saves: a swarm restored from a capture, against the one it was taken from. */
async function resumeCheck(renderer: THREE.WebGPURenderer): Promise<GpuCheckResult['resume']> {
  const make = (side: number): GpuSwarm => {
    const s = new GpuSwarm(renderer, { side, maxAge: 100, bounds: BOUNDS });
    s.setFields(busySources(), OUR);
    s.setGuns(BUSY_GUNS);
    return s;
  };
  const a = make(24);
  a.step(700, 0.25); // past one emission cycle (400 steps)
  const saved = structuredClone(await a.capture());
  const b = make(32);
  b.step(50, 0.25);
  const before = b.side;
  b.restore(saved);
  const restored = b.side;
  a.step(200, 0.25);
  b.step(200, 0.25);
  const [pa, pb] = await Promise.all([a.read(a.count), b.read(b.count)]);
  const time: [number, number] = [a.time, b.time];
  b.setQuality(1);
  const sameQuality = b.side;
  const accepted = [null, {}, { ...saved, side: 25 }, { ...saved, pos: saved.pos.slice(4) }, { ...saved, time: NaN }].map((x) => b.restore(x));
  b.setQuality(2);
  const otherQuality = b.side;
  a.dispose();
  b.dispose();
  return {
    differing: pa.filter((p, i) => JSON.stringify(p) !== JSON.stringify(pb[i])).length,
    alive: pa.filter((p) => p.alive).length,
    born: pa.filter((p) => p.alive && p.age < 50).length, // 200 steps of 0.25
    time,
    sides: { before, restored, sameQuality, otherQuality },
    accepted,
  };
}

async function run(): Promise<Omit<GpuCheckResult, 'wave' | 'light' | 'warp' | 'lens' | 'veil'>> {
  const part = new URLSearchParams(location.search).get('part');
  if (part === 'light' || part === 'warp') {
    const renderer = new THREE.WebGPURenderer({ antialias: false });
    await renderer.init();
    return { ready: true, ...(part === 'light' ? { light: await lightCheck(renderer) } : { warp: await warpCheck(renderer) }) } as GpuCheckResult;
  }
  if (part === 'lens') {
    const renderer = new THREE.WebGPURenderer({ antialias: false });
    await renderer.init();
    return { ready: true, lens: await lensCheck(renderer) } as GpuCheckResult;
  }
  if (part === 'veil') {
    const renderer = new THREE.WebGPURenderer({ antialias: false });
    await renderer.init();
    return { ready: true, veil: await sheetCheck(renderer) } as GpuCheckResult;
  }
  if (part === 'wave') {
    const renderer = new THREE.WebGPURenderer({ antialias: false });
    await renderer.init();
    return { ready: true, wave: await waveCheck(renderer) } as GpuCheckResult;
  }
  // An off-DOM canvas: the checks render only into float targets.
  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), powerPreference: 'high-performance' });
  await renderer.init();
  const adapter = (renderer.backend as unknown as { device: GPUDevice }).device.adapterInfo;
  const rendererName = `WebGPU ${adapter.vendor} ${adapter.architecture}`.trim();
  const lut = harnessLut();

  const leaks = await leakCheck(renderer, lut);

  // Field samples
  const sampler = new FieldSampler(renderer);
  const fields: GpuCheckResult['fields'] = [];
  for (const c of FIELD_CASES) {
    sampler.setFields(c.src, c.k);
    const s = await sampler.sample(c.points);
    fields.push({ name: c.name, ...s });
  }
  sampler.dispose();

  // Boris trajectories from explicit initial states
  const swarm = new GpuSwarm(renderer, { side: 8, maxAge: 1e9, bounds: BOUNDS });
  const boris: GpuCheckResult['boris'] = [];
  for (const c of BORIS_CASES) {
    swarm.setFields(c.src, c.k);
    swarm.setGuns([]);
    swarm.setParticles(c.particles);
    const snapshots: ParticleSnapshot[] = [await snapshot(swarm, c.particles.length, 0)];
    let done = 0;
    for (const n of c.checkpoints) {
      swarm.step(n - done, c.dt);
      done = n;
      snapshots.push(await snapshot(swarm, c.particles.length, n));
    }
    boris.push({ name: c.name, snapshots });
  }

  const reversal: GpuCheckResult['reversal'] = [];
  for (const r of REVERSAL_CASES) {
    const c = BORIS_CASES.find((b) => b.name === r.name)!;
    swarm.setFields(c.src, c.k);
    swarm.setParticles(c.particles);
    const start = await snapshot(swarm, c.particles.length, 0);
    swarm.step(r.steps, c.dt);
    swarm.step(r.steps, -c.dt);
    const end = await snapshot(swarm, c.particles.length, 2 * r.steps);
    reversal.push({ name: r.name, steps: r.steps, start, end });
  }
  swarm.dispose();

  // Emission in empty space, twice with one split of the steps and once with another.
  const E = EMISSION_CASE;
  const mk = (): GpuSwarm => {
    const s = new GpuSwarm(renderer, { side: E.side, maxAge: E.maxAge, bounds: BOUNDS });
    s.setFields(EMPTY, OUR);
    s.setGuns(E.guns);
    return s;
  };
  const sa = mk();
  for (const n of E.chunksA) sa.step(n, E.dt);
  const a = await dump(sa);
  const time = sa.time;
  sa.reset();
  for (const n of E.chunksA) sa.step(n, E.dt);
  const aRepeat = await dump(sa);
  sa.dispose();
  const sb = mk();
  for (const n of E.chunksB) sb.step(n, E.dt);
  const b = await dump(sb);
  sb.dispose();

  // Flow tracers: one frame of motion after 30 frames of warm-up
  const tracers: GpuCheckResult['tracers'] = [];
  const tr = new FlowTracers(renderer, { side: TRACER_CASES.side, speed: TRACER_CASES.speed, bounds: BOUNDS });
  for (const field of ['E', 'B'] as const) {
    tr.setFields(TRACER_CASES[field], OUR);
    tr.setField(field);
    tr.reset();
    const dt = 1 / 60;
    for (let i = 0; i < 30; i++) tr.update(dt);
    const before = (await tr.read(tr.count)).map((s) => ({ pos: s.pos, age: s.age }));
    tr.update(dt);
    const after = (await tr.read(tr.count)).map((s) => ({ pos: s.pos, age: s.age }));
    tracers.push({ field, dt, before, after });
  }
  tr.dispose();

  // Timing (only meaningful on a real GPU): 16k live particles, 16 charges + 8 wires, 20 substeps
  // per frame. Every slot holds a live particle, so no slot skips the Boris work.
  const frames = Number(new URLSearchParams(location.search).get('frames') ?? 4);
  const big = new GpuSwarm(renderer, { side: 128, maxAge: 1e9, bounds: 1e3 });
  const busy = busySources();
  big.setFields(busy, OUR);
  const rnd = (i: number, k: number): number => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
  big.setParticles(
    Array.from({ length: big.count }, (_, i) => ({
      pos: [rnd(i, 1) * 10, rnd(i, 2) * 10, rnd(i, 3) * 10],
      u: [rnd(i, 4) * 0.5, rnd(i, 5) * 0.5, rnd(i, 6) * 0.5],
      q: 1,
      m: 1,
    })),
  );
  big.step(20, 0.25);
  await big.read(1);
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) big.step(20, 0.25);
  await big.read(1);
  const msPerFrame = (performance.now() - t0) / Math.max(frames, 1);

  const particles = big.count;
  big.dispose();

  const readAfterDispose = await disposeWhileReading(renderer);
  const resume = await resumeCheck(renderer);

  return {
    ready: true,
    renderer: rendererName,
    fields,
    boris,
    reversal,
    emission: { time, a, b, aRepeat },
    tracers,
    leaks,
    readAfterDispose,
    resume,
    timing: { particles, substeps: 20, frames, msPerFrame },
    grid: {
      size: GRID_CASE.size,
      identity: await renderGrid(renderer, [0, 0, 0], 1),
      moved: await renderGrid(renderer, GRID_CASE.moved.center, GRID_CASE.moved.worldPerUnit),
    },
  };
}

/** A picture to look at: four beams in a field of 16 charges and 8 wires, plus E tracers. */
async function demo(): Promise<void> {
  const canvas = document.getElementById('gl') as HTMLCanvasElement;
  canvas.style.display = 'block';
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
  await renderer.init();
  renderer.setPixelRatio(1);
  renderer.setSize(960, 540, false);
  const lut = harnessLut();
  const busy = busySources();
  const swarm = new GpuSwarm(renderer, { side: 128, maxAge: 120, colormap: lut, pointSize: 2 });
  swarm.setFields(busy, OUR);
  swarm.setGuns(BUSY_GUNS);
  swarm.setBetaRange(0, 0.8);
  swarm.step(240, 0.25);
  const tracers = new FlowTracers(renderer, { side: 64, colormap: lut, logRange: [-3, -0.5] });
  tracers.setFields(busy, OUR);
  tracers.setIntensity(0.6);
  for (let i = 0; i < 40; i++) tracers.update(1 / 30);
  const scene = new THREE.Scene();
  scene.add(swarm.points, tracers.points);
  const camera = new THREE.PerspectiveCamera(45, 960 / 540, 0.1, 200);
  camera.position.set(0, -26, 22);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
  await swarm.read(1);
}

window.__gpuDemo = demo;

run()
  .then((r) => {
    window.__gpuCheck = r as GpuCheckResult;
  })
  .catch((e: unknown) => {
    console.error(e);
    window.__gpuCheck = { ready: true, error: String(e instanceof Error ? e.stack ?? e.message : e) } as GpuCheckResult;
  });

