import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { norm, sub, type Vec3 } from '../../src/physics/core/vec3';
import { lengthOf } from '../../src/physics/strings/strand';
import { MOTION_CHALLENGE_ORDER, MOTION_PRESET_ORDER } from '../../src/modes/strings/sim/motionModel';
import { MOTION_REGION, MotionSim, type MotionRun, type MotionSetup } from '../../src/modes/strings/sim/motionSim';
import { fw, stepBy, waitState, type FW } from './helpers';
import { call, camera, cursor, drag, enter, frames, hover, passed, past, progress, redo, run, settled, setup, toast, undo, values, type Px } from './tensors-helpers';

/** The moving string in the real app: what is on screen, knocks and drawing with the mouse, undo, saves, reload, keys. */
test.describe.configure({ mode: 'parallel' });

type Win = { __fieldwork: FW };
const NOTE = 'No experiment has confirmed it so far.';

/** A headless copy of what the app shows, at the same moment. */
async function motionSim(page: Page): Promise<MotionSim> {
  const s = new MotionSim(MOTION_REGION);
  expect(s.deserialize(await setup(page))).toEqual({ ok: true });
  expect(s.resume(await run(page))).toBe(true);
  return s;
}

/** A spot of the string that no panel covers and that lies apart from the rest of the string on screen: its place in the world and on screen. */
async function spot(page: Page): Promise<{ sigma: number; at: Vec3; px: Px }> {
  const [sim, cam] = [await motionSim(page), await camera(page)];
  const life = sim.strings()[0]!;
  const L = lengthOf(life.strand);
  const all = Array.from({ length: 80 }, (_, i) => ((i + 0.5) * L) / 80).map((sigma) => ({ sigma, at: sim.place(life, sigma), px: cam.px(sim.place(life, sigma)) }));
  const free = await page.evaluate((ps) => ps.map((p) => document.elementFromPoint(p.x, p.y)?.id === 'gl'), all.map((s) => s.px));
  // the one farthest from what is not next to it along the string
  const apart = (i: number): number => Math.min(...all.map((s, k) => (Math.min(Math.abs(k - i), 80 - Math.abs(k - i)) < 12 ? Infinity : Math.hypot(s.px.x - all[i]!.px.x, s.px.y - all[i]!.px.y))));
  const best = all.map((_, i) => i).filter((i) => free[i]).sort((a, b) => apart(b) - apart(a))[0];
  expect(best, 'a part of the string is free of panels').toBeDefined();
  return all[best!]!;
}

/** Centre of the ball on screen. */
async function ball(page: Page): Promise<Px> {
  const b = (await page.locator('.ball-area').boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Draws a ring around the middle of the ball, with the real mouse. */
async function ring(page: Page, radius = 75): Promise<void> {
  const c = await ball(page);
  const at = (i: number): Px => ({ x: c.x + radius * Math.cos((2 * Math.PI * i) / 40), y: c.y + radius * Math.sin((2 * Math.PI * i) / 40) });
  await page.mouse.move(at(0).x, at(0).y);
  await page.mouse.down();
  for (let i = 1; i < 40; i++) await page.mouse.move(at(i).x, at(i).y);
  await page.mouse.up();
  await frames(page);
}

test('formulas, badge, legends, checks, the ball, the note and the explanation are there', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await expect(page.locator('.topbar .badge')).toHaveText('EXACT');
  for (const id of ['place', 'velocity', 'energy']) await expect(page.locator(`.formula [data-formula="${id}"] .katex`), id).not.toHaveCount(0);
  await expect(page.locator('.formula .katex-error')).toHaveCount(0);
  for (const l of ['Speed of the string', 'Ball and string']) await expect(page.locator('.legend .legend-item', { hasText: l })).toBeVisible();
  await expect.poll(async () => Object.keys(await values(page))).toEqual(['rules', 'energy', 'momentum', 'angular', 'speed']);
  await expect(page.locator('.ball-view')).toContainText('2 cusps per period');
  await expect(page.locator('.mode-note')).toContainText(NOTE);
  await page.keyboard.press('i');
  await expect(page.locator('.info h2')).toHaveText('A moving string');
  for (const depth of ['Equation', 'Derivation', 'Intuition']) {
    await page.locator('.info .depth').getByRole('button', { name: depth }).click();
    await expect(page.locator('.info .katex-error')).toHaveCount(0);
  }
  await page.keyboard.press('i');
  // the panels go, the ball with them; what has to be said stays
  await fw(page, (f) => f.ui.collapse(true));
  await expect(page.locator('.ball-view')).toBeHidden();
  await expect(page.locator('.mode-note')).toBeVisible();
  expect(problems).toEqual([]);
});

test('every preset runs 1500 steps without a check past its limit, also with time pointing up', async ({ page }) => {
  const problems = await enter(page, 'motion');
  for (const id of MOTION_PRESET_ORDER) {
    await call(page, 'preset', id);
    for (let k = 1; k <= 3; k++) {
      await stepBy(page, 500);
      expect(await past(page), `${id}, step ${500 * k}`).toEqual([]);
      if (k === 2) await page.keyboard.press('u');
    }
    await page.keyboard.press('u');
    await expect(page.locator('.diag-row.warn'), id).toHaveCount(0);
    await expect(page.locator('.formula .katex-error'), id).toHaveCount(0);
    // a ring that only shrinks and grows does not turn: 0, not the last digits of the sum
    if (id === 'ring') expect(await values(page)).toMatchObject({ momentum: '0 N·s', angular: '0 J·s', speed: '0 c' });
  }
  expect(problems).toEqual([]);
});

test('a knock: time stands still while aiming, the string takes it in and flies off, and [R] takes it back', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await stepBy(page, 300);
  const before = { setup: await setup(page), values: await values(page) };
  const from = await spot(page);
  const to = { x: from.px.x + 90, y: from.px.y - 60 };
  await hover(page, from.px);
  await expect(page.locator('.probe')).toContainText('Speed');
  await page.mouse.down();
  await fw(page, (f) => (f.clock.paused.value = false));
  await page.mouse.move(to.x, to.y, { steps: 6 });
  const held = (await run<MotionRun>(page)).stepIndex;
  await page.waitForTimeout(300);
  expect((await run<MotionRun>(page)).stepIndex, 'time stands still').toBe(held);
  await fw(page, (f) => (f.clock.paused.value = true));
  const cam = await camera(page);
  await page.mouse.up();
  await frames(page);
  const { knocks } = await run<MotionRun>(page);
  expect(knocks).toHaveLength(1);
  const sim = await motionSim(page);
  const film = new MotionSim(MOTION_REGION);
  film.deserialize(before.setup);
  film.stepIndex = knocks[0]!.step;
  const at = film.place(film.strings()[0]!, knocks[0]!.sigma);
  // 1 m pulled in the plane that faces the camera is 1 N·m/c. The browser hands on the pointer as float32: 1e-4 of a pixel, and a pixel is 11 mm here
  expect(norm(sub(knocks[0]!.impulse, sub(cam.onFacing(to, at), at)))).toBeLessThan(1e-5);
  expect(sim.totals().speed).toBeGreaterThan(0.02);
  await expect.poll(async () => (await values(page)).speed).not.toBe('0 c');
  expect(await past(page)).toEqual([]);
  // the centre of energy has jumped a little towards the spot; the camera, which flies along, gets there softly
  await settled(page);
  expect(norm(sub((await camera(page)).target, sim.centre()))).toBeLessThan(0.01);
  // no change of the setup, so nothing to undo: [R] brings the string back
  expect(await setup(page)).toEqual(before.setup);
  await page.keyboard.press('r');
  await expect.poll(async () => (await run<MotionRun>(page)).knocks).toEqual([]);
  await stepBy(page, 300);
  expect(await values(page)).toEqual(before.values);
  expect(problems).toEqual([]);
});

test('a short pull or Escape is no knock', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await stepBy(page, 300);
  const { px } = await spot(page);
  await hover(page, px);
  await drag(page, px, { x: px.x + 2, y: px.y });
  await page.mouse.down();
  await page.mouse.move(px.x + 80, px.y, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await frames(page);
  expect((await run<MotionRun>(page)).knocks).toEqual([]);
  // the view did not turn either
  const c = await camera(page);
  await drag(page, { x: 1150, y: 700 }, { x: 1100, y: 660 });
  expect((await camera(page)).position, 'only a drag beside the string turns it').not.toEqual(c.position);
  expect(problems).toEqual([]);
});

test('a line drawn on the ball is the new wave; undo and redo', async ({ page }) => {
  const problems = await enter(page, 'motion');
  const before = await setup<MotionSetup>(page);
  await page.keyboard.press('d');
  await ring(page);
  const after = await setup<MotionSetup>(page);
  expect(after.right.drawn).not.toBeNull();
  expect(after.left).toEqual(before.left);
  expect(await past(page)).toEqual([]);
  await expect(page.locator('.tab-body')).toContainText('Drawn by hand');
  await undo(page, before);
  await redo(page, after);
  await page.keyboard.press('a');
  await ring(page, 100);
  const both = await setup<MotionSetup>(page);
  expect(both.left.drawn).not.toBeNull();
  expect(both.right).toEqual(after.right);
  // a click is no curve
  const c = await ball(page);
  await page.mouse.click(c.x, c.y);
  await toast(page, 'Draw a longer line on the ball.');
  expect(await setup(page)).toEqual(both);
  // nor is a line that Escape drops on the way
  await page.mouse.move(c.x + 60, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x, c.y + 60, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.move(c.x - 60, c.y, { steps: 5 });
  await page.mouse.up();
  await frames(page);
  expect(await setup(page)).toEqual(both);
  expect(problems).toEqual([]);
});

test('an open string has one wave, and what is drawn is always this one', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await page.keyboard.press('d');
  await page.locator('.tab-body').getByRole('button', { name: 'free', exact: true }).click();
  await expect.poll(async () => (await setup<MotionSetup>(page)).open).toBe(true);
  await expect(page.locator('[data-tool="right"]')).toHaveCount(0);
  await ring(page);
  expect((await setup<MotionSetup>(page)).left.drawn).not.toBeNull();
  expect(await past(page)).toEqual([]);
  expect(problems).toEqual([]);
});

/** A blow in the middle of what is shown, with the mouse. */
async function blow(page: Page): Promise<void> {
  const { px } = await spot(page);
  await hover(page, px);
  await drag(page, px, { x: px.x - 70, y: px.y - 80 });
  await expect.poll(async () => (await run<MotionRun>(page)).knocks.length).toBeGreaterThan(0);
}

test('a saved file continues exactly, knocks included', async ({ page }) => {
  page.on('filechooser', () => undefined); // see saves.spec.ts
  const problems = await enter(page, 'motion');
  const save = async (): Promise<{ path: string; contents: unknown }> => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
    await toast(page, 'Saved, exactly as it is now');
    const path = await d.path();
    return { path, contents: JSON.parse(readFileSync(path, 'utf8')) };
  };
  await stepBy(page, 700);
  await blow(page);
  await page.mouse.move(1150, 760);
  await stepBy(page, 200);
  await settled(page);
  const first = await save();
  await stepBy(page, 300);
  const want = { values: await values(page), file: (await save()).contents };
  expect(want.file).not.toEqual(first.contents);
  await call(page, 'preset', 'square');
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('ControlOrMeta+o')]);
  await c.setFiles(first.path);
  await toast(page, /^Loaded/);
  await stepBy(page, 300);
  expect(await values(page)).toEqual(want.values);
  // bit for bit, but for the camera: it goes along with the string from picture to picture, and rounds in each
  const pose = (c: unknown): { camera: { position: number[]; target: number[] } } => (c as { state: never }).state;
  const got = (await save()).contents;
  const [a, b] = [pose(got).camera, pose(want.file).camera];
  [...a.position, ...a.target].forEach((x, i) => expect(x).toBeCloseTo([...b.position, ...b.target][i]!, 12));
  pose(got).camera = b;
  expect(got).toEqual(want.file);
  expect(problems).toEqual([]);
});

test('a reload brings back the same moment with its knocks, and it runs on', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await call(page, 'preset', 'whip');
  await stepBy(page, 700);
  await blow(page);
  await stepBy(page, 100);
  const clock = (): Promise<string | null> => page.locator('.timebar .clock').textContent();
  await page.waitForTimeout(1300); // an edit is kept after one second
  const want = { values: await values(page), clock: await clock(), setup: await setup(page), run: await run(page) };
  await page.reload();
  await waitState(page, 'mode');
  await expect.poll(clock).toBe(want.clock);
  expect(await setup(page)).toEqual(want.setup);
  expect(await run(page)).toEqual(want.run);
  await expect.poll(() => values(page)).toEqual(want.values);
  await stepBy(page, 200);
  await expect.poll(clock).not.toBe(want.clock);
  expect(await past(page)).toEqual([]);
  expect(problems).toEqual([]);
});

test('time up: the string cannot be knocked there, and the axis shows the time', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await stepBy(page, 900);
  await page.keyboard.press('u');
  await expect(page.locator('.scene-label', { hasText: '−10 ns' })).toBeVisible();
  await page.waitForFunction(() => (window as unknown as Win).__fieldwork.settled());
  /** Where the present is drawn: in one plane, half the length of the veil (0.4 of the string's) up. */
  const drawn = async (): Promise<Px> => {
    const [sim, cam] = [await motionSim(page), await camera(page)];
    const life = sim.strings()[0]!;
    const all = Array.from({ length: 40 }, (_, i) => sim.place(life, (i * lengthOf(life.strand)) / 40)).map(([x, , z]) => cam.px([x, (0.4 * sim.setup.length) / 2, z]));
    const free = await page.evaluate((ps) => ps.map((p) => document.elementFromPoint(p.x, p.y)?.id === 'gl'), all);
    expect(free.filter(Boolean).length).toBeGreaterThan(5);
    return all[free.indexOf(true)]!;
  };
  // Neither where it is drawn nor where it is in space, which the picture does not show now. A drag turns the picture, so the second place is looked up after the first
  for (const place of [drawn, async (): Promise<Px> => (await spot(page)).px]) {
    const px = await place();
    await page.mouse.move(px.x, px.y);
    await frames(page);
    expect(await cursor(page)).toBe('');
    const before = await camera(page);
    await drag(page, px, { x: px.x - 70, y: px.y - 80 });
    expect((await camera(page)).position, 'the drag turned the picture').not.toEqual(before.position);
  }
  expect((await run<MotionRun>(page)).knocks).toEqual([]);
  await page.keyboard.press('u');
  await expect(page.locator('.scene-label', { hasText: '−10 ns' })).toHaveCount(0);
  await settled(page);
  // back in space it can be
  await blow(page);
  expect(problems).toEqual([]);
});

test('the camera goes with a flying string, or stays', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await call(page, 'preset', 'flying');
  const { target } = await camera(page);
  await stepBy(page, 512); // 4 m of light at 0.55 c
  const near = (await camera(page)).target;
  expect(near[0] - target[0]).toBeCloseTo(2.2, 6);
  await page.keyboard.press('c');
  await stepBy(page, 512);
  expect((await camera(page)).target).toEqual(near);
  await page.keyboard.press('c');
  await frames(page);
  expect((await camera(page)).target[0] - target[0]).toBeCloseTo(4.4, 6);
  expect(problems).toEqual([]);
});

test('every challenge starts unsolved, also after running a while; two drawn rings can solve the first', async ({ page }) => {
  const problems = await enter(page, 'motion');
  await page.getByRole('button', { name: 'Challenges' }).click();
  for (const id of MOTION_CHALLENGE_ORDER) {
    await call(page, 'challenge', id);
    await stepBy(page, 800);
    expect((await fw(page, (f) => f.challengeStatus()))!.active).toBe(id);
    expect(await passed(page), id).toEqual([]);
    expect(await progress(page), id).not.toBe('');
  }
  await call(page, 'challenge', 'twoCusps');
  await ring(page, 90);
  // the other one seen from the side
  await drag(page, { x: 1150, y: 700 }, { x: 1150 - 450, y: 700 }, { steps: 20 });
  await page.keyboard.press('d');
  await ring(page, 90);
  await expect.poll(() => progress(page)).toContain('2 cusps per period');
  await expect.poll(() => passed(page)).toEqual(['twoCusps']);
  await toast(page, 'Challenge passed');
  expect(problems).toEqual([]);
});
