import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, waitState, watchConsole } from './helpers';

test.describe.configure({ mode: 'parallel' });
test.use({ actionTimeout: 15_000 }); // a button that is not there should not cost two minutes

const learn = (page: Page) => page.locator('.learn');

test('the Learn button opens the reader; every page shows its picture and fits', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await fw(page, (f) => f.quality('low'));
  await page.screenshot({ path: 'shots/learn-home.png' });
  await page.getByRole('button', { name: 'Learn' }).click();
  await expect(learn(page)).toBeVisible();
  const n = await page.locator('.learn .lnav button').count();
  expect(n).toBeGreaterThanOrEqual(12);
  for (let i = 0; i < n; i++) {
    const title = await page.locator('.learn .lnav button').nth(i).textContent();
    await expect(page.locator('.learn h2')).toHaveText(title!);
    for (const img of await page.locator('.learn img').all()) {
      await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth), title!).toBeGreaterThan(0);
    }
    const wide = await page.locator('.learn .lpage').evaluate((e) => [e, ...e.querySelectorAll('.tex-display')].some((x) => x.scrollWidth > x.clientWidth + 1));
    expect(wide, `${title}: nothing is wider than the page`).toBe(false);
    await expect(page.locator('.learn .katex-error')).toHaveCount(0);
    await page.screenshot({ path: `shots/learn-${String(i).padStart(2, '0')}.png` });
    if (i < n - 1) await page.keyboard.press('ArrowRight');
  }
  await expect(page.getByRole('button', { name: 'Next →' })).toBeDisabled();
  // it closes, stays on the main menu, and opens again where it was left
  await page.keyboard.press('Escape');
  await expect(learn(page)).toBeHidden();
  expect(await fw(page, (f) => f.state())).toBe('home');
  const last = await page.locator('.learn h2').textContent();
  await page.keyboard.press('l');
  await expect(page.locator('.learn h2')).toHaveText(last!);
  expect(problems).toEqual([]);
});

test('"try it" flies into the scene the page talks about', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await fw(page, (f) => f.quality('low'));
  await page.keyboard.press('l');
  await page.locator('.learn .lnav button', { hasText: 'Counting what is inside' }).click();
  await page.getByRole('button', { name: 'Open this surface' }).click();
  await waitState(page, 'mode');
  await expect(learn(page)).toBeHidden();
  expect(await fw(page, (f) => f.mode())).toBe('vectors');
  const kinds = (await fw(page, (f) => (f.serialize() as { objects: { kind: string }[] }).objects.map((o) => o.kind))) as string[];
  expect(kinds).toContain('surface');
  // the scene is the starting point, not an edit that could be undone
  await expect(page.getByTitle('Undo (⌘Z)')).toBeDisabled();
  // inside a mode L still means "copy link"
  await page.keyboard.press('l');
  await expect(learn(page)).toBeHidden();
  expect(problems).toEqual([]);
});

test('the numbers on the screen picture sit on the panels they name', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page);
  await fw(page, (f) => f.quality('low'));
  // read the dots from the module the app uses (Playwright itself cannot load its pictures)
  const PANELS = (await page.evaluate(
    `import('/src/modes/home/learn.ts').then((m) => m.START_CHAPTER.pages.flatMap((p) => p.picture?.markers ?? []))`,
  )) as { x: number; y: number; title: string; panel: string }[];
  expect(PANELS.length).toBeGreaterThanOrEqual(8);
  await enterMode(page, 'vectors');
  await expect(page.locator('.formula .katex').first()).toBeVisible();
  for (const m of PANELS) {
    const b = (await page.locator(m.panel).first().boundingBox())!;
    const x = (m.x / 100) * 1600;
    const y = (m.y / 100) * 900;
    const edge = 14; // a dot may overlap the edge of a small panel: its radius is 11 px plus the border
    expect(x > b.x - edge && x < b.x + b.width + edge && y > b.y - edge && y < b.y + b.height + edge, `${m.title} at (${x}, ${y}) in ${JSON.stringify(b)}`).toBe(true);
  }
});

test('experiments and questions: drag, use the keys, answer, and the page gets its tick', async ({ page }) => {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await fw(page, (f) => f.quality('low'));
  await page.keyboard.press('l');
  const nav = page.locator('.learn .lnav button', { hasText: 'Arrows everywhere' });
  await nav.click();
  const task = (id: string) => page.locator(`.learn [data-task="${id}"]`);
  const charge = page.locator('.learn .dhandle');
  const stage = page.locator('.learn .dstage');
  await stage.scrollIntoViewIfNeeded();
  // drag the test charge to the left of the + charge
  const h = (await charge.boundingBox())!;
  const s = (await stage.boundingBox())!;
  await expect(task('left')).not.toHaveClass(/done/);
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width / 6, s.y + s.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(task('left')).toHaveClass(/done/);
  // with the arrow keys back between the charges: they move the charge and do not turn the page
  await page.locator('[data-demo-button="sign"]').click();
  await expect(task('negative')).not.toHaveClass(/done/);
  await charge.focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
  await expect(task('negative')).toHaveClass(/done/);
  await expect(page.locator('.learn h2')).toHaveText('Arrows everywhere');
  // a wrong answer explains itself and may be corrected
  const first = page.locator('.learn .question').first();
  await first.locator('.qopt', { hasText: 'Up' }).click();
  await expect(first.locator('.qwhy')).toContainText('Not quite');
  await expect(nav.locator('.lok')).toHaveCount(0);
  await first.locator('.qopt', { hasText: 'Down' }).click();
  await expect(first.locator('.qwhy')).toContainText('Right');
  await page.locator('.learn .question').nth(1).locator('.qopt', { hasText: 'at every point on it' }).click();
  await expect(nav.locator('.lok')).toBeVisible();
  // remembered after a reload
  await open(page);
  await page.keyboard.press('l');
  await expect(nav.locator('.lok')).toBeVisible();
  await nav.click();
  await expect(task('negative')).toHaveClass(/done/);
  // a page with a moving demo opens and closes cleanly
  await page.locator('.learn .lnav button', { hasText: 'The same numbers as a flow' }).click();
  await expect(page.locator('.learn .dstage')).toHaveCount(1);
  // seven key presses are seven steps of 0.1, from 0.3 to −0.4 (0.3 is stored as 0.30000000000000004 after rounding)
  await page.locator('.learn .slider .track').first().focus();
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.learn .slider .val').first()).toHaveText('−0.40');
  await expect(task('straight')).toHaveClass(/done/);
  await page.locator('.learn .lnav button', { hasText: 'What this is' }).click();
  await expect(page.locator('.learn .dstage')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('an answer stays where it is when it is marked right or wrong', async ({ page }) => {
  await open(page);
  await fw(page, (f) => f.quality('low'));
  await page.keyboard.press('l');
  await page.locator('.learn .lnav button', { hasText: 'Arrows everywhere' }).click();
  const q = page.locator('.learn .question').first();
  await q.scrollIntoViewIfNeeded();
  // measured from the question's own corner, so scrolling the page does not matter
  const boxes = () =>
    q.evaluate((e) => {
      const o = e.getBoundingClientRect();
      return [...e.querySelectorAll('.qopt, .qwhy')].map((x) => {
        const r = x.getBoundingClientRect();
        return { x: r.x - o.x, y: r.y - o.y, width: r.width };
      });
    });
  const before = await boxes();
  await q.locator('.qopt', { hasText: 'Up' }).click();
  await expect(q.locator('.qwhy')).toContainText('Not quite');
  expect(await boxes()).toEqual(before);
  await q.locator('.qopt', { hasText: 'Down' }).click();
  await expect(q.locator('.qwhy')).toContainText('Right');
  await page.screenshot({ path: 'shots/learn-answered.png' });
  expect(await boxes()).toEqual(before);
});

test('"Reset answers" clears the questions of the page, also after a reload, and leaves the rest alone', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await fw(page, (f) => f.quality('low'));
  // the experiment's goals on this page and the first question of another page are done already
  await page.evaluate(() => localStorage.setItem('fieldwork.learn.done', JSON.stringify(['vectors/field:left', 'vectors/field:negative', 'matrices/columns:q0'])));
  await open(page);
  await page.keyboard.press('l');
  const nav = page.locator('.learn .lnav button', { hasText: 'Arrows everywhere' });
  await nav.click();
  const reset = page.getByRole('button', { name: 'Reset answers' });
  const marked = page.locator('.learn .qopt.right, .learn .qopt.wrong');
  const questions = page.locator('.learn .question');
  await expect(reset).toBeHidden(); // nothing to reset yet
  // a wrong answer can be cleared too
  await questions.first().locator('.qopt', { hasText: 'Up' }).click();
  await reset.click();
  await expect(marked).toHaveCount(0);
  await expect(questions.first().locator('.qwhy')).toHaveText('');
  await expect(reset).toBeHidden();
  // finish the page, then reset it
  await questions.first().locator('.qopt', { hasText: 'Down' }).click();
  await questions.nth(1).locator('.qopt', { hasText: 'at every point on it' }).click();
  await expect(marked).toHaveCount(2);
  await expect(nav.locator('.lok')).toBeVisible();
  await expect(page.locator('.learn .lwhere')).toContainText('4 of 4 done');
  await page.screenshot({ path: 'shots/learn-reset.png' });
  const scrolled = await page.locator('.learn .lpage').evaluate((e) => e.scrollTop);
  await reset.click();
  await expect(marked).toHaveCount(0);
  await expect(nav.locator('.lok')).toHaveCount(0);
  await expect(page.locator('.learn .lwhere')).toContainText('2 of 4 done');
  expect(await page.locator('.learn .lpage').evaluate((e) => e.scrollTop)).toBe(scrolled);
  // still clear after a reload; the goals and the other page are kept
  await open(page);
  await page.keyboard.press('l');
  await nav.click();
  await expect(marked).toHaveCount(0);
  await expect(page.locator('.learn .dtasks .done')).toHaveCount(2);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('fieldwork.learn.done')!) as string[]);
  expect(kept.sort()).toEqual(['matrices/columns:q0', 'vectors/field:left', 'vectors/field:negative']);
  // the questions can be answered again
  await questions.first().locator('.qopt', { hasText: 'Down' }).click();
  await expect(marked).toHaveCount(1);
  expect(problems).toEqual([]);
});
