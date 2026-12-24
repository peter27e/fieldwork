import * as THREE from 'three/webgpu';

/** Where a dragged point of a sphere around `center` goes: the point under the ray, on the side where it already is; beside the sphere the nearest edge. */
export function onSphere(ray: THREE.Ray, radius: number, now: THREE.Vector3, center = new THREE.Vector3()): THREE.Vector3 {
  const r = new THREE.Ray(ray.origin.clone().sub(center), ray.direction);
  const near = -r.origin.dot(r.direction);
  const foot = r.at(near, new THREE.Vector3());
  const h2 = radius * radius - foot.lengthSq();
  if (h2 <= 0) return foot.setLength(radius).add(center);
  const at = now.clone().sub(center);
  const [a, b] = [near - Math.sqrt(h2), near + Math.sqrt(h2)].map((t) => r.at(t, new THREE.Vector3())) as [THREE.Vector3, THREE.Vector3];
  return (a.distanceTo(at) <= b.distanceTo(at) ? a : b).add(center);
}

/** Where a dragged point goes in the plane through `through` that faces the direction `facing`. */
export function onFacingPlane(ray: THREE.Ray, facing: THREE.Vector3, through: THREE.Vector3): THREE.Vector3 | null {
  return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(facing.clone().normalize(), through), new THREE.Vector3());
}

/** The item whose point is closest to the ray, within `reach`. */
export function closest<T>(ray: THREE.Ray, items: readonly { id: T; at: THREE.Vector3; reach: number }[]): T | null {
  let best: T | null = null;
  let d = 1;
  for (const { id, at, reach } of items) {
    const q = Math.sqrt(ray.distanceSqToPoint(at)) / reach;
    if (q < d) [best, d] = [id, q];
  }
  return best;
}
