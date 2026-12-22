import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, abs, cameraProjectionMatrix, float, instanceIndex, instancedArray, int, max, mod, modelViewMatrix,
  positionGeometry, select, texture, uint, uniform, uniformArray, varying, vec2, vec3, vec4, viewportSize, wgslFn,
} from 'three/tsl';
import type { Constants, FieldSources, ParticleState } from '../physics/vectors/types';
import type { SwarmGun, SwarmParticle } from '../gpu/gpuSwarm';
import { MAX_FIELD_CHARGES, MAX_FIELD_WIRES, createFieldUniforms, packFieldUniforms } from '../gpu/fieldsGLSL';

/**
 * TRIAL, throwaway: the Boris beam of src/gpu/gpuSwarm.ts as a WebGPU compute shader, the same scheme
 * line by line. State lives in two storage buffers updated in place (no ping-pong textures).
 *
 * The arithmetic is WGSL, so it reads like the GLSL it came from; TSL only does loops, buffers and uniforms.
 * WGSL (§15.7.4) promises for f32 what GLSL ES 3.00 does for highp: + − × correctly rounded, division
 * 2.5 ULP, inverseSqrt 2 ULP. So tests/gpu/errorModel.ts applies unchanged. sin and cos are only specified on [−π, π].
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the TSL typings do not cover wgslFn results
type N = any;

const MAX_GUNS = 4;
const MAX_SUBSTEPS = 64;

const chargeE = wgslFn(/* wgsl */ `
fn chargeE(p: vec3<f32>, pos: vec4<f32>, shape: vec4<f32>) -> vec3<f32> {
  let d = p - pos.xyz;
  let ir = inverseSqrt(max(dot(d, d), shape.x));
  return (pos.w * ir * ir * ir) * d;
}`) as N;

const wireB = wgslFn(/* wgsl */ `
fn wireB(p: vec3<f32>, point: vec4<f32>, dir: vec4<f32>) -> vec3<f32> {
  let c = cross(dir.xyz, p - point.xyz);
  return (dir.w / max(dot(c, c), point.w)) * c;
}`) as N;

const gammaOf = wgslFn(/* wgsl */ `
fn gammaOf(u: vec3<f32>, invC2: f32) -> f32 {
  return sqrt(1.0 + dot(u, u) * invC2);
}`) as N;

// Half E kick, magnetic rotation with γ of the half-kicked u, half E kick.
const borisKick = wgslFn(/* wgsl */ `
fn borisKick(u: vec3<f32>, E: vec3<f32>, B: vec3<f32>, qm: f32, dt: f32, invC2: f32) -> vec3<f32> {
  let h = 0.5 * qm * dt;
  let um = u + h * E;
  let t = (h / sqrt(1.0 + dot(um, um) * invC2)) * B;
  let s = (2.0 / (1.0 + dot(t, t))) * t;
  let up = um + cross(um, t);
  return um + cross(up, s) + h * E;
}`) as N;

const fwHash = wgslFn(/* wgsl */ `
fn fwHash(x: u32) -> u32 {
  let state = x * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}`) as N;

const coneDir = wgslFn(/* wgsl */ `
fn coneDir(r1: u32, r2: u32, omcMax: f32, dir: vec3<f32>, e1: vec3<f32>, e2: vec3<f32>) -> vec3<f32> {
  let omc = f32(r1 >> 8u) * (1.0 / 16777216.0) * omcMax; // 1 - cos(theta), uniform in solid angle
  let sinT = sqrt(max(omc * (2.0 - omc), 0.0));
  let ph = 6.283185307179586 * (f32(r2 >> 8u) * (1.0 / 16777216.0) - 0.5); // in [-pi, pi)
  return normalize((1.0 - omc) * dir + sinT * (cos(ph) * e1 + sin(ph) * e2));
}`) as N;

const vec4s = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());

export class WgpuSwarm {
  readonly points: THREE.Mesh;
  readonly count: number;
  private pos: N;
  private vel: N;
  private kernel: THREE.ComputeNode;
  private packed = createFieldUniforms();
  private chargePos = vec4s(MAX_FIELD_CHARGES);
  private chargeShape = vec4s(MAX_FIELD_CHARGES);
  private wirePoint = vec4s(MAX_FIELD_WIRES);
  private wireDir = vec4s(MAX_FIELD_WIRES);
  private gunPos = vec4s(MAX_GUNS);
  private gunDir = vec4s(MAX_GUNS);
  private gunE1 = vec4s(MAX_GUNS);
  private gunE2 = vec4s(MAX_GUNS);
  private u = {
    nq: uniform(0, 'int'),
    nw: uniform(0, 'int'),
    E0: uniform(new THREE.Vector3()),
    B0: uniform(new THREE.Vector3()),
    invC2: uniform(1),
    steps: uniform(0, 'int'),
    dt: uniform(0),
    timeMod: uniform(0),
    cycleIndex: uniform(0, 'int'),
    cycle: uniform(200),
    bounds: uniform(12),
    guns: uniform(0, 'int'),
    betaMin: uniform(0),
    betaMax: uniform(1),
    pointSize: uniform(2.5),
  };
  private c = 1;
  private time = 0;

  constructor(
    private renderer: THREE.WebGPURenderer,
    opts: { side: number; maxAge: number; bounds: number; colormap: THREE.Texture; pointSize?: number },
  ) {
    this.count = opts.side * opts.side;
    this.u.cycle.value = opts.maxAge;
    this.u.bounds.value = opts.bounds;
    this.u.pointSize.value = opts.pointSize ?? 2.5;
    const start = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) start[i * 4 + 3] = -1;
    this.pos = instancedArray(start, 'vec4');
    this.vel = instancedArray(new Float32Array(this.count * 4), 'vec4');
    this.kernel = this.buildKernel();
    this.points = this.buildPoints(opts.colormap);
  }

  private buildKernel(): THREE.ComputeNode {
    const u = this.u as Record<string, N>;
    const cp = uniformArray(this.chargePos, 'vec4') as N;
    const cs = uniformArray(this.chargeShape, 'vec4') as N;
    const wp = uniformArray(this.wirePoint, 'vec4') as N;
    const wd = uniformArray(this.wireDir, 'vec4') as N;
    const gp = uniformArray(this.gunPos, 'vec4') as N;
    const gd = uniformArray(this.gunDir, 'vec4') as N;
    const g1 = uniformArray(this.gunE1, 'vec4') as N;
    const g2 = uniformArray(this.gunE2, 'vec4') as N;
    const total = this.count;

    /** u after a kick of length dt at x: reads both fields there, then the Boris rotation. */
    const kick = Fn(([v, x, qm, dt]: N[]) => {
      const E = vec3(0).toVar();
      const B = vec3(0).toVar();
      Loop({ start: int(0), end: u.nq, type: 'int', condition: '<' }, ({ i }: N) => {
        E.addAssign(chargeE({ p: x, pos: cp.element(i), shape: cs.element(i) }));
      });
      Loop({ start: int(0), end: u.nw, type: 'int', condition: '<' }, ({ i }: N) => {
        B.addAssign(wireB({ p: x, point: wp.element(i), dir: wd.element(i) }));
      });
      return borisKick({ u: v, E: E.add(u.E0), B: B.add(u.B0), qm, dt, invC2: u.invC2 });
    }) as N;

    return (Fn(() => {
      const P = this.pos.element(instanceIndex);
      const V = this.vel.element(instanceIndex);
      const x = P.xyz.toVar();
      const age = P.w.toVar();
      const v = V.xyz.toVar();
      const qm = V.w.toVar();
      const slot = int(instanceIndex).toVar();

      // Emission schedule, see src/gpu/emission.ts.
      const g = int(0).toVar();
      const phase = float(0).toVar();
      If(u.guns.greaterThan(0), () => {
        g.assign(slot.mod(u.guns));
        const n = int(total).sub(g).add(u.guns).sub(1).div(u.guns);
        phase.assign(float(slot.div(u.guns)).add(0.5).div(float(n)).mul(u.cycle));
      });

      Loop({ start: int(0), end: u.steps, type: 'int', condition: '<' }, ({ i: j }: N) => {
        If(u.dt.greaterThan(0), () => {
          If(u.guns.greaterThan(0), () => {
            const t0 = u.timeMod.add(float(j).mul(u.dt)).toVar();
            const wait = mod(phase.sub(t0), u.cycle).toVar();
            If(wait.lessThan(u.dt), () => {
              const cycle = u.cycleIndex.add(int(t0.add(wait).div(u.cycle).floor()));
              const seed = fwHash({ x: uint(slot).bitXor(fwHash({ x: uint(cycle).mul(uint(2654435769)) })) }).toVar();
              const r1 = fwHash({ x: seed }).toVar();
              const r2 = fwHash({ x: r1 }).toVar();
              const d = coneDir({ r1, r2, omcMax: gp.element(g).w, dir: gd.element(g).xyz, e1: g1.element(g).xyz, e2: g2.element(g).xyz });
              x.assign(gp.element(g).xyz);
              qm.assign(g1.element(g).w);
              v.assign(kick(gd.element(g).w.mul(d), x, qm, u.dt.mul(-0.5))); // u(t) → u(t − dt/2)
              age.assign(0);
            });
          });
          If(age.greaterThanEqual(0), () => {
            v.assign(kick(v, x, qm, u.dt));
            x.addAssign(u.dt.div(gammaOf({ u: v, invC2: u.invC2 })).mul(v));
            age.addAssign(u.dt);
          });
        }).ElseIf(age.greaterThanEqual(0), () => {
          // dt < 0: drift then kick, the exact inverse of a forward step. No births.
          x.addAssign(u.dt.div(gammaOf({ u: v, invC2: u.invC2 })).mul(v));
          v.assign(kick(v, x, qm, u.dt));
          age.assign(max(age.add(u.dt), 0));
        });
        const ax = abs(x).toVar() as N;
        const gone = max(ax.x, max(ax.y, ax.z)).greaterThan(u.bounds).or(age.greaterThan(u.cycle.add(abs(u.dt).mul(1.5))));
        If(age.greaterThanEqual(0).and(gone), () => {
          age.assign(-1);
        });
      });
      P.assign(vec4(x, age));
      V.assign(vec4(v, qm));
    })() as N).compute(this.count);
  }

  /** WebGPU has no sized points: one small camera-facing quad per slot, sized in pixels. */
  private buildPoints(lut: THREE.Texture): THREE.Mesh {
    const u = this.u as Record<string, N>;
    const P = this.pos.toAttribute();
    const V = this.vel.toAttribute();
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.blending = THREE.AdditiveBlending;
    const corner = positionGeometry.xy as N; // −1 … 1
    const w = V.xyz.dot(V.xyz).mul(u.invC2);
    const beta = w.div(w.add(1)).sqrt();
    const s = beta.sub(u.betaMin).div(max(u.betaMax.sub(u.betaMin), 1e-6)).clamp(0, 1);
    const n = (lut.image as { width: number }).width;
    const at = varying(s.mul(n - 1).add(0.5).div(n)) as N;
    const q = varying(corner) as N;
    mat.vertexNode = Fn(() => {
      const clip = (cameraProjectionMatrix as N).mul(modelViewMatrix).mul(vec4(P.xyz, 1)).toVar();
      clip.xy.addAssign(corner.mul(u.pointSize).div(viewportSize).mul(clip.w));
      return select(P.w.lessThan(0), vec4(0, 0, 2, 1), clip); // dead: outside the clip volume
    })() as N;
    mat.fragmentNode = Fn(() => {
      const r2 = q.dot(q).toVar();
      r2.greaterThan(1).discard();
      const a = r2.oneMinus();
      return vec4((texture(lut, vec2(at, 0.5)) as N).level(0).rgb, a.mul(a));
    })() as N;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new THREE.Mesh(geo, mat);
    (mesh as unknown as { count: number }).count = this.count;
    mesh.frustumCulled = false;
    return mesh;
  }

  setFields(src: FieldSources, k: Constants): void {
    const p = this.packed;
    packFieldUniforms(src, k, p);
    this.chargePos.forEach((v, i) => v.fromArray(p.fwChargePos.value, i * 4));
    this.chargeShape.forEach((v, i) => v.fromArray(p.fwChargeShape.value, i * 4));
    this.wirePoint.forEach((v, i) => v.fromArray(p.fwWirePoint.value, i * 4));
    this.wireDir.forEach((v, i) => v.fromArray(p.fwWireDir.value, i * 4));
    this.u.nq.value = p.fwChargeCount.value;
    this.u.nw.value = p.fwWireCount.value;
    this.u.E0.value.fromArray(p.fwE0.value);
    this.u.B0.value.fromArray(p.fwB0.value);
    this.u.invC2.value = p.fwInvC2.value;
    this.c = k.c;
  }

  /** Same packing as GpuSwarm.packGuns. Call after setFields (needs c). */
  setGuns(guns: SwarmGun[]): void {
    guns.slice(0, MAX_GUNS).forEach((g, i) => {
      const d = new THREE.Vector3(...g.dir).normalize();
      const e1 = d.clone().cross(Math.abs(d.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
      const e2 = d.clone().cross(e1);
      const beta = Math.min(Math.max(g.speed, 0), 1 - 1e-9);
      const s = Math.sin(Math.max(g.spread, 0) / 2);
      this.gunPos[i]!.set(...g.pos, 2 * s * s);
      this.gunDir[i]!.set(d.x, d.y, d.z, (beta * this.c) / Math.sqrt(1 - beta * beta));
      this.gunE1[i]!.set(e1.x, e1.y, e1.z, g.q / g.m);
      this.gunE2[i]!.set(e2.x, e2.y, e2.z, 0);
    });
    this.u.guns.value = Math.min(guns.length, MAX_GUNS);
  }

  setBetaRange(min: number, max_: number): void {
    this.u.betaMin.value = min;
    this.u.betaMax.value = max_;
  }

  step(nSteps: number, dt: number): void {
    const L = this.u.cycle.value;
    this.u.dt.value = dt;
    for (let left = nSteps; left > 0; ) {
      const n = Math.min(left, MAX_SUBSTEPS);
      this.u.steps.value = n;
      this.u.timeMod.value = ((this.time % L) + L) % L;
      this.u.cycleIndex.value = Math.floor(this.time / L);
      this.renderer.compute(this.kernel);
      this.time += n * dt;
      left -= n;
    }
  }

  setParticles(states: ParticleState[]): void {
    const pos = this.pos.value.array as Float32Array;
    const vel = this.vel.value.array as Float32Array;
    pos.fill(0);
    vel.fill(0);
    for (let i = 0; i < this.count; i++) {
      const s = states[i];
      pos.set(s ? [...s.pos, 0] : [0, 0, 0, -1], i * 4);
      if (s) vel.set([...s.u, s.q / s.m], i * 4);
    }
    this.pos.value.needsUpdate = true;
    this.vel.value.needsUpdate = true;
    this.time = 0;
  }

  async read(n = this.count): Promise<SwarmParticle[]> {
    const pos = new Float32Array(await this.renderer.getArrayBufferAsync(this.pos.value));
    const vel = new Float32Array(await this.renderer.getArrayBufferAsync(this.vel.value));
    return Array.from({ length: n }, (_, i) => {
      const [x, y, z, age] = pos.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      const [a, b, c, qm] = vel.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      return { pos: [x, y, z], u: [a, b, c], age, alive: age >= 0, qm };
    });
  }

  dispose(): void {
    this.kernel.dispose();
    (this.points.material as THREE.Material).dispose();
    this.points.geometry.dispose();
    this.pos.dispose();
    this.vel.dispose();
  }
}

