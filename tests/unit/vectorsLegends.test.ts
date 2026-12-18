import { describe, expect, it } from 'vitest';
import { harness } from './vectorsHarness';
import { isoColorT } from '../../src/modes/vectors/vectorsView';

/** A legend must read the colours the way the scene paints them. */
describe('Vectors legends', () => {
  it('equipotentials: the legend declares the signed-log scale the surfaces are coloured with', () => {
    // levels are f·s with f = ±0.25 … ±4; the bar's ends are the outermost levels
    expect(isoColorT(4)).toBe(1);
    expect(isoColorT(-4)).toBe(0);
    // φ = 1·s is painted at 0.8 of the bar; a linear bar from −4·s to 4·s reads 2.4·s there.
    // log2 of 1 and 0.25 is exact, so only the division by 5 rounds: |error| ≤ 1 ulp ≪ 5e-16 (digits 15)
    expect(isoColorT(1)).toBeCloseTo(0.8, 15);
    expect(isoColorT(0.25)).toBeCloseTo(0.6, 15);

    const h = harness();
    const s = h.state();
    s.objects.push({ kind: 'charge', id: 'q', pos: [0, 0, 0], q: 2, radius: 0.25 });
    s.view.equipotentials = true;
    s.view.eLines = false;
    h.mode.deserialize(s);
    h.settle();
    const iso = h.mode.legends().find((l) => l.id === 'iso');
    expect(iso).toBeDefined();
    expect(iso!.kind).toBe('diverging');
    expect(iso!.scale).toBe('asinh'); // shown as "signed log"
  });
});
