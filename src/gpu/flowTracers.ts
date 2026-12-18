import * as THREE from 'three';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources } from '../physics/vectors/types';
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

export type TracerField = 'E' | 'B';

/** Midpoint substeps per update at most: the bound of the shader's step loop. */
const MAX_TRACER_SUBSTEPS = 8;
/** Arc length per midpoint substep (cm) that update() aims for before hitting MAX_TRACER_SUBSTEPS. */
const TRACER_SUBSTEP_CM = 0.04;

export interface FlowTracersOptions {
  /** Texture side; side² tracers. */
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

const COMMON_GLSL = /* glsl */ `
${FIELD_GLSL}
${HASH_GLSL}
uniform int uSide;
uniform int uFieldKind; // 0: E, 1: B
uniform float uMaxAge;
vec3 fieldF(vec3 p) {
  return uFieldKind == 0 ? fieldE(p) : fieldB(p);
}
// Per-slot lifetime in 0.5 … 1.5 × uMaxAge, so respawns do not happen in sync.
float lifeOf(uint slot) {
  uint s = slot ^ 0x5bd1e995u;
  return uMaxAge * (0.5 + fwRand(s));
}
`;

const UPDATE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
${COMMON_GLSL}
uniform highp sampler2D uState; // xyz position, w = age in seconds (< 0: waiting to spawn)
uniform float uDt;
uniform float uStep;   // arc length per substep
uniform int uSub;
uniform float uBounds;
uniform float uMinField;
uniform uint uFrame;
layout(location = 0) out vec4 outState;

bool outside(vec3 p) {
  vec3 a = abs(p);
  return max(a.x, max(a.y, a.z)) > uBounds;
}

void main() {
  ivec2 tc = ivec2(gl_FragCoord.xy);
  uint slot = uint(tc.y * uSide + tc.x);
  vec4 S = texelFetch(uState, tc, 0);
  vec3 p = S.xyz;
  float age = S.w;
  bool respawn = age < 0.0 || age > lifeOf(slot);
  if (!respawn) {
    // Midpoint rule for dx/ds = F̂(x) at a fixed visual speed.
    for (int j = 0; j < ${MAX_TRACER_SUBSTEPS}; ++j) {
      if (j >= uSub) break;
      vec3 F1 = fieldF(p);
      float m1 = length(F1);
      if (m1 < uMinField) { respawn = true; break; }
      vec3 F2 = fieldF(p + (0.5 * uStep / m1) * F1);
      float m2 = length(F2);
      if (m2 < uMinField) { respawn = true; break; }
      p += (uStep / m2) * F2;
    }
    age += uDt;
    respawn = respawn || outside(p) || fwInsideCharge(p) || length(fieldF(p)) < uMinField;
  }
  if (respawn) {
    uint seed = fwHash(slot ^ fwHash(uFrame * 2654435769u + 1u));
    age = -1.0;
    for (int t = 0; t < 4; ++t) {
      vec3 q = (vec3(fwRand(seed), fwRand(seed), fwRand(seed)) * 2.0 - 1.0) * uBounds;
      if (!fwInsideCharge(q) && length(fieldF(q)) >= uMinField) {
        p = q;
        age = 0.0;
        break;
      }
    }
  }
  outState = vec4(p, age);
}
`;

const LOAD_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp sampler2D uData;
layout(location = 0) out vec4 outState;
void main() {
  outState = texelFetch(uData, ivec2(gl_FragCoord.xy), 0);
}
`;

const POINTS_VERTEX = /* glsl */ `
${COMMON_GLSL}
${LUT_GLSL}
uniform highp sampler2D uState;
uniform sampler2D uColormap;
uniform vec2 uLogRange;
uniform float uPointSize;
uniform float uPixelRatio;
out vec3 vColor;
void main() {
  ivec2 tc = ivec2(gl_VertexID % uSide, gl_VertexID / uSide);
  vec4 S = texelFetch(uState, tc, 0);
  vColor = vec3(0.0);
  if (S.w < 0.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }
  float lgF = log2(length(fieldF(S.xyz))) * 0.30102999566398120; // lg|F|
  float t = (lgF - uLogRange.x) / max(uLogRange.y - uLogRange.x, 1e-6);
  float life = lifeOf(uint(gl_VertexID));
  float fade = smoothstep(0.0, 0.35, S.w) * (1.0 - smoothstep(life - 0.5, life, S.w));
  vColor = fwLut(uColormap, t) * fade;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(S.xyz, 1.0);
  gl_PointSize = uPointSize * uPixelRatio;
}
`;

/**
 * Field-direction tracers (ILLUSTRATION, not particles): dots drift along F̂ (E or B) at a fixed
 * visual speed, brightness from lg|F| through a sequential colour map. A tracer respawns at a
 * random point of the cube when it leaves the cube, enters a charge ball, outlives its lifetime,
 * or the field falls below the bottom of the brightness range (where it would be invisible).
 */
export class FlowTracers {
  readonly points: THREE.Points;
  private renderer: THREE.WebGLRenderer;
  private baseSide: number;
  private _side: number;
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private current = 0;
  private pass = new ComputePass();
  private fields: FieldUniforms = createFieldUniforms();
  private updateUniforms: Record<string, THREE.IUniform>;
  private renderUniforms: Record<string, THREE.IUniform>;
  private updateMat: THREE.ShaderMaterial;
  private loadMat: THREE.ShaderMaterial;
  private pointsMat: THREE.ShaderMaterial;
  private fallbackLut: THREE.DataTexture | null = null;
  private frame = 0;
  private speed: number;

  constructor(renderer: THREE.WebGLRenderer, opts: FlowTracersOptions) {
    this.renderer = renderer;
    this.baseSide = Math.max(1, Math.round(opts.side));
    this._side = this.baseSide;
    this.speed = opts.speed ?? 2;
    const logRange = opts.logRange ?? [-3.5, 0];
    const shared = {
      ...this.fields,
      uSide: { value: this._side },
      uFieldKind: { value: 0 },
      uMaxAge: { value: opts.maxAge ?? 4 },
    };
    this.updateUniforms = {
      ...shared,
      uState: { value: null },
      uDt: { value: 0 },
      uStep: { value: 0 },
      uSub: { value: 1 },
      uBounds: { value: opts.bounds ?? 12 },
      uMinField: { value: Math.pow(10, logRange[0]) },
      uFrame: { value: 0 },
    };
    this.updateMat = computeMaterial(UPDATE_FRAGMENT, this.updateUniforms);
    this.loadMat = computeMaterial(LOAD_FRAGMENT, { uData: { value: null } });
    this.renderUniforms = {
      ...shared,
      uState: { value: null },
      uColormap: { value: null },
      uLogRange: { value: new THREE.Vector2(logRange[0], logRange[1]) },
      uPointSize: { value: opts.pointSize ?? 2 },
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

  setFields(src: FieldSources, k: Constants): void {
    packFieldUniforms(src, k, this.fields);
  }

  setField(f: TracerField): void {
    this.updateUniforms.uFieldKind!.value = f === 'E' ? 0 : 1;
  }

  /** lg|F| range for brightness; below the lower end a tracer counts as "|F| ≈ 0" and respawns. */
  setLogRange(lo: number, hi: number): void {
    (this.renderUniforms.uLogRange!.value as THREE.Vector2).set(lo, hi);
    this.updateUniforms.uMinField!.value = Math.pow(10, lo);
  }

  setSpeed(cmPerSecond: number): void {
    this.speed = cmPerSecond;
  }

  setPointSize(px: number): void {
    this.renderUniforms.uPointSize!.value = px;
  }

  setIntensity(x: number): void {
    this.renderUniforms.uIntensity!.value = x;
  }

  setColormap(tex: THREE.Texture | null): void {
    if (!tex && !this.fallbackLut) this.fallbackLut = greyRampTexture();
    this.renderUniforms.uColormap!.value = tex ?? this.fallbackLut;
  }

  /** Advance by a real-time interval (clamped to 0.1 s so a stalled tab does not teleport tracers). */
  update(dtSeconds: number): void {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
    if (dt === 0) return;
    const ds = this.speed * dt;
    const sub = Math.min(MAX_TRACER_SUBSTEPS, Math.max(1, Math.ceil(ds / TRACER_SUBSTEP_CM)));
    const u = this.updateUniforms;
    u.uDt!.value = dt;
    u.uStep!.value = ds / sub;
    u.uSub!.value = sub;
    u.uFrame!.value = this.frame++ >>> 0;
    u.uState!.value = this.targets[this.current].texture;
    this.pass.run(this.renderer, this.updateMat, this.targets[1 - this.current]);
    this.current = 1 - this.current;
    this.renderUniforms.uState!.value = this.targets[this.current].texture;
  }

  /** All tracers respawn on the next update. */
  reset(): void {
    const data = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) data[i * 4 + 3] = -1;
    const tex = createFloatDataTexture(data, this._side, this._side);
    this.loadMat.uniforms.uData!.value = tex;
    this.pass.run(this.renderer, this.loadMat, this.targets[this.current]);
    this.loadMat.uniforms.uData!.value = null;
    tex.dispose();
    this.frame = 0;
    this.renderUniforms.uState!.value = this.targets[this.current].texture;
  }

  async read(count: number, offset = 0): Promise<TracerSample[]> {
    const side = this._side;
    const first = Math.max(0, Math.min(offset, this.count - 1));
    const last = Math.min(this.count - 1, first + Math.max(1, count) - 1);
    const y0 = Math.floor(first / side);
    const rows = Math.floor(last / side) - y0 + 1;
    const buf = await readRows(this.renderer, this.targets[this.current], 0, y0, rows);
    const out: TracerSample[] = [];
    for (let i = first; i <= last; i++) {
      const j = (i - y0 * side) * 4;
      out.push({ pos: [buf[j]!, buf[j + 1]!, buf[j + 2]!], age: buf[j + 3]!, alive: buf[j + 3]! >= 0 });
    }
    return out;
  }

  /** count ≈ side² · simScale. Resets the tracers. */
  setQuality(simScale: number): void {
    const side = Math.min(1024, Math.max(8, Math.round(this.baseSide * Math.sqrt(Math.max(simScale, 0.01)))));
    if (side === this._side) return;
    this._side = side;
    this.updateUniforms.uSide!.value = side;
    for (const t of this.targets) t.dispose();
    this.targets = this.allocate();
    this.points.geometry.dispose();
    this.points.geometry = this.slotGeometry();
    this.reset();
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    this.pass.dispose();
    this.updateMat.dispose();
    this.loadMat.dispose();
    this.pointsMat.dispose();
    this.points.geometry.dispose();
    this.fallbackLut?.dispose();
    this.fallbackLut = null;
    this.points.removeFromParent();
  }

  private allocate(): [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] {
    this.current = 0;
    return [createFloatTarget(this._side, this._side), createFloatTarget(this._side, this._side)];
  }

  private slotGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count), 1));
    // Fixed bounds: the real positions live in a texture (three needs a sphere for sorting).
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
    return g;
  }
}
