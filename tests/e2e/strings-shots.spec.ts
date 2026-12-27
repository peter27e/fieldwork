import { test, type Page } from '@playwright/test';
import { CIRCLE_CHALLENGE_ORDER, CIRCLE_PRESET_ORDER } from '../../src/modes/strings/sim/circleModel';
import { MOTION_CHALLENGE_ORDER, MOTION_PRESET_ORDER } from '../../src/modes/strings/sim/motionModel';
import { SHAPE_PRESET_ORDER } from '../../src/modes/strings/sim/shapeModel';
import { VIBRATION_CHALLENGE_ORDER, VIBRATION_PRESET_ORDER } from '../../src/modes/strings/sim/vibrationModel';
import { fw, open, stepBy, waitState, type FW } from './helpers';
import { call } from './tensors-helpers';

/** Screenshots of Strings into `shots/s-*.png`, to be looked at. Exact steps. */
test('screenshots of Strings: motion', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '#/strings/motion');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('high'));
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.mouse.move(10, 890);
  const shot = async (name: string): Promise<void> => {
    await settle(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `shots/s-motion-${name}.png` });
  };
  // steps until the preset shows what it is about
  const steps: Record<string, number> = { circles: 420, ring: 200, rod: 300, openRod: 300, square: 250, smooth: 400, whip: 500, flying: 400 };
  for (const id of MOTION_PRESET_ORDER) {
    await call(page, 'preset', id);
    await stepBy(page, steps[id] ?? 300);
    await shot(id);
    await page.keyboard.press('u');
    await shot(`${id}-up`);
    await page.keyboard.press('u');
  }
  // the cusps of the first preset, which come with the start
  await call(page, 'preset', 'circles');
  await stepBy(page, 4);
  await shot('cusps');
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of MOTION_CHALLENGE_ORDER) {
    await call(page, 'challenge', id);
    await stepBy(page, 60);
    await shot(`challenge-${id}`);
  }
  await fw(page, (f) => f.ui.info(true));
  await shot('info');
  await fw(page, (f) => f.ui.info(false));
  await page.setViewportSize({ width: 1100, height: 700 });
  await shot('small');
});

test('screenshots of Strings: vibrations', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '#/strings/vibrations');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('high'));
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.mouse.move(10, 890);
  const shot = async (name: string): Promise<void> => {
    await settle(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `shots/s-vibrations-${name}.png` });
  };
  for (const id of VIBRATION_PRESET_ORDER) {
    await call(page, 'preset', id);
    await stepBy(page, 360);
    await shot(id);
    await page.keyboard.press('u');
    await shot(`${id}-hidden`);
    await page.keyboard.press('u');
  }
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of VIBRATION_CHALLENGE_ORDER) {
    await call(page, 'challenge', id);
    await shot(`challenge-${id}`);
  }
  await call(page, 'preset', 'propeller');
  await fw(page, (f) => f.ui.info(true));
  await shot('info');
  await fw(page, (f) => f.ui.info(false));
  await page.setViewportSize({ width: 1100, height: 700 });
  await shot('small');
});

test('screenshots of Strings: hidden circle', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '#/strings/circle');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('high'));
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.mouse.move(10, 890);
  const shot = async (name: string): Promise<void> => {
    await settle(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `shots/s-circle-${name}.png` });
  };
  for (const id of CIRCLE_PRESET_ORDER) {
    await call(page, 'preset', id);
    await stepBy(page, 300);
    await shot(id);
  }
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of CIRCLE_CHALLENGE_ORDER) {
    await call(page, 'challenge', id);
    await shot(`challenge-${id}`);
  }
  await call(page, 'preset', 'spiral');
  await fw(page, (f) => f.ui.info(true));
  await shot('info');
  await fw(page, (f) => f.ui.info(false));
  await page.setViewportSize({ width: 1100, height: 700 });
  await shot('small');
});

test('screenshots of Strings: hidden shape', async ({ page }) => {
  await open(page, '#/strings/shape');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('high'));
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.mouse.move(10, 890);
  const shot = async (name: string): Promise<void> => {
    await settle(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `shots/s-shape-${name}.png` });
  };
  for (const id of SHAPE_PRESET_ORDER) {
    await call(page, 'preset', id);
    await shot(id);
    await stepBy(page, 900);
    await shot(`${id}-turned`);
  }
  await call(page, 'preset', 'whole');
  await page.locator('.toggle', { hasText: 'Axes' }).click();
  await page.mouse.move(800, 420);
  await shot('axes');
  await fw(page, (f) => f.ui.info(true));
  await shot('info');
  await fw(page, (f) => f.ui.info(false));
  await page.setViewportSize({ width: 1100, height: 700 });
  await shot('small');
});

const settle = (page: Page): Promise<unknown> => page.waitForFunction(() => (window as unknown as { __fieldwork: FW }).__fieldwork.settled());
