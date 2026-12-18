import { test } from '@playwright/test';
import { open, fw, waitState } from './helpers';

const DIR = 'shots';

test('screenshots of every scene', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${DIR}/00-home.png` });
  // hover the Vectors portal (top left of the ring), then a not-built one
  const box = page.viewportSize()!;
  await page.mouse.move(box.width * 0.36, box.height * 0.28);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${DIR}/01-home-hover.png` });

  await fw(page, (f) => f.enter('vectors'));
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${DIR}/02-flying-in.png` });
  await waitState(page, 'mode');
  await page.mouse.move(10, box.height - 10);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${DIR}/03-vectors-default.png` });

  const presets = ['dipole', 'gauss', 'wires', 'cyclotron', 'exb', 'trap', 'quadrupole', 'empty'];
  let i = 4;
  for (const id of presets) {
    await fw(page, new Function('f', `f.preset(${JSON.stringify(id)})`) as never);
    await page.waitForTimeout(id === 'cyclotron' || id === 'exb' || id === 'trap' ? 4000 : 2000);
    await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-preset-${id}.png` });
  }

  await fw(page, (f) => f.preset('dipole'));
  for (const slice of ['potential', 'div', 'curl', 'grad']) {
    await page.evaluate(`(() => { const f = window.__fieldwork; const s = f.serialize(); s.view.slice = '${slice}'; if ('${slice}' === 'curl') { s.objects.push({ kind: 'wire', id: 'w', point: [0, 0, -4], dir: [0, 1, 0], current: 2, radius: 0.5 }); } f.deserialize(s); })()`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-slice-${slice}.png` });
  }

  await fw(page, (f) => f.preset('dipole'));
  await page.evaluate(`(() => { const f = window.__fieldwork; const s = f.serialize(); s.view.lineMode = '3d'; s.view.equipotentials = true; s.view.arrows = true; f.deserialize(s); })()`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-3d-lines-iso-arrows.png` });

  await fw(page, (f) => f.ui.info(true));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-info.png` });
  await fw(page, (f) => f.ui.info(false));
  await fw(page, (f) => f.ui.formula(true));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-formula.png` });
  await fw(page, (f) => f.ui.formula(false));

  for (const id of ['gate', 'null', 'trap', 'zero-flux', 'ampere', 'cyclotron']) {
    await fw(page, new Function('f', `f.challenge(${JSON.stringify(id)})`) as never);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-challenge-${id}.png` });
  }
  await fw(page, (f) => f.challenge(null));

  await fw(page, (f) => f.home());
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-flying-out.png` });

  // VISION.md, "holds up close": the default scene from 0.84 cm beside the +2 nC charge at
  // (−3, 0, 0), looking at the −2 nC charge at (3, 0, 0). Taken last, so the shots above keep their numbers.
  await waitState(page, 'home');
  await fw(page, (f) => f.enter('vectors'));
  await waitState(page, 'mode');
  await fw(page, (f) => f.camera([-3.6, 0.3, 0.5], [3, 0, 0]));
  await page.mouse.move(10, box.height - 10);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${DIR}/${String(i++).padStart(2, '0')}-up-close.png` });
});
