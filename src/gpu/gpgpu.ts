import * as THREE from 'three';

/**
 * Small GPGPU toolkit: float render targets, a full-screen pass that leaves the renderer state
 * as it found it, async readback, and a shared integer hash.
 */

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
