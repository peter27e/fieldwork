import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';

/**
 * Leaving a mode disposes its beam and tracers, possibly while a read is still on its way from the GPU.
 * Reads already under way finish with their data; reads made afterwards reject, for the caller to catch.
 * Neither may print anything.
 */
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

test('read after dispose is quiet', () => {
  expect(run.result.readAfterDispose.pending).toEqual(['16 slots', '16 slots']);
  expect(run.result.readAfterDispose.late).toEqual(Array(2).fill('Error: Vec4Buffer.read after dispose'));
  expect(relevantProblems(run)).toEqual([]);
});
