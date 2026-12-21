import { expect, test, type Page } from '@playwright/test';
import { enterVectors, fw, open, watchConsole } from './helpers';
import { changed, dump, MIN_CHANGED, nudge, settled, type Shot } from './pixels';

/**
 * Milestone 1, point 4: every object and every slider visibly changes the simulation.
 *
 * Method: two runs from the same serialized scene, identical except for one action (placing an object,
 * or moving one slider by keyboard, ten presses = 20 % of its range). Each run is paused, advanced by
 * the same number of single steps (the clock's `singleStep`, so the step count is exact and does not
 * depend on frame timing; beam emission is hashed from slot and cycle, so it is deterministic too),
 * then left until the app reports that nothing is pending (`__fieldwork.settled()`: no queued steps,
 * field worker answered, throttled overlays and GPU beam steps done) for two frames in a row. The scene
 * area is compared pixel by pixel, with HTML labels masked (their text changes with the values and
 * would count as a change without the simulation changing). The same run done twice gives the noise
 * floor.
 */

/** Steps after the action: 240 · dt = 60 natural units ≈ 2 ns, enough for particles to move visibly. */
const STEPS = 240;
/**
 * A beam at the gun's default β = 0.02 needs longer to show its shape: 1600 · dt = 400 units ≈ 13 ns,
 * 8 cm of travel. Queued 400 per frame, below the beam's cap of 480 substeps per frame.
 */
const GUN_STEPS = 1600;
const BATCH = 400;

/** Fixed background scene: a charge, a wire and a test particle, so field-dependent constants show. */
const BASE = {
  v: 1,
  objects: [
    { kind: 'charge', id: 'c1', pos: [-4, 0, 2], q: 2, radius: 0.25 },
    { kind: 'wire', id: 'w1', point: [4, 0, -3], dir: [0, 1, 0], current: 1, radius: 0.12 },
    { kind: 'particle', id: 'p1', pos: [0, 0, 5], dir: [1, 0, 0], speed: 0.05, species: 'electron' },
  ],
  view: { eLines: true, bLines: true, lineMode: 'plane', lineDensity: 8, equipotentials: false, arrows: false, tracers: 'off', slice: 'none', sliceHeight: 0, trails: true, forces: true },
  constants: { eps0: 1, c: 1 },
  challenge: null,
  palette: null,
};

type Scene = typeof BASE;

/**
 * One run: load `scene`, optionally place palette item `item` (1-based, at the pointer), apply
 * `action`, then advance `steps` single steps and return the settled picture.
 */
async function run(page: Page, scene: Scene, item: number | null, action?: () => Promise<void>, steps = STEPS): Promise<Shot> {
  await fw(page, (f) => (f.clock.paused.value = true));
  await page.evaluate((s) => (window as unknown as { __fieldwork: { deserialize(s: unknown): void } }).__fieldwork.deserialize(s), scene);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(870, 450); // number keys place at the pointer: the middle of the compared view
  if (item !== null) await page.keyboard.press(String(item));
  await page.mouse.move(1260, 60); // away again, so no hover highlight or probe sits on the object
  if (action) await action();
  for (let done = 0; done < steps; done += BATCH) {
    await page.evaluate((n) => {
      const c = (window as unknown as { __fieldwork: { clock: { singleStep(): void } } }).__fieldwork.clock;
      for (let i = 0; i < n; i++) c.singleStep();
      return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, Math.min(BATCH, steps - done));
  }
  return settled(page);
}

const PALETTE: { n: number; name: string; sliders: string[]; steps?: number }[] = [
  { n: 1, name: '+q', sliders: ['Charge', 'Ball radius'] },
  { n: 2, name: '−q', sliders: ['Charge', 'Ball radius'] },
  { n: 3, name: 'wire', sliders: ['Current', 'Wire radius'] },
  { n: 4, name: 'E₀', sliders: ['Strength'] },
  { n: 5, name: 'B₀', sliders: ['Strength'] },
  { n: 6, name: 'e⁻', sliders: ['Launch speed'] },
  { n: 7, name: 'gun', sliders: ['Launch speed', 'Beam spread'], steps: GUN_STEPS },
  { n: 8, name: 'Gauss surface', sliders: ['Size', 'Stretch x', 'Stretch y', 'Stretch z'] },
  { n: 9, name: 'Ampère loop', sliders: ['Size', 'Stretch 1', 'Stretch 2'] },
];

test.describe('every object and slider visibly changes the simulation', () => {
  test.describe.configure({ mode: 'parallel' });
  test.setTimeout(600_000);

  for (const p of PALETTE) {
    test(`${p.name} and its sliders`, async ({ page }) => {
      const problems = watchConsole(page);
      await open(page);
      await fw(page, (f) => f.quality('high'));
      await enterVectors(page);
      const report: string[] = [];
      const steps = p.steps ?? STEPS;
      // the scene without the new object, advanced by the same number of steps as the run it is compared to
      const without = await run(page, BASE, null, undefined, steps);
      dump(`base-${p.n}`, without);
      const noise = changed(without, await run(page, BASE, null, undefined, steps));
      report.push(`noise floor (same run twice): ${(noise * 100).toFixed(4)} %`);
      expect(noise, 'identical runs must give (nearly) identical pictures').toBeLessThan(MIN_CHANGED / 10);
      const fails: string[] = [];
      const placed = await run(page, BASE, p.n, undefined, steps);
      dump(`place-${p.n}`, placed);
      const d = changed(without, placed);
      report.push(`place ${p.name}: ${(d * 100).toFixed(3)} %`);
      if (d < MIN_CHANGED) fails.push(`placing ${p.name}`);
      for (const s of p.sliders) {
        const moved = await run(page, BASE, p.n, () => nudge(page, s), steps);
        dump(`place-${p.n}-${s}`, moved);
        const ds = changed(placed, moved);
        report.push(`  ${p.name} · ${s}: ${(ds * 100).toFixed(3)} %`);
        if (ds < MIN_CHANGED) fails.push(`${p.name} slider "${s}"`);
      }
      console.log(report.join('\n'));
      expect(fails, report.join('\n')).toEqual([]);
      expect(problems).toEqual([]);
    });
  }

  test('view and constants sliders', async ({ page }) => {
    const problems = watchConsole(page);
    await open(page);
    await fw(page, (f) => f.quality('high'));
    await enterVectors(page);
    const report: string[] = [];
    const fails: string[] = [];
    // runs are deterministic, so one run without the action serves every check on the same scene
    const before = new Map<Scene, Shot>();
    const check = async (name: string, scene: Scene, action: () => Promise<void>): Promise<void> => {
      if (!before.has(scene)) before.set(scene, await run(page, scene, null));
      const a = before.get(scene)!;
      const b = await run(page, scene, null, action);
      dump(`view-${name}`, b);
      const d = changed(a, b);
      report.push(`${name}: ${(d * 100).toFixed(3)} %`);
      if (d < MIN_CHANGED) fails.push(name);
    };
    await check('Line density', BASE, () => nudge(page, 'Line density'));
    // the slice height matters only while a slice is shown
    const sliced = { ...BASE, view: { ...BASE.view, slice: 'potential' } };
    await check('Slice height', sliced, () => nudge(page, 'Slice height'));
    const whatIf = async (label: string): Promise<void> => {
      await page.getByRole('button', { name: 'What if?' }).click();
      await nudge(page, label);
    };
    await check('ε₀ (what if)', BASE, () => whatIf('Vacuum permittivity'));
    await check('c (what if)', BASE, () => whatIf('Speed of light'));
    dump('view-base', before.get(BASE)!);
    dump('view-base-sliced', before.get(sliced)!);
    console.log(report.join('\n'));
    expect(fails, report.join('\n')).toEqual([]);
    expect(problems).toEqual([]);
  });
});
