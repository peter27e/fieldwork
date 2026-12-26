import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { harness, inert } from './vectorsHarness';
import { localRay } from '../../src/render/regionRoot';
import { limitBump, MAX_CHARGES, MAX_GUNS, MAX_WIRES, type LoopObj, type SurfaceObj, type VObject } from '../../src/modes/vectors/sim/model';
import { dot, normalize, type Vec3 } from '../../src/physics/core/vec3';
import { fibonacciDirections, mulberry32 } from '../physics/helpers';
import { MAX_FIELD_CHARGES, MAX_FIELD_WIRES } from '../../src/gpu/fieldsTSL';
import { MAX_SWARM_GUNS } from '../../src/gpu/gpuSwarm';

/**
 * The GPU beam and flow tracers hold at most MAX_FIELD_CHARGES charges and MAX_FIELD_WIRES wires
 * (and the beam MAX_SWARM_GUNS guns); sources past that are ignored on the GPU while the CPU particles
 * and field lines still see them. The scene caps must therefore hold for every way of adding objects.
 */
describe('Vectors object caps', () => {
  it('the scene caps fit the GPU field', () => {
    expect(MAX_CHARGES).toBeLessThanOrEqual(MAX_FIELD_CHARGES);
    expect(MAX_WIRES).toBeLessThanOrEqual(MAX_FIELD_WIRES);
    expect(MAX_GUNS).toBeLessThanOrEqual(MAX_SWARM_GUNS);
  });

  const cases: [string, number, (i: number) => VObject][] = [
    ['charge', MAX_CHARGES, (i) => ({ kind: 'charge', id: `c${i}`, pos: [i - 8, 0, 3], q: 1, radius: 0.25 })],
    ['wire', MAX_WIRES, (i) => ({ kind: 'wire', id: `w${i}`, point: [i - 4, 0, -3], dir: [0, 1, 0], current: 1, radius: 0.12 })],
    ['gun', MAX_GUNS, (i) => ({ kind: 'gun', id: `g${i}`, pos: [i - 2, 0, 6], dir: [1, 0, 0], speed: 0.02, species: 'electron', spread: 0.08 })],
  ];
  for (const [kind, max, make] of cases) {
    it(`duplicating a ${kind} when there are already ${max} is refused`, () => {
      const h = harness();
      const s = h.state();
      for (let i = 0; i < max; i++) s.objects.push(make(i));
      h.mode.deserialize(s);
      h.priv.selected = s.objects[0]!.id;
      h.mode.edit('duplicate');
      expect(h.mode.serialize() as { objects: VObject[] }).toHaveProperty('objects.length', max);
      expect(h.toasts.at(-1)).toMatch(/^At most/);
      expect(h.commits).toEqual([]);
    });
  }
});

describe('Vectors keyboard', () => {
  function withCharge() {
    const h = harness();
    const s = h.state();
    s.objects.push({ kind: 'charge', id: 'q', pos: [0, 0, 0], q: 2, radius: 0.25 });
    h.mode.deserialize(s);
    h.priv.selected = 'q';
    const q = () => (h.mode.serialize() as { objects: { q: number }[] }).objects[0]!.q;
    return { h, q };
  }

  it('X flips the sign of the selected charge', () => {
    const { h, q } = withCharge();
    expect(h.mode.onKey!({ key: 'x', metaKey: false, ctrlKey: false, altKey: false } as KeyboardEvent)).toBe(true);
    expect(q()).toBe(-2);
  });

  it('Cmd+X and Ctrl+X (cut) do not', () => {
    const { h, q } = withCharge();
    expect(h.mode.onKey!({ key: 'x', metaKey: true, ctrlKey: false, altKey: false } as KeyboardEvent)).toBe(false);
    expect(h.mode.onKey!({ key: 'x', metaKey: false, ctrlKey: true, altKey: false } as KeyboardEvent)).toBe(false);
    expect(q()).toBe(2);
    expect(h.commits).toEqual([]);
  });
});

/**
 * A host may turn the group a region hangs in. The camera then looks along another direction of the region than of the world, and a drag plane has to
 * face it there: with the world's direction it would stand edge-on after a quarter turn, and the object would jump away or not move at all.
 */
describe.each([['as in the sandbox', 0], ['turned by a quarter turn', Math.PI / 2]])('Vectors dragging, region %s', (_name, turn) => {
  /** Camera 20 cm in front of the region's centre, 42° high, 600 pixels: at the centre a pixel is 2·20·tan(21°)/600 cm. */
  const CM_PER_PIXEL = (2 * 20 * Math.tan((21 * Math.PI) / 180)) / 600;
  /** Region coordinates of a place given by how far it lies to the right, above and towards the camera. */
  const place = (right: number, up: number, near: number) => (turn ? [-near, up, right] : [right, up, near]);

  /** Press on `part` of the object at the pixel (x, y) from the middle, move by (dx, dy), let go. */
  function drag(object: VObject, part: string, point: number[], keys: object, from: [number, number], by: [number, number]): VObject {
    const h = harness();
    const s = h.state();
    s.objects.push(object);
    h.mode.deserialize(s);
    const [host, root] = [new THREE.Group(), new THREE.Group()];
    host.rotation.y = turn;
    host.add(root);
    host.updateMatrixWorld(true);
    h.priv.view = inert({ localRay: (r: THREE.Ray) => localRay(root, r), pick: () => ({ id: object.id, part, point: new THREE.Vector3(...point) }) });
    h.priv.ctx.canvas = inert({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) });
    h.mode.resize(800, 600);
    h.priv.camera.position.set(0, 0, 20);
    h.priv.camera.lookAt(0, 0, 0);
    h.priv.camera.updateMatrixWorld();
    const at = (x: number, y: number) => ({ button: 0, buttons: 1, pointerId: 1, clientX: 400 + x, clientY: 300 - y, stopPropagation: () => undefined, ...keys });
    h.priv.onDown(at(...from));
    h.priv.onMove(at(from[0] + by[0], from[1] + by[1]));
    h.priv.onUp(at(from[0] + by[0], from[1] + by[1]));
    expect(h.commits).toHaveLength(1);
    return h.state().objects[0]!;
  }
  // all numbers below are of size 20 at most and go through one 4 × 4 inverse and one intersection: 1e-12 is far above their rounding
  const near = (got: readonly number[], want: number[]) => got.forEach((x, i) => expect(Math.abs(x - want[i]!), `${got.join(', ')} against ${want.join(', ')}`).toBeLessThanOrEqual(1e-12));

  it('Shift-drag moves in the upright plane that faces the camera, by what the pointer covers', () => {
    const o = drag({ kind: 'charge', id: 'q', pos: [0, 0, 0], q: 1, radius: 0.25 }, 'body', [0, 0, 0], { shiftKey: true }, [0, 0], [15, 60]);
    near((o as { pos: number[] }).pos, place(15 * CM_PER_PIXEL, 60 * CM_PER_PIXEL, 0));
  });

  it('the handle of a wire points to the pointer', () => {
    const o = drag({ kind: 'wire', id: 'w', point: [0, 0, 0], dir: [0, 1, 0], current: 1, radius: 0.12 }, 'handle', [0, 1.5, 0], {}, [0, 0], [60, 60]);
    near((o as { dir: number[] }).dir, place(Math.SQRT1_2, Math.SQRT1_2, 0));
  });

  it('Alt-drag pulls a Gauss surface out by what the pointer covers', () => {
    const o = drag({ kind: 'surface', id: 's', center: [0, 0, 0], radius: 3, axes: [1, 1, 1], bumps: [] }, 'body', [0, 3, 0], { altKey: true }, [0, 3 / CM_PER_PIXEL], [15, 60]);
    near([(o as { bumps: { amplitude: number }[] }).bumps[0]!.amplitude], [(60 * CM_PER_PIXEL) / 3]);
  });

  it('Alt-drag stops before two dents next to each other reach the centre together', () => {
    // a dent of −0.6 already sits 0.4 rad from the top; the pointer pushes the top down by more than the whole radius
    const dent = { dir: [Math.sin(0.4), Math.cos(0.4), 0] as Vec3, amplitude: -0.6, width: 0.45 };
    const o = drag({ kind: 'surface', id: 's', center: [0, 0, 0], radius: 3, axes: [1, 1, 1], bumps: [dent] }, 'body', [0, 3, 0], { altKey: true }, [0, 3 / CM_PER_PIXEL], [0, -4 / CM_PER_PIXEL]);
    expect((o as SurfaceObj).bumps).toHaveLength(2);
    expect(leastRadius(o as SurfaceObj)).toBeGreaterThan(0.05);
    expect((o as SurfaceObj).bumps[1]!.amplitude).toBeLessThan(-0.2); // it does go in
  });
});

/** The least part of the radius that the bumps leave, from its definition r = 1 + Σ a·exp(−γ²/(2w²)). */
function leastRadius(o: SurfaceObj | LoopObj): number {
  const onLoop = (angle: number): Vec3 => [Math.cos(angle), Math.sin(angle), 0];
  const places = o.kind === 'surface' ? fibonacciDirections(4000) : Array.from({ length: 1000 }, (_, i) => onLoop((i * Math.PI) / 500));
  const centres = o.kind === 'surface' ? o.bumps.map((b) => b.dir) : o.bumps.map((b) => onLoop(b.angle));
  const angle = (p: Vec3, q: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(p, q))));
  return Math.min(...places.map((n) => o.bumps.reduce((r, b, i) => r + b.amplitude * Math.exp(-(angle(n, centres[i]!) ** 2) / (2 * b.width ** 2)), 1)));
}

/** A surface or loop that passes through its own centre has no inside: the two sides of Gauss's and Ampère's law then disagree without a fault in either. */
describe('pulling a Gauss surface or a loop', () => {
  const loop = (...bumps: LoopObj['bumps']): LoopObj => ({ kind: 'loop', id: 'l', center: [0, 0, 0], normal: [0, 1, 0], radius: 2, stretch: [1, 1], bumps });

  it('one bump alone may go from −0.6 to 1.5', () => {
    const o = loop({ angle: 1, amplitude: 0, width: 0.35 });
    expect([-3, -0.6, -0.2, 0, 1.5, 9].map((wanted) => limitBump(o, 0, wanted))).toEqual([-0.6, -0.6, -0.2, 0, 1.5, 1.5]);
  });

  it('dents next to each other always leave some radius, however often one pushes', () => {
    const random = mulberry32(77);
    const u = (a: number, b: number) => a + (b - a) * random();
    let shallowest = 1;
    for (let run = 0; run < 300; run++) {
      const o: SurfaceObj | LoopObj = run % 2 ? loop() : { kind: 'surface', id: 's', center: [0, 0, 0], radius: 2, axes: [1, 1, 1], bumps: [] };
      for (let push = 0; push < 12; push++) {
        // as the pointer does it: a new bump, or the one that lies closer than 0.35 rad
        let k: number;
        if (o.kind === 'loop') {
          const angle = u(-0.9, 0.9);
          k = o.bumps.findIndex((b) => Math.abs(b.angle - angle) < 0.35);
          if (k < 0) k = o.bumps.push({ angle, amplitude: 0, width: 0.35 }) - 1;
        } else {
          const dir = normalize([1, u(-0.9, 0.9), u(-0.9, 0.9)]);
          k = o.bumps.findIndex((b) => Math.acos(Math.min(1, dot(b.dir, dir))) < 0.35);
          if (k < 0) k = o.bumps.push({ dir, amplitude: 0, width: 0.45 }) - 1;
        }
        const before = o.bumps[k]!.amplitude;
        const wanted = random() < 0.8 ? -0.6 : u(-0.6, 1.5);
        o.bumps[k]!.amplitude = limitBump(o, k, wanted);
        // never the other way than one pulls, and outwards as far as one likes
        if (wanted > before) expect(o.bumps[k]!.amplitude).toBe(wanted);
        else expect(o.bumps[k]!.amplitude).toBeLessThanOrEqual(before);
      }
      shallowest = Math.min(shallowest, leastRadius(o));
    }
    expect(shallowest).toBeGreaterThan(0.01);
  });
});
