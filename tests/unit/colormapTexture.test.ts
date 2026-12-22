import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { colormapLUT, sampleColormap } from '../../src/render/colormapTexture';

const fromLut = (lut: Float32Array, k: number): THREE.Color =>
  new THREE.Color().setRGB(lut[3 * k]!, lut[3 * k + 1]!, lut[3 * k + 2]!, THREE.SRGBColorSpace);
const diff = (a: THREE.Color, b: THREE.Color): number => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

describe('sampleColormap', () => {
  it('hits the LUT entries of a clamped map at t = k/(n − 1), endpoints included', () => {
    const lut = colormapLUT('sequential');
    const n = lut.length / 3;
    // k/255 is not exact in binary, so t·(n − 1) may land an ulp below k: entry k − 1 with weight
    // 1 − 1e-16, i.e. entry k to ~1e-16 per channel (the sRGB decode's slope is < 2.3).
    for (const k of [0, 1, 100, n - 2, n - 1]) {
      expect(diff(sampleColormap('sequential', k / (n - 1)), fromLut(lut, k))).toBeLessThanOrEqual(1e-12);
    }
    expect(diff(sampleColormap('sequential', -3), fromLut(lut, 0))).toBe(0);
    expect(diff(sampleColormap('sequential', 7), fromLut(lut, n - 1))).toBe(0);
  });

  it('samples a cyclic map with period 1: entry k at t = k/n, continuous across t = 1', () => {
    // buildColormap places the n cyclic samples at s = k/n (the wrap step equals every other step),
    // so phase t must read entry k at t = k/n. k/256 and k/256 + 3 are exact in binary, so the
    // interpolation weight is exactly 0 and the result is the entry itself.
    const lut = colormapLUT('cyclic');
    const n = lut.length / 3;
    for (const k of [0, 1, 64, 128, n - 1]) {
      expect(diff(sampleColormap('cyclic', k / n), fromLut(lut, k)), `entry ${k}`).toBe(0);
      expect(diff(sampleColormap('cyclic', k / n + 3), fromLut(lut, k)), `entry ${k} + 3 turns`).toBe(0);
    }
    // Linear interpolation in sRGB-encoded values: 1e-9 of a turn moves an encoded channel by at most
    // 1e-9 · n · (largest step, < 1) = 2.6e-7, and decoding to linear multiplies by at most the
    // slope of the sRGB curve, 2.4/1.055 ≈ 2.28: < 6e-7. (Without the wrap the gap is a whole step.)
    expect(diff(sampleColormap('cyclic', 1 - 1e-9), sampleColormap('cyclic', 0))).toBeLessThanOrEqual(6e-7);
    expect(diff(sampleColormap('cyclic', -1e-9), sampleColormap('cyclic', 0))).toBeLessThanOrEqual(6e-7);
  });
});
