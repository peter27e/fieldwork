import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Scene → HDR multisampled target → restrained bloom → sRGB output on screen.
 * No tone mapping: colour maps must match their legends exactly.
 *
 * While `redirect` is set, render() instead draws the scene, linear and without bloom,
 * into that target. The home screen uses this to show a mode through its portal; the
 * home's own pipeline then adds the same bloom, so the hand-over is seamless.
 */
export class Post {
  private sceneTarget: THREE.WebGLRenderTarget;
  private bloom: UnrealBloomPass;
  private output: OutputPass;
  bloomEnabled = true;
  redirect: THREE.WebGLRenderTarget | null = null;
  private width = 1;
  private height = 1;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
    });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.35, 0.82);
    this.output = new OutputPass();
  }

  setBloom(strength: number, radius: number, threshold: number): void {
    this.bloom.strength = strength;
    this.bloom.radius = radius;
    this.bloom.threshold = threshold;
  }

  /** Size in device pixels. */
  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.sceneTarget.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const r = this.renderer;
    if (this.redirect) {
      r.setRenderTarget(this.redirect);
      r.clear();
      r.render(scene, camera);
      r.setRenderTarget(null);
      return;
    }
    r.setRenderTarget(this.sceneTarget);
    r.clear();
    r.render(scene, camera);
    if (this.bloomEnabled && this.bloom.strength > 0) {
      this.bloom.render(r, this.sceneTarget, this.sceneTarget, 0, false);
    }
    this.output.renderToScreen = true;
    this.output.render(r, this.sceneTarget, this.sceneTarget, 0, false);
  }

  dispose(): void {
    this.sceneTarget.dispose();
    this.bloom.dispose();
    this.output.dispose();
  }
}
