/**
 * Runs the Vectors mode controller (`VectorsMode`) in Node without WebGPU, a DOM or a worker, so its
 * logic (time stepping, judging, editing, persistence) can be unit-tested. The Three.js view (with the
 * GPU beam, the flow tracers and the slice overlay) and the orbit controls are replaced by inert
 * stand-ins; the field worker is replaced by a queue that the test answers with the worker's own
 * computation (`computeField`). The camera is real (plain Three.js maths).
 */
import { VectorsMode, detailFor } from '../../src/modes/vectors/vectorsMode';
import { computeField, type FieldRequest, type FieldResponse } from '../../src/modes/vectors/sim/fieldCompute';
import { signal } from '../../src/ui/signals';
import type { VObject } from '../../src/modes/vectors/sim/model';

/** Stand-in for any Three.js or GPU object: every property is another stand-in, every call returns undefined. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function inert(overrides: Record<string, unknown> = {}): any {
  return new Proxy(function () {}, {
    get: (_t, key) => (typeof key === 'string' && key in overrides ? overrides[key] : key === 'then' ? undefined : inert()),
    set: () => true,
    apply: () => undefined,
  });
}

/** Scene state as `serialize()` returns it. */
export interface SceneState {
  v: number;
  objects: VObject[];
  view: Record<string, unknown>;
  constants: { eps0: number; c: number };
  challenge: string | null;
  palette: string[] | null;
}

export interface Harness {
  mode: VectorsMode;
  /** The controller's private members, for checks the public interface cannot express. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  priv: any;
  /** Requests posted to the field worker and not yet answered, oldest first. */
  pending: FieldRequest[];
  commits: string[];
  toasts: string[];
  /** One rendered frame (sends a field request if the scene changed and none is in flight). */
  frame(): void;
  /** Answer the oldest pending request as the worker would; returns the response. */
  answer(): FieldResponse;
  /** frame() + answer() until no request is pending: the field results match the scene. */
  settle(): void;
  /** A deep copy of the scene state, safe to edit and deserialize. */
  state(): SceneState;
  steps(n: number, dir?: 1 | -1): void;
  passed(): string[];
  progress(): string;
}

export function harness(): Harness {
  const mode = new VectorsMode();
  // The scene state lives in `mode.sim` (VectorsSim), the screen side in the mode. A member the sim
  // has is read and written there, any other on the mode, so tests reach both through one name.
  const owner = (key: PropertyKey): object => (key in mode.sim ? mode.sim : mode);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const priv: any = new Proxy(mode, {
    get: (_m, key) => {
      const t = owner(key);
      const v = Reflect.get(t, key);
      return typeof v === 'function' ? v.bind(t) : v;
    },
    set: (_m, key, value) => Reflect.set(owner(key), key, value),
  });
  const pending: FieldRequest[] = [];
  const commits: string[] = [];
  const toasts: string[] = [];
  priv.ctx = {
    renderer: inert(),
    canvas: inert(),
    post: inert(),
    resources: inert(),
    overlay: inert(),
    quality: signal({ preset: 'high', dprCap: 1.5, renderScale: 1, simScale: 1, bloom: true }),
    commit: (label: string) => commits.push(label),
    toast: (message: string) => toasts.push(message),
    did: () => undefined,
    uiBusy: () => false,
  };
  priv.detail = detailFor(priv.ctx.quality.peek());
  // the view owns the GPU beam, the flow tracers, the slice overlay and the trap sphere
  priv.view = inert({ slice: inert({ legend: null }) });
  priv.orbit = inert();
  // postMessage copies the request (structured clone), so later edits of the scene cannot reach it
  priv.worker = { postMessage: (req: FieldRequest) => pending.push(structuredClone(req)), terminate: () => undefined };
  mode.loadPreset('empty');
  const dt = mode.time().dt;
  const h: Harness = {
    mode,
    priv,
    pending,
    commits,
    toasts,
    frame: () => mode.render(1),
    answer: () => {
      const req = pending.shift();
      if (!req) throw new Error('no field request pending');
      const res = computeField(req);
      priv.onField(res);
      return res;
    },
    settle: () => {
      for (let i = 0; i < 10; i++) {
        h.frame();
        if (!pending.length) return;
        while (pending.length) h.answer();
      }
      throw new Error('field requests did not settle');
    },
    state: () => structuredClone(mode.serialize()) as SceneState,
    steps: (n, dir = 1) => {
      for (let i = 0; i < n; i++) mode.step(dir * dt);
    },
    passed: () => [...mode.challengeStatus().passed],
    progress: () => mode.challengeStatus().progress,
  };
  return h;
}
