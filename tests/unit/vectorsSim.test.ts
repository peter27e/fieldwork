import { describe, expect, it, vi } from 'vitest';
import { DT, VectorsSim } from '../../src/modes/vectors/sim/vectorsSim';
import { SANDBOX_REGION, toLocal, toWorld, type Region } from '../../src/modes/vectors/sim/region';
import { MAX_CHARGES, type VObject } from '../../src/modes/vectors/sim/model';
import { electricField, electricPotential, magneticField } from '../../src/physics/vectors/fields';
import type { Vec3 } from '../../src/physics/core/vec3';

/**
 * VISION.md: a simulation runs and answers "what is the field / force here?" with no view, DOM,
 * camera or worker, so a game can use it even where nothing is drawn. None of these tests uses the
 * mode, the harness or any stand-in.
 */
describe('VectorsSim, headless', () => {
  it('runs with no view, worker or DOM', () => {
    const sim = new VectorsSim();
    sim.load([
      { kind: 'uniformB', id: 'B', pos: [0, 0, 0], dir: [0, 1, 0], magnitude: 0.01 },
      { kind: 'particle', id: 'e', pos: [0, 0, 0], dir: [1, 0, 0], speed: 0.01, species: 'electron' },
    ]);
    const sp = sim.sims.get('e')!;
    const u0 = Math.hypot(...sp.s.u);
    for (let i = 0; i < 1000; i++) sim.step(1);
    expect(Math.hypot(...sp.s.pos)).toBeGreaterThan(0);
    // In a pure B field the Boris step is an exact rotation of u, so |u| changes only by round-off:
    // about two additions per component per step, each ≤ ε/2 relative, i.e. ≲ ε per step (ε ≈ 2.2e-16).
    // Even with no cancellation over 1000 steps that is ≤ 1000·ε ≈ 2.2e-13; 1e-12 allows 4.5·ε per step.
    expect(Math.abs(Math.hypot(...sp.s.u) - u0) / u0).toBeLessThanOrEqual(1e-12);
  });

  it('fieldAt is the physics functions', () => {
    const sim = new VectorsSim();
    sim.load([
      { kind: 'charge', id: 'a', pos: [-3, 0, 0], q: 2, radius: 0.25 },
      { kind: 'charge', id: 'b', pos: [3, 1, 0], q: -1, radius: 0.25 },
      { kind: 'wire', id: 'w', point: [0, 0, -4], dir: [0, 1, 0], current: 1, radius: 0.12 },
    ]);
    const p: Vec3 = [1, 2, -3];
    const f = sim.fieldAt(p);
    expect(f.E).toEqual(electricField(sim.src, sim.k, p));
    expect(f.B).toEqual(magneticField(sim.src, sim.k, p));
    expect(f.phi).toEqual(electricPotential(sim.src, sim.k, p));
  });

  it('forceOn is q·(E + v×B)', () => {
    const sim = new VectorsSim();
    sim.load([
      { kind: 'uniformE', id: 'E', pos: [0, 0, 0], dir: [1, 0, 0], magnitude: 1 },
      { kind: 'uniformB', id: 'B', pos: [0, 0, 0], dir: [0, 0, 1], magnitude: 2 },
    ]);
    // E + v×B = (1, 0, 0) + (0.5·2, 0, 0) = (2, 0, 0); q = −1. "+ 0" turns the −0 of q·0 into 0.
    const F = sim.forceOn(-1, [0, 0.5, 0], [1, 2, 3]);
    expect(F.map((x) => x + 0)).toEqual([-2, 0, 0]);
  });

  it('caps: adding a charge past MAX_CHARGES is refused', () => {
    const sim = new VectorsSim();
    const charges: VObject[] = [];
    for (let i = 0; i < MAX_CHARGES; i++) charges.push({ kind: 'charge', id: `c${i}`, pos: [i - 8, 0, 3], q: 1, radius: 0.25 });
    sim.load(charges);
    expect(sim.add({ kind: 'charge', id: 'extra', pos: [0, 0, -3], q: 1, radius: 0.25 })).toBe(false);
    expect(sim.objects.length).toBe(MAX_CHARGES);
    expect(sim.find('extra')).toBeUndefined();
  });

  it('passed event: solving the null challenge reports it once', () => {
    const passed = vi.fn();
    const sim = new VectorsSim(SANDBOX_REGION, { passed });
    expect(sim.startChallenge('null')).not.toBeNull();
    // fixed +2 nC at (−3, 0, 0), target at (2, 0, 2): the same charge at the mirror point (7, 0, 4)
    // cancels E at the target up to rounding; its clearance √29 ≈ 5.4 cm exceeds 0.25 + 0.5 cm.
    expect(sim.add({ kind: 'charge', id: 'm', pos: [7, 0, 4], q: 2, radius: 0.25 })).toBe(true);
    sim.judge();
    sim.judge();
    expect(passed).toHaveBeenCalledTimes(1);
    expect(passed).toHaveBeenCalledWith('null');
  });
});

/**
 * VISION.md: a simulation runs in a limited region at a chosen position and scale. The sim works in
 * local cm around its own origin; the region maps that cube into the world.
 */
describe('VectorsSim region', () => {
  const r: Region = { center: [100, 0, -50], halfSize: 12, worldPerCm: 0.01 };
  // 100.05 is stored with an error ≤ ½ ulp(100) ≈ 7.1e-15; dividing by 0.01 scales it to ≈ 7.1e-13
  // (plus a few ulp of the result). toBeCloseTo(x, 10) allows 5e-11.
  it('toLocal and toWorld map the region', () => {
    const p = toLocal(r, [100.05, 0, -50]);
    expect(p[0]).toBeCloseTo(5, 10);
    expect(p[1]).toBeCloseTo(0, 10);
    expect(p[2]).toBeCloseTo(0, 10);
    const w = toWorld(r, toLocal(r, [100.05, 0.02, -49.97]));
    expect(w[0]).toBeCloseTo(100.05, 10);
    expect(w[1]).toBeCloseTo(0.02, 10);
    expect(w[2]).toBeCloseTo(-49.97, 10);
  });

  it('fieldAtWorld is fieldAt at the local point', () => {
    const sim = new VectorsSim(r);
    sim.load([
      { kind: 'charge', id: 'a', pos: [-3, 0, 0], q: 2, radius: 0.25 },
      { kind: 'wire', id: 'w', point: [0, 0, -4], dir: [0, 1, 0], current: 1, radius: 0.12 },
    ]);
    const local: Vec3 = [1, 2, -3];
    const atWorld = sim.fieldAtWorld(toWorld(r, local));
    const atLocal = sim.fieldAt(local);
    // the round trip moves the point by ≲ 1e-12 cm, far below the fields' scale of change (≳ 1 cm),
    // so the relative difference stays ≲ 1e-11
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(atWorld.E[i]! - atLocal.E[i]!)).toBeLessThanOrEqual(1e-11 * Math.hypot(...atLocal.E));
      expect(Math.abs(atWorld.B[i]! - atLocal.B[i]!)).toBeLessThanOrEqual(1e-11 * Math.hypot(...atLocal.B));
    }
  });

  it("a particle stops at the region's edge", () => {
    const sim = new VectorsSim({ center: [0, 0, 0], halfSize: 2, worldPerCm: 1 });
    sim.load([{ kind: 'particle', id: 'e', pos: [0, 0, 0], dir: [1, 0, 0], speed: 0.1, species: 'electron' }]);
    // no fields: x = 0.1·c·t with c = 1, so |x| > 2 after ⌈2 / (0.1·DT)⌉ = 80 steps (± 1 for rounding at the edge)
    const expected = Math.ceil(2 / (0.1 * DT));
    let n = 0;
    while (!sim.stopAt.has('e') && n < 200) {
      sim.step(1);
      n++;
    }
    expect(sim.stopAt.has('e')).toBe(true);
    expect(Math.abs(n - expected)).toBeLessThanOrEqual(1);
  });
});
