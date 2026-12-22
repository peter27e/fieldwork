import type * as THREE from 'three/webgpu';
import { vec4 } from 'three/tsl';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources } from '../physics/vectors/types';
import { createFieldUniforms, fieldB, fieldE, packFieldUniforms, potential, type FieldUniforms } from './fieldsTSL';
import { ComputeKernel, Vec4Buffer } from './gpgpu';

export interface FieldSamples {
  E: Vec3[];
  B: Vec3[];
  phi: number[];
}

/** Evaluates fieldE, fieldB and potential of fieldsTSL.ts at a batch of points (float32, one compute pass). */
export class FieldSampler {
  private renderer: THREE.WebGPURenderer;
  private fields: FieldUniforms = createFieldUniforms();
  private capacity = 0;
  private points: Vec4Buffer | null = null;
  /** xyz = E, w = φ */
  private outE: Vec4Buffer | null = null;
  private outB: Vec4Buffer | null = null;
  private kernel: ComputeKernel | null = null;
  /** Points are packed in rows of WIDTH; the buffers grow by whole rows. */
  static readonly WIDTH = 64;

  constructor(renderer: THREE.WebGPURenderer) {
    this.renderer = renderer;
  }

  setFields(src: FieldSources, k: Constants): void {
    packFieldUniforms(src, k, this.fields);
  }

  async sample(points: Vec3[]): Promise<FieldSamples> {
    const out: FieldSamples = { E: [], B: [], phi: [] };
    const n = points.length;
    if (n === 0) return out;
    this.ensureCapacity(n);
    const data = new Float32Array(n * 4);
    points.forEach((p, i) => data.set([p[0], p[1], p[2], 1], i * 4));
    this.points!.upload(data);
    this.kernel!.run(this.renderer, n);
    // Both copies are queued now, right behind this pass, so a later sample() cannot overwrite them.
    const [e, b] = await Promise.all([this.outE!.read(this.renderer, 0, n), this.outB!.read(this.renderer, 0, n)]);
    for (let i = 0; i < n; i++) {
      out.E.push([e[i * 4]!, e[i * 4 + 1]!, e[i * 4 + 2]!]);
      out.phi.push(e[i * 4 + 3]!);
      out.B.push([b[i * 4]!, b[i * 4 + 1]!, b[i * 4 + 2]!]);
    }
    return out;
  }

  dispose(): void {
    this.release();
  }

  private ensureCapacity(n: number): void {
    if (n <= this.capacity) return;
    this.release();
    const w = FieldSampler.WIDTH;
    this.capacity = Math.ceil(n / w) * w;
    const pts = new Vec4Buffer(this.capacity);
    const outE = new Vec4Buffer(this.capacity);
    const outB = new Vec4Buffer(this.capacity);
    const f = this.fields;
    const input = pts.node.toReadOnly();
    this.kernel = new ComputeKernel(this.capacity, (i) => {
      const p = input.element(i).xyz;
      outE.node.element(i).assign(vec4(fieldE(p, f), potential(p, f)));
      outB.node.element(i).assign(vec4(fieldB(p, f), 0));
    });
    this.points = pts;
    this.outE = outE;
    this.outB = outB;
  }

  private release(): void {
    this.kernel?.dispose();
    this.points?.dispose();
    this.outE?.dispose();
    this.outB?.dispose();
    this.kernel = null;
    this.points = this.outE = this.outB = null;
    this.capacity = 0;
  }
}
