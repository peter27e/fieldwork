import { expect, type Page } from '@playwright/test';
import { dot, normalize, sub, cross, addScaled, type Vec3 } from '../../src/physics/core/vec3';
import { BODY_REGION, BodySim } from '../../src/modes/tensors/sim/bodySim';
import { STRESS_REGION, StressSim, type StressSetup } from '../../src/modes/tensors/sim/stressSim';
import { SURFACE_REGION, SurfaceSim } from '../../src/modes/tensors/sim/surfaceSim';
import { fw, open, waitState, watchConsole, type FW } from './helpers';

/**
 * What the specs of Tensors and Strings share. Handles in the 3D view are found by projecting their places (from a headless copy of the
 * sim that is loaded with the app's own setup) through the camera that the app saves; hovering there has to turn the cursor.
 */
export type Scene = 'stress' | 'body' | 'surface';
export const SCENES: readonly Scene[] = ['stress', 'body', 'surface'];
export type StringScene = 'motion' | 'vibrations' | 'circle';
/** Share of the width by which the middle of the picture stands to the right of the window's (`aside` in the scenes). */
const ASIDE: Record<string, number> = { stress: 0.07, body: 0.07, surface: 0.04, motion: 0.07, vibrations: 0.07, circle: 0.05 };
export const TAB: Record<Scene, string> = { stress: 'Stress', body: 'Inertia', surface: 'Curved surface' };
type Win = { __fieldwork: FW & { scene(): string | null } };

export const call = (page: Page, fn: 'preset' | 'challenge', id: string | null): Promise<void> =>
  page.evaluate(([f, x]) => (window as unknown as { __fieldwork: Record<string, (i: string | null) => void> }).__fieldwork[f!]!(x ?? null), [fn, id] as const);
/** As a save would hold it (so that −0 is 0, which it is after Undo). */
export const setup = async <T>(page: Page): Promise<T> => JSON.parse((await fw(page, (f) => JSON.stringify(f.serialize()))) as string) as T;
export const values = (page: Page): Promise<Record<string, string>> => fw(page, (f) => Object.fromEntries(f.diagnostics().map((d) => [d.id, d.value])));
export const past = (page: Page): Promise<string[]> => fw(page, (f) => f.diagnostics().filter((d) => d.drift !== undefined && !(Math.abs(d.drift) <= d.limit!)).map((d) => `${d.id} ${d.drift} of ${d.limit}`));
export const passed = async (page: Page): Promise<string[]> => (await fw(page, (f) => f.challengeStatus()))!.passed;
export const progress = async (page: Page): Promise<string> => (await fw(page, (f) => f.challengeStatus()))!.progress;
export const sceneNow = (page: Page): Promise<string | null> => page.evaluate(() => (window as unknown as Win).__fieldwork.scene());
export const toast = (page: Page, text: string | RegExp): Promise<void> => expect(page.locator('.toast', { hasText: text }).first()).toBeVisible();
export const frames = (page: Page): Promise<unknown> => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
export const settled = (page: Page): Promise<unknown> => page.waitForFunction(() => (window as unknown as Win).__fieldwork.settled());
export const run = <T>(page: Page): Promise<T> => page.evaluate(async () => ((await (window as unknown as Win).__fieldwork.capture()) as { run: unknown }).run) as Promise<T>;

export async function enter(page: Page, scene: Scene | StringScene, options: { newUser?: boolean } = {}): Promise<string[]> {
  const problems = watchConsole(page);
  await open(page, `#/${(SCENES as readonly string[]).includes(scene) ? 'tensors' : 'strings'}/${scene}`, options);
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('low'));
  await fw(page, (f) => (f.clock.paused.value = true));
  await settled(page);
  return problems;
}

// ------------------------------------------------------------------ headless copies of what the app shows
export async function stressSim(page: Page): Promise<StressSim> {
  const s = new StressSim(STRESS_REGION);
  expect(s.deserialize(await setup<StressSetup>(page))).toEqual({ ok: true });
  return s;
}
export async function bodySim(page: Page): Promise<BodySim> {
  const s = new BodySim(BODY_REGION);
  expect(s.deserialize(await setup(page))).toEqual({ ok: true });
  // at the same moment of its motion as the app
  expect(s.resume(await run(page))).toBe(true);
  return s;
}
export async function surfaceSim(page: Page): Promise<SurfaceSim> {
  const s = new SurfaceSim(SURFACE_REGION);
  expect(s.deserialize(await setup(page))).toEqual({ ok: true });
  return s;
}

// ------------------------------------------------------------------ world and screen
export interface Px {
  x: number;
  y: number;
}
export interface Camera {
  position: Vec3;
  target: Vec3;
  width: number;
  height: number;
  /** World point to window pixels. */
  px(world: Vec3): Px;
  /** Where the ray through a pixel meets the plane through `through` that faces the camera. */
  onFacing(p: Px, through: Vec3): Vec3;
}

export async function camera(page: Page): Promise<Camera> {
  const pose = await page.evaluate(async () => ((await (window as unknown as Win).__fieldwork.capture()) as { camera: { position: Vec3; target: Vec3 } }).camera);
  const { width, height } = page.viewportSize()!;
  const { position, target } = pose;
  const aside = ASIDE[(await sceneNow(page))!]! * width;
  const f = normalize(sub(target, position));
  const r = normalize(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const tan = Math.tan((21 * Math.PI) / 180); // the scenes look with a field of 42° over the height
  const px = (w: Vec3): Px => {
    const d = sub(w, position);
    const z = dot(d, f) * tan;
    return { x: aside + ((1 + (dot(d, r) / z) * (height / width)) * width) / 2, y: ((1 - dot(d, u) / z) * height) / 2 };
  };
  const onFacing = (p: Px, through: Vec3): Vec3 => {
    const d = addScaled(addScaled(f, r, ((2 * (p.x - aside)) / width - 1) * tan * (width / height)), u, (1 - (2 * p.y) / height) * tan);
    const n = sub(position, target);
    return addScaled(position, d, dot(n, sub(through, position)) / dot(n, d));
  };
  return { ...pose, width, height, px, onFacing };
}

export const cursor = (page: Page): Promise<string> => page.evaluate(() => document.getElementById('gl')!.style.cursor);

/** Move there; the place has to be free of panels and the cursor has to say that something is under it. */
export async function hover(page: Page, at: Px, want: 'grab' | 'pointer' | 'crosshair' = 'grab'): Promise<void> {
  expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id, at), `the view is free at ${at.x.toFixed(0)}, ${at.y.toFixed(0)}`).toBe('gl');
  await page.mouse.move(at.x + 30, at.y + 30);
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await expect.poll(() => cursor(page), { message: `cursor at ${at.x.toFixed(0)}, ${at.y.toFixed(0)}` }).toBe(want);
}

/** A drag with the real mouse, with a frame before the release so that the scene has followed. */
export async function drag(page: Page, from: Px, to: Px, { shift = false, steps = 12 } = {}): Promise<void> {
  await page.mouse.move(from.x, from.y);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await frames(page);
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}

export async function undo(page: Page, want: unknown): Promise<void> {
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => setup(page)).toEqual(want);
}
export async function redo(page: Page, want: unknown): Promise<void> {
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => setup(page)).toEqual(want);
}
