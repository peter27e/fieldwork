import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { placeRoot } from '../../src/modes/vectors/vectorsView';
import { toWorld, type Region } from '../../src/modes/vectors/sim/region';
import { harness } from './vectorsHarness';
import { detailFor } from '../../src/modes/vectors/vectorsMode';

/** The view is a THREE.Group that its host places; the mode owns the camera. */
describe('Vectors view', () => {
  it('the root group maps like toWorld', () => {
    const r: Region = { center: [3, -2, 7], halfSize: 12, worldPerCm: 2.5 };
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
