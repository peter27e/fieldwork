import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, waitState, watchConsole } from './helpers';

/** The "how to use" card: every step is done with the real mouse and keyboard, exactly as its text says. */
test.describe.configure({ mode: 'parallel' });

const guide = (page: Page) => page.locator('.guide');
const ticked = (page: Page, id: string) => expect(page.locator(`.guide [data-step="${id}"]`), id).toHaveClass(/done/);
async function drag(page: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}
/** Middle of the scene label with this text; labels float 14 px above what they name. */
async function under(page: Page, text: string): Promise<{ x: number; y: number }> {
  const b = (await page.locator('.scene-label', { hasText: text }).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 + 14 };
}

test('Vectors: a new user can follow all six steps', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, '', { newUser: true });
  await fw(page, (f) => f.quality('low'));
  await enterMode(page, 'vectors');
  await expect(guide(page)).toBeVisible();
  await page.screenshot({ path: 'shots/guide-vectors.png' });
  // a click without movement is not looking around
  await page.mouse.click(1150, 700);
  await expect(guide(page)).toContainText('0 of 6');
  await drag(page, 1150, 700, 80, 10);
  await ticked(page, 'look');
  const b = (await page.locator('.pal-item[data-item="charge+"]').boundingBox())!;
  await drag(page, b.x + b.width / 2, b.y + b.height / 2, 900, 480);
  await ticked(page, 'charge');
  const at = { x: b.x + b.width / 2 + 900, y: b.y + b.height / 2 + 480 };
  await drag(page, at.x, at.y, 40, 20);
  await ticked(page, 'move');
  await page.getByRole('slider', { name: 'Charge', exact: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  await ticked(page, 'strength');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(700, 640);
  await page.keyboard.press('6');
  await ticked(page, 'particle');
  await page.keyboard.press('b');
  await ticked(page, 'reverse');
  await expect(guide(page)).toContainText('That is all you need');
  expect(problems).toEqual([]);
});

test('Matrices: a new user can follow all six steps', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, '', { newUser: true });
  await fw(page, (f) => f.quality('low'));
  await enterMode(page, 'matrices');
  await expect(guide(page)).toBeVisible();
  await page.waitForTimeout(3500); // the map plays for 3 s before the tips rest
  await page.screenshot({ path: 'shots/guide-matrices.png' });
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  await page.waitForTimeout(1000); // the camera's damping
  const t = await under(page, 'A·e₁');
  await drag(page, t.x, t.y, 40, -40);
  await ticked(page, 'tip');
  await page.screenshot({ path: 'shots/guide-matrices-2.png' });
  const n = (await page.locator('[data-param="a-0-2-2"]').first().boundingBox())!;
  await drag(page, n.x + n.width / 2, n.y + n.height / 2, 20, 0);
  await ticked(page, 'number');
  // undo rebuilds the panels; the ticks stay
  await page.keyboard.press('ControlOrMeta+z');
  await ticked(page, 'tip');
  await page.keyboard.press('r');
  await ticked(page, 'reset');
  await page.mouse.move(900, 600);
  await page.keyboard.press('2');
  await ticked(page, 'object');
  await page.keyboard.press('v');
  await ticked(page, 'reading');
  await expect(guide(page)).toContainText('That is all you need');
  await page.screenshot({ path: 'shots/guide-matrices-done.png' });
  expect(problems).toEqual([]);
});

test('Quantum: a new user can follow all six steps', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, '', { newUser: true });
  await fw(page, (f) => f.quality('low'));
  await enterMode(page, 'quantum');
  await expect(guide(page)).toBeVisible();
  await page.screenshot({ path: 'shots/guide-quantum.png' });
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  await page.keyboard.press('2');
  await drag(page, 760, 470, 90, -20);
  await ticked(page, 'launch');
  await page.keyboard.press('3');
  await drag(page, 900, 420, 10, 90);
  await ticked(page, 'paint');
  await page.keyboard.press('x');
  await ticked(page, 'measure');
  await page.keyboard.press('r');
  await ticked(page, 'reset');
  await page.waitForTimeout(1500); // the wave runs on towards the wall, as the text says
  await page.keyboard.press('n');
  await ticked(page, 'repeat');
  await expect(guide(page)).toContainText('That is all you need');
  await page.screenshot({ path: 'shots/guide-quantum-done.png' });
  expect(problems).toEqual([]);
});

const enterScene = async (page: Page, scene: string): Promise<string[]> => {
  const problems = watchConsole(page);
  await open(page, `#/relativity/${scene}`, { newUser: true });
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('low'));
  await expect(guide(page)).toBeVisible();
  await page.screenshot({ path: `shots/guide-${scene}.png` });
  return problems;
};
const allDone = async (page: Page, problems: string[]): Promise<void> => {
  await expect(guide(page)).toContainText('6 of 6');
  await expect(guide(page)).toContainText('That is all you need');
  expect(problems).toEqual([]);
};
/** Move the slider with this name by keys, as the card says "drag": the drag itself is tested in slider.spec.ts. */
const nudge = async (page: Page, name: string | RegExp): Promise<void> => {
  await page.getByRole('slider', { name }).first().focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
};

/** Where the mouse finds something to drag in the upper half of the spacetime diagram: the cursor turns into a hand. */
async function grabbable(page: Page): Promise<{ x: number; y: number }> {
  const canvas = page.locator('.spacetime canvas');
  const b = (await canvas.boundingBox())!;
  for (let y = b.y + 10; y < b.y + b.height / 2; y += 16) {
    for (let x = b.x + 10; x < b.x + b.width; x += 16) {
      await page.mouse.move(x, y);
      if ((await canvas.evaluate((c) => (c as HTMLElement).style.cursor)) === 'grab') return { x, y };
    }
  }
  throw new Error('nothing to drag in the diagram');
}

test('Relativity, near light speed: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'flight');
  await drag(page, 900, 300, 60, 10);
  await ticked(page, 'look');
  await page.keyboard.down('w');
  await page.waitForTimeout(400);
  await page.keyboard.up('w');
  await ticked(page, 'brake');
  await page.keyboard.press('x');
  await page.keyboard.press('v');
  await ticked(page, 'view');
  await fw(page, (f) => (f.clock.paused.value = true));
  const at = await grabbable(page);
  await drag(page, at.x, at.y, 25, 0);
  await ticked(page, 'move');
  await page.getByRole('button', { name: 'What if?' }).click();
  await nudge(page, /speed of light/i);
  await ticked(page, 'slider');
  await page.keyboard.press('r');
  await ticked(page, 'reset');
  await allDone(page, problems);
});

test('Relativity, black hole: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'hole');
  await drag(page, 900, 300, 60, 10);
  await ticked(page, 'look');
  await page.keyboard.press('f');
  await ticked(page, 'fly');
  await page.keyboard.press('x');
  await page.keyboard.press('v');
  await ticked(page, 'view');
  await page.getByRole('button', { name: 'Throw (T)' }).click();
  await drag(page, 560, 640, 60, -60);
  await ticked(page, 'drop');
  await nudge(page, 'Distance');
  await ticked(page, 'slider');
  await page.keyboard.press('r');
  await ticked(page, 'reset');
  await allDone(page, problems);
});

test('Relativity, many masses: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'masses');
  await drag(page, 1000, 250, 60, 160);
  await ticked(page, 'look');
  await page.waitForTimeout(800); // the camera's damping
  await page.keyboard.press('s');
  await drag(page, 640, 600, 60, 10);
  await ticked(page, 'drop');
  await page.keyboard.press('p');
  await page.mouse.click(860, 560);
  await ticked(page, 'planet');
  await page.keyboard.press('l');
  await ticked(page, 'view');
  await page.getByRole('button', { name: 'What if?' }).click();
  await nudge(page, /speed of light/i);
  await ticked(page, 'slider');
  await page.keyboard.press('r');
  await ticked(page, 'reset');
  await allDone(page, problems);
});

test('opens once per mode, reopens with G, and shares its place with the explanation', async ({ page }) => {
  await open(page, '#/matrices', { newUser: true });
  await expect(guide(page)).toBeVisible();
  // it covers neither the formula nor the palette
  const g = (await guide(page).boundingBox())!;
  const f = (await page.locator('.formula').boundingBox())!;
  const r = (await page.locator('.rail').boundingBox())!;
  expect(g.y + g.height).toBeLessThanOrEqual(f.y);
  expect(g.x).toBeGreaterThanOrEqual(r.x + r.width);
  // nor does it when a second matrix makes the formula panel taller
  await fw(page, (x) => x.preset('noncommuting'));
  const gap = () => page.evaluate(() => document.querySelector('.formula')!.getBoundingClientRect().top - document.querySelector('.guide')!.getBoundingClientRect().bottom);
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(page.locator('[data-param="a-1-0-0"]').first()).toBeVisible();
  await expect.poll(gap).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: 'shots/guide-small-window.png' });
  await guide(page).getByTitle('Close (G)').click();
  await expect(guide(page)).toBeHidden();
  await page.reload();
  await expect(page.locator('.formula')).toBeVisible();
  await expect(guide(page)).toBeHidden();
  await page.keyboard.press('g');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('i');
  await expect(page.locator('.info')).toBeVisible();
  await expect(guide(page)).toBeHidden();
  await page.keyboard.press('g');
  await expect(page.locator('.info')).toBeHidden();
  await expect(guide(page)).toBeVisible();
});
