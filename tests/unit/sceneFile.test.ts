import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromFile, toFile, type SavedScene } from '../../src/app/sceneFile';
import { MatricesSim } from '../../src/modes/matrices/sim/matricesSim';
import { harness } from './vectorsHarness';

const scene = (state: unknown): SavedScene => ({
  app: 'fieldwork', version: 2, mode: 'vectors', scene: 'sandbox', state, clock: { paused: true, speedIndex: 3, reverse: false },
});
const old = (name: string): string => readFileSync(`tests/fixtures/${name}-v1.json`, 'utf8');

describe('scene files', () => {
  it('keep every number: typed arrays bit for bit, and the ones JSON has no word for', () => {
    const state = {
      f32: new Float32Array([1 / 3, -0, 3.4e38, 1.4e-45]),
      f64: new Float64Array([Math.PI, -0, 5e-324, 1.7976931348623157e308]),
      i32: new Int32Array([-1, 0, 2147483647]),
      empty: new Float32Array(0),
      long: new Float64Array(100_000).map((_, i) => Math.sin(i)), // more than one call can take as arguments
      lap: { angle: 0.1 + 0.2, period: NaN, up: Infinity, down: -Infinity, zero: -0 },
      list: [NaN, 1, null, 'text', true],
    };
    const back = fromFile(toFile(scene(state)));
    expect(back).toEqual(scene(state)); // toEqual tells −0 from 0 and NaN from null
  });

  it('are readable JSON', () => {
    const text = toFile(scene({ objects: [{ kind: 'charge' }] }));
    expect(JSON.parse(text)).toMatchObject({ app: 'fieldwork', version: 2, mode: 'vectors' });
    expect(text).toContain('\n  "mode"');
  });

  it('of version 1 still load, in both modes', () => {
    const v = fromFile(old('vectors'));
    expect(v.version).toBe(1);
    const h = harness();
    h.mode.deserialize(v.state);
    expect(h.state()).toEqual(v.state);
    const m = fromFile(old('matrices'));
    const sim = new MatricesSim();
    expect(sim.deserialize(m.state)).toEqual({ ok: true });
    expect(m.state).toMatchObject(sim.serialize() as object);
  });

  it('say what is wrong with them', () => {
    expect(() => fromFile('{')).toThrow('not a FIELDWORK scene');
    expect(() => fromFile('null')).toThrow('not a FIELDWORK scene');
    expect(() => fromFile('{"app":"other"}')).toThrow('not a FIELDWORK scene');
    expect(() => fromFile(JSON.stringify({ ...scene({}), version: 3 }))).toThrow('This file was made by a newer version of FIELDWORK');
    for (const bin of [{ $bin: 'f32', data: '%%%' }, { $bin: 'f64', data: 'AAAA' }, { $bin: 'u99', data: '' }, { $num: 'one' }]) {
      expect(() => fromFile(JSON.stringify(scene({ x: bin })))).toThrow('the file is damaged');
    }
  });
});
