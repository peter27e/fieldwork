import * as THREE from 'three/webgpu';
import { If, atan, cos, float, int, sin, uint, uniform, uniformArray, vec4 } from 'three/tsl';
import type { Vec3 } from '../physics/core/vec3';
import { Warp } from '../render/warp';
import { ComputeKernel, Vec4Buffer } from './gpgpu';
import { lightPath } from './lightPath';
import { lensBend, lensShift } from './weakLens';
import {
  DISK_INNER,
  DISK_OUTER,
  LENS_MAX,
  TRIG_ANGLES,
  lensCases,
  lightRays,
  warpCases,
  type LensCheck,
  type LightCheck,
  type LightRayResult,
  type WarpCheck,
} from './relativityCases';

/** The relativity shaders in compute kernels, for `tests/gpu/light.spec.ts`, `warp.spec.ts` and `lens.spec.ts`. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

const vec = (a: Float32Array, o: number): Vec3 => [a[o]!, a[o + 1]!, a[o + 2]!];
const OUT = 7;

export async function lightCheck(renderer: THREE.WebGPURenderer): Promise<LightCheck> {
  const rays = lightRays();
  const n = 2 * rays.length;
  const input = new Vec4Buffer(3 * n);
  const output = new Vec4Buffer(OUT * n);
  const data = new Float32Array(12 * n);
  [1, 0].forEach((strength, s) =>
    rays.forEach((ray, k) => data.set([...ray.out, ray.r, ...ray.n, strength, ...ray.normal, 0], 12 * (s * rays.length + k))),
  );
  input.upload(data);
  const kernel = new ComputeKernel(n, (i: AnyNode) => {
    const a: AnyNode = input.node.element(i.mul(3)).toVar();
    const b: AnyNode = input.node.element(i.mul(3).add(1)).toVar();
    const c: AnyNode = input.node.element(i.mul(3).add(2)).toVar();
    const base: AnyNode = i.mul(OUT);
    const count: AnyNode = int(0).toVar();
    const res = lightPath(
      { out: a.xyz, r: a.w, n: b.xyz, strength: b.w },
      {
        normal: c.xyz,
        inner: float(DISK_INNER),
        outer: float(DISK_OUTER),
        cross: (at) => {
          If(count.lessThan(4), () => {
            output.node.element(base.add(uint(count)).add(3)).assign(vec4(at.position, at.r));
          });
          count.addAssign(1);
        },
      },
    );
    output.node.element(base).assign(vec4(res.seen, res.E, float(count), 0));
    output.node.element(base.add(1)).assign(vec4(res.sky, 0));
    output.node.element(base.add(2)).assign(vec4(res.L, 0));
  });
  kernel.run(renderer);
  const got = await output.read(renderer);
  const results: LightRayResult[] = [];
  for (let k = 0; k < n; k++) {
    const o = 4 * OUT * k;
    const count = got[o + 2]!;
    results.push({
      seen: got[o]!,
      E: got[o + 1]!,
      count,
      sky: vec(got, o + 4),
      L: vec(got, o + 8),
      crossings: Array.from({ length: Math.min(4, count) }, (_, j) => ({ position: vec(got, o + 12 + 4 * j), r: got[o + 15 + 4 * j]! })),
    });
  }
  kernel.dispose();
  input.dispose();
  output.dispose();

  const m = TRIG_ANGLES.length;
  const angles = new Vec4Buffer(m);
  const values = new Vec4Buffer(m);
  const a = new Float32Array(4 * m);
  TRIG_ANGLES.forEach((x, k) => (a[4 * k] = x));
  angles.upload(a);
  const trigKernel = new ComputeKernel(m, (i: AnyNode) => {
    const x: AnyNode = angles.node.element(i).x.toVar();
    const c: AnyNode = cos(x).toVar();
    const s: AnyNode = sin(x).toVar();
    values.node.element(i).assign(vec4(c, s, atan(s, c), 0));
  });
  trigKernel.run(renderer);
  const t = await values.read(renderer);
  trigKernel.dispose();
  angles.dispose();
  values.dispose();
  const column = (j: number): number[] => Array.from({ length: m }, (_, k) => t[4 * k + j]!);

  return { bent: results.slice(0, rays.length), straight: results.slice(rays.length), trig: { cos: column(0), sin: column(1), atan: column(2) } };
}

export async function warpCheck(renderer: THREE.WebGPURenderer): Promise<WarpCheck> {
  const cases = warpCases();
  const n = cases[0]!.points.length;
  const input = new Vec4Buffer(3 * n);
  const output = new Vec4Buffer(3 * n);
  const warp = new Warp();
  const kernel = new ComputeKernel(n, (i: AnyNode) => {
    const p: AnyNode = input.node.element(i.mul(3)).xyz.toVar();
    const w: AnyNode = input.node.element(i.mul(3).add(1)).xyz.toVar();
    const d: AnyNode = input.node.element(i.mul(3).add(2)).xyz.toVar();
    const placed = warp.place(p, w);
    const from: AnyNode = placed.from.toVar();
    output.node.element(i.mul(3)).assign(vec4(placed.at, warp.shift(from, w)));
    output.node.element(i.mul(3).add(1)).assign(vec4(from, 0));
    output.node.element(i.mul(3).add(2)).assign(vec4(warp.skyAt(d), 0));
  });
  const results: WarpCheck = [];
  for (const c of cases) {
    const data = new Float32Array(12 * n);
    c.points.forEach((q, k) => data.set([...q.p, 0, ...q.w, 0, ...q.n, 0], 12 * k));
    input.upload(data);
    warp.set(c.beta, c.seen);
    kernel.run(renderer);
    const got = await output.read(renderer);
    results.push(
      c.points.map((_, k) => ({ at: vec(got, 12 * k), shift: got[12 * k + 3]!, from: vec(got, 12 * k + 4), sky: vec(got, 12 * k + 8) })),
    );
  }
  kernel.dispose();
  input.dispose();
  output.dispose();
  return results;
}

export async function lensCheck(renderer: THREE.WebGPURenderer): Promise<LensCheck> {
  const cases = lensCases();
  const n = cases[0]!.rays.length;
  const input = new Vec4Buffer(n);
  const output = new Vec4Buffer(2 * n);
  // the masses in a uniform array with a count, as the sky of the masses hands them over
  const at = Array.from({ length: LENS_MAX }, () => new THREE.Vector4());
  const count = uniform(0, 'int');
  const masses = { at: uniformArray(at, 'vec4'), count };
  const kernel = new ComputeKernel(n, (i: AnyNode) => {
    const ray: AnyNode = input.node.element(i).toVar();
    output.node.element(i.mul(2)).assign(vec4(lensBend(ray.xyz, masses), 0));
    output.node.element(i.mul(2).add(1)).assign(vec4(lensShift(ray.xyz, ray.w, masses), 0));
  });
  const results: LensCheck = [];
  for (const c of cases) {
    const data = new Float32Array(4 * n);
    c.rays.forEach((r, k) => data.set([...r.n, r.D], 4 * k));
    input.upload(data);
    c.masses.forEach((m, k) => at[k]!.set(...m.at, m.w));
    count.value = c.masses.length;
    kernel.run(renderer);
    const got = await output.read(renderer);
    results.push(c.rays.map((_, k) => ({ bend: vec(got, 8 * k), shift: vec(got, 8 * k + 4) })));
  }
  kernel.dispose();
  input.dispose();
  output.dispose();
  return results;
}
