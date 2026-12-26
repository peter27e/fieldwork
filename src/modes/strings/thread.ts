/** A string as a glowing thread: a thin core in its own colour, and its light around it. Nearer parts are thicker. */
import type * as THREE from 'three/webgpu';
import { FatLines } from '../../render/lines';

export class Thread {
  private readonly core = new FatLines({ width: 1.5, deep: true });
  private readonly shine = new FatLines({ width: 15, deep: true, glow: true, opacity: 0.55 });
  readonly objects: THREE.Object3D[];

  /** Drawn with the orders `order` and `order` + 1. */
  constructor(order: number) {
    this.shine.object.renderOrder = order;
    this.core.object.renderOrder = order + 1;
    this.objects = [this.shine.object, this.core.object];
  }

  /** Segments: two ends each (xyz) and their colours; `from`: how far the camera is, for a line of the usual width. */
  set(positions: number[], colors: number[], from: number): void {
    for (const x of [this.core, this.shine]) {
      x.set(positions, colors);
      x.setDepth(from);
    }
  }

  dispose(): void {
    this.core.dispose();
    this.shine.dispose();
  }
}
