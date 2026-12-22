import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { pick, handleRadius, type PickScene } from '../../src/modes/matrices/pick';
import { identity3, type Mat3 } from '../../src/physics/matrices/mat3';
import type { MObject } from '../../src/modes/matrices/sim/model';

const ray = (from: [number, number, number], to: [number, number, number]): THREE.Ray => {
  const o = new THREE.Vector3(...from);
  return new THREE.Ray(o, new THREE.Vector3(...to).sub(o).normalize());
};
const cube: MObject = { kind: 'cube', id: 'c', center: [2, 0, 0], size: 1 };
const sphere: MObject = { kind: 'sphere', id: 's', center: [0, 0, 0], radius: 0.5 };
const vector: MObject = { kind: 'vector', id: 'v', v: [0, 2, 0] };
const scene = (over: Partial<PickScene>): PickScene => ({ objects: [], D: identity3(), columns: identity3(), ghosts: false, ...over });

describe('picking in Matrices mode', () => {
  it('finds an object where the map puts it, not where it was placed', () => {
    const D: Mat3 = [0, -1, 0, 1, 0, 0, 0, 0, 1]; // 90° about z: the cube goes to (0, 2, 0)
    const s = scene({ objects: [cube], D });
    const hit = pick(ray([0, 2, 10], [0, 2, 0]), s);
    expect(hit).toMatchObject({ kind: 'object', id: 'c', part: 'image' });
    expect(hit!.point.z).toBeCloseTo(0.5, 9); // its front face
    expect(pick(ray([2, 0.3, 10], [2, 0.3, 0]), s)).toBe(null);
    // the outline of the original can be grabbed too while it is shown
    expect(pick(ray([2, 0.3, 10], [2, 0.3, 0]), { ...s, ghosts: true })).toMatchObject({ kind: 'object', id: 'c', part: 'source' });
  });

  it('still finds a flattened object (no inverse is needed)', () => {
    const D: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 0];
    expect(pick(ray([2.1, 0.2, 10], [2.1, 0.2, 0]), scene({ objects: [cube], D }))).toMatchObject({ id: 'c', part: 'image' });
  });

  it('takes the nearer of two objects, and a handle before any body', () => {
    const near: MObject = { ...cube, id: 'near', center: [2, 0, 3] };
    expect(pick(ray([2.2, 0.3, 10], [2.2, 0.3, 0]), scene({ objects: [cube, near] }))).toMatchObject({ id: 'near' });
    // e₁'s tip lies inside a sphere of radius 2; the tip still wins
    const big: MObject = { ...sphere, id: 'big', radius: 2 };
    expect(pick(ray([1, 0, 10], [1, 0, 0]), scene({ objects: [big] }))).toMatchObject({ kind: 'basis', j: 0 });
  });

  it('basis tips follow the columns; vectors are picked at the tip or along the shaft', () => {
    const columns: Mat3 = [0, 0, 0, 3, 1, 0, 0, 0, 1]; // A·e₁ = (0, 3, 0)
    expect(pick(ray([0, 3, 10], [0, 3, 0]), scene({ columns }))).toMatchObject({ kind: 'basis', j: 0 });
    const s = scene({ objects: [vector], columns: [9, 0, 0, 0, 9, 0, 0, 0, 9] });
    expect(pick(ray([0, 2, 10], [0, 2, 0]), s)).toMatchObject({ kind: 'object', id: 'v', part: 'image' });
    expect(pick(ray([0.02, 1, 10], [0.02, 1, 0]), s)).toMatchObject({ kind: 'object', id: 'v' });
    expect(pick(ray([0.6, 1, 10], [0.6, 1, 0]), s)).toBe(null);
  });

  it('handles stay grabbable from far away', () => {
    expect(handleRadius(5)).toBeCloseTo(0.14, 12);
    expect(handleRadius(30)).toBeGreaterThan(0.3);
  });
});
