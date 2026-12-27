import { expect, test, type Page } from '@playwright/test';
import { CAPTIONS, END, heightAt } from '../../src/modes/strings/intro/journey';
import { encoded, enterMode, fw, open, waitState, watchConsole, type FW } from './helpers';
import { decodePng } from './pixels';
import { frames as twoFrames, setup } from './tensors-helpers';

/** The film that opens Strings: when it plays, what is on screen meanwhile, how one leaves it, and that the sizes in it are true. */
test.describe.configure({ mode: 'parallel' });

type Win = { __fieldwork: FW };
const film = '.film';
const frames = async (page: Page, n = 1): Promise<void> => {
  for (let i = 0; i < n; i++) await twoFrames(page);
};
const playing = (page: Page): Promise<boolean> => fw(page, (f) => f.intro.playing());
const seek = async (page: Page, t: number): Promise<void> => {
  await page.evaluate((x) => (window as unknown as Win).__fieldwork.intro.seek(x), t);
  await frames(page, 3);
};
/** Where the marker of the scale stands, in percent of its height. */
const marker = (page: Page): Promise<number> => page.locator('.film-scale .here').evaluate((e) => parseFloat((e as HTMLElement).style.top));
const clock = (page: Page): Promise<string | null> => page.locator('.timebar .clock').textContent();
const seen = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem('fieldwork.intro.seen'));
const PANELS = ['.topbar', '.rail', '.side-column', '.timebar', '.formula', '.guide'];

async function firstVisit(page: Page, hash = '#/strings/motion'): Promise<string[]> {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 1440, height: 812 });
  await open(page, hash, { newUser: true, intro: true });
  await waitState(page, 'mode');
  return problems;
}

test('the first visit begins with it: nothing else is on screen, and the scene waits', async ({ page }) => {
  const problems = await firstVisit(page);
  expect(await playing(page)).toBe(true);
  await expect(page.locator('.film-text')).toHaveText(CAPTIONS[0]!.text);
  await expect(page.locator('.film .badge')).toHaveText('ILLUSTRATION');
  for (const p of PANELS) await expect(page.locator(p), p).toBeHidden();
  await expect(page.locator('.ball-area')).toBeHidden();
  const before = await clock(page);
  await page.waitForTimeout(500);
  expect(await clock(page)).toBe(before);
  // what lies behind it cannot be pressed
  expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.film') !== null)).toBe(true);
  expect(problems).toEqual([]);
});

test('Esc skips it: the scene and its panels appear, and it does not come again', async ({ page }) => {
  const problems = await firstVisit(page);
  expect(await seen(page)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.locator(film)).toHaveCount(0);
  for (const p of PANELS) await expect(page.locator(p), p).toBeVisible();
  await expect(page.locator('.film-dark')).toHaveCount(0); // the darkness lifts
  const before = await clock(page);
  await expect.poll(() => clock(page)).not.toBe(before);
  expect(await seen(page)).toBe('["strings"]');
  await page.reload();
  await waitState(page, 'mode');
  expect(await playing(page)).toBe(false);
  expect(problems).toEqual([]);
});

test('it ends by itself, and the button beside the note plays it again from the beginning', async ({ page }) => {
  const problems = await firstVisit(page);
  await seek(page, END - 0.3);
  expect(await seen(page)).toBeNull();
  await page.keyboard.press('Space'); // go on from there
  await expect.poll(() => playing(page)).toBe(false);
  expect(await seen(page)).toBe('["strings"]');
  const kept = await setup(page);
  await page.locator('.intro-again').click();
  expect(await playing(page)).toBe(true);
  await expect(page.locator('.film-text')).toHaveText(CAPTIONS[0]!.text);
  await page.locator('.film-skip').click();
  expect(await playing(page)).toBe(false);
  expect(await setup(page), 'the scene is as it was').toEqual(kept);
  expect(problems).toEqual([]);
});

test('the space bar holds it and says so; the keys of the scene do nothing meanwhile', async ({ page }) => {
  const problems = await firstVisit(page);
  await seek(page, 3);
  const at = await marker(page);
  await page.keyboard.press('Space');
  await expect.poll(() => marker(page)).toBeGreaterThan(at + 1);
  await page.keyboard.press('Space');
  await expect(page.locator('.film-held')).toHaveCSS('opacity', '1');
  await frames(page, 2);
  const held = await marker(page);
  const before = [await setup(page), await clock(page), await fw(page, (f) => f.clock.paused.value)];
  for (const key of ['r', 'h', 'f', 'i', '?', '.', '2', 'u']) await page.keyboard.press(key);
  await page.waitForTimeout(250);
  expect(await marker(page)).toBe(held);
  expect([await setup(page), await clock(page), await fw(page, (f) => f.clock.paused.value)]).toEqual(before);
  await expect(page.locator('#ui')).not.toHaveClass(/collapsed/);
  await page.keyboard.press('Space');
  await expect(page.locator('.film-held')).toHaveCSS('opacity', '0');
  await expect.poll(() => marker(page)).toBeGreaterThan(held);
  expect(problems).toEqual([]);
});

test('shortcuts of the scene do not reach the browser meanwhile: no dialog to save or open the page', async ({ page }) => {
  const problems = await firstVisit(page);
  await page.evaluate(() => {
    const w = window as unknown as { left: string[] };
    w.left = [];
    window.addEventListener('keydown', (e) => { if (!e.defaultPrevented) w.left.push(e.key); });
  });
  for (const key of ['s', 'o', 'z', 'y', 'd', 'c']) await page.keyboard.press(`ControlOrMeta+${key}`);
  const left = await page.evaluate(() => (window as unknown as { left: string[] }).left);
  expect(left.filter((k) => k.length === 1), 'only what the app has no use for').toEqual(['c']);
  expect(await playing(page)).toBe(true);
  expect(problems).toEqual([]);
});

test('left in the middle, it leaves nothing behind, and plays again next time', async ({ page }) => {
  const problems = await firstVisit(page);
  await seek(page, 8);
  await page.keyboard.press('m');
  await waitState(page, 'home');
  await expect(page.locator(film)).toHaveCount(0);
  await enterMode(page, 'vectors');
  for (const p of PANELS.slice(0, 5)) await expect(page.locator(p), `${p} of the next mode`).toBeVisible();
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterMode(page, 'strings');
  expect(await playing(page)).toBe(true);
  expect(problems).toEqual([]);
});

test('a link to a scene shows that scene, not the film; one opened while it plays ends it', async ({ page }) => {
  const problems = await firstVisit(page);
  const link = async (preset: string): Promise<string> => {
    await page.evaluate((id) => (window as unknown as Win).__fieldwork.preset(id), preset);
    return `#/strings/motion?s=${await encoded(page, await setup(page))}`;
  };
  const [first, second] = [await link('square'), await link('openRod')];
  // from inside, where only the part after # changes: the scene that is there already, and another one
  for (const to of [second, first]) {
    if (to === first) await fw(page, (f) => f.intro.play());
    expect(await playing(page)).toBe(true);
    await page.goto(`/${to}`);
    await expect.poll(() => playing(page)).toBe(false);
  }
  await page.evaluate(() => localStorage.removeItem('fieldwork.intro.seen'));
  await page.goto('about:blank');
  await page.goto(`/${first}`);
  await waitState(page, 'mode');
  expect(await playing(page)).toBe(false);
  // asked for there and skipped, it counts as seen
  await page.locator('.intro-again').click();
  await page.keyboard.press('Escape');
  expect(await seen(page)).toBe('["strings"]');
  expect(problems).toEqual([]);
});

test('the link to the very scene that was left there is a link, too', async ({ page }) => {
  const problems = await firstVisit(page);
  const link = `#/strings/motion?s=${await encoded(page, await setup(page))}`;
  await page.keyboard.press('m'); // left in the middle: the scene is kept, the film not yet seen
  await waitState(page, 'home');
  await page.goto('about:blank');
  await page.goto(`/${link}`);
  await waitState(page, 'mode');
  await expect(page, 'it goes on with the kept scene').toHaveURL(/#\/strings\/motion$/);
  expect(await seen(page)).toBeNull();
  expect(await playing(page)).toBe(false);
  expect(problems).toEqual([]);
});

test('with less motion asked for, the pictures stand still, one for each text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const problems = await firstVisit(page);
  for (const c of CAPTIONS) {
    const places: number[] = [];
    for (const t of [c.from + 0.4, (c.from + c.to) / 2, c.to - 0.4]) {
      await seek(page, t);
      places.push(await marker(page));
      await expect(page.locator('.film-text')).toHaveText(c.text);
    }
    expect(new Set(places).size, c.id).toBe(1);
  }
  expect(problems).toEqual([]);
});

test('sizes are true: diamond, nucleus and string are as wide as their scale says', async ({ page }) => {
  test.setTimeout(60_000);
  const problems = await firstVisit(page);
  await fw(page, (f) => f.quality('high'));
  await page.addStyleTag({ content: '.film > *, .film::before, .film::after { visibility: hidden !important; }' });
  const H = 812;
  /** Widest extent, in pixels, of what fulfils `is` within the middle of the picture. */
  const width = async (t: number, is: (r: number, g: number, b: number) => boolean): Promise<number> => {
    await seek(page, t);
    const s = decodePng(await page.screenshot({ clip: { x: 320, y: 0, width: 800, height: H } }));
    let [left, right] = [Infinity, -Infinity];
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
      const i = s.channels * (y * s.width + x);
      if (is(s.px[i]!, s.px[i + 1]!, s.px[i + 2]!)) [left, right] = [Math.min(left, x), Math.max(right, x)];
    }
    return right - left + 1;
  };
  const px = (metres: number, t: number): number => metres * 10 ** -heightAt(t) * H;
  // the nucleus: twelve balls of 0.84 fm on a ball of 1.60 fm; seen from 10 units, its rim lies a little nearer than its middle
  const nucleus = await width(12.8, (r, g, b) => Math.max(r, g, b) > 60 && !(b > r + 25 && b > 2 * g - r));
  expect(Math.abs(nucleus / px(2 * (0.84 + 1.6) * 1e-15, 12.8) - 1)).toBeLessThan(0.12);
  // the string: as wide as 10⁻³⁵ m where all its waves add up; only its warm colours, not the violet ring
  const string = await width(35, (r, _, b) => r > 150 && r > b + 60);
  expect(Math.abs(string / px(1e-35, 35) - 1)).toBeLessThan(0.12);
  expect(problems).toEqual([]);
});

test('no GPU leak: played, skipped and left many times', async ({ page }) => {
  test.setTimeout(90_000);
  const problems = watchConsole(page);
  await open(page);
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'strings');
  const round = async (): Promise<void> => {
    await fw(page, (f) => f.intro.play());
    for (const t of [1, 6, 8.6, 13, 16.4, 25, 34]) await seek(page, t);
    await page.keyboard.press('Escape');
    await frames(page, 3);
  };
  await round();
  const base = await fw(page, (f) => f.memory());
  for (let i = 0; i < 6; i++) await round();
  expect(await fw(page, (f) => f.memory())).toEqual(base);
  // and left in the middle
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await page.waitForTimeout(150);
  const home = await fw(page, (f) => f.memory());
  await enterMode(page, 'strings');
  await fw(page, (f) => f.intro.play());
  await seek(page, 13);
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await page.waitForTimeout(150);
  expect(await fw(page, (f) => f.memory())).toEqual(home);
  expect(problems).toEqual([]);
});
