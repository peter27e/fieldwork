import * as THREE from 'three/webgpu';
import type { Vec3 } from '../../physics/core/vec3';
import { norm } from '../../physics/core/vec3';
import { mu0, type Constants, type FieldSources } from '../../physics/vectors/types';
import { electricField, electricPotential, magneticField } from '../../physics/vectors/fields';
import { divergenceFD, curlFD, gradientFD } from '../../physics/vectors/operators';
import { chargeDensity, currentDensity, cutCharges, cutWires, type CrossSection } from '../../physics/vectors/crossSections';
import { fmtSI } from '../../physics/core/format';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { colormapLUT, sampleColormap } from '../../render/colormapTexture';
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

/** Outline of a cut through a source, sRGB hex. */
export const CUT_COLOR = '#e8eef5';
/** Zero on the scale. */
export const NOTHING = `#${sampleColormap('diverging', 0.5).getHexString()}`;
/** So many cuts get a label with their value, the strongest first. */
const MAX_LABELS = 8;

/**
 * Heat map on the horizontal plane y = h: potential φ, ∇·E, (∇×B)·ŷ or |∇φ|, the operators by central differences (physics/vectors/operators.ts).
 * ∇·E and ∇×B live only inside the charges and wires. Where the plane cuts one, its cross-section is drawn once more on top, in the colour of its value, with an outline and the value from
 * Gauss's or Ampère's law: the sources themselves would hide it.
 */
export class SliceOverlayView {
  readonly object = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly fills: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly outlines = new FatLines({ width: 1.6 });
  readonly labels: LabelLayer;
  /** The operator at a point of the slice. */
  private at: ((p: Vec3) => number) | null = null;
  /** Number of sources the slice cuts; null for φ and |∇φ|. */
  cuts: number | null = null;
  private tex: THREE.DataTexture;
  private data: Uint8Array;
  private values: Float64Array;
  legend: SliceLegend | null = null;
  /** Finite-difference step in cm (shown in the legend note). */
  h = 0;

  /**
   * @param L half-size of the square slice in cm (the sim region's halfSize)
   * @param n points along each side
   */
  constructor(
    overlay: HTMLElement,
    private L: number,
    private n = 192,
  ) {
    this.labels = new LabelLayer(overlay);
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
    this.fills = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false }));
    this.fills.frustumCulled = false;
    this.fills.renderOrder = 5;
    this.outlines.material.depthTest = false;
    this.outlines.object.renderOrder = 6;
    this.object.add(this.mesh, this.fills, this.outlines.object);
    this.object.visible = false;
  }

  update(kind: SliceKind, height: number, src: FieldSources, k: Constants): void {
    if (kind === 'none') {
      this.object.visible = false;
      this.legend = null;
      this.at = this.cuts = null;
      this.labels.prune(new Set());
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
    const at = {
      potential: phi,
      div: (q: Vec3): number => divergenceFD(E, q, h),
      curl: (q: Vec3): number => curlFD(B, q, h, v3)[1],
      grad: (q: Vec3): number => norm(gradientFD(phi, q, h, v3)),
    }[kind];
    this.at = kind === 'div' ? (q) => chargeDensity(src, k, q) : kind === 'curl' ? (q) => currentDensity(src, k, q, v3)[1] : at;
    const vals = this.values;
    for (let j = 0; j < n; j++) {
      // texture row j=0 is at the bottom of the plane (local −y), which is world +z after the rotation
      p[2] = this.L - (j + 0.5) * spacing;
      for (let i = 0; i < n; i++) {
        p[0] = -this.L + (i + 0.5) * spacing;
        vals[j * n + i] = at(p);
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
    this.object.visible = true;
    this.tex.needsUpdate = true;
    const cuts = kind === 'div' ? cutCharges(src, k, height, this.L) : kind === 'curl' ? cutWires(src, k, height, this.L) : [];
    this.cuts = kind === 'div' || kind === 'curl' ? cuts.length : null;
    this.mark(cuts, height, leg.max, (x) => `${kind === 'div' ? 'ρ/ε₀' : 'μ₀·J·ŷ'} = ${fmtSI(conv.f(x), conv.unit)}`);
  }

  /** Value at a point of the slice (for the probe): ∇·E and ∇×B from Gauss's and Ampère's laws, where differences would show their rounding error instead of 0. */
  sample(x: number, z: number): number | null {
    if (!this.at || Math.abs(x) > this.L || Math.abs(z) > this.L) return null;
    return this.at([x, this.mesh.position.y, z]);
  }

  /** The cuts through the sources, on top of everything. `top`: value at the end of the colour scale. */
  private mark(cuts: readonly CrossSection[], height: number, top: number, text: (value: number) => string): void {
    const lut = colormapLUT('diverging');
    const m = lut.length / 3 - 1;
    const pos: number[] = [];
    const col: number[] = [];
    const line: number[] = [];
    const c = new THREE.Color();
    for (const { outline, center, value } of cuts) {
      const i = 3 * Math.round(Math.min(1, Math.max(0, 0.5 + (0.5 * value) / top)) * m);
      c.setRGB(lut[i]!, lut[i + 1]!, lut[i + 2]!, THREE.SRGBColorSpace);
      outline.forEach(([x, z], q) => {
        const [u, w] = outline[(q + 1) % outline.length]!;
        pos.push(...center, x, height, z, u, height, w);
        for (let v = 0; v < 3; v++) col.push(c.r, c.g, c.b);
        line.push(x, height, z, u, height, w);
      });
    }
    const g = this.fills.geometry;
    g.dispose();
    this.fills.geometry = new THREE.BufferGeometry();
    this.fills.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.fills.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.fills.visible = pos.length > 0;
    c.set(CUT_COLOR);
    this.outlines.set(line, line.map((_, i) => [c.r, c.g, c.b][i % 3]!));
    const keep = new Set<string>();
    this.object.updateWorldMatrix(true, false);
    [...cuts].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, MAX_LABELS).forEach((s, i) => {
      keep.add(`cut-${i}`);
      this.labels.set(`cut-${i}`, this.object.localToWorld(new THREE.Vector3(...s.center)), s.along ? '0 here: the current runs along the slice' : text(s.value), { offsetY: 26 });
    });
    this.labels.prune(keep);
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
    this.labels.dispose();
    this.outlines.dispose();
    this.fills.geometry.dispose();
    this.fills.material.dispose();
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
