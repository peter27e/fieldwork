import { expect, test, type Page } from '@playwright/test';
import { fw, open, waitState, watchConsole, type FW } from './helpers';
import { changed, settled as picture } from './pixels';

/** Objects of the Vectors mode under the pointer: what is drawn is where the simulation has it, and a drag survives whatever happens in between. */
type Obj = { kind: string; id: string; [key: string]: unknown };
type Setup = { objects: Obj[]; view: Record<string, unknown> };
type Win = { __fieldwork: FW };

const VIEW = { eLines: false, bLines: false, equipotentials: false, arrows: false, tracers: 'off', slice: 'none', trails: false, forces: false };
const GAUSS = { kind: 'surface', id: 'g', center: [-4, 0, 0], radius: 1.5, axes: [1, 1, 1], bumps: [] };
const LOOP = { kind: 'loop', id: 'l', center: [0, 0, 0], normal: [0, 1, 0], radius: 3, stretch: [1, 1], bumps: [] };

const scene = (page: Page): Promise<Setup> => fw(page, (f) => JSON.parse(JSON.stringify(f.serialize()))) as Promise<Setup>;
const settled = (page: Page): Promise<unknown> => page.waitForFunction(() => (window as unknown as Win).__fieldwork.settled());
const cursor = (page: Page): Promise<string> => page.evaluate(() => document.getElementById('gl')!.style.cursor);

async function load(page: Page, objects: unknown[]): Promise<void> {
  await page.evaluate(([list, view]) => {
    const f = (window as unknown as Win).__fieldwork;
    const s = structuredClone(f.serialize()) as Setup;
    f.deserialize({ ...s, objects: list, view: { ...s.view, ...(view as object) } });
  }, [objects, VIEW] as const);
  await fw(page, (f) => f.camera([0, 25, 0.001], [0, 0, 0]));
  await settled(page);
}

/** Screen position of a point of the plane y = 0, seen from 25 cm above with a view of 42°. */
function px(page: Page, x: number, z: number): { x: number; y: number } {
  const { width, height } = page.viewportSize()!;
  const perCm = height / 2 / (25 * Math.tan((21 * Math.PI) / 180));
  return { x: width / 2 + x * perCm, y: height / 2 + z * perCm };
}

async function to(page: Page, x: number, z: number, steps = 6): Promise<void> {
  const p = px(page, x, z);
  await page.mouse.move(p.x, p.y, { steps });
}

/** What the pointer finds there: 'grab' over an object, '' over nothing. */
async function finds(page: Page, x: number, z: number, want: '' | 'grab'): Promise<void> {
  await expect(async () => {
    await to(page, x + 0.05, z, 1);
    await to(page, x, z, 1);
    expect(await cursor(page), `at x = ${x}, z = ${z}`).toBe(want);
  }).toPass({ timeout: 4000 });
}

let problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems = watchConsole(page);
  await open(page, '#/vectors');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('low'));
  await fw(page, (f) => { f.clock.paused.value = true; });
});
test.afterEach(() => expect(problems).toEqual([]));

test('a dragged Gauss surface is drawn where it was put, and Undo brings the picture back', async ({ page }) => {
  await load(page, [GAUSS]);
  await finds(page, -4, 0, 'grab');
  await page.mouse.down();
  await to(page, 3, 1);
  await page.mouse.up();
  const c = (await scene(page)).objects[0]!.center as number[];
  expect(Math.hypot(c[0]! - 3, c[2]! - 1)).toBeLessThan(0.1); // a pixel is 0.02 cm; the first 3 pixels only start the drag
  await finds(page, 3, 1, 'grab');
  await finds(page, -4, 0, '');
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => (await scene(page)).objects[0]!.center).toEqual([-4, 0, 0]);
  await finds(page, -4, 0, 'grab');
  await finds(page, 3, 1, '');
});

test('a loop is drawn where it is, and turned as it is', async ({ page }) => {
  await load(page, [LOOP]);
  await finds(page, 3, 0, 'grab');
  await load(page, [{ ...LOOP, center: [2, 0, 1] }]);
  await finds(page, 5, 1, 'grab');
  await finds(page, 3, 0, '');
  await load(page, [{ ...LOOP, normal: [1, 0, 0] }]); // now upright: from above a line along z
  await finds(page, 0, 2, 'grab');
  await finds(page, 3, 0, '');
});

test('a Gauss surface is brighter while it is selected, and only then', async ({ page }) => {
  await load(page, [{ ...GAUSS, center: [0, 0, 0], radius: 4 }]);
  await to(page, 0, 8);
  const before = await picture(page);
  await to(page, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await to(page, 0, 8);
  await settled(page);
  expect(changed(before, await picture(page))).toBeGreaterThan(0.002);
  await page.keyboard.press('Escape');
  await settled(page);
  expect(changed(before, await picture(page))).toBeLessThan(0.0005);
});

test('Undo and Delete in the middle of a drag end it', async ({ page }) => {
  await load(page, [GAUSS]);
  await fw(page, (f) => f.preset('empty'));
  await load(page, [GAUSS]);
  // one step to undo: the surface moved a little
  await finds(page, -4, 0, 'grab');
  await page.mouse.down();
  await to(page, -3, 0);
  await page.mouse.up();
  await finds(page, -3, 1, 'grab');
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await to(page, -3, 2);
  await page.keyboard.up('Alt');
  expect((await scene(page)).objects[0]!.bumps).toHaveLength(1);
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => (await scene(page)).objects[0]!.bumps).toEqual([]);
  const undone = await scene(page);
  await to(page, -3, 4);
  await page.mouse.up();
  expect(await scene(page)).toEqual(undone);

  // the same with Delete
  await finds(page, -4, 0, 'grab');
  await page.mouse.down();
  await to(page, -2, 0);
  await page.keyboard.press('Delete');
  await to(page, 0, 0);
  await page.mouse.up();
  expect((await scene(page)).objects).toEqual([]);
  await page.keyboard.press('Meta+z'); // one step back is the surface, not an empty scene again
  await expect.poll(async () => (await scene(page)).objects).toHaveLength(1);
});

test('holding X flips the sign once', async ({ page }) => {
  await load(page, [{ kind: 'charge', id: 'q', pos: [0, 0, 0], q: 2, radius: 0.5 }]);
  await to(page, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  for (let i = 0; i < 4; i++) await page.keyboard.down('x'); // the second and later ones are repeats
  await page.keyboard.up('x');
  expect((await scene(page)).objects[0]!.q).toBe(-2);
});

test('the speed handle: the nearer to the particle the slower, down to the slowest', async ({ page }) => {
  await load(page, [{ kind: 'particle', id: 'p', pos: [0, 0, 0], dir: [1, 0, 0], speed: 0.25, species: 'electron' }]);
  await to(page, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  const speed = async (): Promise<number> => (await scene(page)).objects[0]!.speed as number;
  await to(page, 0.6 + 2.4 * 0.5, 0);
  await expect.poll(() => cursor(page)).toBe('crosshair');
  await page.mouse.down();
  const seen: number[] = [];
  for (const x of [1.4, 1, 0.6, 0.4, 0.2]) {
    await to(page, x, 0);
    seen.push(await speed());
  }
  await page.mouse.up();
  for (let i = 1; i < seen.length; i++) expect(seen[i]!, `${seen}`).toBeLessThanOrEqual(seen[i - 1]!);
  expect(seen.at(-1)).toBe(1e-4);
});
