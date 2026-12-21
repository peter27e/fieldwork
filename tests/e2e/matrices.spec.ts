import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, watchConsole, type FW } from './helpers';

/** Matrices mode in the real app: editing through the scene and the panels, saving, and the challenges. */

interface State {
  factors: number[][];
  objects: { id: string; kind: string; center?: number[] }[];
  view: { reading: string };
}
const state = (page: Page): Promise<State> => fw(page, (f) => f.serialize()) as Promise<State>;
const edit = (page: Page, factors: number[][]): Promise<void> =>
  page.evaluate((fs) => {
    const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
    f.deserialize({ ...(f.serialize() as object), factors: fs });
  }, factors);
const toasts = (page: Page): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? ''));

/** Screen position of a labelled tip: labels float 14 px above it. */
async function tip(page: Page, text: string): Promise<{ x: number; y: number }> {
  const b = (await page.locator('.scene-label', { hasText: text }).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 + 14 };
}

test.describe.configure({ mode: 'parallel' });

test.beforeEach(async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.removeItem('fieldwork.matrices.passed'));
  await fw(page, (f) => f.quality('low'));
  await enterMode(page, 'matrices');
});

test('presets, both readings and leaving again, without console errors', async ({ page }) => {
  const problems = watchConsole(page);
  for (const id of ['identity', 'shear', 'stretch', 'rotation', 'reflection', 'flatten', 'spiral', 'saddle', 'noncommuting']) {
    await page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.preset(p), id);
    await stepBy(page, 200, 50); // half-way stages too: a reflection passes through det = 0
    await page.keyboard.press('v');
    await stepBy(page, 100, 50);
    const bad = await fw(page, (f) => f.diagnostics().filter((d) => d.drift !== undefined && !(d.drift <= d.limit!)).map((d) => d.label));
    expect(bad, id).toEqual([]);
  }
  await fw(page, (f) => f.home());
  await page.waitForTimeout(500);
  expect(problems).toEqual([]);
});

test('dragging the tip of A·e₁ changes the first column only, as one undo step', async ({ page }) => {
  await fw(page, (f) => f.preset('identity'));
  await stepBy(page, 200, 200);
  const from = await tip(page, 'A·e₁');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y - 80, { steps: 4 });
  await page.mouse.up();
  const A = (await state(page)).factors[0]!;
  expect(A[0]).toBeGreaterThan(1.2);
  expect(A[3]).toBeGreaterThan(0.3);
  expect([A[1], A[2], A[4], A[5], A[6], A[7], A[8]]).toEqual([0, 0, 1, 0, 0, 0, 1]);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await state(page)).factors[0]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test('typing into the matrix: numbers are taken, anything else is refused with the reason', async ({ page }) => {
  const cell = page.getByLabel('A, row 1, column 2');
  await cell.click();
  await page.keyboard.type('-0,75');
  await page.keyboard.press('Enter');
  expect((await state(page)).factors[0]![1]).toBe(-0.75);
  await cell.click();
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  expect((await state(page)).factors[0]![1]).toBe(-0.75);
  expect((await toasts(page)).join()).toContain('Row 1, column 2 is not a finite number');
  await expect(cell).toHaveValue('−0.750');
});

test('each of the nine numbers in the formula can be dragged, over its whole height', async ({ page }) => {
  for (let i = 0; i < 9; i++) {
    await fw(page, (f) => f.preset('identity'));
    const n = page.locator(`[data-param="a-0-${Math.floor(i / 3)}-${i % 3}"]`).first();
    const b = (await n.boundingBox())!;
    const x = b.x + b.width / 2;
    // near the lower edge: KaTeX lays an invisible strut over the lower part of a matrix
    const y = b.y + 0.9 * b.height;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 50, y, { steps: 3 });
    await page.mouse.up();
    const expected = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    expected[i]! += 1; // 50 px of 300 px over a range of 6
    const A = (await state(page)).factors[0]!;
    A.forEach((v, k) => expect(v, `entry ${k} after dragging entry ${i}`).toBeCloseTo(expected[k]!, 5));
  }
});

test('a flattened image cannot be dragged back, and says why', async ({ page }) => {
  await fw(page, (f) => f.preset('flatten'));
  await stepBy(page, 200, 200);
  await page.evaluate(() => {
    const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
    const s = f.serialize() as State;
    f.deserialize({ ...s, objects: [{ kind: 'cube', id: 'c', center: [-2, 1.5, 0], size: 1 }], view: { ...s.view, ghosts: false, lattice: 'off' } } as unknown);
  });
  // the cube's image is centred where its label appears once it is selected
  await page.mouse.move(800, 450);
  const before = await state(page);
  let picked = false;
  for (let x = 480; x < 780 && !picked; x += 30) {
    for (let y = 200; y < 400 && !picked; y += 30) {
      await page.mouse.move(x, y);
      picked = await page.evaluate(() => (document.getElementById('gl') as HTMLElement).style.cursor === 'grab');
    }
  }
  expect(picked).toBe(true);
  await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 2 });
  await page.mouse.up();
  expect((await toasts(page)).join()).toContain('Space is flat here');
  expect((await state(page)).objects).toEqual(before.objects);
});

test('a share link restores the scene; a broken one shows a toast', async ({ page }) => {
  const problems = watchConsole(page);
  await fw(page, (f) => f.preset('noncommuting'));
  await page.keyboard.press('x');
  const before = await fw(page, (f) => JSON.stringify(f.serialize()));
  const encode = (s: string): Promise<string> =>
    page.evaluate(`(async () => (await import('/src/app/router.ts')).encodeState(${s}))()`) as Promise<string>;
  const good = await encode(before);
  const bad = await encode('{"v":1,"factors":[[1,2]],"objects":[],"flow":{}}');
  await fw(page, (f) => f.preset('identity'));
  await page.evaluate((h) => (location.hash = h), `#/matrices/sandbox?s=${good}`);
  await expect.poll(() => fw(page, (f) => JSON.stringify(f.serialize()))).toBe(before);
  await page.evaluate((h) => (location.hash = h), `#/matrices/sandbox?s=${bad}`);
  await expect.poll(async () => (await toasts(page)).join()).toMatch(/could not/i);
  expect(await fw(page, (f) => JSON.stringify(f.serialize()))).toBe(before);
  expect(problems).toEqual([]);
});

test('every challenge can be solved, and is judged by the sim', async ({ page }) => {
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const R = [c, -s, 0, s, c, 0, 0, 0, 1];
  const solutions: Record<string, number[][]> = {
    match: [R, [1, 0.8, 0, 0, 1, 0, 0, 0, 1.5]],
    spiral: [[-0.3, -1, 0, 1, -0.3, 0, 0, 0, -0.4]],
    mirror: [[0, -1, 0, -1, 0, 0, 0, 0, 1]],
    flatten: [[1, 0, 0, 0, 1, 0, 1, 0, 0]],
    commute: [R, [1, 0, 0, 0, 1, 0, 0, 0, 2]],
  };
  await page.getByRole('button', { name: 'Challenges' }).click();
  await expect(page.locator('.list-item')).toHaveCount(Object.keys(solutions).length);
  for (const [id, factors] of Object.entries(solutions)) {
    await page.evaluate((x) => (window as unknown as { __fieldwork: FW }).__fieldwork.challenge(x), id);
    await edit(page, [I]);
    expect((await fw(page, (f) => f.challengeStatus()))!.passed, id).not.toContain(id);
    await expect(page.locator('.challenge-progress'), `${id}: its live progress is in sight`).toBeInViewport({ ratio: 1 });
    await edit(page, factors);
    expect((await fw(page, (f) => f.challengeStatus()))!.passed, id).toContain(id);
  }
});
