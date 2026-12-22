import * as THREE from 'three/webgpu';

/**
 * Write `data` into the vertex attribute `name`. The GPU buffer is reused while the data fits and grown by half when
 * it does not, so data that changes every frame allocates nothing. The caller sets how much is drawn (`setDrawRange`
 * or `instanceCount`): the attribute may be longer than `data`.
 *
 * WebGPURenderer frees a buffer only when its attribute or its geometry is disposed; an attribute that is simply
 * replaced stays allocated until the garbage collector finds it.
 */
export function writeAttribute(g: THREE.BufferGeometry, name: string, data: ArrayLike<number>, itemSize: number, instanced = false): void {
  let a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
  if (!a || a.array.length < data.length) {
    const length = a ? Math.max(data.length, Math.ceil((1.5 * a.array.length) / itemSize) * itemSize) : data.length;
    a?.dispose();
    const array = new Float32Array(length);
    a = instanced ? new THREE.InstancedBufferAttribute(array, itemSize) : new THREE.BufferAttribute(array, itemSize);
    g.setAttribute(name, a);
  }
  (a.array as Float32Array).set(data);
  a.clearUpdateRanges();
  a.addUpdateRange(0, data.length);
  a.needsUpdate = true;
}

/** Bounding sphere around the box of xyz triples, as three computes it; its centre decides the drawing order. */
export function sphereOf(positions: ArrayLike<number>): THREE.Sphere {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i + 2 < positions.length; i += 3) box.expandByPoint(p.set(positions[i]!, positions[i + 1]!, positions[i + 2]!));
  return box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 0) : box.getBoundingSphere(new THREE.Sphere());
}

/**
 * Instances that each have a colour. The colour buffer is there from the start: three's node materials compile without
 * instance colours if the first frame is drawn before the first `setColorAt`, and stay white from then on.
 */
export function colouredInstances(geometry: THREE.BufferGeometry, material: THREE.Material, max: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * max).fill(1), 3);
  return mesh;
}
