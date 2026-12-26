import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { CIRCLE_CHALLENGE_ORDER, CIRCLE_PRESET_ORDER, CIRCLE_PRESETS } from '../../src/modes/strings/sim/circleModel';
import { CIRCLE_REGION, CircleSim, type CircleSetup } from '../../src/modes/strings/sim/circleSim';
import { fw, stepBy, waitState } from './helpers';
import { call, camera, cursor, drag, enter, frames, hover, passed, past, progress, redo, run, settled, setup, toast, undo, values, type Px } from './tensors-helpers';

/** The hidden circle in the real app: tubes, ladder and diagram with the real mouse, undo, saves, reload, keys. */
test.describe.configure({ mode: 'parallel' });

const name = (page: Page, side: 0 | 1) => page.locator('.scene-label.side').nth(side);
const plain = (x: number): string => (Number.isInteger(x) ? String(x) : x.toFixed(2)).replace('-', '−');

/** A headless copy of what the app shows, at the same moment. */
async function circleSim(page: Page): Promise<CircleSim> {
  const s = new CircleSim(CIRCLE_REGION);
  expect(s.deserialize(await setup(page))).toEqual({ ok: true });
  expect(s.resume(await run(page))).toBe(true);
  return s;
}

/** Where a mass lies on the ladder: 0.42 units of height for one of α′·M², 4 in the middle. A little beside the numbers. */
const rung = async (page: Page, mass2: number): Promise<Px> => (await camera(page)).px([0.55, 0.42 * (mass2 - 4), 0]);
/** The front of a tube, away from its string and its column. */
const tube = async (page: Page, side: 0 | 1): Promise<Px> => (await camera(page)).px([(side === 0 ? -2.45 : 2.45) + 0.02, 0.42 * (10.3 - 4), 0]);
/** Where a radius lies in the diagram. */
async function radiusAt(page: Page, rho: number): Promise<Px> {
  const b = (await page.locator('.flat-view canvas').boundingBox())!;
  return { x: b.x + 30 + ((286 - 30) * Math.log(rho / 0.2)) / Math.log(25), y: b.y + 120 };
}

test('formulas, badge, legend, checks, names, note and explanation are there', async ({ page }) => {
  const problems = await enter(page, 'circle');
  await expect(page.locator('.topbar .badge')).toHaveText('ILLUSTRATION');
  for (const id of ['mass', 'condition', 'partner']) await expect(page.locator(`.formula [data-formula="${id}"] .katex`), id).not.toHaveCount(0);
  await expect(page.locator('.formula .katex-error')).toHaveCount(0);
  await expect(page.locator('.legend .legend-item', { hasText: 'Energy of the string' })).toContainText('winding');
  await expect.poll(async () => Object.keys(await values(page))).toEqual(['mass', 'ladders', 'energy', 'slide', 'speed']);
  await expect(name(page, 0)).toHaveText('Circle: R = 1.25 √α′momentum 1 · winding 2');
  await expect(name(page, 1)).toHaveText('Partner: R = 0.80 √α′momentum 2 · winding 1');
  await expect(page.locator('.flat-view')).toContainText('α′M² = 6.89');
  await expect(page.locator('.mode-note')).toContainText('No experiment has confirmed it so far.');
  await page.keyboard.press('i');
  await expect(page.locator('.info h2')).toHaveText('A hidden circle');
  for (const depth of ['Equation', 'Derivation', 'Intuition']) {
    await page.locator('.info .depth').getByRole('button', { name: depth }).click();
    await expect(page.locator('.info .katex-error')).toHaveCount(0);
  }
  await page.keyboard.press('i');
  expect(problems).toEqual([]);
});

test('every preset runs without a check past its limit, and both sides are named', async ({ page }) => {
  const problems = await enter(page, 'circle');
  for (const id of CIRCLE_PRESET_ORDER) {
    await call(page, 'preset', id);
    const { rho, n, w } = CIRCLE_PRESETS[id]!;
    await expect(name(page, 0), id).toHaveText(`Circle: R = ${plain(rho)} √α′momentum ${n} · winding ${w}`);
    await expect(name(page, 1), id).toHaveText(`Partner: R = ${plain(1 / rho)} √α′momentum ${w} · winding ${n}`);
    for (let k = 1; k <= 3; k++) {
      await stepBy(page, 700);
      expect(await past(page), `${id}, step ${700 * k}`).toEqual([]);
    }
    await expect(page.locator('.diag-row.warn'), id).toHaveCount(0);
    await expect(page.locator('.formula .katex-error'), id).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('a press on a rung takes a state with this mass, again and again another one', async ({ page }) => {
  const problems = await enter(page, 'circle');
  await call(page, 'preset', 'special');
  await settled(page);
  const before = await setup(page);
  // at R = √α′: no mass, for (±1, ±1), (±2, 0), (0, ±2) and (0, 0) with a pair of vibrations
  const at = await rung(page, 0);
  const seen = new Set<string>();
  for (let i = 0; i < 9; i++) {
    await hover(page, at, 'pointer');
    if (i === 0) await expect(page.locator('.probe')).toContainText('α′M² = 0');
    await page.mouse.click(at.x, at.y);
    const { n, w, more } = await setup<CircleSetup>(page);
    seen.add([n, w, more].join());
    expect((await circleSim(page)).mass2()).toBe(0);
  }
  expect([...seen].sort()).toEqual(['-1,-1,0', '-1,1,0', '-2,0,0', '0,-2,0', '0,0,1', '0,2,0', '1,-1,0', '1,1,0', '2,0,0']);
  for (let i = 0; i < 8; i++) await page.keyboard.press('ControlOrMeta+z');
  await undo(page, before);
  // another height, another mass
  for (const mass2 of [-4, -3, 5]) {
    const p = await rung(page, mass2);
    await page.mouse.move(p.x, p.y);
    await expect(page.locator('.probe')).toContainText(`α′M² = ${plain(mass2)}`);
    await page.mouse.click(p.x, p.y);
    expect((await circleSim(page)).mass2()).toBeCloseTo(mass2, 12);
    await settled(page);
  }
  // between two rungs nothing happens, and the ladder can be hidden
  const now = await setup(page);
  const gap = await rung(page, -1.5);
  await page.mouse.move(gap.x, gap.y);
  await expect.poll(() => cursor(page)).toBe('');
  await page.mouse.click(gap.x, gap.y);
  expect(await setup(page)).toEqual(now);
  await page.locator('.toggle', { hasText: 'Ladder of masses' }).click();
  await page.mouse.move(at.x, at.y);
  await frames(page);
  await expect.poll(() => cursor(page)).toBe('');
  expect(problems).toEqual([]);
});

test('a tube is dragged wider and its partner gets narrower, with one undo step', async ({ page }) => {
  const problems = await enter(page, 'circle');
  const before = await setup<CircleSetup>(page);
  const rho = async (): Promise<number> => (await setup<CircleSetup>(page)).rho;
  const mass = (await circleSim(page)).mass2();
  // 170 pixels make it e times as wide
  const a = await tube(page, 0);
  await drag(page, a, { x: a.x + 85, y: a.y });
  const wide = await setup<CircleSetup>(page);
  expect(Math.abs(wide.rho / (before.rho * Math.sqrt(Math.E)) - 1)).toBeLessThan(0.005); // three digits
  expect((await circleSim(page)).mass2()).toBeGreaterThan(mass);
  await expect(name(page, 1)).toContainText(`R = ${(1 / wide.rho).toFixed(2)} √α′`);
  // the partner to the right: now it grows
  await settled(page);
  const b = await tube(page, 1);
  await drag(page, b, { x: b.x + 85, y: b.y });
  expect(Math.abs((await rho()) / before.rho - 1)).toBeLessThan(0.01);
  // near its own partner it stays there
  await settled(page);
  const c = await tube(page, 0);
  await drag(page, c, { x: c.x - 170 * Math.log(1.25) + 2, y: c.y });
  expect(await rho()).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await undo(page, before);
  await redo(page, wide);
  // a press alone changes nothing, and beside the tubes the view turns
  await settled(page);
  const d = await tube(page, 0);
  await page.mouse.click(d.x, d.y);
  expect(await setup(page)).toEqual(wide);
  const pose = (await camera(page)).position;
  await drag(page, { x: 420, y: 420 }, { x: 460, y: 420 });
  expect((await camera(page)).position).not.toEqual(pose);
  expect(await setup(page)).toEqual(wide);
  expect(problems).toEqual([]);
});

test('the diagram sets the radius, and the string goes on from where it is', async ({ page }) => {
  const problems = await enter(page, 'circle');
  await stepBy(page, 900);
  const before = await setup<CircleSetup>(page);
  const [from, to] = [await radiusAt(page, 1.25), await radiusAt(page, 3)];
  const angle = (await circleSim(page)).place(0, 0).angle;
  await drag(page, from, to);
  const { rho } = await setup<CircleSetup>(page);
  expect(Math.abs(Math.log(rho / 3))).toBeLessThan(Math.log(25) / 256); // one pixel
  expect(Math.abs((await circleSim(page)).place(0, 0).angle - angle)).toBeLessThan(1e-9);
  await expect(page.locator('.flat-view')).toContainText(`R = ${plain(rho)}`);
  const one = await radiusAt(page, 1);
  await page.mouse.click(one.x + 3, one.y);
  expect((await setup<CircleSetup>(page)).rho).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await undo(page, before);
  expect(problems).toEqual([]);
});

test('changing sides: the same masses, everything else exchanged', async ({ page }) => {
  const problems = await enter(page, 'circle');
  await stepBy(page, 500);
  const before = await setup<CircleSetup>(page);
  const same = ['mass', 'ladders', 'energy', 'slide'] as const;
  const pick = (v: Record<string, string>): string[] => same.map((k) => v[k]!);
  const first = await values(page);
  await page.keyboard.press('t');
  const swapped = await setup<CircleSetup>(page);
  expect([swapped.rho, swapped.n, swapped.w]).toEqual([1 / before.rho, before.w, before.n]);
  await expect(name(page, 0)).toHaveText('Circle: R = 0.80 √α′momentum 2 · winding 1');
  await expect.poll(async () => pick(await values(page))).toEqual(pick(first));
  expect((await values(page)).speed).toBe(first.speed!.split(' and ').reverse().join(' and '));
  await page.locator('.rail').getByRole('button', { name: 'Change sides' }).click();
  await expect.poll(async () => (await setup<CircleSetup>(page)).n).toBe(before.n);
  await undo(page, swapped);
  await undo(page, before);
  expect(problems).toEqual([]);
});

test('sliders, and the numbers in the formulas', async ({ page }) => {
  const problems = await enter(page, 'circle');
  const set = async (label: string, key: string, times = 1): Promise<void> => {
    await page.getByRole('slider', { name: label, exact: true }).focus();
    for (let i = 0; i < times; i++) await page.keyboard.press(key);
  };
  await set('Winding', 'ArrowLeft', 5);
  await set('Momentum', 'End');
  await set('Further vibrations', 'ArrowRight', 2);
  const s = await setup<CircleSetup>(page);
  expect([s.n, s.w, s.more]).toEqual([4, -3, 2]);
  await expect(name(page, 0)).toContainText('momentum 4 · winding −3');
  await expect(page.locator('.formula [data-formula="condition"]')).toContainText('2−14');
  await expect(page.locator('.formula .katex-error')).toHaveCount(0);
  // above the top of the ladder: held there, with an arrow
  await expect(page.locator('.scene-label.own')).toHaveText(/^α′M² = [\d.]+ ↑$/);
  const b = (await page.locator('.formula [data-param="rho"]').first().boundingBox())!;
  await drag(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: b.x + b.width / 2 + 60, y: b.y + b.height / 2 });
  expect((await setup<CircleSetup>(page)).rho).toBeGreaterThan(s.rho);
  expect(problems).toEqual([]);
});

test('both challenges can be solved, not by the ladder', async ({ page }) => {
  const problems = await enter(page, 'circle');
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of CIRCLE_CHALLENGE_ORDER) {
    await call(page, 'challenge', id);
    await stepBy(page, 600);
    expect(await passed(page), id).toEqual([]);
    expect(await progress(page), id).not.toBe('');
  }
  await settled(page);
  const at = await rung(page, 0);
  await page.mouse.click(at.x, at.y);
  await toast(page, 'In a challenge you find it yourself.');
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('slider', { name: 'Momentum', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('slider', { name: 'Further vibrations', exact: true }).focus();
  await page.keyboard.press('Home');
  expect(await passed(page)).toEqual([]);
  const one = await radiusAt(page, 1);
  await page.mouse.click(one.x, one.y);
  await expect.poll(() => passed(page)).toEqual(['massless']);
  await toast(page, 'Challenge passed');
  await call(page, 'challenge', 'own');
  await settled(page);
  const a = await tube(page, 0);
  await drag(page, a, { x: a.x - 170 * Math.log(2.6), y: a.y });
  await expect.poll(() => passed(page)).toEqual(['massless', 'own']);
  expect(problems).toEqual([]);
});

test('a saved file and a reload continue exactly', async ({ page }) => {
  page.on('filechooser', () => undefined); // see saves.spec.ts
  const problems = await enter(page, 'circle');
  await call(page, 'preset', 'crown');
  await stepBy(page, 333);
  await page.keyboard.press('t');
  await page.locator('.toggle', { hasText: 'What the mass is made of' }).click();
  await stepBy(page, 120);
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
  await call(page, 'preset', 'wide');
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

test('keys that belong to the program still work, and time runs both ways', async ({ page }) => {
  const problems = await enter(page, 'circle');
  const step = async (): Promise<number> => (await run<{ stepIndex: number }>(page)).stepIndex;
  await page.keyboard.press('Space');
  await expect.poll(step).toBeGreaterThan(200);
  await page.keyboard.press('b');
  const there = await step();
  await expect.poll(step).toBeLessThan(there);
  await page.keyboard.press('b');
  await page.keyboard.press('Space');
  await page.keyboard.press('r');
  await expect.poll(step).toBe(0);
  await fw(page, (f) => f.ui.formula(true));
  expect(problems).toEqual([]);
});
