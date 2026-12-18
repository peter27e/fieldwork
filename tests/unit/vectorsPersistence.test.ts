import { describe, expect, it } from 'vitest';
import { harness } from './vectorsHarness';

/**
 * Share links and saved files carry `serialize()` output (format v: 1). A scene saved before the
 * sim/mode split must load and save back unchanged.
 */
describe('Vectors persistence', () => {
  it('a v1 scene round-trips', () => {
    const scene = {
      v: 1,
      objects: [
        { kind: 'charge', id: 'a', pos: [-3, 0, 0], q: 2, radius: 0.25 },
        { kind: 'charge', id: 'b', pos: [3, 0, 0], q: -2, radius: 0.25 },
        { kind: 'wire', id: 'w', point: [0, 0, -4], dir: [0, 1, 0], current: 1, radius: 0.12 },
        { kind: 'surface', id: 's', center: [-3, 0, 0], radius: 2, axes: [1, 1, 1], bumps: [] },
      ],
      view: {
        eLines: true,
        bLines: true,
        lineMode: 'plane',
        lineDensity: 8,
        equipotentials: false,
        arrows: false,
        tracers: 'E',
        slice: 'none',
        sliceHeight: 0,
        trails: true,
        forces: true,
      },
      constants: { eps0: 1, c: 1 },
      challenge: null,
      palette: null,
    };
    const h = harness();
    h.mode.deserialize(structuredClone(scene));
    expect(h.state()).toEqual(scene);
  });
});
