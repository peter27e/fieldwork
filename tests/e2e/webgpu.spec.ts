import { test, expect } from '@playwright/test';
import { watchConsole } from './helpers';

/**
 * FIELDWORK needs WebGPU (no WebGL2 fallback). A browser without it must get a readable message
 * instead of the app: no blank page, no canvas left behind, nothing in the console.
 */
test('webgpu-missing message', async ({ page }) => {
  const problems = watchConsole(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: undefined });
  });
  await page.goto('/');
  await expect(page.getByText('FIELDWORK needs WebGPU')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(problems).toEqual([]);
});
