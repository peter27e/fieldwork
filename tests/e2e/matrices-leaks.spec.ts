import { expect, test } from '@playwright/test';
import { enterMode, fw, open, waitState, watchConsole } from './helpers';

test('no GPU leak over 12 switches between home and Matrices, with objects added and presets changed', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  await open(page);
  // a fixed preset: see the Vectors leak test in smoke.spec.ts
  await fw(page, (f) => f.quality('high'));
  const cycle = async (): Promise<void> => {
    await enterMode(page, 'matrices');
    await page.mouse.move(700, 300);
    for (const key of ['1', '2', '3', '4', 'v', 'v']) await page.keyboard.press(key);
    await page.waitForTimeout(250);
    await fw(page, (f) => f.preset('spiral'));
    await page.waitForTimeout(250);
    await fw(page, (f) => f.home());
    await waitState(page, 'home');
    await page.waitForTimeout(150);
  };
  await cycle();
  const base = await fw(page, (f) => f.memory());
  for (let i = 0; i < 12; i++) await cycle();
  const after = await fw(page, (f) => f.memory());
  console.log('GPU memory after 1 cycle', base, 'after 13 cycles', after);
  expect(after).toEqual(base);
  expect(problems).toEqual([]);
});
