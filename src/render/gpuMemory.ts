import type * as THREE from 'three/webgpu';

/** What the renderer holds on the GPU right now; every number must come back to its start after a mode is left. */
export interface GpuMemory {
  geometries: number;
  /** Textures, render-target attachments included. */
  textures: number;
  /** Shader stages: vertex, fragment and compute. */
  programs: number;
  /** Vertex, index, storage and uniform buffers. */
  buffers: number;
}

export function gpuMemory(renderer: THREE.WebGPURenderer): GpuMemory {
  // the typings of r187 miss the newer counters of Info.memory (renderers/common/Info.js)
  const m = renderer.info.memory as unknown as Record<string, number>;
  const sum = (...keys: string[]): number => keys.reduce((n, k) => n + (m[k] ?? 0), 0);
  return {
    geometries: sum('geometries'),
    textures: sum('textures'),
    programs: sum('programs'),
    buffers: sum('attributes', 'indexAttributes', 'storageAttributes', 'indirectStorageAttributes', 'uniformBuffers'),
  };
}
