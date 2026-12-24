import { expect, test } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, watchConsole } from './helpers';

test('no GPU leak over 10 rounds through home and the three scenes of Tensors, with tools, walking and presets', async ({ page }) => {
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
  const preset = (id: string): Promise<unknown> => fw(page, new Function('f', `f.preset(${JSON.stringify(id)})`) as never);
  const cycle = async (): Promise<void> => {
    await enterMode(page, 'tensors');
    for (const id of ['rubber', 'general', 'pull']) {
      await preset(id);
      await page.keyboard.press('e');
      await stepBy(page, 40);
    }
    await page.getByRole('button', { name: 'Inertia', exact: true }).click();
    for (const id of ['top', 'dumbbell', 'wingnut']) {
      await preset(id);
      await page.keyboard.press('e');
      await stepBy(page, 40);
    }
    await page.locator('.tab-body').getByRole('button', { name: 'Ellipsoid of the same inertia' }).click();
    await page.keyboard.press('a');
    await page.mouse.move(800, 430);
    await page.mouse.click(800, 430);
    await page.keyboard.press('v');
    await stepBy(page, 40);
    await page.getByRole('button', { name: 'Curved surface', exact: true }).click();
    for (const id of ['planet', 'ring', 'sphere', 'hill']) {
      await preset(id);
      await stepBy(page, 60);
    }
    await page.keyboard.press('s');
    await press([1000, 500], [1000, 420]);
    await page.keyboard.press('t');
    await press([700, 450], [800, 420]);
    await page.keyboard.press('c');
    await page.mouse.click(850, 500);
    await stepBy(page, 60);
    await page.locator('.tab-body .group [data-action="stand"]').click();
    await page.keyboard.down('w');
    await page.waitForTimeout(150);
    await page.keyboard.up('w');
    await page.keyboard.press('Escape');
    await preset('saddle');
    await stepBy(page, 30);
    await page.getByRole('button', { name: 'Stress', exact: true }).click(); // the next round starts here again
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
  expect(await page.locator('.flat-view, .scene-label').count(), 'nothing of a scene is left on the home screen').toBe(0);
  expect(problems).toEqual([]);
});
