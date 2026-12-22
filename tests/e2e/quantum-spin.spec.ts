import { expect, test, type Page } from '@playwright/test';
import { fw, open, stepBy, waitState, watchConsole, type FW } from './helpers';

/** The spin scene in the real app: dragging its arrows, pulses, measuring, saving. */

test.describe.configure({ mode: 'parallel' });

type V3 = [number, number, number];
interface State { start: V3; b0: V3; axis: V3; drive: { b1: number; mhz: number; length: number; always: boolean } }
const state = (page: Page): Promise<State> => fw(page, (f) => f.serialize()) as Promise<State>;
const value = (page: Page, id: string): Promise<string> => page.evaluate((i) => (window as unknown as { __fieldwork: FW }).__fieldwork.diagnostics().find((d) => d.id === i)?.value ?? '', id);
const preset = (page: Page, id: string): Promise<void> => page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.preset(p), id);
const label = (page: Page, text: string | RegExp) => page.locator('.scene-label', { hasText: text });

/** Drag what a label names: its text stands `below` pixels above the point that is grabbed. */
async function dragLabel(page: Page, text: string | RegExp, below: number, by: [number, number]): Promise<void> {
  const box = (await label(page, text).first().boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2 + below] as const;
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + by[0], at[1] + by[1], { steps: 8 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await open(page, '#/quantum/spin');
  await waitState(page, 'mode');
  await fw(page, (f) => (f.clock.paused.value = true));
  await fw(page, (f) => f.quality('low'));
});

test('every preset opens without a message in the console, with its checks inside their limits', async ({ page }) => {
  const problems = watchConsole(page);
  for (const id of ['precession', 'detuned', 'sideways', 'sterngerlach', 'resonance']) {
    await preset(page, id);
    await stepBy(page, 400);
    const bad = await fw(page, (f) => f.diagnostics().filter((d) => d.drift !== undefined && d.limit !== undefined && Math.abs(d.drift) > d.limit).map((d) => d.id));
    expect(bad, id).toEqual([]);
  }
  expect(await value(page, 'down')).toBe('3.1 %'); // sin²(½·γ·0.1 mT·20 ns)
  expect(problems).toEqual([]);
});

test('field, axis and spin follow the pointer; Undo takes a drag back', async ({ page }) => {
  await preset(page, 'precession');
  await fw(page, (f) => f.ui.collapse(true));
  await dragLabel(page, 'B₀', 16, [120, 60]);
  const turned = await state(page);
  expect(turned.b0[0]).toBeGreaterThan(0.2);
  expect(turned.b0[2]).toBeLessThan(1);
  await dragLabel(page, /^\+/, 18, [150, 90]);
  const axis = (await state(page)).axis;
  expect(axis[0]).toBeGreaterThan(0.2);
  expect(Math.hypot(...axis)).toBeCloseTo(1, 12);
  expect((await state(page)).start, 'the spin stayed').toEqual(turned.start);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await state(page)).axis).toEqual([0, 0, 1]);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await state(page)).b0).toEqual([0, 0, 1]);
});

test('a dragged field near an axis snaps to it, and is then exactly along it', async ({ page }) => {
  await fw(page, (f) => f.ui.collapse(true));
  await dragLabel(page, 'B₀', 16, [3, 30]);
  const { b0 } = await state(page);
  expect(b0.slice(0, 2)).toEqual([0, 0]);
  expect(b0[2]).toBeGreaterThan(0.3);
  expect(b0[2]).toBeLessThan(1);
});

test('measuring: the tally shows up while it fits, and the spin points along the answer', async ({ page }) => {
  await preset(page, 'sterngerlach');
  await page.keyboard.press('n');
  await expect(label(page, /found/)).toHaveCount(2);
  const [up, down] = (await value(page, 'tally')).split(' / ').map(Number) as [number, number];
  expect(up + down).toBe(100);
  expect(up).toBeGreaterThan(25); // five standard errors around 50
  expect(up).toBeLessThan(75);
  await page.keyboard.press('x');
  await expect(label(page, /found/)).toHaveCount(0);
  const first = await value(page, 'results');
  for (let i = 0; i < 3; i++) await page.keyboard.press('x');
  expect(await value(page, 'results')).toBe([first, first, first, first].join(' '));
  await expect(label(page, first === '+' ? /^\+ 100 %/ : /^− 100 %/)).toHaveCount(1);
});

test('the flip: in step and long enough, sent with T', async ({ page }) => {
  await page.evaluate(() => localStorage.removeItem('fieldwork.quantum.passed'));
  await page.reload();
  await waitState(page, 'mode');
  await fw(page, (f) => (f.clock.paused.value = true));
  await fw(page, (f) => f.challenge('flip'));
  const status = () => fw(page, (f) => f.challengeStatus()!);
  await page.keyboard.press('t');
  await stepBy(page, 1300);
  expect((await status()).progress).toContain('pulse over');
  expect((await status()).passed).not.toContain('flip');
  await page.keyboard.press('r');
  await page.locator('.group', { hasText: 'Turning field' }).locator('.slider', { hasText: 'Frequency' }).locator('.val').click();
  await page.keyboard.type('28.02');
  await page.keyboard.press('Enter');
  await page.locator('.group', { hasText: 'Turning field' }).locator('.slider', { hasText: 'Length of a pulse' }).locator('.val').click();
  await page.keyboard.type('178');
  await page.keyboard.press('Enter');
  await page.keyboard.press('t');
  await stepBy(page, 3600);
  expect((await status()).passed).toContain('flip');
});

test('a spin in the middle of a pulse goes on after a reload', async ({ page }) => {
  await preset(page, 'precession');
  await page.keyboard.press('t');
  await stepBy(page, 700);
  await page.keyboard.press('n');
  const read = async (): Promise<unknown> => ({
    clock: await page.locator('.timebar .clock').textContent(), state: await state(page), checks: await Promise.all(['norm', 'energy', 'down', 'tally'].map((id) => value(page, id))),
  });
  await page.waitForTimeout(1300); // an edit is kept after one second
  const before = await read();
  await page.reload();
  await waitState(page, 'mode');
  await expect.poll(read).toEqual(before);
  await expect(label(page, 'B₁')).toHaveCount(1); // 35 ns into a pulse of 100 ns
  await stepBy(page, 1400);
  await expect(label(page, 'B₁')).toHaveCount(0);
});

test('seen from the turning field, the field that the spin feels is the pink one alone', async ({ page }) => {
  await stepBy(page, 800);
  await page.locator('.group', { hasText: 'Picture' }).getByText('Turn with the pink field').first().click();
  await expect(label(page, 'felt here: 0.10 mT')).toHaveCount(1);
  await preset(page, 'resonance');
  await expect(label(page, 'felt here')).toHaveCount(0);
});

test('without a field there is no handle in the middle: a drag from there turns the view only', async ({ page }) => {
  await preset(page, 'sterngerlach');
  await fw(page, (f) => f.ui.collapse(true));
  const before = await state(page);
  await page.mouse.move(800, 450); // the middle of the sphere
  await page.mouse.down();
  await page.mouse.move(900, 500, { steps: 6 });
  await page.mouse.up();
  expect(await state(page)).toEqual(before);
});

test('a pulse is refused with a reason while time runs backwards', async ({ page }) => {
  await stepBy(page, 100);
  await fw(page, (f) => (f.clock.reverse.value = true));
  await page.locator('.group', { hasText: 'Turning field' }).getByRole('button', { name: 'In pulses' }).click();
  await page.keyboard.press('t');
  await expect(page.locator('.toast', { hasText: 'Time is running backwards' }).first()).toBeVisible();
  await fw(page, (f) => (f.clock.reverse.value = false));
  await page.keyboard.press('t');
  await expect(label(page, 'B₁')).toHaveCount(1);
});

test('the frequency in step follows the field, and says when there is none', async ({ page }) => {
  await preset(page, 'precession');
  expect(await value(page, 'instep')).toBe('28.02 MHz');
  const size = page.locator('.group', { hasText: 'Static field' }).locator('.slider', { hasText: 'Size' }).locator('.val');
  await size.click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  expect(await value(page, 'instep')).toBe('56.05 MHz');
  await preset(page, 'sideways');
  expect(await value(page, 'instep')).toBe('–');
});

test('a new user can follow all six steps', async ({ page }) => {
  const guide = page.locator('.guide');
  if (!(await guide.isVisible())) await page.keyboard.press('g');
  await expect(guide).toBeVisible();
  await page.mouse.move(700, 760);
  await page.mouse.down();
  await page.mouse.move(720, 765, { steps: 5 });
  await page.mouse.up();
  await dragLabel(page, 'B₀', 16, [80, 40]);
  for (const key of ['t', 'n', 'x', 'r']) await page.keyboard.press(key);
  await expect(guide).toContainText('6 of 6');
  await expect(guide).toContainText('That is all you need');
});
