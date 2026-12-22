import { expect, test } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, watchConsole } from './helpers';

test('no GPU leak over 12 switches between home and Quantum, with launching, painting, measuring and presets', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  await open(page);
  // a fixed preset: see the Vectors leak test in smoke.spec.ts
  await fw(page, (f) => f.quality('high'));
  const cycle = async (): Promise<void> => {
    await enterMode(page, 'quantum');
    await fw(page, (f) => f.preset('slits'));
    await page.keyboard.press('2');
    await page.mouse.move(760, 470);
    await page.mouse.down();
    await page.mouse.move(850, 450, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.press('3');
    await page.mouse.move(900, 420);
    await page.mouse.down();
    await page.mouse.move(910, 500, { steps: 3 });
    await page.mouse.up();
    await stepBy(page, 120);
    await page.keyboard.press('n');
    await page.keyboard.press('x');
    await page.waitForTimeout(150);
    await fw(page, (f) => f.preset('corral'));
    await stepBy(page, 60);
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
