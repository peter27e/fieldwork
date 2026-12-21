import { expect, test, type Page } from '@playwright/test';
import { enterMode, fw, open, stepBy, watchConsole, type FW } from './helpers';
import { changed, dump, MIN_CHANGED, nudge, settled, type Shot } from './pixels';

/**
 * Every object and every slider of Matrices mode visibly changes the scene: the method of
 * `controls.spec.ts` (two runs from one saved scene that differ in a single action, compared pixel by
 * pixel). Loading a scene shows the whole map at once, so the map reading needs no steps.
 */
const MAP = {
  v: 1,
  factors: [[1.2, 0.5, 0, 0, 0.8, 0.2, 0.3, 0, 1]],
  objects: [],
  flow: { count: 2000, spread: 2.5, seed: 1 },
  challenge: null,
  view: { reading: 'map', path: 'svd', lattice: 'plane', ghosts: true, eigen: false, singular: false, repeat: true, held: null },
};
const FLOW = { ...MAP, factors: [[-0.2, -1, 0, 1, -0.2, 0, 0, 0, -0.5]], view: { ...MAP.view, reading: 'flow', lattice: 'off' } };
/** det A < 0: a mirrored group flips which side of a face is the front, and lines must survive that. */
const MIRRORED = { ...MAP, factors: [[1.2, 0.5, 0, 0, 0.8, 0.2, 0.3, 0, -1]], view: { ...MAP.view, ghosts: false } };
/** Half a time unit of flow. */
const FLOW_STEPS = 30;

async function run(page: Page, scene: typeof MAP, item: number | null, action?: () => Promise<void>): Promise<Shot> {
  await page.evaluate((s) => {
    const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
    f.clock.paused.value = true;
    f.deserialize(s);
    (document.activeElement as HTMLElement | null)?.blur();
  }, scene);
  await page.keyboard.press('Escape');
  await page.mouse.move(870, 560);
  if (item !== null) await page.keyboard.press(String(item));
  await page.mouse.move(1260, 60);
  if (action) await action();
  if (scene === FLOW) await stepBy(page, FLOW_STEPS);
  return settled(page);
}

async function start(page: Page): Promise<string[]> {
  const problems = watchConsole(page);
  await open(page);
  await fw(page, (f) => f.quality('high'));
  await enterMode(page, 'matrices');
  return problems;
}

test.describe.configure({ mode: 'parallel' });

const centre = ['Centre x', 'Centre y', 'Centre z'];
const PALETTE = [
  { n: 1, name: 'cube', sliders: ['Edge', ...centre] },
  { n: 2, name: 'sphere', sliders: ['Radius', ...centre] },
  { n: 3, name: 'points', sliders: ['Radius', 'Points', ...centre] },
  { n: 4, name: 'vector', sliders: ['Component x', 'Component y', 'Component z'] },
];

for (const p of PALETTE) {
  test(`${p.name} and its sliders`, async ({ page }) => {
    const problems = await start(page);
    const base = await run(page, MAP, null);
    const noise = changed(base, await run(page, MAP, null));
    const report = [`noise floor (same run twice): ${(noise * 100).toFixed(4)} %`];
    expect(noise, 'identical runs must give (nearly) identical pictures').toBeLessThan(MIN_CHANGED / 10);
    const fails: string[] = [];
    const note = (name: string, a: Shot, b: Shot): void => {
      const d = changed(a, b);
      report.push(`${name}: ${(d * 100).toFixed(3)} %`);
      dump(`matrices-${name}`, b);
      if (d < MIN_CHANGED) fails.push(name);
    };
    const placed = await run(page, MAP, p.n);
    note(`place ${p.name}`, base, placed);
    for (const s of p.sliders) note(`${p.name} · ${s}`, placed, await run(page, MAP, p.n, () => nudge(page, s)));
    console.log(report.join('\n'));
    expect(fails, report.join('\n')).toEqual([]);
    expect(problems).toEqual([]);
  });
}

/** Compare runs that differ in one action with the same scene left alone, and fail on any that shows too little. */
async function compare(page: Page, checks: [name: string, scene: typeof MAP, action: () => Promise<void>][]): Promise<void> {
  const problems = await start(page);
  const base = new Map<typeof MAP, Shot>();
  const report: string[] = [];
  const fails: string[] = [];
  for (const [name, scene, action] of checks) {
    if (!base.has(scene)) base.set(scene, await run(page, scene, null));
    const b = await run(page, scene, null, action);
    dump(`matrices-${name}`, b);
    const d = changed(base.get(scene)!, b);
    report.push(`${name}: ${(d * 100).toFixed(3)} %`);
    if (d < MIN_CHANGED) fails.push(name);
  }
  console.log(report.join('\n'));
  expect(fails, report.join('\n')).toEqual([]);
  expect(problems).toEqual([]);
}

test('the nine matrix entries', async ({ page }) => {
  await compare(
    page,
    [1, 2, 3].flatMap((row) =>
      [1, 2, 3].map((col): [string, typeof MAP, () => Promise<void>] => [
        `entry ${row}${col}`,
        MAP,
        async () => {
          await page.getByLabel(`A, row ${row}, column ${col}`).focus();
          for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
        },
      ]),
    ),
  );
});

test('stage, what is shown, and the flow', async ({ page }) => {
  const click = (name: string) => () => page.getByRole('button', { name, exact: true }).click();
  await compare(page, [
    [
      'stage',
      MAP,
      async () => {
        await page.getByRole('slider', { name: 'Stage', exact: true }).focus();
        for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
      },
    ],
    ...['Outlines before the map', 'Eigenvectors (yellow)', 'Singular directions (pink)', '3D', 'Off'].map((n): [string, typeof MAP, () => Promise<void>] => [n, MAP, click(n)]),
    ['grid of a mirrored space', MIRRORED, click('Off')],
    ['particles', FLOW, () => nudge(page, 'Particles')],
    ['start within', FLOW, () => nudge(page, 'Start within', 5)],
  ]);
});
