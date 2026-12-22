import { test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, type FW } from './helpers';

/**
 * Takes the pictures of the Learn pages from the running app: `npm run learn:pictures`. They are part of
 * the source, so a normal test run skips this. They are taken into `shots/` and copied afterwards, because
 * writing into `src/` reloads the page. After retaking them, look at the numbered markers
 * (`learn.spec.ts` checks the ones on the panels, not the ones inside a scene).
 */
test.skip(!process.env.FW_LEARN_PICTURES, 'only on request');
test.describe.configure({ mode: 'parallel' });

const SCENE = { width: 1120, height: 630 };
const shot = (page: Page, path: string): Promise<Buffer> => page.screenshot({ path: `shots/learn-pictures/${path}.jpg`, type: 'jpeg', quality: 82 });
const preset = (page: Page, id: string): Promise<void> =>
  page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.preset(p), id);
const settle = (page: Page): Promise<unknown> => page.waitForFunction(() => (window as unknown as { __fieldwork: FW }).__fieldwork.settled(), null, { timeout: 60_000 });

async function scenes(page: Page, mode: string, quality: 'low' | 'high', list: [preset: string, steps: number][]): Promise<void> {
  await page.setViewportSize(SCENE);
  await open(page);
  await page.evaluate((q) => (window as unknown as { __fieldwork: FW }).__fieldwork.quality(q), quality);
  await enterMode(page, mode);
  await fw(page, (f) => f.ui.collapse(true));
  await page.mouse.move(5, 625);
  for (const [id, steps] of list) {
    await preset(page, id);
    await stepBy(page, steps);
    await settle(page);
    await page.waitForTimeout(300);
    await shot(page, `${mode}/learn/${id}`);
  }
}

test('the whole screen', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page);
  await fw(page, (f) => f.quality('low')); // no glow: the beam would outshine the panels
  await enterMode(page, 'vectors');
  await page.mouse.move(10, 890);
  // the frame rate of the machine that takes the picture says nothing to the reader
  await page.addStyleTag({ content: '.fps { visibility: hidden }' });
  await stepBy(page, 6000);
  await settle(page);
  await page.waitForTimeout(400);
  await shot(page, 'home/learn/screen');
});

test('Vectors scenes', async ({ page }) => {
  await scenes(page, 'vectors', 'low', [['dipole', 6000], ['quadrupole', 400], ['cyclotron', 5000], ['wires', 400], ['gauss', 400]]);
});

test('Matrices scenes', async ({ page }) => {
  await scenes(page, 'matrices', 'high', [['shear', 200], ['flatten', 200], ['stretch', 200], ['noncommuting', 200], ['spiral', 90]]);
});
