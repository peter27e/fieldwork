import { test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, type FW } from './helpers';

const shot = (page: Page, name: string): Promise<Buffer> => page.screenshot({ path: `shots/m-${name}.png` });
const call = (page: Page, fn: 'preset' | 'challenge', id: string): Promise<void> =>
  page.evaluate(([f, x]) => (window as unknown as { __fieldwork: Record<string, (i: string) => void> }).__fieldwork[f!]!(x!), [fn, id]);

test.describe.configure({ mode: 'parallel' });

/** Screenshots of every Matrices scene into `shots/m-*.png`. Exact steps, no waiting in real time. */
test('screenshots of Matrices: presets', async ({ page }) => {
  await open(page);
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'matrices');
  await page.mouse.move(10, 890);
  for (const id of ['identity', 'shear', 'stretch', 'rotation', 'reflection', 'flatten', 'noncommuting']) {
    await call(page, 'preset', id);
    await stepBy(page, 200, 200);
    await shot(page, `preset-${id}`);
  }
  await call(page, 'preset', 'reflection');
  await stepBy(page, 85, 85);
  await shot(page, 'reflection-half-way');
  for (const id of ['spiral', 'saddle']) {
    await call(page, 'preset', id);
    await stepBy(page, 90, 90);
    await shot(page, `preset-${id}`);
  }
});

test('screenshots of Matrices: challenges, objects, panels, up close', async ({ page }) => {
  await open(page);
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'matrices');
  await page.mouse.move(10, 890);
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of ['match', 'spiral', 'mirror', 'flatten', 'commute']) {
    await call(page, 'challenge', id);
    await stepBy(page, 60, 60);
    await shot(page, `challenge-${id}`);
  }
  await fw(page, (f) => f.challenge(null));
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.evaluate(() => {
    const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
    f.deserialize({
      ...(f.serialize() as object),
      factors: [[1.1, 0.6, 0, -0.2, 0.9, 0.3, 0.2, 0, 1.2]],
      objects: [
        { kind: 'cloud', id: 'a', center: [-1.5, 0.5, 0], radius: 1, count: 600, seed: 2 },
        { kind: 'vector', id: 'b', v: [1, -1.2, 0.5] },
        { kind: 'cube', id: 'c', center: [1.4, 1, 0], size: 0.9 },
      ],
      view: { reading: 'map', lattice: 'off', ghosts: true, eigen: true, singular: true },
    });
  });
  await stepBy(page, 2);
  await shot(page, 'objects');
  await fw(page, (f) => f.ui.info(true));
  await page.waitForTimeout(400);
  await shot(page, 'info');
  await fw(page, (f) => f.ui.info(false));
  await fw(page, (f) => f.ui.collapse(true));
  await call(page, 'preset', 'stretch');
  await stepBy(page, 200, 200);
  await page.evaluate(() => (window as unknown as { __fieldwork: FW }).__fieldwork.camera([5.5, 1.6, 4.5], [1.5, 0, 0]));
  await stepBy(page, 2);
  await shot(page, 'up-close');
});
