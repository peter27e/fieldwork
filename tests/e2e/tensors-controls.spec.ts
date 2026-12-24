import { expect, test, type Page } from '@playwright/test';
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';
import { principal } from '../../src/physics/tensors/symmetric';
import { MATERIALS } from '../../src/modes/tensors/sim/stressModel';
import type { BodySetup, BodySim } from '../../src/modes/tensors/sim/bodySim';
import type { StressSetup, StressSim } from '../../src/modes/tensors/sim/stressSim';
import type { Me, SurfaceSetup, SurfaceSim } from '../../src/modes/tensors/sim/surfaceSim';
import { fw, stepBy } from './helpers';
import {
  bodySim, camera, call, cursor, drag, enter, frames, hover, past, redo, run, settled, setup, stressSim, surfaceSim, toast, undo, values, type Camera, type Px,
} from './tensors-helpers';

/** Every tool, key and drag of the three scenes of Tensors, with a real pointer and keyboard. */
test.describe.configure({ mode: 'parallel' });

const unit3 = (v: Vec3, want: Vec3, within = 0.02): void => expect(norm(sub(v, want)), `${v} is ${want}`).toBeLessThan(within);
const row = (R: readonly number[], i: number): Vec3 => [R[3 * i]!, R[3 * i + 1]!, R[3 * i + 2]!];
const tool = (page: Page, id: string) => page.locator(`.rail [data-tool="${id}"]`);
const group = (page: Page, title: string) => page.locator('.tab-body .group', { has: page.locator('.label > span', { hasText: new RegExp(`^${title}$`) }) });

// ------------------------------------------------------------------ stress
const cell = (page: Page, r: number, c: number) => page.getByRole('textbox', { name: `σ′, row ${r}, column ${c}` });
/** Where things of the block are on screen; lengths in cm. */
const block = async (page: Page): Promise<{ sim: StressSim; cam: Camera; at(p: Vec3): Px; zoom: number }> => {
  const sim = await stressSim(page);
  const cam = await camera(page);
  const { view } = await setup<{ view: { zoom: number } }>(page);
  return { sim, cam, zoom: view.zoom, at: (p) => cam.px(scale(p, sim.region.worldPerUnit)) };
};
/** The ball at the end of the arrow on the face towards axis k (cm), and the middle of that face. */
const faceGrip = (sim: StressSim, zoom: number, k: number): { grip: Vec3; middle: Vec3; pushes: boolean } => {
  const e: Vec3 = [0, 0, 0];
  e[k] = 1;
  const u = sim.displacementAt(e);
  const middle = scale(add(e, scale(u, zoom)), 5);
  const t = sim.forceOn(e, 1 / 100); // the force per area, MPa
  const pushes = t[k]! < 0;
  return { grip: add(middle, scale(t, ((pushes ? -1 : 1) * 5) / sim.material.limit)), middle, pushes };
};

test('stress: drag an arrow on a face that is pulled, and on one that is pushed', async ({ page }) => {
  const problems = await enter(page, 'stress');
  for (const [preset, k, to] of [['pull', 0, [3, 1.5, 0]], ['pressure', 1, [0, 3, 0]]] as const) {
    await call(page, 'preset', preset);
    await settled(page);
    const before = await setup<StressSetup>(page);
    const b = await block(page);
    const { grip, middle, pushes } = faceGrip(b.sim, b.zoom, k);
    const from = b.at(grip);
    const target = b.at(add(grip, [...to] as Vec3));
    // the pointer is read in the plane through the ball that faces the camera
    const w = b.sim.region.worldPerUnit;
    const hit = scale(b.cam.onFacing(target, scale(grip, w)), 1 / w);
    const want = scale(sub(hit, middle), ((pushes ? -1 : 1) * b.sim.material.limit) / 5);
    await hover(page, from);
    await drag(page, from, target);
    const after = await setup<StressSetup>(page);
    // column k of σ: σ_kk, and the two shears, which the neighbouring faces share
    const AT = [[0, 5, 4], [5, 1, 3], [4, 3, 2]][k]!;
    // the face itself moves a little with the load (the deformation is drawn large), which is up to 0.8 cm here
    for (let i = 0; i < 3; i++) expect(Math.abs(after.sigma[AT[i]!]! - want[i]!), `${preset}: σ ${i}${k} is ${after.sigma[AT[i]!]}, under the pointer ${want[i]}`).toBeLessThan(45);
    expect(Math.abs(after.sigma[k]! - before.sigma[k]!), 'the load on the face has changed').toBeGreaterThan(50);
    for (let i = 0; i < 6; i++) if (!AT.includes(i)) expect(after.sigma[i]).toBe(before.sigma[i]);
    for (let i = 0; i < 3; i++) await expect(cell(page, i + 1, k + 1)).toHaveValue(await cell(page, k + 1, i + 1).inputValue());
    await undo(page, before);
    await redo(page, after);
  }
  expect(problems).toEqual([]);
});

test('stress: turn the cut with the mouse; near an axis it snaps, with Shift it does not', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'preset', 'shear');
  await settled(page);
  const b = await block(page);
  const knob = (n: Vec3): Px => b.at(scale(n, 8.2));
  const start = await setup<StressSetup>(page);
  const free = normalize([0.4, 0.55, 0.73]);
  await hover(page, knob(b.sim.cut()));
  await drag(page, knob(b.sim.cut()), knob(free), { shift: true });
  unit3((await setup<StressSetup>(page)).cut, free);
  await undo(page, start);
  const near = normalize([1, 0.04, 0.03]);
  await drag(page, knob(b.sim.cut()), knob(near));
  unit3((await setup<StressSetup>(page)).cut, [1, 0, 0], 1e-12);
  await drag(page, knob([1, 0, 0]), knob(near), { shift: true });
  unit3((await setup<StressSetup>(page)).cut, near, 0.01);
  expect((await setup<StressSetup>(page)).sigma).toEqual(start.sigma);

  // what turns by itself stops when it is taken by hand
  await call(page, 'preset', 'pull');
  await settled(page);
  expect((await setup<StressSetup>(page)).turning).toBe('cut');
  const c = await block(page);
  await hover(page, c.at(scale(c.sim.cut(), 8.2)));
  await page.mouse.down();
  await page.mouse.up();
  expect((await setup<StressSetup>(page)).turning).toBe('still');
  expect(problems).toEqual([]);
});

test('stress: turning an axis changes the numbers and neither the block nor the invariants', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'preset', 'general');
  await settled(page);
  const b = await block(page);
  const start = await setup<StressSetup>(page);
  const invariants = await values(page);
  const numbers = (): Promise<string[]> => Promise.all([1, 2, 3].flatMap((i) => [1, 2, 3].map((j) => cell(page, i, j).inputValue())));
  const before = await numbers();
  const tip = (v: Vec3): Px => b.at(scale(v, 9.6));
  const to = normalize([0.75, 0.25, 0.6]);
  await hover(page, tip([1, 0, 0]));
  await drag(page, tip([1, 0, 0]), tip(to), { shift: true });
  const after = await setup<StressSetup>(page);
  unit3(row(after.axes, 0), to);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(dot(row(after.axes, i), row(after.axes, j))).toBeCloseTo(i === j ? 1 : 0, 12);
  unit3(row(after.axes, 2), cross(row(after.axes, 0), row(after.axes, 1)), 1e-12);
  expect(after.sigma).toEqual(start.sigma);
  expect(after.cut).toEqual(start.cut);
  await expect.poll(numbers).not.toEqual(before);
  for (const id of ['trace', 'second', 'det', 'main', 'mises', 'volume']) expect((await values(page))[id], id).toBe(invariants[id]);
  expect(await past(page)).toEqual([]);
  await undo(page, start);
  await expect.poll(numbers).toEqual(before);
  expect(problems).toEqual([]);
});

test('stress: the keys E, X, N and T, and the same on the tool bar', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'preset', 'general');
  await settled(page);
  const start = await setup<StressSetup>(page);
  const { values: s } = principal(start.sigma);
  const sim = async (): Promise<StressSim> => stressSim(page);
  const ways: [string, () => Promise<unknown>][][] = [
    [['main', () => page.keyboard.press('e')], ['cut-pull', () => page.keyboard.press('x')], ['cut-shear', () => page.keyboard.press('n')], ['turn', () => page.keyboard.press('t')]],
    ['main', 'cut-pull', 'cut-shear', 'turn'].map((id) => [id, () => tool(page, id).click()]),
  ];
  for (const way of ways) {
    await call(page, 'preset', 'general');
    for (const [id, act] of way) {
      const before = await setup<StressSetup>(page);
      await act();
      await expect.poll(() => setup(page), id).not.toEqual(before);
      const now = await sim();
      if (id === 'main') for (const off of now.components().slice(3)) expect(Math.abs(off)).toBeLessThan(1e-9);
      if (id === 'cut-pull') {
        expect(now.traction().tau).toBeLessThan(1e-6);
        expect(now.traction().normal).toBeCloseTo(s[0], 9);
      }
      if (id === 'cut-shear') expect(now.traction().tau).toBeCloseTo((s[0] - s[2]) / 2, 9);
      if (id === 'turn') {
        expect((await setup<StressSetup>(page)).turning).toBe('cut');
        const cut = now.cut();
        await stepBy(page, 100);
        const later = await setup<StressSetup>(page);
        expect(later.sigma).toEqual(start.sigma);
        // 20°/s for 1 s
        await act();
        unit3((await setup<StressSetup>(page)).cut, cut, 1);
        expect(Math.acos(dot((await setup<StressSetup>(page)).cut, cut))).toBeGreaterThan(0.1);
        expect((await setup<StressSetup>(page)).turning).toBe('still');
      }
    }
  }
  await tool(page, 'straight').click();
  expect((await setup<StressSetup>(page)).axes).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  await page.keyboard.press('1'); // the first tool: main axes
  expect((await setup<StressSetup>(page)).axes).not.toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  await group(page, 'The stress in your axes').locator('[data-action="straight"]').click();
  expect((await setup<StressSetup>(page)).axes).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  expect(problems).toEqual([]);
});

test('stress: the nine cells: typing, arrow keys, dragging, and a load that nothing bears', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'preset', 'shear');
  await settled(page);
  const start = await setup<StressSetup>(page);
  const sigma = async (): Promise<number[]> => (await setup<StressSetup>(page)).sigma;
  await cell(page, 1, 2).fill('50');
  await cell(page, 1, 2).press('Enter');
  expect(await sigma()).toEqual([0, 0, 0, 0, 0, 50]);
  await expect(cell(page, 2, 1)).toHaveValue('50.0');
  await cell(page, 3, 3).press('ArrowUp');
  expect((await sigma())[2]).toBeCloseTo(5, 10); // a step is a round number near 2 % of the 235 MPa that steel bears
  await cell(page, 3, 3).press('Shift+ArrowDown');
  expect((await sigma())[2]).toBeCloseTo(4.5, 10);
  await cell(page, 3, 3).blur();
  const box = (await cell(page, 2, 2).boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const before = await setup<StressSetup>(page);
  await drag(page, from, { x: from.x + 80, y: from.y });
  expect((await sigma())[1]).toBeCloseTo(50, 10); // 8 px are one step of 5
  await undo(page, before);
  await cell(page, 1, 1).fill('100000');
  await cell(page, 1, 1).press('Enter');
  await toast(page, 'nothing was changed');
  expect(await setup(page)).toEqual(before);
  await expect(cell(page, 1, 1)).toHaveValue('0');
  await cell(page, 1, 1).blur();
  expect(before.material).toBe(start.material);
  expect(problems).toEqual([]);
});

test('stress: an arrow key on a large number moves it by one step, in its direction', async ({ page }) => {
  await enter(page, 'stress');
  await call(page, 'challenge', 'squeeze');
  await settled(page);
  // a load that the challenge asks for, and that can be typed
  await cell(page, 1, 1).fill('-500');
  await cell(page, 1, 1).press('Enter');
  expect((await setup<StressSetup>(page)).sigma[0]).toBe(-500);
  await cell(page, 1, 1).press('ArrowDown');
  expect((await setup<StressSetup>(page)).sigma[0]).toBeCloseTo(-505, 6);
});

test('stress: where there is no shear, the numbers under Mohr’s circles say 0', async ({ page }) => {
  await enter(page, 'stress');
  for (const preset of ['pressure', 'shear']) {
    await call(page, 'preset', preset); // under water every cut, in "Shear" the cut at 45°: no shear, as the formula panel says
    await settled(page);
    await expect(page.locator('.formula [data-formula="split"]'), preset).toContainText('=0MPa');
    await expect(page.locator('.flat-view .st-read'), preset).toContainText(/shear 0(?![.\d·])/);
  }
});

test('stress: material, what turns, the speed and the picture', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'preset', 'general');
  await settled(page);
  const start = await setup<StressSetup & { view: Record<string, unknown> }>(page);
  const legend = page.locator('.legend');
  let before: StressSetup = start;
  for (const id of ['aluminium', 'titanium', 'copper', 'rubber', 'steel']) {
    const m = MATERIALS[id]!;
    await group(page, 'Material').getByRole('button', { name: m.name, exact: true }).click();
    const now = await setup<StressSetup & { view: { zoom: number } }>(page);
    expect(now.material).toBe(id);
    expect(now.view.zoom).toBe(m.zoom);
    // the load keeps its share of the strength
    now.sigma.forEach((x, i) => expect(x).toBeCloseTo((before.sigma[i]! * m.limit) / MATERIALS[before.material]!.limit, 9));
    await expect(legend).toContainText(String(m.limit));
    await expect.poll(async () => (await values(page)).mises).toContain(`of ${m.limit} MPa`);
    before = now;
  }
  await call(page, 'preset', 'general');
  await group(page, 'Turning').getByRole('button', { name: 'Your axes', exact: true }).click();
  expect((await setup<StressSetup>(page)).turning).toBe('axes');
  await page.getByRole('slider', { name: 'Speed' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  expect((await setup<StressSetup>(page)).speed).toBeGreaterThan(20);
  const cells = await cell(page, 1, 1).inputValue();
  await stepBy(page, 200);
  await expect(cell(page, 1, 1)).not.toHaveValue(cells);
  await group(page, 'Turning').getByRole('button', { name: 'Nothing', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Speed' })).toHaveCount(0);

  const picture = group(page, 'Picture');
  const shown = async (): Promise<Record<string, unknown>> => (await setup<{ view: Record<string, unknown> }>(page)).view;
  await picture.getByRole('button', { name: 'Split the force' }).click();
  expect((await shown()).parts).toBe(false);
  await expect(legend).not.toContainText('its shear');
  await picture.getByRole('button', { name: 'Main directions' }).click();
  expect((await shown()).main).toBe(true);
  await expect(page.locator('.scene-label', { hasText: 'σ₁' })).toBeVisible();
  await expect(legend).toContainText('main directions');
  await picture.getByRole('button', { name: 'Mohr’s circles' }).click();
  await expect(page.locator('.flat-view')).toBeHidden();
  await picture.getByRole('button', { name: 'Mohr’s circles' }).click();
  await expect(page.locator('.flat-view')).toBeVisible();
  const zoomLabel = page.locator('.scene-label', { hasText: 'deformation drawn' });
  const was = await zoomLabel.textContent();
  await page.getByRole('slider', { name: 'Deformation drawn' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await expect(zoomLabel).not.toHaveText(was!);
  expect(problems).toEqual([]);
});

// ------------------------------------------------------------------ body
/** Where things of the body are on screen; places in units of a cube's edge. */
const body = async (page: Page): Promise<{ sim: BodySim; cam: Camera; at(p: Vec3): Px }> => {
  const sim = await bodySim(page);
  const cam = await camera(page);
  return { sim, cam, at: (p) => cam.px(scale(p, sim.region.worldPerUnit)) };
};
/** The tip of the arrow of ω: it grows with the cube root of the speed. */
const omegaTip = (w: Vec3): Vec3 => scale(w, 1.75 / Math.cbrt(norm(w)) ** 2);
/** A face of the body on screen. */
const facePx = async (page: Page, cube: Vec3, normal: Vec3): Promise<Px> => {
  const b = await body(page);
  return b.at(b.sim.place(add(cube, scale(normal, 0.5))));
};

test('body: throw it by dragging the arrow of ω', async ({ page }) => {
  const problems = await enter(page, 'body');
  for (const preset of ['wingnut', 'stable']) {
    await call(page, 'preset', preset);
    await settled(page);
    const before = await setup<BodySetup>(page);
    const b = await body(page);
    const tip = omegaTip(b.sim.omega());
    const from = b.at(tip);
    const to = b.at([2.2, 2.6, 1]);
    const w0 = b.sim.region.worldPerUnit;
    const p = scale(b.cam.onFacing(to, scale(tip, w0)), 1 / w0);
    const want = scale(p, norm(p) ** 2 / 1.75 ** 3);
    await hover(page, from);
    await drag(page, from, to, { shift: true });
    const after = await setup<BodySetup>(page);
    expect(after.start.axis, preset).toBe('own');
    const got = (await body(page)).sim.omega();
    // two pixels of the pointer are about 1 % of the length, and the speed goes with its cube
    expect(norm(sub(got, want)), `${preset}: ω is ${got}, asked for ${want}`).toBeLessThan(0.05 * norm(want));
    await expect.poll(async () => (await values(page)).speed).toContain(`${Number(norm(got).toPrecision(2))}`.slice(0, 2));
    await expect(group(page, 'Throw').getByRole('button', { name: 'Own', exact: true })).toHaveClass(/on/);
    await undo(page, before);
    await redo(page, after);
  }
  // while the arrow is held the body does not move, though the clock runs
  await call(page, 'preset', 'wingnut');
  await settled(page);
  const b = await body(page);
  const from = b.at(omegaTip(b.sim.omega()));
  await hover(page, from);
  await page.mouse.down();
  await fw(page, (f) => (f.clock.paused.value = false));
  const clock = page.locator('.timebar .clock');
  await page.waitForTimeout(400);
  await expect(clock).toHaveText('t = 0.00 s');
  await page.mouse.up();
  await expect(clock).not.toHaveText('t = 0.00 s');
  expect(problems).toEqual([]);
});

test('body: add a cube and take it away again, with the tools', async ({ page }) => {
  const problems = await enter(page, 'body');
  const start = await setup<BodySetup>(page);
  await page.keyboard.press('a');
  await expect(tool(page, 'add')).toHaveClass(/on/);
  const face = await facePx(page, [2, 0, 0], [0, 1, 0]);
  await hover(page, face, 'pointer');
  await page.mouse.click(face.x, face.y);
  const added = await setup<BodySetup>(page);
  expect(added.bricks).toHaveLength(start.bricks.length + 1);
  expect(added.bricks.at(-1)).toEqual({ at: [2, 1, 0], stuff: 'steel' });
  await expect(group(page, 'Build').locator('.group-note')).toContainText(`${added.bricks.length} cubes`);
  await undo(page, start);
  await redo(page, added);

  await page.keyboard.press('d');
  await expect(tool(page, 'remove')).toHaveClass(/on/);
  await settled(page);
  const top = await facePx(page, [2, 1, 0], [0, 1, 0]);
  await hover(page, top, 'pointer');
  await page.mouse.click(top.x, top.y);
  expect((await setup<BodySetup>(page)).bricks).toEqual(start.bricks);
  // the cube in the middle holds the body together
  await settled(page);
  const middle = await facePx(page, [0, 0, 0], [0, 0, 1]);
  await hover(page, middle, 'pointer');
  await page.mouse.click(middle.x, middle.y);
  await toast(page, 'fall apart');
  expect((await setup<BodySetup>(page)).bricks).toEqual(start.bricks);

  await group(page, 'Build').getByRole('button', { name: 'Lead', exact: true }).click();
  await expect(tool(page, 'add')).toHaveClass(/on/);
  const end = await facePx(page, [-2, 0, 0], [0, 1, 0]);
  await hover(page, end, 'pointer');
  await page.mouse.click(end.x, end.y);
  expect((await setup<BodySetup>(page)).bricks.at(-1)).toEqual({ at: [-2, 1, 0], stuff: 'lead' });
  await expect(page.locator('.legend')).toContainText('lead');
  await page.keyboard.press('Escape');
  await expect(tool(page, 'hand')).toHaveClass(/on/);
  await page.keyboard.press('2');
  await expect(tool(page, 'add')).toHaveClass(/on/);
  await page.keyboard.press('v');
  await expect(tool(page, 'hand')).toHaveClass(/on/);
  await tool(page, 'remove').click();
  await expect(tool(page, 'remove')).toHaveClass(/on/);
  expect(problems).toEqual([]);
});

test('body: a poke changes L while it turns, and is no part of the setup', async ({ page }) => {
  const problems = await enter(page, 'body');
  await stepBy(page, 300);
  await page.keyboard.press('k');
  await expect(tool(page, 'poke')).toHaveClass(/on/);
  await settled(page);
  const before = { setup: await setup<BodySetup>(page), values: await values(page) };
  // where the body is now: the headless copy at the same time as the app
  const sim = await bodySim(page);
  const cam = await camera(page);
  let at: Px | null = null;
  const faces: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const { at: cube } of sim.bricks) for (const normal of faces) {
    const p = sim.place(add(cube, scale(normal, 0.5)));
    const out = sub(sim.place(add(cube, normal)), sim.place(cube));
    const to = sub(cam.position, scale(p, sim.region.worldPerUnit));
    // an end of the bar, seen well: a push there has a lever
    if (!at && Math.abs(cube[0]) === 2 && dot(normalize(out), normalize(to)) > 0.5) at = cam.px(scale(p, sim.region.worldPerUnit));
  }
  await hover(page, at!, 'pointer');
  await page.mouse.click(at!.x, at!.y);
  await expect.poll(async () => (await values(page)).momentum).not.toBe(before.values.momentum);
  expect(await setup(page)).toEqual(before.setup);
  expect(await past(page)).toEqual([]);
  await stepBy(page, 500);
  expect(await past(page)).toEqual([]);
  await page.keyboard.press('r');
  await expect.poll(async () => (await values(page)).momentum).toBe(before.values.momentum);
  expect(problems).toEqual([]);
});

test('body: hold it at a point, and let it float', async ({ page }) => {
  const problems = await enter(page, 'body');
  const start = await setup<BodySetup>(page);
  await page.keyboard.press('n');
  await expect(tool(page, 'hold')).toHaveClass(/on/);
  const face = await facePx(page, [2, 0, 0], [0, 1, 0]);
  await hover(page, face, 'pointer');
  await page.mouse.click(face.x, face.y);
  const held = await setup<BodySetup>(page);
  expect(held.pivot).toEqual([2, 0.5, 0]); // the middle of the face
  await expect.poll(async () => Object.keys(await values(page))).not.toContain('flips');
  await expect(page.getByRole('slider', { name: 'Gravity' })).toBeVisible();
  await stepBy(page, 500);
  expect(await past(page)).toEqual([]);
  await undo(page, start);
  await redo(page, held);
  await page.keyboard.press('o');
  expect((await setup<BodySetup>(page)).pivot).toBeNull();
  await expect(page.getByRole('slider', { name: 'Gravity' })).toHaveCount(0);
  await undo(page, held);
  await tool(page, 'float').click();
  expect((await setup<BodySetup>(page)).pivot).toBeNull();
  await undo(page, held);
  await group(page, 'What acts on it').locator('[data-action="float"]').click();
  expect((await setup<BodySetup>(page)).pivot).toBeNull();
  expect(problems).toEqual([]);
});

test('body: main axes, and dragging your own axes', async ({ page }) => {
  const problems = await enter(page, 'body');
  await call(page, 'preset', 'dumbbell');
  await settled(page);
  const start = await setup<BodySetup & { view: { axes: boolean } }>(page);
  expect(start.view.axes).toBe(false);
  const trace = (await values(page)).trace;
  await page.keyboard.press('e');
  await expect(page.locator('.scene-label', { hasText: 'x′' })).toBeVisible();
  const main = (await body(page)).sim;
  const I = main.components();
  for (const off of I.slice(3)) expect(Math.abs(off)).toBeLessThan(1e-12 * I[0]);
  expect((await values(page)).trace).toBe(trace);

  await group(page, 'Your axes').locator('[data-action="straight"]').click();
  expect((await setup<BodySetup>(page)).axes).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  await settled(page);
  const b = await body(page);
  const tip = (v: Vec3): Px => b.at(scale(v, 4.6));
  const to = normalize([0.6, 0.75, 0.25]);
  const before = await setup<BodySetup>(page);
  await hover(page, tip([0, 1, 0]));
  await drag(page, tip([0, 1, 0]), tip(to), { shift: true });
  const after = await setup<BodySetup>(page);
  unit3(row(after.axes, 1), to);
  expect(after.bricks).toEqual(before.bricks);
  expect((await values(page)).trace).toBe(trace);
  expect(await past(page)).toEqual([]);
  await undo(page, before);

  // axes that stay in space: the numbers change while the body turns
  await group(page, 'Your axes').getByRole('button', { name: 'stay in space' }).click();
  expect((await setup<BodySetup>(page)).axesOn).toBe('space');
  const formula = page.locator('.formula [data-formula="momentum"]');
  const was = await formula.textContent();
  await stepBy(page, 300);
  await expect(formula).not.toHaveText(was!);
  expect(await past(page)).toEqual([]);
  expect(problems).toEqual([]);
});

test('body: the throw, the forces and the picture from the panel', async ({ page }) => {
  const problems = await enter(page, 'body');
  const nudge = async (name: string): Promise<void> => {
    await page.getByRole('slider', { name, exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Tab');
  };
  for (const [name, read] of [['Speed', (s: BodySetup) => s.start.speed], ['Beside the axis', (s: BodySetup) => s.start.off], ['Leaning over', (s: BodySetup) => s.start.lean], ['Motor about the vertical', (s: BodySetup) => s.torque]] as const) {
    const before = read(await setup<BodySetup>(page));
    await nudge(name);
    expect(read(await setup<BodySetup>(page)), name).toBeGreaterThan(before);
  }
  for (const [name, axis] of [['Largest', 'large'], ['Middle', 'middle'], ['Smallest', 'small'], ['Own', 'own']] as const) {
    await group(page, 'Throw').getByRole('button', { name, exact: true }).click();
    expect((await setup<BodySetup>(page)).start.axis).toBe(axis);
  }
  const picture = group(page, 'Picture');
  const shown = async (): Promise<Record<string, unknown>> => (await setup<{ view: Record<string, unknown> }>(page)).view;
  await picture.getByRole('button', { name: 'Main axes of the body' }).click();
  await expect(page.locator('.scene-label', { hasText: 'I₁' })).toBeVisible();
  await picture.getByRole('button', { name: 'Ellipsoid of the same inertia' }).click();
  await picture.getByRole('button', { name: 'Way of the thrown axis' }).click();
  expect(await shown()).toMatchObject({ main: true, ellipsoid: true, path: false });
  await picture.getByRole('button', { name: 'L seen from the body' }).click();
  await expect(page.locator('.flat-view')).toBeHidden();
  expect(problems).toEqual([]);
});

// ------------------------------------------------------------------ surface
/** Where things of the surface are on screen. */
const ground = async (page: Page): Promise<{ sim: SurfaceSim; cam: Camera; world(p: Vec3): Px; at(b: Vec3): Px; uv(u: number, v: number): Px; b(u: number, v: number): Vec3 }> => {
  const sim = await surfaceSim(page);
  const cam = await camera(page);
  const world = (p: Vec3): Px => cam.px(scale(p, sim.region.worldPerUnit));
  const at = (b: Vec3): Px => world(sim.surface.point(b));
  const b = (u: number, v: number): Vec3 => sim.bare.fromCoords(u, v);
  return { sim, cam, world, at, b, uv: (u, v) => at(b(u, v)) };
};
const far = (a: Vec3, b: Vec3): number => norm(sub(a, b));
/** The preset with the hill, without its paths, so that nothing but what is wanted is under the pointer. */
const bareHill = async (page: Page): Promise<void> => {
  await call(page, 'preset', 'hill');
  await page.keyboard.press('x');
  await settled(page);
};

test('surface: pull a hill, dent the ground, click for one, delete it', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await bareHill(page);
  const start = await setup<SurfaceSetup>(page);
  await page.keyboard.press('s');
  await expect(tool(page, 'hill')).toHaveClass(/on/);
  let g = await ground(page);
  const p = g.uv(1.6, 1.2);
  await hover(page, p, 'crosshair');
  await drag(page, p, { x: p.x, y: p.y - 70 });
  const hill = await setup<SurfaceSetup>(page);
  expect(hill.hills).toHaveLength(2);
  expect(far(hill.hills[1]!.at, g.b(1.6, 1.2))).toBeLessThan(0.06);
  expect(hill.hills[1]!.height).toBeGreaterThan(0.2);
  await undo(page, start);
  await redo(page, hill);

  const q = g.uv(1.6, -1.3);
  await drag(page, q, { x: q.x, y: q.y + 70 });
  const dent = await setup<SurfaceSetup>(page);
  expect(dent.hills).toHaveLength(3);
  expect(dent.hills[2]!.height).toBeLessThan(-0.2);

  const c = g.uv(-1.8, 1.6);
  await page.mouse.click(c.x, c.y);
  const clicked = await setup<SurfaceSetup>(page);
  expect(clicked.hills).toHaveLength(4);
  expect(clicked.hills[3]!.height).toBeCloseTo(0.6, 10);

  // it is chosen: Delete takes it away
  await expect(page.getByRole('slider', { name: 'Height' })).toBeVisible();
  await page.keyboard.press('Delete');
  expect(await setup(page)).toEqual(dent);
  await undo(page, clicked);

  // the height once more, by its ball above the top
  g = await ground(page);
  const h = g.sim.hills[3]!;
  await page.mouse.click(g.at(h.at).x, g.at(h.at).y);
  await settled(page);
  const N = g.sim.bare.normal(h.at);
  const knob = g.world(add(g.sim.surface.point(h.at), scale(N, 0.32)));
  await hover(page, knob);
  await drag(page, knob, { x: knob.x, y: knob.y - 40 });
  expect((await setup<SurfaceSetup>(page)).hills[3]!.height).toBeGreaterThan(0.75);
  await group(page, 'The ground').locator('[data-action="flat"]').click();
  expect((await setup<SurfaceSetup>(page)).hills).toEqual([]);
  expect(problems).toEqual([]);
});

test('surface: drag a hill to another place', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await bareHill(page);
  const start = await setup<SurfaceSetup>(page);
  const g = await ground(page);
  const top = g.at(g.sim.hills[0]!.at);
  await hover(page, top);
  // the top, which was taken, stays under the pointer: aim where the top is to be
  const to = g.world(add(g.b(1.4, 1), [0, start.hills[0]!.height, 0]));
  await drag(page, top, to, { steps: 30 });
  const after = await setup<SurfaceSetup>(page);
  expect(after.hills).toHaveLength(1);
  expect(after.hills[0]!.height).toBe(start.hills[0]!.height);
  expect(far(after.hills[0]!.at, g.b(1.4, 1))).toBeLessThan(0.15);
  await undo(page, start);
  await redo(page, after);
  expect(problems).toEqual([]);
});

test('surface: send a path, move its start, aim it again, delete it, clear all', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await bareHill(page);
  const start = await setup<SurfaceSetup>(page);
  expect(start.launches).toEqual([]);
  await page.keyboard.press('t');
  await expect(tool(page, 'path')).toHaveClass(/on/);
  let g = await ground(page);
  await drag(page, g.uv(-2, 1), g.uv(-1, 1.8));
  const one = await setup<SurfaceSetup>(page);
  expect(one.launches).toHaveLength(1);
  const l = one.launches[0]!;
  expect(far(l.at, g.b(-2, 1))).toBeLessThan(0.06);
  expect(dot(l.dir, normalize(sub(g.b(-1, 1.8), g.b(-2, 1))))).toBeGreaterThan(0.98);
  await stepBy(page, 100);
  await expect.poll(async () => (await values(page)).paths).toContain('1.0 m');
  expect(await past(page)).toEqual([]);

  await page.keyboard.press('v');
  await settled(page);
  g = await ground(page);
  // the tip of the arrow at the start, 0.55 long along the ground
  const j = g.sim.surface.jet(l.at);
  const from = add(j.X, scale(j.n, 0.02));
  const tip = g.world(add(from, scale(normalize(g.sim.surface.push(j, l.dir)), 0.55)));
  await hover(page, tip);
  const aim = g.sim.directionAt(l.at, -30);
  await drag(page, tip, g.world(add(j.X, scale(normalize(g.sim.surface.push(j, aim)), 0.55))));
  const aimed = await setup<SurfaceSetup>(page);
  expect(dot(aimed.launches[0]!.dir, aim)).toBeGreaterThan(0.99);
  expect(aimed.launches[0]!.at).toEqual(l.at);

  g = await ground(page);
  await hover(page, g.at(l.at));
  await drag(page, g.at(l.at), g.uv(-1.5, -1.2));
  const moved = await setup<SurfaceSetup>(page);
  expect(far(moved.launches[0]!.at, g.b(-1.5, -1.2))).toBeLessThan(0.08);
  await undo(page, aimed);
  await undo(page, one);

  // its start chosen, Delete takes it away
  g = await ground(page);
  await page.mouse.click(g.at(l.at).x, g.at(l.at).y);
  await page.keyboard.press('Delete');
  expect((await setup<SurfaceSetup>(page)).launches).toEqual([]);
  await undo(page, one);
  await page.keyboard.press('x');
  expect((await setup<SurfaceSetup>(page)).launches).toEqual([]);
  await undo(page, one);
  await tool(page, 'clear').click();
  expect((await setup<SurfaceSetup>(page)).launches).toEqual([]);
  expect(problems).toEqual([]);
});

test('surface: draw a loop, click for a circle, move and widen the circle', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await bareHill(page);
  await page.keyboard.press('c');
  await expect(tool(page, 'loop')).toHaveClass(/on/);
  let g = await ground(page);
  const round = Array.from({ length: 33 }, (_, i) => g.uv(0.9 * Math.cos((i / 32) * 2 * Math.PI), 0.9 * Math.sin((i / 32) * 2 * Math.PI)));
  await page.mouse.move(round[0]!.x, round[0]!.y);
  await page.mouse.down();
  for (const p of round) await page.mouse.move(p.x, p.y, { steps: 2 });
  await frames(page);
  await page.mouse.up();
  const drawn = await setup<SurfaceSetup>(page);
  if (drawn.loop?.kind !== 'drawn') throw new Error(`a drawn loop, not ${JSON.stringify(drawn.loop)}`);
  expect(drawn.loop.points.length).toBeGreaterThan(20);
  await stepBy(page, 1200);
  await expect.poll(async () => (await values(page)).loop).toContain('°');
  expect(await past(page)).toEqual([]);

  g = await ground(page);
  const at = g.uv(1.2, 1);
  await page.mouse.click(at.x, at.y);
  const circle = await setup<SurfaceSetup>(page);
  if (circle.loop?.kind !== 'circle') throw new Error('a click makes a circle');
  expect(far(circle.loop.at, g.b(1.2, 1))).toBeLessThan(0.06);
  expect(circle.loop.radius).toBeCloseTo(0.7, 10);
  await undo(page, drawn);
  await redo(page, circle);

  await page.keyboard.press('v');
  await settled(page);
  g = await ground(page);
  const middle = g.at(circle.loop.at);
  await hover(page, middle);
  await drag(page, middle, g.uv(-1, -1.2));
  const moved = (await setup<SurfaceSetup>(page)).loop as { at: Vec3; radius: number };
  expect(far(moved.at, g.b(-1, -1.2))).toBeLessThan(0.08);
  expect(moved.radius).toBeCloseTo(0.7, 10);

  g = await ground(page);
  const points = g.sim.carried()!.points;
  const ball = g.at(points[Math.round((points.length - 1) / 2)]!);
  await hover(page, ball);
  await drag(page, ball, g.uv(-2.2, -1.2));
  const wide = (await setup<SurfaceSetup>(page)).loop as { radius: number };
  expect(wide.radius).toBeCloseTo(1.2, 1);
  await group(page, 'An arrow round a loop').locator('[data-action="no-loop"]').click();
  expect((await setup<SurfaceSetup>(page)).loop).toBeNull();
  await expect(page.locator('.formula [data-formula="carry"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('surface: main axes, dragging an axis and the place', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await bareHill(page);
  const start = await setup<SurfaceSetup>(page);
  await page.keyboard.press('e');
  const main = await setup<SurfaceSetup>(page);
  expect(main.J).not.toEqual(start.J);
  const g1 = (await surfaceSim(page)).metric().g;
  [1, 0, 1].forEach((want, i) => expect(g1[i]).toBeCloseTo(want, 9)); // there the metric is the unit matrix
  await undo(page, start);

  let g = await ground(page);
  const tipOf = (sim: SurfaceSim, w: Vec3): Vec3 => {
    const j = sim.jet();
    return add(add(j.X, scale(j.n, 0.025)), scale(w, 0.8));
  };
  const length = (await values(page)).arrow;
  const [u] = g.sim.myAxes();
  const from = g.world(tipOf(g.sim, u));
  await hover(page, from);
  // the pointer is read in the plane that touches the surface at the place
  const j = g.sim.jet();
  const e = normalize(j.X1);
  const w = add(scale(e, 0.7), scale(cross(j.n, e), 0.7));
  await drag(page, from, g.world(add(j.X, scale(w, 0.8))));
  const after = await setup<SurfaceSetup>(page);
  expect(after.J).not.toEqual(start.J);
  unit3((await surfaceSim(page)).myAxes()[0], w, 0.05);
  expect((await values(page)).arrow, 'the arrow does not care').toBe(length);
  expect(await past(page)).toEqual([]);
  await undo(page, start);

  g = await ground(page);
  const place = g.at(g.sim.place);
  await hover(page, place);
  await drag(page, place, g.uv(1.3, -1.5));
  const moved = await setup<SurfaceSetup>(page);
  expect(far(moved.place, g.b(1.3, -1.5))).toBeLessThan(0.08);
  expect(moved.J).toEqual(start.J);
  await undo(page, start);
  await group(page, 'Your axes').getByRole('button', { name: 'Show them' }).click();
  await expect(page.locator('.scene-label', { hasText: 'u′' })).toHaveCount(0);
  await group(page, 'Picture').getByRole('button', { name: 'Map in u and v' }).click();
  await expect(page.locator('.flat-view')).toBeHidden();
  expect(problems).toEqual([]);
});

test('surface: stand on it, walk with WASD, look by dragging, send a path, come back', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await call(page, 'preset', 'hill');
  await page.keyboard.press('x');
  await page.keyboard.press('w');
  await expect(tool(page, 'walk')).toHaveClass(/on/);
  const g = await ground(page);
  const at = g.uv(-1.5, 0.5);
  await hover(page, at, 'crosshair');
  await page.mouse.click(at.x, at.y);
  await toast(page, 'W A S D');
  const me = async (): Promise<Me | null> => (await run<{ me: Me | null }>(page)).me;
  expect(far((await me())!.b, g.b(-1.5, 0.5))).toBeLessThan(0.06);
  await expect(tool(page, 'leave')).toBeVisible();
  await expect(tool(page, 'hill')).toHaveCount(0);
  const walked = async (): Promise<number> => Number.parseFloat((await values(page)).walked!);

  for (const [key, along, sideways] of [['w', 1, 0], ['s', -1, 0], ['d', 0, 1], ['a', 0, -1]] as const) {
    const before = (await me())!;
    const so = await walked();
    await page.keyboard.down(key);
    await expect.poll(walked, { message: key }).toBeGreaterThan(so + 0.25);
    await page.keyboard.up(key);
    await settled(page);
    const now = (await me())!;
    const step = sub(g.sim.surface.point(now.b), g.sim.surface.point(before.b));
    const right = cross(before.look, g.sim.surface.normal(before.b));
    expect(dot(normalize(step), add(scale(before.look, along), scale(right, sideways))), `${key} goes its way`).toBeGreaterThan(0.9);
  }
  // released keys: nothing moves any more
  const rest = (await me())!.b;
  await page.waitForTimeout(200);
  expect((await me())!.b).toEqual(rest);

  const before = (await me())!;
  await drag(page, { x: 800, y: 300 }, { x: 950, y: 340 });
  const looked = (await me())!;
  expect(looked.b).toEqual(before.b);
  expect(dot(looked.look, before.look)).toBeLessThan(0.99);
  expect(looked.pitch).not.toBe(before.pitch);

  await page.keyboard.press('e');
  const sent = await setup<SurfaceSetup>(page);
  expect(sent.launches).toHaveLength(1);
  expect(far(sent.launches[0]!.at, looked.b)).toBeLessThan(1e-9);
  await tool(page, 'ahead').click();
  expect((await setup<SurfaceSetup>(page)).launches).toHaveLength(2);

  await page.keyboard.press('Escape');
  await expect.poll(me).toBeNull();
  await expect(tool(page, 'hand')).toHaveClass(/on/);
  await expect.poll(() => cursor(page)).not.toBe('grabbing');
  // the outside view works again
  const pose = (await camera(page)).position;
  await drag(page, { x: 900, y: 250 }, { x: 1000, y: 300 });
  await expect.poll(async () => far((await camera(page)).position, pose)).toBeGreaterThan(0.5);

  await group(page, 'Picture').locator('[data-action="stand"]').click();
  await expect.poll(me).not.toBeNull();
  await tool(page, 'leave').click();
  await expect.poll(me).toBeNull();
  expect(problems).toEqual([]);
});

test('every orange number in the formulas can be dragged', async ({ page }) => {
  for (const scene of ['stress', 'body', 'surface'] as const) {
    const problems = await enter(page, scene);
    const numbers = page.locator('.formula [data-param]');
    for (let i = 0; i < (await numbers.count()); i++) {
      const before = await numbers.nth(i).textContent();
      const at = (await numbers.nth(i).boundingBox())!;
      await drag(page, { x: at.x + at.width / 2, y: at.y + at.height / 2 }, { x: at.x + at.width / 2 - 25, y: at.y + at.height / 2 });
      await expect(numbers.nth(i), `${scene}, number ${i}: ${before}`).not.toHaveText(before!);
    }
    await expect(page.locator('.formula .katex-error')).toHaveCount(0);
    expect(problems).toEqual([]);
  }
});

test('the shortcuts card lists the keys of each scene', async ({ page }) => {
  for (const [scene, keys] of [['stress', ['E', 'X', 'N', 'T']], ['body', ['V', 'A', 'D', 'K', 'N', 'O', 'E']], ['surface', ['V', 'S', 'T', 'C', 'W', 'E', 'X', 'W A S D', 'Esc', 'Delete']]] as const) {
    await enter(page, scene);
    await page.keyboard.press('?');
    const card = page.locator('.shortcuts');
    for (const k of keys) await expect(card.locator('kbd', { hasText: new RegExp(`^${k}$`) }), `${scene}: ${k}`).not.toHaveCount(0);
    await page.screenshot({ path: `shots/t-shortcuts-${scene}.png` });
    await page.keyboard.press('Escape');
  }
});
