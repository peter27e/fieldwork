import { test } from '@playwright/test';
import { BODY_CHALLENGE_ORDER, BODY_PRESET_ORDER } from '../../src/modes/tensors/sim/bodyModel';
import { STRESS_CHALLENGE_ORDER, STRESS_PRESET_ORDER } from '../../src/modes/tensors/sim/stressModel';
import { SURFACE_CHALLENGE_ORDER, SURFACE_PRESET_ORDER } from '../../src/modes/tensors/sim/surfaceModel';
import { fw, open, stepBy, waitState, type FW } from './helpers';

/** Screenshots of the three scenes of Tensors into `shots/t-*.png`, to be looked at. Exact steps. */
test.describe.configure({ mode: 'parallel' });

type Win = { __fieldwork: FW };
const call = (page: import('@playwright/test').Page, fn: 'preset' | 'challenge', id: string): Promise<void> =>
  page.evaluate(([f, x]) => (window as unknown as { __fieldwork: Record<string, (i: string) => void> }).__fieldwork[f!]!(x!), [fn, id]);

const SCENES = {
  // steps until the thing the preset is about is in the picture
  stress: { presets: STRESS_PRESET_ORDER, steps: {} as Record<string, number>, challenges: STRESS_CHALLENGE_ORDER },
  body: { presets: BODY_PRESET_ORDER, steps: { wingnut: 2500, book: 1500, stable: 1000, top: 700, gyroscope: 1500, pendulum: 400, dumbbell: 1200 }, challenges: BODY_CHALLENGE_ORDER },
  surface: { presets: SURFACE_PRESET_ORDER, steps: { hill: 600, sphere: 500, saddle: 500, ring: 600, dent: 600, planet: 500 }, challenges: SURFACE_CHALLENGE_ORDER },
} as const;

for (const [scene, { presets, steps, challenges }] of Object.entries(SCENES)) {
  test(`screenshots of Tensors: ${scene}`, async ({ page }) => {
    await open(page, `#/tensors/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    await page.mouse.move(10, 890);
    const shot = async (name: string): Promise<void> => {
      await page.waitForFunction(() => (window as unknown as Win).__fieldwork.settled());
      await page.waitForTimeout(300);
      await page.screenshot({ path: `shots/t-${scene}-${name}.png` });
    };
    for (const id of presets) {
      await call(page, 'preset', id);
      await stepBy(page, (steps as Record<string, number>)[id] ?? 60);
      await shot(id);
    }
    // what the switches and keys add
    if (scene === 'stress') {
      await call(page, 'preset', 'general');
      await page.locator('.tab-body').getByRole('button', { name: 'Main directions' }).click();
      await page.keyboard.press('e');
      await shot('main-axes');
    } else if (scene === 'body') {
      await call(page, 'preset', 'dumbbell');
      await page.keyboard.press('e');
      for (const name of ['Main axes of the body', 'Ellipsoid of the same inertia']) await page.locator('.tab-body').getByRole('button', { name }).click();
      await shot('main-axes');
    } else {
      await call(page, 'preset', 'planet');
      await page.locator('.tab-body .group [data-action="stand"]').click();
      await page.keyboard.press('e');
      await stepBy(page, 300);
      await page.waitForFunction(() => !document.querySelector('.toast')); // the message about the keys goes
      await shot('walking');
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('.toast'));
    await page.getByRole('button', { name: 'Challenges' }).click();
    for (const id of challenges) {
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
}
