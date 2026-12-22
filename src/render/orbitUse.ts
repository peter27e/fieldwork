import * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Calls `used` when the user has really moved the camera. OrbitControls fires 'start' for a plain click
 * too, so the camera must have moved by 2 % of its distance to the target since then.
 */
export function onCameraUse(orbit: OrbitControls, used: () => void): void {
  let from: THREE.Vector3 | null = null;
  orbit.addEventListener('start', () => {
    from = orbit.object.position.clone();
  });
  orbit.addEventListener('change', () => {
    if (!from || orbit.object.position.distanceTo(from) < 0.02 * orbit.object.position.distanceTo(orbit.target)) return;
    from = null;
    used();
  });
}
