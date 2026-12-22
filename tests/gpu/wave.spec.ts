import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { U } from './errorModel';

/**
 * The wave solver in float32 against the float64 solver of src/physics/quantum/ (same grid, same splitting, so the difference is rounding
 * alone), plus what must hold without a tolerance.
 *
 * Rounding of one time step, relative to ‖ψ‖ (u = 2⁻²⁴, sums over cells in the 2-norm):
 *   radix-8 stage: three levels of additions (u each), one product with √½ and one sum before it (2.5u with the constant's own error),
 *     one complex product with a twiddle factor from the table (√5·u) whose two parts are off by up to one unit in the last place (2u):
 *     ≤ 10u. Radix 4 and 2 stages have less.
 *   four transforms per step with s stages each: 40·s·u.
 *   potential: two complex products and two table entries, 2·(√5 + 2)·u; kinetic: two products and two entries, the same; the factor that
 *     makes up for √½ in float32: at most s·u/2. Together ≤ 20u.
 * So a step errs by ≤ (40s + 20)·u, and because a step is unitary (or shrinks), m steps by ≤ m·(40s + 20)·u.
 */
const stages = (n: number): number => Math.ceil(Math.log2(n) / 3);
const perStep = (n: number): number => (40 * stages(n) + 20) * U;

let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page, 'wave');
  await page.close();
});

test('agrees with the float64 solver on every grid size, walls and absorbing edge included', () => {
  const rows = run.result.wave.agreement;
  expect(rows.map((r) => r.n)).toEqual([32, 64, 128, 256, 512]);
  for (const r of rows) {
    const bound = r.steps * perStep(r.n);
    console.log(`n = ${r.n}, ${r.steps} steps: ψ off by ${r.psi.toExponential(2)}, absorbed by ${r.lost.toExponential(2)} (bound ${bound.toExponential(2)})`);
    expect(r.psi, `ψ, n = ${r.n}`).toBeLessThan(bound);
    // |ψ|² of the absorbed share: twice ψ's error, plus the running sum of up to 2·steps terms
    expect(r.lost, `absorbed, n = ${r.n}`).toBeLessThan(2 * bound + 2 * r.steps * U);
  }
});

test('the sums over the sheet agree', () => {
  for (const { n, steps, gpu, cpu } of run.result.wave.agreement) {
    // twice ψ's error, plus 64 terms added up in float32
    const e = 2 * steps * perStep(n) + 70 * U;
    const L = (n * 48) / 512;
    expect(cpu.inside, 'the window holds something').toBeGreaterThan(1e-3);
    expect(Math.abs(gpu.norm - cpu.norm)).toBeLessThan(e);
    expect(Math.abs(gpu.inside - cpu.inside)).toBeLessThan(e);
    expect(Math.abs(gpu.x - cpu.x)).toBeLessThan(e * (L / 2));
    expect(Math.abs(gpu.y - cpu.y)).toBeLessThan(e * (L / 2));
    expect(Math.abs(gpu.potential - cpu.potential)).toBeLessThan(e * 29.4); // max |V|
    expect(Math.abs(gpu.lost - cpu.lost)).toBeLessThan(e);
    expect(Math.abs(gpu.lostInside - cpu.lostInside)).toBeLessThan(e);
    // an error of size e·‖ψ‖ in the largest cell alone: |ψ|²dx² there is off by at most 2·√(peak·dx²)·e
    const cell = (48 / 512) ** 2;
    expect(Math.abs(gpu.peak - cpu.peak) * cell).toBeLessThan(2 * Math.sqrt(cpu.peak * cell) * e);
    // ‖∇(ψ + δ)‖² − ‖∇ψ‖² ≤ 2·‖∇ψ‖·‖∇δ‖ + ‖∇δ‖². δ is rounding noise, spread evenly over all k: its mean k² is π²/(3dx²) per axis
    const noise = (e / 2) ** 2 * ((2 * Math.PI ** 2) / (3 * cell));
    expect(Math.abs(gpu.kinetic! - cpu.kinetic!)).toBeLessThan(Math.sqrt(2 * cpu.kinetic! * noise) + noise / 2 + e * cpu.kinetic!);
  }
});

test('steps in one batch and one by one give the same numbers', () => {
  for (const r of run.result.wave.agreement) expect(r.batching, `n = ${r.n}`).toBe(0);
});

test('painting some rows acts, and acts like uploading everything', () => {
  expect(run.result.wave.paint.effect).toBeGreaterThan(0.01);
  expect(run.result.wave.paint.differing).toBe(0);
});

test('without absorption the wave runs back to its start', () => {
  const r = run.result.wave.reversal;
  expect(r.distance).toBeLessThan(2 * r.steps * perStep(512));
});

test('drift of norm and energy in float32', () => {
  const d = run.result.wave.drift;
  console.log(`after ${d.steps} steps: norm ${d.norm.at(-1)!.toExponential(2)}, energy ${d.energy.at(-1)!.toExponential(2)}; ${run.result.wave.msPerStep.toFixed(3)} ms per step at 512²`);
  expect(Math.abs(d.start - 1)).toBeLessThan(70 * U);
  // √½ is 1.7e-8 too small in float32, which costs between nothing and 1.03e-7 of the norm per step, depending on how the wave fills the
  // spectrum. The solver makes up for half of the largest loss, so at most half of it is left, either way: 5.2e-8 per step, which is also the limit
  // on the screen (`WaveSim.normLimit`). Everything else rounds up as often as down.
  for (const [i, x] of d.norm.entries()) expect(Math.abs(x)).toBeLessThan(((i + 1) / 4) * d.steps * 5.2e-8);
  // Strang splitting conserves H + dt²·(⟨|∇V|²⟩/12 + ⟨p·V″·p⟩/24) up to higher orders, so H itself moves by at most twice the bracket. At the
  // edge of the wall |∇V| ≤ 25/dx and |V″| ≤ 25/dx²; k² = 37 and H ≥ k²/2 − 4.4 for this packet.
  const dx = 48 / 512;
  const dt = 1 / 256;
  const swing = (2 * dt ** 2 * ((25 / dx) ** 2 / 12 + ((25 / dx ** 2) * 37) / 24)) / (37 / 2 - 4.4);
  for (const x of d.energy) expect(Math.abs(x)).toBeLessThan(swing);
});

test('frees what it allocates, without a warning', () => {
  const { before, after } = run.result.wave.leaks;
  expect(after).toEqual(before);
  expect(relevantProblems(run)).toEqual([]);
});
