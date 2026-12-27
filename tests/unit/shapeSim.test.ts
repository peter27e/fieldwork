import { describe, expect, it } from 'vitest';
import { SHAPE_PRESET_ORDER, SHAPE_PRESETS } from '../../src/modes/strings/sim/shapeModel';
import { SHAPE_REGION, shapeNet, ShapeSim, STEP } from '../../src/modes/strings/sim/shapeSim';
import { quinticError, quinticPoint, type Vec4 } from '../../src/physics/strings/quintic';
import { EPS, expectNear, expectVecNear, mulberry32, uniform } from '../physics/helpers';

const make = (id?: string): ShapeSim => {
  const s = new ShapeSim(SHAPE_REGION);
  if (id) expect(s.loadPreset(id), id).toBe(true);
  return s;
};
const run = (s: ShapeSim, steps: number): void => {
  for (let i = 0; i < Math.abs(steps); i++) s.step(steps > 0 ? 1 : -1);
};
const DEG = Math.PI / 180;
/** Angles below 730° (the start and what has been turned since), three roundings on each side; the remainder after whole turns is exact. */
const TURN = 6 * (EPS / 2) * 730;

describe('hidden shape: what there is to see', () => {
  it('the presets are what their names say', () => {
    expect(SHAPE_PRESET_ORDER.map((id) => { const s = make(id); return [id, s.setup.pieces, s.setup.everywhere, s.count().holes, s.count().ends]; })).toEqual([
      ['whole', 25, false, 6, 5], ['one', 1, false, 0, 1], ['flower', 5, false, 0, 1], ['everywhere', 25, true, 6, 5],
    ]);
    expect(Object.keys(SHAPE_PRESETS).sort()).toEqual([...SHAPE_PRESET_ORDER].sort());
    expect(make().setup).toEqual(SHAPE_PRESETS.whole);
    const s = make();
    expect(s.loadPreset('nothing')).toBe(false);
    expect(s.loadPreset('toString')).toBe(false);
  });

  it('every point drawn lies on the surface, and the error is told', () => {
    for (const pieces of [1, 7, 25]) {
      const s = make();
      s.set({ pieces });
      // 170 EPS = 3.8e-14, see the test of the physics; never exactly 0 on this many points
      expect(s.error(), `${pieces}`).toBeLessThan(170 * EPS);
      expect(s.error(), `${pieces}`).toBeGreaterThan(0);
    }
  });

  it('the error is the largest one of the pieces there are, not of all', () => {
    const s = make();
    const { z, points } = shapeNet();
    let most = 0;
    for (let pieces = 1; pieces <= 25; pieces++) {
      for (let i = (pieces - 1) * points; i < pieces * points; i++) most = Math.max(most, quinticError([...z.subarray(4 * i, 4 * i + 4)] as Vec4));
      s.set({ pieces });
      expect(s.error(), `${pieces}`).toBe(most);
    }
    s.set({ pieces: 1 });
    expect(s.error()).toBeLessThan(most);
  });

  it('shows a shadow: both real parts, and a mixture of the imaginary parts that turns with the angle', () => {
    const rand = mulberry32(760);
    const s = make();
    for (let i = 0; i < 100; i++) {
      s.set({ alpha: uniform(rand, 0, 360) });
      run(s, Math.floor(uniform(rand, 0, 900)));
      const z: Vec4 = quinticPoint(uniform(rand, -1, 1), uniform(rand, 0, Math.PI / 2), i % 5, Math.floor(i / 5) % 5);
      const a = s.angle() * DEG;
      expectVecNear(s.place(z), [z[0], z[2], Math.cos(a) * z[1] + Math.sin(a) * z[3]], 8 * EPS);
      expectNear(s.leftOut(z), Math.cos(a) * z[3] - Math.sin(a) * z[1], 8 * EPS);
    }
  });

  it('every point fits into the region', () => {
    const s = make();
    let far = 0;
    for (let i = 0; i <= 40; i++) for (let k = 0; k <= 20; k++) far = Math.max(far, Math.hypot(...quinticPoint(-1 + i / 20, (k / 20) * (Math.PI / 2), 0, 0)));
    expect(far).toBeLessThan(s.region.halfSize);
    expect(far).toBeGreaterThan(0.9 * s.region.halfSize);
  });
});

describe('hidden shape: turning', () => {
  it('goes on by a step at a time, round and round, and back exactly', () => {
    const s = make();
    s.set({ alpha: 350 });
    expect(s.angle()).toBe(350);
    run(s, 50);
    expectNear(s.angle(), 350 + 50 * STEP, TURN);
    expectNear(s.angle(0.5), 350 + 50.5 * STEP, TURN);
    expect(s.time()).toBe(50 * STEP);
    expect(s.time(-0.5)).toBe(49.5 * STEP);
    run(s, 100);
    expectNear(s.angle(), 350 + 150 * STEP - 360, TURN);
    run(s, -150);
    expect(s.angle()).toBe(350);
    run(s, -3600);
    expect(s.angle()).toBeGreaterThanOrEqual(0);
    expect(s.angle()).toBeLessThan(360);
  });

  it('a set angle is the one seen now, and it turns on from there, even if it is the one it began with', () => {
    const s = make();
    run(s, 787);
    s.set({ alpha: 12.5 });
    expect([s.angle(), s.setup.alpha]).toEqual([12.5, 12.5]);
    // the clock itself goes on
    expect(s.stepIndex).toBe(787);
    run(s, 300);
    expectNear(s.angle(), 12.5 + 300 * STEP, TURN);
    s.set({ alpha: 12.5 });
    expect(s.angle()).toBe(12.5);
    run(s, 10);
    expectNear(s.angle(), 12.5 + 10 * STEP, TURN);
  });

  it('no other change turns it or touches the angle it began with, nor does taking one back', () => {
    const s = make();
    const before = s.serialize();
    run(s, 777);
    const seen = s.angle();
    expect(s.set({ pieces: 12 }).ok).toBe(true);
    s.set({ everywhere: true });
    expect([s.angle(), s.setup.alpha]).toEqual([seen, before.alpha]);
    run(s, 10);
    const later = s.angle();
    expectNear(later, seen + 10 * STEP, TURN);
    expect(s.deserialize(before).ok).toBe(true);
    expect([s.angle(), s.setup]).toEqual([later, SHAPE_PRESETS.whole]);
    // a setup with another angle is one where the angle was set
    expect(s.deserialize({ ...before, alpha: 100 }).ok).toBe(true);
    expect(s.angle()).toBe(100);
  });

  it('reset: back to the angle that was set last', () => {
    const s = make();
    run(s, 300);
    s.set({ alpha: 80 });
    run(s, 200);
    s.set({ everywhere: true });
    run(s, 50);
    const before = s.revision;
    s.reset();
    expect([s.angle(), s.stepIndex, s.time()]).toEqual([80, 0, 0]);
    expect(s.revision).toBeGreaterThan(before);
    run(s, 10);
    expectNear(s.angle(), 80 + 10 * STEP, TURN);
    // a preset begins from the start as well
    s.loadPreset('flower');
    expect([s.angle(), s.stepIndex, s.time()]).toEqual([SHAPE_PRESETS.flower!.alpha, 0, 0]);
  });
});

describe('hidden shape: changes', () => {
  it('stay within the limits, whole where they have to be, and are noticed', () => {
    const s = make();
    const first = s.revision;
    s.set({ pieces: 99, alpha: 725 });
    expect(s.revision).toBeGreaterThan(first);
    expect([s.setup.pieces, s.setup.alpha]).toEqual([25, 5]);
    s.set({ pieces: -3, alpha: -90 });
    expect([s.setup.pieces, s.setup.alpha]).toEqual([1, 270]);
    s.set({ pieces: 7.4, alpha: 360 });
    expect([s.setup.pieces, s.setup.alpha]).toEqual([7, 0]);
    s.set({ alpha: -1e-20 });
    expect(s.setup.alpha, 'not 360').toBe(0);
    s.set({ alpha: -360 });
    expect(s.setup.alpha, 'not −0').toBe(0);
    s.set({ everywhere: true });
    s.set({ pieces: 4 });
    expect(s.setup).toEqual({ alpha: 0, pieces: 4, everywhere: true });
  });

  it('refuse what is not a number and change nothing then', () => {
    const s = make();
    run(s, 40);
    const before = JSON.stringify([s.setup, s.running(), s.revision]);
    for (const bad of [{ alpha: NaN }, { alpha: Infinity }, { pieces: NaN }, { pieces: '3' as unknown as number }, { everywhere: 1 as unknown as boolean }]) expect(s.set(bad).ok, JSON.stringify(bad)).toBe(false);
    expect(JSON.stringify([s.setup, s.running(), s.revision])).toBe(before);
  });

  it('two of them do not know each other', () => {
    const [a, b] = [make(), make()];
    a.set({ pieces: 3 });
    run(a, 5);
    expect([b.setup, b.stepIndex, b.count().holes]).toEqual([SHAPE_PRESETS.whole, 0, 6]);
    expect(SHAPE_PRESETS.whole!.pieces).toBe(25);
  });
});

describe('hidden shape: persistence', () => {
  it('a save continues exactly, through text', () => {
    for (const id of SHAPE_PRESET_ORDER) {
      const a = make(id);
      run(a, 123);
      a.set({ pieces: 9 });
      run(a, 77);
      const saved = JSON.parse(JSON.stringify({ setup: a.serialize(), run: a.running() })) as { setup: unknown; run: unknown };
      const b = make();
      run(b, 5);
      expect(b.deserialize(saved.setup).ok).toBe(true);
      const revision = b.revision;
      expect(b.resume(saved.run)).toBe(true);
      expect(b.revision).toBeGreaterThan(revision);
      for (const s of [a, b]) run(s, 50);
      expect([b.angle(), b.time(), b.setup, b.running()]).toEqual([a.angle(), a.time(), a.setup, a.running()]);
    }
  });

  it('a setup alone starts from the beginning, at the angle that was set', () => {
    const a = make();
    run(a, 400);
    a.set({ alpha: 200 });
    run(a, 50);
    a.set({ pieces: 20 });
    const b = make();
    expect(b.deserialize(a.serialize()).ok).toBe(true);
    expect([b.angle(), b.time(), b.setup]).toEqual([200, 0, { alpha: 200, pieces: 20, everywhere: false }]);
  });

  it('refuses what is not a save and changes nothing', () => {
    const s = make('flower');
    run(s, 20);
    const before = JSON.stringify([s.setup, s.running(), s.revision]);
    const good = s.serialize();
    for (const bad of [null, 3, 'x', [], {}, { ...good, v: 2 }, { ...good, alpha: null }, { ...good, pieces: '5' }, { ...good, everywhere: undefined }]) expect(s.deserialize(bad).ok, JSON.stringify(bad)).toBe(false);
    const r = s.running();
    for (const bad of [null, 1, {}, { ...r, stepIndex: 0.5 }, { ...r, stepIndex: null }, { ...r, since: NaN }, { ...r, since: 2 ** 60 }]) expect(s.resume(bad), JSON.stringify(bad)).toBe(false);
    expect(JSON.stringify([s.setup, s.running(), s.revision])).toBe(before);
  });
});
