import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { U } from './errorModel';
import { warpCases, type WarpCase, type WarpPoint, type WarpResult } from '../../src/gpu/relativityCases';
import { aberrate, boost, doppler, gammaOf, measuredAt, retardedTime, seenAt } from '../../src/physics/relativity/lorentz';
import { add, addScaled, dot, norm, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';

/**
 * `Warp` (src/render/warp.ts) in float32 against src/physics/relativity/lorentz.ts in float64. All tolerances are first-order rounding bounds
 * (u = 2⁻²⁴; a product or sum u, a division 5u, sqrt 9u), with the cancellations of the formulas as they are written:
 *   γ = 1/√(1 − β²): β² is off by 3u·β², so 1 − β² by (3β² + 1)·u/(1 − β²) relative, half of that after the root: eγ = (3β² + 1)·γ²·u/2 + 14u.
 *   k = γ²/(γ + 1): 2·eγ + 7u.
 */
const cases = warpCases();
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page, 'warp');
  await page.close();
});

/** What the shader should give, in float64, and the bounds on the shader's rounding. */
function expected(c: WarpCase, q: WarpPoint): { want: WarpResult; bound: { from: number; at: number; shift: number; sky: number } } {
  const { beta, seen } = c;
  const b = norm(beta);
  const g = gammaOf(beta);
  const k = (g * g) / (g + 1);
  const eg = U * (((3 * b * b + 1) * g * g) / 2 + 14);
  const ek = 2 * eg + 7 * U;
  const { p, w, n } = q;
  const speed = norm(w);
  const still = speed === 0;

  let t: number;
  let dt: number;
  let from: Vec3;
  let at: Vec3;
  if (seen) {
    t = retardedTime(p, w);
    from = addScaled(p, w, t);
    at = seenAt(from, beta);
    // a = 1 − w² to (3w² + 1)·u/a relative; p·w to 3u·|p|·|w|, which moves |p·w| + root (≥ √a·|p|) by twice that at most; then 20u of
    // products, sum, root and quotient. At rest a = 1 and p·w = 0 exactly.
    const a = 1 - speed * speed;
    dt = Math.abs(t) * (still ? 20 * U : ((3 * speed * speed + 1) * U) / a + (6 * U * speed) / Math.sqrt(a) + 20 * U);
  } else {
    // the moment of the observer: t′ = 0, linear in t
    const tau = (s: number): number => boost([s, ...addScaled(p, w, s)], beta)[0];
    t = tau(0) / (tau(0) - tau(1));
    from = addScaled(p, w, t);
    at = still ? measuredAt(p, beta) : (boost([t, ...from], beta).slice(1) as Vec3);
    const d = 1 - dot(beta, w);
    dt = (3 * U * b * norm(p) + Math.abs(t) * (3 * U * b * speed + U)) / d + 5 * U * Math.abs(t);
  }
  const dFrom = still ? 0 : speed * dt + U * (norm(p) + 2 * speed * Math.abs(t)) * Math.sqrt(3);
  // at = from + β·S, S = k·(β·from) − γ·t
  const S = k * dot(beta, from) - g * t;
  const sizes = k * b * norm(from) + g * Math.abs(t);
  const dS = k * b * (dFrom + 3 * U * norm(from)) + g * dt + ek * k * b * norm(from) + eg * g * Math.abs(t) + 2 * U * sizes;
  const dAt = dFrom + b * dS + U * Math.sqrt(3) * (norm(at) + 2 * b * Math.abs(S));

  // shift = D_observer/D_source; light from direction n travels along −n, for the source as for the observer
  let shift = 1;
  let dShift = 0;
  if (seen) {
    const m = normalize(from);
    shift = doppler(m, beta) / doppler(m, w);
    const dm = dFrom / norm(from) + 10 * U;
    const to = 1 + dot(beta, m);
    const source = 1 + dot(w, m);
    const rel =
      eg + (b * dm + 3 * U * b + U) / to + ((3 * speed * speed + 1) * U) / (2 * (1 - speed * speed)) + (speed * dm + 3 * U * speed + U) / source + 20 * U;
    // mix(1, d, 1) may be formed as 1 + (d − 1)
    dShift = shift * rel + 2 * U * Math.max(1, shift);
  }

  // the direction on the sky: seen, the inverse of aberration; measured, the contraction undone (the part along β times γ)
  let sky: Vec3;
  if (seen) sky = aberrate(n, scale(beta, -1));
  else if (b === 0) sky = normalize(n);
  else {
    const e = scale(beta, 1 / b);
    sky = normalize(add(n, scale(e, (g - 1) * dot(n, e))));
  }
  const T = k * dot(beta, n) - (seen ? g : 0);
  const v = add(n, scale(beta, T));
  const dT = k * b * 3 * U + ek * k * b + (seen ? eg * g : 0) + 2 * U * (k * b + g);
  const dv = b * dT + U * Math.sqrt(3) * (1 + 2 * b * Math.abs(T));
  const dSky = dv / norm(v) + 10 * U;

  return { want: { at, from, shift, sky }, bound: { from: dFrom, at: dAt, shift: dShift, sky: dSky } };
}

for (const seen of [true, false]) {
  test(`${seen ? 'the view the eye sees' : 'the measured view'} agrees, at rest and moving, β from 0 to 0.999`, () => {
    const failures: string[] = [];
    const worst = new Map<string, number[]>();
    cases.forEach((c, i) => {
      if (c.seen !== seen) return;
      c.points.forEach((q, j) => {
        const got = run.result.warp[i]![j]!;
        const { want, bound } = expected(c, q);
        const still = norm(q.w) === 0;
        const errors: [string, number, number, number][] = [
          // name, error, bound, scale for the table
          ['from', norm(sub(got.from, want.from)), bound.from, norm(want.from)],
          ['at', norm(sub(got.at, want.at)), bound.at, norm(want.at)],
          ['shift', Math.abs(got.shift - want.shift), bound.shift, want.shift],
          ['sky', norm(sub(got.sky, want.sky)), bound.sky, 1],
        ];
        const key = `β = ${norm(c.beta).toPrecision(3)} ${still ? 'at rest' : 'moving'}`;
        const row = worst.get(key) ?? [0, 0, 0, 0];
        errors.forEach(([name, error, limit, size], m) => {
          row[m] = Math.max(row[m]!, error / size);
          // 1e-12: float64 on the other side
          if (!(error <= limit + 1e-12 * size)) failures.push(`${name} ${key}: ${error.toExponential(2)} > ${limit.toExponential(2)}, p = ${q.p}, w = ${q.w}`);
        });
        worst.set(key, row);
      });
    });
    for (const [key, row] of worst) console.log(`warp ${seen ? 'seen' : 'measured'} ${key}: relative from, at, shift, sky ${row.map((x) => x.toExponential(1)).join(' ')}`);
    expect(failures.slice(0, 8), `${failures.length} over their bounds`).toEqual([]);
  });
}

test('at β = 0 nothing is moved, turned or shifted', () => {
  cases.forEach((c, i) => {
    if (norm(c.beta) !== 0) return;
    c.points.forEach((q, j) => {
      const got = run.result.warp[i]![j]!;
      if (norm(q.w) === 0) expect(got.at).toEqual(q.p);
      if (norm(q.w) === 0) expect(Math.abs(got.shift - 1)).toBeLessThanOrEqual(10 * U);
      expect(norm(sub(got.sky, normalize(q.n)))).toBeLessThanOrEqual(10 * U);
    });
  });
});

test('raises no warning', () => {
  expect(relevantProblems(run)).toEqual([]);
});
