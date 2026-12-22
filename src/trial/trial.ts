import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { FieldSources } from '../physics/vectors/types';
import { BORIS_CASES, BOUNDS, EMISSION_CASE, OUR, REVERSAL_CASES } from '../gpu/checkCases';
import { GpuSwarm, type SwarmGun, type SwarmParticle } from '../gpu/gpuSwarm';
import { gpuFinished } from '../gpu/gpgpu';
import { Post } from '../render/post';
import { boundAfter, cpuPath } from '../../tests/gpu/cpuPath';
import { WgpuSwarm } from './wgpuSwarm';

/** TRIAL, throwaway: accuracy, speed and glow of WebGPU next to WebGL2 on this machine. See webgpu-trial.html. */

interface Row { what: string; value: string; ok?: boolean }
const results: { browser: string; webgl: string; webgpu: string; accuracy: Row[]; speed: Row[]; glow: Row[]; problems: string[]; done: boolean } = {
  browser: navigator.userAgent, webgl: '', webgpu: '', accuracy: [], speed: [], glow: [], problems: [], done: false,
};
(window as unknown as { __trial: typeof results }).__trial = results;

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const status = (t: string): void => void ($('status').textContent = t);
const nextFrame = (): Promise<unknown> => new Promise((r) => setTimeout(r, 0));

function show(): void {
  const out = $('out');
  out.replaceChildren();
  const table = (title: string, rows: Row[]): void => {
    const h = document.createElement('h2');
    h.textContent = title;
    const t = document.createElement('table');
    for (const r of rows) {
      const tr = t.insertRow();
      tr.insertCell().textContent = r.what;
      const v = tr.insertCell();
      v.textContent = r.value;
      if (r.ok !== undefined) v.className = r.ok ? 'ok' : 'bad';
    }
    out.append(h, t);
  };
  table('Graphics', [{ what: 'WebGL2', value: results.webgl }, { what: 'WebGPU', value: results.webgpu }]);
  if (results.accuracy.length) table('Is it still correct?', results.accuracy);
  if (results.speed.length) table('How fast is it?', results.speed);
  if (results.glow.length) table('Does the glow look the same?', results.glow);
  if (results.problems.length) table('Problems', results.problems.map((p) => ({ what: 'error', value: p, ok: false })));
}

const NONE: FieldSources = { charges: [], wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0] };

/** 16 charges and 8 wires, the most the app allows (as in src/gpu/check.ts). */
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

const GUNS: SwarmGun[] = [
  { pos: [-10, 0, 0], dir: [1, 0, 0], speed: 0.5, q: 1, m: 1, spread: 0.1 },
  { pos: [10, 2, 0], dir: [-1, 0, 0], speed: 0.4, q: -1, m: 0.5, spread: 0.2 },
  { pos: [0, -10, 2], dir: [0, 1, 0], speed: 0.6, q: 1, m: 2, spread: 0.05 },
  { pos: [0, 10, -2], dir: [0, -1, 0.1], speed: 0.3, q: -1, m: 1, spread: 0.3 },
];

function lut(): THREE.DataTexture {
  const stops = [[0.02, 0.03, 0.12], [0.25, 0.1, 0.45], [0.85, 0.35, 0.15], [1.0, 0.85, 0.45], [1.0, 1.0, 0.9]];
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(x));
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(255 * (stops[k]![c]! * (1 - x + k) + stops[k + 1]![c]! * (x - k)));
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

// ------------------------------------------------------------------ accuracy
async function accuracy(gl: THREE.WebGLRenderer, gpu: GPU.WebGPURenderer, map: THREE.Texture): Promise<void> {
  // the trajectories of tests/gpu/boris.spec.ts, judged by the same float32 error bound against the float64 CPU solver
  const s = new WgpuSwarm(gpu, { side: 8, maxAge: 1e9, bounds: BOUNDS, colormap: map });
  for (const c of BORIS_CASES) {
    s.setFields(c.src, c.k);
    s.setParticles(c.particles);
    const paths = c.particles.map((p) => cpuPath(p, c.src, c.k, c.dt, c.checkpoints.at(-1)!));
    let worst = 0;
    let done = 0;
    for (const n of c.checkpoints) {
      s.step(n - done, c.dt);
      done = n;
      const got = await s.read(c.particles.length);
      got.forEach((g, i) => {
        const ref = paths[i]!.states[n]!;
        const b = boundAfter(paths[i]!, c.particles[i]!, n, c.dt);
        const r = Math.max(dist(g.pos, ref.pos) / b.x, dist(g.u, ref.u) / b.u);
        worst = Math.max(worst, g.alive && Number.isFinite(r) ? r : Infinity);
      });
    }
    results.accuracy.push({ what: `${c.name}, ${done} steps`, value: `largest error is ${(100 * worst).toPrecision(2)} % of what is allowed`, ok: worst <= 1 });
  }
  for (const r of REVERSAL_CASES) {
    const c = BORIS_CASES.find((b) => b.name === r.name)!;
    s.setFields(c.src, c.k);
    s.setParticles(c.particles);
    s.step(r.steps, c.dt);
    s.step(r.steps, -c.dt);
    const got = await s.read(c.particles.length);
    // out and back is 2n steps of round-off along the same path
    let worst = 0;
    c.particles.forEach((p, i) => {
      const b = boundAfter(cpuPath(p, c.src, c.k, c.dt, r.steps), p, r.steps, c.dt);
      worst = Math.max(worst, dist(got[i]!.pos, p.pos) / (2 * b.x), dist(got[i]!.u, p.u) / (2 * b.u));
    });
    results.accuracy.push({ what: `${r.name}, ${r.steps} steps out and back`, value: `returns within ${(100 * worst).toPrecision(2)} % of what is allowed`, ok: worst <= 1 });
  }
  s.dispose();

  // the emission schedule: every slot must be born, age and die exactly as in WebGL2 when nothing pushes the particles
  const E = EMISSION_CASE;
  const a = new WgpuSwarm(gpu, { side: E.side, maxAge: E.maxAge, bounds: BOUNDS, colormap: map });
  const b = new GpuSwarm(gl, { side: E.side, maxAge: E.maxAge, bounds: BOUNDS });
  for (const w of [a, b]) {
    w.setFields(NONE, OUR);
    w.setGuns(E.guns);
    for (const n of E.chunksA) w.step(n, E.dt);
  }
  const [pa, pb] = [await a.read(), await b.read(b.count)];
  // a direction inside the cone differs between the two (the angle runs over [−π, π) instead of [0, 2π)), so only
  // particles that both keep are compared, by age, speed and charge
  const both = pa.map((p, i) => [p, pb[i]!] as [SwarmParticle, SwarmParticle]).filter(([p, q]) => p.alive && q.alive);
  const len = (v: readonly number[]): number => Math.hypot(...v);
  const bad = both.filter(([p, q]) => p.age !== q.age || p.qm !== q.qm || Math.abs(len(p.u) - len(q.u)) > 1e-6 * len(q.u)).length;
  results.accuracy.push({ what: `emission, ${both.length} particles`, value: bad ? `${bad} differ from WebGL2` : 'same age, speed and charge as WebGL2', ok: bad === 0 && both.length > pa.length / 4 });
  a.dispose();
  b.dispose();
}

// ------------------------------------------------------------------ speed
const median = (x: number[]): number => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]!;

/** Milliseconds per call of `frame`, from batches long enough to time (≥ 150 ms), waiting for the GPU each time. */
async function timeIt(frame: () => void, finished: () => Promise<unknown>): Promise<number> {
  const batch = async (n: number): Promise<number> => {
    const t = performance.now();
    for (let i = 0; i < n; i++) frame();
    await finished();
    return performance.now() - t;
  };
  await batch(3); // compile and warm up
  let n = 4;
  while ((await batch(n)) < 150 && n < 4096) n *= 2;
  const runs: number[] = [];
  for (let i = 0; i < 5; i++) {
    runs.push((await batch(n)) / n);
    await nextFrame();
  }
  return median(runs);
}

const live = (n: number): { pos: [number, number, number]; u: [number, number, number]; q: number; m: number }[] => {
  const r = (i: number, k: number): number => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
  return Array.from({ length: n }, (_, i) => ({ pos: [r(i, 1) * 10, r(i, 2) * 10, r(i, 3) * 10], u: [r(i, 4) * 0.5, r(i, 5) * 0.5, r(i, 6) * 0.5], q: 1, m: 1 }));
};

const gpuDone = (gpu: GPU.WebGPURenderer): Promise<unknown> =>
  (gpu.backend as unknown as { device: { queue: { onSubmittedWorkDone(): Promise<unknown> } } }).device.queue.onSubmittedWorkDone();

function compare(what: string, webgl: number, webgpu: number): Row {
  const f = webgl / webgpu;
  return { what, value: `WebGL2 ${webgl.toFixed(2)} ms · WebGPU ${webgpu.toFixed(2)} ms · WebGPU is ${f >= 1 ? `${f.toFixed(1)}× faster` : `${(1 / f).toFixed(1)}× slower`}` };
}

async function speed(gl: THREE.WebGLRenderer, gpu: GPU.WebGPURenderer, map: THREE.Texture): Promise<void> {
  const src = busySources();
  const ctx = gl.getContext() as WebGL2RenderingContext;
  for (const side of [128, 256, 512]) {
    status(`Timing ${side * side} particles…`);
    await nextFrame();
    const start = live(side * side);
    const a = new GpuSwarm(gl, { side, maxAge: 1e9, bounds: 1e3 });
    const b = new WgpuSwarm(gpu, { side, maxAge: 1e9, bounds: 1e3, colormap: map });
    for (const w of [a, b]) {
      w.setFields(src, OUR);
      w.setParticles(start);
    }
    const ta = await timeIt(() => a.step(20, 0.25), () => gpuFinished(ctx));
    const tb = await timeIt(() => b.step(20, 0.25), () => gpuDone(gpu));
    results.speed.push(compare(`solver, ${(side * side).toLocaleString('en')} particles × 20 steps`, ta, tb));
    show();
    a.dispose();
    b.dispose();
  }
}

// ------------------------------------------------------------------ glow
/** strength, radius, threshold of src/render/post.ts. UnrealBloomPass multiplies the strength by 3 in its last shader; BloomNode does not. */
const BLOOM = [3 * 0.55, 0.35, 0.82] as const;

/** Charges as bright balls, over-bright on purpose so that they glow, and a faint floor grid. */
function stage(): THREE.Scene {
  const scene = new THREE.Scene();
  const ball = new THREE.SphereGeometry(0.4, 32, 16);
  for (const c of busySources().charges) {
    const m = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: new THREE.Color(c.q > 0 ? 0xffc46b : 0x6fd6ff).multiplyScalar(1.6) }));
    m.position.set(...c.pos);
    scene.add(m);
  }
  const grid = new THREE.GridHelper(24, 24, 0x334455, 0x1a222c);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -3;
  scene.add(grid);
  return scene;
}

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 200);
  c.position.set(0, -26, 22);
  c.lookAt(0, 0, 0);
  return c;
}

async function glow(gl: THREE.WebGLRenderer, gpu: GPU.WebGPURenderer, map: THREE.Texture): Promise<void> {
  const cam = camera();
  const sizes = (w: number, h: number): void => {
    gl.setSize(w, h, false);
    post.setSize(w, h);
    gpu.setSize(w, h, false);
  };
  const post = new Post(gl);
  const sceneA = stage();
  const sceneB = stage();
  const scenePass = pass(sceneB, cam, { samples: 4 });
  const color = scenePass.getTextureNode('output');
  const pipeline = new GPU.RenderPipeline(gpu);
  pipeline.outputNode = color.add(bloom(color, ...BLOOM));

  // 1. the balls only: identical input, so the pictures should agree pixel by pixel
  const W = 1280;
  const H = 720;
  sizes(W, H);
  const grab = (canvas: HTMLCanvasElement): Uint8ClampedArray => {
    const c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
    c.drawImage(canvas, 0, 0);
    return c.getImageData(0, 0, W, H).data;
  };
  post.render(sceneA, cam);
  const A = grab(gl.domElement);
  pipeline.render();
  const B = grab(gpu.domElement);
  let sum = 0;
  let far = 0;
  let lit = 0;
  for (let i = 0; i < A.length; i += 4) {
    const d = Math.max(Math.abs(A[i]! - B[i]!), Math.abs(A[i + 1]! - B[i + 1]!), Math.abs(A[i + 2]! - B[i + 2]!));
    sum += d;
    if (d > 8) far++;
    if (Math.max(B[i]!, B[i + 1]!, B[i + 2]!) > 8) lit++;
  }
  const px = W * H;
  results.glow.push({ what: 'average difference', value: `${(sum / px).toFixed(2)} of 255 brightness levels (${((100 * lit) / px).toFixed(0)} % of the picture is lit)`, ok: lit > px / 100 && sum / px < 2 });
  results.glow.push({ what: 'pixels that differ visibly (more than 8 levels)', value: `${((100 * far) / px).toFixed(2)} %`, ok: far / px < 0.01 });
  show();

  // 2. a whole frame at the size the brief asks for: 2560 × 1440, 65,536 particles, 20 steps, glow
  const src = busySources();
  const a = new GpuSwarm(gl, { side: 256, maxAge: 120, colormap: map, pointSize: 2 });
  const b = new WgpuSwarm(gpu, { side: 256, maxAge: 120, bounds: 12, colormap: map, pointSize: 2 });
  for (const w of [a, b]) {
    w.setFields(src, OUR);
    w.setGuns(GUNS);
    w.setBetaRange(0, 0.8);
    w.step(480, 0.25);
  }
  sceneA.add(a.points);
  sceneB.add(b.points);
  status('Timing whole frames at 2560 × 1440…');
  await nextFrame();
  sizes(2560, 1440);
  const ta = await timeIt(() => { a.step(20, 0.25); post.render(sceneA, cam); }, () => gpuFinished(gl.getContext() as WebGL2RenderingContext));
  const tb = await timeIt(() => { newFrame(gpu); b.step(20, 0.25); pipeline.render(); }, () => gpuDone(gpu));
  results.speed.push(compare('whole frame, 2560 × 1440 with glow', ta, tb));
  // one frame at a time, waiting for each: the GPU is as unhurried as in a real 60 fps loop, and frames cannot overlap
  const single = async (frame: () => void, finished: () => Promise<unknown>): Promise<number> => {
    const ms: number[] = [];
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const t = performance.now();
      frame();
      await finished();
      ms.push(performance.now() - t);
    }
    return median(ms);
  };
  const sa = await single(() => { a.step(20, 0.25); post.render(sceneA, cam); }, () => gpuFinished(gl.getContext() as WebGL2RenderingContext));
  const sb = await single(() => { newFrame(gpu); b.step(20, 0.25); pipeline.render(); }, () => gpuDone(gpu));
  results.speed.push(compare('the same frame, one at a time', sa, sb));
  if (query.has('parts')) {
    const stamps = async (): Promise<number> => ((await gpu.resolveTimestampsAsync('render')) ?? NaN) + ((await gpu.resolveTimestampsAsync('compute')) ?? NaN);
    const paced: number[] = [];
    const packed: number[] = [];
    await stamps();
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      newFrame(gpu); b.step(20, 0.25); pipeline.render();
      paced.push(await stamps());
    }
    for (let k = 0; k < 8; k++) {
      for (let i = 0; i < 20; i++) { newFrame(gpu); b.step(20, 0.25); pipeline.render(); }
      packed.push((await stamps()) / 20);
    }
    results.speed.push({ what: 'GPU clock, sum over passes', value: `one at a time ${median(paced).toFixed(2)} ms · back to back ${median(packed).toFixed(2)} ms per frame` });
  }
  sizes(W, H);

  // 3. leave both running to look at
  const loop = (): void => {
    for (const w of [a, b]) w.step(5, 0.25);
    post.render(sceneA, cam);
    pipeline.render();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

const query = new URLSearchParams(location.search);
const only = query.get('only'); // accuracy, speed or glow: run just that part
const opaque = !query.has('transparent');

/** Scene and glow run once per browser frame; without this, renders after the first in one frame would skip them. */
const newFrame = (gpu: GPU.WebGPURenderer): void => (gpu as unknown as { _nodes: { nodeFrame: { update(): void } } })._nodes.nodeFrame.update();

async function run(): Promise<void> {
  addEventListener('error', (e) => { results.problems.push(e.message); show(); });
  const gl = new THREE.WebGLRenderer({ canvas: $('gl') as HTMLCanvasElement, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  const g = gl.getContext();
  const dbg = g.getExtension('WEBGL_debug_renderer_info');
  results.webgl = String(g.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : g.RENDERER));
  const gpu = new GPU.WebGPURenderer({ canvas: $('gpu') as HTMLCanvasElement, antialias: false, alpha: !opaque, trackTimestamp: query.has('parts'), powerPreference: 'high-performance' });
  gpu.onError = (e: unknown) => { results.problems.push(JSON.stringify(e)); show(); };
  await gpu.init();
  if (opaque) gpu.setClearColor(0x000000, 1);
  if (!(gpu.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    results.webgpu = 'not available in this browser';
    show();
    throw new Error('This browser has no WebGPU here. On Linux with NVIDIA, use an up-to-date Chrome in a Wayland session.');
  }
  const info = (gpu.backend as unknown as { device: { adapterInfo?: { vendor: string; architecture: string; description: string; isFallbackAdapter?: boolean } } }).device.adapterInfo;
  results.webgpu = info ? `${info.vendor} ${info.architecture} ${info.description}${info.isFallbackAdapter ? ' (software!)' : ''}`.trim() : 'yes, no details given';
  show();
  const map = lut();
  status('Checking the physics…');
  await nextFrame();
  if (!only || only === 'accuracy') await accuracy(gl, gpu, map);
  show();
  if (!only || only === 'speed') await speed(gl, gpu, map);
  if (!only || only === 'glow') await glow(gl, gpu, map);
}

run()
  .then(() => status('Done. The two pictures below keep running.'))
  .catch((e: unknown) => {
    results.problems.push(e instanceof Error ? e.message : String(e));
    status('Stopped, see Problems below.');
    console.error(e);
  })
  .finally(() => {
    results.done = true;
    show();
    const copy = $('copy') as HTMLButtonElement;
    copy.disabled = false;
    copy.onclick = () => void navigator.clipboard.writeText(JSON.stringify(results, null, 1)).then(() => (copy.textContent = 'Copied'));
  });
