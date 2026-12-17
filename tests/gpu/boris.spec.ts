import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { BORIS_CASES } from '../../src/gpu/checkCases';
import { particleEnergy } from '../../src/physics/vectors/boris';
import { boundAfter, cpuPath } from './cpuPath';
import { stepErrors } from './errorModel';

/**
 * GPU relativistic Boris swarm (gpuSwarm.ts, float32) against the float64 CPU stepper (boris.ts), same
 * float32-exact initial states and dt, compared at the checkpoints the harness records.
 *
 * Tolerance at checkpoint n: errorModel.ts' accumulated bound along the CPU path,
 *   |δx(n)| ≤ n·εx + 3·dt·εv·n(n+1)/2,   |δu(n)| ≤ 3·n·εv + n·dt·Ω²·|δx(n)|,
 * with εx, εv the per-step round-off (drift, kick, rotation, field errors; maxima over the path up to n),
 * the factor 3 covering shear in bound orbits. This bound is a worst case with all errors aligned and it
 * already includes the growth by the field gradient Ω² (sensitivity to initial conditions in
 * non-uniform fields), so it is the honest tolerance for long runs; short checkpoints are therefore tight.
 */
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

test('harness raised no console errors or warnings', () => {
  expect(relevantProblems(run)).toEqual([]);
});

for (const c of BORIS_CASES) {
  test.describe(`case ${c.name}`, () => {
    const gpu = () => run.result.boris.find((b) => b.name === c.name)!;
    const N = c.checkpoints[c.checkpoints.length - 1]!;

    test('snapshots are at the recorded checkpoints and every particle stays alive', () => {
      expect(gpu().snapshots.map((s) => s.step)).toEqual([0, ...c.checkpoints]);
      for (const s of gpu().snapshots) expect(s.alive).toEqual(c.particles.map(() => true));
    });

    test('initial state is uploaded exactly', () => {
      const s0 = gpu().snapshots[0]!;
      c.particles.forEach((p, i) => {
        expect(s0.pos[i]).toEqual(p.pos);
        expect(s0.u[i]).toEqual(p.u);
      });
    });

    test('position and proper velocity follow the CPU within the accumulated float32 bound', () => {
      c.particles.forEach((p, i) => {
        const path = cpuPath(p, c.src, c.k, c.dt, N);
        for (const snap of gpu().snapshots) {
          const n = snap.step;
          const ref = path.states[n]!;
          const b = boundAfter(path, p, n, c.dt);
          const dx = Math.hypot(snap.pos[i]![0] - ref.pos[0], snap.pos[i]![1] - ref.pos[1], snap.pos[i]![2] - ref.pos[2]);
          const du = Math.hypot(snap.u[i]![0] - ref.u[0], snap.u[i]![1] - ref.u[1], snap.u[i]![2] - ref.u[2]);
          expect(dx, `|δx| particle ${i} step ${n}`).toBeLessThanOrEqual(b.x);
          expect(du, `|δu| particle ${i} step ${n}`).toBeLessThanOrEqual(b.u);
        }
      });
    });

    test('energy follows the CPU energy of the same state, with error accumulating only per step', () => {
      // Energy (γ − 1)·m·c² + q·φ is conserved by the scheme up to a bounded O(dt²) term that CPU and GPU share,
      // so a perturbation of the state changes it only by the energy injected at the steps where round-off
      // enters, not by the Ω²-amplified trajectory error: per step ≤ |∂E/∂u|·εv + |q|·|E|·εx with
      // |∂E/∂u| = m·|v| (c = 1; the half-kick synchronisation of particleEnergy has Jacobian ≤ 1 + θ ≤ 2 on u)
      // and |q·∇φ| = |q|·(|E| + δE). Summed over n steps with the maxima along the path, factor 2 for the sync:
      //   |δE(n)| ≤ n·(2·m·Vmax·εv + |q|·(Emax + δEmax)·εx).
      c.particles.forEach((p, i) => {
        const path = cpuPath(p, c.src, c.k, c.dt, N);
        for (const snap of gpu().snapshots) {
          const n = snap.step;
          const st = { pos: snap.pos[i]!, u: snap.u[i]!, q: p.q, m: p.m };
          const e = particleEnergy(st, c.src, c.k, c.dt);
          const e0 = particleEnergy(path.states[n]!, c.src, c.k, c.dt);
          const m = path.maxima[n]!;
          const { ex, ev } = stepErrors(m, p.q / p.m, c.dt);
          const tol = n * (2 * p.m * m.V * ev + Math.abs(p.q) * (m.E + m.dE) * ex);
          // float64 energy evaluation: 100·2⁻⁵³ relative to the largest term
          const ref = 100 * 2 ** -53 * (Math.abs(e0) + p.m * m.V * m.V + Math.abs(p.q) * m.E * m.X);
          expect(Math.abs(e - e0), `energy particle ${i} step ${n}`).toBeLessThanOrEqual(tol + ref);
        }
      });
    });
  });
}

// Central force only (one charged ball, no B): L := x × u is conserved exactly by kick-then-drift
// (the kick adds a vector ∥ x, the drift adds a vector ∥ u). The GPU's L therefore deviates from the
// initial L only by accumulated round-off, which does NOT grow with the orbit's sensitivity:
//   |δL(n)| ≤ n·(εx·Umax + Xmax·εv) + float64 slack 100·2⁻⁵³·n·Xmax·Umax.
for (const name of ['kepler', 'inside-ball']) {
  test(`${name}: angular momentum x × u is conserved to accumulated round-off`, () => {
    const c = BORIS_CASES.find((b) => b.name === name)!;
    const N = c.checkpoints[c.checkpoints.length - 1]!;
    const p = c.particles[0]!;
    const path = cpuPath(p, c.src, c.k, c.dt, N);
    const ctr = c.src.charges[0]!.pos;
    const Lof = (pos: number[], u: number[]): number[] => {
      const d = [pos[0]! - ctr[0], pos[1]! - ctr[1], pos[2]! - ctr[2]];
      return [d[1]! * u[2]! - d[2]! * u[1]!, d[2]! * u[0]! - d[0]! * u[2]!, d[0]! * u[1]! - d[1]! * u[0]!];
    };
    const L0 = Lof(p.pos, p.u);
    const gpuSnaps = run.result.boris.find((b) => b.name === name)!.snapshots;
    for (const snap of gpuSnaps) {
      const n = snap.step;
      const L = Lof(snap.pos[0]!, snap.u[0]!);
      const dL = Math.hypot(L[0]! - L0[0]!, L[1]! - L0[1]!, L[2]! - L0[2]!);
      const m = path.maxima[n]!;
      const { ex, ev } = stepErrors(m, p.q / p.m, c.dt);
      const X = m.X + Math.hypot(...ctr); // distance to the centre ≤ |x| + |centre|
      const tol = n * (ex * m.U + X * ev) + 100 * 2 ** -53 * n * X * m.U;
      expect(dL, `|δL| step ${n}`).toBeLessThanOrEqual(tol);
      // Not a tolerance: the bound is informative (≪ |L|), unlike the trajectory bound at long times.
      if (n === N) expect(tol).toBeLessThan(0.1 * Math.hypot(...L0));
    }
  });
}
