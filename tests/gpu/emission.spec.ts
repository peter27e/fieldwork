import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { BOUNDS, EMISSION_CASE as E } from '../../src/gpu/checkCases';
import { birthPhase, gunOfSlot } from '../../src/gpu/emission';
import { U } from './errorModel';

/**
 * Emission in empty space (no fields): every particle moves on a straight line from its gun at constant u,
 * so each alive slot's state is predictable from the schedule in emission.ts without a CPU Boris run.
 *
 *  - Slot i belongs to gun i mod G and is born at phase φ = (k + ½)/n_g · L (+ cycles of length L = maxAge)
 *    in the step [t₀, t₀ + dt) containing it, t₀ a multiple of dt. The step in which it is born already kicks
 *    and drifts, so after N total steps with end time T = N·dt:  age = T − t₀ (exactly representable: all
 *    ages are multiples of dt = 0.25), and x = x_gun + age·u/γ.
 *  - u = γ·β·c along a direction inside the cone of half-angle `spread` about the gun's axis.
 */
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

const em = () => run.result.emission;
const G = E.guns.length;
const SLOTS = E.side * E.side;
const T = E.chunksA.reduce((a, b) => a + b, 0) * E.dt;
const L = E.maxAge;

/** Start (multiple of dt) of the step in which slot i was most recently born by time T, or null. */
function lastBirthStep(slot: number): number | null {
  const phi = birthPhase(slot, SLOTS, G, L);
  let best: number | null = null;
  for (let k = 0; phi + k * L < T; k++) best = Math.floor((phi + k * L) / E.dt) * E.dt;
  return best;
}

const norm = (v: number[]): number => Math.hypot(v[0]!, v[1]!, v[2]!);
const unitDir = (v: number[]): number[] => v.map((x) => x / norm(v));

test('harness raised no console errors or warnings', () => {
  expect(relevantProblems(run)).toEqual([]);
});

test('simulation clock equals the sum of the steps', () => {
  expect(em().time).toBe(T);
});

test('the same schedule replayed after reset gives bit-identical swarms (deterministic hash)', () => {
  expect(em().aRepeat).toEqual(em().a);
});

test('alive slots, ages, charge-to-mass ratios follow the emission schedule', () => {
  const d = em().a;
  let alive = 0;
  for (let i = 0; i < SLOTS; i++) {
    const gun = E.guns[gunOfSlot(i, G)]!;
    const born = lastBirthStep(i);
    if (born === null) {
      expect(d.alive[i], `slot ${i} not yet born`).toBe(false);
      continue;
    }
    expect(d.qm[i] === 0 || Math.abs(d.qm[i]! - gun.q / gun.m) <= 2 * U * Math.abs(gun.q / gun.m), `q/m slot ${i}`).toBe(true);
    if (d.alive[i]) {
      alive++;
      // age is a sum of multiples of 0.25 below 2²⁴·0.25, hence exact in float32
      expect(d.age[i], `age slot ${i}`).toBe(T - born);
    } else {
      // Dead after birth: only possible by leaving the cube (age ≤ L always holds: births recur every L).
      // Necessary condition: the particle had travelled at least the distance from its gun to the nearest face.
      const v = (gun.speed * 1) ; // β·c, c = 1: speed of the particle
      const toFace = Math.min(...gun.pos.map((x) => BOUNDS - Math.abs(x)));
      expect(v * (T - born), `slot ${i} died without reaching a face`).toBeGreaterThan(toFace * Math.cos(gun.spread) - 1e-6);
    }
  }
  expect(alive).toBeGreaterThan(SLOTS / 4);
});

test('alive particles sit on a straight line from their gun with |u| = γβc inside the spread cone', () => {
  const d = em().a;
  for (let i = 0; i < SLOTS; i++) {
    if (!d.alive[i]) continue;
    const gun = E.guns[gunOfSlot(i, G)]!;
    const beta = gun.speed;
    const uMag = beta / Math.sqrt(1 - beta * beta);
    const gamma = Math.sqrt(1 + uMag * uMag);
    const u = d.u[i]!;
    // |u|: float32 chain of the direction construction (≈ 10 ops, ≤ 20u) and rounding of the stored magnitude
    expect(Math.abs(norm(u) - uMag), `|u| slot ${i}`).toBeLessThanOrEqual(30 * U * uMag);
    const axis = unitDir(gun.dir);
    const cosAng = (u[0]! * axis[0]! + u[1]! * axis[1]! + u[2]! * axis[2]!) / norm(u);
    // cone: angle ≤ spread; slack 30u on the cosine for the direction's round-off. Assumption (not guaranteed by
    // WGSL §15.7.4, which allows sin/cos an absolute error of 2⁻¹¹): the driver's sin/cos relative error is ≲ 2⁻¹⁶, which moves
    // cos θ by ≲ 2⁻¹⁶·sin²θ·cos θ ≤ 10⁻⁶ at most; |u| itself does not depend on it because the direction is normalised.
    expect(cosAng, `cone slot ${i}`).toBeGreaterThanOrEqual(Math.cos(gun.spread) - 30 * U);
    // position = gun + age·u/γ; each coordinate: age·u/γ ≤ 15·u relative rounding (division 5u, 2 products, sum), plus the
    // accumulated drift sum over n = age/dt steps, each adding ≤ u·|x| (εx of errorModel.ts): n·(u·|x| + 19u·dt·V)
    const n = d.age[i]! / E.dt;
    const V = uMag / gamma;
    const tol = n * (U * BOUNDS + 19 * U * E.dt * V) + 15 * U * V * d.age[i]!;
    for (let k = 0; k < 3; k++) {
      expect(Math.abs(d.pos[i]![k]! - (gun.pos[k]! + (d.age[i]! * u[k]!) / gamma)), `pos slot ${i} axis ${k}`).toBeLessThanOrEqual(tol);
    }
  }
});

test('gun 2 has no spread: all its particles fly exactly along its axis', () => {
  const d = em().a;
  const gun = E.guns[1]!;
  const axis = unitDir(gun.dir);
  let n = 0;
  for (let i = 0; i < SLOTS; i++) {
    if (!d.alive[i] || gunOfSlot(i, G) !== 1) continue;
    n++;
    const u = d.u[i]!;
    for (let k = 0; k < 3; k++) expect(Math.abs(u[k]! / norm(u) - axis[k]!), `slot ${i}`).toBeLessThanOrEqual(30 * U);
  }
  expect(n).toBeGreaterThan(10);
});

test('cone sampling is uniform in solid angle: mean of 1 − cos θ matches (a 4σ test)', () => {
  const d = em().a;
  const gun = E.guns[0]!;
  const axis = unitDir(gun.dir);
  const omc: number[] = [];
  for (let i = 0; i < SLOTS; i++) {
    if (!d.alive[i] || gunOfSlot(i, G) !== 0) continue;
    const u = d.u[i]!;
    omc.push(1 - (u[0]! * axis[0]! + u[1]! * axis[1]! + u[2]! * axis[2]!) / norm(u));
  }
  // Uniform in solid angle ⇔ 1 − cos θ uniform on [0, W], W = 1 − cos(spread): mean W/2, variance W²/12,
  // so the sample mean has σ = W/√(12·n). Accept ±4σ (false alarm 6·10⁻⁵ for a correct sampler).
  const W = 1 - Math.cos(gun.spread);
  const mean = omc.reduce((a, b) => a + b, 0) / omc.length;
  expect(omc.length).toBeGreaterThan(100);
  expect(Math.abs(mean - W / 2)).toBeLessThanOrEqual((4 * W) / Math.sqrt(12 * omc.length));
  expect(Math.max(...omc)).toBeLessThanOrEqual(W + 30 * U);
});

test('splitting the 300 steps differently changes nothing beyond round-off', () => {
  // Chunking changes only how many substeps one draw call does; the arithmetic per step is identical, and the
  // births land in the same steps (t₀ = multiples of 0.25 are exact in float32). Allowed difference: the
  // accumulated drift round-off bound of errorModel.ts (εx per step) over the ≤ L/dt steps of a particle's life.
  const a = em().a;
  const b = em().b;
  const nMax = L / E.dt;
  const tolX = nMax * (U * BOUNDS + 19 * U * E.dt * 1) * 2; // factor 2: both runs err
  for (let i = 0; i < SLOTS; i++) {
    expect(b.alive[i], `alive ${i}`).toBe(a.alive[i]);
    if (!a.alive[i]) continue;
    expect(b.age[i], `age ${i}`).toBe(a.age[i]);
    for (let k = 0; k < 3; k++) {
      expect(Math.abs(b.pos[i]![k]! - a.pos[i]![k]!), `pos ${i}`).toBeLessThanOrEqual(tolX);
      expect(Math.abs(b.u[i]![k]! - a.u[i]![k]!), `u ${i}`).toBeLessThanOrEqual(30 * U * 2);
    }
  }
});
