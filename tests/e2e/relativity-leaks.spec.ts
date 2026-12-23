import { expect, test } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, watchConsole } from './helpers';

test('no GPU leak over 10 rounds through home and the three scenes of Relativity, with throwing, placing, views and presets', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  await open(page);
  // a fixed preset: see the Vectors leak test in smoke.spec.ts
  await fw(page, (f) => f.quality('high'));
  const press = async (from: [number, number], to: [number, number]): Promise<void> => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 3 });
    await page.mouse.up();
  };
  const cycle = async (): Promise<void> => {
    await enterMode(page, 'relativity');
    for (const id of ['warp', 'gallery', 'flashes']) {
      await fw(page, new Function('f', `f.preset(${JSON.stringify(id)})`) as never);
      await page.keyboard.press('v');
      await page.keyboard.press('n');
      await stepBy(page, 60);
    }
    await page.getByRole('button', { name: 'Black hole' }).click();
    await fw(page, (f) => f.preset('clocks'));
    await stepBy(page, 60);
    await page.keyboard.press('t');
    await press([520, 600], [600, 520]);
    await stepBy(page, 60);
    await page.keyboard.press('v');
    await stepBy(page, 10);
    await fw(page, (f) => f.preset('light'));
    await stepBy(page, 60);
    await page.getByRole('button', { name: 'Many masses' }).click();
    await fw(page, (f) => f.preset('crowd'));
    await page.keyboard.press('s');
    await press([560, 640], [660, 660]);
    await page.keyboard.press('l');
    await stepBy(page, 120);
    await fw(page, (f) => f.preset('clocks'));
    await stepBy(page, 30);
    await page.getByRole('button', { name: 'Near light speed' }).click(); // the next round starts here again
    await page.waitForTimeout(100);
    await fw(page, (f) => f.home());
    await waitState(page, 'home');
    await page.waitForTimeout(150);
  };
  await cycle();
  const base = await fw(page, (f) => f.memory());
  for (let i = 0; i < 10; i++) await cycle();
  const after = await fw(page, (f) => f.memory());
  console.log('GPU memory after 1 cycle', base, 'after 11 cycles', after);
  expect(after).toEqual(base);
  expect(problems).toEqual([]);
});
