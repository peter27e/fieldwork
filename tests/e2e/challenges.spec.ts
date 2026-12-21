import { test, expect } from '@playwright/test';
import { open, fw, enterVectors, watchConsole } from './helpers';
import { PARTICLES } from '../../src/physics/vectors/units';

/**
 * Each challenge must be solvable, and judged by the running simulation. We build a
 * known solution from the physics, load it, run the clock fast and wait for the pass.
 */
async function solve(page: import('@playwright/test').Page, id: string, edit: string, timeout = 60_000): Promise<string> {
  await fw(page, new Function('f', `f.challenge(${JSON.stringify(id)})`) as never);
  await page.evaluate(`(() => {
    const f = window.__fieldwork;
    const s = f.serialize();
    (${edit})(s);
    f.deserialize(s);
    f.clock.speedIndex.value = 8; // 16×
    f.clock.paused.value = false;
  })()`);
  await page.waitForFunction(
    (cid) => (window as unknown as { __fieldwork: { challengeStatus(): { passed: string[] } } }).__fieldwork.challengeStatus()?.passed.includes(cid),
    id,
    { timeout },
  );
  return (await fw(page, (f) => f.challengeStatus()?.progress)) ?? '';
}

test.describe('challenges are solvable', () => {
  test.beforeEach(async ({ page }) => {
    await open(page);
    await page.evaluate(() => localStorage.removeItem('fieldwork.vectors.passed'));
    await enterVectors(page);
  });

  test('gate: uniform B along −y bends the electron through the ring', async ({ page }) => {
    const e = PARTICLES.electron;
    // r = γ·m·v/(|q|·B) = 12 cm for β = 0.02 (start (−8,0,−6) → gate (4,0,6), see presets.ts)
    const beta = 0.02;
    const g = 1 / Math.sqrt(1 - beta * beta);
    const B = (g * e.m * beta) / (Math.abs(e.q) * 12);
    const progress = await solve(page, 'gate', `(s) => s.objects.push({ kind: 'uniformB', id: 'b', pos: [0, -6, 0], dir: [0, -1, 0], magnitude: ${B} })`);
    expect(progress).toContain('Through the gate');
  });

  test('null: an equal charge mirrored through the target cancels the field', async ({ page }) => {
    // fixed +2 nC at (−3,0,0), target (2,0,2): put +2 nC at the mirror point 2·t − p = (7,0,4)
    await solve(page, 'null', `(s) => s.objects.push({ kind: 'charge', id: 'q', pos: [7, 0, 4], q: 2, radius: 0.25 })`);
  });

  test('zero-flux: adding −3 nC inside cancels the enclosed charge', async ({ page }) => {
    await solve(page, 'zero-flux', `(s) => s.objects.push({ kind: 'charge', id: 'q', pos: [0, 0, -1], q: -3, radius: 0.25 })`);
  });

  test('ampere: an opposite current inside the loop cancels the circulation', async ({ page }) => {
    await solve(page, 'ampere', `(s) => s.objects.push({ kind: 'wire', id: 'w', point: [1.5, 0, -0.5], dir: [0, 1, 0], current: -1, radius: 0.12 })`);
  });

  test('cyclotron: B = 2π·γ·m/(|q|·T) gives a 20 ns period', async ({ page }) => {
    const e = PARTICLES.electron;
    const T = 20e-9 / (0.01 / 299792458); // natural time units (1 cm / c)
    const beta = 0.02;
    const g = 1 / Math.sqrt(1 - beta * beta);
    const B = (2 * Math.PI * g * e.m) / (Math.abs(e.q) * T);
    const progress = await solve(page, 'cyclotron', `(s) => { const b = s.objects.find((o) => o.kind === 'uniformB'); b.magnitude = ${B}; }`);
    expect(progress).toMatch(/Measured period 2\d\.\d+|Measured period 19\.\d+/);
  });

  test('trap: Penning-like fields hold the electron for 500 ns', async ({ page }) => {
    test.setTimeout(150_000);
    const problems = watchConsole(page);
    await solve(
      page,
      'trap',
      `(s) => s.objects.push(
        { kind: 'uniformB', id: 'b', pos: [-9, -6, -9], dir: [0, 1, 0], magnitude: 2 },
        { kind: 'charge', id: 'q1', pos: [0, 4, 0], q: -3, radius: 0.25 },
        { kind: 'charge', id: 'q2', pos: [0, -4, 0], q: -3, radius: 0.25 })`,
      140_000,
    );
    expect(problems).toEqual([]);
  });
});
