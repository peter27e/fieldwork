import * as THREE from 'three/webgpu';
import type { Vec3 } from '../../physics/core/vec3';
import { norm } from '../../physics/core/vec3';
import { mu0, type Constants, type FieldSources } from '../../physics/vectors/types';
import { electricField, electricPotential, magneticField } from '../../physics/vectors/fields';
import { divergenceFD, curlFD, gradientFD } from '../../physics/vectors/operators';
import { colormapLUT } from '../../render/colormapTexture';
import type { ColormapKind } from '../../render/colormaps';
import { toSI } from '../../physics/vectors/units';
import type { SliceOverlay as SliceKind } from './sim/model';

export interface SliceLegend {
  title: string;
  kind: ColormapKind;
  min: number;
  max: number;
  unit: string;
  scale: 'linear' | 'log' | 'asinh';
}

/**
 * Heat map on the horizontal plane y = h: potential φ, ∇·E, (∇×B)·ŷ or |∇φ|, the
 * operators by central differences (physics/vectors/operators.ts).
 */
export class SliceOverlayView {
  readonly mesh: THREE.Mesh;
  private tex: THREE.DataTexture;
  private data: Uint8Array;
  private values: Float64Array;
  legend: SliceLegend | null = null;
  /** Finite-difference step in cm (shown in the legend note). */
  h = 0;

  /** @param L half-size of the square slice in cm (the sim region's halfSize) */
  constructor(
    private n = 192,
    private L = 12,
  ) {
    this.data = new Uint8Array(n * n * 4);
    this.values = new Float64Array(n * n);
    this.tex = new THREE.DataTexture(this.data, n, n, THREE.RGBAFormat);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * this.L, 2 * this.L), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = -0.5;
    this.mesh.visible = false;
  }

  update(kind: SliceKind, height: number, src: FieldSources, k: Constants): void {
    if (kind === 'none') {
      this.mesh.visible = false;
      this.legend = null;
      return;
    }
    const n = this.n;
    const spacing = (2 * this.L) / n;
    // Step well below the pixel size so the smearing of sharp features stays sub-pixel,
    // but far above float64 round-off (relative error of a central difference ≈ ε/h²·f + h²·f‴).
    this.h = spacing * 0.25;
    const h = this.h;
    const p: Vec3 = [0, height, 0];
    const v3: Vec3 = [0, 0, 0];
    const E = (q: Vec3, out: Vec3): Vec3 => electricField(src, k, q, out);
    const B = (q: Vec3, out: Vec3): Vec3 => magneticField(src, k, q, out);
    const phi = (q: Vec3): number => electricPotential(src, k, q);
    const vals = this.values;
    for (let j = 0; j < n; j++) {
      // texture row j=0 is at the bottom of the plane (local −y), which is world +z after the rotation
      p[2] = this.L - (j + 0.5) * spacing;
      for (let i = 0; i < n; i++) {
        p[0] = -this.L + (i + 0.5) * spacing;
        let v: number;
        switch (kind) {
          case 'potential':
            v = phi(p);
            break;
          case 'div':
            v = divergenceFD(E, p, h);
            break;
          case 'curl':
            v = curlFD(B, p, h, v3)[1];
            break;
          case 'grad':
            v = norm(gradientFD(phi, p, h, v3));
            break;
        }
        vals[j * n + i] = v;
      }
    }
    if (kind === 'grad') this.paintLog(vals);
    // φ is smooth and falls off like 1/r, so a linear map leaves most of the plane at the dark centre;
    // a signed-log (asinh) map shows its structure. ∇·E and ∇×B stay linear: away from sources their
    // values are only O(h²) finite-difference noise, which a log map would paint as structure.
    else this.paintSigned(vals, kind === 'potential' ? 'asinh' : 'linear', kind === 'potential' ? 0 : sourceDensity(kind, src, k));
    const conv = {
      potential: { title: 'Potential φ (slice)', unit: 'V', f: toSI.potential },
      div: { title: '∇·E (slice)', unit: 'V/m²', f: (x: number) => toSI.efield(x) / toSI.length(1) },
      curl: { title: '(∇×B)·ŷ (slice)', unit: 'T/m', f: (x: number) => toSI.bfield(x) / toSI.length(1) },
      grad: { title: '|∇φ| (slice)', unit: 'V/m', f: toSI.efield },
    }[kind];
    const leg = this.legend!;
    this.legend = { ...leg, title: conv.title, unit: conv.unit, min: conv.f(leg.min), max: conv.f(leg.max) };
    this.mesh.position.y = height;
    this.mesh.visible = true;
    this.tex.needsUpdate = true;
  }

  /** Value at a world point on the slice, by nearest sample (for the probe). */
  sample(x: number, z: number): number | null {
    if (!this.mesh.visible) return null;
    const n = this.n;
    const spacing = (2 * this.L) / n;
    const i = Math.floor((x + this.L) / spacing);
    const j = Math.floor((this.L - z) / spacing);
    if (i < 0 || j < 0 || i >= n || j >= n) return null;
    return this.values[j * n + i]!;
  }

  /**
   * @param ref  when > 0, the colour scale's end: the largest source density in the scene. ∇·E and ∇×B are
   *   exactly zero outside the sources, so a percentile scale would be set by finite-difference error there
   *   (for a straight wire it is 2·(μ₀I/2π)·h²·cos 4θ/ρ⁴, a four-lobed pattern of both signs) and paint that
   *   error at full colour. Scaled to ρ/ε₀ or μ₀J that error is below (h/R)² ≈ 1 % and invisible.
   */
  private paintSigned(vals: Float64Array, scale: 'linear' | 'asinh', ref = 0): void {
    const sorted = Float64Array.from(vals, Math.abs).sort();
    // 99.5th percentile keeps a few extreme pixels (inside balls, next to wires) from washing out the rest
    let top = ref > 0 ? ref : sorted[Math.floor(sorted.length * 0.995)]!;
    if (!(top > 0)) top = sorted[sorted.length - 1]! || 1;
    // asinh(v/s) is linear for |v| ≪ s and logarithmic beyond; s = a quarter of the median |v| puts the
    // typical value well away from the dark centre.
    const s = Math.max(0.25 * sorted[Math.floor(sorted.length * 0.5)]!, top * 1e-6);
    const norm = scale === 'asinh' ? (v: number) => Math.asinh(v / s) / Math.asinh(top / s) : (v: number) => v / top;
    const lut = colormapLUT('diverging');
    const m = lut.length / 3 - 1;
    for (let i = 0; i < vals.length; i++) {
      const t = Math.min(1, Math.max(0, 0.5 + 0.5 * norm(vals[i]!)));
      this.put(i, lut, Math.round(t * m));
    }
    this.legend = { title: '', kind: 'diverging', min: -top, max: top, unit: '', scale };
  }

  private paintLog(vals: Float64Array): void {
    const pos = Array.from(vals).filter((v) => v > 0 && Number.isFinite(v)).sort((a, b) => a - b);
    const lo = pos[Math.floor(pos.length * 0.02)] ?? 1e-6;
    const hi = pos[Math.floor(pos.length * 0.98)] ?? 1;
    const span = Math.log(hi / lo) || 1;
    const lut = colormapLUT('sequential');
    const m = lut.length / 3 - 1;
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i]!;
      const t = v > 0 ? Math.min(1, Math.max(0, Math.log(v / lo) / span)) : 0;
      this.put(i, lut, Math.round(t * m));
    }
    this.legend = { title: '', kind: 'sequential', min: lo, max: hi, unit: '', scale: 'log' };
  }

  private put(i: number, lut: Float32Array, li: number): void {
    this.data[i * 4] = Math.round(lut[li * 3]! * 255);
    this.data[i * 4 + 1] = Math.round(lut[li * 3 + 1]! * 255);
    this.data[i * 4 + 2] = Math.round(lut[li * 3 + 2]! * 255);
    this.data[i * 4 + 3] = 255;
  }

  dispose(): void {
    this.tex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * Largest |source density| that the slice's operator can show: ρ/ε₀ = q/(⁴⁄₃πR³·ε₀) inside a charged ball
 * for ∇·E, μ₀·|J·ŷ| = μ₀·|I·dŷ|/(πR²) inside a wire for (∇×B)·ŷ. Zero when there is no such source.
 */
function sourceDensity(kind: 'div' | 'curl', src: FieldSources, k: Constants): number {
  let m = 0;
  if (kind === 'div') {
    for (const c of src.charges) m = Math.max(m, Math.abs(c.q) / ((4 / 3) * Math.PI * c.radius ** 3 * k.eps0));
  } else {
    for (const w of src.wires) m = Math.max(m, (mu0(k) * Math.abs(w.current * w.dir[1])) / (Math.PI * w.radius ** 2 * norm(w.dir)));
  }
  return m;
}
