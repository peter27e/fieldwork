import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { add, dot, norm, normalize, scale, type Vec3 } from '../../src/physics/core/vec3';
import { principal } from '../../src/physics/tensors/symmetric';
import { BODY_CHALLENGE_ORDER, BODY_PRESET_ORDER } from '../../src/modes/tensors/sim/bodyModel';
import { STRESS_CHALLENGE_ORDER, STRESS_CHALLENGES, STRESS_PRESET_ORDER } from '../../src/modes/tensors/sim/stressModel';
import { SURFACE_CHALLENGE_ORDER, SURFACE_CHALLENGES, SURFACE_PRESET_ORDER } from '../../src/modes/tensors/sim/surfaceModel';
import type { BodySetup } from '../../src/modes/tensors/sim/bodySim';
import type { StressSetup } from '../../src/modes/tensors/sim/stressSim';
import type { SurfaceSetup } from '../../src/modes/tensors/sim/surfaceSim';
import { fw, stepBy, waitState, type FW } from './helpers';
import {
  bodySim, call, camera, drag, enter, frames, hover, passed, past, progress, redo, run, sceneNow, SCENES, settled, setup, stressSim, surfaceSim, TAB, toast, undo, values, type Scene,
} from './tensors-helpers';

/** The three scenes of Tensors in the real app: what is on screen, scene switching, undo, saves, reload and the challenges. */
test.describe.configure({ mode: 'parallel' });

type Win = { __fieldwork: FW };
const PRESETS: Record<Scene, string[]> = { stress: STRESS_PRESET_ORDER, body: BODY_PRESET_ORDER, surface: SURFACE_PRESET_ORDER };
const CHALLENGES: Record<Scene, string[]> = { stress: STRESS_CHALLENGE_ORDER, body: BODY_CHALLENGE_ORDER, surface: SURFACE_CHALLENGE_ORDER };
const SHOWN = {
  stress: { badge: 'EXACT', title: 'Stress', formulas: ['cauchy', 'turn', 'split'], legends: ['Push (−) and pull (+) on a face', 'Arrows'], checks: ['trace', 'second', 'det'], view: 'Mohr' },
  body: { badge: 'NUMERICAL', title: 'Inertia of a body', formulas: ['momentum', 'euler', 'energy'], legends: ['Arrows and lines', 'Cubes'], checks: ['energy', 'momentum', 'trace'], view: 'L, seen from the body' },
  surface: { badge: 'NUMERICAL', title: 'A curved surface', formulas: ['metric', 'arrow', 'geodesic'], legends: ['Curvature K', 'On the ground'], checks: ['arrow'], view: 'Map in u and v' },
} as const;

/** One real change of each scene through the interface, as a user would make it. */
async function change(page: Page, scene: Scene): Promise<void> {
  const before = await setup(page);
  if (scene === 'stress') await page.locator('.tab-body').getByRole('button', { name: 'Aluminium', exact: true }).click();
  else if (scene === 'body') await page.locator('.tab-body').getByRole('button', { name: 'Smallest', exact: true }).click();
  else await page.keyboard.press('e'); // main axes
  await expect.poll(() => setup(page)).not.toEqual(before);
}

for (const scene of SCENES) {
  test(`${scene}: formulas, badge, legends, checks, the flat view and the explanation are there`, async ({ page }) => {
    const problems = await enter(page, scene);
    const want = SHOWN[scene];
    expect(await sceneNow(page)).toBe(scene);
    await expect(page.locator('.scene-tabs .on')).toHaveText(TAB[scene]);
    await expect(page.locator('.topbar .badge')).toHaveText(want.badge);
    for (const id of want.formulas) await expect(page.locator(`.formula [data-formula="${id}"] .katex`), id).not.toHaveCount(0);
    await expect(page.locator('.formula .katex-error')).toHaveCount(0);
    for (const l of want.legends) await expect(page.locator('.legend .legend-item', { hasText: l })).toBeVisible();
    await expect.poll(async () => Object.keys(await values(page))).toEqual(expect.arrayContaining([...want.checks]));
    await expect(page.locator('.diag-row').first()).toBeVisible();
    await expect(page.locator('.flat-view')).toBeVisible();
    await expect(page.locator('.flat-view')).toContainText(want.view);
    await expect(page.locator('.scene-label').first()).toBeVisible();
    await page.keyboard.press('i');
    await expect(page.locator('.info h2')).toHaveText(want.title);
    for (const depth of ['Equation', 'Derivation', 'Intuition']) {
      await page.locator('.info .depth').getByRole('button', { name: depth }).click();
      await expect(page.locator('.info .katex-error')).toHaveCount(0);
    }
    await page.keyboard.press('i');
    await expect(page.locator('.info')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test(`${scene}: every preset runs 600 steps without a check past its limit`, async ({ page }) => {
    test.setTimeout(240_000);
    const problems = await enter(page, scene);
    for (const id of PRESETS[scene]) {
      await call(page, 'preset', id);
      await settled(page);
      for (let k = 1; k <= 3; k++) {
        await stepBy(page, 200, 200);
        expect(await past(page), `${id}, step ${200 * k}`).toEqual([]);
      }
      await expect(page.locator('.diag-row.warn'), id).toHaveCount(0);
      await expect(page.locator('.formula .katex-error'), id).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });

  test(`${scene}: undo and redo of a change`, async ({ page }) => {
    const problems = await enter(page, scene);
    const before = await setup(page);
    const shown = await values(page);
    await change(page, scene);
    const after = await setup(page);
    const changed = await values(page);
    await undo(page, before);
    await expect.poll(() => values(page)).toEqual(shown);
    await redo(page, after);
    await expect.poll(() => values(page)).toEqual(changed);
    expect(problems).toEqual([]);
  });

  test(`${scene}: a serialized setup gives the same scene back`, async ({ page }) => {
    const problems = await enter(page, scene);
    for (const id of PRESETS[scene]) {
      await call(page, 'preset', id);
      await settled(page);
      const want = await setup(page);
      const shown = await values(page);
      await call(page, 'preset', PRESETS[scene].find((x) => x !== id)!);
      expect(await setup(page)).not.toEqual(want);
      await page.evaluate((s) => (window as unknown as Win).__fieldwork.deserialize(s), want);
      await settled(page);
      expect(await setup(page), id).toEqual(want);
      expect(await values(page), id).toEqual(shown);
    }
    expect(problems).toEqual([]);
  });

  test(`${scene}: a saved file continues exactly`, async ({ page }) => {
    page.on('filechooser', () => undefined); // see saves.spec.ts
    const problems = await enter(page, scene);
    if (scene === 'surface') await call(page, 'preset', 'planet');
    await settled(page);
    const save = async (): Promise<{ path: string; contents: unknown }> => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
      await toast(page, 'Saved, exactly as it is now');
      const path = await d.path();
      return { path, contents: JSON.parse(readFileSync(path, 'utf8')) };
    };
    await stepBy(page, 700);
    const first = await save();
    await stepBy(page, 300);
    const want = { values: await values(page), file: (await save()).contents };
    expect(want.file).not.toEqual(first.contents);
    await call(page, 'preset', PRESETS[scene][1]!);
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('ControlOrMeta+o')]);
    await c.setFiles(first.path);
    await toast(page, /^Loaded/);
    await stepBy(page, 300);
    expect(await values(page)).toEqual(want.values);
    expect((await save()).contents, 'all that the file holds, bit for bit').toEqual(want.file);
    expect(problems).toEqual([]);
  });

  test(`${scene}: a reload brings back the same moment, and it runs on`, async ({ page }) => {
    const problems = await enter(page, scene);
    await call(page, 'preset', PRESETS[scene].at(-1)!);
    await change(page, scene);
    await stepBy(page, 700);
    const clock = (): Promise<string | null> => page.locator('.timebar .clock').textContent();
    await page.waitForTimeout(1300); // an edit is kept after one second
    const want = { values: await values(page), clock: await clock(), setup: await setup(page) };
    await page.reload();
    await waitState(page, 'mode');
    await expect.poll(clock).toBe(want.clock);
    expect(await sceneNow(page)).toBe(scene);
    expect(await setup(page)).toEqual(want.setup);
    await expect.poll(() => values(page)).toEqual(want.values);
    await stepBy(page, 200);
    await expect.poll(clock).not.toBe(want.clock);
    expect(await past(page)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test(`${scene}: every challenge starts unsolved, also after running a while`, async ({ page }) => {
    const problems = await enter(page, scene);
    await page.getByRole('button', { name: 'Challenges' }).click();
    for (const id of CHALLENGES[scene]) {
      await call(page, 'challenge', id);
      await stepBy(page, 400);
      expect((await fw(page, (f) => f.challengeStatus()))!.active).toBe(id);
      expect(await passed(page), id).toEqual([]);
      expect(await progress(page), id).not.toBe('');
    }
    await expect(page.locator('.toast', { hasText: 'Challenge passed' })).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

test('switching scenes by the top bar keeps the state of each', async ({ page }) => {
  const problems = await enter(page, 'stress');
  const want: Partial<Record<Scene, { setup: unknown; values: unknown; clock: string | null }>> = {};
  const clock = (): Promise<string | null> => page.locator('.timebar .clock').textContent();
  const go = async (scene: Scene): Promise<void> => {
    await page.locator('.scene-tabs').getByRole('button', { name: TAB[scene], exact: true }).click();
    await expect.poll(() => sceneNow(page)).toBe(scene);
    await expect(page.locator('.scene-tabs .on')).toHaveText(TAB[scene]);
    await settled(page);
  };
  for (const [k, scene] of SCENES.entries()) {
    await go(scene);
    await fw(page, (f) => (f.clock.paused.value = true));
    await change(page, scene);
    await stepBy(page, 100 * (k + 1));
    await page.waitForTimeout(250); // the clock shows 10 times a second
    want[scene] = { setup: await setup(page), values: await values(page), clock: await clock() };
  }
  for (const scene of [...SCENES, ...[...SCENES].reverse()]) {
    await go(scene);
    expect(await setup(page), scene).toEqual(want[scene]!.setup);
    await expect.poll(clock).toBe(want[scene]!.clock);
    await expect.poll(() => values(page), scene).toEqual(want[scene]!.values);
    await expect(page.locator('.flat-view')).toHaveCount(1);
  }
  expect(problems).toEqual([]);
});

test('stress: the cut without shear is found by dragging the normal', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'challenge', 'noshear');
  await settled(page);
  const start = await setup<StressSetup>(page);
  // the main directions are hidden and their keys refuse
  for (const key of ['e', 'x', 'n']) {
    await page.keyboard.press(key);
    await toast(page, 'Not in this challenge');
  }
  expect(await setup(page)).toEqual(start);
  await expect(page.locator('.scene-label', { hasText: 'σ₁' })).toHaveCount(0);
  await expect(page.locator('[data-tool="cut-pull"], [data-tool="cut-shear"]')).toHaveCount(0);
  // the main direction nearest to where the cut stands now
  const { axes } = principal(STRESS_CHALLENGES.noshear!.sigma);
  const dirs = [0, 1, 2].flatMap((i) => [1, -1].map((s): Vec3 => [s * axes[3 * i]!, s * axes[3 * i + 1]!, s * axes[3 * i + 2]!]));
  const n = dirs.sort((a, b) => dot(b, start.cut) - dot(a, start.cut))[0]!;
  const cam = await camera(page);
  const sim = await stressSim(page);
  const knob = (d: Vec3) => cam.px(scale(d, 8.2 * sim.region.worldPerUnit));
  await hover(page, knob(sim.cut()));
  await drag(page, knob(sim.cut()), knob(n), { shift: true, steps: 40 });
  await expect.poll(() => passed(page)).toEqual(['noshear']);
  await toast(page, 'Challenge passed');
  expect(Math.hypot(...(await setup<StressSetup>(page)).cut.map((x, i) => x - n[i]!))).toBeLessThan(0.02);
  expect(problems).toEqual([]);
});

const cell = (page: Page, row: number, column: number) => page.getByRole('textbox', { name: `σ′, row ${row}, column ${column}` });

test('stress: squeeze it hard, by typing the pushes', async ({ page }) => {
  const problems = await enter(page, 'stress');
  await call(page, 'challenge', 'squeeze');
  await settled(page);
  for (const [i, value] of [[1, -500], [2, -500], [3, -480]] as const) {
    expect(await passed(page)).toEqual([]);
    await cell(page, i, i).fill(String(value));
    await cell(page, i, i).press('Enter');
  }
  await expect.poll(() => passed(page)).toEqual(['squeeze']);
  await toast(page, 'Challenge passed');
  expect((await setup<StressSetup>(page)).sigma).toEqual([-500, -500, -480, 0, 0, 0]);
  expect(problems).toEqual([]);
});

/** The top face of the cube at `at`, on screen. */
async function topFace(page: Page, at: Vec3): Promise<{ x: number; y: number }> {
  const sim = await bodySim(page);
  return (await camera(page)).px(scale(sim.place(add(at, [0, 0.5, 0])), sim.region.worldPerUnit));
}

test('body: build a body that flips, with the mouse', async ({ page }) => {
  const problems = await enter(page, 'body');
  await call(page, 'challenge', 'flip');
  await settled(page);
  await page.keyboard.press('a');
  for (const [on, stuff] of [[[1, 0, 0], 'steel'], [[1, 1, 0], 'steel']] as const) {
    const face = await topFace(page, [...on]);
    await hover(page, face, 'pointer');
    await page.mouse.click(face.x, face.y);
    await expect.poll(async () => (await setup<BodySetup>(page)).bricks.at(-1)).toEqual({ at: [on[0], on[1] + 1, on[2]], stuff });
    await settled(page);
  }
  await page.locator('.tab-body').getByRole('button', { name: 'Middle', exact: true }).click();
  expect(await passed(page)).toEqual([]);
  for (let k = 0; k < 30 && (await passed(page)).length === 0; k++) await stepBy(page, 1000, 500);
  expect(await passed(page), await progress(page)).toEqual(['flip']);
  await toast(page, 'Challenge passed');
  expect(problems).toEqual([]);
});

test('body: a body that turns alike about every axis, built face by face', async ({ page }) => {
  const problems = await enter(page, 'body');
  await call(page, 'challenge', 'alike');
  await settled(page);
  await page.keyboard.press('a');
  await page.locator('.tab-body').getByRole('button', { name: 'Lead', exact: true }).click();
  for (const normal of [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
    // look at that face from outside
    const eye: [number, number, number] = [6 + 8 * normal[0], 8 * normal[1] + 3 * normal[2], 3 * normal[1] + 12 * normal[2]];
    await page.evaluate((p) => (window as unknown as Win).__fieldwork.camera(p, [0, 0, 0]), eye);
    await settled(page);
    await frames(page);
    const sim = await bodySim(page);
    const face = (await camera(page)).px(scale(sim.place([0.5 * normal[0], 0.5 * normal[1], 0.5 * normal[2]]), sim.region.worldPerUnit));
    expect(await passed(page)).toEqual([]);
    await hover(page, face, 'pointer');
    await page.mouse.click(face.x, face.y);
    await expect.poll(async () => (await setup<BodySetup>(page)).bricks.at(-1)).toEqual({ at: [...normal], stuff: 'lead' });
    await settled(page);
  }
  await expect.poll(() => passed(page)).toEqual(['alike']);
  await toast(page, 'Challenge passed');
  expect(problems).toEqual([]);
});

test('surface: a quarter turn, by dragging the pink ball of the loop', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await call(page, 'challenge', 'quarter');
  await settled(page);
  const sim = await surfaceSim(page);
  const loop = sim.loop!;
  if (loop.kind !== 'circle') throw new Error('the challenge starts with a circle');
  // the radius at which the arrow comes back turned by 90°
  let [lo, hi] = [0.7, 2.6];
  for (let k = 0; k < 30; k++) {
    const r = (lo + hi) / 2;
    sim.setLoop({ ...loop, radius: r });
    if (Math.abs(sim.turned()!) < Math.PI / 2) lo = r;
    else hi = r;
  }
  sim.setLoop(loop);
  const points = sim.carried()!.points;
  const cam = await camera(page);
  const screen = (b: Vec3) => cam.px(scale(sim.surface.point(b), sim.region.worldPerUnit));
  const ball = points[Math.round((points.length - 1) / 2)]!;
  // on the same way out from the middle, at the wanted distance along the sphere
  const R = 2;
  const c = normalize(loop.at);
  const t = normalize(add(ball, scale(c, -norm(ball) * ((ball[0] * c[0] + ball[1] * c[1] + ball[2] * c[2]) / norm(ball)))));
  const target = add(scale(c, R * Math.cos(lo / R)), scale(t, R * Math.sin(lo / R)));
  await hover(page, screen(ball));
  await drag(page, screen(ball), screen(target), { steps: 20 });
  const got = (await setup<SurfaceSetup>(page)).loop as { radius: number };
  expect(Math.abs(got.radius - lo)).toBeLessThan(0.02);
  expect(await passed(page), 'not before the arrow is round').toEqual([]);
  for (let k = 0; k < 8 && (await passed(page)).length === 0; k++) await stepBy(page, 400);
  expect(await passed(page), await progress(page)).toEqual(['quarter']);
  await toast(page, 'Challenge passed');
  expect(problems).toEqual([]);
});

test('surface: straight to the flag, by aiming at the start', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await call(page, 'challenge', 'flag');
  await settled(page);
  const sim = await surfaceSim(page);
  const l = sim.launches[0]!;
  const flag = sim.surface.point(SURFACE_CHALLENGES.flag!.flag!);
  // try directions until a path passes well within the ring
  const missed = (degrees: number): number => {
    sim.setLaunch(0, { dir: sim.directionAt(l.at, degrees) });
    sim.reset();
    let d = Infinity;
    for (let k = 0; k < 800; k++) {
      sim.step(1);
      const p = sim.surface.point(sim.rays[0]!.now.b);
      d = Math.min(d, Math.hypot(p[0] - flag[0], p[1] - flag[1], p[2] - flag[2]));
    }
    return d;
  };
  let best = { degrees: 0, d: Infinity };
  for (let a = -40; a <= 60; a += 1) {
    const d = missed(a);
    if (d < best.d) best = { degrees: a, d };
  }
  for (let a = best.degrees - 1; a <= best.degrees + 1; a += 0.1) {
    const d = missed(a);
    if (d < best.d) best = { degrees: a, d };
  }
  expect(best.d, 'the challenge has a solution').toBeLessThan(0.06);
  // drag the tip of the arrow at the start to that direction
  const cam = await camera(page);
  const j = sim.surface.jet(l.at);
  const tip = (dir: Vec3) => cam.px(scale(add(add(j.X, scale(j.n, 0.02)), scale(normalize(sim.surface.push(j, dir)), 0.55)), sim.region.worldPerUnit));
  const from = tip(l.dir);
  await hover(page, from);
  // the pointer is read in the plane that touches the surface at the start: aim at a point of that plane
  const want = cam.px(scale(add(j.X, scale(normalize(sim.surface.push(j, sim.directionAt(l.at, best.degrees))), 0.55)), sim.region.worldPerUnit));
  await drag(page, from, want, { steps: 20 });
  expect(await passed(page), 'not before the path is there').toEqual([]);
  for (let k = 0; k < 6 && (await passed(page)).length === 0; k++) await stepBy(page, 200);
  expect(await passed(page), await progress(page)).toEqual(['flag']);
  await toast(page, 'Challenge passed');
  expect(problems).toEqual([]);
});

test('surface: a reload while standing on it leaves you standing there', async ({ page }) => {
  const problems = await enter(page, 'surface');
  await call(page, 'preset', 'planet');
  await page.locator('.tab-body .group [data-action="stand"]').click();
  await page.keyboard.down('w');
  await expect.poll(async () => Number.parseFloat((await values(page)).walked!)).toBeGreaterThan(0.3);
  await page.keyboard.up('w');
  await settled(page);
  const me = async (): Promise<unknown> => (await run<{ me: unknown }>(page)).me;
  const want = { me: await me(), values: await values(page) };
  await page.waitForTimeout(1300);
  await page.reload();
  await waitState(page, 'mode');
  await expect(page.locator('.rail [data-tool="leave"]')).toBeVisible();
  expect(await me()).toEqual(want.me);
  await expect.poll(() => values(page)).toEqual(want.values);
  await page.keyboard.press('Escape');
  await expect.poll(me).toBeNull();
  expect(problems).toEqual([]);
});
