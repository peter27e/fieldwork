import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

/**
 * Crisp screen-space-width line segments with per-vertex colour.
 * `positions` and `colors` hold two vertices per segment (xyz / rgb, linear colour).
 */
export class FatLines {
  readonly object: LineSegments2;
  readonly material: LineMaterial;
  private geometry: LineSegmentsGeometry;
  private baseWidth: number;
  private dpr = 1;

  constructor(opts: { width: number; dashed?: boolean; dashSize?: number; gapSize?: number; opacity?: number; additive?: boolean }) {
    this.baseWidth = opts.width;
    this.geometry = new LineSegmentsGeometry();
    this.material = new LineMaterial({
      linewidth: opts.width,
      vertexColors: true,
      dashed: opts.dashed ?? false,
      dashSize: opts.dashSize ?? 0.3,
      gapSize: opts.gapSize ?? 0.2,
      transparent: true,
      opacity: opts.opacity ?? 1,
      depthWrite: false,
      worldUnits: false,
      // The quads are built on screen and always face the camera. Three.js swaps front and back for a
      // mirrored parent (det < 0), which would cull every line under it.
      side: THREE.DoubleSide,
    });
    if (opts.additive) this.material.blending = THREE.AdditiveBlending;
    this.object = new LineSegments2(this.geometry, this.material);
    this.object.frustumCulled = false;
  }

  set(positions: Float32Array | number[], colors: Float32Array | number[]): void {
    const n = positions.length;
    if (n === 0) {
      this.object.visible = false;
      return;
    }
    this.object.visible = true;
    // LineSegmentsGeometry keeps its buffers; replace them to change the count.
    this.geometry.dispose();
    this.geometry = new LineSegmentsGeometry();
    this.geometry.setPositions(positions instanceof Float32Array ? positions : new Float32Array(positions));
    this.geometry.setColors(colors instanceof Float32Array ? colors : new Float32Array(colors));
    this.object.geometry = this.geometry;
    if (this.material.dashed) this.object.computeLineDistances();
  }

  /** Call on resize with the drawing-buffer size in device pixels and the DPR used. */
  setResolution(width: number, height: number, dpr: number): void {
    this.dpr = dpr;
    this.material.resolution.set(width, height);
    this.material.linewidth = this.baseWidth * dpr;
  }

  setWidth(w: number): void {
    this.baseWidth = w;
    this.material.linewidth = w * this.dpr;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
