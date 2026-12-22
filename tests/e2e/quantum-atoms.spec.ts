import { expect, test, type Page } from '@playwright/test';
import { colormapLUT } from '../../src/render/colormapTexture';
import { superposition } from '../../src/physics/quantum/hydrogen';
import { AtomSim, ATOM_REGION } from '../../src/modes/quantum/sim/atomSim';
import { fw, open, stepBy, waitState, watchConsole, type FW } from './helpers';
import { decodePng } from './pixels';

/** The atoms scene in the real app: what the picture shows, the panels, measuring and saving. */

test.describe.configure({ mode: 'parallel' });

interface State { components: { n: number; l: number; m: number; re: number; im: number }[]; view: { cut: unknown } }
const state = (page: Page): Promise<State> => fw(page, (f) => f.serialize()) as Promise<State>;
const value = (page: Page, id: string): Promise<string> => page.evaluate((i) => (window as unknown as { __fieldwork: FW }).__fieldwork.diagnostics().find((d) => d.id === i)?.value ?? '', id);
const preset = (page: Page, id: string): Promise<void> => page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.preset(p), id);
const settle = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => (window as unknown as { __fieldwork: FW }).__fieldwork.settled());
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};
const toasts = (page: Page): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? ''));

test.beforeEach(async ({ page }) => {
  await open(page, '#/quantum/atoms');
  await waitState(page, 'mode');
  await fw(page, (f) => (f.clock.paused.value = true));
  await fw(page, (f) => f.quality('low'));
});

test('the cut face is |ψ|² and its phase, computed by the GPU as the closed form says', async ({ page }) => {
  // any one of these would show a wrong table, a swapped axis, a mirrored φ or a wrong phase in time
  const components = [
    { n: 2, l: 1, m: 1, re: 0.6, im: 0 },
    { n: 3, l: 2, m: -1, re: 0, im: 0.5 },
    { n: 3, l: 0, m: 0, re: 0.4, im: 0.3 },
  ];
  const cpu = new AtomSim(ATOM_REGION, 1);
  cpu.setComponents(components);
  for (let i = 0; i < 230; i++) cpu.step(1);
  const lut = colormapLUT('cyclic', 256);
  const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const srgb = (c: number): number => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  for (const [i, angle] of [0.4, 2.1].entries()) {
    await page.evaluate(({ components, angle }) => {
      const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
      f.ui.collapse(true);
      f.deserialize({ v: 1, components, challenge: null, view: { cut: { angle, offset: 0 }, gamma: 0.5, glow: 5, phase: true, mean: false } });
      f.camera([20 * Math.cos(angle), 0, -20 * Math.sin(angle)], [0, 0, 0]); // straight onto the face
    }, { components: cpu.components, angle });
    if (i === 0) await stepBy(page, 230); // the same mixture runs on when the view changes
    await settle(page);
    const shot = decodePng(await page.screenshot());
    const unit = shot.height / (2 * 20 * Math.tan((21 * Math.PI) / 180)); // pixels per local unit at the distance of the face, camera of 42°
    const perBohr = 8 / cpu.extent();
    let worst = 0;
    let bright = 0;
    for (const [a, b] of [[2.5, 1.5], [-3, 2], [3.5, -2.5], [-2, -4], [1.5, 4], [-4.5, 0.8], [5, 1.2], [-1.6, 1.6]] as const) {
      // to the right on the screen: up × (towards the camera), for the camera on the side of the normal
      const right = [-Math.sin(angle), 0, -Math.cos(angle)] as const;
      const local = [a * right[0], b, a * right[2]] as const;
      const v = superposition(cpu.components, cpu.time(), [local[0] / perBohr, -local[2] / perBohr, local[1] / perBohr]);
      const g = Math.min(1, Math.sqrt((v[0] ** 2 + v[1] ** 2) / cpu.exposure()));
      const k = Math.round((Math.atan2(v[1], v[0]) / (2 * Math.PI) + 1) * 256) % 256;
      const x = Math.round(shot.width / 2 + a * unit - 0.5);
      const y = Math.round(shot.height / 2 - b * unit - 0.5);
      for (let c = 0; c < 3; c++) {
        const want = srgb(linear(lut[3 * k + c]!) * g);
        worst = Math.max(worst, Math.abs(shot.px[(y * shot.width + x) * shot.channels + c]! - want));
        bright = Math.max(bright, want);
      }
    }
    expect(bright, 'the points are not all dark, so the comparison means something').toBeGreaterThan(100);
    // of 255: half a pixel of position moves |ψ| by up to 1 % (2), a colour of the map is 1/256 of a turn (3), rounding (1). The 8 % of the cloud's
    // light that shines through the face stay below 1 at these points.
    expect(worst, `cut at ${angle} rad`).toBeLessThan(6);
  }
});

test('every preset runs without a drift past its limit, also backwards, without console errors', async ({ page }) => {
  const problems = watchConsole(page);
  for (const id of ['ground', 'beat', 'dumbbell', 'hybrid', 'shells', 'clover', 'ring', 'rydberg']) {
    await preset(page, id);
    await stepBy(page, 150);
    await page.waitForTimeout(300); // the sums over space are taken four times a second
    expect(await fw(page, (f) => f.diagnostics().filter((d) => d.drift !== undefined && !(d.drift <= d.limit!)).map((d) => d.label)), id).toEqual([]);
  }
  await page.keyboard.press('b');
  await stepBy(page, 150);
  await expect(page.locator('.timebar .clock')).toHaveText('t = 0.000 fs');
  expect(problems).toEqual([]);
});

test('mixing through the panel: n, share, add and remove, each one undo step', async ({ page }) => {
  await preset(page, 'beat');
  const before = await state(page);
  const second = page.locator('.group', { hasText: 'State 2' });
  await second.getByRole('button', { name: '3', exact: true }).click();
  expect((await state(page)).components[1]).toMatchObject({ n: 3, l: 1, m: 0 });
  expect(await value(page, 'beat-1-3')).toContain('light of 102.5 nm');
  await second.getByRole('button', { name: 's', exact: true }).click();
  expect(await value(page, 'beat-1-3')).toContain('no light');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await state(page)).toEqual(before);
  await page.getByRole('button', { name: 'Add a state' }).click();
  expect((await state(page)).components.map((c) => [c.n, c.l])).toEqual([[1, 0], [2, 1], [2, 0]]);
  await page.locator('.group', { hasText: 'State 1' }).getByRole('button', { name: 'Remove' }).click();
  expect((await state(page)).components.map((c) => [c.n, c.l])).toEqual([[2, 1], [2, 0]]);
  // a state that is already there is refused, and the panel shows what is true
  await page.locator('.group', { hasText: 'State 2' }).getByRole('button', { name: 'p', exact: true }).click();
  await expect.poll(() => toasts(page)).toContain('That state is already in the mixture.');
  expect((await state(page)).components.map((c) => [c.n, c.l])).toEqual([[2, 1], [2, 0]]);
});

test('measuring the energy stops the beat until R; looks need a fresh mixture', async ({ page }) => {
  await preset(page, 'beat');
  await stepBy(page, 200);
  await page.keyboard.press('x');
  await expect.poll(() => value(page, 'level')).toMatch(/^n = [12]$/);
  expect(['−13.61 eV', '−3.401 eV']).toContain(await value(page, 'energy'));
  expect(await value(page, 'mean')).toBe('0 nm');
  await page.keyboard.press('n');
  await expect.poll(() => toasts(page)).toContain('The energy was measured in this run. Press R to prepare the mixture again.');
  expect(await value(page, 'hits')).toBe('0');
  await page.keyboard.press('r');
  await page.keyboard.press('n');
  await expect.poll(() => value(page, 'hits')).toBe('100');
  expect(await value(page, 'energy')).toBe('−8.504 eV');
});

test('a reload continues exactly: moment, dots, measurement, cut and camera', async ({ page }) => {
  const problems = watchConsole(page);
  await preset(page, 'rydberg');
  await stepBy(page, 500);
  await page.keyboard.press('n');
  await page.keyboard.press('c');
  await fw(page, (f) => f.camera([3, 12, 14], [0, 1, 0]));
  await settle(page);
  const look = async (): Promise<unknown> => ({
    state: await state(page), clock: await page.locator('.timebar .clock').textContent(), mean: await value(page, 'mean'), hits: await value(page, 'hits'),
  });
  await page.waitForTimeout(1300); // an edit is kept after one second
  const want = await look();
  await page.reload();
  await waitState(page, 'mode');
  await settle(page);
  await expect.poll(look).toEqual(want);
  expect(problems).toEqual([]);
});

test('the red line: solved through the panel', async ({ page }) => {
  await page.evaluate(() => localStorage.removeItem('fieldwork.quantum.passed'));
  await page.reload();
  await waitState(page, 'mode');
  await fw(page, (f) => f.challenge('redline'));
  expect((await fw(page, (f) => f.challengeStatus()))!.passed).not.toContain('redline');
  await page.locator('.group', { hasText: 'State 1' }).getByRole('button', { name: '2', exact: true }).click();
  await page.locator('.group', { hasText: 'State 2' }).getByRole('button', { name: '3', exact: true }).click();
  const s = (await fw(page, (f) => f.challengeStatus()))!;
  expect(s.passed).toContain('redline');
  expect(await value(page, 'beat-2-3')).toContain('light of 656.1 nm');
  await expect.poll(() => toasts(page)).toContain('Challenge passed: The red line');
});

test('switching between the scenes keeps both as they were left, and a preset name alone finds its scene', async ({ page }) => {
  const problems = watchConsole(page);
  await preset(page, 'clover');
  const atom = await state(page);
  await page.getByRole('button', { name: 'Wave lab' }).click();
  await expect(page.locator('.scene-tabs .on')).toHaveText('Wave lab');
  await fw(page, (f) => f.preset('bowl'));
  await page.getByRole('button', { name: 'Atoms' }).click();
  await expect(page.locator('.scene-tabs .on')).toHaveText('Atoms');
  expect(await state(page)).toEqual(atom);
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await page.keyboard.press('l');
  await page.locator('.learn .lnav button', { hasText: 'Atoms are standing waves' }).click();
  await page.locator('.learn .tryit, .learn button').filter({ hasText: /^Open/ }).last().click();
  await waitState(page, 'mode');
  await expect(page.locator('.scene-tabs .on')).toHaveText('Atoms');
  expect((await state(page)).components.map((c) => [c.n, c.l])).toEqual([[1, 0], [2, 1]]);
  expect(problems).toEqual([]);
});

test('the button that is already lit leaves dots and time alone', async ({ page }) => {
  await preset(page, 'clover');
  await stepBy(page, 60);
  await page.keyboard.press('n');
  await expect.poll(() => value(page, 'hits')).toBe('100');
  await page.locator('.group', { hasText: 'State 1' }).getByRole('button', { name: '3', exact: true }).click();
  expect(await value(page, 'hits')).toBe('100');
  await expect(page.locator('.timebar .clock')).not.toHaveText(/= 0\.000/);
});

test('a new user can follow all six steps', async ({ page }) => {
  const guide = page.locator('.guide');
  if (!(await guide.isVisible())) await page.keyboard.press('g');
  await expect(guide).toBeVisible();
  await page.mouse.move(900, 500);
  await page.mouse.down();
  await page.mouse.move(960, 520, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('c');
  await page.locator('.group', { hasText: 'State 1' }).locator('.track').first().click({ position: { x: 60, y: 5 } });
  await page.mouse.move(900, 500);
  for (const key of ['n', 'x', 'r']) await page.keyboard.press(key);
  await expect(guide).toContainText('6 of 6');
  await expect(guide).toContainText('That is all you need');
});
