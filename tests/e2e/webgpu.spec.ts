import { test, expect } from '@playwright/test';
import { enterVectors, fw, open, watchConsole } from './helpers';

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

/** An adapter is no promise: the browser may still refuse the device. Three.js would then fall back to WebGL2. */
test('a refused device gives the same message', async ({ page }) => {
  const uncaught: string[] = [];
  page.on('pageerror', (e) => uncaught.push(e.message));
  await page.addInitScript(() => {
    GPUAdapter.prototype.requestDevice = () => Promise.reject(new Error('refused by the test'));
  });
  await page.goto('/');
  await expect(page.getByText('FIELDWORK needs WebGPU')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(uncaught).toEqual([]);
});

/** A driver reset (or waking up from sleep) takes everything on the GPU with it: say so instead of freezing. */
test('device loss shows the reload message', async ({ page }) => {
  const uncaught: string[] = [];
  page.on('pageerror', (e) => uncaught.push(e.message));
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.loseDevice());
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('The GPU was reset', { timeout: 5000 });
  await page.waitForTimeout(500); // work that was under way when the device went must fail quietly
  expect(uncaught).toEqual([]);
  await dialog.getByRole('button', { name: 'Reload' }).click();
  await page.waitForFunction(() => (window as unknown as { __fieldwork?: { state(): string } }).__fieldwork?.state() === 'mode');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

for (const dpr of [1, 2]) {
  test.describe(`pixel ratio ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });
    test('resize keeps the canvas size', async ({ page }) => {
      const problems = watchConsole(page);
      await open(page);
      await fw(page, (f) => f.quality('high')); // render scale 1, pixel ratio capped at 1.5 (quality.ts)
      await enterVectors(page);
      for (const [width, height] of [[1600, 900], [900, 700], [1600, 900]] as const) {
        await page.setViewportSize({ width, height });
        const ratio = Math.min(dpr, 1.5);
        await expect
          .poll(() => page.evaluate(() => { const c = document.querySelector('canvas')!; return [c.width, c.height, c.clientWidth, c.clientHeight]; }))
          .toEqual([width * ratio, height * ratio, width, height]);
        await page.waitForTimeout(300); // a few frames at this size
      }
      expect(problems).toEqual([]);
    });
  });
}

/**
 * A getter named 0, 1, 2 … on an object that others inherit from makes WebKit (Safari) keep every array of the page on a slow path from then on: `map` takes
 * 7 times as long, `splice` at the front 36 times. three.js gives such getters to its shader nodes; `vite.config.ts` takes them out.
 */
test('no numbered getters, which would slow down every array in Safari', async ({ page }) => {
  await page.addInitScript(() => {
    const found: string[] = ((window as unknown as { __numbered: string[] }).__numbered = []);
    const note = (key: PropertyKey, d: PropertyDescriptor): void => {
      if ((d.get || d.set) && /^\d+$/.test(String(key))) found.push(String(key));
    };
    const { defineProperty, defineProperties } = Object;
    Object.defineProperty = <T>(o: T, key: PropertyKey, d: PropertyDescriptor & ThisType<unknown>): T => (note(key, d), defineProperty(o, key, d));
    Object.defineProperties = <T>(o: T, all: PropertyDescriptorMap & ThisType<unknown>): T => {
      for (const key of Object.keys(all)) note(key, all[key]!);
      return defineProperties(o, all);
    };
  });
  await open(page);
  expect(await page.evaluate(() => (window as unknown as { __numbered: string[] }).__numbered)).toEqual([]);
});
