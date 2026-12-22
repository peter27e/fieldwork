import * as THREE from 'three/webgpu';
import { Fn, clamp, float, instancedArray, instanceIndex, int, textureSize, uint, vec2 } from 'three/tsl';

/**
 * GPGPU toolkit on WebGPU: float32 storage buffers, compute kernels written in TSL, async readback,
 * a shared integer hash and a colour-map lookup. Used by FieldSampler and by the GPU solvers
 * (GpuSwarm, FlowTracers).
 *
 * Contracts
 *
 * `Vec4Buffer(count)`: `count` vec4<f32> slots in one GPU storage buffer, plus a CPU mirror.
 *   - `node`: the TSL storage node. Inside a kernel, `node.element(i)` reads one slot (a vec4 node)
 *     and `node.element(i).assign(v)` writes it. The same node works in a render material (e.g.
 *     `node.element(instanceIndex)` in the vertex stage of instanced sprites, or `node.toAttribute()`).
 *     `node.toReadOnly()` declares read-only access (a kernel that only reads it).
 *   - `upload(data, first = 0)`: copies whole vec4s (data.length must be a multiple of 4) into the CPU
 *     mirror from slot `first` on and marks the buffer dirty; the GPU copy is written right before the
 *     next kernel run or draw that binds the buffer, so upload, then run. The whole mirror is written: slots a
 *     kernel has changed since go back to their last uploaded values, also when only a part is uploaded.
 *   - `read(renderer, first = 0, n = count)`: copies slots first … first + n − 1 back, as 4·n floats.
 *     The copy is queued at the moment of the call, behind every kernel run issued before it, and
 *     resolves once the GPU is done; it never stalls the pipeline. Issue the reads you need right
 *     after the runs whose output they should see (later runs cannot overwrite a copy already queued,
 *     and neither can `dispose()`). It also sees an `upload` no kernel has bound yet; rejects after `dispose()`.
 *   - `dispose()`: frees the GPU buffer (idempotent).
 *
 * `ComputeKernel(count, body, workgroupSize = 64)`: one compute shader.
 *   - `body(i)` is called once while the kernel is built, inside a TSL `Fn`: it receives the
 *     invocation index i (a uint node, 0 … count − 1; invocations past `count` return early) and
 *     describes the work of slot i with TSL (`.element(i)`, `Loop`, `If`, `.toVar()`, …).
 *   - `run(renderer, count?)`: dispatches one pass over `count` slots (default: the count it was
 *     built with; a smaller count runs fewer invocations, the shader is not rebuilt). Uniform nodes
 *     the body reads are uploaded at each run with their current `.value`.
 *   - `dispose()`: frees the pipeline and bindings (the buffers it uses are owned by the caller).
 *
 * Every `renderer.compute()` is its own submit, so consecutive runs see each other's writes.
 *
 * TSL helpers: `hashU32(x)` (uint → uint), `rand01(state)` (advances a uint var, returns [0, 1)),
 * `lutColor(map, t)` (colour-map lookup), and `greyRampTexture(n)` (the fallback colour map).
 */

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export class Vec4Buffer {
  readonly count: number;
  readonly node: THREE.StorageBufferNode<'vec4'>;
  readonly attribute: THREE.StorageInstancedBufferAttribute;
  private disposed = false;
  /** The CPU mirror may be newer than the GPU copy: three only writes a buffer when a kernel or draw binds it. */
  private stale = true;
  private touch: ComputeKernel | null = null;

  constructor(count: number) {
    this.count = Math.max(1, Math.floor(count));
    this.node = instancedArray(this.count, 'vec4');
    this.attribute = this.node.value as THREE.StorageInstancedBufferAttribute;
  }

  upload(data: Float32Array, first = 0): void {
    if (data.length % 4 !== 0 || first < 0 || first * 4 + data.length > this.count * 4) {
      throw new RangeError(`Vec4Buffer.upload: ${data.length / 4} slots from ${first} do not fit ${this.count}`);
    }
    (this.attribute.array as Float32Array).set(data, first * 4);
    this.attribute.needsUpdate = true;
    this.stale = true;
  }

  async read(renderer: THREE.WebGPURenderer, first = 0, n = this.count - first): Promise<Float32Array> {
    if (this.disposed) throw new Error('Vec4Buffer.read after dispose');
    const a = Math.max(0, Math.min(Math.floor(first), this.count - 1));
    const m = Math.max(1, Math.min(Math.floor(n), this.count - a));
    if (this.stale) {
      // bind the buffer once (slot 0 := slot 0), so a pending upload is written before the copy
      this.touch ??= new ComputeKernel(1, () => {
        const v = this.node.element(int(0)).toVar();
        this.node.element(int(0)).assign(v);
      });
      this.touch.run(renderer);
      this.stale = false;
    }
    const bytes = await renderer.getArrayBufferAsync(this.attribute, null, a * 16, m * 16);
    return new Float32Array(bytes as ArrayBuffer);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.touch?.dispose();
    this.attribute.dispose();
  }
}

export class ComputeKernel {
  readonly node: THREE.ComputeNode;
  readonly count: number;

  constructor(count: number, body: (i: AnyNode) => void, workgroupSize = 64) {
    this.count = Math.max(1, Math.floor(count));
    const fn = Fn(() => {
      body(instanceIndex);
    });
    this.node = fn().compute(this.count, [workgroupSize]);
  }

  run(renderer: THREE.WebGPURenderer, count = this.count): void {
    this.node.count = Math.max(1, Math.min(Math.floor(count), this.count));
    void renderer.compute(this.node);
  }

  dispose(): void {
    this.node.dispose();
  }
}

/**
 * Integer hash (PCG output permutation, Jarzynski & Olano 2020). Deterministic on every GPU: u32
 * arithmetic wraps modulo 2³² in WGSL. `x` must be a runtime value (a var, an index, a uniform):
 * WGSL rejects a constant expression whose product overflows.
 */
export function hashU32(x: AnyNode): AnyNode {
  const state = uint(x).mul(uint(747796405)).add(uint(2891336453)).toVar();
  const word = state.shiftRight(state.shiftRight(uint(28)).add(uint(4))).bitXor(state).mul(uint(277803737)).toVar();
  return word.shiftRight(uint(22)).bitXor(word);
}

/**
 * Uniform [0, 1) generator on a hash chain: replaces `state` (a uint var, `uint(seed).toVar()`) by its
 * hash and returns its top 24 bits / 2²⁴ as a float var, fixed at the call (later calls do not change it).
 */
export function rand01(state: AnyNode): AnyNode {
  state.assign(hashU32(state));
  return float(state.shiftRight(uint(8))).mul(1 / 16777216).toVar();
}

/**
 * Samples a 1D colour-map texture (n × 1) at t ∈ [0, 1], hitting the first and last texel centres.
 * `map` is a TSL texture node (`texture(tex)`); set `map.value` to swap the map without a rebuild.
 * Uses an explicit level, so it works in compute and vertex stages too.
 */
export function lutColor(map: AnyNode, t: AnyNode): AnyNode {
  const size: AnyNode = textureSize(map, int(0));
  const n = float(size.x);
  return map.sample(vec2(clamp(t, 0, 1).mul(n.sub(1)).add(0.5).div(n), 0.5)).level(0).rgb;
}

/**
 * Fallback LUT used when no colour map is supplied: a grey ramp, even in sRGB code values and so
 * roughly even in perceived lightness. The real maps come from render/colormapTexture.ts.
 */
export function greyRampTexture(n = 64): THREE.DataTexture {
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round((255 * i) / (n - 1));
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
