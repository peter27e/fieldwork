import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';

/** Three create / run / dispose cycles of swarm, tracers and sampler (incl. a quality reallocation). */
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

test('harness raised no console errors or warnings', () => {
  expect(relevantProblems(run)).toEqual([]);
});

test('geometries and textures return to their baseline after dispose', () => {
  const { before, after, cycles } = run.result.leaks;
  expect(cycles).toBeGreaterThanOrEqual(3);
  expect(after.geometries).toBe(before.geometries);
  expect(after.textures).toBe(before.textures);
});

test('no vertex, storage or uniform buffer stays behind after dispose', () => {
  const { before, after } = run.result.leaks;
  expect(after.buffers).toBe(before.buffers);
});

test('no shader programs stay alive after dispose', () => {
  // The harness's own target and LUT are allocated before the baseline and use no program; every material
  // of the cycles (swarm, tracers, sampler) is disposed, so three cycles must leave the program count unchanged.
  const { before, after } = run.result.leaks;
  expect(after.programs).toBe(before.programs);
});
