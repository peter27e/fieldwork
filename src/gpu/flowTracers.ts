import * as THREE from 'three/webgpu';
import { Break, If, Loop, abs, bool, float, instanceIndex, int, length, log2, max, smoothstep, texture, uint, uniform, vec3, vec4, Fn } from 'three/tsl';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources } from '../physics/vectors/types';
import { setDotCount, softDotMaterial, softDotMesh } from '../render/dots';
import { createFieldUniforms, fieldB, fieldE, insideCharge, packFieldUniforms, type FieldUniforms } from './fieldsTSL';
import { ComputeKernel, Vec4Buffer, greyRampTexture, hashU32, lutColor, rand01 } from './gpgpu';

/** A TSL node of any type (see gpgpu.ts). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export type TracerField = 'E' | 'B';

/** Midpoint substeps per update at most: the bound of the shader's step loop. */
const MAX_TRACER_SUBSTEPS = 8;
/** Arc length per midpoint substep (cm) that update() aims for before hitting MAX_TRACER_SUBSTEPS. */
const TRACER_SUBSTEP_CM = 0.04;

export interface FlowTracersOptions {
  /** side² tracers. */
  side: number;
  bounds?: number;
  /** Visual speed along F̂ in cm per real second. */
  speed?: number;
  /** Mean lifetime in real seconds (each slot lives 0.5 … 1.5 × this). */
  maxAge?: number;
  /** Brightness range: lg|F| from `logRange[0]` (dark, and the "|F| ≈ 0" cut-off) to `logRange[1]`. */
  logRange?: [number, number];
  /** 1D colour map (n × 1) for brightness; caller keeps ownership. */
  colormap?: THREE.Texture | null;
  pointSize?: number;
}

export interface TracerSample {
  pos: Vec3;
  age: number;
  alive: boolean;
}

/**
 * Field-direction tracers (ILLUSTRATION, not particles): dots drift along F̂ (E or B) at a fixed
 * visual speed, brightness from lg|F| through a sequential colour map. A tracer respawns at a
 * random point of the cube when it leaves the cube, enters a charge ball, outlives its lifetime,
 * or the field falls below the bottom of the brightness range (where it would be invisible).
 */
export class FlowTracers {
  readonly points: THREE.Mesh;
  private renderer: THREE.WebGPURenderer;
  private baseSide: number;
  private _side: number;
  /** xyz position, w = age in seconds (< 0: waiting to spawn) */
  private state!: Vec4Buffer;
  private kernel!: ComputeKernel;
  private fields: FieldUniforms = createFieldUniforms();
  private u = {
    /** 0: E, 1: B */
    fieldKind: uniform(0, 'int'),
    maxAge: uniform(4),
    dt: uniform(0),
    /** Arc length per substep. */
    step: uniform(0),
    sub: uniform(1, 'int'),
    bounds: uniform(12),
    minField: uniform(1),
    frame: uniform(0, 'uint'),
    logRange: uniform(new THREE.Vector2(-3.5, 0)),
    pointSize: uniform(2),
    intensity: uniform(1),
  };
  private colormap: THREE.TextureNode;
  private fallbackLut: THREE.DataTexture | null = null;
  private frame = 0;
  private speed: number;

  constructor(renderer: THREE.WebGPURenderer, opts: FlowTracersOptions) {
    this.renderer = renderer;
    this.baseSide = Math.max(1, Math.round(opts.side));
    this._side = this.baseSide;
    this.speed = opts.speed ?? 2;
    this.u.maxAge.value = opts.maxAge ?? 4;
    this.u.bounds.value = opts.bounds ?? 12;
    this.u.pointSize.value = opts.pointSize ?? 2;
    this.setLogRange(...(opts.logRange ?? [-3.5, 0]));
    this.colormap = texture(opts.colormap ?? this.fallback());
    this.points = softDotMesh(this.count, this.build());
    this.reset();
  }

  get side(): number {
    return this._side;
  }

  get count(): number {
    return this._side * this._side;
  }

  setFields(src: FieldSources, k: Constants): void {
    packFieldUniforms(src, k, this.fields);
  }

  setField(f: TracerField): void {
    this.u.fieldKind.value = f === 'E' ? 0 : 1;
  }

  /** lg|F| range for brightness; below the lower end a tracer counts as "|F| ≈ 0" and respawns. */
  setLogRange(lo: number, hi: number): void {
    this.u.logRange.value.set(lo, hi);
    this.u.minField.value = Math.pow(10, lo);
  }

  setSpeed(cmPerSecond: number): void {
    this.speed = cmPerSecond;
  }

  setPointSize(px: number): void {
    this.u.pointSize.value = px;
  }

  setIntensity(x: number): void {
    this.u.intensity.value = x;
  }

  setColormap(tex: THREE.Texture | null): void {
    this.colormap.value = tex ?? this.fallback();
  }

  /** Advance by a real-time interval (clamped to 0.1 s so a stalled tab does not teleport tracers). */
  update(dtSeconds: number): void {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
    if (dt === 0) return;
    const ds = this.speed * dt;
    const sub = Math.min(MAX_TRACER_SUBSTEPS, Math.max(1, Math.ceil(ds / TRACER_SUBSTEP_CM)));
    const u = this.u;
    u.dt.value = dt;
    u.step.value = ds / sub;
    u.sub.value = sub;
    u.frame.value = this.frame++ >>> 0;
    this.kernel.run(this.renderer);
  }

  /** All tracers respawn on the next update. */
  reset(): void {
    const data = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) data[i * 4 + 3] = -1;
    this.state.upload(data);
    this.frame = 0;
  }

  async read(count: number, offset = 0): Promise<TracerSample[]> {
    const first = Math.max(0, Math.min(offset, this.count - 1));
    const n = Math.min(this.count - first, Math.max(1, count));
    const buf = await this.state.read(this.renderer, first, n);
    const out: TracerSample[] = [];
    for (let j = 0; j < 4 * n; j += 4) {
      out.push({ pos: [buf[j]!, buf[j + 1]!, buf[j + 2]!], age: buf[j + 3]!, alive: buf[j + 3]! >= 0 });
    }
    return out;
  }

  /** count ≈ side² · simScale. Resets the tracers. */
  setQuality(simScale: number): void {
    const side = Math.min(1024, Math.max(8, Math.round(this.baseSide * Math.sqrt(Math.max(simScale, 0.01)))));
    if (side === this._side) return;
    this._side = side;
    this.release();
    this.points.material = this.build();
    setDotCount(this.points, this.count);
    this.reset();
  }

  dispose(): void {
    this.release();
    this.points.geometry.dispose();
    this.fallbackLut?.dispose();
    this.fallbackLut = null;
    this.points.removeFromParent();
  }

  private fallback(): THREE.DataTexture {
    return (this.fallbackLut ??= greyRampTexture());
  }

  private release(): void {
    this.state.dispose();
    this.kernel.dispose();
    (this.points.material as THREE.Material).dispose();
  }

  /** E or B at p, whichever the tracers follow. */
  private field(p: AnyNode): AnyNode {
    return Fn(() => {
      const F: AnyNode = vec3(0).toVar();
      If(this.u.fieldKind.equal(0), () => {
        F.assign(fieldE(p, this.fields));
      }).Else(() => {
        F.assign(fieldB(p, this.fields));
      });
      return F;
    })();
  }

  /** Per-slot lifetime in 0.5 … 1.5 × maxAge, so respawns do not happen in sync. */
  private lifeOf(slot: AnyNode): AnyNode {
    return Fn(() => {
      const s = uint(slot).bitXor(uint(0x5bd1e995)).toVar();
      return rand01(s).add(0.5).mul(this.u.maxAge);
    })();
  }

  /** Buffer, update kernel and dot material for the current number of tracers. */
  private build(): THREE.NodeMaterial {
    this.state = new Vec4Buffer(this.count);
    this.kernel = new ComputeKernel(this.count, (i) => this.updateBody(i));
    const S: AnyNode = this.state.node.toAttribute();
    const range: AnyNode = this.u.logRange;
    const color = Fn(() => {
      // the max only keeps log2 finite at a field zero (WGSL may assume no infinities); it is black either way
      const lgF = log2(max(length(this.field(S.xyz)), 1e-30)).mul(Math.log10(2)); // lg|F|
      const t = lgF.sub(range.x).div(max(range.y.sub(range.x), 1e-6));
      const life: AnyNode = this.lifeOf(instanceIndex).toVar();
      const fade = smoothstep(0, 0.35, S.w).mul(float(1).sub(smoothstep(life.sub(0.5), life, S.w)));
      return lutColor(this.colormap, t).mul(fade);
    })();
    return softDotMaterial({
      position: S.xyz,
      visible: S.w.greaterThanEqual(0),
      color,
      size: this.u.pointSize,
      intensity: this.u.intensity,
    });
  }

  /** One frame of tracer i. */
  private updateBody(i: AnyNode): void {
    const f = this.fields;
    const u = this.u as unknown as Record<string, AnyNode>;
    const S: AnyNode = this.state.node.element(i);
    const p: AnyNode = S.xyz.toVar();
    const age: AnyNode = S.w.toVar();
    const life: AnyNode = this.lifeOf(i).toVar();
    const respawn: AnyNode = age.lessThan(0).or(age.greaterThan(life)).toVar();
    If(respawn.not(), () => {
      // Midpoint rule for dx/ds = F̂(x) at a fixed visual speed.
      Loop({ start: int(0), end: u.sub, type: 'int', condition: '<' }, () => {
        const F1: AnyNode = this.field(p).toVar();
        const m1: AnyNode = length(F1).toVar();
        If(m1.lessThan(u.minField), () => {
          respawn.assign(bool(true));
          Break();
        });
        const F2: AnyNode = this.field(p.add(u.step!.mul(0.5).div(m1).mul(F1)).toVar()).toVar();
        const m2: AnyNode = length(F2).toVar();
        If(m2.lessThan(u.minField), () => {
          respawn.assign(bool(true));
          Break();
        });
        p.addAssign(u.step!.div(m2).mul(F2));
      });
      age.addAssign(u.dt);
      const a: AnyNode = abs(p).toVar();
      const outside = max(a.x, max(a.y, a.z)).greaterThan(u.bounds);
      respawn.assign(respawn.or(outside).or(insideCharge(p, f)).or(length(this.field(p)).lessThan(u.minField)));
    });
    If(respawn, () => {
      const seed: AnyNode = hashU32(uint(i).bitXor(hashU32(u.frame!.mul(uint(2654435769)).add(uint(1))))).toVar();
      age.assign(-1);
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, () => {
        const rx = rand01(seed);
        const ry = rand01(seed);
        const rz = rand01(seed);
        const q: AnyNode = vec3(rx, ry, rz).mul(2).sub(1).mul(u.bounds).toVar();
        If(insideCharge(q, f).not().and(length(this.field(q)).greaterThanEqual(u.minField)), () => {
          p.assign(q);
          age.assign(0);
          Break();
        });
      });
    });
    S.assign(vec4(p, age));
  }
}
