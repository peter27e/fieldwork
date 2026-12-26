import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Vec3 } from '../../src/physics/core/vec3';
import { toWorld, type Region } from '../../src/physics/core/region';
import { VectorsSim } from '../../src/modes/vectors/sim/vectorsSim';
import { AtomSim } from '../../src/modes/quantum/sim/atomSim';
import { SpinSim } from '../../src/modes/quantum/sim/spinSim';
import { MatricesSim } from '../../src/modes/matrices/sim/matricesSim';

/**
 * Blueprint 6.1 (1): several sims run side by side in their own regions, headless, and answer
 * world-point queries independently: two Vectors regions and a Matrices region.
 */
describe('two sims in two regions', () => {
  const left: Region = { center: [-50, 0, 0], halfSize: 12, worldPerUnit: 1 };
  const right: Region = { center: [50, 10, -20], halfSize: 6, worldPerUnit: 2.5 };
  const a = new VectorsSim(left);
  const b = new VectorsSim(right);
  a.load([{ kind: 'charge', id: 'q', pos: [0, 0, 0], q: 2, radius: 0.25 }]);
  b.load([{ kind: 'charge', id: 'q', pos: [0, 0, 0], q: -1, radius: 0.25 }]);

  it('each sim answers at its own world points, unaffected by the other', () => {
    const local: Vec3 = [3, 0, 0];
    const fa = a.fieldAtWorld(toWorld(left, local));
    const fb = b.fieldAtWorld(toWorld(right, local));
    // Same local point, charges +2 and −1: E scales exactly with q (Coulomb, linear), so
    // E_b = −E_a/2 up to one rounding per component (relative u ≈ 1.1e-16; bound 1e-14 with margin).
    for (let i = 0; i < 3; i++) expect(Math.abs(fb.E[i]! + fa.E[i]! / 2)).toBeLessThanOrEqual(1e-14 * Math.hypot(...fa.E));
    expect(fa.E[0]).toBeGreaterThan(0);
  });

  it('stepping one sim leaves the other untouched', () => {
    b.load([
      { kind: 'charge', id: 'q', pos: [0, 0, 0], q: -1, radius: 0.25 },
      { kind: 'particle', id: 'p', pos: [2, 0, 0], dir: [0, 1, 0], speed: 0.01, species: 'proton' },
    ]);
    const before = JSON.stringify(a.serialize());
    for (let n = 0; n < 50; n++) b.step(1);
    expect(JSON.stringify(a.serialize())).toBe(before);
  });
});

describe('a region', () => {
  it('is read-only through and through: moving its centre behind the back of a sim does not compile', () => {
    // the view is placed once, and SANDBOX_REGION is shared by every sim that names no region of its own (checked by `npm run typecheck`)
    expectTypeOf<Region['center']>().toEqualTypeOf<Readonly<Vec3>>();
    expectTypeOf<Region>().toEqualTypeOf<Readonly<Region>>();
  });
});

describe('a Vectors and a Matrices region side by side', () => {
  it('each answers world-point queries in its own region; stepping one leaves the other unchanged', () => {
    const vr: Region = { center: [-30, 0, 0], halfSize: 12, worldPerUnit: 1 };
    const mr: Region = { center: [30, 0, 0], halfSize: 4, worldPerUnit: 2 };
    const v = new VectorsSim(vr);
    const m = new MatricesSim(mr);
    v.load([{ kind: 'charge', id: 'q', pos: [0, 0, 0], q: 1, radius: 0.25 }]);
    m.load({ factors: [[0, -1, 0, 1, 0, 0, 0, 0, -1]], objects: [], flow: { count: 100, spread: 2, seed: 3 } });
    // Matrices: at local p = (1, 0, 0) the flow is A·p = (0, 1, 0), times worldPerUnit 2 (exact, small integers).
    expect(m.velocityAtWorld(toWorld(mr, [1, 0, 0]))).toEqual([0, 2, 0]);
    // Vectors: at its own world point, E points away from the charge.
    expect(v.fieldAtWorld(toWorld(vr, [2, 0, 0])).E[0]).toBeGreaterThan(0);
    const vBefore = JSON.stringify(v.serialize());
    const mBefore = Array.from(m.positions);
    for (let n = 0; n < 30; n++) m.step(1);
    expect(JSON.stringify(v.serialize())).toBe(vBefore);
    for (let n = 0; n < 30; n++) v.step(1);
    m.reset();
    expect(Array.from(m.positions)).toEqual(mBefore);
  });
});

describe('VectorsSim counters the view follows', () => {
  it('epoch changes on load and reset; forwardSteps counts forward steps only and never decreases', () => {
    const sim = new VectorsSim({ center: [0, 0, 0], halfSize: 12, worldPerUnit: 1 });
    const e0 = sim.epoch;
    sim.load([]);
    expect(sim.epoch).toBe(e0 + 1);
    for (let n = 0; n < 5; n++) sim.step(1);
    sim.step(-1);
    sim.step(-1);
    expect(sim.forwardSteps).toBe(5);
    expect(sim.stepIndex).toBe(3);
    const r0 = sim.revision;
    sim.reset();
    expect(sim.epoch).toBe(e0 + 2);
    expect(sim.revision).toBe(r0); // a reset changes no object, so field-dependent views keep their state
    expect(sim.forwardSteps).toBe(5);
  });
});

describe('an atom and a spin side by side', () => {
  it('keep their own regions, time and chance; stepping one leaves the other unchanged', () => {
    const ar: Region = { center: [0, 3, 0], halfSize: 8, worldPerUnit: 0.25 };
    const sr: Region = { center: [9, 0, 2], halfSize: 2, worldPerUnit: 1 };
    const atom = new AtomSim(ar, 5);
    const spin = new SpinSim(sr, 5);
    expect([atom.region, spin.region]).toEqual([ar, sr]);
    const before = JSON.stringify(atom.running());
    for (let n = 0; n < 50; n++) spin.step(1);
    spin.repeat(20);
    expect(JSON.stringify(atom.running())).toBe(before);
    const direction = spin.direction();
    for (let n = 0; n < 50; n++) atom.step(1);
    expect(spin.direction()).toEqual(direction);
  });
});
