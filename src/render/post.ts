import * as THREE from 'three/webgpu';
import { texture, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/**
 * `UnrealBloomPass` (the WebGL version) multiplied its strength by 3 in its last shader; `BloomNode` does not.
 * Strengths here keep the old scale.
 */
const STRENGTH_SCALE = 3;

/**
 * Scene → HDR multisampled target → restrained bloom → sRGB output on screen.
 * No tone mapping: colour maps must match their legends exactly.
 *
 * While `redirect` is set, render() instead draws the scene, linear and without bloom,
 * into that target. The home screen uses this to show a mode through its portal; the
 * home's own pipeline then adds the same bloom, so the hand-over is seamless.
 */
export class Post {
  private sceneTarget: THREE.RenderTarget;
  private sceneColor: THREE.TextureNode;
  private bloom: ReturnType<typeof bloom>;
  private output: THREE.RenderPipeline;
  private withBloom: boolean | null = null;
  bloomEnabled = true;
  redirect: THREE.RenderTarget | null = null;
  private width = 1;
  private height = 1;

  constructor(private renderer: THREE.WebGPURenderer) {
    this.sceneTarget = new THREE.RenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
    });
    this.sceneColor = texture(this.sceneTarget.texture);
    this.bloom = bloom(this.sceneColor, STRENGTH_SCALE * 0.55, 0.35, 0.82);
    this.output = new THREE.RenderPipeline(renderer);
  }

  setBloom(strength: number, radius: number, threshold: number): void {
    this.bloom.strength.value = STRENGTH_SCALE * strength;
    this.bloom.radius.value = radius;
    this.bloom.threshold.value = threshold;
  }

  /** Size in device pixels. */
  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.sceneTarget.setSize(w, h);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /** Call once per browser frame: `BloomNode` updates itself only once per frame. */
  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const r = this.renderer;
    r.setRenderTarget(this.redirect ?? this.sceneTarget);
    r.render(scene, camera); // clears the target first (autoClear)
    r.setRenderTarget(null);
    if (this.redirect) return;
    const on = this.bloomEnabled && this.bloom.strength.value > 0;
    if (on !== this.withBloom) {
      this.withBloom = on;
      const color = on ? this.sceneColor.add(this.bloom) : this.sceneColor;
      this.output.outputNode = vec4(color.rgb, 1); // additive scenes write alpha too; the page must not shine through
      this.output.needsUpdate = true;
    }
    this.output.render();
  }

  dispose(): void {
    this.sceneTarget.dispose();
    this.bloom.dispose();
    this.output.dispose();
  }
}
