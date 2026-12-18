import { expect, test } from '@playwright/test';
import { enterVectors, fw, open, watchConsole } from './helpers';

/**
 * Hovering a term in the formula panel shows its note. Reported 2026-12-18: the whole page jittered
 * while the cursor rested on the panel. The note was laid out inside the panel, so a long note made the
 * panel wider (and sometimes taller); the centred formulas moved, the term left the cursor, the note
 * cleared, the panel shrank, and the cycle repeated every frame, toggling the scene highlight with it.
 * Hover feedback must not move what is being hovered.
 */
test('hovering a formula term keeps the panel and the term still', async ({ page }) => {
  // 13 terms × 12 frames at the few fps of headless software rendering under load
  test.setTimeout(240_000);
  const errors = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await page.waitForTimeout(1000);

  // for each term, a point where it is the innermost term (terms nest: the Lorentz force holds q·E)
  const terms = await page.evaluate(() => {
    const out: { id: string; x: number; y: number }[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('.formula [data-term]')) {
      const b = e.getBoundingClientRect();
      search: for (let fy = 0.5; fy > 0.05; fy -= 0.15) {
        for (const sy of [1, -1]) {
          for (let fx = 0.5; fx > 0.02; fx -= 0.08) {
            for (const sx of [1, -1]) {
              const x = b.left + b.width * (0.5 + sx * (0.5 - fx)), y = b.top + b.height * (0.5 + sy * (0.5 - fy));
              if (document.elementFromPoint(x, y)?.closest('[data-term]') === e) {
                out.push({ id: e.dataset.term!, x, y });
                break search;
              }
            }
          }
        }
      }
    }
    return out;
  });
  expect(terms.length).toBeGreaterThan(5);

  for (const t of terms) {
    await page.mouse.move(t.x, t.y);
    // 12 frames: the reported cycle flips the panel every frame
    const r = await page.evaluate(async ({ x, y }) => {
      const boxes = new Set<string>();
      const under = new Set<string>();
      for (let i = 0; i < 12; i++) {
        await new Promise((res) => requestAnimationFrame(res));
        const b = document.querySelector('.formula')!.getBoundingClientRect();
        boxes.add([b.left, b.top, b.width, b.height].map((v) => v.toFixed(1)).join(' '));
        const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-term]');
        under.add(el?.dataset.term ?? '(none)');
      }
      return { boxes: [...boxes], under: [...under], note: document.querySelector('.formula .term-note')?.textContent ?? '' };
    }, t);
    expect(r.boxes, `panel box while hovering ${t.id}`).toHaveLength(1);
    expect(r.under, `term under the cursor while hovering ${t.id}`).toEqual([t.id]);
    expect(r.note.length, `note shown for ${t.id}`).toBeGreaterThan(0);
  }

  // leaving the panel clears the note
  await page.mouse.move(800, 300);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.querySelector('.formula .term-note')?.textContent ?? '')).toBe('');
  expect(errors).toEqual([]);
});

test('the term note is drawn above the info panel', async ({ page }) => {
  const errors = watchConsole(page);
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.ui.info(true));
  await page.waitForTimeout(500);
  const p = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('.formula [data-term="distance"]')!.getBoundingClientRect();
    return { x: b.left + 3, y: b.top + b.height / 2 };
  });
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(200);
  const r = await page.evaluate(() => {
    const note = document.querySelector<HTMLElement>('.formula .term-note')!;
    const info = document.querySelector<HTMLElement>('.info')!.getBoundingClientRect();
    const b = note.getBoundingClientRect();
    // the note's top edge, where it meets the info panel's bottom
    const x = b.left + b.width / 2, y = b.top + 4;
    // hit-testing follows the paint order, but skips pointer-events: none (which the note has)
    note.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(x, y);
    note.style.pointerEvents = '';
    return { overlapsInfo: y < info.bottom, topIsNote: note.contains(top) };
  });
  expect(r.overlapsInfo, 'the long note reaches into the info panel (precondition)').toBe(true);
  expect(r.topIsNote, 'the note, not the info panel, is on top').toBe(true);
  expect(errors).toEqual([]);
});
