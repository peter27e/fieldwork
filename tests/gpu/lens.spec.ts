import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { U } from './errorModel';
import { lensCases, type LensCase, type LensRay } from '../../src/gpu/relativityCases';
import { bend, shiftAt, type Mass } from '../../src/physics/relativity/weakField';
import { dot, norm, normalize, sub, type Vec3 } from '../../src/physics/core/vec3';

/**
 * `lensBend` and `lensShift` (src/gpu/weakLens.ts) in float32 against `bend` and `shiftAt` in float64. All inputs are exact float32 numbers, so the
 * tolerance is the first-order rounding bound of the formulas as the shader writes them (u = 2⁻²⁴; +, −, × u; a division 5u; sqrt 9u; see errorModel.ts).
 *
 * The line of sight n is unit only to float32: |n|² = 1 + δ with |δ| ≤ 4u. The float64 side takes n̂ = n/|n|. The shader's n·q is then |n| times that of n̂ and its
 * n × (q × n) is |n|² times the part across: relative errors of 2u and 4u, not absolute ones. For one mass at q (s = n·q, b = distance from the line):
 *   s       three products, two sums: 3u·|q|, and 2u·|s| from |n|                       es
 *   across  q × n: each component 2u of its two products, together ≤ 3u·|q|; the second cross product keeps that and adds 3u·b; |n| 4u·b      ea = 3u·|q| + 7u·b
 *   b²      2b·ea + ea² + 3u·b²                                                          eb2
 *   d       √(s² + b²): (2|s|·es + es² + u·s² + eb2 + u·d²)/(2d) + 9u·d                  ed
 *   term    across·f·w: f·w·ea + |term|·(rel f + 2u)
 * and each addition to the sum rounds by u of at most the sum of the magnitudes of the terms.
 * bend, mass ahead (s ≥ 0): f = (s/d + 1)/b²:   rel f = (es/d + (s/d)(ed/d + 5u))/(1 + s/d) + u + eb2/b² + 5u
 * bend, mass behind:        f = 1/(d(d − s)):   rel f = ed/d + (ed + es)/(d − s) + 7u                    (d − s is a sum of two positive numbers)
 * shift: d_D = √(e² + b²), e = s − D to es + u|e|:  edD = (2|e|·ee + ee² + u·e² + eb2 + u·d_D²)/(2d_D) + 9u·d_D
 *        rest = d − D·s/d:                          er = ed + D·es/d + (D|s|/d)(u + 5u + ed/d) + u·|rest|
 *        rest > 0:  f = D²/(d²(d_D + rest)):        rel f = 2ed/d + (edD + er)/(d_D + rest) + 9u
 *        else:      f = (d_D − rest)/b²:            rel f = (edD + er)/(d_D − rest) + u + eb2/b² + 5u
 * most: Σ 2w/b, each term with the relative error eb2/(2b²) of b, 9u of the root, 5u of the division and 2u.
 * Where the rounding can change the sign that chooses the form (|s| ≤ es, |rest| ≤ er), the two forms are equal in exact arithmetic and the larger bound counts.
 */
const cases = lensCases();
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  // the harness's type does not name this part
  run = await loadHarness(page, 'lens');
  await page.close();
});

function bounds(c: LensCase, { n, D }: LensRay): { bend: number; shift: number } {
  const nu = normalize(n);
  let eBend = 0;
  let eShift = 0;
  let sumBend = 0;
  let sumShift = 0;
  for (const { at: q, w } of c.masses) {
    const s = dot(q, nu);
    const b = norm(sub(q, [nu[0] * s, nu[1] * s, nu[2] * s] as Vec3));
    // exactly on the line (the cases on an axis): both sides give 0
    if (b < 1e-9) continue;
    const far = norm(q);
    const b2 = b * b;
    const d = Math.hypot(s, b);
    const es = 3 * U * far + 2 * U * Math.abs(s);
    const ea = 3 * U * far + 7 * U * b;
    const eb2 = 2 * b * ea + ea * ea + 3 * U * b2;
    const ed = (2 * Math.abs(s) * es + es * es + U * s * s + eb2 + U * d * d) / (2 * d) + 9 * U * d;
    const term = (f: number, rel: number): [number, number] => [f * w * ea + f * b * w * (rel + 2 * U), f * b * w];

    const ahead = (es / d + (Math.abs(s) / d) * (ed / d + 5 * U)) / (1 + s / d) + 6 * U + eb2 / b2;
    const behind = ed / d + (ed + es) / (d - s) + 7 * U;
    const relBend = Math.abs(s) <= es ? Math.max(ahead, behind) : s < 0 ? behind : ahead;
    // the two forms of f are one number; written without the cancelling difference
    const [be, bt] = term(s < 0 ? 1 / (d * (d - s)) : (1 + s / d) / b2, relBend);
    eBend += be;
    sumBend += bt;

    const e = s - D;
    const dD = Math.hypot(e, b);
    const ee = es + U * Math.abs(e);
    const edD = (2 * Math.abs(e) * ee + ee * ee + U * e * e + eb2 + U * dD * dD) / (2 * dD) + 9 * U * dD;
    const rest = d - (D * s) / d;
    const er = ed + (D * es) / d + ((D * Math.abs(s)) / d) * (6 * U + ed / d) + U * Math.abs(rest);
    const positive = 2 * (ed / d) + (edD + er) / (dD + rest) + 9 * U;
    const negative = (edD + er) / (dD - rest) + 6 * U + eb2 / b2;
    const relShift = Math.abs(rest) <= er ? Math.max(positive, negative) : rest > 0 ? positive : negative;
    const [se, st] = term(rest > 0 ? (D * D) / (d * d * (dD + rest)) : (dD - rest) / b2, relShift);
    eShift += se;
    sumShift += st;
  }
  const adds = c.masses.length * U;
  return { bend: eBend + adds * sumBend, shift: eShift + adds * sumShift };
}

for (const what of ['bend', 'shift'] as const) {
  test(`lens${what === 'bend' ? 'Bend' : 'Shift'} agrees with float64 for one to eight masses`, () => {
    const failures: string[] = [];
    let used = 0;
    let relative = 0;
    let total = 0;
    cases.forEach((c, i) => {
      const masses: Mass[] = c.masses.map(({ at, w }) => ({ x: at, v: [0, 0, 0], m: w / 2, radius: 0 }));
      c.rays.forEach((ray, j) => {
        const nu = normalize(ray.n);
        const want = what === 'bend' ? bend([0, 0, 0], nu, masses, 1) : shiftAt([0, 0, 0], nu, ray.D, masses, 1);
        const error = norm(sub(run.result.lens[i]![j]![what], want));
        const limit = bounds(c, ray)[what];
        // 1e-12: float64 on the other side
        if (!(error <= limit + 1e-12 * norm(want))) failures.push(`case ${i} (${c.masses.length} masses) ray ${j}: ${error.toExponential(2)} > ${limit.toExponential(2)}, n = ${ray.n}, D = ${ray.D}`);
        if (limit > 0) used = Math.max(used, error / limit);
        if (norm(want) > 0) relative = Math.max(relative, error / norm(want));
        total++;
      });
    });
    console.log(`lens ${what}: ${total} lines of sight, largest error ${used.toFixed(2)} of its bound, ${relative.toExponential(1)} relative`);
    expect(failures.slice(0, 8), `${failures.length} over their bounds`).toEqual([]);
  });
}

test('the reach of the bending agrees, and no light is shifted further', () => {
  let nearest = 0;
  cases.slice(0, -1).forEach((c, i) => c.rays.forEach(({ n, D }, j) => {
    const nu = normalize(n);
    const got = run.result.lens[i]![j]!;
    let want = 0;
    let limit = 0;
    for (const { at: q, w } of c.masses) {
      const s = dot(q, nu);
      const b = norm(sub(q, [nu[0] * s, nu[1] * s, nu[2] * s] as Vec3));
      const ea = 3 * U * norm(q) + 7 * U * b;
      want += (2 * w) / b;
      limit += ((2 * w) / b) * ((2 * b * ea + ea * ea) / (2 * b * b) + 18 * U);
    }
    expect(Math.abs(got.most - want), `case ${i} ray ${j}`).toBeLessThanOrEqual(limit + c.masses.length * U * want);
    // the mass's light-bending never exceeds the reach that lets the sky of the masses skip bodies (massesSky.ts)
    const shift = norm(shiftAt([0, 0, 0], nu, D, c.masses.map(({ at, w }) => ({ x: at, v: [0, 0, 0] as Vec3, m: w / 2, radius: 0 })), 1));
    expect(shift).toBeLessThanOrEqual(D * want * (1 + 1e-12));
    if (D > 0) nearest = Math.max(nearest, shift / (D * want));
  }));
  console.log(`reach: the largest shift is ${nearest.toFixed(2)} of it`);
  expect(nearest).toBeGreaterThan(0.5);
});

test('a mass exactly on the line, or without mass, adds nothing', () => {
  const last = run.result.lens[cases.length - 1]!;
  for (const r of last) expect([...r.bend, ...r.shift].map(Math.abs)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(cases[0]!.masses.length).toBe(1);
});

test('raises no warning', () => {
  expect(relevantProblems(run)).toEqual([]);
});
