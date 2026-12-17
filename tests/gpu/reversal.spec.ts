import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { BORIS_CASES, REVERSAL_CASES } from '../../src/gpu/checkCases';
import { cpuPath } from './cpuPath';
import { stepErrors, trajectoryBound } from './errorModel';

/**
 * dt < 0 runs the GPU Boris step backwards (drift, then kick): the exact inverse of a forward step up to
 * round-off. After n steps forward and n steps backward the swarm must be back at its start, up to the
 * round-off accumulated over 2n steps. Tolerance: errorModel.ts' trajectoryBound with 2n steps and the
 * maxima along the CPU path (the backward leg retraces the forward path, so the maxima are those at n).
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

for (const r of REVERSAL_CASES) {
  test(`${r.name}: ${r.steps} steps forward then ${r.steps} back returns to the start`, () => {
    const c = BORIS_CASES.find((b) => b.name === r.name)!;
    const g = run.result.reversal.find((x) => x.name === r.name)!;
    expect(g.end.step).toBe(2 * r.steps);
    c.particles.forEach((p, i) => {
      expect(g.start.pos[i]).toEqual(p.pos);
      expect(g.end.alive[i]).toBe(true);
      const m = cpuPath(p, c.src, c.k, c.dt, r.steps).maxima[r.steps]!;
      const { ex, ev } = stepErrors(m, p.q / p.m, c.dt);
      const b = trajectoryBound(ex, ev, 2 * r.steps, c.dt, m.omega2);
      const dx = Math.hypot(...g.end.pos[i]!.map((v, k) => v - p.pos[k]!) as [number, number, number]);
      const du = Math.hypot(...g.end.u[i]!.map((v, k) => v - p.u[k]!) as [number, number, number]);
      expect(dx, `|δx| particle ${i}`).toBeLessThanOrEqual(b.x);
      expect(du, `|δu| particle ${i}`).toBeLessThanOrEqual(b.u);
    });
  });
}
