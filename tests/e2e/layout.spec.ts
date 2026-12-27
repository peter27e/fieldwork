import { expect, test, type Page } from '@playwright/test';
import { enterMode, open, waitState } from './helpers';

test.describe.configure({ mode: 'parallel' });

const PRESETS = {
  vectors: ['dipole', 'gauss', 'wires', 'cyclotron', 'exb', 'trap', 'quadrupole', 'empty'],
  matrices: ['identity', 'shear', 'stretch', 'rotation', 'reflection', 'flatten', 'noncommuting', 'spiral', 'saddle'],
  'quantum/waves': ['slits', 'tunnel', 'bowl', 'corral', 'crossing', 'free'],
  'quantum/atoms': ['beat', 'ground', 'shells', 'clover', 'rydberg'],
  'quantum/spin': ['resonance', 'precession', 'sterngerlach'],
  'relativity/flight': ['warp', 'gallery', 'twins', 'flashes'],
  'relativity/hole': ['look', 'clocks', 'rosette'],
  'relativity/masses': ['ring', 'beam', 'clocks'],
  'tensors/stress': ['pull', 'shear', 'pressure', 'bend', 'general', 'rubber'],
  'tensors/body': ['wingnut', 'book', 'stable', 'top', 'gyroscope', 'pendulum', 'dumbbell'],
  'tensors/surface': ['hill', 'sphere', 'saddle', 'ring', 'dent', 'planet'],
  'strings/motion': ['circles', 'ring', 'rod', 'openRod', 'square', 'smooth', 'whip', 'flying'],
  'strings/vibrations': ['propeller', 'photon', 'dilaton', 'hidden', 'heavy', 'star', 'chord', 'tachyon', 'tooFew'],
  'strings/circle': ['spiral', 'wound', 'runner', 'crown', 'wide', 'narrow', 'special', 'unaware'],
  'strings/shape': ['whole', 'one', 'flower', 'everywhere'],
};
/** Common laptop and desktop windows, and one narrow one where the bar no longer fits beside the formula. */
const WIDTHS = [1100, 1280, 1366, 1440, 1536, 1680, 1920];

type Box = { left: number; right: number; top: number; bottom: number };
const boxes = (page: Page): Promise<Record<'formula' | 'bar' | 'column' | 'info' | 'note', Box | null>> =>
  page.evaluate(() => {
    const box = (sel: string): Box | null => {
      const el = document.querySelector(sel);
      if (!el || (el as HTMLElement).offsetParent === null) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    return { formula: box('.formula'), bar: box('.timebar'), column: box('.side-column'), info: box('.info'), note: box('.mode-note') };
  });
/** Two boxes overlap when they share more than a pixel in both directions. */
const overlap = (a: Box | null, b: Box | null): boolean =>
  !!a && !!b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

for (const mode of ['vectors', 'matrices', 'quantum/waves', 'quantum/atoms', 'quantum/spin', 'relativity/flight', 'relativity/hole', 'relativity/masses', 'tensors/stress', 'tensors/body', 'tensors/surface', 'strings/motion', 'strings/vibrations', 'strings/circle', 'strings/shape'] as const) {
  test(`${mode}: the playback bar, the formula panel and the right column never cover each other`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, `#/${mode}`);
    await waitState(page, 'mode');
    for (const preset of PRESETS[mode]) {
      await page.evaluate((p) => (window as unknown as { __fieldwork: { preset(id: string): void } }).__fieldwork.preset(p), preset);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        // the layout follows within one slow tick (0.1 s)
        await expect
          .poll(async () => {
            const b = await boxes(page);
            const clash = [
              overlap(b.formula, b.bar) && 'formula/bar',
              overlap(b.bar, b.column) && 'bar/column',
              overlap(b.formula, b.column) && 'formula/column',
              b.bar && (b.bar.left < 0 || b.bar.right > width) && 'bar outside the window',
              // Strings has a sentence that has to stay readable
              mode.startsWith('strings/') !== (b.note !== null && b.note.right > b.note.left) && 'note there or not',
              overlap(b.note, b.bar) && 'note/bar',
              overlap(b.note, b.formula) && 'note/formula',
              overlap(b.note, b.column) && 'note/column',
              b.note && (b.note.left < 0 || b.note.right > width || b.note.bottom > 900) && 'note outside the window',
            ].filter(Boolean);
            return clash.join(', ');
          }, { message: `${preset} at ${width} px`, timeout: 2000 })
          .toBe('');
      }
    }
    // the explanation card sits above the formula panel and must not hide the bar either, even when narrow
    await page.keyboard.press('i');
    for (const width of [1100, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => { const b = await boxes(page); return overlap(b.info, b.bar) || overlap(b.info, b.note); }, { message: `info at ${width} px`, timeout: 2000 }).toBe(false);
    }
  });
}

test('the bar and formula keep clear with the rail hidden and survive collapsing the interface', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await enterMode(page, 'matrices');
  await page.evaluate(() => ((document.querySelector('.rail') as HTMLElement).style.display = 'none'));
  await expect
    .poll(async () => { const b = await boxes(page); return overlap(b.formula, b.bar) || overlap(b.bar, b.column) || overlap(b.formula, b.column); }, { timeout: 2000 })
    .toBe(false);
  await page.evaluate(() => document.querySelector('#ui')!.classList.toggle('collapsed', true));
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('#ui')!.classList.toggle('collapsed', false));
  await expect
    .poll(async () => { const b = await boxes(page); return overlap(b.formula, b.bar) || overlap(b.bar, b.column); }, { timeout: 2000 })
    .toBe(false);
});

for (const scene of ['strings/motion', 'strings/vibrations', 'strings/circle', 'strings/shape', 'tensors/stress', 'tensors/body', 'tensors/surface', 'relativity/flight', 'relativity/hole', 'relativity/masses', 'quantum/waves', 'matrices', 'vectors']) {
  test(`${scene}: in a small window the top bar stays inside, and no panel on the left covers another`, async ({ page }) => {
    await open(page, `#/${scene}`);
    await waitState(page, 'mode');
    for (const [width, height] of [[1100, 700], [1280, 720], [1366, 768], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => page.evaluate(() => {
          const seen = (e: Element): DOMRect | null => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
          const bad: string[] = [];
          for (const e of document.querySelectorAll('.topbar button, .topbar select')) {
            const r = seen(e);
            if (r && (r.left < 0 || r.right > innerWidth || r.bottom > 50)) bad.push(`outside: ${e.textContent || e.getAttribute('title')}`);
          }
          const panels = ['.guide', '.formula', '.spacetime', '.flat-view', '.timebar', '.mode-note', '.side-column'].flatMap((s) => [...document.querySelectorAll(s)].flatMap((e) => (seen(e) ? [[s, seen(e)!] as const] : [])));
          panels.forEach(([a, p], i) => panels.slice(i + 1).forEach(([b, q]) => {
            if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) bad.push(`${a} on ${b}`);
          }));
          return bad.join(', ');
        }), { message: `${width} × ${height}`, timeout: 3000 })
        .toBe('');
    }
  });
}
