import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { VIBRATION_CHALLENGE_ORDER, VIBRATION_PRESET_ORDER } from '../../src/modes/strings/sim/vibrationModel';
import { VIBRATION_REGION, VibrationSim, type VibrationSetup } from '../../src/modes/strings/sim/vibrationSim';
import type { Vec3 } from '../../src/physics/core/vec3';
import { fw, stepBy, waitState } from './helpers';
import { call, camera, enter, frames, passed, past, progress, redo, run, settled, setup, toast, undo, values, type Px } from './tensors-helpers';

/** Vibrations as particles in the real app: the pad, the ladder, both pictures, undo, saves, reload, keys. */
test.describe.configure({ mode: 'parallel' });

type Saved = VibrationSetup & { view: { up: boolean; tall: number } };
const name = (page: Page) => page.locator('.scene-label.particle');
/** The field of the pad for overtone n: columns 0 to 2 turn, turn back and swing hidden on the left, 3 to 5 on the right. */
const field = (page: Page, n: number, column: number) => page.locator(`[data-cell="${n - 1}-${column}"] .cfield`);
const quanta = async (page: Page): Promise<string[]> => (await setup<Saved>(page)).vibrations.map((v) => `${v.count} ${v.side} n${v.n} ${v.turn}`);

/** A headless copy of what the app shows, at the same moment. */
async function vibrationSim(page: Page): Promise<VibrationSim> {
  const s = new VibrationSim(VIBRATION_REGION);
  expect(s.deserialize(await setup(page))).toEqual({ ok: true });
  expect(s.resume(await run(page))).toBe(true);
  return s;
}

/** The dot of a level and a spin on the ladder. */
async function dot(page: Page, level: number, spin: number, open: boolean): Promise<Px> {
  const b = (await page.locator('.flat-view canvas').boundingBox())!;
  return { x: b.x + 142 + spin * (open ? 13 : 7.4), y: b.y + b.height - 30 - 29 * level };
}

test('formulas, badge, legend, checks, ladder, name, note and explanation are there', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  await expect(page.locator('.topbar .badge')).toHaveText('ILLUSTRATION');
  for (const id of ['mass', 'level', 'spin']) await expect(page.locator(`.formula [data-formula="${id}"] .katex`), id).not.toHaveCount(0);
  await expect(page.locator('.formula .katex-error')).toHaveCount(0);
  await expect(page.locator('.legend .legend-item', { hasText: 'String and veil' })).toBeVisible();
  await expect.poll(async () => Object.keys(await values(page))).toEqual(['mass', 'levels', 'spin', 'states']);
  await expect(page.locator('.flat-view')).toContainText('1 of 104 976');
  await expect(name(page)).toHaveText('Heavy particlemass² 4/α′ · spin 3');
  await expect(page.locator('.mode-note')).toContainText('No experiment has confirmed it so far.');
  await page.keyboard.press('i');
  await expect(page.locator('.info h2')).toHaveText('Vibrations as particles');
  for (const depth of ['Equation', 'Derivation', 'Intuition']) {
    await page.locator('.info .depth').getByRole('button', { name: depth }).click();
    await expect(page.locator('.info .katex-error')).toHaveCount(0);
  }
  await page.keyboard.press('i');
  expect(problems).toEqual([]);
});

test('every preset runs through a period in both pictures without a check past its limit, under its name', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  const names: Record<string, string> = {
    clover: 'Heavy particlemass² 4/α′ · spin 3', photon: 'Photonno mass · spin 1', dilaton: 'Dilaton or axionno mass · spin 0', hidden: 'Photon of a hidden directionno mass · spin 1', heavy: 'Heavy particlemass² 4/α′ · spin 4',
    star: 'Heavy particlemass² 12/α′ · spin 5', chord: 'Heavy particlemass² 5/α′ · spin 1', tachyon: 'Tachyonits mass² is negative · spin 0', tooFew: 'Does not fitits 8 directions only fit something without mass',
  };
  for (const id of VIBRATION_PRESET_ORDER) {
    await call(page, 'preset', id);
    await expect(name(page), id).toHaveText(names[id]!);
    for (let k = 1; k <= 4; k++) {
      await stepBy(page, 300);
      expect(await past(page), `${id}, step ${300 * k}`).toEqual([]);
      if (k % 2 === 0) await page.keyboard.press('u');
    }
    await expect(page.locator('.diag-row.warn'), id).toHaveCount(0);
    await expect(page.locator('.formula .katex-error'), id).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('the pad: a press adds a quantum, three ways take one away, and undo goes back one by one', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  await page.keyboard.press('x');
  await expect(name(page)).toContainText('Tachyon');
  await field(page, 1, 0).click();
  await expect(name(page)).toContainText('No particle');
  await expect(page.locator('.flat-view')).toContainText('left 1, right 0');
  await field(page, 1, 5).click();
  await expect(name(page)).toContainText('Photon of a hidden direction');
  expect(await quanta(page)).toEqual(['1 left n1 1', '1 right n1 0']);
  const two = await setup(page);
  await field(page, 2, 1).click();
  await field(page, 2, 1).click();
  expect(await quanta(page)).toEqual(['1 left n1 1', '2 left n2 -1', '1 right n1 0']);
  await expect(field(page, 2, 1)).toHaveText('2');
  // the small minus, a right click, Backspace
  await page.locator('[data-cell="1-1"] .cminus').click();
  await expect(field(page, 2, 1)).toHaveText('1');
  await field(page, 2, 1).click({ button: 'right' });
  await expect(field(page, 2, 1)).toHaveText('·');
  expect(await setup(page)).toEqual(two);
  await field(page, 1, 5).focus();
  await page.keyboard.press('Backspace');
  expect(await quanta(page)).toEqual(['1 left n1 1']);
  await page.keyboard.press('Enter');
  expect(await setup(page)).toEqual(two);
  // nothing below zero, and no step to undo for it
  await field(page, 4, 0).click({ button: 'right' });
  await toast(page, 'This vibration is not there.');
  // to the top of the ladder and no further: level 6 on one wave
  for (let i = 0; i < 5; i++) await field(page, 1, 0).click();
  const top = await setup(page);
  await field(page, 1, 0).click();
  await toast(page, 'The ladder ends here');
  expect(await setup(page)).toEqual(top);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z');
  await undo(page, two);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+Shift+z');
  await redo(page, top);
  expect(problems).toEqual([]);
});

test('the ladder: a press on a dot builds a state with that mass and spin', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  const before = await setup(page);
  for (const [open, level, spin] of [[false, 3, -4], [false, 6, 12], [true, 4, 1], [true, 0, 0]] as const) {
    if (open !== (await setup<Saved>(page)).open) await page.keyboard.press('o');
    const p = await dot(page, level, spin, open);
    await page.mouse.move(p.x, p.y);
    await expect(page.locator('.flat-view')).toContainText(`level ${level}, spin ${spin < 0 ? `−${-spin}` : spin}`);
    await page.mouse.click(p.x, p.y);
    const sim = await vibrationSim(page);
    expect([sim.levels()[0], sim.matched(), sim.spin()]).toEqual([level, true, spin]);
    await page.mouse.move(900, 760);
    await expect(page.locator('.flat-view')).toContainText(`spin ${spin < 0 ? `−${-spin}` : spin}`);
    await settled(page);
  }
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z');
  await undo(page, before);
  // beside the dots nothing happens
  const far = await dot(page, 2, 9, false);
  await page.mouse.click(far.x, far.y);
  expect(await setup(page)).toEqual(before);
  expect(problems).toEqual([]);
});

test('ends, silence and dimensions: by key, by button and by slider', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  await expect(page.locator('.diag-row .k', { hasText: 'Level' })).toHaveText('Levels left and right');
  await page.keyboard.press('o');
  expect(await quanta(page)).toEqual(['1 left n2 1']);
  await expect(page.locator('[data-counters] .ccell')).toHaveCount(12);
  // the names of the numbers follow
  await expect(page.locator('.diag-row .k', { hasText: 'Level' })).toHaveText('Level');
  await page.locator('.tab-body').getByRole('button', { name: 'closed', exact: true }).click();
  expect(await quanta(page)).toEqual(['1 left n2 1', '1 right n2 1']);
  await expect(page.locator('[data-counters] .ccell')).toHaveCount(24);
  await field(page, 1, 2).click();
  const slider = page.getByRole('slider', { name: 'Dimensions' });
  await slider.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  // four dimensions: nothing is hidden any more
  await expect.poll(async () => (await setup<Saved>(page)).dimensions).toBe(4);
  expect(await quanta(page)).toEqual(['1 left n2 1', '1 right n2 1']);
  await expect(field(page, 1, 2)).toBeDisabled();
  await expect(page.locator('.legend')).not.toContainText('hidden direction');
  await page.keyboard.press('x');
  expect(await quanta(page)).toEqual([]);
  expect(problems).toEqual([]);
});

test('the string is drawn where the sim says, in both pictures, and the pointer reads it', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  await call(page, 'preset', 'hidden');
  await stepBy(page, 200);
  for (const up of [true, false]) {
    if (!up) await page.keyboard.press('u');
    await settled(page);
    const [sim, cam, { view }] = [await vibrationSim(page), await camera(page), await setup<Saved>(page)];
    expect(view.up).toBe(up);
    // a rod of one overtone is drawn 2.3 units to each side; time runs just as high as light would go
    const f = 2.3 / 2;
    for (const share of [0.05, 0.3, 0.62, 0.9]) {
      const [x, y, h] = sim.place(share * sim.length());
      const at: Vec3 = [f * x, up ? 2.3 * Math.PI * view.tall : f * h, -f * y];
      const p = cam.px(at);
      await page.mouse.move(p.x + 40, p.y + 40);
      await page.mouse.move(p.x, p.y);
      await expect(page.locator('.probe'), `${up} ${share}`).toContainText(`From the middle${Math.hypot(x, y).toFixed(2).replace(/^1\.00$/, '1')} √α′`);
      const [, sign, size] = /Hidden direction([+−]?)([\d.]+)/.exec((await page.locator('.probe').textContent())!)!;
      // the string swings by 1.41 along its 480 points: from one to the next by at most 0.02
      expect(Math.abs((sign === '−' ? -1 : 1) * Number(size) - h)).toBeLessThan(0.03);
    }
  }
  expect(problems).toEqual([]);
});

test('the graviton, built by hand', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of VIBRATION_CHALLENGE_ORDER) {
    await call(page, 'challenge', id);
    await stepBy(page, 600);
    expect(await passed(page), id).toEqual([]);
    expect(await progress(page), id).not.toBe('');
  }
  await page.getByRole('button', { name: 'Controls' }).click();
  // the ladder does not solve it
  const p = await dot(page, 1, 1, true);
  await page.mouse.click(p.x, p.y);
  await toast(page, 'In a challenge you build it yourself.');
  await page.keyboard.press('o');
  await field(page, 1, 0).click();
  await field(page, 1, 3).click();
  expect(await progress(page)).toContain('α′M² = 2.667, spin 2');
  expect(await passed(page)).toEqual([]);
  const slider = page.getByRole('slider', { name: 'Dimensions' });
  await slider.focus();
  for (let i = 0; i < 16; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => passed(page)).toEqual(['graviton']);
  await toast(page, 'Challenge passed');
  await expect(name(page)).toHaveText('Gravitonno mass · spin 2');
  expect(problems).toEqual([]);
});

test('a saved file and a reload continue exactly', async ({ page }) => {
  page.on('filechooser', () => undefined); // see saves.spec.ts
  const problems = await enter(page, 'vibrations');
  await call(page, 'preset', 'star');
  await field(page, 1, 2).click();
  await field(page, 1, 5).click();
  await stepBy(page, 333);
  await settled(page);
  const save = async (): Promise<{ path: string; contents: unknown }> => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
    await toast(page, 'Saved, exactly as it is now');
    const path = await d.path();
    return { path, contents: JSON.parse(readFileSync(path, 'utf8')) };
  };
  const first = await save();
  await stepBy(page, 200);
  const want = { values: await values(page), file: (await save()).contents };
  await call(page, 'preset', 'photon');
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('ControlOrMeta+o')]);
  await c.setFiles(first.path);
  await toast(page, /^Loaded/);
  await stepBy(page, 200);
  expect(await values(page)).toEqual(want.values);
  expect((await save()).contents).toEqual(want.file);
  // an edit is kept after one second
  await page.waitForTimeout(1300);
  const clock = (): Promise<string | null> => page.locator('.timebar .clock').textContent();
  const now = { clock: await clock(), setup: await setup(page), run: await run(page) };
  await page.reload();
  await waitState(page, 'mode');
  await expect.poll(clock).toBe(now.clock);
  expect([await setup(page), await run(page)]).toEqual([now.setup, now.run]);
  expect(problems).toEqual([]);
});

test('keys that belong to the program still work, and the veil can be shortened', async ({ page }) => {
  const problems = await enter(page, 'vibrations');
  await fw(page, (f) => f.ui.formula(true));
  await expect(page.locator('.scene-label', { hasText: '−0.5 T₁' })).toBeVisible();
  const slider = page.getByRole('slider', { name: 'Length of the veil' });
  await slider.focus();
  await page.keyboard.press('Home');
  await frames(page);
  await expect(page.locator('.scene-label', { hasText: 'T₁' })).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Space');
  await expect.poll(async () => (await run<{ stepIndex: number }>(page)).stepIndex).toBeGreaterThan(40);
  await page.keyboard.press('Space');
  await page.keyboard.press('r');
  await expect.poll(async () => (await run<{ stepIndex: number }>(page)).stepIndex).toBe(0);
  expect(problems).toEqual([]);
});
