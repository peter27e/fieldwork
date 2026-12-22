import * as THREE from 'three/webgpu';
import { If, Loop, abs, cos, cross, dot, float, int, max, mod, normalize, sin, sqrt, texture, uint, uniform, uniformArray, vec4 } from 'three/tsl';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources, ParticleState } from '../physics/vectors/types';
import { setDotCount, softDotMaterial, softDotMesh } from '../render/dots';
import { createFieldUniforms, fieldB, fieldE, packFieldUniforms, type FieldUniforms } from './fieldsTSL';
import { ComputeKernel, Vec4Buffer, greyRampTexture, hashU32, lutColor, rand01 } from './gpgpu';

/** A TSL node of any type (see gpgpu.ts). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export const MAX_SWARM_GUNS = 4;
/** At most this many slots along one side (1024² ≈ 10⁶ particles). */
const MAX_SIDE = 1024;
/** Boris substeps done inside one compute pass; step(n) issues ⌈n / MAX_SUBSTEPS⌉ passes. */
export const MAX_SUBSTEPS = 64;

export interface SwarmGun {
  pos: Vec3;
  dir: Vec3;
  /** Launch speed as a fraction of c (β). */
  speed: number;
  q: number;
  m: number;
  /** Cone half-angle in radians; directions are uniform over the cone's solid angle. */
  spread: number;
}

export interface GpuSwarmOptions {
  /** The swarm has side² particle slots. */
  side: number;
  /** Maximum particle age = emission cycle length, in natural time units. */
  maxAge?: number;
  /** Half-size of the workspace cube; particles leaving it die. */
  bounds?: number;
  /** 1D colour map (n × 1) for speed; the caller keeps ownership. */
  colormap?: THREE.Texture | null;
  /** Dot size in CSS pixels. */
  pointSize?: number;
}

export interface SwarmParticle {
  pos: Vec3;
  /** Proper velocity γ·v, staggered half a step behind pos. */
  u: Vec3;
  age: number;
  alive: boolean;
  qm: number;
}

/** The running state of a beam, for saves: both state buffers, and the time the emission schedule is at. */
export interface SwarmRun {
  side: number;
  time: number;
  /** Per slot: position, age. */
  pos: Float32Array;
  /** Per slot: proper velocity u, q/m. */
  vel: Float32Array;
}

/**
 * Largest |component| of u = γ·v a particle may reach (natural units, c ~ 1); past it the particle is
 * removed. It stops a diverging particle while its numbers are still finite: |u|² ≤ 3·10³⁰ is far below
 * the float32 maximum 3.4·10³⁸. The check must come before an overflow, because WGSL lets a compiler assume
 * that NaN and infinity never occur (§15.7), so testing for them afterwards may be optimised away.
 */
const U_MAX = 1e15;

// Boris kick and drift: the same scheme as physics/vectors/boris.ts (contract), in float32.

const gammaOf = (u: AnyNode, f: FieldUniforms): AnyNode => sqrt(dot(u, u).mul(f.invC2).add(1));

/** Half E kick, magnetic rotation with γ of the half-kicked u, half E kick. */
function borisKick(u: AnyNode, x: AnyNode, qm: AnyNode, dt: AnyNode, f: FieldUniforms): AnyNode {
  const E: AnyNode = fieldE(x, f).toVar();
  const B: AnyNode = fieldB(x, f).toVar();
  const h: AnyNode = float(0.5).mul(qm).mul(dt).toVar();
  const um: AnyNode = u.add(h.mul(E)).toVar();
  const t: AnyNode = h.div(gammaOf(um, f)).mul(B).toVar();
  const s: AnyNode = float(2).div(dot(t, t).add(1)).mul(t).toVar();
  const up: AnyNode = um.add(cross(um, t)).toVar();
  return um.add(cross(up, s)).add(h.mul(E));
}

const vec4s = (): THREE.Vector4[] => Array.from({ length: MAX_SWARM_GUNS }, () => new THREE.Vector4());

/**
 * Thousands of charged test particles under the Lorentz force, pushed on the GPU with the
 * relativistic Boris scheme (float32). State lives in two storage buffers updated in place:
 * (position, age) and (u, q/m); age < 0 marks a slot that is dead or not yet born. step(n) runs up to
 * MAX_SUBSTEPS substeps per compute pass, entirely on the GPU; births follow the deterministic
 * schedule in emission.ts.
 */
export class GpuSwarm {
  readonly points: THREE.Mesh;
  private renderer: THREE.WebGPURenderer;
  private baseSide: number;
  /** Side the quality setting asks for; a restored beam may have another one until that setting changes. */
  private wantedSide: number;
  private _side: number;
  private pos!: Vec4Buffer;
  private vel!: Vec4Buffer;
  private kernel!: ComputeKernel;
  private fields: FieldUniforms = createFieldUniforms();
  private gunPos = vec4s(); // xyz, w = 1 − cos(spread)
  private gunDir = vec4s(); // unit direction, w = |u| = γ·β·c
  private gunE1 = vec4s(); // unit vector ⊥ dir, w = q/m
  private gunE2 = vec4s(); // dir × e1
  private gunNodes = {
    pos: uniformArray(this.gunPos, 'vec4'),
    dir: uniformArray(this.gunDir, 'vec4'),
    e1: uniformArray(this.gunE1, 'vec4'),
    e2: uniformArray(this.gunE2, 'vec4'),
  };
  private u = {
    steps: uniform(0, 'int'),
    dt: uniform(0),
    /** Simulation time modulo the cycle, and ⌊time / cycle⌋, at the start of a pass. */
    timeMod: uniform(0),
    cycleIndex: uniform(0, 'int'),
    cycle: uniform(200),
    bounds: uniform(12),
    gunCount: uniform(0, 'int'),
    betaRange: uniform(new THREE.Vector2(0, 1)),
    pointSize: uniform(2.5),
    intensity: uniform(1),
  };
  private colormap: THREE.TextureNode;
  private fallbackLut: THREE.DataTexture | null = null;
  private guns: SwarmGun[] = [];
  private c = 1;
  private _time = 0;
  private cycle: number;

  constructor(renderer: THREE.WebGPURenderer, opts: GpuSwarmOptions) {
    this.renderer = renderer;
    this.baseSide = Math.max(1, Math.round(opts.side));
    this._side = this.wantedSide = this.baseSide;
    this.cycle = opts.maxAge ?? 200;
    this.u.cycle.value = this.cycle;
    this.u.bounds.value = opts.bounds ?? 12;
    this.u.pointSize.value = opts.pointSize ?? 2.5;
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

  /** Simulation time since the last reset, in natural units. */
  get time(): number {
    return this._time;
  }

  setFields(src: FieldSources, k: Constants): void {
    packFieldUniforms(src, k, this.fields);
    if (k.c !== this.c) {
      this.c = k.c;
      this.packGuns();
    }
  }

  setGuns(guns: SwarmGun[]): void {
    this.guns = guns.slice(0, MAX_SWARM_GUNS).map((g) => ({ ...g, pos: [...g.pos], dir: [...g.dir] }));
    this.packGuns();
  }

  /** Emission cycle = maximum age, natural time units. */
  setMaxAge(maxAge: number): void {
    this.cycle = Math.max(maxAge, 1e-6);
    this.u.cycle.value = this.cycle;
  }

  setBounds(bounds: number): void {
    this.u.bounds.value = bounds;
  }

  /** Colour-map range in β = |v|/c. */
  setBetaRange(min: number, max: number): void {
    this.u.betaRange.value.set(min, max);
  }

  setPointSize(px: number): void {
    this.u.pointSize.value = px;
  }

  setIntensity(x: number): void {
    this.u.intensity.value = x;
  }

  /** Speed colour map (caller-owned), or null for the built-in grey ramp. */
  setColormap(tex: THREE.Texture | null): void {
    this.colormap.value = tex ?? this.fallback();
  }

  /**
   * Advance every live particle by nSteps Boris steps of size dt (dt < 0 runs backwards:
   * drift then kick, no births). No CPU round-trips.
   */
  step(nSteps: number, dt: number): void {
    let left = Math.max(0, Math.floor(nSteps));
    if (left === 0 || dt === 0) return;
    const u = this.u;
    u.dt.value = dt;
    while (left > 0) {
      const n = Math.min(left, MAX_SUBSTEPS);
      u.steps.value = n;
      u.timeMod.value = ((this._time % this.cycle) + this.cycle) % this.cycle;
      u.cycleIndex.value = Math.floor(this._time / this.cycle);
      this.kernel.run(this.renderer);
      this._time += n * dt;
      left -= n;
    }
  }

  /** All slots dead; emission restarts at time 0. */
  reset(): void {
    const n = this.count;
    const pos = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) pos[i * 4 + 3] = -1;
    this.upload(pos, new Float32Array(n * 4));
  }

  /**
   * Put explicit particles into slots 0 … k − 1 (all other slots dead) and restart the clock.
   * `u` is taken as given, i.e. already staggered half a step behind `pos` (as after borisInit).
   */
  setParticles(states: ParticleState[]): void {
    const n = this.count;
    const pos = new Float32Array(n * 4);
    const vel = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const s = states[i];
      if (!s) {
        pos[i * 4 + 3] = -1;
        continue;
      }
      pos.set([s.pos[0], s.pos[1], s.pos[2], 0], i * 4);
      vel.set([s.u[0], s.u[1], s.u[2], s.q / s.m], i * 4);
    }
    this.upload(pos, vel);
  }

  /** Read back `count` slots starting at `offset` (asynchronous, no pipeline stall). */
  async read(count: number, offset = 0): Promise<SwarmParticle[]> {
    const first = Math.max(0, Math.min(offset, this.count - 1));
    const n = Math.min(this.count - first, Math.max(1, count));
    // Both copies are queued before the first await, so they belong to the same step and survive a dispose().
    const [pos, vel] = await Promise.all([this.pos.read(this.renderer, first, n), this.vel.read(this.renderer, first, n)]);
    const out: SwarmParticle[] = [];
    for (let j = 0; j < 4 * n; j += 4) {
      const age = pos[j + 3]!;
      out.push({
        pos: [pos[j]!, pos[j + 1]!, pos[j + 2]!],
        u: [vel[j]!, vel[j + 1]!, vel[j + 2]!],
        age,
        alive: age >= 0,
        qm: vel[j + 3]!,
      });
    }
    return out;
  }

  /** Scale the particle count with the quality setting: count ≈ side² · simScale. Resets the swarm. */
  setQuality(simScale: number): void {
    const side = Math.min(MAX_SIDE, Math.max(8, Math.round(this.baseSide * Math.sqrt(Math.max(simScale, 0.01)))));
    if (side === this.wantedSide) return;
    this.wantedSide = side;
    this.resizeTo(side);
    this.reset();
  }

  /** The running state, for a save. The copies are queued during the call, so they belong to one step. */
  async capture(): Promise<SwarmRun> {
    const { side, time } = this;
    const [pos, vel] = await Promise.all([this.pos.read(this.renderer), this.vel.read(this.renderer)]);
    return { side, time, pos, vel };
  }

  /**
   * Continue from a captured running state; set the fields and guns first. The swarm takes over the capture's number
   * of slots, because births follow from it. False, with nothing changed, if `run` is damaged.
   */
  restore(run: unknown): boolean {
    const r = run as Partial<SwarmRun> | null;
    const n = r && Number.isInteger(r.side) && r.side! >= 1 && r.side! <= MAX_SIDE ? 4 * r.side! * r.side! : 0;
    if (!r || n === 0 || !Number.isFinite(r.time)) return false;
    if (![r.pos, r.vel].every((b) => b instanceof Float32Array && b.length === n && b.every(Number.isFinite))) return false;
    if (r.side !== this._side) this.resizeTo(r.side!);
    this.upload(r.pos!, r.vel!);
    this._time = r.time!;
    return true;
  }

  private resizeTo(side: number): void {
    if (side === this._side) return;
    this._side = side;
    this.release();
    this.points.material = this.build();
    setDotCount(this.points, this.count);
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
    this.pos.dispose();
    this.vel.dispose();
    this.kernel.dispose();
    (this.points.material as THREE.Material).dispose();
  }

  /** Buffers, step kernel and dot material for the current number of slots. */
  private build(): THREE.NodeMaterial {
    this.pos = new Vec4Buffer(this.count);
    this.vel = new Vec4Buffer(this.count);
    this.kernel = new ComputeKernel(this.count, (i) => this.stepBody(i));
    const P: AnyNode = this.pos.node.toAttribute();
    const V: AnyNode = this.vel.node.toAttribute();
    const w = dot(V.xyz, V.xyz).mul(this.fields.invC2);
    const beta = sqrt(w.div(w.add(1))); // |v|/c = |u|/(γ·c)
    const range: AnyNode = this.u.betaRange;
    return softDotMaterial({
      position: P.xyz,
      visible: P.w.greaterThanEqual(0),
      color: lutColor(this.colormap, beta.sub(range.x).div(max(range.y.sub(range.x), 1e-6))),
      size: this.u.pointSize,
      intensity: this.u.intensity,
    });
  }

  /** One pass of `steps` Boris steps for slot i. */
  private stepBody(i: AnyNode): void {
    const f = this.fields;
    const u = this.u as unknown as Record<string, AnyNode>;
    const guns = this.gunNodes as unknown as Record<'pos' | 'dir' | 'e1' | 'e2', AnyNode>;
    const P: AnyNode = this.pos.node.element(i);
    const V: AnyNode = this.vel.node.element(i);
    const x: AnyNode = P.xyz.toVar();
    const age: AnyNode = P.w.toVar();
    const v: AnyNode = V.xyz.toVar();
    const qm: AnyNode = V.w.toVar();
    const slot: AnyNode = int(i).toVar();

    // Emission schedule, see emission.ts.
    const g: AnyNode = int(0).toVar();
    const phase: AnyNode = float(0).toVar();
    If(u.gunCount!.greaterThan(0), () => {
      g.assign(slot.mod(u.gunCount));
      const n = int(this.count).sub(g).add(u.gunCount).sub(1).div(u.gunCount);
      phase.assign(float(slot.div(u.gunCount)).add(0.5).div(float(n)).mul(u.cycle));
    });

    Loop({ start: int(0), end: u.steps, type: 'int', condition: '<' }, ({ i: j }: { i: AnyNode }) => {
      If(u.dt!.greaterThan(0), () => {
        If(u.gunCount!.greaterThan(0), () => {
          const t0: AnyNode = u.timeMod!.add(float(j).mul(u.dt)).toVar();
          const wait: AnyNode = mod(phase.sub(t0), u.cycle).toVar();
          If(wait.lessThan(u.dt), () => {
            const cycle = u.cycleIndex!.add(int(t0.add(wait).div(u.cycle).floor()));
            const seed: AnyNode = hashU32(uint(slot).bitXor(hashU32(uint(cycle).mul(uint(2654435769))))).toVar();
            const omc: AnyNode = rand01(seed).mul(guns.pos.element(g).w).toVar(); // 1 − cos θ, uniform in solid angle
            const sinT: AnyNode = sqrt(max(omc.mul(float(2).sub(omc)), 0)).toVar();
            // WGSL specifies sin and cos on [−π, π] only (absolute error ≤ 2⁻¹¹); normalising keeps |u| = γ·β·c.
            const ph: AnyNode = rand01(seed).sub(0.5).mul(2 * Math.PI).toVar();
            const side = cos(ph).mul(guns.e1.element(g).xyz).add(sin(ph).mul(guns.e2.element(g).xyz));
            const d: AnyNode = normalize(float(1).sub(omc).mul(guns.dir.element(g).xyz).add(sinT.mul(side))).toVar();
            x.assign(guns.pos.element(g).xyz);
            qm.assign(guns.e1.element(g).w);
            v.assign(borisKick(guns.dir.element(g).w.mul(d).toVar(), x, qm, u.dt!.mul(-0.5), f)); // u(t) → u(t − dt/2)
            age.assign(0);
          });
        });
        If(age.greaterThanEqual(0), () => {
          v.assign(borisKick(v, x, qm, u.dt, f));
          x.addAssign(u.dt!.div(gammaOf(v, f)).mul(v));
          age.addAssign(u.dt);
        });
      }).ElseIf(age.greaterThanEqual(0), () => {
        // dt < 0: drift then kick, the exact inverse of a forward step. No births.
        x.addAssign(u.dt!.div(gammaOf(v, f)).mul(v));
        v.assign(borisKick(v, x, qm, u.dt, f));
        age.assign(max(age.add(u.dt), 0));
      });
      If(age.greaterThanEqual(0), () => {
        const ax: AnyNode = abs(x).toVar();
        const au: AnyNode = abs(v).toVar();
        // The slack keeps round-off in the summed age from killing a particle one step before its rebirth.
        const gone = max(ax.x, max(ax.y, ax.z))
          .greaterThan(u.bounds)
          .or(age.greaterThan(u.cycle!.add(abs(u.dt).mul(1.5))))
          .or(max(au.x, max(au.y, au.z)).greaterThan(U_MAX));
        If(gone, () => {
          age.assign(-1);
        });
      });
    });
    P.assign(vec4(x, age));
    V.assign(vec4(v, qm));
  }

  private upload(pos: Float32Array, vel: Float32Array): void {
    this.pos.upload(pos);
    this.vel.upload(vel);
    this._time = 0;
  }

  private packGuns(): void {
    this.guns.forEach((g, i) => {
      const len = Math.hypot(g.dir[0], g.dir[1], g.dir[2]) || 1;
      const d: Vec3 = [g.dir[0] / len, g.dir[1] / len, g.dir[2] / len];
      // e1 ⊥ d, e2 = d × e1 (same construction as vec3.perpendicular)
      const h: Vec3 = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      let e1: Vec3 = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]];
      const l1 = Math.hypot(e1[0], e1[1], e1[2]);
      e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
      const e2: Vec3 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
      const beta = Math.min(Math.max(g.speed, 0), 1 - 1e-9);
      const uMag = (beta * this.c) / Math.sqrt(1 - beta * beta); // γ·β·c
      const s = Math.sin(Math.max(g.spread, 0) / 2);
      this.gunPos[i]!.set(g.pos[0], g.pos[1], g.pos[2], 2 * s * s); // 1 − cos(spread) without cancellation
      this.gunDir[i]!.set(d[0], d[1], d[2], uMag);
      this.gunE1[i]!.set(e1[0], e1[1], e1[2], g.q / g.m);
      this.gunE2[i]!.set(e2[0], e2[1], e2[2], 0);
    });
    this.u.gunCount.value = this.guns.length;
  }
}
