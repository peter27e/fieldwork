import * as THREE from 'three';
import type { IUniform, WebGLRenderer } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { Constants, FieldSources } from '../physics/vectors/types';
import { MAX_FIELD_CHARGES, MAX_FIELD_WIRES } from './fieldsTSL';

/**
 * TEMPORARY, WebGPU switch: the WebGL2/GLSL helpers that gpuSwarm.ts and flowTracers.ts still use, kept
 * verbatim from the former gpgpu.ts and fieldsGLSL.ts so those two files stay the reference for their
 * port to compute shaders (plan task 2), which deletes this file. Nothing else may import it.
 *
 * The app renders with WebGPURenderer, which cannot run GLSL: `legacyRenderer()` throws at once, so a
 * GpuSwarm or FlowTracers fails at construction with a clear message instead of logging shader errors.
 */
export function legacyRenderer(owner: string, renderer: WebGPURenderer): WebGLRenderer {
  void renderer;
  throw new Error(`${owner}: GLSL kernel not yet ported to WebGPU`);
}

/** RGBA32F target with `count` colour attachments, nearest sampling, no depth. */
export function createFloatTarget(width: number, height: number, count = 1): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    count,
    type: THREE.FloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    generateMipmaps: false,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

/** RGBA32F data texture for uploading initial states. */
export function createFloatDataTexture(data: Float32Array, width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const COMPUTE_VERTEX = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** A ShaderMaterial for one compute pass (GLSL ES 3.00 with explicit `out` declarations). */
export function computeMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: COMPUTE_VERTEX,
    fragmentShader,
    uniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
}

/** Draws one full-screen triangle with a given material into a render target. */
export class ComputePass {
  private geometry = new THREE.BufferGeometry();
  private mesh: THREE.Mesh;
  private camera = new THREE.Camera();

  constructor() {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(this.geometry);
    this.mesh.frustumCulled = false;
  }

  run(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
    this.mesh.material = material;
    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevAutoClear = renderer.autoClear;
    const prevShadows = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.camera);
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;
    renderer.autoClear = prevAutoClear;
    renderer.shadowMap.autoUpdate = prevShadows;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/** Resolves once the GPU has finished all commands issued so far (polls a fence, never blocks). */
export function gpuFinished(gl: WebGL2RenderingContext): Promise<void> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return Promise.resolve();
  gl.flush();
  return new Promise((resolve) => {
    const poll = (): void => {
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) {
        setTimeout(poll, 1);
        return;
      }
      gl.deleteSync(sync);
      resolve();
    };
    poll();
  });
}

/**
 * Reads `height` whole rows starting at row `y0` of one attachment (RGBA floats, row-major).
 * Waits for the GPU first, so the copy never has to stall the pipeline.
 */
export async function readRows(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  attachment: number,
  y0: number,
  height: number,
): Promise<Float32Array> {
  await gpuFinished(renderer.getContext() as WebGL2RenderingContext);
  const buf = new Float32Array(target.width * height * 4);
  await renderer.readRenderTargetPixelsAsync(target, 0, y0, target.width, height, buf, undefined, attachment);
  return buf;
}

/**
 * Integer hash (PCG output permutation, Jarzynski & Olano 2020) and a uniform [0, 1) generator.
 * Deterministic on every GPU: integer arithmetic is exact.
 */
export const HASH_GLSL = /* glsl */ `
uint fwHash(uint x) {
  uint state = x * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
float fwRand(inout uint s) {
  s = fwHash(s);
  return float(s >> 8u) * (1.0 / 16777216.0);
}
`;

/** Samples a 1D colour-map texture of width n at t ∈ [0, 1], hitting the first and last texel centres. */
export const LUT_GLSL = /* glsl */ `
vec3 fwLut(sampler2D lut, float t) {
  float n = float(textureSize(lut, 0).x);
  return textureLod(lut, vec2((clamp(t, 0.0, 1.0) * (n - 1.0) + 0.5) / n, 0.5), 0.0).rgb;
}
`;

/** Round soft dot for additive point sprites. */
export const DOT_FRAGMENT = /* glsl */ `
in vec3 vColor;
uniform float uIntensity;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float a = 1.0 - r2;
  gl_FragColor = vec4(vColor * uIntensity, a * a);
  #include <colorspace_fragment>
}
`;

/**
 * Uniforms read by FIELD_GLSL. Everything that can be precomputed is precomputed in float64
 * by packFieldUniforms, so the shader only does the position-dependent arithmetic.
 */
export interface FieldUniforms {
  /** Per charge: xyz centre, w = q/(4π·ε₀). */
  fwChargePos: IUniform<Float32Array>;
  /** Per charge: x = a², y = 1/a², z = q/(8π·ε₀·a), w unused. */
  fwChargeShape: IUniform<Float32Array>;
  fwChargeCount: IUniform<number>;
  /** Per wire: xyz = point of the axis closest to the origin, w = a². */
  fwWirePoint: IUniform<Float32Array>;
  /** Per wire: xyz = unit direction, w = μ₀·I/(2π). */
  fwWireDir: IUniform<Float32Array>;
  fwWireCount: IUniform<number>;
  fwE0: IUniform<Float32Array>;
  fwB0: IUniform<Float32Array>;
  /** 1/c², for consumers that need γ = √(1 + |u|²/c²). */
  fwInvC2: IUniform<number>;
  [name: string]: IUniform;
}

export function createFieldUniforms(): FieldUniforms {
  return {
    fwChargePos: { value: new Float32Array(MAX_FIELD_CHARGES * 4) },
    fwChargeShape: { value: new Float32Array(MAX_FIELD_CHARGES * 4) },
    fwChargeCount: { value: 0 },
    fwWirePoint: { value: new Float32Array(MAX_FIELD_WIRES * 4) },
    fwWireDir: { value: new Float32Array(MAX_FIELD_WIRES * 4) },
    fwWireCount: { value: 0 },
    fwE0: { value: new Float32Array(3) },
    fwB0: { value: new Float32Array(3) },
    fwInvC2: { value: 1 },
  };
}

/**
 * Fills `u` from the sources (float64 → float32 once per uniform). Charges beyond
 * MAX_FIELD_CHARGES and wires beyond MAX_FIELD_WIRES are ignored; the scene model caps them.
 */
export function packFieldUniforms(src: FieldSources, k: Constants, u: FieldUniforms): void {
  const fourPiEps0 = 4 * Math.PI * k.eps0;
  const mu0 = 1 / (k.eps0 * k.c * k.c);
  const nq = Math.min(src.charges.length, MAX_FIELD_CHARGES);
  const cp = u.fwChargePos.value;
  const cs = u.fwChargeShape.value;
  for (let i = 0; i < nq; i++) {
    const c = src.charges[i]!;
    const a = Math.max(c.radius, 1e-6);
    cp[i * 4] = c.pos[0];
    cp[i * 4 + 1] = c.pos[1];
    cp[i * 4 + 2] = c.pos[2];
    cp[i * 4 + 3] = c.q / fourPiEps0;
    cs[i * 4] = a * a;
    cs[i * 4 + 1] = 1 / (a * a);
    cs[i * 4 + 2] = c.q / (2 * fourPiEps0 * a);
    cs[i * 4 + 3] = 0;
  }
  u.fwChargeCount.value = nq;

  const nw = Math.min(src.wires.length, MAX_FIELD_WIRES);
  const wp = u.fwWirePoint.value;
  const wd = u.fwWireDir.value;
  for (let i = 0; i < nw; i++) {
    const w = src.wires[i]!;
    const len = Math.hypot(w.dir[0], w.dir[1], w.dir[2]) || 1;
    const dx = w.dir[0] / len;
    const dy = w.dir[1] / len;
    const dz = w.dir[2] / len;
    // Move the anchor to the axis point nearest the origin, so |p − anchor| stays of the order of
    // the workspace and the cross product in the shader does not lose digits.
    const s = w.point[0] * dx + w.point[1] * dy + w.point[2] * dz;
    const a = Math.max(w.radius, 1e-6);
    wp[i * 4] = w.point[0] - s * dx;
    wp[i * 4 + 1] = w.point[1] - s * dy;
    wp[i * 4 + 2] = w.point[2] - s * dz;
    wp[i * 4 + 3] = a * a;
    wd[i * 4] = dx;
    wd[i * 4 + 1] = dy;
    wd[i * 4 + 2] = dz;
    wd[i * 4 + 3] = (mu0 * w.current) / (2 * Math.PI);
  }
  u.fwWireCount.value = nw;

  u.fwE0.value.set(src.uniformE);
  u.fwB0.value.set(src.uniformB);
  u.fwInvC2.value = 1 / (k.c * k.c);
}

/**
 * GLSL ES 3.00 chunk: fieldE, fieldB, potential and fwInsideCharge.
 *
 * Charge (uniform ball, radius a, R := max(r, a)):  E = q·d / (4π·ε₀·R³), d = p − centre.
 *   Outside this is Coulomb; inside it is q·d/(4π·ε₀·a³). Using max() keeps the code branch-free.
 *   φ = q/(4π·ε₀·r) outside, q·(3 − r²/a²)/(8π·ε₀·a) inside.
 * Wire (axis through w₀ with unit direction ŝ, current I, radius a):
 *   ŝ × d has length ρ and points along ŝ × ρ̂, so B = μ₀·I/(2π) · (ŝ × d) / max(ρ², a²),
 *   which is μ₀·I/(2π·ρ) outside and μ₀·I·ρ/(2π·a²) inside, with no ρ̂ to normalise and no
 *   subtraction of the parallel part (which would cancel catastrophically far along the wire).
 * Uniform fields add E₀, B₀ and −E₀·p to the potential.
 * All differences are taken relative to the source (p − centre), never between large absolute values.
 */
export const FIELD_GLSL = /* glsl */ `
#define FW_MAX_CHARGES ${MAX_FIELD_CHARGES}
#define FW_MAX_WIRES ${MAX_FIELD_WIRES}
uniform vec4 fwChargePos[FW_MAX_CHARGES];
uniform vec4 fwChargeShape[FW_MAX_CHARGES];
uniform int fwChargeCount;
uniform vec4 fwWirePoint[FW_MAX_WIRES];
uniform vec4 fwWireDir[FW_MAX_WIRES];
uniform int fwWireCount;
uniform vec3 fwE0;
uniform vec3 fwB0;
uniform float fwInvC2;

vec3 fieldE(vec3 p) {
  vec3 E = vec3(0.0);
  for (int i = 0; i < FW_MAX_CHARGES; ++i) {
    if (i >= fwChargeCount) break;
    vec3 d = p - fwChargePos[i].xyz;
    float ir = inversesqrt(max(dot(d, d), fwChargeShape[i].x));
    E += (fwChargePos[i].w * ir * ir * ir) * d;
  }
  return E + fwE0;
}

vec3 fieldB(vec3 p) {
  vec3 B = vec3(0.0);
  for (int i = 0; i < FW_MAX_WIRES; ++i) {
    if (i >= fwWireCount) break;
    vec3 c = cross(fwWireDir[i].xyz, p - fwWirePoint[i].xyz);
    B += (fwWireDir[i].w / max(dot(c, c), fwWirePoint[i].w)) * c;
  }
  return B + fwB0;
}

float potential(vec3 p) {
  float phi = 0.0;
  for (int i = 0; i < FW_MAX_CHARGES; ++i) {
    if (i >= fwChargeCount) break;
    vec3 d = p - fwChargePos[i].xyz;
    float r2 = dot(d, d);
    vec4 s = fwChargeShape[i];
    phi += r2 < s.x ? s.z * (3.0 - r2 * s.y) : fwChargePos[i].w * inversesqrt(r2);
  }
  return phi - dot(fwE0, p);
}

bool fwInsideCharge(vec3 p) {
  for (int i = 0; i < FW_MAX_CHARGES; ++i) {
    if (i >= fwChargeCount) break;
    vec3 d = p - fwChargePos[i].xyz;
    if (dot(d, d) < fwChargeShape[i].x) return true;
  }
  return false;
}
`;
