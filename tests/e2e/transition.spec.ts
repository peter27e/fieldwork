import { expect, test, type Page } from '@playwright/test';
import { fw, open, watchConsole } from './helpers';
import { changed, dump, grab, MIN_CHANGED } from './pixels';

test.describe.configure({ mode: 'parallel' });

/** The labels of the scene that can be seen, clipping and opacity included, with their centres on the screen. */
const labels = (page: Page) =>
  page.evaluate(() => {
    const host = document.getElementById('scene-overlay')!;
    const shown = [...host.querySelectorAll<HTMLElement>('.scene-label')].filter((e) => e.style.display !== 'none');
    return shown.map((e) => {
      const r = e.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      // a hit test respects clip-path; the labels normally let the pointer through
      e.style.pointerEvents = 'auto';
      const hit = document.elementsFromPoint(x, y).some((q) => q === e || e.contains(q));
      e.style.pointerEvents = '';
      return { text: e.textContent, x, y, visible: hit && Number(getComputedStyle(host).opacity) > 0 };
    });
  });

for (const id of ['vectors', 'matrices', 'quantum', 'relativity']) {
  test(`${id}: labels are only visible through the portal while flying in and out`, async ({ page }) => {
    const problems = watchConsole(page);
    await page.clock.install(); // the flight takes 1.35 s; a stopped clock lets us look at exact moments of it
    await open(page);
    await fw(page, (f) => f.quality('low'));
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    // The portal as the home screen shows it: radius 0.8 at distance 10.5 with a 38° camera; its caption
    // hangs 0.96 below the centre (home.ts). Early in the flight the eased camera has hardly moved.
    const unit = 900 / (2 * 10.5 * Math.tan((19 * Math.PI) / 180));
    // the portals stand in the order of the registry
    const index = (await page.evaluate(`import('/src/modes/registry.ts').then((m) => m.MODES.findIndex((x) => x.id === '${id}'))`)) as number;
    const at = await page.locator('.portal-label').nth(index).evaluate((e: HTMLElement) => ({ x: parseFloat(e.style.left), y: parseFloat(e.style.top) }));
    const outside = (l: { x: number; y: number }) => Math.hypot(l.x - at.x, l.y - (at.y - 0.96 * unit)) > 0.8 * unit + 12;
    const leaking = async () => (await labels(page)).filter((l) => l.visible && outside(l)).map((l) => l.text);

    await page.evaluate((m) => (window as unknown as { __fieldwork: { enter(x: string): void } }).__fieldwork.enter(m), id);
    await page.clock.fastForward(250);
    expect(await fw(page, (f) => f.state())).toBe('flying-in');
    await page.screenshot({ path: `shots/fly-${id}-in-1.png` });
    // the course that Relativity opens with has none, so there only the flight itself is tried
    if (id !== 'relativity') expect((await labels(page)).filter(outside).length, 'the scene has labels outside the portal').toBeGreaterThan(0);
    expect(await leaking()).toEqual([]);
    for (const [i, ms] of [350, 150, 200].entries()) {
      await page.clock.fastForward(ms);
      await page.screenshot({ path: `shots/fly-${id}-in-${i + 2}.png` });
    }
    await page.clock.fastForward(1000);
    expect(await fw(page, (f) => f.state())).toBe('mode');
    await page.clock.fastForward(50);
    expect((await labels(page)).filter((l) => !l.visible)).toEqual([]);

    await fw(page, (f) => f.home());
    await page.clock.fastForward(600);
    await page.screenshot({ path: `shots/fly-${id}-out-1.png` });
    await page.clock.fastForward(550);
    expect(await fw(page, (f) => f.state())).toBe('flying-out');
    await page.screenshot({ path: `shots/fly-${id}-out-2.png` });
    expect(await leaking()).toEqual([]);
    expect(problems).toEqual([]);
  });
}

for (const id of ['vectors', 'matrices', 'quantum', 'relativity', 'tensors', 'strings']) {
  test(`${id}: the portal shows the scene itself, so landing changes nothing in the picture`, async ({ page }) => {
    await page.clock.install();
    await open(page);
    await fw(page, (f) => f.quality('high'));
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await page.evaluate((m) => {
      const f = (window as unknown as { __fieldwork: { enter(x: string): void; serialize(): { view: Record<string, unknown> }; deserialize(s: unknown): void; clock: { paused: { value: boolean } } } }).__fieldwork;
      f.enter(m);
      f.clock.paused.value = true;
      if (m === 'vectors') {
        const s = f.serialize();
        f.deserialize({ ...s, view: { ...s.view, tracers: 'off' } }); // they drift by themselves, also in a paused scene
      }
    }, id);
    let flown = 0;
    const fly = async (ms: number) => {
      await page.clock.fastForward(ms);
      flown += ms;
    };
    await fly(200);
    // the field worker answers in real time, which the stopped clock knows nothing about
    await expect.poll(async () => (await fly(20), fw(page, (f) => f.settled())), { intervals: [50] }).toBe(true);
    // 1.3 s of the 1.35 s flight: the disc covers the screen, the eased camera is 0.02 % from its end
    expect(flown).toBeLessThan(1200);
    while (flown < 1300) await fly(Math.min(300, 1300 - flown));
    expect(await fw(page, (f) => f.state())).toBe('flying-in');
    const through = await grab(page);
    await page.clock.fastForward(200);
    expect(await fw(page, (f) => f.state())).toBe('mode');
    // the one picture drawn at the moment of landing: it once showed the enlarged preview for a sixtieth of a second
    const moment = await grab(page);
    dump(`landing-${id}-moment`, moment);
    expect(changed(through, moment), 'the picture at the moment of landing').toBeLessThan(MIN_CHANGED);
    await page.clock.fastForward(50);
    const landed = await grab(page);
    dump(`landing-${id}-through`, through);
    dump(`landing-${id}-landed`, landed);
    const part = changed(through, landed);
    console.log(`landing in ${id}: ${(100 * part).toFixed(3)} % of the view changes`);
    expect(part).toBeLessThan(MIN_CHANGED); // below what a person notices (pixels.ts)
  });
}
