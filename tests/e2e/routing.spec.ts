import { test, expect, type Page } from '@playwright/test';
import { watchConsole, open, fw, enterVectors } from './helpers';

/** Encode a state with the app's own share-link encoder (loaded through the dev server). */
async function encoded(page: Page, state: unknown): Promise<string> {
  return (await page.evaluate(`(async () => {
    const { encodeState } = await import('/src/app/router.ts');
    return encodeState(${JSON.stringify(state)});
  })()`)) as string;
}

async function setHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  // hashchange is asynchronous, and decoding a share link awaits a DecompressionStream
  await page.waitForTimeout(400);
}

const toasts = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? ''));

test('a malformed share link opened inside the mode shows a toast, never an error', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('gauss'));
  const before = await fw(page, (f) => JSON.stringify(f.serialize()));
  // Valid base64url + deflate + JSON, but not a Vectors scene: the mode's deserialize rejects it.
  for (const state of [{ v: 99 }, { v: 1, objects: 'nope' }, [1, 2, 3], 'text']) {
    await setHash(page, `#/vectors/sandbox?s=${await encoded(page, state)}`);
  }
  // Not base64url / not deflate at all: the decoder itself fails.
  await setHash(page, '#/vectors/sandbox?s=%%%not-base64');
  await setHash(page, '#/vectors/sandbox?s=AAAA');
  expect(problems).toEqual([]);
  expect((await toasts(page)).some((t) => /could not/i.test(t))).toBe(true);
  // The scene is untouched.
  expect(await fw(page, (f) => JSON.stringify(f.serialize()))).toBe(before);
});

test('an unknown scene id in the URL is ignored and keeps the undo history', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('gauss'));
  const undo = page.locator('button[title="Undo (⌘Z)"]');
  await expect(undo).toBeEnabled();
  await setHash(page, '#/vectors/no-such-scene');
  await page.waitForTimeout(300); // the undo button's state is refreshed every 100 ms
  await expect(undo).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { __fieldwork: { scene(): string } }).__fieldwork.scene())).toBe('sandbox');
  expect(problems).toEqual([]);
});
