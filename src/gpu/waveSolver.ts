import * as THREE from 'three/webgpu';
import { Loop, float, instancedArray, int, localId, max, select, storage, uint, uniform, vec2, vec4, workgroupArray, workgroupBarrier, workgroupId } from 'three/tsl';
import type { WaveBackend, WaveObservation } from '../physics/quantum/backend';
import type { Rect } from '../physics/quantum/wave2d';
import { ComputeKernel } from './gpgpu';

/**
 * i ∂ψ/∂t = −½∇²ψ + Vψ − iWψ on a periodic n × n grid, on the GPU in float32: the split step of `src/physics/quantum/wave2d.ts`
 * (Strang splitting, second order in dt), with the same grid, the same order of operations and the same meaning of `lost`.
 *
 * How a step is laid out. A workgroup holds one whole row (or column) of n numbers in its own memory and transforms it there, so a 2D
 * transform is two passes over the grid and not 2·log₂ n. The half steps in V sit in the row passes:
 *   first:  half V · rows forward
 *   column: columns forward · e^(−ik²dt/2) · columns back
 *   middle: rows back · half V · half V · rows forward   (= last, then first, without going through the big buffer)
 *   last:   rows back · half V
 * m steps are first, column, (middle, column) × (m − 1), last: 2m + 1 passes.
 *
 * The transform is Stockham's (its result is in natural order, no bit reversal) with radix 8, 4 and 2 stages. Twiddle factors, e^(−ik²dt/2)
 * and the half-step factors come from tables computed in float64: WGSL promises only 2⁻¹¹ for sin and cos, which would not keep the norm.
 */

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** Cells one invocation adds up in `observe`: the sums of 64 float32 numbers are finished in float64 on the CPU. */
const CHUNK = 64;

/** Stages for a transform of length n = 2^k, 8 ≤ n ≤ 2048: as many 8s as possible, then a 4 or a 2. */
export function radices(n: number): number[] {
  if (!Number.isInteger(Math.log2(n)) || n < 8 || n > 2048) throw new RangeError(`GpuWave: n = ${n} must be a power of two from 8 to 2048`);
  const out: number[] = [];
  let rest = n;
  while (rest >= 8) {
    out.push(8);
    rest /= 8;
  }
  if (rest > 1) out.push(rest);
  return out;
}

/** A second node on the same buffer that only reads it (`toReadOnly()` would change the node it is called on). */
export const readOnly = (buffer: AnyNode, type: 'vec2' | 'vec4' | 'float'): AnyNode => (storage as AnyNode)(buffer.value, type, buffer.value.count).toReadOnly();

/**
 * (c, s) as float32 with |(c, s)|² as close to `target` as the neighbouring numbers allow. Plain rounding errs by up to 1.2e-7 in |·|², the
 * same way in every step, so the norm would drift in proportion to the number of steps. The phase moves by at most one unit in the last place.
 */
function roundedPair(c: number, s: number, target: number): [number, number] {
  let best: [number, number] = [Math.fround(c), Math.fround(s)];
  let error = Infinity;
  for (const a of neighbours(c)) {
    for (const b of neighbours(s)) {
      const e = Math.abs(a * a + b * b - target);
      if (e < error) {
        error = e;
        best = [a, b];
      }
    }
  }
  return best;
}

const word = new Float32Array(1);
const bits = new Int32Array(word.buffer);
/** The float32 numbers on both sides of x (x itself if it is one, or is too small to matter). */
function neighbours(x: number): number[] {
  const a = Math.fround(x);
  if (a === x || Math.abs(a) < 1e-30) return [a];
  word[0] = a;
  bits[0]! += Math.abs(a) < Math.abs(x) ? 1 : -1;
  return [a, word[0]!];
}

/**
 * What one step loses in |ψ|² because √½ is a little too small in float32: a radix-8 stage multiplies two numbers in eight by it, and a step
 * has four transforms. That holds if all numbers are equally large. Wave packets fill only part of the spectrum; measured with them at
 * n = 512, the loss is about half of it; making up for half leaves at most 5e-8 per step.
 */
const stepLoss = (stages: readonly number[]): number => 0.5 * 4 * stages.filter((q) => q === 8).length * (2 / 8) * (1 - 2 * Math.fround(Math.SQRT1_2) ** 2);

const cmul = (a: AnyNode, b: AnyNode): AnyNode => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));
/** ·(−i) for the forward transform (s = −1), ·(+i) for the inverse. */
const quarter = (a: AnyNode, s: 1 | -1): AnyNode => (s < 0 ? vec2(a.y, a.x.negate()) : vec2(a.y.negate(), a.x));

/** In-place transform of 2, 4 or 8 numbers; sign s of the exponent. Returns them in natural order. */
function smallTransform(v: AnyNode[], s: 1 | -1): AnyNode[] {
  if (v.length === 2) return [v[0].add(v[1]), v[0].sub(v[1])];
  if (v.length === 4) {
    const a = v[0].add(v[2]).toVar();
    const b = v[0].sub(v[2]).toVar();
    const c = v[1].add(v[3]).toVar();
    const d = quarter(v[1].sub(v[3]).toVar(), s);
    return [a.add(c), b.add(d), a.sub(c), b.sub(d)];
  }
  const even = smallTransform([v[0], v[2], v[4], v[6]], s).map((x) => x.toVar());
  const odd = smallTransform([v[1], v[3], v[5], v[7]], s).map((x) => x.toVar());
  const h = Math.SQRT1_2;
  // e^(s·2πi·k/8) for k = 0 … 3
  const o1 = (s < 0 ? vec2(odd[1].x.add(odd[1].y), odd[1].y.sub(odd[1].x)) : vec2(odd[1].x.sub(odd[1].y), odd[1].x.add(odd[1].y))).mul(h).toVar();
  const o2 = quarter(odd[2], s).toVar();
  const o3 = (s < 0 ? vec2(odd[3].y.sub(odd[3].x), odd[3].x.add(odd[3].y).negate()) : vec2(odd[3].x.add(odd[3].y).negate(), odd[3].x.sub(odd[3].y))).mul(h).toVar();
  const o = [odd[0], o1, o2, o3];
  return [...even.map((e, k) => e.add(o[k])), ...even.map((e, k) => e.sub(o[k]))];
}

export class GpuWave implements WaveBackend {
  readonly dx: number;
  /** ψ (re, im) per cell, row by row; in materials: `readOnly(wave.psi, 'vec2').element(iy·n + ix)`. */
  readonly psi: AnyNode;
  /** (Re and Im of the half-step factor, V, absorbed share of a half step) per cell. */
  readonly medium: AnyNode;
  /** Probability absorbed in each cell. */
  readonly lost: AnyNode;
  private readonly spectrum: AnyNode;
  private readonly sums: AnyNode;
  private readonly tables: AnyNode[];
  private readonly kernels: { first: ComputeKernel; column: ComputeKernel; middle: ComputeKernel; last: ComputeKernel; toRows: ComputeKernel; toColumns: ComputeKernel; sum: ComputeKernel; sumK: ComputeKernel };
  /** +1 forwards, −1 backwards in time. */
  private readonly direction = uniform(1);
  private readonly rect = uniform(new THREE.Vector4(1, 1, 0, 0));
  private disposed = false;

  constructor(private readonly renderer: THREE.WebGPURenderer, readonly n: number, readonly L: number, readonly dt: number) {
    const stages = radices(n);
    const cells = n * n;
    const dx = (this.dx = L / n);
    this.psi = instancedArray(cells, 'vec2');
    this.spectrum = instancedArray(cells, 'vec2');
    this.medium = instancedArray(cells, 'vec4');
    this.lost = instancedArray(cells, 'float');
    const chunks = Math.ceil(cells / CHUNK);
    this.sums = instancedArray(2 * chunks, 'vec4');

    const turn = new Float32Array(2 * n);
    const kinetic = new Float32Array(2 * n);
    for (let j = 0; j < n; j++) {
      const a = (-2 * Math.PI * j) / n;
      turn.set(roundedPair(Math.cos(a), Math.sin(a), 1), 2 * j);
      const k = (2 * Math.PI * (j < n / 2 ? j : j - n)) / L;
      const p = -0.5 * k * k * dt;
      // e^(−ik²dt/2) is applied once along x and once along y: each makes up for half of what the transforms lose
      kinetic.set(roundedPair(Math.cos(p), Math.sin(p), 1 + stepLoss(stages) / 2), 2 * j);
    }
    const twiddle: AnyNode = instancedArray(turn, 'vec2');
    const propagate: AnyNode = instancedArray(kinetic, 'vec2');
    this.tables = [twiddle, propagate];
    const table = readOnly(twiddle, 'vec2');
    const kTable = readOnly(propagate, 'vec2');
    const half = readOnly(this.medium, 'vec4');
    const N = uint(n);
    const W = n / 8;

    /** The stages of one transform of the n numbers in `line`, shared by the W invocations of a workgroup. */
    const transform = (line: AnyNode, s: 1 | -1): void => {
      let Ns = 1;
      for (const R of stages) {
        const per = n / (R * W); // butterflies per invocation
        const out: { at: AnyNode; v: AnyNode[] }[] = [];
        for (let b = 0; b < per; b++) {
          const j = localId.x.add(uint(b * W)).toVar();
          const inner = j.mod(uint(Ns)).toVar();
          const v: AnyNode[] = [];
          for (let r = 0; r < R; r++) {
            const x = line.element(j.add(uint((r * n) / R))).toVar();
            if (r === 0 || Ns === 1) v.push(x);
            else {
              const w = table.element(inner.mul(uint((r * n) / (Ns * R)))).toVar();
              v.push(cmul(x, s < 0 ? w : vec2(w.x, w.y.negate())).toVar());
            }
          }
          out.push({ at: j.sub(inner).mul(uint(R)).add(inner).toVar(), v: smallTransform(v, s).map((x) => x.toVar()) });
        }
        // everyone has read: now the results may overwrite the inputs
        workgroupBarrier();
        for (const { at, v } of out) for (let r = 0; r < R; r++) line.element(at.add(uint(r * Ns))).assign(v[r]);
        workgroupBarrier();
        Ns *= R;
      }
    };
    /** Runs `body(position in the line, index of the cell)` for the eight numbers an invocation looks after. */
    const each = (cell: (i: AnyNode) => AnyNode, body: (i: AnyNode, j: AnyNode) => void): void => {
      for (let b = 0; b < 8; b++) {
        const i = localId.x.add(uint(b * W)).toVar();
        body(i, cell(i).toVar());
      }
    };
    const inRow = (i: AnyNode): AnyNode => workgroupId.x.mul(N).add(i);
    const inColumn = (i: AnyNode): AnyNode => i.mul(N).add(workgroupId.x);
    const area = dx * dx;
    const inverse = 1 / n;

    /** Half a step in V − iW: turns ψ, removes the absorbed share and books it. */
    const halfStep = (value: AnyNode, j: AnyNode): AnyNode => {
      const m = half.element(j).toVar();
      this.lost.element(j).addAssign(value.dot(value).mul(m.w).mul(area));
      return cmul(value, vec2(m.x, m.y.mul(this.direction))).toVar();
    };
    const lineKernel = (body: (line: AnyNode) => void): ComputeKernel => new ComputeKernel(n * W, () => body(workgroupArray('vec2', n)), W);

    const first = lineKernel((line) => {
      each(inRow, (i, j) => line.element(i).assign(halfStep(this.psi.element(j).toVar(), j)));
      workgroupBarrier();
      transform(line, -1);
      each(inRow, (i, j) => this.psi.element(j).assign(line.element(i)));
    });
    const column = lineKernel((line) => {
      each(inColumn, (i, j) => line.element(i).assign(this.psi.element(j)));
      workgroupBarrier();
      transform(line, -1);
      const ky = kTable.element(workgroupId.x).toVar(); // the wavenumber along x of this column
      each(inColumn, (i) => {
        const p = cmul(kTable.element(i).toVar(), ky).toVar();
        line.element(i).assign(cmul(line.element(i).toVar(), vec2(p.x, p.y.mul(this.direction))));
      });
      workgroupBarrier();
      transform(line, 1);
      each(inColumn, (i, j) => this.psi.element(j).assign(line.element(i).mul(inverse)));
    });
    const middle = lineKernel((line) => {
      each(inRow, (i, j) => line.element(i).assign(this.psi.element(j)));
      workgroupBarrier();
      transform(line, 1);
      each(inRow, (i, j) => line.element(i).assign(halfStep(halfStep(line.element(i).mul(inverse).toVar(), j), j)));
      workgroupBarrier();
      transform(line, -1);
      each(inRow, (i, j) => this.psi.element(j).assign(line.element(i)));
    });
    const last = lineKernel((line) => {
      each(inRow, (i, j) => line.element(i).assign(this.psi.element(j)));
      workgroupBarrier();
      transform(line, 1);
      each(inRow, (i, j) => this.psi.element(j).assign(halfStep(line.element(i).mul(inverse).toVar(), j)));
    });
    const toRows = lineKernel((line) => {
      each(inRow, (i, j) => line.element(i).assign(this.psi.element(j)));
      workgroupBarrier();
      transform(line, -1);
      each(inRow, (i, j) => this.spectrum.element(j).assign(line.element(i)));
    });
    const toColumns = lineKernel((line) => {
      each(inColumn, (i, j) => line.element(i).assign(this.spectrum.element(j)));
      workgroupBarrier();
      transform(line, -1);
      each(inColumn, (i, j) => this.spectrum.element(j).assign(line.element(i).mul(inverse)));
    });

    const psiIn = readOnly(this.psi, 'vec2');
    const lostIn = readOnly(this.lost, 'float');
    const spectrumIn = readOnly(this.spectrum, 'vec2');
    const sum = new ComputeKernel(chunks, (c) => {
      const a = vec4(0).toVar();
      const b = vec4(0).toVar();
      Loop(CHUNK, ({ i }: { i: AnyNode }) => {
        const j = c.mul(uint(CHUNK)).add(uint(i)).toVar();
        const v = psiIn.element(j).toVar();
        const p = v.dot(v).toVar();
        const at = vec2(float(int(j.mod(N)).sub(int(n / 2))), float(int(j.div(N)).sub(int(n / 2)))).mul(dx).toVar();
        const r = this.rect as AnyNode;
        const inside = at.x.greaterThanEqual(r.x).and(at.y.greaterThanEqual(r.y)).and(at.x.lessThanEqual(r.z)).and(at.y.lessThanEqual(r.w));
        a.addAssign(vec4(p, p.mul(at.x), p.mul(at.y), p.mul(half.element(j).z)));
        const l = lostIn.element(j).toVar();
        b.assign(vec4(b.x.add(select(inside, p, float(0))), b.y.add(l), b.z.add(select(inside, l, float(0))), max(b.w, p)));
      });
      this.sums.element(c.mul(uint(2))).assign(a);
      this.sums.element(c.mul(uint(2)).add(uint(1))).assign(b);
    });
    const dk2 = (2 * Math.PI) / L;
    const sumK = new ComputeKernel(chunks, (c) => {
      const a = float(0).toVar();
      Loop(CHUNK, ({ i }: { i: AnyNode }) => {
        const j = c.mul(uint(CHUNK)).add(uint(i)).toVar();
        const v = spectrumIn.element(j).toVar();
        const signed = (q: AnyNode): AnyNode => float(select(q.lessThan(uint(n / 2)), int(q), int(q).sub(int(n)))).mul(dk2);
        const k = vec2(signed(j.mod(N).toVar()), signed(j.div(N).toVar())).toVar();
        a.addAssign(v.dot(v).mul(k.dot(k)));
      });
      this.sums.element(c.mul(uint(2))).assign(vec4(a, 0, 0, 0));
    });
    this.kernels = { first, column, middle, last, toRows, toColumns, sum, sumK };
  }

  setMedium(V: Float64Array, W: Float64Array | null, rows: readonly [number, number] = [0, this.n - 1]): void {
    const buffer = this.medium.value;
    const out = buffer.array as Float32Array;
    const from = rows[0] * this.n;
    const to = (rows[1] + 1) * this.n;
    for (let j = from; j < to; j++) this.mediumCell(out, j, V[j]!, W ? W[j]! : 0);
    buffer.addUpdateRange(4 * from, 4 * (to - from));
    buffer.needsUpdate = true;
  }

  private mediumCell(out: Float32Array, j: number, V: number, W: number): void {
    const a = -0.5 * V * this.dt;
    const m = W > 0 ? Math.exp(-0.5 * W * Math.abs(this.dt)) : 1;
    const [c, s] = V === 0 && W === 0 ? [1, 0] : roundedPair(m * Math.cos(a), m * Math.sin(a), m * m);
    out[4 * j] = c;
    out[4 * j + 1] = s;
    out[4 * j + 2] = V;
    out[4 * j + 3] = -Math.expm1(-W * Math.abs(this.dt)); // 1 − m²
  }

  load(psi: ArrayLike<number>, lost: ArrayLike<number> | null = null): void {
    (this.psi.value.array as Float32Array).set(psi);
    this.psi.value.needsUpdate = true;
    const l = this.lost.value.array as Float32Array;
    if (lost) l.set(lost);
    else l.fill(0);
    this.lost.value.needsUpdate = true;
  }

  step(steps: number): void {
    const m = Math.abs(steps);
    if (m === 0) return;
    this.direction.value = steps > 0 ? 1 : -1;
    const { first, column, middle, last } = this.kernels;
    const list = [first.node, column.node];
    for (let i = 1; i < m; i++) list.push(middle.node, column.node);
    list.push(last.node);
    void this.renderer.compute(list);
  }

  async read(): Promise<{ psi: Float32Array; lost: Float32Array }> {
    if (this.disposed) throw new Error('GpuWave.read after dispose');
    this.touch();
    const [psi, lost] = await Promise.all([this.renderer.getArrayBufferAsync(this.psi.value), this.renderer.getArrayBufferAsync(this.lost.value)]);
    return { psi: new Float32Array(psi as ArrayBuffer), lost: new Float32Array(lost as ArrayBuffer) };
  }

  /** ψ in one cell. */
  async readCell(ix: number, iy: number): Promise<[number, number]> {
    if (this.disposed) throw new Error('GpuWave.readCell after dispose');
    const v = new Float32Array((await this.renderer.getArrayBufferAsync(this.psi.value, null, 8 * (iy * this.n + ix), 8)) as ArrayBuffer);
    return [v[0]!, v[1]!];
  }

  /** Bind the buffers once, so that a pending upload is written before a copy. */
  private touch(): void {
    this.kernels.sum.run(this.renderer);
  }

  async observe(window: Rect | null, energy: boolean): Promise<WaveObservation> {
    if (this.disposed) throw new Error('GpuWave.observe after dispose');
    const r = this.rect.value;
    if (window) r.set(window.x0, window.y0, window.x1, window.y1);
    else r.set(1, 1, 0, 0);
    this.kernels.sum.run(this.renderer);
    const first = this.renderer.getArrayBufferAsync(this.sums.value);
    let second: Promise<ArrayBuffer> | null = null;
    if (energy) {
      const { toRows, toColumns, sumK } = this.kernels;
      void this.renderer.compute([toRows.node, toColumns.node, sumK.node]);
      second = this.renderer.getArrayBufferAsync(this.sums.value) as Promise<ArrayBuffer>;
    }
    const a = new Float32Array((await first) as ArrayBuffer);
    const s = new Float64Array(7);
    let peak = 0;
    for (let i = 0; i < a.length; i += 8) {
      for (let k = 0; k < 7; k++) s[k]! += a[i + k]!;
      peak = Math.max(peak, a[i + 7]!);
    }
    const A = this.dx * this.dx;
    let kinetic: number | null = null;
    if (second) {
      const b = new Float32Array(await second);
      kinetic = 0;
      for (let i = 0; i < b.length; i += 8) kinetic += b[i]!;
      kinetic *= 0.5 * A;
    }
    return { norm: s[0]! * A, x: s[1]! * A, y: s[2]! * A, potential: s[3]! * A, inside: s[4]! * A, lost: s[5]!, lostInside: s[6]!, peak, kinetic };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const k of Object.values(this.kernels)) k.dispose();
    for (const b of [this.psi, this.spectrum, this.medium, this.lost, this.sums, ...this.tables]) b.value.dispose();
  }
}
