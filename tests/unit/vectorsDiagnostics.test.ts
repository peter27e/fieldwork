import { describe, expect, it } from 'vitest';
import { harness } from './vectorsHarness';

/**
 * The energy check of a test particle compares its total energy with a baseline. The baseline must
 * restart when the fields change (energy is not conserved across a change of the fields), but not
 * when the player edits something that carries no field: resetting it then hides a drift warning.
 */
describe('Vectors energy drift diagnostics', () => {
  function closePass() {
    const h = harness();
    const s = h.state();
    s.objects.push(
      { kind: 'charge', id: 'q', pos: [0, 0, 0], q: 2, radius: 0.25 },
      { kind: 'particle', id: 'e', pos: [-4, 0, 0.6], dir: [1, 0, 0], speed: 0.02, species: 'electron' },
      { kind: 'surface', id: 'g', center: [6, 0, 6], radius: 2, axes: [1, 1, 1], bumps: [] },
    );
    h.mode.deserialize(s);
    // a close pass by the charge, with an energy check every 6th frame
    for (let i = 0; i < 60; i++) {
      h.steps(40);
      h.frame();
    }
    const drift = () => h.mode.diagnostics().find((d) => d.id === 'p-e')!.drift!;
    return { h, drift };
  }

  it('the electron really drifts on a close pass (so the next check means something)', () => {
    const { drift } = closePass();
    expect(drift()).toBeGreaterThan(0);
  });

  it('resizing a Gauss surface keeps the drift and its baseline', () => {
    const { h, drift } = closePass();
    const before = drift();
    const w0 = h.priv.sims.get('e').w0;
    h.priv.selected = 'g';
    const size = h.mode.controls().flatMap((g) => g.params).find((p) => p.id === 'sel-R')!;
    size.set(2.5);
    for (let i = 0; i < 6; i++) h.frame();
    expect(h.priv.sims.get('e').w0).toBe(w0);
    expect(drift()).toBeGreaterThanOrEqual(before);
  });

  it('changing a charge (a field) still starts a new baseline', () => {
    const { h } = closePass();
    const w0 = h.priv.sims.get('e').w0;
    h.priv.selected = 'q';
    const q = h.mode.controls().flatMap((g) => g.params).find((p) => p.id === 'sel-q')!;
    q.set(2.5);
    for (let i = 0; i < 6; i++) h.frame();
    expect(h.priv.sims.get('e').w0).not.toBe(w0);
  });
});
