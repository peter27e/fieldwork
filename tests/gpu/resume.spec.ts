import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';

/**
 * A save holds the beam: a swarm restored from a capture continues exactly like the one it was taken from. No
 * tolerance: both run the same kernel on the same float32 numbers on the same GPU.
 */
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

test('a restored beam continues exactly, births included', () => {
  const r = run.result.resume;
  expect(r.alive, 'the beam has particles to compare').toBeGreaterThan(100);
  expect(r.born, 'particles were born after the capture').toBeGreaterThan(10);
  expect(r.time[1]).toBe(r.time[0]);
  expect(r.differing).toBe(0);
});

test('a beam saved at another quality keeps its slots until the quality changes', () => {
  const r = run.result.resume;
  expect(r.sides).toEqual({ before: 32, restored: 24, sameQuality: 24, otherQuality: 45 }); // 45 = round(32·√2)
});

test('a damaged beam is refused', () => {
  expect(run.result.resume.accepted).toEqual([false, false, false, false, false]);
  expect(relevantProblems(run)).toEqual([]);
});
