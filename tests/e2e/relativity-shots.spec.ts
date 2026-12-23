import { test, type Page } from '@playwright/test';
import { COURSE_ORDER, FLIGHT_CHALLENGE_ORDER } from '../../src/modes/relativity/sim/flightModel';
import { HOLE_CHALLENGE_ORDER, HOLE_ORDER } from '../../src/modes/relativity/sim/holeModel';
import { MASSES_CHALLENGE_ORDER, MASSES_ORDER } from '../../src/modes/relativity/sim/massesModel';
import { fw, open, stepBy, waitState } from './helpers';

/** Screenshots of the three scenes of Relativity into `shots/r-*.png`, to be looked at. Exact steps. */
test.describe.configure({ mode: 'parallel' });

const call = (page: Page, fn: 'preset' | 'challenge', id: string): Promise<void> =>
  page.evaluate(([f, x]) => (window as unknown as { __fieldwork: Record<string, (i: string) => void> }).__fieldwork[f!]!(x!), [fn, id]);

const SCENES = {
  // steps until the thing the preset is about is in the picture
  flight: { presets: COURSE_ORDER, steps: { warp: 1500, drift: 600, gallery: 400, train: 700, twins: 500, flashes: 500 }, challenges: FLIGHT_CHALLENGE_ORDER },
  hole: { presets: HOLE_ORDER, steps: { look: 200, fall: 700, orbit: 600, clocks: 300, drop: 700, light: 500, rosette: 2500 }, challenges: HOLE_CHALLENGE_ORDER },
  masses: { presets: MASSES_ORDER, steps: { ring: 1700, pair: 1200, clocks: 800, beam: 700, eight: 900, crowd: 1000 }, challenges: MASSES_CHALLENGE_ORDER },
} as const;

for (const [scene, { presets, steps, challenges }] of Object.entries(SCENES)) {
  test(`screenshots of Relativity: ${scene}`, async ({ page }) => {
    await open(page, `#/relativity/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    await page.mouse.move(10, 890);
    const shot = async (name: string): Promise<void> => {
      await page.waitForFunction(() => (window as unknown as { __fieldwork: { settled(): boolean } }).__fieldwork.settled());
      await page.waitForTimeout(250);
      await page.screenshot({ path: `shots/r-${scene}-${name}.png` });
    };
    for (const id of presets) {
      await call(page, 'preset', id);
      await stepBy(page, (steps as Record<string, number>)[id]!);
      await shot(id);
    }
    await page.getByRole('button', { name: 'Challenges' }).click();
    for (const id of challenges) {
      await call(page, 'challenge', id);
      await stepBy(page, 60);
      await shot(`challenge-${id}`);
    }
    await fw(page, (f) => f.ui.info(true));
    await shot('info');
  });
}
