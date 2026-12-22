import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { fromFile, toFile } from '../../src/app/sceneFile';
import { MatricesMode } from '../../src/modes/matrices/matricesMode';
import type { Mode } from '../../src/modes/mode';
import { signal } from '../../src/ui/signals';
import { harness, inert } from './vectorsHarness';

/** Modes hand out everything a save needs (`capture`) and continue from it, through a real file. */
const DAMAGED = 'The running state in this save could not be read; it starts from the beginning';

/** The parts of OrbitControls the modes use for the camera. */
const orbitOf = (camera: THREE.PerspectiveCamera, resets: string[] = []) => ({
  object: camera, target: new THREE.Vector3(), minDistance: 4, update: () => true, reset: () => resets.push('camera'),
});

function vectors() {
  const h = harness();
  const resets: string[] = [];
  const beams: unknown[] = [];
  const beam = { side: 8, time: 3, pos: new Float32Array(256), vel: new Float32Array(256) };
  h.priv.orbit = orbitOf(h.priv.camera, resets);
  h.priv.view = inert({
    slice: inert({ legend: null }),
    captureBeam: () => Promise.resolve(beam),
    restoreBeam: (b: { side?: number }) => (beams.push(b), b.side === 8),
  });
  return { mode: h.mode, toasts: h.toasts, steps: h.steps, resets, beams, beam };
}

function matrices() {
  const mode = new MatricesMode();
  const toasts: string[] = [];
  const resets: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const priv = mode as any;
  priv.ctx = {
    renderer: inert(), canvas: inert(), post: inert(), resources: inert(), overlay: inert(),
    quality: signal({ preset: 'high', dprCap: 1.5, renderScale: 1, simScale: 1, bloom: true }),
    commit: () => undefined, toast: (m: string) => toasts.push(m), did: () => undefined, uiBusy: () => false,
  };
  priv.view = inert();
  priv.orbit = orbitOf(priv.camera, resets);
  mode.loadPreset('shear');
  return { mode, toasts, resets, steps: (n: number, dir: 1 | -1 = 1) => { for (let i = 0; i < n; i++) mode.step(dir * mode.time().dt); } };
}

const throughFile = async (m: Mode): Promise<{ run: Record<string, unknown> }> =>
  fromFile(toFile({ app: 'fieldwork', version: 2, mode: m.id, scene: 'sandbox', state: await m.capture() })).state as { run: Record<string, unknown> };

describe('Vectors: capture and continue', () => {
  it('particles, clock, beam and camera are back', async () => {
    const a = vectors();
    a.mode.loadPreset('trap');
    a.steps(1234);
    a.mode.setCamera([3, 4, 12], [1, 0, 0]);
    const saved = await throughFile(a.mode);
    const b = vectors();
    b.mode.deserialize(saved);
    expect(b.mode.simTime()).toBe(a.mode.simTime());
    expect(await b.mode.capture()).toEqual(await a.mode.capture());
    expect(b.beams).toEqual([a.beam]);
    a.steps(500);
    b.steps(500);
    expect(await b.mode.capture()).toEqual(await a.mode.capture());
    expect(b.toasts).toEqual([]);
  });

  it('the capture belongs to the moment of the call', async () => {
    const a = vectors();
    a.mode.loadPreset('trap');
    a.steps(100);
    const pending = a.mode.capture();
    const t = a.mode.simTime();
    a.steps(100);
    a.mode.sim.objects.length = 0;
    const saved = (await pending) as { objects: unknown[]; run: { stepIndex: number } };
    expect(saved.run.stepIndex * a.mode.time().dt).toBe(t);
    expect(saved.objects.length).toBeGreaterThan(0);
  });

  it('a damaged running state costs only the running state, and says so', async () => {
    const a = vectors();
    a.mode.loadPreset('trap');
    a.steps(300);
    const saved = await throughFile(a.mode);
    for (const run of [{ ...saved.run, stepIndex: 'x' }, null, 5, { ...saved.run, beam: { side: 9 } }]) {
      const b = vectors();
      b.mode.deserialize({ ...saved, run });
      expect(b.mode.sim.objects).toEqual(a.mode.sim.objects);
      expect(b.mode.simTime()).toBe(0);
      expect(b.toasts).toEqual([DAMAGED]);
    }
  });

  it('a setup without a running state (undo, a link, an old file) starts at 0 and leaves the camera alone', () => {
    const a = vectors();
    a.mode.loadPreset('trap');
    a.steps(300);
    a.mode.setCamera([3, 4, 12], [1, 0, 0]);
    a.mode.deserialize(structuredClone(a.mode.serialize()));
    expect(a.mode.simTime()).toBe(0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((a.mode as any).camera.position.toArray()).toEqual([3, 4, 12]);
    expect(a.toasts).toEqual([]);
  });

  it('nonsense for a camera is ignored', async () => {
    const a = vectors();
    a.mode.setCamera([3, 4, 12], [1, 0, 0]);
    const saved = await throughFile(a.mode);
    for (const camera of [null, 7, { position: [1, 2], target: [0, 0, 0] }, { position: [NaN, 0, 0], target: [0, 0, 0] }]) a.mode.deserialize({ ...saved, camera });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((a.mode as any).camera.position.toArray()).toEqual([3, 4, 12]);
  });

  it('start fresh: the opening scene and the opening camera', () => {
    const a = vectors();
    a.mode.loadPreset('trap');
    a.mode.startFresh();
    const b = vectors();
    b.mode.loadPreset(b.mode.presets()[0]!.id);
    const kinds = (m: typeof a): string[] => m.mode.sim.objects.map((o) => o.kind);
    expect(kinds(a)).toEqual(kinds(b));
    expect(a.resets).toEqual(['camera']);
  });
});

describe('Matrices: capture and continue', () => {
  it('the flow goes on', async () => {
    const a = matrices();
    a.mode.loadPreset('spiral');
    a.steps(250);
    a.mode.setCamera([3, 4, 12], [1, 0, 0]);
    const b = matrices();
    b.mode.deserialize(await throughFile(a.mode));
    expect(b.mode.simTime()).toBeGreaterThan(0);
    expect(await b.mode.capture()).toEqual(await a.mode.capture());
    a.steps(100);
    b.steps(100);
    expect(await b.mode.capture()).toEqual(await a.mode.capture());
    expect(b.toasts).toEqual([]);
  });

  it('a map that is being played goes on from the same stage', async () => {
    const a = matrices();
    a.steps(70);
    const b = matrices();
    b.mode.deserialize(await throughFile(a.mode));
    const stage = (m: typeof a): string => m.mode.time().formatTime(0);
    expect(stage(b)).toBe(stage(a));
    a.steps(20);
    b.steps(20);
    expect(stage(b)).toBe(stage(a));
    expect(stage(b)).not.toMatch(/^3\.00/);
  });

  it('a damaged running state costs only the running state, and says so', async () => {
    const a = matrices();
    a.mode.loadPreset('spiral');
    a.steps(100);
    const saved = await throughFile(a.mode);
    for (const run of [{ ...saved.run, positions: new Float64Array(6) }, null, { ...saved.run, stage: 99 }, { ...saved.run, edited: 5 }]) {
      const b = matrices();
      b.mode.deserialize({ ...saved, run });
      expect(b.mode.sim.factors).toEqual(a.mode.sim.factors);
      expect(b.mode.simTime()).toBe(0);
      expect(b.toasts).toEqual([DAMAGED]);
    }
  });

  it('start fresh: the opening scene and the opening camera', () => {
    const a = matrices();
    a.mode.loadPreset('spiral');
    a.mode.startFresh();
    expect(a.mode.serialize()).toEqual(matrices().mode.serialize());
    expect(a.resets).toEqual(['camera']);
  });
});
