import { describe, expect, it } from 'vitest';
import { harness, inert } from './vectorsHarness';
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

/**
 * Particle challenges time the particle from its own launch. A test particle is relaunched (from its
 * launcher, at the current clock time) whenever it or the constants of nature change; the trap
 * challenge counted from t = 0 of the scene instead, so a relaunch just before 500 ns passed at once.
 */
describe('Vectors trap challenge timing', () => {
  /** Steps of dt = 0.25·(1 cm/c) in 500 ns: 500 ns / (0.25 · 0.01 m / c). */
  const STEPS_500NS = 500e-9 / (0.25 * 0.01 / 299_792_458);

  it('a particle relaunched at 499.5 ns has not been inside for 500 ns one step later', () => {
    const h = harness();
    h.mode.startChallenge('trap');
    // No fields: the electron (β = 0.01) leaves the 4 cm sphere after ~1000 steps.
    h.steps(Math.floor(STEPS_500NS) - 60);
    expect(h.progress()).toMatch(/^Escaped/);
    // Nudge ε₀ in the What-if panel: the constants changed, so the electron is relaunched now.
    const eps0 = h.mode.controls().flatMap((g) => g.params).find((p) => p.id === 'eps0')!;
    eps0.set(eps0.get() * 1.02);
    h.steps(100); // past 500 ns of scene time, but 100 steps (0.83 ns) after the relaunch
    expect(h.passed()).not.toContain('trap');
    expect(h.progress()).toMatch(/^Inside for 0\.8\d+ ns of 500 ns/);
  });
});

describe('Leaving a Vectors challenge', () => {
  it('removes the challenge markers from the view as well as from the scene', () => {
    const h = harness();
    const synced: string[][] = [];
    h.priv.view = inert({ syncObjects: (objects: { kind: string }[]) => synced.push(objects.map((o) => o.kind)) });
    h.mode.startChallenge('gate');
    h.frame();
    expect(synced.at(-1)).toEqual(['particle', 'gate']);
    h.mode.startChallenge(null);
    h.frame();
    expect(synced.at(-1)).toEqual(['particle']);
  });
});
