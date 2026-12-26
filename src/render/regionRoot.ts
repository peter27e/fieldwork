import * as THREE from 'three/webgpu';
import type { Region } from '../physics/core/region';

const UP = new THREE.Vector3(0, 1, 0);

/** Place a sim's visuals in the world: its local cube at `center`, scaled by `worldPerUnit`. */
export function placeRoot(root: THREE.Object3D, r: Region): void {
  root.position.set(r.center[0], r.center[1], r.center[2]);
  root.scale.setScalar(r.worldPerUnit);
}

/** A world ray in the local units of the region group `root` as it stands now, drawn or not (Three keeps the direction a unit vector). */
export function localRay(root: THREE.Object3D, ray: THREE.Ray): THREE.Ray {
  root.updateWorldMatrix(true, false);
  return ray.clone().applyMatrix4(root.matrixWorld.clone().invert());
}

/** Where a world ray meets the horizontal plane y = h of the region group `root`, in local units. */
export function planePointLocal(root: THREE.Object3D, ray: THREE.Ray, h: number): THREE.Vector3 | null {
  const out = new THREE.Vector3();
  return localRay(root, ray).intersectPlane(new THREE.Plane(UP, -h), out) ? out : null;
}
