import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, type FW } from './helpers';

const shot = async (page: Page, name: string): Promise<void> => {
  await page.waitForFunction(() => (window as unknown as { __fieldwork: FW }).__fieldwork.settled());
  await page.waitForTimeout(1200); // the brightness scale follows the wave (time constant 0.25 s)
  await page.screenshot({ path: `shots/q-${name}.png` });
};
const call = (page: Page, fn: 'preset' | 'challenge', id: string): Promise<void> =>
  page.evaluate(([f, x]) => (window as unknown as { __fieldwork: Record<string, (i: string) => void> }).__fieldwork[f!]!(x!), [fn, id]);

async function enter(page: Page): Promise<void> {
  await open(page);
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'quantum');
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.mouse.move(10, 890);
}

test.describe.configure({ mode: 'parallel' });

/** Screenshots of the wave lab into `shots/q-*.png`, to be looked at. Exact steps. */
test('screenshots of Quantum: presets', async ({ page }) => {
  await enter(page);
  await shot(page, 'start');
  // steps (1/256 of 8.64 fs each) until the thing the preset is about is in the picture
  for (const [id, steps] of [['slits', 1000], ['tunnel', 800], ['bowl', 600], ['corral', 1400], ['crossing', 600], ['free', 900]] as const) {
    await call(page, 'preset', id);
    await stepBy(page, steps);
    await shot(page, `preset-${id}`);
  }
});

test('screenshots of Quantum: challenges, info, up close', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of ['tunnel', 'trap', 'fringes']) {
    await call(page, 'challenge', id);
    await stepBy(page, 600);
    await shot(page, `challenge-${id}`);
  }
  await fw(page, (f) => f.challenge(null));
  await call(page, 'preset', 'slits');
  await stepBy(page, 1000);
  await fw(page, (f) => f.ui.info(true));
  await shot(page, 'info');
  await fw(page, (f) => f.ui.info(false));
  await fw(page, (f) => f.ui.collapse(true));
  await page.evaluate(() => (window as unknown as { __fieldwork: FW }).__fieldwork.camera([3.5, 3.5, 6], [0, 0, 0]));
  await shot(page, 'up-close');
});

test('screenshots of Quantum: a double slit with 1500 dots, a measurement', async ({ page }) => {
  await enter(page);
  await call(page, 'preset', 'slits');
  await stepBy(page, 1000);
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('button', { name: '1000 runs' }).click();
  for (let i = 0; i < 5; i++) await page.keyboard.press('n');
  await expect.poll(() => fw(page, (f) => f.diagnostics().find((d) => d.id === 'hits')?.value)).toBe('1,500');
  await page.mouse.move(10, 890);
  await shot(page, 'dots');
  await page.keyboard.press('x');
  await expect.poll(() => fw(page, (f) => f.diagnostics().find((d) => d.id === 'hits')?.value)).toBe('1,501');
  await shot(page, 'measured');
});
