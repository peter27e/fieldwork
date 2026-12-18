import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { enterVectors, fw, open, watchConsole } from './helpers';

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

/** A screenshot of the view: the PNG (for dumping) and its decoded pixels (for comparing). */
interface Shot {
  png: Buffer;
  width: number;
  height: number;
  /** Bytes per pixel: 3 (RGB) or 4 (RGBA). */
  channels: number;
  px: Uint8Array;
}

/**
 * Decodes the PNGs Chromium's screenshots are (8 bit, RGB or RGBA, not interlaced) in Node. Decoding
 * them in the page took ~3 s per comparison (two images through the protocol, then canvas readback
 * under SwiftShader); this takes milliseconds. Other PNG kinds are rejected, not misread.
 */
function decodePng(png: Buffer): Shot {
  if (png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [depth, colour, , , interlace] = data.subarray(8, 13);
      if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) {
        throw new Error(`unsupported PNG: bit depth ${depth}, colour type ${colour}, interlace ${interlace}`);
      }
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('truncated PNG');
  const px = new Uint8Array(height * stride);
  // undo the per-row filters (PNG spec, section 9): a = left, b = up, c = up-left, same channel
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[row + x - channels]! : 0;
      const b = y > 0 ? px[row - stride + x]! : 0;
      const c = x >= channels && y > 0 ? px[row - stride + x - channels]! : 0;
      let pred: number;
      if (filter === 0) pred = 0;
      else if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw new Error(`bad PNG filter ${filter}`);
      px[row + x] = (raw[src + x]! + pred) & 255;
    }
  }
  return { png, width, height, channels, px };
}

/** Set FW_CONTROLS_DUMP to a folder to keep every compared picture (for looking at a failure). */
function dump(name: string, shot: Shot): void {
  const dir = process.env.FW_CONTROLS_DUMP;
  if (dir) writeFileSync(join(dir, `${name.replace(/[^\w.-]+/g, '_')}.png`), shot.png);
}

async function grab(page: Page): Promise<Shot> {
  const png = await page.screenshot({ clip: CLIP, mask: [page.locator('.scene-label'), page.locator('.probe')], animations: 'disabled' });
  return decodePng(png);
}

/** Fraction of pixels whose largest colour-channel difference exceeds PIXEL_DELTA. */
function changed(a: Shot, b: Shot): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('compared pictures differ in size');
  const n = a.width * a.height;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const ia = i * a.channels;
    const ib = i * b.channels;
    const d = Math.max(Math.abs(a.px[ia]! - b.px[ib]!), Math.abs(a.px[ia + 1]! - b.px[ib + 1]!), Math.abs(a.px[ia + 2]! - b.px[ib + 2]!));
    if (d > PIXEL_DELTA) count++;
  }
  return count / n;
}

/**
 * Wait until the app has nothing pending (steps taken, field worker answered, overlays and beam
 * updated) at two animation frames in a row, so a frame of the final state has been drawn whatever
 * the order of our callback and the app's within a frame; then take the picture.
 */
async function settled(page: Page): Promise<Shot> {
  await fw(
    page,
    (f) =>
      new Promise<void>((resolve, reject) => {
        const t0 = performance.now();
        let calm = 0;
        const tick = (): void => {
          calm = f.settled() ? calm + 1 : 0;
          if (calm >= 2) resolve();
          else if (performance.now() - t0 > 20_000) reject(new Error('scene never settled'));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  return grab(page);
}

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

/**
 * Ten ArrowRight presses on the focused slider. Plain key presses, not `locator.press`: the locator
 * re-checks visibility and stability before every press, which waits for frames (~1 s per press
 * under SwiftShader). Focus is checked afterwards, so a press that went elsewhere fails the test.
 */
async function nudge(page: Page, label: string, presses = 10): Promise<void> {
  const track = page.getByRole('slider', { name: label, exact: true });
  await track.focus();
  for (let i = 0; i < presses; i++) await page.keyboard.press('ArrowRight');
  await expect(track, `slider "${label}" kept the focus for all ${presses} presses`).toBeFocused();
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
    const noise = changed(without, again);
    report.push(`noise floor (same run twice): ${(noise * 100).toFixed(4)} %`);
    expect(noise, 'identical runs must give (nearly) identical pictures').toBeLessThan(MIN_CHANGED / 10);
    const fails: string[] = [];
    // the scene without the new object, advanced by the same number of steps as the run it is compared to
    const bases = new Map<number, Shot>([[STEPS, without]]);
    for (const p of PALETTE) {
      const steps = p.steps ?? STEPS;
      if (!bases.has(steps)) bases.set(steps, await run(page, BASE, null, undefined, steps));
      const placed = await run(page, BASE, p.n, undefined, steps);
      dump(`place-${p.n}`, placed);
      const d = changed(bases.get(steps)!, placed);
      report.push(`place ${p.name}: ${(d * 100).toFixed(3)} %`);
      if (d < MIN_CHANGED) fails.push(`placing ${p.name}`);
      for (const s of p.sliders) {
        const moved = await run(page, BASE, p.n, () => nudge(page, s), steps);
        dump(`place-${p.n}-${s}`, moved);
        const ds = changed(placed, moved);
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
