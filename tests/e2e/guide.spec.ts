import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, waitState, watchConsole } from './helpers';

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

const enterScene = async (page: Page, scene: string, mode = 'relativity'): Promise<string[]> => {
  const problems = watchConsole(page);
  await open(page, `#/${mode}/${scene}`, { newUser: true });
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('low'));
  await expect(guide(page)).toBeVisible();
  await page.screenshot({ path: `shots/guide-${scene}.png` });
  return problems;
};
const allDone = async (page: Page, problems: string[], steps = 6): Promise<void> => {
  await expect(guide(page)).toContainText(`${steps} of ${steps}`);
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

test('Tensors, stress: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'stress', 'tensors');
  await fw(page, (f) => (f.clock.paused.value = true));
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  await page.waitForTimeout(800); // the camera's damping
  // the ball marked n, under its label
  const n = await under(page, 'turn the cut');
  await drag(page, n.x, n.y + 2, 40, -20);
  await ticked(page, 'cut');
  const face = await faceBall(page);
  await drag(page, face.x, face.y, 30, -20);
  await ticked(page, 'load');
  const x = await under(page, 'x′');
  await drag(page, x.x, x.y + 2, -30, -30);
  await ticked(page, 'axes');
  await page.keyboard.press('e');
  await ticked(page, 'main');
  await page.keyboard.press('r');
  await ticked(page, 'reset');
  await allDone(page, problems);
});

test('Tensors, inertia: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'body', 'tensors');
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  // the wing nut turns over by itself
  await ticked(page, 'watch');
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.locator('.tab-body').getByRole('button', { name: 'Largest', exact: true }).click();
  await nudge(page, 'Speed');
  await ticked(page, 'throw');
  await page.keyboard.press('a');
  const cube = await onBody(page);
  await page.mouse.click(cube.x, cube.y);
  await ticked(page, 'build');
  await page.keyboard.press('k');
  const push = await onBody(page);
  await page.mouse.click(push.x, push.y);
  await ticked(page, 'poke');
  await page.keyboard.press('n');
  const hold = await onBody(page);
  await page.mouse.click(hold.x, hold.y);
  await ticked(page, 'hold');
  await allDone(page, problems);
});

test('Tensors, curved surface: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'surface', 'tensors');
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  await page.waitForTimeout(800); // the camera's damping
  await page.keyboard.press('s');
  await drag(page, 1000, 520, 0, -70);
  await ticked(page, 'hill');
  await page.keyboard.press('t');
  await drag(page, 700, 470, 100, -20);
  await ticked(page, 'path');
  await page.keyboard.press('c');
  await page.mouse.click(860, 520);
  await ticked(page, 'loop');
  await page.keyboard.press('v');
  const u = await under(page, 'u′');
  await drag(page, u.x, u.y, 20, 25);
  await ticked(page, 'axes');
  await page.keyboard.press('w');
  await page.mouse.click(800, 500);
  await page.keyboard.down('w');
  await page.waitForTimeout(300);
  await page.keyboard.up('w');
  await ticked(page, 'walk');
  await page.keyboard.press('Escape');
  await allDone(page, problems);
});

/** Somewhere near the middle of the window where the pointer turns to `want`: searched with the real mouse. */
async function search(page: Page, want: 'grab' | 'pointer', skip: (p: { x: number; y: number }) => boolean = () => false): Promise<{ x: number; y: number }> {
  for (let r = 0; r <= 260; r += 14) {
    for (let k = 0; k < Math.max(1, Math.ceil((2 * Math.PI * r) / 16)); k++) {
      const a = (k * 16) / Math.max(r, 1);
      const p = { x: 800 + r * Math.cos(a), y: 430 + r * Math.sin(a) };
      if (skip(p)) continue;
      await page.mouse.move(p.x, p.y);
      if ((await page.evaluate(() => document.getElementById('gl')!.style.cursor)) === want) return p;
    }
  }
  throw new Error(`nothing turns the pointer to ${want}`);
}
/** The ball of an arrow on a face: a thing to grab that is neither the ball n nor an axis. */
async function faceBall(page: Page): Promise<{ x: number; y: number }> {
  const taken = await Promise.all(['turn the cut', 'x′', 'y′', 'z′'].map((t) => under(page, t)));
  return search(page, 'grab', (p) => taken.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 45));
}
/** A face of the body, where the pointer of a tool turns to a hand with a finger. */
const onBody = async (page: Page): Promise<{ x: number; y: number }> => {
  await page.mouse.move(5, 300);
  return search(page, 'pointer');
};

test('Strings, moving string: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'motion', 'strings');
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  // cusps come once in 1280 steps (33.4 ns): the step is ticked when the next one is there, not before
  await fw(page, (f) => (f.clock.paused.value = true));
  await fw(page, (f) => f.preset('circles'));
  await stepBy(page, 1270);
  await expect(page.locator('.guide [data-step="cusp"]')).not.toHaveClass(/done/);
  await stepBy(page, 20);
  await ticked(page, 'cusp');
  await stepBy(page, 300);
  await page.waitForTimeout(800); // the camera's damping
  const at = await search(page, 'grab');
  await drag(page, at.x, at.y, -60, -60);
  await ticked(page, 'knock');
  // a closed line on the ball, whose frame stands beside the card
  const b = (await page.locator('.ball-area').boundingBox())!;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(c.x + 70, c.y);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(c.x + 70 * Math.cos((i * Math.PI) / 12), c.y + 60 * Math.sin((i * Math.PI) / 12));
  await page.mouse.up();
  await ticked(page, 'draw');
  await page.keyboard.press('u');
  await ticked(page, 'up');
  await page.getByRole('slider', { name: 'Length at rest', exact: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  await ticked(page, 'sliders');
  await allDone(page, problems);
});

test('Strings, vibrations: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'vibrations', 'strings');
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  await page.locator('[data-cell="0-0"] .cfield').click();
  await ticked(page, 'build');
  // the dot for level 1 and spin 1, on a ladder that stands beside the card
  const c = (await page.locator('.flat-view canvas').boundingBox())!;
  await page.mouse.click(c.x + 142 + 7.4, c.y + c.height - 59);
  await ticked(page, 'ladder');
  await page.keyboard.press('o');
  await ticked(page, 'open');
  await page.getByRole('slider', { name: 'Dimensions', exact: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  await ticked(page, 'dimensions');
  await page.keyboard.press('u');
  await ticked(page, 'up');
  await allDone(page, problems);
});

test('Strings, hidden circle: a new user can follow all six steps', async ({ page }) => {
  const problems = await enterScene(page, 'circle', 'strings');
  await drag(page, 260, 460, 60, 5);
  await ticked(page, 'look');
  // the diagram, which stands beside the card
  const c = (await page.locator('.flat-view canvas').boundingBox())!;
  await drag(page, c.x + 170, c.y + 100, 50, 0);
  await ticked(page, 'radius');
  await page.getByRole('slider', { name: 'Winding', exact: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  await ticked(page, 'wind');
  // the rung of the lightest string: its number stands on it
  const low = await under(page, '−4');
  await page.mouse.click(low.x, low.y - 14);
  await ticked(page, 'rung');
  await page.keyboard.press('t');
  await ticked(page, 'swap');
  await expect(page.locator('.guide [data-step="special"]')).not.toHaveClass(/done/);
  await page.mouse.click(c.x + 30 + 128, c.y + 100);
  await ticked(page, 'special');
  await allDone(page, problems);
});

test('Strings, hidden shape: a new user can follow all five steps', async ({ page }) => {
  const problems = await enterScene(page, 'shape', 'strings');
  await drag(page, 1150, 760, 40, 5);
  await ticked(page, 'look');
  // the dial, on the panel that stands beside the card
  const c = (await page.locator('.flat-view canvas').boundingBox())!;
  await drag(page, c.x + 148 + 23, c.y + 180 - 23, -23, -10);
  await ticked(page, 'turn');
  await page.getByRole('slider', { name: 'Pieces', exact: true }).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await ticked(page, 'build');
  await page.mouse.move(800, 420);
  await page.mouse.move(830, 430, { steps: 4 });
  await ticked(page, 'point');
  await page.keyboard.press('e');
  await ticked(page, 'everywhere');
  await expect(guide(page)).toContainText('Next: Presets, on the right.');
  await allDone(page, problems, 5);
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
