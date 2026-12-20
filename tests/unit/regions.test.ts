import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/physics/core/vec3';
import { toWorld, type Region } from '../../src/physics/core/region';
import { VectorsSim } from '../../src/modes/vectors/sim/vectorsSim';

/**
 * Blueprint 6.1 (1): several sims run side by side in their own regions, headless, and answer
 * world-point queries independently. Two Vectors regions now; a MatricesSim joins when it exists.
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
