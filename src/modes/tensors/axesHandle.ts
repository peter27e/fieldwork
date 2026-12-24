/** The player's axes: three lines with a ball at each tip to drag. */
import * as THREE from 'three/webgpu';
import type { Vec3 } from '../../physics/core/vec3';
import type { Mat3 } from '../../physics/matrices/mat3';
import { FatLines } from '../../render/lines';
import { AXIS_COLORS } from './colors';
import { axisOf } from './sim/common';

export const AXIS_NAMES = ['x′', 'y′', 'z′'] as const;

export class AxesHandle {
  readonly object = new THREE.Group();
  readonly tips = [0, 1, 2].map(() => new THREE.Vector3());
  hot: number | null = null;
  private readonly balls: THREE.Mesh[];
  private readonly lines = new FatLines({ width: 2, opacity: 0.9 });
  private readonly colors = AXIS_COLORS.map((c) => new THREE.Color(c));

  constructor(readonly length: number) {
    const ball = new THREE.SphereGeometry(0.035 * length, 20, 14);
    this.balls = AXIS_COLORS.map((c) => new THREE.Mesh(ball, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45, roughness: 0.5 })));
    this.object.add(...this.balls, this.lines.object);
  }

  /** Rows of R: the axes as directions in the frame of `object`. */
  set(R: Mat3, back = 0.35): void {
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < 3; i++) {
      const tip = this.tips[i]!.set(...axisOf(R, i)).multiplyScalar(this.length);
      this.balls[i]!.position.copy(tip);
      this.balls[i]!.scale.setScalar(this.hot === i ? 1.5 : 1);
      const c = this.colors[i]!;
      pos.push(0, 0, 0, tip.x, tip.y, tip.z, 0, 0, 0, -back * tip.x, -back * tip.y, -back * tip.z);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b, 0.3 * c.r, 0.3 * c.g, 0.3 * c.b, 0.3 * c.r, 0.3 * c.g, 0.3 * c.b);
    }
    this.lines.set(pos, col);
  }

  /** The tips as things to grab. */
  handles(): { id: number; at: THREE.Vector3; reach: number }[] {
    return this.tips.map((at, id) => ({ id, at, reach: 0.09 * this.length }));
  }

  dispose(): void {
    this.balls[0]!.geometry.dispose();
    for (const b of this.balls) (b.material as THREE.Material).dispose();
    this.lines.dispose();
  }
}

/** A dragged direction this close to a coordinate axis becomes the axis (Shift: free). */
export function snapped(v: Vec3, degrees = 4): Vec3 {
  const l = Math.hypot(...v);
  for (let k = 0; k < 3; k++) if (Math.abs(v[k]!) > l * Math.cos((degrees * Math.PI) / 180)) return [0, 1, 2].map((i) => (i === k ? Math.sign(v[k]!) * l : 0)) as Vec3;
  return v;
}
