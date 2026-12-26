import { describe, expect, it } from 'vitest';
import { harness } from './vectorsHarness';
import { CHALLENGES, PRESETS } from '../../src/modes/vectors/sim/presets';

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

  it('a v1 scene saved in the middle of a challenge round-trips: the challenge, its markers, locks and palette', () => {
    const scene = {
      v: 1,
      objects: [
        { kind: 'particle', id: 'e', pos: [-8, 0, -6], dir: [1, 0, 0], speed: 0.02, species: 'electron', locked: true },
        { kind: 'gate', id: 'gate', center: [4, 0, 6], normal: [0, 0, 1], radius: 1.2, locked: true },
        { kind: 'uniformB', id: 'b', pos: [-9, -6, -9], dir: [0, -1, 0], magnitude: 0.07 },
      ],
      view: {
        eLines: false,
        bLines: true,
        lineMode: 'plane',
        lineDensity: 8,
        equipotentials: false,
        arrows: false,
        tracers: 'off',
        slice: 'none',
        sliceHeight: 0,
        trails: true,
        forces: true,
      },
      constants: { eps0: 1, c: 1 },
      challenge: 'gate',
      palette: ['wire', 'uniformB'],
    };
    const h = harness();
    h.mode.deserialize(structuredClone(scene));
    expect(h.state()).toEqual(scene);
    expect(h.mode.challengeStatus().active).toBe('gate');
    expect(h.mode.palette().map((p) => p.id)).toEqual(['wire', 'uniformB']);
    // it is the running challenge, not only its name: the electron flies and is judged
    h.steps(1);
    expect(h.priv.sims.size).toBe(1);
    h.priv.selected = 'e';
    h.mode.edit('delete');
    expect(h.toasts.at(-1)).toBe('This object is fixed by the challenge');
  });

  it('objects that share an id, or have none, in a hand-edited file become objects of their own', () => {
    const h = harness();
    const s = h.state();
    s.objects.push(
      { kind: 'charge', id: 'a', pos: [-3, 0, 0], q: 2, radius: 0.25 },
      { kind: 'charge', id: 'a', pos: [3, 0, 0], q: -2, radius: 0.25 },
      { kind: 'particle', id: 'p', pos: [0, 0, 3], dir: [1, 0, 0], speed: 0.02, species: 'electron' },
      { kind: 'particle', id: 'p', pos: [0, 0, -3], dir: [1, 0, 0], speed: 0.02, species: 'proton' },
      { kind: 'charge', id: '', pos: [0, 5, 0], q: 1, radius: 0.25 },
      { kind: 'charge', pos: [0, -5, 0], q: 1, radius: 0.25 } as never,
    );
    h.mode.deserialize(structuredClone(s));
    const ids = h.state().objects.map((o) => o.id);
    expect(new Set(ids).size).toBe(6);
    expect(ids.every((id) => typeof id === 'string' && id !== '')).toBe(true);
    expect([ids[0], ids[2]]).toEqual(['a', 'p']); // the first one keeps the id
    expect(h.state().objects.map(({ id: _, ...rest }) => rest)).toEqual(s.objects.map(({ id: _, ...rest }) => rest));
    expect(h.priv.sims.size).toBe(2); // both particles fly
    h.priv.selected = 'a';
    h.mode.edit('delete');
    expect(h.state().objects.map((o) => o.id)).toEqual(ids.slice(1)); // Delete takes the selected one only
  });

  const good = { kind: 'charge', id: 'good', pos: [5, 0, 0], q: 1, radius: 0.25 };
  it.each<[string, object]>([
    ['a charge without a place', { kind: 'charge', q: 1, radius: 0.25 }],
    ['a charge at a place that is text', { kind: 'charge', pos: ['x', 0, 0], q: 1, radius: 0.25 }],
    ['a charge without a size', { kind: 'charge', pos: [0, 0, 0], q: 1, radius: 0 }],
    ['a wire without a current', { kind: 'wire', point: [0, 0, 0], dir: [0, 1, 0], radius: 0.12 }],
    ['a wire that points nowhere', { kind: 'wire', point: [0, 0, 0], dir: [0, 0, 0], current: 1, radius: 0.12 }],
    ['a uniform field without a direction', { kind: 'uniformB', pos: [0, 0, 0], magnitude: 1 }],
    ['a particle without a direction', { kind: 'particle', pos: [0, 0, 0], speed: 0.1, species: 'electron' }],
    ['a particle of an unknown kind', { kind: 'particle', pos: [0, 0, 0], dir: [1, 0, 0], speed: 0.1, species: 'muon' }],
    ['a particle as fast as light', { kind: 'particle', pos: [0, 0, 0], dir: [1, 0, 0], speed: 1, species: 'electron' }],
    ['a particle whose speed got lost', { kind: 'particle', pos: [0, 0, 0], dir: [1, 0, 0], speed: null, species: 'electron' }], // JSON has no NaN and writes null
    ['a gun whose speed is text', { kind: 'gun', pos: [0, 0, 0], dir: [1, 0, 0], speed: '0.1', species: 'electron', spread: 0.02 }],
    ['a gun without a spread', { kind: 'gun', pos: [0, 0, 0], dir: [1, 0, 0], speed: 0.1, species: 'electron' }],
    ['a surface without its list of bumps', { kind: 'surface', center: [0, 0, 0], radius: 3, axes: [1, 1, 1] }],
    ['a surface with a damaged bump', { kind: 'surface', center: [0, 0, 0], radius: 3, axes: [1, 1, 1], bumps: [{ dir: [1, 0, 0], amplitude: 0.3 }] }],
    ['a surface with a bump without a width', { kind: 'surface', center: [0, 0, 0], radius: 3, axes: [1, 1, 1], bumps: [{ dir: [1, 0, 0], amplitude: 0.3, width: 1e-300 }] }],
    ['a loop with a bump many turns wide', { kind: 'loop', center: [0, 0, 0], normal: [0, 1, 0], radius: 2, stretch: [1, 1], bumps: [{ angle: 0, amplitude: 0.3, width: 1e5 }] }],
    ['a charge smaller than an atom', { kind: 'charge', pos: [3, 0, 0], q: 1, radius: 1e-9 }], // Gauss's law on a surface through it would take minutes
    ['a surface as large as the Earth', { kind: 'surface', center: [0, 0, 0], radius: 6e8, axes: [1, 1, 1], bumps: [] }],
    ['a loop that is flat', { kind: 'loop', center: [0, 0, 0], normal: [0, 1, 0], radius: 2, stretch: [1, 0], bumps: [] }],
    ['a gate without a size', { kind: 'gate', center: [0, 0, 0], normal: [0, 1, 0], locked: true }],
    ['a target without a place', { kind: 'target', locked: true }],
    ['an object of an unknown kind', { kind: 'magnet', pos: [0, 0, 0] }],
  ])('a damaged object in a file is left out, the rest works: %s', (_name, damaged) => {
    const h = harness();
    const s = h.state();
    h.mode.deserialize({ ...s, objects: [{ id: 'bad', ...damaged }, good] });
    expect(h.state().objects).toEqual([good]);
    h.steps(2);
    h.settle();
    expect(h.mode.sim.fieldAt([1, 1, 1]).E.every(Number.isFinite)).toBe(true);
  });

  it('every preset and every challenge loads with all its objects, as they were', () => {
    for (const [name, make] of [...Object.entries(PRESETS), ...Object.entries(CHALLENGES)]) {
      const { objects } = make();
      const h = harness();
      h.mode.deserialize({ ...h.state(), objects: structuredClone(objects) });
      expect(h.state().objects, name).toEqual(objects);
    }
  });

  it('a direction typed by hand counts by where it points, not by its length', () => {
    const h = harness();
    h.mode.deserialize({
      ...h.state(),
      objects: [
        { kind: 'wire', id: 'w', point: [0, 0, 0], dir: [0, 2, 0], current: 1, radius: 0.12 },
        { kind: 'loop', id: 'l', center: [0, 0, 0], normal: [0, 0, -0.5], radius: 2, stretch: [1, 1], bumps: [] },
        { kind: 'surface', id: 's', center: [0, 0, 0], radius: 2, axes: [1, 1, 1], bumps: [{ dir: [4, 0, 0], amplitude: 0.3, width: 0.45 }] },
      ],
    });
    expect(h.state().objects).toMatchObject([{ dir: [0, 1, 0] }, { normal: [0, 0, -1] }, { bumps: [{ dir: [1, 0, 0] }] }]);
  });
});
