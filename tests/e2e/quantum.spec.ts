import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, watchConsole, type FW } from './helpers';
import { changed, dump, MIN_CHANGED, settled, type Shot } from './pixels';

/** The wave lab (Quantum mode) in the real app: tools with the real mouse, measuring, saving, time. */
test.describe.configure({ mode: 'parallel' });

interface Packet {
  x: number;
  y: number;
  sigma: number;
  kx: number;
  ky: number;
}
interface Setup {
  packets: Packet[];
  shapes: { kind: string; value: number }[];
  edge: boolean;
}
const PRESETS = ['slits', 'tunnel', 'bowl', 'corral', 'crossing', 'free'];

const setup = (page: Page): Promise<Setup> => fw(page, (f) => f.serialize()) as Promise<Setup>;
const preset = (page: Page, id: string): Promise<void> => page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.preset(p), id);
const settle = (page: Page): Promise<unknown> => page.waitForFunction(() => (window as unknown as { __fieldwork: FW }).__fieldwork.settled());
/** Diagnostic values by id, of the state as it is now. */
async function values(page: Page): Promise<Record<string, string>> {
  await settle(page);
  return fw(page, (f) => Object.fromEntries(f.diagnostics().map((d) => [d.id, d.value])));
}
const number = (s: string): number => Number.parseFloat(s.replace('−', '-').replaceAll(',', ''));
/** The clock on the transport bar in fs; it is refreshed ten times per second. */
async function femtoseconds(page: Page): Promise<number> {
  await page.waitForTimeout(150);
  return number(/t = ([−\d.]+)/.exec((await page.locator('.timebar .clock').textContent()) ?? '')![1]!);
}
const toast = (page: Page, text: string | RegExp) => expect(page.locator('.toast', { hasText: text }).first()).toBeVisible();

/**
 * Straight down on the sheet, so that screen and sheet differ by a scale only. A camera 40 units up with a 42° field shows
 * 2·40·tan 21° units over the 900 px of the window, and a nm is half a unit. y of the sheet points up on the screen.
 */
const PX_PER_NM = (0.5 * 900) / (2 * 40 * Math.tan((21 * Math.PI) / 180));
const screen = (x: number, y: number): [number, number] => [Math.round(800 + x * PX_PER_NM), Math.round(450 - y * PX_PER_NM)];
const sheet = (px: number, py: number): [number, number] => [(px - 800) / PX_PER_NM, (450 - py) / PX_PER_NM];
const fromAbove = (page: Page): Promise<void> => fw(page, (f) => f.camera([0, 40, 0.001], [0, 0, 0]));

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
}

/**
 * The settled scene. The brightness scale follows the largest |ψ|² with a time constant of 0.25 s: 2 s leave e⁻⁸ of a step, enough
 * for a limit of MIN_CHANGED. Comparing for no difference at all needs 5 s (e⁻²⁰): with 2 s, a few pixels at steep edges differ.
 */
async function picture(page: Page, follow = 2000): Promise<Shot> {
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
  await page.mouse.move(10, 890); // no brush circle and no probe
  await settle(page);
  await page.waitForTimeout(follow);
  return settled(page);
}

async function enter(page: Page, quality: 'low' | 'high' = 'low'): Promise<void> {
  await open(page);
  await fw(page, quality === 'low' ? (f) => f.quality('low') : (f) => f.quality('high'));
  await enterMode(page, 'quantum');
  await fw(page, (f) => (f.clock.paused.value = true));
}

test('every preset runs 300 steps without a drift past its limit', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  for (const id of PRESETS) {
    await preset(page, id);
    await stepBy(page, 300, 100);
    await settle(page);
    const d = await fw(page, (f) => f.diagnostics());
    expect(d.filter((x) => x.drift !== undefined).map((x) => x.id), id).toContain('probability');
    expect(d.filter((x) => x.drift !== undefined && !(Math.abs(x.drift) <= x.limit!)).map((x) => x.label), id).toEqual([]);
  }
  expect(problems).toEqual([]);
});

test('launching with the mouse: one packet where the drag says, one undo step; Shift adds a second', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'free');
  await fromAbove(page);
  const old = (await setup(page)).packets;
  await page.keyboard.press('2');
  const from = screen(-4, 3);
  const to = screen(2, 8);
  await drag(page, from, to);
  const [x, y] = sheet(...from);
  const [x1, y1] = sheet(...to);
  const packets = (await setup(page)).packets;
  expect(packets).toHaveLength(1);
  // one pixel is 0.068 nm: the tolerance is the grid of the mouse
  const px = 1 / PX_PER_NM;
  const p = packets[0]!;
  expect(Math.abs(p.x - x)).toBeLessThan(px);
  expect(Math.abs(p.y - y)).toBeLessThan(px);
  // the arrow: k in /nm is as long as the drag in nm
  expect(Math.abs(p.kx - (x1 - x))).toBeLessThan(px);
  expect(Math.abs(p.ky - (y1 - y))).toBeLessThan(px);
  expect(Math.abs(Math.hypot(p.kx, p.ky) - Math.hypot(x1 - x, y1 - y))).toBeLessThan(px);

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await setup(page)).packets).toEqual(old);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await setup(page)).packets).toEqual(packets);

  await page.keyboard.down('Shift');
  await drag(page, screen(5, -5), screen(2, -5));
  await page.keyboard.up('Shift');
  const two = (await setup(page)).packets;
  expect(two).toHaveLength(2);
  expect(two[0]).toEqual(p);
  expect(two[1]!.kx).toBeLessThan(-2.8);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await setup(page)).packets).toEqual(packets);
  expect(problems).toEqual([]);
});

test('painting and erasing while the wave runs: shapes are saved, each stroke is one undo step, the wave runs on', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'free');
  await fromAbove(page);
  await fw(page, (f) => (f.clock.paused.value = false));
  await page.waitForTimeout(500);
  let t = await femtoseconds(page);
  expect(t).toBeGreaterThan(0);
  const strokes: [key: string, y: number, sign: number][] = [['3', 8, 1], ['4', -8, -1], ['5', 8, 0]];
  for (const [i, [key, y, sign]] of strokes.entries()) {
    await page.keyboard.press(key);
    await drag(page, screen(6, y), screen(10, y));
    const shapes = (await setup(page)).shapes;
    expect(shapes, `after stroke ${i + 1}`).toHaveLength(i + 1);
    expect(Math.sign(shapes[i]!.value)).toBe(sign);
    const now = await femtoseconds(page);
    expect(now, 'the wave was not started again').toBeGreaterThan(t);
    t = now;
  }
  for (const left of [2, 1, 0]) {
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await setup(page)).shapes.length).toBe(left);
  }
  expect(await femtoseconds(page), 'Undo of a wall does not rewind the wave').toBeGreaterThanOrEqual(t);
  expect(problems).toEqual([]);
});

test('dragging with "Look", or beside the sheet with any tool, turns the camera and leaves the setup alone', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'free');
  const before = JSON.stringify(await setup(page));
  // the orbit's damping goes on for a while after a drag: 90 frames leave 0.92⁹⁰ = 0.05 % of the turn
  const rest = async (): Promise<Shot> => {
    await page.mouse.move(10, 890); // no brush circle and no probe
    await page.waitForTimeout(1500);
    return settled(page);
  };
  for (const key of ['1', '2', '3', '4', '5']) {
    await fromAbove(page);
    await page.keyboard.press(key);
    const start = await rest();
    // "Look" drags on the sheet; the others beside it: x = 27 nm, the sheet ends at 24
    const from = key === '1' ? screen(0, 0) : screen(27, 14);
    await drag(page, from, [from[0] - 90, from[1] + 90]);
    expect(changed(await rest(), start), `tool ${key}: the view turns`).toBeGreaterThan(MIN_CHANGED);
    expect(JSON.stringify(await setup(page)), `tool ${key}`).toBe(before);
  }
  expect(problems).toEqual([]);
});

test('measuring collapses the wave; 100 runs are refused until R, then add dots and leave the wave alone', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'free');
  // by t = 4.7 the packet has spread from σ = 0.9 nm to 2.8 nm, so its peak is low
  await stepBy(page, 1200);
  const wide = number((await values(page)).peak!);
  await page.keyboard.press('x');
  await expect.poll(async () => (await values(page)).hits).toBe('1');
  const after = await values(page);
  // the detector (0.6 nm) leaves a variance of 1/(1/2.8² + 1/0.6²) = 0.34 nm² instead of 7.6: 20 times the peak, roughly
  expect(number(after.peak!)).toBeGreaterThan(5 * wide);
  expect(after.probability).toBe('100.0 % + 0.0 %');

  await page.keyboard.press('n');
  await toast(page, 'You have measured this wave');
  expect((await values(page)).hits).toBe('1');

  await page.keyboard.press('r');
  await stepBy(page, 600);
  const wave = await values(page);
  const t = await femtoseconds(page);
  await page.keyboard.press('n');
  await expect.poll(async () => (await values(page)).hits).toBe('101');
  expect(await values(page)).toEqual({ ...wave, hits: '101' });
  expect(await femtoseconds(page)).toBe(t);
  expect(problems).toEqual([]);
});

test('tunnelling: the run and the formula agree within 5 points', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'tunnel');
  // t = 5.5: the middle has gone from −9 to 15 nm, so all of the packet has met the wall at 0 and what got through is past x = 2
  await stepBy(page, 1400);
  const v = await values(page);
  // the allowance of 5 points is the task's: a wall of whole cells and the grid shift T by a few percent (note in the info panel)
  expect(Math.abs(number(v.through!) - number(v.formula!)), `${v.through} against ${v.formula}`).toBeLessThan(5);
  expect(number(v.through!)).toBeGreaterThan(1);
  expect(problems).toEqual([]);
});

test('leaving to the main menu and reloading continue exactly, dots included', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page, 'high');
  await preset(page, 'slits');
  await stepBy(page, 800);
  await page.keyboard.press('n');
  await expect.poll(async () => (await values(page)).hits).toBe('100');
  const want = { setup: await setup(page), values: await values(page), t: await femtoseconds(page), picture: await picture(page, 5000) };
  const same = async (name: string): Promise<void> => {
    expect(await setup(page)).toEqual(want.setup);
    await expect.poll(() => femtoseconds(page)).toBe(want.t);
    expect(await values(page)).toEqual(want.values);
    expect(await fw(page, (f) => f.clock.paused.value), 'still paused').toBe(true);
    const got = await picture(page, 5000);
    dump(`quantum-${name}`, got);
    expect(changed(got, want.picture), 'share of the view that differs').toBe(0);
  };
  dump('quantum-before', want.picture);
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterMode(page, 'quantum');
  await same('back');
  await page.reload();
  await waitState(page, 'mode');
  await same('reloaded');
  // and it goes on: 100 more runs are the same ones the unsaved scene would have drawn
  await page.keyboard.press('n');
  await expect.poll(async () => (await values(page)).hits).toBe('200');
  expect(problems).toEqual([]);
});

test('a share link holds the setup and starts at t = 0', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'tunnel');
  await stepBy(page, 400);
  await page.keyboard.press('n');
  await page.keyboard.press('l');
  await toast(page, 'Share link copied: it holds the setup and starts from the beginning');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('?s=');
  const other = await context.newPage();
  const more = watchConsole(other);
  await open(other, link.slice(link.indexOf('#')));
  await waitState(other, 'mode');
  await fw(other, (f) => (f.clock.paused.value = true));
  // the same packets, walls, edge and detector; the clock and the dots are not part of a link
  expect(await setup(other)).toEqual(await setup(page));
  await other.keyboard.press('r');
  await expect.poll(() => femtoseconds(other)).toBe(0);
  expect((await values(other)).hits).toBe('0');
  expect([...problems, ...more]).toEqual([]);
});

test('a link opens at t = 0 without any key press', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'tunnel');
  const encoded = (await page.evaluate(`(async () => (await import('/src/app/router.ts')).encodeState(window.__fieldwork.serialize()))()`)) as string;
  await preset(page, 'free');
  await stepBy(page, 400);
  await page.evaluate((h) => (location.hash = h), `#/quantum/waves?s=${encoded}`);
  await expect.poll(async () => (await setup(page)).shapes.length).toBe(1);
  await expect.poll(() => femtoseconds(page)).toBe(0);
  // also when the link holds the packets that are running here already
  await fw(page, (f) => f.deserialize({ ...(f.serialize() as object), resolution: 1 }));
  await stepBy(page, 200);
  expect(await femtoseconds(page)).toBeGreaterThan(0);
  await page.evaluate((h) => (location.hash = h), `#/quantum/waves?s=${encoded}`);
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await expect.poll(() => femtoseconds(page)).toBe(0);
  expect(problems).toEqual([]);
});

test('time runs back only without the absorbing edge, and 200 steps back give the starting wave', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page, 'high');
  await preset(page, 'tunnel');
  await page.keyboard.press('b');
  await toast(page, /^Not reversible/);
  expect(await fw(page, (f) => f.clock.reverse.value)).toBe(false);

  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByText('Absorbing edge', { exact: true }).last().click();
  await expect.poll(async () => (await setup(page)).edge).toBe(false);
  const start = { values: await values(page), picture: await picture(page) };
  await stepBy(page, 200);
  expect(changed(await picture(page), start.picture), 'the wave has moved').toBeGreaterThan(MIN_CHANGED);
  await page.keyboard.press('b');
  expect(await fw(page, (f) => f.clock.reverse.value)).toBe(true);
  await stepBy(page, 200);
  expect(await femtoseconds(page)).toBe(0);
  expect(await values(page)).toEqual(start.values);
  const back = await picture(page);
  dump('quantum-start', start.picture);
  dump('quantum-back', back);
  // the wave differs by 32-bit rounding only, far below one grey level
  expect(changed(back, start.picture)).toBeLessThan(MIN_CHANGED);
  expect(problems).toEqual([]);
});

test('changing the quality while it runs changes no number', async ({ page }) => {
  const problems = watchConsole(page);
  await enter(page);
  await preset(page, 'slits');
  await stepBy(page, 500);
  const want = await values(page);
  for (const q of ['high', 'ultra', 'medium', 'low'] as const) {
    await page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.quality(p), q);
    await page.waitForTimeout(200);
    expect(await values(page), q).toEqual(want);
  }
  // the same run with the quality switched in the middle gives the same numbers
  await stepBy(page, 300);
  const switched = await values(page);
  await page.keyboard.press('r');
  await stepBy(page, 800);
  const straight = await values(page);
  expect(switched).toEqual(straight);
  expect(problems).toEqual([]);
});
