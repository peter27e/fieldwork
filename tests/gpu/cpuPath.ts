import type { Vec3 } from '../../src/physics/core/vec3';
import { electricField, magneticField } from '../../src/physics/vectors/fields';
import { borisStep, gammaFromU } from '../../src/physics/vectors/boris';
import type { Constants, FieldSources, ParticleState } from '../../src/physics/vectors/types';
import { fieldErrorBound, stepErrors, trajectoryBound, type PathMaxima } from './errorModel';

export interface PathRecord {
  /** State after step n, n = 0 … N (index 0 = initial state). */
  states: ParticleState[];
  /** Running maxima over steps 0 … n (index n), as errorModel.ts's PathMaxima asks. */
  maxima: PathMaxima[];
}

/** Float64 CPU reference trajectory with the running maxima that the round-off bounds depend on. */
export function cpuPath(p0: ParticleState, src: FieldSources, k: Constants, dt: number, steps: number): PathRecord {
  const s: ParticleState = { pos: [...p0.pos], u: [...p0.u], q: p0.q, m: p0.m };
  const qm = Math.abs(s.q / s.m);
  const run: PathMaxima = { X: 0, U: 0, V: 0, E: 0, theta: 0, dE: 0, dB: 0, omega2: 0 };
  const states: ParticleState[] = [];
  const maxima: PathMaxima[] = [];
  const record = (): void => {
    const x = s.pos;
    const g = gammaFromU(s.u, k.c);
    const un = Math.hypot(...s.u);
    const V = un / g;
    const E = Math.hypot(...electricField(src, k, x));
    const B = Math.hypot(...magneticField(src, k, x));
    const fb = fieldErrorBound(src, k, x);
    run.X = Math.max(run.X, Math.hypot(...x));
    run.U = Math.max(run.U, un);
    run.V = Math.max(run.V, V);
    run.E = Math.max(run.E, E);
    run.theta = Math.max(run.theta, (qm * Math.abs(dt) * B) / g);
    run.dE = Math.max(run.dE, fb.E);
    run.dB = Math.max(run.dB, fb.B);
    run.omega2 = Math.max(run.omega2, qm * (fb.gradE + V * fb.gradB));
    states.push({ pos: [...x] as Vec3, u: [...s.u] as Vec3, q: s.q, m: s.m });
    maxima.push({ ...run });
  };
  record();
  for (let n = 1; n <= steps; n++) {
    borisStep(s, src, k, dt);
    record();
  }
  return { states, maxima };
}

/** Bound on |x_gpu − x_cpu| and |u_gpu − u_cpu| after n steps (errorModel.ts, accumulated over the path). */
export function boundAfter(path: PathRecord, p: ParticleState, n: number, dt: number): { x: number; u: number } {
  const m = path.maxima[n]!;
  const { ex, ev } = stepErrors(m, p.q / p.m, dt);
  return trajectoryBound(ex, ev, n, dt, m.omega2);
}
