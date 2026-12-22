import * as THREE from 'three/webgpu';

interface Disposable {
  dispose(): void;
}

/**
 * Tracks GPU resources a mode creates so they can all be released on exit.
 * Mode switches are checked for leaks against renderer.info.memory (tests/e2e).
 */
export class ResourceTracker {
  private items = new Set<Disposable>();

  track<T extends Disposable>(r: T): T {
    this.items.add(r);
    return r;
  }

  /** Track geometry, materials and their textures of an object tree. */
  trackObject<T extends THREE.Object3D>(root: T): T {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) this.track(mesh.geometry);
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (mat) for (const m of Array.isArray(mat) ? mat : [mat]) this.trackMaterial(m);
    });
    return root;
  }

  /** A material and its maps. Textures read inside a node material's shader are not found: track them where they are made. */
  trackMaterial<T extends THREE.Material>(m: T): T {
    this.track(m);
    for (const value of Object.values(m as unknown as Record<string, unknown>)) {
      if (value instanceof THREE.Texture) this.track(value);
    }
    return m;
  }

  untrack(r: Disposable): void {
    this.items.delete(r);
  }

  get size(): number {
    return this.items.size;
  }

  disposeAll(): void {
    for (const r of this.items) r.dispose();
    this.items.clear();
  }
}
