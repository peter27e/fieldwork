import * as THREE from 'three/webgpu';
import { GpuWave } from './waveSolver';
import { gpuMemory } from '../render/gpuMemory';
import { CpuWave, interleave, type WaveObservation } from '../physics/quantum/backend';
import { absorbingLayer, createWave2D, setPackets, type Packet, type Rect } from '../physics/quantum/wave2d';
import type { WaveCheck } from './checkCases';

/**
 * The wave solver on small and full grids, next to the float64 solver of `src/physics/quantum/`. Differences are formed here in float64,
 * because a wave is too large to hand over; the specs in `tests/gpu/wave.spec.ts` judge them.
 */

const DT = 1 / 256;
/** The wave lab's cells; the sheet is smaller on a smaller grid. */
const CELL = 48 / 512;
const WINDOW: Rect = { x0: 0, y0: -1.5, x1: 3, y1: 1.5 };

function packet(L: number): Packet {
  return { x: -L / 8, y: 0.03 * L, sigma: L / 16, kx: 6, ky: 1.5 };
}

/** A wall with a gap, a smooth well and a ramp: nothing symmetric, so swapped or shifted axes show. */
function medium(n: number, L: number): Float64Array {
  const V = new Float64Array(n * n);
  for (let j = 0; j < n * n; j++) {
    const ix = j % n;
    const iy = Math.floor(j / n);
    const x = ((ix - n / 2) * L) / n;
    const y = ((iy - n / 2) * L) / n;
    if (ix >= n * 0.55 && ix < n * 0.55 + 4 && Math.abs(iy - n * 0.52) > n / 32) V[j] = 25;
    V[j]! += -4 * Math.exp(-((x + L / 8) ** 2 + (y - L / 8) ** 2) / (L / 12) ** 2) + 0.4 * Math.sin((2 * Math.PI * (x + 2 * y)) / L);
  }
  return V;
}

/** Relative distance ‖a − b‖/‖b‖. */
function distance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let d = 0;
  let s = 0;
  for (let j = 0; j < b.length; j++) {
    d += (a[j]! - b[j]!) ** 2;
    s += b[j]! ** 2;
  }
  return Math.sqrt(d / s);
}

const differing = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let c = 0;
  for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) c++;
  return c;
};

export async function waveCheck(renderer: THREE.WebGPURenderer): Promise<WaveCheck> {
  const agreement: WaveCheck['agreement'] = [];
  for (const [n, steps] of [[32, 200], [64, 200], [128, 100], [256, 40], [512, 12]] as const) {
    const L = n * CELL;
    const V = medium(n, L);
    const W = absorbingLayer(n, L, L / 6, 20);
    const w = createWave2D(n, L);
    setPackets(w, [packet(L)]);
    const start = interleave(w);
    const cpu = new CpuWave(n, L, DT);
    const gpu = new GpuWave(renderer, n, L, DT);
    for (const b of [cpu, gpu]) {
      b.setMedium(V, W);
      b.load(start, null);
      b.step(steps);
    }
    const [a, b] = [await gpu.read(), await cpu.read()];
    const [oa, ob] = [await gpu.observe(WINDOW, true), await cpu.observe(WINDOW)];
    gpu.load(start, null);
    for (let i = 0; i < steps; i++) gpu.step(1);
    const single = await gpu.read();
    agreement.push({
      n,
      steps,
      psi: distance(a.psi, b.psi),
      lost: distance(a.lost, b.lost),
      gpu: oa,
      cpu: ob,
      batching: differing(a.psi, single.psi) + differing(a.lost, single.lost),
    });
    gpu.dispose();
  }

  // a change of some rows of the potential, uploaded alone, does the same as uploading everything
  const paint = await (async () => {
    const n = 128;
    const L = n * CELL;
    const w = createWave2D(n, L);
    setPackets(w, [packet(L)]);
    const start = interleave(w);
    const V = medium(n, L);
    const gpu = new GpuWave(renderer, n, L, DT);
    const run = async (edit: () => void): Promise<ArrayLike<number>> => {
      gpu.setMedium(V, null);
      gpu.load(start, null);
      gpu.step(5);
      edit();
      gpu.step(20);
      return (await gpu.read()).psi;
    };
    const before = await run(() => {});
    const changed = V.slice();
    for (let j = 40 * n; j < 60 * n; j++) changed[j]! += 10;
    const rows = await run(() => gpu.setMedium(changed, null, [40, 59]));
    const whole = await run(() => gpu.setMedium(changed, null));
    gpu.dispose();
    return { effect: distance(rows, before), differing: differing(rows, whole) };
  })();

  // without an absorbing edge: forwards and back, and the drift of the norm over a long run
  const reversal = { steps: 300, distance: 0 };
  const drift: WaveCheck['drift'] = { steps: 4000, start: 0, norm: [], energy: [] };
  {
    const n = 512;
    const L = n * CELL;
    const V = medium(n, L);
    const w = createWave2D(n, L);
    setPackets(w, [{ x: -10, y: 1, sigma: 2, kx: 6, ky: 1 }]);
    const start = interleave(w);
    const gpu = new GpuWave(renderer, n, L, DT);
    gpu.setMedium(V, null);
    gpu.load(start, null);
    const energy = (o: WaveObservation): number => (o.kinetic! + o.potential) / o.norm;
    const first = await gpu.observe(null, true);
    drift.start = first.norm;
    gpu.step(reversal.steps);
    gpu.step(-reversal.steps);
    reversal.distance = distance((await gpu.read()).psi, start);
    gpu.load(start, null);
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < 20; i++) gpu.step(drift.steps / 80);
      const o = await gpu.observe(null, true);
      drift.norm.push(o.norm - first.norm);
      drift.energy.push(energy(o) / energy(first) - 1);
    }
    gpu.dispose();
  }

  // speed on the wave lab's grid, eight steps per submission as in a frame
  const speed = new GpuWave(renderer, 512, 48, DT);
  speed.setMedium(new Float64Array(512 * 512), null);
  speed.step(8);
  await speed.observe(null, false);
  const t0 = performance.now();
  for (let i = 0; i < 25; i++) speed.step(8);
  await speed.observe(null, false);
  const msPerStep = (performance.now() - t0) / 200;
  speed.dispose();

  const before = gpuMemory(renderer);
  for (let i = 0; i < 3; i++) {
    const g = new GpuWave(renderer, 64, 6, DT);
    g.load(new Float64Array(2 * 64 * 64).fill(0.1), null);
    g.step(3);
    await g.observe(null, true);
    g.dispose();
  }
  return { agreement, paint, reversal, drift, msPerStep, leaks: { before, after: gpuMemory(renderer) } };
}
