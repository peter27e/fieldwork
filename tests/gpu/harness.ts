import type { Page } from '@playwright/test';
import type { GpuCheckResult } from '../../src/gpu/checkCases';

export interface HarnessRun {
  result: GpuCheckResult;
  /** Console errors and warnings (WebGL driver messages included) raised while the checks ran. */
  problems: string[];
}

/**
 * Loads gpu-check.html and waits for window.__gpuCheck. The harness is deterministic, so a spec
 * file loads it once (beforeAll) and its tests read the same run.
 */
export async function loadHarness(page: Page): Promise<HarnessRun> {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto('/gpu-check.html');
  await page.waitForFunction(() => window.__gpuCheck?.ready === true, undefined, { timeout: 110_000, polling: 250 });
  // GPU-process messages arrive asynchronously; give late ones time to land before judging.
  await page.waitForTimeout(500);
  const result = (await page.evaluate(() => window.__gpuCheck)) as GpuCheckResult;
  if (result.error) throw new Error(`GPU harness failed: ${result.error}`);
  return { result, problems: [...problems] };
}

/**
 * Console errors/warnings that count as failures. Exactly one message is ignored: headless Chromium
 * (SwiftShader via ANGLE) logs "GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall
 * due to ReadPixels" up to four times even on a blank page that only clears a WebGL2 canvas; it comes from
 * the headless compositor reading the canvas back, not from FIELDWORK code. Nothing else is filtered.
 */
export function relevantProblems(run: HarnessRun): string[] {
  return run.problems.filter((p) => !p.includes('GPU stall due to ReadPixels'));
}
