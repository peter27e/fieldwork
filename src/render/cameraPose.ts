import type * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Vec3 } from '../physics/core/vec3';

/** Where an orbiting camera is and what it looks at (world units), as saves hold it. */
export interface Pose {
  position: Vec3;
  target: Vec3;
}

export function poseOf(camera: THREE.Camera, orbit: OrbitControls): Pose {
  const p = camera.position;
  const t = orbit.target;
  return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z] };
}

/** Put the camera at a saved pose; anything that is not one (undefined, a damaged file) is ignored. */
export function applyPose(camera: THREE.Camera, orbit: OrbitControls, pose: unknown): void {
  const p = pose as Partial<Pose> | null | undefined;
  const ok = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!ok(p?.position) || !ok(p.target)) return;
  camera.position.set(...p.position);
  orbit.target.set(...p.target);
  orbit.update();
}
