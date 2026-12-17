import * as THREE from 'three';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources, ParticleState } from '../physics/vectors/types';
import { FIELD_GLSL, createFieldUniforms, packFieldUniforms, type FieldUniforms } from './fieldsGLSL';
import {
  ComputePass,
  DOT_FRAGMENT,
  HASH_GLSL,
  LUT_GLSL,
  computeMaterial,
  createFloatDataTexture,
  createFloatTarget,
  greyRampTexture,
  readRows,
} from './gpgpu';

export const MAX_SWARM_GUNS = 4;
/** Boris substeps done inside one draw call; step(n) issues ⌈n / MAX_SUBSTEPS⌉ passes. */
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
  /** Texture side; the swarm has side² particle slots. */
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

// Boris kick and drift: the same scheme as physics/vectors/boris.ts (contract), in float32.
const BORIS_GLSL = /* glsl */ `
float gammaOf(vec3 u) {
  return sqrt(1.0 + dot(u, u) * fwInvC2);
}

// Half E kick, magnetic rotation with γ of the half-kicked u, half E kick.
vec3 borisKick(vec3 u, vec3 p, float qm, float dt) {
  vec3 E = fieldE(p);
  vec3 B = fieldB(p);
  float h = 0.5 * qm * dt;
  vec3 um = u + h * E;
  vec3 t = (h / gammaOf(um)) * B;
  vec3 s = (2.0 / (1.0 + dot(t, t))) * t;
  vec3 up = um + cross(um, t);
  return um + cross(up, s) + h * E;
}
`;

const STEP_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
${FIELD_GLSL}
${HASH_GLSL}
${BORIS_GLSL}
#define MAX_GUNS ${MAX_SWARM_GUNS}
#define MAX_SUBSTEPS ${MAX_SUBSTEPS}
uniform highp sampler2D uPosTex; // xyz position, w = age (< 0: dead or not yet born)
uniform highp sampler2D uVelTex; // xyz proper velocity u = γ·v, w = q/m
uniform int uSide;
uniform int uSteps;
uniform float uDt;
uniform float uTimeMod;   // simulation time modulo uCycle at the start of this pass
uniform int uCycleIndex;  // ⌊simulation time / uCycle⌋ at the start of this pass
uniform float uCycle;
uniform float uBounds;
uniform int uGunCount;
uniform vec4 uGunPos[MAX_GUNS]; // xyz, w = 1 − cos(spread)
uniform vec4 uGunDir[MAX_GUNS]; // unit direction, w = |u| = γ·β·c
uniform vec4 uGunE1[MAX_GUNS];  // unit vector ⊥ dir, w = q/m
uniform vec4 uGunE2[MAX_GUNS];  // dir × e1
layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outVel;

void main() {
  ivec2 tc = ivec2(gl_FragCoord.xy);
  int slot = tc.y * uSide + tc.x;
  vec4 P = texelFetch(uPosTex, tc, 0);
  vec4 V = texelFetch(uVelTex, tc, 0);
  vec3 x = P.xyz;
  float age = P.w;
  vec3 u = V.xyz;
  float qm = V.w;

  // Emission schedule, see emission.ts.
  int g = 0;
  float phase = 0.0;
  if (uGunCount > 0) {
    g = slot % uGunCount;
    int n = (uSide * uSide - g + uGunCount - 1) / uGunCount;
    phase = (float(slot / uGunCount) + 0.5) / float(n) * uCycle;
  }

  for (int j = 0; j < MAX_SUBSTEPS; ++j) {
    if (j >= uSteps) break;
    if (uDt > 0.0) {
      if (uGunCount > 0) {
        float t0 = uTimeMod + float(j) * uDt;
        float wait = mod(phase - t0, uCycle);
        if (wait < uDt) {
          int cycle = uCycleIndex + int(floor((t0 + wait) / uCycle));
          uint seed = fwHash(uint(slot) ^ fwHash(uint(cycle) * 2654435769u));
          float omc = fwRand(seed) * uGunPos[g].w; // 1 − cos θ, uniform in solid angle
          float sinT = sqrt(max(omc * (2.0 - omc), 0.0));
          float ph = 6.283185307179586 * fwRand(seed);
          // GLSL ES 3.00 leaves sin/cos precision implementation-defined; normalising keeps |u| = γβc whatever it is.
          vec3 d = normalize((1.0 - omc) * uGunDir[g].xyz + sinT * (cos(ph) * uGunE1[g].xyz + sin(ph) * uGunE2[g].xyz));
          x = uGunPos[g].xyz;
          qm = uGunE1[g].w;
          u = borisKick(uGunDir[g].w * d, x, qm, -0.5 * uDt); // u(t) → u(t − dt/2)
          age = 0.0;
        }
      }
      if (age >= 0.0) {
        u = borisKick(u, x, qm, uDt);
        x += (uDt / gammaOf(u)) * u;
        age += uDt;
      }
    } else if (age >= 0.0) {
      // dt < 0: drift then kick, the exact inverse of a forward step. No births.
      x += (uDt / gammaOf(u)) * u;
      u = borisKick(u, x, qm, uDt);
      age = max(age + uDt, 0.0);
    }
    if (age >= 0.0) {
      vec3 ax = abs(x);
      // The slack keeps round-off in the summed age from killing a particle one step before its rebirth.
      bool gone = max(ax.x, max(ax.y, ax.z)) > uBounds || age > uCycle + 1.5 * abs(uDt);
      if (gone || !(dot(u, u) < 1e30)) age = -1.0;
    }
  }
  outPos = vec4(x, age);
  outVel = vec4(u, qm);
}
`;

const LOAD_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp sampler2D uPosData;
uniform highp sampler2D uVelData;
layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outVel;
void main() {
  ivec2 tc = ivec2(gl_FragCoord.xy);
  outPos = texelFetch(uPosData, tc, 0);
  outVel = texelFetch(uVelData, tc, 0);
}
`;

const POINTS_VERTEX = /* glsl */ `
uniform highp sampler2D uPosTex;
uniform highp sampler2D uVelTex;
uniform sampler2D uColormap;
uniform int uSide;
uniform float fwInvC2;
uniform vec2 uBetaRange;
uniform float uPointSize;
uniform float uPixelRatio;
out vec3 vColor;
${LUT_GLSL}
void main() {
  ivec2 tc = ivec2(gl_VertexID % uSide, gl_VertexID / uSide);
  vec4 P = texelFetch(uPosTex, tc, 0);
  vColor = vec3(0.0);
  if (P.w < 0.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // outside the clip volume
    gl_PointSize = 1.0;
    return;
  }
  vec3 u = texelFetch(uVelTex, tc, 0).xyz;
  float w = dot(u, u) * fwInvC2;
  float beta = sqrt(w / (1.0 + w)); // |v|/c = |u|/(γ·c)
  vColor = fwLut(uColormap, (beta - uBetaRange.x) / max(uBetaRange.y - uBetaRange.x, 1e-6));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(P.xyz, 1.0);
  gl_PointSize = uPointSize * uPixelRatio;
}
`;

/**
 * Thousands of charged test particles under the Lorentz force, pushed on the GPU with the
 * relativistic Boris scheme (float32). State lives in two ping-pong RGBA32F targets with two
 * attachments each: (position, age) and (u, q/m). step(n) runs up to MAX_SUBSTEPS substeps per
 * draw call, entirely on the GPU; births follow the deterministic schedule in emission.ts.
 */
export class GpuSwarm {
  readonly points: THREE.Points;
  private renderer: THREE.WebGLRenderer;
  private baseSide: number;
  private _side: number;
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private current = 0;
  private pass = new ComputePass();
  private fields: FieldUniforms = createFieldUniforms();
  private stepUniforms: Record<string, THREE.IUniform>;
  private renderUniforms: Record<string, THREE.IUniform>;
  private stepMat: THREE.ShaderMaterial;
  private loadMat: THREE.ShaderMaterial;
  private pointsMat: THREE.ShaderMaterial;
  private fallbackLut: THREE.DataTexture | null = null;
  private guns: SwarmGun[] = [];
  private c = 1;
  private _time = 0;
  private cycle: number;

  constructor(renderer: THREE.WebGLRenderer, opts: GpuSwarmOptions) {
    this.renderer = renderer;
    this.baseSide = Math.max(1, Math.round(opts.side));
    this._side = this.baseSide;
    this.cycle = opts.maxAge ?? 200;
    const vec4s = (): Float32Array => new Float32Array(MAX_SWARM_GUNS * 4);
    this.stepUniforms = {
      ...this.fields,
      uPosTex: { value: null },
      uVelTex: { value: null },
      uSide: { value: this._side },
      uSteps: { value: 0 },
      uDt: { value: 0 },
      uTimeMod: { value: 0 },
      uCycleIndex: { value: 0 },
      uCycle: { value: this.cycle },
      uBounds: { value: opts.bounds ?? 12 },
      uGunCount: { value: 0 },
      uGunPos: { value: vec4s() },
      uGunDir: { value: vec4s() },
      uGunE1: { value: vec4s() },
      uGunE2: { value: vec4s() },
    };
    this.stepMat = computeMaterial(STEP_FRAGMENT, this.stepUniforms);
    this.loadMat = computeMaterial(LOAD_FRAGMENT, { uPosData: { value: null }, uVelData: { value: null } });

    this.renderUniforms = {
      fwInvC2: this.fields.fwInvC2,
      uPosTex: { value: null },
      uVelTex: { value: null },
      uColormap: { value: null },
      uSide: this.stepUniforms.uSide!,
      uBetaRange: { value: new THREE.Vector2(0, 1) },
      uPointSize: { value: opts.pointSize ?? 2.5 },
      uPixelRatio: { value: 1 },
      uIntensity: { value: 1 },
    };
    this.setColormap(opts.colormap ?? null);
    this.pointsMat = new THREE.ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: DOT_FRAGMENT,
      uniforms: this.renderUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.slotGeometry(), this.pointsMat);
    this.points.frustumCulled = false;
    this.points.raycast = () => {};
    this.points.onBeforeRender = (r) => {
      this.renderUniforms.uPixelRatio!.value = r.getPixelRatio();
    };
    this.targets = this.allocate();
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
    this.stepUniforms.uCycle!.value = this.cycle;
  }

  setBounds(bounds: number): void {
    this.stepUniforms.uBounds!.value = bounds;
  }

  /** Colour-map range in β = |v|/c. */
  setBetaRange(min: number, max: number): void {
    (this.renderUniforms.uBetaRange!.value as THREE.Vector2).set(min, max);
  }

  setPointSize(px: number): void {
    this.renderUniforms.uPointSize!.value = px;
  }

  setIntensity(x: number): void {
    this.renderUniforms.uIntensity!.value = x;
  }

  /** Speed colour map (caller-owned), or null for the built-in grey ramp. */
  setColormap(tex: THREE.Texture | null): void {
    if (!tex && !this.fallbackLut) this.fallbackLut = greyRampTexture();
    this.renderUniforms.uColormap!.value = tex ?? this.fallbackLut;
  }

  /**
   * Advance every live particle by nSteps Boris steps of size dt (dt < 0 runs backwards:
   * drift then kick, no births). No CPU round-trips.
   */
  step(nSteps: number, dt: number): void {
    let left = Math.max(0, Math.floor(nSteps));
    if (left === 0 || dt === 0) return;
    const u = this.stepUniforms;
    u.uDt!.value = dt;
    while (left > 0) {
      const n = Math.min(left, MAX_SUBSTEPS);
      const src = this.targets[this.current];
      const dst = this.targets[1 - this.current];
      u.uSteps!.value = n;
      u.uTimeMod!.value = ((this._time % this.cycle) + this.cycle) % this.cycle;
      u.uCycleIndex!.value = Math.floor(this._time / this.cycle);
      u.uPosTex!.value = src.textures[0];
      u.uVelTex!.value = src.textures[1];
      this.pass.run(this.renderer, this.stepMat, dst);
      this.current = 1 - this.current;
      this._time += n * dt;
      left -= n;
    }
    this.bindRenderTextures();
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
    const side = this._side;
    const first = Math.max(0, Math.min(offset, this.count - 1));
    const last = Math.min(this.count - 1, first + Math.max(1, count) - 1);
    const y0 = Math.floor(first / side);
    const rows = Math.floor(last / side) - y0 + 1;
    const target = this.targets[this.current];
    const pos = await readRows(this.renderer, target, 0, y0, rows);
    const vel = await readRows(this.renderer, target, 1, y0, rows);
    const out: SwarmParticle[] = [];
    for (let i = first; i <= last; i++) {
      const j = (i - y0 * side) * 4;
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
    const side = Math.min(1024, Math.max(8, Math.round(this.baseSide * Math.sqrt(Math.max(simScale, 0.01)))));
    if (side === this._side) return;
    this._side = side;
    this.stepUniforms.uSide!.value = side;
    for (const t of this.targets) t.dispose();
    this.targets = this.allocate();
    this.points.geometry.dispose();
    this.points.geometry = this.slotGeometry();
    this.reset();
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    this.pass.dispose();
    this.stepMat.dispose();
    this.loadMat.dispose();
    this.pointsMat.dispose();
    this.points.geometry.dispose();
    this.fallbackLut?.dispose();
    this.fallbackLut = null;
    this.points.removeFromParent();
  }

  private allocate(): [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] {
    this.current = 0;
    return [createFloatTarget(this._side, this._side, 2), createFloatTarget(this._side, this._side, 2)];
  }

  /** One vertex per slot; the vertex shader fetches its state by gl_VertexID. */
  private slotGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count), 1));
    // Fixed bounds: the real positions live in a texture (three needs a sphere for sorting).
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
    return g;
  }

  private upload(pos: Float32Array, vel: Float32Array): void {
    const side = this._side;
    const pt = createFloatDataTexture(pos, side, side);
    const vt = createFloatDataTexture(vel, side, side);
    this.loadMat.uniforms.uPosData!.value = pt;
    this.loadMat.uniforms.uVelData!.value = vt;
    this.pass.run(this.renderer, this.loadMat, this.targets[this.current]);
    this.loadMat.uniforms.uPosData!.value = null;
    this.loadMat.uniforms.uVelData!.value = null;
    pt.dispose();
    vt.dispose();
    this._time = 0;
    this.bindRenderTextures();
  }

  private bindRenderTextures(): void {
    const t = this.targets[this.current];
    this.renderUniforms.uPosTex!.value = t.textures[0];
    this.renderUniforms.uVelTex!.value = t.textures[1];
  }

  private packGuns(): void {
    const u = this.stepUniforms;
    const P = u.uGunPos!.value as Float32Array;
    const D = u.uGunDir!.value as Float32Array;
    const E1 = u.uGunE1!.value as Float32Array;
    const E2 = u.uGunE2!.value as Float32Array;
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
      P.set([g.pos[0], g.pos[1], g.pos[2], 2 * s * s], i * 4); // 1 − cos(spread) without cancellation
      D.set([d[0], d[1], d[2], uMag], i * 4);
      E1.set([e1[0], e1[1], e1[2], g.q / g.m], i * 4);
      E2.set([e2[0], e2[1], e2[2], 0], i * 4);
    });
    u.uGunCount!.value = this.guns.length;
  }
}
