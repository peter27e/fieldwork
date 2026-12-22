import * as THREE from 'three/webgpu';
import { buildColormap, type ColormapKind } from './colormaps';

const cache = new Map<string, Float32Array>();

/** sRGB-encoded LUT (n·3 floats in [0, 1]), cached per kind and size. */
export function colormapLUT(kind: ColormapKind, n = 256): Float32Array {
  const key = `${kind}:${n}`;
  let lut = cache.get(key);
  if (!lut) {
    lut = buildColormap(kind, n);
    cache.set(key, lut);
  }
  return lut;
}

/** A 1D lookup texture (n × 1) for shaders; sampling returns linear colour. */
export function colormapTexture(kind: ColormapKind, n = 256): THREE.DataTexture {
  const lut = colormapLUT(kind, n);
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    data[i * 4] = Math.round((lut[i * 3] ?? 0) * 255);
    data[i * 4 + 1] = Math.round((lut[i * 3 + 1] ?? 0) * 255);
    data[i * 4 + 2] = Math.round((lut[i * 3 + 2] ?? 0) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = kind === 'cyclic' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Linear-space colour for t ∈ [0, 1] (clamped), written into `out`. Cyclic maps have period 1:
 * their n entries sit at t = k/n, and t between (n − 1)/n and 1 blends the last entry into the first.
 * Use for vertex colours, which three.js treats as linear.
 */
export function sampleColormap(kind: ColormapKind, t: number, out: THREE.Color = new THREE.Color()): THREE.Color {
  const lut = colormapLUT(kind);
  const n = lut.length / 3;
  const cyclic = kind === 'cyclic';
  const x = cyclic ? (((t % 1) + 1) % 1) * n : Math.min(1, Math.max(0, t)) * (n - 1);
  const i = Math.min(n - 1, Math.floor(x));
  const f = x - i;
  const j = cyclic ? (i + 1) % n : Math.min(n - 1, i + 1);
  const r = (lut[i * 3] ?? 0) * (1 - f) + (lut[j * 3] ?? 0) * f;
  const g = (lut[i * 3 + 1] ?? 0) * (1 - f) + (lut[j * 3 + 1] ?? 0) * f;
  const b = (lut[i * 3 + 2] ?? 0) * (1 - f) + (lut[j * 3 + 2] ?? 0) * f;
  return out.setRGB(r, g, b, THREE.SRGBColorSpace);
}
