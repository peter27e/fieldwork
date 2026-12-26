import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { localRay, placeRoot, planePointLocal } from '../../src/render/regionRoot';
import { toWorld, type Region } from '../../src/physics/core/region';
import { harness } from './vectorsHarness';
import { detailFor } from '../../src/modes/vectors/vectorsMode';

/** The view is a THREE.Group that its host places; the mode owns the camera. */
describe('Vectors view', () => {
  it('the root group maps like toWorld', () => {
    const r: Region = { center: [3, -2, 7], halfSize: 12, worldPerUnit: 2.5 };
    const g = new THREE.Group();
    placeRoot(g, r);
    g.updateMatrixWorld();
    const local: [number, number, number] = [1, 2, -3];
    const viaGroup = g.localToWorld(new THREE.Vector3(...local));
    const viaRegion = toWorld(r, local);
    // both are one multiply and one add per component on numbers ≤ 15: a few ulp ≈ 1e-14
    expect(Math.abs(viaGroup.x - viaRegion[0])).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(viaGroup.y - viaRegion[1])).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(viaGroup.z - viaRegion[2])).toBeLessThanOrEqual(1e-12);
  });

  // Review Focus 1: probe, placement and dragging go world ray → local cm. The sandbox region is the
  // identity, so only a moved and scaled region can tell a missing or wrong inverse apart.
  it('a world ray through a point of a moved and scaled region reaches that point in local cm', () => {
    const r: Region = { center: [3, -2, 7], halfSize: 12, worldPerUnit: 2.5 };
    const root = new THREE.Group();
    placeRoot(root, r);
    root.updateMatrixWorld();
    const p: [number, number, number] = [5, 0.5, 2];
    const eye = new THREE.Vector3(...toWorld(r, [15, 13, 19]));
    const ray = new THREE.Ray(eye, new THREE.Vector3(...toWorld(r, p)).sub(eye).normalize());

    // the local ray passes through p: distance from p to the ray
    const lr = localRay(root, ray);
    // float64 4×4 inverse and products on numbers ≤ 60: ~1e-13; the distance itself is a difference
    // of near-equal numbers of size ~30, so a few ulp of 30 ≈ 1e-14 more. 1e-11 leaves ~100× margin.
    expect(lr.distanceToPoint(new THREE.Vector3(...p))).toBeLessThanOrEqual(1e-11);

    // the drag and placement plane y = 0.5 is met at p
    const hit = planePointLocal(root, ray, 0.5)!;
    // as above, then one division by |d·n| ≈ 0.43 (the ray's slope onto the plane): ≤ 3e-13; 1e-11 bound
    expect(hit.distanceTo(new THREE.Vector3(...p))).toBeLessThanOrEqual(1e-11);
  });

  it('a region that was moved since the last frame is met where it is now', () => {
    const [host, root] = [new THREE.Group(), new THREE.Group()];
    host.add(root);
    placeRoot(root, { center: [3, -2, 7], halfSize: 12, worldPerUnit: 2.5 });
    host.updateMatrixWorld(true);
    host.position.set(100, 5, 0);
    host.rotation.set(0.3, 1.1, -0.4);
    root.position.x = -4;
    const own = (o: THREE.Object3D) => new THREE.Matrix4().compose(o.position, o.quaternion, o.scale);
    const p = new THREE.Vector3(5, 0.5, 2);
    const eye = new THREE.Vector3(60, 40, 50);
    const ray = new THREE.Ray(eye, p.clone().applyMatrix4(own(host).multiply(own(root))).sub(eye).normalize());
    // as above, with numbers up to 100 in the matrices: ~1e-12; 1e-10 leaves ~100× margin
    expect(localRay(root, ray).distanceToPoint(p)).toBeLessThanOrEqual(1e-10);
  });

  it('resize sets the camera aspect', () => {
    const h = harness();
    h.mode.resize(800, 400);
    expect(h.priv.camera.aspect).toBe(2);
  });

  it('quality reaches the view as detail settings (same iso grids as before)', () => {
    const q = (simScale: number) => ({ preset: 'high' as const, dprCap: 1.5, renderScale: 1, simScale, bloom: true });
    expect(detailFor(q(0.5))).toEqual({ simScale: 0.5, isoResolution: 52 });
    expect(detailFor(q(0.75))).toEqual({ simScale: 0.75, isoResolution: 52 });
    expect(detailFor(q(1))).toEqual({ simScale: 1, isoResolution: 72 });
    expect(detailFor(q(2))).toEqual({ simScale: 2, isoResolution: 96 });
  });
});
