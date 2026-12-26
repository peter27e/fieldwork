import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { watchConsole, open, fw, enterMode, enterVectors, stepBy, waitState, type FW } from './helpers';
import { changed, dump, settled, type Shot } from './pixels';

/**
 * Saves continue exactly where they stopped, and the last scene of a mode is still there after leaving or reloading.
 */
test.describe.configure({ mode: 'parallel' });

// Playwright catches a file dialog only while someone listens, and switching that on races with the key press
test.beforeEach(({ page }) => {
  page.on('filechooser', () => undefined);
});

interface Setup {
  objects: { id: string; kind: string }[];
  view: Record<string, unknown>;
}
const setup = (page: Page): Promise<Setup> => fw(page, (f) => f.serialize()) as Promise<Setup>;
const values = (page: Page): Promise<string[]> => fw(page, (f) => f.diagnostics().map((d) => `${d.id} ${d.value}`));
/** The clock on the transport bar; it is refreshed ten times per second. */
const clockText = async (page: Page): Promise<string> => {
  await page.waitForTimeout(250);
  return (await page.locator('.timebar .clock').textContent()) ?? '';
};
/** The objects of the Vectors scene in the database, which every tab reads when it is loaded. */
const keptIds = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open('fieldwork');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const r = db.transaction('scenes').objectStore('scenes').get('vectors/sandbox');
          r.onerror = () => reject(r.error);
          r.onsuccess = () => {
            db.close();
            resolve(((r.result as { state: { objects: { id: string }[] } } | undefined)?.state.objects ?? []).map((o) => o.id));
          };
        };
      }),
  );
const pause = (page: Page): Promise<unknown> => fw(page, (f) => (f.clock.paused.value = true));
const toast = (page: Page, text: string | RegExp) => expect(page.locator('.toast', { hasText: text }).first()).toBeVisible();

/** Particles, a magnet and a beam; the flow tracers off (they drift by themselves), paused. */
async function beamScene(page: Page): Promise<void> {
  await page.evaluate(() => {
    const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
    f.quality('high'); // 'auto' changes the resolution while the machine is busy
    f.clock.paused.value = true;
    f.preset('cyclotron');
    const s = f.serialize() as { objects: object[]; view: object };
    f.deserialize({
      ...s,
      objects: [...s.objects, { kind: 'gun', id: 'the-gun', pos: [-6, 0, 2], dir: [1, 0, 0], speed: 0.03, spread: 0.1, species: 'electron' }],
      view: { ...s.view, tracers: 'off' },
    });
    f.camera([4, -14, 9], [0, 0, 0]);
  });
}

/** The settled scene, without messages above it. */
async function picture(page: Page): Promise<Shot> {
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
  return settled(page);
}

async function saveFile(page: Page): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
  await toast(page, 'Saved, exactly as it is now');
  return d.path();
}

async function loadFile(page: Page, path: string): Promise<void> {
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('ControlOrMeta+o')]);
  await c.setFiles(path);
}

/** All a file holds, but for the largest energy drift seen: the app looks once per frame, so it depends on the frames. */
function contents(path: string): unknown {
  const s = JSON.parse(readFileSync(path, 'utf8')) as { state: { run: { particles: { maxDrift?: number }[] } } };
  for (const p of s.state.run.particles) delete p.maxDrift;
  return s;
}

test('a file continues exactly: same numbers and same picture as without the save', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await beamScene(page);
  await stepBy(page, 2000);
  await picture(page);
  const file = await saveFile(page);
  await stepBy(page, 1200);
  const want = { clock: await clockText(page), picture: await picture(page), file: contents(await saveFile(page)) };
  expect(JSON.stringify(want.file).length, 'the beam is in the file').toBeGreaterThan(500_000);

  await page.getByRole('button', { name: 'Presets' }).click();
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect.poll(async () => (await setup(page)).objects.some((o) => o.id === 'the-gun')).toBe(false);
  await loadFile(page, file);
  await toast(page, /^Loaded/);
  await stepBy(page, 1200);
  expect(await clockText(page)).toBe(want.clock);
  const got = await picture(page);
  dump('file-without-save', want.picture);
  dump('file-loaded', got);
  expect(changed(got, want.picture), 'share of the view that differs').toBe(0);
  expect(contents(await saveFile(page))).toEqual(want.file); // every particle, trail and beam slot, bit for bit

  // undoing the load brings the fresh scene, undoing that one the first run, with its clock
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => clockText(page)).toBe(want.clock);
  expect((await setup(page)).objects.some((o) => o.id === 'the-gun')).toBe(true);
  expect(problems).toEqual([]);
});

test('the scene, its clock and the camera are back after leaving the mode and after a reload', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await beamScene(page);
  await stepBy(page, 1500);
  await picture(page);
  const want = { setup: await setup(page), values: await values(page), clock: await clockText(page), picture: await picture(page) };
  const same = async (): Promise<void> => {
    expect(await setup(page)).toEqual(want.setup);
    await expect.poll(() => clockText(page)).toBe(want.clock);
    expect(await values(page)).toEqual(want.values);
    expect(await fw(page, (f) => f.clock.paused.value), 'still paused').toBe(true);
    const got = await picture(page);
    dump('left-before', want.picture);
    dump('left-after', got);
    expect(changed(got, want.picture), 'share of the view that differs').toBe(0);
  };
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterMode(page, 'matrices');
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterVectors(page);
  await same();
  await page.reload();
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('high')); // a reload starts in 'auto' again, which changes the resolution while the machine is busy
  await same();
  expect(problems).toEqual([]);
});

test('Matrices: a reload keeps the running flow', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterMode(page, 'matrices');
  await fw(page, (f) => f.preset('spiral'));
  await stepBy(page, 180);
  const want = { values: await values(page), clock: await clockText(page) };
  await page.waitForTimeout(1300); // an edit is kept after one second
  await page.reload();
  await waitState(page, 'mode');
  await expect.poll(() => clockText(page)).toBe(want.clock);
  expect(await values(page)).toEqual(want.values);
  expect(problems).toEqual([]);
});

for (const [mode, preset] of [['vectors', 'dipole'], ['matrices', 'spiral'], ['quantum', 'bowl'], ['tensors', 'pull'], ['strings', 'circles']] as const) {
  test(`${mode}: a reload in full run loses a second at most`, async ({ page }) => {
    const problems = watchConsole(page);
    await open(page);
    await enterMode(page, mode);
    await page.evaluate((p) => (window as unknown as { __fieldwork: FW }).__fieldwork.preset(p), preset);
    await page.waitForTimeout(5000); // written after 1 s, the next time after 11 s: 4 s are at stake
    // what the clock shows per real second at ×1: ns in Vectors, time units in Matrices, s in Tensors, fs in Quantum (400 steps of 1/256 unit of 8.64 fs), ns in Strings (2 m of light)
    const perSecond = { vectors: 25, matrices: 1, quantum: 13.5, tensors: 1, strings: 6.67 }[mode];
    const seconds = async (): Promise<number> => Number(/t = ([\d.]+)/.exec((await page.locator('.timebar .clock').textContent()) ?? '')![1]) / perSecond;
    const before = await seconds();
    await page.reload();
    await waitState(page, 'mode');
    await pause(page);
    await page.waitForTimeout(250);
    expect(await seconds(), 'seconds of running time').toBeGreaterThan(before - 1.3); // read once per second; the frame after that and the clock display add up to 0.2 s
    expect(problems).toEqual([]);
  });
}

test('what is written while leaving needs no more help from the page', async ({ page }) => {
  // The page is gone 5 to 30 ms after the write began. A write that still waits for an event in the page is dropped then: one reload in seven, in Quantum.
  // Here the page stands still right after the write; a worker, which goes on by itself, has to find the new state in the meantime.
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('dipole'));
  await page.waitForTimeout(3500); // written 1 to 2 s after the change and read again a second later: that reading is what the page writes as it leaves
  const { found, stoodStillUntil } = await page.evaluate(async () => {
    const look = `
      const now = () => performance.timeOrigin + performance.now();
      const opening = indexedDB.open('fieldwork', 1);
      opening.onsuccess = () => {
        let first;
        const read = () => {
          const r = opening.result.transaction('scenes').objectStore('scenes').get('vectors/sandbox');
          r.onsuccess = () => {
            const at = r.result.savedAt;
            if (first === undefined) postMessage((first = at));
            else if (at !== first) return postMessage(now());
            setTimeout(read, 20);
          };
        };
        read();
      };`;
    const worker = new Worker(URL.createObjectURL(new Blob([look])));
    const answer = (): Promise<number> => new Promise((resolve) => (worker.onmessage = (e) => resolve(e.data as number)));
    await answer(); // it has read the state from before
    const next = answer();
    window.dispatchEvent(new Event('beforeunload'));
    const end = performance.now() + 1500;
    while (performance.now() < end);
    const until = performance.timeOrigin + performance.now();
    return { found: await next, stoodStillUntil: until };
  });
  expect(found, 'time at which the new state was in the database').toBeLessThan(stoodStillUntil);
  expect(problems).toEqual([]);
});

test('a share link leaves the kept scene alone until it is changed; Undo leads back to it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('gauss'));
  await page.keyboard.press('l');
  await toast(page, 'Share link copied: it holds the setup and starts from the beginning');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('?s=');
  const shared = await setup(page);

  await pause(page);
  await fw(page, (f) => f.preset('trap'));
  expect(page.url(), 'the address no longer holds the old setup').not.toContain('?s=');
  await stepBy(page, 700);
  const mine = { setup: await setup(page), clock: await clockText(page) };
  await fw(page, (f) => f.home());
  await waitState(page, 'home');

  // the link shows its own scene, also after a reload
  await page.goto(link); // from the main menu: only the part after # changes, the page stays
  for (let i = 0; i < 2; i++) {
    await waitState(page, 'mode');
    expect(await setup(page)).toEqual(shared);
    if (i === 0) await page.reload();
  }
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterVectors(page);
  expect(await setup(page), 'not changed, so not kept').toEqual(mine.setup);
  await expect.poll(() => clockText(page)).toBe(mine.clock);

  // changed: it is kept from then on, and Undo goes back through the change to the scene from before
  await page.goto(link); // this time from inside the mode
  await expect.poll(() => setup(page)).toEqual(shared);
  await pause(page);
  await fw(page, (f) => f.preset('wires'));
  expect(page.url()).not.toContain('?s=');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await setup(page)).toEqual(shared);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await setup(page)).toEqual(mine.setup);
  await expect.poll(() => clockText(page)).toBe(mine.clock);
  await page.waitForTimeout(1300);
  await page.reload();
  await waitState(page, 'mode');
  expect(await setup(page)).toEqual(mine.setup);
  expect(problems).toEqual([]);
});

test('Learn\'s "try it" leaves the kept scene alone', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('trap'));
  const mine = await setup(page);
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await page.keyboard.press('l');
  await page.locator('.learn .lnav button', { hasText: 'Counting what is inside' }).click();
  await page.getByRole('button', { name: 'Open this surface' }).click();
  await waitState(page, 'mode');
  expect((await setup(page)).objects).not.toEqual(mine.objects);
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterVectors(page);
  expect(await setup(page)).toEqual(mine);
  expect(problems).toEqual([]);
});

test('without a database the app works, it only forgets', async ({ page }) => {
  const problems = watchConsole(page);
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get: () => { throw new DOMException('blocked', 'SecurityError'); } }));
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('trap'));
  const mine = await setup(page);
  await page.waitForTimeout(1300);
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await enterVectors(page);
  expect(await setup(page), 'kept for the visit').toEqual(mine);
  await page.reload();
  await waitState(page, 'mode');
  expect((await setup(page)).objects).not.toEqual(mine.objects);
  expect(problems).toEqual([]);
});

test('files of the first format still open', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  for (const mode of ['vectors', 'matrices']) {
    await enterMode(page, mode);
    await loadFile(page, `tests/fixtures/${mode}-v1.json`);
    await toast(page, `Loaded ${mode}-v1.json`);
    await fw(page, (f) => f.home());
    await waitState(page, 'home');
  }
  expect(problems).toEqual([]);
});

test('loading a file again over a longer run: Undo brings the longer run back, also after going on and Redo', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await beamScene(page);
  await stepBy(page, 400);
  const early = await clockText(page);
  const file = await saveFile(page);
  await stepBy(page, 1200);
  const late = await clockText(page);
  await loadFile(page, file);
  await toast(page, /^Loaded/);
  expect(await clockText(page)).toBe(early);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => clockText(page)).toBe(late);
  // go on from there; Redo and Undo come back to this moment, not to the one before
  await stepBy(page, 800);
  const later = await clockText(page);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => clockText(page)).toBe(early);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => clockText(page)).toBe(later);
  expect(problems).toEqual([]);
});

test('two quick presets: each Undo goes back one scene', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await beamScene(page);
  await stepBy(page, 400);
  const clock = await clockText(page);
  await page.getByRole('button', { name: 'Presets' }).click();
  const kinds = async (): Promise<string> => [...new Set((await setup(page)).objects.map((o) => o.kind))].sort().join(' ');
  await page.evaluate(() => {
    const [, gauss, wires] = document.querySelectorAll<HTMLElement>('.tab-body .list-item');
    gauss!.click();
    wires!.click();
  });
  await expect.poll(kinds).toBe('loop wire');
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true }));
  });
  await expect.poll(async () => (await setup(page)).objects.some((o) => o.id === 'the-gun')).toBe(true);
  await expect.poll(() => clockText(page)).toBe(clock);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(kinds).toBe('charge surface');
  expect(problems).toEqual([]);
});

test('a second tab that only stood open does not overwrite what was made in the first', async ({ page, context }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  const idle = await context.newPage();
  await open(idle);
  await enterVectors(idle);
  await fw(page, (f) => f.preset('trap'));
  const mine = await setup(page);
  // closing it here gives the page no time to write, as a closed browser would: so wait until it has kept the edit by itself
  await expect.poll(() => keptIds(idle), { timeout: 10_000 }).toEqual(mine.objects.map((o) => o.id));
  await page.close();
  await idle.waitForTimeout(1500); // it runs on, long enough to be read again
  await idle.reload();
  await waitState(idle, 'mode');
  expect(await setup(idle)).toEqual(mine);
  expect(problems).toEqual([]);
});

test('Back and Forward over the link one has just shared do not rewind the scene', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('trap'));
  await page.keyboard.press('l');
  await toast(page, /^Share link copied/);
  await stepBy(page, 1200);
  const clock = await clockText(page);
  await page.goBack();
  await page.waitForTimeout(300);
  await page.goForward();
  await page.waitForTimeout(600);
  expect(page.url()).toContain('?s=');
  expect(await clockText(page)).toBe(clock);
  expect(problems).toEqual([]);
});
