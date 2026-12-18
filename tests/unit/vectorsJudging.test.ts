import { describe, expect, it } from 'vitest';
import { harness } from './vectorsHarness';
import type { LoopObj, SurfaceObj } from '../../src/modes/vectors/model';

/**
 * Challenges judged from the worker's integrals must use integrals of the scene as it is now.
 * The worker answers one request at a time, so while the player drags (or slides) the result
 * that arrives belongs to an older scene; judging it against today's charge count let a
 * surface that had just been empty pass "zero flux" with charges inside.
 */
describe('Vectors challenges judged from worker integrals', () => {
  it('zero-flux: a flux computed for an older surface does not pass the current one', () => {
    const h = harness();
    h.mode.startChallenge('zero-flux');
    h.settle();
    expect(h.progress()).toMatch(/with 2 charges inside/);

    // The player shrinks the surface until it encloses nothing; the frame sends that scene to the worker.
    const empty = h.state();
    const surf = empty.objects.find((o): o is SurfaceObj => o.kind === 'surface')!;
    const enclosing = surf.radius;
    surf.radius = 0.5;
    h.mode.deserialize(empty);
    h.frame();
    expect(h.pending.length).toBe(1);

    // Before the answer arrives the surface is back around both fixed charges (+2 nC and +1 nC).
    surf.radius = enclosing;
    h.mode.deserialize(empty);
    h.answer(); // flux ≈ 0, but for the empty surface
    expect(h.passed()).not.toContain('zero-flux');

    h.settle(); // the current scene: Φ = 3 nC/ε₀, 100 % of Σ|q|/ε₀
    expect(h.progress()).toMatch(/^Flux 100/);
    expect(h.passed()).not.toContain('zero-flux');
  });

  it('ampere: a circulation computed for an older loop does not pass the current one', () => {
    const h = harness();
    h.mode.startChallenge('ampere');
    h.settle();

    // Two parallel currents through the loop (circulation 2·μ₀·I), but the loop is first shrunk to
    // a radius that encloses neither wire, and that scene goes to the worker.
    const s = h.state();
    s.objects.push({ kind: 'wire', id: 'w2', point: [1.5, 0, -0.5], dir: [0, 1, 0], current: 1, radius: 0.12 });
    const loop = s.objects.find((o): o is LoopObj => o.kind === 'loop')!;
    const enclosing = loop.radius;
    loop.radius = 0.3;
    h.mode.deserialize(s);
    h.frame();
    expect(h.pending.length).toBe(1);

    loop.radius = enclosing;
    h.mode.deserialize(s);
    h.answer(); // circulation ≈ 0, but for the small loop
    expect(h.passed()).not.toContain('ampere');

    h.settle();
    expect(h.progress()).toMatch(/with 2 wires through the loop/);
    expect(h.passed()).not.toContain('ampere');
  });

  it('zero-flux: the current scene still passes once its own integrals arrive', () => {
    const h = harness();
    h.mode.startChallenge('zero-flux');
    const s = h.state();
    s.objects.push({ kind: 'charge', id: 'q', pos: [0, 0, -1], q: -3, radius: 0.25 });
    h.mode.deserialize(s);
    h.settle();
    expect(h.passed()).toContain('zero-flux');
  });
});
