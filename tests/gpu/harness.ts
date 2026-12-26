import type { Page } from '@playwright/test';
import type { GpuCheckResult } from '../../src/gpu/checkCases';

export interface HarnessRun {
  result: GpuCheckResult;
  /** Console errors and warnings (WebGPU validation messages included) raised while the checks ran. */
  problems: string[];
}

/**
 * Loads gpu-check.html and waits for window.__gpuCheck. The harness is deterministic, so a spec
 * file loads it once (beforeAll) and its tests read the same run. `part` 'wave', 'light', 'warp', 'lens' or 'veil' runs those checks alone, '' all others.
 */
export async function loadHarness(page: Page, part: '' | 'wave' | 'light' | 'warp' | 'lens' | 'veil' = ''): Promise<HarnessRun> {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto(`/gpu-check.html${part && `?part=${part}`}`);
  await page.waitForFunction(() => window.__gpuCheck?.ready === true, undefined, { timeout: 110_000, polling: 250 });
  // GPU-process messages arrive asynchronously; give late ones time to land before judging.
  await page.waitForTimeout(500);
  const result = (await page.evaluate(() => window.__gpuCheck)) as GpuCheckResult;
  if (result.error) throw new Error(`GPU harness failed: ${result.error}`);
  return { result, problems: [...problems] };
}

/** Console errors and warnings that count as failures: all of them. */
export function relevantProblems(run: HarnessRun): string[] {
  return run.problems;
}
