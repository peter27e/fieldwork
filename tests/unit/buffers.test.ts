import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { colouredInstances, writeAttribute } from '../../src/render/buffers';

describe('render buffers', () => {
  it('coloured instances have their colour buffer before the first frame, white', () => {
    const mesh = colouredInstances(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 5);
    expect(mesh.instanceColor?.array).toEqual(new Float32Array(15).fill(1));
  });

  // three compiles a mesh first drawn without instance colours for good: the field arrows once stayed white
  it('no instanced mesh in src/ is made without that buffer', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    const direct = files.filter((f) => /new THREE\.InstancedMesh\(/.test(readFileSync(join('src', f), 'utf8')));
    expect(direct).toEqual([join('render', 'buffers.ts')]);
  });

  it('writeAttribute keeps the buffer while the data fits and frees it when it must grow', () => {
    const g = new THREE.BufferGeometry();
    writeAttribute(g, 'position', [1, 2, 3, 4, 5, 6], 3);
    const first = g.getAttribute('position') as THREE.BufferAttribute;
    let freed = 0;
    (first as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => freed++);
    writeAttribute(g, 'position', [7, 8, 9], 3);
    expect(g.getAttribute('position')).toBe(first);
    expect(Array.from(first.array)).toEqual([7, 8, 9, 4, 5, 6]);
    expect(freed).toBe(0);
    writeAttribute(g, 'position', new Array<number>(9).fill(1), 3);
    expect(g.getAttribute('position')).not.toBe(first);
    expect(g.getAttribute('position').array.length).toBeGreaterThanOrEqual(9);
    expect(freed).toBe(1);
  });
});
