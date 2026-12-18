import { describe, expect, it } from 'vitest';
import { harness } from './vectorsHarness';
import { MAX_CHARGES, MAX_GUNS, MAX_WIRES, type VObject } from '../../src/modes/vectors/sim/model';
import { MAX_FIELD_CHARGES, MAX_FIELD_WIRES } from '../../src/gpu/fieldsGLSL';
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
