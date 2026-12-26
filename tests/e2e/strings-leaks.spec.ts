import { expect, test } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, watchConsole } from './helpers';
import { call, cursor, frames, run, settled } from './tensors-helpers';

test('no GPU leak over 10 rounds through home and the moving string, with knocks, drawing, time up and presets', async ({ page }) => {
  test.setTimeout(180_000);
  const problems = watchConsole(page);
  await open(page);
  // a fixed preset: see the Vectors leak test in smoke.spec.ts
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'strings');
  const b = (await page.locator('.ball-area').boundingBox())!;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  const knocks = async (): Promise<number> => (await run<{ knocks: unknown[] } | undefined>(page))?.knocks.length ?? 0;
  const cycle = async (): Promise<void> => {
    await enterMode(page, 'strings');
    for (const id of ['openRod', 'square', 'circles']) {
      await call(page, 'preset', id);
      await stepBy(page, 60);
      await page.keyboard.press('u');
      await stepBy(page, 60);
      await page.keyboard.press('u');
    }
    // a drawn wave
    await page.mouse.move(c.x + 70, c.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(c.x + 70 * Math.cos((i * Math.PI) / 6), c.y + 60 * Math.sin((i * Math.PI) / 6));
    await page.mouse.up();
    // a knock: the ring at rest is where it always is
    await call(page, 'preset', 'ring');
    await stepBy(page, 100);
    await settled(page);
    for (let y = 140; y < 800 && (await knocks()) === 0; y += 6) {
      await page.mouse.move(912, y);
      await frames(page);
      if ((await cursor(page)) !== 'grab') continue;
      await page.mouse.down();
      await page.mouse.move(912, y - 70, { steps: 3 });
      await page.mouse.up();
      await frames(page);
    }
    expect(await knocks()).toBe(1);
    await stepBy(page, 200);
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
  expect(await page.locator('.ball-view, .scene-label').count(), 'nothing of the scene is left on the home screen').toBe(0);
  await expect(page.locator('.mode-note')).toBeHidden();
  expect(problems).toEqual([]);
});
