import { test, expect } from '@playwright/test';
import { watchConsole, open, waitState, fw, enterVectors } from './helpers';

test('no console errors on home, Vectors and back', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await page.waitForTimeout(1500);
  await enterVectors(page);
  await page.waitForTimeout(2000);
  for (const id of ['gauss', 'wires', 'cyclotron', 'exb', 'trap', 'quadrupole', 'empty', 'dipole']) {
    await fw(page, new Function('f', `f.preset(${JSON.stringify(id)})`) as never);
    await page.waitForTimeout(600);
  }
  await fw(page, (f) => f.home());
  await waitState(page, 'home');
  await page.waitForTimeout(500);
  expect(problems).toEqual([]);
});

test('no GPU leak over 20 mode switches', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  await open(page);
  // A fixed preset: under 'auto' the render scale keeps adapting to the frame rate,
  // and every resize frees the app-level bloom pipelines' targets until they next render, so the
  // texture count would depend on timing rather than on leaks. The warm-up cycle below then
  // allocates every app-level target once; from there on any growth is a leak.
  await fw(page, (f) => f.quality('high'));
  await page.waitForTimeout(1000);
  const cycle = async (): Promise<void> => {
    await enterVectors(page);
    await page.waitForTimeout(400);
    await fw(page, (f) => f.home());
    await waitState(page, 'home');
    await page.waitForTimeout(200);
  };
  await cycle();
  const base = await fw(page, (f) => f.memory());
  for (let i = 0; i < 20; i++) await cycle();
  const after = await fw(page, (f) => f.memory());
  console.log('GPU memory after 1 cycle', base, 'after 21 cycles', after);
  // Every mode-owned geometry, texture, shader program and buffer must be freed on leaving the mode.
  expect(after.geometries).toBe(base.geometries);
  expect(after.textures).toBe(base.textures);
  expect(after.programs).toBe(base.programs);
  expect(after.buffers).toBe(base.buffers);
  expect(problems).toEqual([]);
});

test('share link round-trips the scene', async ({ page }) => {
  await open(page);
  await enterVectors(page);
  await fw(page, (f) => f.preset('gauss'));
  const before = await fw(page, (f) => JSON.stringify(f.serialize()));
  await page.keyboard.press('Escape');
  // the router's own encoder, loaded through the dev server
  const url = (await page.evaluate(`(async () => {
    const st = window.__fieldwork.serialize();
    const { encodeState } = await import('/src/app/router.ts');
    return '/#/vectors/sandbox?s=' + (await encodeState(st));
  })()`)) as string;
  await page.goto('about:blank');
  await open(page, url.slice(1));
  await waitState(page, 'mode');
  const after = await fw(page, (f) => JSON.stringify(f.serialize()));
  expect(JSON.parse(after)).toEqual(JSON.parse(before));
});
