/**
 * The Matrices mode controller in Node: the Three.js view and the orbit controls are inert stand-ins
 * (tests/unit/vectorsHarness.ts), the camera and the sim are real.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { inert } from './vectorsHarness';
import { signal } from '../../src/ui/signals';
import { DEFAULT_SETTINGS, MatricesMode, detailFor, facingAxis, settingsFrom, texNum } from '../../src/modes/matrices/matricesMode';
import { niceCeil } from '../../src/modes/matrices/matricesView';
import { CHALLENGE_TEXT, PRESET_TEXT, TERM_NOTES } from '../../src/modes/matrices/content';
import { CHALLENGE_ORDER, PRESET_ORDER } from '../../src/modes/matrices/sim/model';
import { identity3, type Mat3 } from '../../src/physics/matrices/mat3';

function harness() {
  const mode = new MatricesMode();
  const commits: string[] = [];
  const toasts: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const priv = mode as any;
  priv.ctx = {
    renderer: inert(), canvas: { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) }, post: inert(), resources: inert(), overlay: inert(),
    quality: signal({ preset: 'high', dprCap: 1.5, renderScale: 1, simScale: 1, bloom: true }),
    commit: (l: string) => commits.push(l), toast: (m: string) => toasts.push(m), did: () => undefined, uiBusy: () => false,
  };
  priv.view = inert();
  priv.orbit = inert();
  mode.loadPreset('shear');
  const dt = mode.time().dt;
  return {
    mode, priv, commits, toasts,
    steps: (n: number, dir: 1 | -1 = 1) => { for (let i = 0; i < n; i++) mode.step(dir * dt); },
    param: (id: string) => mode.controls().flatMap((g) => [...g.params, ...(g.matrices ?? []).flatMap((m) => m.entries)]).find((p) => p.id === id)!,
    action: (id: string) => mode.controls().flatMap((g) => g.actions ?? []).find((a) => a.id === id)!,
    choice: (id: string) => mode.controls().flatMap((g) => g.choices ?? []).find((c) => c.id === id),
    shown: (): Mat3 => priv.shownMap() as Mat3,
  };
}

describe('playing the map', () => {
  it('a preset plays from the identity to A in 3 time units, and back in reverse', () => {
    const h = harness();
    expect(h.shown()).toEqual(identity3());
    h.steps(90);
    expect(h.param('stage').get()).toBeCloseTo(1.5, 9);
    h.steps(100);
    expect(h.shown()).toEqual(h.mode.sim.matrix());
    h.steps(181, -1);
    expect(h.shown()).toEqual(identity3());
  });

  it('an edit shows the whole map at once; reset plays again; the slider holds a stage', () => {
    const h = harness();
    h.steps(30);
    h.param('a-0-0-1').set(0.5);
    expect(h.shown()).toEqual([1, 0.5, 0, 0, 1, 0, 0, 0, 1]);
    h.mode.reset();
    expect(h.shown()).toEqual(identity3());
    h.param('stage').set(1.25);
    h.steps(60);
    expect(h.param('stage').get()).toBe(1.25);
  });

  it('undo and shared links do not replay; a held stage survives a save', () => {
    const h = harness();
    h.steps(200);
    const saved = JSON.parse(JSON.stringify(h.mode.serialize()));
    h.mode.deserialize(saved);
    expect(h.shown()).toEqual(h.mode.sim.matrix());
    h.param('stage').set(0.75);
    const held = JSON.parse(JSON.stringify(h.mode.serialize()));
    h.mode.loadPreset('stretch');
    h.mode.deserialize(held);
    expect(h.param('stage').get()).toBe(0.75);
    expect(h.mode.serialize()).toEqual(held);
  });
});

describe('two readings of one matrix', () => {
  it('the flow moves particles, the map does not; the flow starts again after its time', () => {
    const h = harness();
    h.steps(10);
    expect(h.mode.simTime()).toBe(0);
    h.mode.loadPreset('spiral');
    h.steps(60);
    expect(h.mode.simTime()).toBeCloseTo(1, 12);
    h.steps(11 * 60);
    expect(h.mode.simTime()).toBe(0);
  });

  it('V changes the reading and keeps the matrix', () => {
    const h = harness();
    const A = h.mode.sim.matrix();
    h.mode.onKey({ key: 'v' } as KeyboardEvent);
    expect(h.choice('reading')!.get()).toBe('flow');
    expect(h.mode.sim.matrix()).toEqual(A);
    expect(h.commits).toEqual(['Read A as a flow']);
  });
});

describe('editing the chain', () => {
  it('add, swap and remove, each one undo step; the chain can be played factor by factor', () => {
    const h = harness();
    expect(h.choice('path')).toBeUndefined();
    h.action('add').run();
    h.param('a-0-1-1').set(3);
    expect(h.mode.sim.matrix()).toEqual([1, 1, 0, 0, 3, 0, 0, 0, 1]);
    h.action('swap').run();
    expect(h.mode.sim.matrix()).toEqual([1, 3, 0, 0, 3, 0, 0, 0, 1]);
    h.choice('path')!.set('factors');
    expect(h.param('stage').max).toBe(2);
    h.action('remove-1').run();
    expect(h.mode.sim.matrix()).toEqual([1, 0, 0, 0, 3, 0, 0, 0, 1]);
    expect(h.param('stage').max).toBe(3); // one matrix: back to its SVD
    expect(h.shown()).toEqual(h.mode.sim.matrix());
    expect(h.commits).toEqual(['Add a matrix', 'Swap the matrices', 'Remove A₁']);
  });

  it('refuses what is not a usable number, with a message, and changes nothing', () => {
    const h = harness();
    const A = h.mode.sim.matrix();
    h.param('a-0-1-2').set(Number.NaN);
    h.param('a-0-1-2').set(11);
    h.mode.onKey({ key: 'x' } as KeyboardEvent);
    expect(h.mode.sim.matrix()).toEqual(A);
    expect(h.toasts.length).toBe(3);
    expect(h.toasts[0]).toContain('Row 2, column 3');
    expect(h.toasts[2]).toContain('two matrices');
    expect(h.commits).toEqual([]);
  });

  it('a dragged tip lands on tidy numbers, or anywhere with Alt', () => {
    const h = harness();
    h.priv.dragTo({ what: 'basis', j: 1 }, [0.512, 1.234, -0.021], false);
    expect(h.mode.sim.matrix()).toEqual([1, 0.5, 0, 0, 1.25, 0, 0, 0, 1]);
    h.priv.dragTo({ what: 'basis', j: 1 }, [0.512, 1.234, 0], true);
    expect(h.mode.sim.matrix()[1]).toBe(0.512);
  });

  it('dragging an image moves the original to where the map sends it there', () => {
    const h = harness();
    h.mode.sim.setFactor(0, [2, 0, 0, 0, 0.5, 0, 0, 0, 1]);
    h.mode.sim.objects = [{ kind: 'cube', id: 'c', center: [0, 0, 0], size: 1 }];
    h.priv.dragTo({ what: 'object', id: 'c', back: [0.5, 0, 0, 0, 2, 0, 0, 0, 1] }, [3, 1, 0], false);
    expect(h.mode.sim.objects[0]).toMatchObject({ center: [1.5, 2, 0] });
  });
});

describe('objects', () => {
  it('place, duplicate, delete; ids never clash with those of a loaded scene', () => {
    const h = harness();
    h.priv.view = inert({ planePoint: () => new THREE.Vector3(1.02, 0, -9) });
    h.mode.place('cube', 0, 0);
    const placed = h.mode.sim.objects.at(-1)!;
    expect(placed).toMatchObject({ kind: 'cube', center: [1, 0, -3.95] });
    const n = Number(placed.id.split('-')[1]);
    h.mode.sim.objects.push({ kind: 'cube', id: `cube-${n + 1}`, center: [0, 0, 0], size: 1 });
    h.mode.edit('duplicate');
    expect(new Set(h.mode.sim.objects.map((o) => o.id)).size).toBe(h.mode.sim.objects.length);
    h.mode.edit('delete');
    expect(h.commits).toEqual(['Add cube', 'Duplicate cube', 'Delete cube']);
  });
});

describe('texts and settings', () => {
  it('every preset and challenge has its texts, and every formula term its note', () => {
    for (const id of PRESET_ORDER) expect(PRESET_TEXT[id]?.description, id).toBeTruthy();
    for (const id of CHALLENGE_ORDER) expect(CHALLENGE_TEXT[id]?.hint, id).toBeTruthy();
    const h = harness();
    for (const id of ['noncommuting', 'spiral']) {
      h.mode.loadPreset(id);
      for (const f of h.mode.formulas()) for (const m of f.tex().matchAll(/term=(\w+)/g)) expect(TERM_NOTES[m[1]!], m[1]).toBeTruthy();
      // every draggable number in the formulas is a parameter of the controls
      for (const f of h.mode.formulas()) for (const m of f.tex().matchAll(/param=([\w-]+)/g)) expect(h.param(m[1]!), m[1]).toBeTruthy();
    }
  });

  it('settings from a save are checked one by one', () => {
    expect(settingsFrom(null)).toEqual(DEFAULT_SETTINGS);
    expect(settingsFrom({ reading: 'flow', path: 'nope', lattice: 3, ghosts: 'yes', held: 99, extra: 1 })).toEqual({ ...DEFAULT_SETTINGS, reading: 'flow', held: 3 });
    const h = harness();
    expect(() => h.mode.deserialize({ v: 1, objects: 'nope' })).toThrow();
  });

  it('small helpers', () => {
    expect(facingAxis(new THREE.Vector3(-0.4, -0.3, -0.8)).toArray()).toEqual([0, 0, 1]);
    expect([0.7, 1, 1.01, 3, 6, 0].map(niceCeil)).toEqual([1, 1, 2, 5, 10, 1]);
    expect(texNum(-0.001 * 1e-13)).toBe('\\phantom{-}0.00');
    expect(texNum(-1.5)).toBe('-1.50');
    expect(detailFor({ preset: 'low', dprCap: 1, renderScale: 1, simScale: 0.5, bloom: false })).toEqual({ drawFraction: 0.5 });
    expect(detailFor({ preset: 'ultra', dprCap: 2, renderScale: 1, simScale: 2, bloom: true })).toEqual({ drawFraction: 1 });
  });
});
