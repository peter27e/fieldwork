import { test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, type FW } from './helpers';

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

async function scenes(page: Page, mode: string, quality: 'low' | 'high', list: [preset: string, steps: number][], eye?: [number, number, number]): Promise<void> {
  await page.setViewportSize(SCENE);
  await open(page);
  await page.evaluate((q) => (window as unknown as { __fieldwork: FW }).__fieldwork.quality(q), quality);
  await enterMode(page, mode);
  if (eye) await page.evaluate((e) => (window as unknown as { __fieldwork: FW }).__fieldwork.camera(e, [0, 0, 0.5]), eye);
  await fw(page, (f) => f.ui.collapse(true));
  await page.mouse.move(5, eye ? 5 : 625); // from nearer, the lower corner is on the sheet and would show the probe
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

/** Nearer than the opening view: a Learn picture is small. */
const QUANTUM_EYE: [number, number, number] = [-9, 14, 13.5];

test('Quantum scenes', async ({ page }) => {
  // steps of 1/256 of 8.64 fs until each thing can be seen; crossing while the two waves are on top of each other
  await scenes(page, 'quantum', 'high', [['tunnel', 800], ['bowl', 600], ['crossing', 600], ['free', 900]], QUANTUM_EYE);
});

test('Quantum: atoms and spin', async ({ page }) => {
  await page.setViewportSize(SCENE);
  for (const [scene, id, steps, eye] of [['atoms', 'clover', 0, [10, 12, 16]], ['spin', 'resonance', 2100, [7, 5.6, 15]]] as const) {
    await open(page, `#/quantum/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    await preset(page, id);
    await fw(page, (f) => f.ui.collapse(true));
    await page.evaluate((e) => (window as unknown as { __fieldwork: FW }).__fieldwork.camera(e, [0, 0, 0]), [...eye] as [number, number, number]);
    await page.mouse.move(5, 5);
    await stepBy(page, steps);
    await settle(page);
    await page.waitForTimeout(500);
    await shot(page, `quantum/learn/${id}`);
  }
});

test('Relativity', async ({ page }) => {
  await page.setViewportSize(SCENE);
  for (const [scene, list] of [['flight', [['warp', 3000], ['gallery', 420]]], ['hole', [['look', 200], ['light', 500], ['rosette', 2500]]], ['masses', [['ring', 1780]]]] as const) {
    await open(page, `#/relativity/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    await fw(page, (f) => f.ui.collapse(true));
    if (scene === 'hole') await page.keyboard.press('p'); // no read-out on the map, which fills the window
    await page.mouse.move(5, 5);
    for (const [id, steps] of list) {
      await preset(page, id);
      // nearer than the preset, on the same line of sight: a Learn picture is small
      if (scene === 'masses') await fw(page, (f) => f.camera([0.28, 0, 5.6], [0.28, 0, 0]));
      await stepBy(page, steps);
      await settle(page);
      await page.waitForTimeout(500);
      await shot(page, `relativity/learn/${id}`);
    }
  }
});

test('Tensors', async ({ page }) => {
  await page.setViewportSize(SCENE);
  // steps until the thing can be seen: a wing nut half way over, one round of the top, paths that have crossed
  for (const [scene, list] of [['stress', [['pull', 0], ['bend', 250]]], ['body', [['wingnut', 1500], ['top', 2600]]], ['surface', [['hill', 640], ['planet', 420]]]] as const) {
    await open(page, `#/tensors/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    await page.mouse.move(5, 5);
    await page.addStyleTag({ content: '.toast-host { visibility: hidden }' });
    for (const [id, steps] of list) {
      await preset(page, id);
      await fw(page, (f) => f.ui.collapse(true));
      if (scene === 'stress') await fw(page, (f) => f.camera([4.6, 3.6, 8.6], [0.4, 0, 0]));
      await stepBy(page, steps);
      if (id === 'planet') {
        await page.keyboard.press('w');
        await page.mouse.click(560, 330);
        await page.mouse.move(5, 5);
      }
      await settle(page);
      await page.waitForTimeout(500);
      await shot(page, `tensors/learn/${id}`);
    }
  }
});

test('Strings', async ({ page }) => {
  await page.setViewportSize(SCENE);
  await open(page, '#/strings/motion');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('high'));
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.mouse.move(5, 5);
  await fw(page, (f) => f.ui.collapse(true));
  // the picture says it in its caption and the page in its text
  await page.addStyleTag({ content: '.mode-note { visibility: hidden }' });
  // `circles` begins with its two cusps
  for (const [id, steps] of [['circles', 8], ['whip', 500]] as const) {
    await preset(page, id);
    await fw(page, (f) => f.camera([3.2, 2.9, 8.2], [0, 0, 0]));
    await stepBy(page, steps);
    await settle(page);
    await page.waitForTimeout(500);
    await shot(page, `strings/learn/${id}`);
  }
});

// the page shows about the middle 70 % of a picture's height
for (const [scene, id, steps, eye, target] of [
  ['vibrations', 'propeller', 335, [2.5, 9.9, 6.7], [0, 1.7, 0]],
  ['circle', 'spiral', 150, [0, 5.2, 16.8], [0, 0.1, 0]],
  ['shape', 'whole', 0, [7.6, 4.2, 10.3], [0, -0.4, 0]],
] as const) {
  test(`Strings, ${scene}`, async ({ page }) => {
    await page.setViewportSize(SCENE);
    await open(page, `#/strings/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    await page.mouse.move(5, 5);
    await fw(page, (f) => f.ui.collapse(true));
    await page.addStyleTag({ content: '.mode-note { visibility: hidden }' });
    await preset(page, id);
    await page.evaluate(([e, t]) => (window as unknown as { __fieldwork: FW }).__fieldwork.camera([...e], [...t]), [eye, target] as const);
    await stepBy(page, steps);
    await settle(page);
    await page.waitForTimeout(500);
    await shot(page, `strings/learn/${id}`);
  });
}

test('Quantum: the dots behind two slits', async ({ page }) => {
  await page.setViewportSize(SCENE);
  await open(page);
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'quantum');
  await page.evaluate((e) => (window as unknown as { __fieldwork: FW }).__fieldwork.camera(e, [0, 0, 0.5]), QUANTUM_EYE);
  await page.mouse.move(5, 5);
  await preset(page, 'slits');
  await stepBy(page, 1000);
  for (let i = 0; i < 10; i++) await page.keyboard.press('n');
  await page.waitForFunction(() => (window as unknown as { __fieldwork: FW }).__fieldwork.diagnostics().some((d) => d.id === 'hits' && d.value === '1,000'));
  await fw(page, (f) => f.ui.collapse(true));
  await settle(page);
  await page.waitForTimeout(1500);
  await shot(page, 'quantum/learn/slits-dots');
});
