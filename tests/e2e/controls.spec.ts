import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { enterVectors, fw, open, watchConsole } from './helpers';

/**
 * Milestone 1, point 4: every object and every slider visibly changes the simulation.
 *
 * Method: two runs from the same serialized scene, identical except for one action (placing an object,
 * or moving one slider by keyboard, ten presses = 20 % of its range). Each run is paused, advanced by
 * the same number of single steps (the clock's `singleStep`, so the step count is exact and does not
 * depend on frame timing; beam emission is hashed from slot and cycle, so it is deterministic too),
 * then left until two consecutive screenshots agree (the field worker has answered). The scene area is
 * compared pixel by pixel, with HTML labels masked (their text changes with the values and would count
 * as a change without the simulation changing). The same run done twice gives the noise floor.
 */

/** The 3D view between the formula panel (x < 460) and the right column (x > 1275), above the transport. */
const CLIP = { x: 470, y: 50, width: 800, height: 790 };
/** A pixel counts as changed past this colour difference (of 255): well above PNG/dither noise of 1–2. */
const PIXEL_DELTA = 24;
/**
 * A control "visibly changes" the scene when at least this fraction of the view changes. 0.1 % of
 * 632 000 px is 632 px, about a 25 × 25 px patch, or a moved line a few hundred pixels long: something a
 * person notices when comparing. The measured noise floor between identical runs must be far below it.
 */
const MIN_CHANGED = 0.001;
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

/** Set FW_CONTROLS_DUMP to a folder to keep every compared picture (for looking at a failure). */
function dump(name: string, b64: string): void {
  const dir = process.env.FW_CONTROLS_DUMP;
  if (dir) writeFileSync(join(dir, `${name.replace(/[^\w.-]+/g, '_')}.png`), Buffer.from(b64, 'base64'));
}

async function grab(page: Page): Promise<string> {
  const png = await page.screenshot({ clip: CLIP, mask: [page.locator('.scene-label'), page.locator('.probe')], animations: 'disabled' });
  return png.toString('base64');
}

/** Fraction of pixels whose largest channel difference exceeds PIXEL_DELTA. */
async function changed(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    async ([a, b, delta]) => {
      const load = async (s: string): Promise<Uint8ClampedArray> => {
        const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
        const c = new OffscreenCanvas(bm.width, bm.height);
        const x = c.getContext('2d')!;
        x.drawImage(bm, 0, 0);
        return x.getImageData(0, 0, bm.width, bm.height).data;
      };
      const A = await load(a as string);
      const B = await load(b as string);
      let n = 0;
      for (let i = 0; i < A.length; i += 4) {
        const d = Math.max(Math.abs(A[i]! - B[i]!), Math.abs(A[i + 1]! - B[i + 1]!), Math.abs(A[i + 2]! - B[i + 2]!));
        if (d > (delta as number)) n++;
      }
      return n / (A.length / 4);
    },
    [a, b, PIXEL_DELTA] as const,
  );
}

/** Wait until the picture stops changing (field worker answered, steps taken), then return it. */
async function settled(page: Page): Promise<string> {
  let prev = await grab(page);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(400);
    const cur = await grab(page);
    if ((await changed(page, prev, cur)) === 0) return cur;
    prev = cur;
  }
  throw new Error('scene never settled');
}

/**
 * One run: load `scene`, optionally place palette item `item` (1-based, at the pointer), apply
 * `action`, then advance STEPS single steps and return the settled picture.
 */
async function run(page: Page, scene: Scene, item: number | null, action?: () => Promise<void>, steps = STEPS): Promise<string> {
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

async function nudge(page: Page, label: string, presses = 10): Promise<void> {
  const track = page.getByRole('slider', { name: label, exact: true });
  await track.focus();
  for (let i = 0; i < presses; i++) await track.press('ArrowRight');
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
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(600_000);

  test('objects and their sliders', async ({ page }) => {
    const problems = watchConsole(page);
    await open(page);
    await fw(page, (f) => f.quality('high'));
    await enterVectors(page);
    const report: string[] = [];
    const without = await run(page, BASE, null);
    const again = await run(page, BASE, null);
    dump('base', without);
    const noise = await changed(page, without, again);
    report.push(`noise floor (same run twice): ${(noise * 100).toFixed(4)} %`);
    expect(noise, 'identical runs must give (nearly) identical pictures').toBeLessThan(MIN_CHANGED / 10);
    const fails: string[] = [];
    // the scene without the new object, advanced by the same number of steps as the run it is compared to
    const bases = new Map<number, string>([[STEPS, without]]);
    for (const p of PALETTE) {
      const steps = p.steps ?? STEPS;
      if (!bases.has(steps)) bases.set(steps, await run(page, BASE, null, undefined, steps));
      const placed = await run(page, BASE, p.n, undefined, steps);
      dump(`place-${p.n}`, placed);
      const d = await changed(page, bases.get(steps)!, placed);
      report.push(`place ${p.name}: ${(d * 100).toFixed(3)} %`);
      if (d < MIN_CHANGED) fails.push(`placing ${p.name}`);
      for (const s of p.sliders) {
        const moved = await run(page, BASE, p.n, () => nudge(page, s), steps);
        dump(`place-${p.n}-${s}`, moved);
        const ds = await changed(page, placed, moved);
        report.push(`  ${p.name} · ${s}: ${(ds * 100).toFixed(3)} %`);
        if (ds < MIN_CHANGED) fails.push(`${p.name} slider "${s}"`);
      }
    }
    console.log(report.join('\n'));
    expect(fails, report.join('\n')).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('view and constants sliders', async ({ page }) => {
    const problems = watchConsole(page);
    await open(page);
    await fw(page, (f) => f.quality('high'));
    await enterVectors(page);
    const report: string[] = [];
    const fails: string[] = [];
    const check = async (name: string, scene: Scene, action: () => Promise<void>): Promise<void> => {
      const a = await run(page, scene, null);
      const b = await run(page, scene, null, action);
      const d = await changed(page, a, b);
      report.push(`${name}: ${(d * 100).toFixed(3)} %`);
      if (d < MIN_CHANGED) fails.push(name);
    };
    await check('Line density', BASE, () => nudge(page, 'Line density'));
    // the slice height matters only while a slice is shown
    await check('Slice height', { ...BASE, view: { ...BASE.view, slice: 'potential' } }, () => nudge(page, 'Slice height'));
    const whatIf = async (label: string): Promise<void> => {
      await page.getByRole('button', { name: 'What if?' }).click();
      await nudge(page, label);
    };
    await check('ε₀ (what if)', BASE, () => whatIf('Vacuum permittivity'));
    await check('c (what if)', BASE, () => whatIf('Speed of light'));
    console.log(report.join('\n'));
    expect(fails, report.join('\n')).toEqual([]);
    expect(problems).toEqual([]);
  });
});
