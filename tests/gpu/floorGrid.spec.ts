import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';

/**
 * The floor grid belongs to the region: moved by 40 cm and drawn at half scale (GRID_CASE), with the
 * camera moved the same way, it must look exactly as at the sandbox placement. Found by the
 * vision-alignment review: the grid was shaded from world coordinates, so any other region lost it.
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

test('the floor grid looks the same in a moved and scaled region', () => {
  const { size, identity, moved } = run.result.grid;
  const n = size * size;
  // precondition: the sandbox picture shows a grid (alpha above 4/255 on a fair part of the image)
  let shown = 0;
  for (let i = 0; i < n; i++) if (identity[4 * i + 3] > 4) shown++;
  expect(shown / n).toBeGreaterThan(0.2);
  let worst = 0;
  for (let i = 0; i < 4 * n; i++) worst = Math.max(worst, Math.abs(identity[i] - moved[i]));
  expect(worst).toBeLessThanOrEqual(TOLERANCE);
});

/**
 * One step of the 8-bit output. Shaded from the plane's own coordinates, both renders feed the fragment
 * shader the same local point; they differ only by float32 rounding of the uploaded model-view matrix
 * (relative 6e-8, so about 1e-6 cm on this 24 cm plane), while one pixel spans about 0.3 cm here: the
 * alpha moves by about 1e-6 of a line's edge ramp, far below half a step. Measured: 0.
 */
const TOLERANCE = 1;
