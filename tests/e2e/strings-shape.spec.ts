import { expect, test, type Page } from '@playwright/test';
import { SHAPE_PRESET_ORDER, SHAPE_PRESETS, type ShapeExperiment } from '../../src/modes/strings/sim/shapeModel';
import { SHAPE_REGION, ShapeSim, STEP } from '../../src/modes/strings/sim/shapeSim';
import { add, dot, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';
import { quinticNet, quinticTopology, type Vec4 } from '../../src/physics/strings/quintic';
import { fw, stepBy } from './helpers';
import { changed, decodePng, type Shot } from './pixels';
import { call, camera, continuesExactly, drag, enter, frames, past, redo, run, settled, setup, undo, values, type Camera, type Px } from './tensors-helpers';

/** The hidden shape in the real app: picture, dial, pieces, copies everywhere, undo, saves, reload, keys. */
test.describe.configure({ mode: 'parallel' });

const name = (page: Page) => page.locator('.scene-label.particle');
const many = (n: number, one: string, more: string): string => (n === 0 ? `no ${one}` : n === 1 ? `1 ${one}` : `${n} ${more}`);
/** What stands above the shape. */
function caption(pieces: number): string {
  const { holes, ends } = quinticTopology(pieces);
  return `${many(pieces, 'piece', 'pieces')}${many(holes, 'hole', 'holes')} · ${many(ends, 'open end', 'open ends')}`;
}

/** A headless copy of what the app shows, at the same moment. */
async function shapeSim(page: Page): Promise<ShapeSim> {
  const s = new ShapeSim(SHAPE_REGION);
  expect(s.deserialize(await setup(page))).toEqual({ ok: true });
  expect(s.resume(await run(page))).toBe(true);
  return s;
}
const angle = async (page: Page): Promise<number> => (await shapeSim(page)).angle();

interface Hit {
  piece: number;
  z: Vec4;
  /** How far it is out in the direction one does not see. */
  out: number;
}
/** Which point of the shape stands foremost at a pixel (or null), on a finer net than the one the app draws. Only pixels from `ask` can be asked for. A small copy has a size and a middle (local units). */
function picture(sim: ShapeSim, cam: Camera, ask: readonly Px[], size = 1, middle: Vec3 = [0, 0, 0]): (x: number, y: number) => Hit | null {
  const net = quinticNet(60, 30);
  const ahead = normalize(sub(cam.target, cam.position));
  const seen = Array.from({ length: net.z.length / 4 }, (_, i) => {
    const world = scale(add(middle, scale(sim.place([net.z[4 * i]!, net.z[4 * i + 1]!, net.z[4 * i + 2]!, net.z[4 * i + 3]!]), size)), SHAPE_REGION.worldPerUnit);
    return { ...cam.px(world), far: dot(sub(world, cam.position), ahead) };
  });
  // the pixels by columns, so that a triangle meets only the ones near it
  const columns = new Map<number, Px[]>();
  for (const p of ask) columns.set(Math.floor(p.x), [...(columns.get(Math.floor(p.x)) ?? []), p]);
  const found = new Map<string, Hit & { far: number }>();
  for (let t = 0; t < sim.setup.pieces * net.indices; t += 3) {
    const ids = [net.index[t]!, net.index[t + 1]!, net.index[t + 2]!];
    const [p, q, r] = ids.map((i) => seen[i]!) as [Px & { far: number }, Px & { far: number }, Px & { far: number }];
    const whole = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (whole === 0) continue;
    for (let c = Math.floor(Math.min(p.x, q.x, r.x)); c <= Math.max(p.x, q.x, r.x); c++) {
      for (const at of columns.get(c) ?? []) {
        const side = (a: Px, b: Px): number => ((a.x - at.x) * (b.y - at.y) - (a.y - at.y) * (b.x - at.x)) / whole;
        // shares on the screen, over the distance: shares in space
        const shares = [side(q, r) / p.far, side(r, p) / q.far, side(p, q) / r.far];
        if (shares.some((s) => s < 0)) continue;
        const sum = shares[0]! + shares[1]! + shares[2]!;
        const key = `${at.x} ${at.y}`;
        if (1 / sum >= (found.get(key)?.far ?? Infinity)) continue;
        const z = [0, 1, 2, 3].map((m) => ids.reduce((s, id, k) => s + (shares[k]! / sum) * net.z[4 * id + m]!, 0)) as Vec4;
        found.set(key, { piece: Math.floor(ids[0]! / net.points), z, out: sim.leftOut(z), far: 1 / sum });
      }
    }
  }
  return (x, y) => found.get(`${x} ${y}`) ?? null;
}
/** The places themselves and `by` pixels beside them. */
const around = (places: readonly Px[], by: number): Px[] => places.flatMap(({ x, y }) => [[0, 0], [by, 0], [-by, 0], [0, by], [0, -by]].map(([dx, dy]) => ({ x: x + dx!, y: y + dy! })));
/** Whether that is the same all around: edges are soft, and the app's net is coarser. */
const clear = (at: (x: number, y: number) => Hit | null, { x, y }: Px, by: number): boolean => new Set(around([{ x, y }], by).map((p) => kind(at(p.x, p.y)))).size === 1;
const kind = (h: Hit | null): string => (h ? `${h.piece} ${Math.sign(h.out)}` : 'nothing');

/** The picture alone, without panels and names. */
async function bare(page: Page): Promise<Shot> {
  const panels = (visibility: string): Promise<void> => page.evaluate((v) => document.querySelectorAll<HTMLElement>('#ui, #scene-overlay').forEach((e) => (e.style.visibility = v)), visibility);
  await panels('hidden');
  await frames(page);
  const shot = decodePng(await page.screenshot());
  await panels('');
  return shot;
}
type Rgb = [number, number, number];
const color = (s: Shot, p: Px): Rgb => [0, 1, 2].map((k) => s.px[(Math.floor(p.y) * s.width + Math.floor(p.x)) * s.channels + k]!) as Rgb;
/** Orange has more red than blue, and blue the other way round: how far the colour is right. */
const right = (hit: Hit, [r, , b]: Rgb): number => (hit.out > 0 ? r - b : b - r);

/** The dial in the panel: the point on it at an angle (degrees). */
async function dial(page: Page, degrees: number): Promise<Px> {
  const b = (await page.locator('.flat-view canvas').boundingBox())!;
  const a = (degrees * Math.PI) / 180;
  return { x: b.x + 148 + 34 * Math.cos(a), y: b.y + 180 - 34 * Math.sin(a) };
}

test('formulas, badge, legend, checks, name, note and explanation are there, and no challenges', async ({ page }) => {
  const problems = await enter(page, 'shape');
  await expect(page.locator('.topbar .badge')).toHaveText('ILLUSTRATION');
  for (const id of ['slice', 'pieces', 'shadow']) await expect(page.locator(`.formula [data-formula="${id}"] .katex`), id).not.toHaveCount(0);
  await expect(page.locator('.formula .katex-error')).toHaveCount(0);
  await expect(page.locator('.legend .legend-item', { hasText: 'Place in the fourth direction' })).toContainText('out the other way');
  await expect.poll(async () => Object.keys(await values(page))).toEqual(['slice', 'holes', 'ends']);
  await expect(name(page)).toHaveText('25 pieces6 holes · 5 open ends');
  await expect(page.locator('.flat-view')).toContainText('25 of 25 pieces');
  await expect(page.locator('.mode-note')).toContainText('No experiment has confirmed it so far.');
  await expect(page.locator('.tabs button')).toHaveText(['Controls', 'Presets']);
  await page.keyboard.press('i');
  await expect(page.locator('.info h2')).toHaveText('The hidden shape');
  for (const depth of ['Equation', 'Derivation', 'Intuition']) {
    await page.locator('.info .depth').getByRole('button', { name: depth }).click();
    await expect(page.locator('.info .katex-error')).toHaveCount(0);
  }
  await page.keyboard.press('i');
  // from a scene that has challenges, with their tab open: the first tab then, and back again they are there
  await page.locator('.scene-tabs').getByRole('button', { name: 'Hidden circle', exact: true }).click();
  await page.getByRole('button', { name: 'Challenges' }).click();
  await page.locator('.scene-tabs').getByRole('button', { name: 'Hidden shape', exact: true }).click();
  await expect(page.locator('.tabs button')).toHaveText(['Controls', 'Presets']);
  await expect(page.locator('.tabs .on')).toHaveText('Controls');
  await expect(page.getByRole('slider', { name: 'Pieces', exact: true })).toBeVisible();
  await page.locator('.scene-tabs').getByRole('button', { name: 'Hidden circle', exact: true }).click();
  await expect(page.locator('.tabs button', { hasText: 'Challenges' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('every preset runs without a check past its limit, and says what there is to see', async ({ page }) => {
  const problems = await enter(page, 'shape');
  for (const id of SHAPE_PRESET_ORDER) {
    await call(page, 'preset', id);
    const { pieces, everywhere, alpha } = SHAPE_PRESETS[id]!;
    const { holes, ends } = quinticTopology(pieces);
    await expect(name(page), id).toHaveText(everywhere ? 'Ordinary spacethe same shape at every point of it' : caption(pieces));
    await stepBy(page, 700);
    expect(await angle(page)).toBeCloseTo(alpha + 700 * STEP, 9);
    expect(await past(page), id).toEqual([]);
    expect(await values(page), id).toEqual({ slice: 'holds', holes: String(holes), ends: String(ends) });
    await expect(page.locator('.diag-row.warn'), id).toHaveCount(0);
    await expect(page.locator('.formula .katex-error'), id).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('the pointer reads the point that is under it, at any angle', async ({ page }) => {
  const problems = await enter(page, 'shape');
  const places = [[700, 330], [800, 420], [860, 520], [930, 380], [1000, 560], [760, 640], [840, 260]].map(([x, y]) => ({ x: x!, y: y! }));
  let read = 0;
  for (const steps of [0, 1300]) {
    await stepBy(page, steps);
    await settled(page);
    const at = picture(await shapeSim(page), await camera(page), around(places, 5));
    for (const p of places) {
      if (!clear(at, p, 5)) continue;
      const want = at(p.x, p.y);
      const place = `${p.x}, ${p.y}`;
      await page.mouse.move(p.x, p.y);
      if (!want) {
        await frames(page);
        await expect(page.locator('.probe'), place).toBeHidden();
        continue;
      }
      await expect(page.locator('.probe'), place).toContainText(`Piece ${want.piece + 1}z`);
      const numbers = async (): Promise<number[]> => [...((await page.locator('.probe').textContent()) ?? '').replaceAll('−', '-').matchAll(/[-+]? ?\d+\.\d+/g)].map((m) => Number(m[0].replace(' ', '')));
      await expect.poll(numbers).toHaveLength(5);
      // two decimals, and the app's net lies up to 0.01 beside the surface
      await expect.poll(async () => Math.max(...(await numbers()).map((v, i) => Math.abs(v - [...want.z, want.out][i]!))), place).toBeLessThan(0.025);
      // the panel shows the same numbers, and a white dot at their place in each plane
      await expect(page.locator('.flat-view .st-read')).toHaveText(/^z₁ = .*z₂ = /);
      const dots = [[76 + 50 * want.z[0], 74 - 50 * want.z[1]], [220 + 50 * want.z[2], 74 - 50 * want.z[3]]];
      const lit = await page.locator('.flat-view canvas').evaluate((c, at) => at.map(([x, y]) => Math.min(...(c as HTMLCanvasElement).getContext('2d')!.getImageData(Math.round(x!), Math.round(y!), 1, 1).data)), dots);
      expect(Math.min(...lit), place).toBeGreaterThan(200);
      // both are in the fifth that is drawn brighter: along the middle line of each
      const fifths = await page.locator('.flat-view canvas').evaluate((c) => [76, 220].map((x) => [0, 1, 2, 3, 4].map((k) => {
        const [a, r] = [(2 * Math.PI * k) / 5, 27]; // dpr 1; the largest of nine pixels, for the line is one wide
        return Math.max(...[...(c as HTMLCanvasElement).getContext('2d')!.getImageData(Math.round(x + r * Math.cos(a)) - 1, Math.round(74 - r * Math.sin(a)) - 1, 3, 3).data].filter((_, i) => i % 4 === 3));
      })));
      expect(fifths.map((f) => f.indexOf(Math.max(...f))), place).toEqual([want.piece % 5, Math.floor(want.piece / 5)]);
      // and the point itself is marked
      expect(Math.min(...color(decodePng(await page.screenshot({ clip: { x: p.x - 1, y: p.y - 1, width: 3, height: 3 } })), { x: 1, y: 1 })), place).toBeGreaterThan(200);
      read++;
    }
  }
  expect(read, 'points that were read').toBeGreaterThan(7);
  // beside the shape there is nothing to read
  await page.mouse.move(420, 420);
  await expect(page.locator('.probe')).toBeHidden();
  expect(problems).toEqual([]);
});

test('the picture shows the shape where the formula has it, and its colours say how far it is out', async ({ page }) => {
  const problems = await enter(page, 'shape');
  await page.locator('.toggle', { hasText: 'Lines on the pieces' }).click();
  await page.mouse.move(5, 5);
  const places: Px[] = [];
  for (let x = 460; x <= 1140; x += 17) for (let y = 110; y <= 790; y += 17) places.push({ x: x + 0.5, y: y + 0.5 });
  for (const what of ['all of it', 'five pieces, turned', 'the same from the start']) {
    if (what === 'five pieces, turned') {
      await call(page, 'preset', 'flower');
      await stepBy(page, 400);
    }
    if (what === 'the same from the start') await page.keyboard.press('r');
    await frames(page);
    await settled(page);
    const at = picture(await shapeSim(page), await camera(page), around(places, 4));
    const shot = await bare(page);
    const count = { body: 0, clear: 0, dark: 0 };
    const wrong: string[] = [];
    for (const p of places) {
      if (!clear(at, p, 4)) continue;
      const hit = at(p.x, p.y);
      const c = color(shot, p);
      if (!hit) {
        count.dark++;
        if (Math.max(...c) > 60) wrong.push(`light at ${p.x}, ${p.y}: ${c}`);
      } else if (Math.abs(hit.out) > 0.5) {
        count.body++;
        // from 0.5 on, two thirds or more of the colour are orange or blue: red and blue are 110 apart in full light, and 30 in a quarter of it. Only a white highlight hides that
        if (right(hit, c) > 30) count.clear++;
        else if (right(hit, c) < 0 || Math.min(...c) < 150) wrong.push(`${hit.out.toFixed(2)} at ${p.x}, ${p.y}: ${c}`);
      }
    }
    // of the empty places, one in a hundred may have a star behind it
    expect(wrong.length, `${what}, ${wrong.length} of ${JSON.stringify(count)}: ${wrong.join('; ')}`).toBeLessThanOrEqual(count.dark / 100);
    expect(count.body, `${what}: places on the body`).toBeGreaterThan(what === 'all of it' ? 250 : 60);
    expect(count.clear / count.body, what).toBeGreaterThan(0.95);
    expect(count.dark, `${what}: places beside it and in its holes`).toBeGreaterThan(300);
  }
  expect(problems).toEqual([]);
});

test('the dial turns the shape and stops at round angles; it goes on from there', async ({ page }) => {
  const problems = await enter(page, 'shape');
  const before = await setup<ShapeExperiment>(page);
  await drag(page, await dial(page, 45), await dial(page, 97));
  const there = await setup<ShapeExperiment>(page);
  // two pixels at the end of a hand of 34
  expect(Math.abs(there.alpha - 97)).toBeLessThan(3.4);
  await expect(page.locator('.formula [data-formula="shadow"]')).toContainText(`${Math.round(there.alpha)}°`);
  await drag(page, await dial(page, 97), await dial(page, 181));
  expect((await setup<ShapeExperiment>(page)).alpha).toBe(180);
  await undo(page, there);
  await undo(page, before);
  await redo(page, there);
  // time turns it on from there, and back
  await stepBy(page, 250);
  expect(await angle(page)).toBeCloseTo(there.alpha + 250 * STEP, 9);
  const { stepIndex } = await run<{ stepIndex: number }>(page);
  await expect(page.locator('.timebar .clock')).toHaveText(`turned by ${Math.round(stepIndex * STEP)}°`);
  await page.keyboard.press('r');
  await expect.poll(() => angle(page)).toBe(there.alpha);
  // beside the dial nothing happens
  const b = (await page.locator('.flat-view canvas').boundingBox())!;
  await drag(page, { x: b.x + 60, y: b.y + 60 }, { x: b.x + 120, y: b.y + 90 });
  expect(await setup(page)).toEqual(there);
  expect(problems).toEqual([]);
});

test('built piece by piece, and the angle in the formula can be dragged', async ({ page }) => {
  const problems = await enter(page, 'shape');
  const slider = page.getByRole('slider', { name: 'Pieces', exact: true });
  await slider.focus();
  await page.keyboard.press('Home');
  for (let pieces = 1; pieces <= 25; pieces++) {
    if (pieces > 1) await page.keyboard.press('ArrowRight');
    await expect(name(page)).toHaveText(caption(pieces));
    await expect(page.locator('.flat-view')).toContainText(`${pieces} of 25 pieces`);
  }
  const { holes, ends } = quinticTopology(25);
  await expect.poll(() => values(page)).toEqual({ slice: 'holds', holes: String(holes), ends: String(ends) });
  const alpha = page.getByRole('slider', { name: 'Angle of the shadow', exact: true });
  await alpha.focus();
  await page.keyboard.press('ArrowRight');
  const at = (await setup<ShapeExperiment>(page)).alpha;
  expect(at).toBeGreaterThan(45);
  // at its right end the slider stays there, though 360° is 0°
  await page.keyboard.press('End');
  await expect(page.locator('.formula [data-formula="shadow"]')).toContainText('cos0°');
  expect((await setup<ShapeExperiment>(page)).alpha).toBeGreaterThan(359);
  const b = (await page.locator('.formula [data-param="alpha"]').first().boundingBox())!;
  await drag(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: b.x + b.width / 2 - 60, y: b.y + b.height / 2 });
  expect((await setup<ShapeExperiment>(page)).alpha).toBeLessThan(359);
  await expect(page.locator('.formula .katex-error')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a small copy at every point of space, by key, tool and switch', async ({ page }) => {
  const problems = await enter(page, 'shape');
  const before = await setup<ShapeExperiment>(page);
  const everywhere = 'Ordinary spacethe same shape at every point of it';
  await page.mouse.move(800, 420);
  await expect(page.locator('.probe')).toContainText('Piece');
  await page.keyboard.press('e');
  await expect(name(page)).toHaveText(everywhere);
  const after = await setup<ShapeExperiment>(page);
  expect(after).toEqual({ ...before, everywhere: true });
  // there is nothing to read now
  await page.mouse.move(805, 425);
  await expect(page.locator('.probe')).toBeHidden();
  await expect(page.locator('.flat-view .st-read')).toContainText('25 of 25 pieces');
  // the copies are where the points of the lattice are, small, and in their colours: the one that is nearest to the eye, one below and one on another edge
  await page.mouse.move(5, 5);
  await settled(page);
  const [sim, cam, shot] = [await shapeSim(page), await camera(page), await bare(page)];
  for (const node of [[2, 2, 2], [2, 0, 2], [2, 2, 0]] as Vec3[]) {
    const middle = scale(node, 0.62);
    const c = cam.px(scale(middle, SHAPE_REGION.worldPerUnit));
    const places: Px[] = [];
    for (let dx = -48; dx <= 48; dx += 2) for (let dy = -48; dy <= 48; dy += 2) places.push({ x: Math.floor(c.x + dx) + 0.5, y: Math.floor(c.y + dy) + 0.5 });
    const at = picture(sim, cam, around(places, 2), 0.085, middle);
    const seen = places.filter((p) => clear(at, p, 2) && Math.abs(at(p.x, p.y)?.out ?? 0) > 0.5);
    expect(seen.length, `${node}`).toBeGreaterThan(30);
    expect(seen.filter((p) => right(at(p.x, p.y)!, color(shot, p)) > 0).length / seen.length, `${node}`).toBeGreaterThan(0.95);
  }
  // the large one has gone: where it was, one looks through between the copies
  const places: Px[] = [];
  for (let x = 460; x <= 1140; x += 17) for (let y = 110; y <= 790; y += 17) places.push({ x: x + 0.5, y: y + 0.5 });
  const large = picture(sim, cam, places);
  const there = places.filter((p) => large(p.x, p.y));
  expect(there.length).toBeGreaterThan(300);
  expect(there.filter((p) => Math.max(...color(shot, p)) < 60).length / there.length).toBeGreaterThan(0.3);
  await page.locator('.rail').getByRole('button', { name: 'Everywhere' }).click();
  await expect(name(page)).toHaveText(caption(25));
  await page.locator('.toggle', { hasText: 'At every point of space' }).click();
  await expect(name(page)).toHaveText(everywhere);
  await undo(page, before);
  await undo(page, after);
  await undo(page, before);
  await redo(page, after);
  expect(problems).toEqual([]);
});

test('a saved file and a reload continue exactly', async ({ page }) => {
  const problems = await enter(page, 'shape');
  await call(page, 'preset', 'flower');
  await stepBy(page, 333);
  await page.getByRole('slider', { name: 'Pieces', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator('.toggle', { hasText: 'Axes' }).click();
  await page.locator('.toggle', { hasText: 'Both complex planes' }).click();
  await expect(page.locator('.flat-view')).toBeHidden();
  await stepBy(page, 120);
  await continuesExactly(page, 'everywhere');
  await expect(page.locator('.flat-view')).toBeHidden();
  await expect(page.locator('.scene-label.faint')).toHaveCount(3);
  expect(problems).toEqual([]);
});

test('keys that belong to the program still work, and time runs both ways', async ({ page }) => {
  const problems = await enter(page, 'shape');
  const step = async (): Promise<number> => (await run<{ stepIndex: number }>(page)).stepIndex;
  await page.keyboard.press('Space');
  await expect.poll(step).toBeGreaterThan(60);
  await page.keyboard.press('b');
  const there = await step();
  await expect.poll(step).toBeLessThan(there);
  await page.keyboard.press('b');
  await page.keyboard.press('Space');
  await page.keyboard.press('r');
  await expect.poll(step).toBe(0);
  // both switches of the picture change it, and back again it is the same to the last pixel
  await settled(page);
  const plain = await bare(page);
  for (const label of ['Lines on the pieces', 'Axes']) {
    await page.locator('.toggle', { hasText: label }).click();
    // the axes are thin and half hidden: some 300 pixels of the 1.4 million
    expect(changed(plain, await bare(page)), label).toBeGreaterThan(0.0001);
    await page.locator('.toggle', { hasText: label }).click();
    expect(changed(plain, await bare(page)), label).toBe(0);
  }
  await page.locator('.toggle', { hasText: 'Axes' }).click();
  await expect(page.locator('.scene-label.faint')).toHaveText(['Re z₁', 'Re z₂', '0.71·Im z₁ + 0.71·Im z₂']);
  await stepBy(page, 1550); // 45° + 155°
  await expect(page.locator('.scene-label.faint').last()).toHaveText('−0.94·Im z₁ − 0.34·Im z₂');
  await fw(page, (f) => f.ui.formula(true));
  expect(problems).toEqual([]);
});
