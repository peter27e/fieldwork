import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { U } from './errorModel';
import { MAX_STEPS, TRIG, crossingBound, follow, skyBound, undecidable, type Path } from './lightModel';
import {
  DISK_INNER, DISK_OUTER, EYE_RADII, SHADOW, TRIG_ANGLES, lightRays, type LightRayCase, type LightRayResult,
} from '../../src/gpu/relativityCases';
import { traceSight } from '../../src/physics/relativity/photon';
import { cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';

/**
 * `src/gpu/lightPath.ts` (float32) against `traceSight` (float64, adaptive). The two errors are judged apart with a float64 copy of the
 * shader's algorithm (lightModel.ts): copy − traceSight is the method's (RK4, the step rule, the cubic between steps), shader − copy is
 * rounding. Each is held to its first-order bound for that very path, derived in lightModel.ts.
 */

const rays = lightRays();
const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));
/** Bounds above this say nothing (and the first-order estimate no longer holds); such results are counted, not judged. */
const VACUOUS = 0.3;

interface Judged {
  ray: LightRayCase;
  path: Path;
  /** With as many steps as it takes. */
  full: Path;
  exact: ReturnType<typeof traceSight>;
  gpu: LightRayResult;
  straight: LightRayResult;
  /** False where float32 cannot decide whether the light comes from the sky. */
  decided: boolean;
}

let run: HarnessRun;
let judged: Judged[];
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page, 'light');
  await page.close();
  judged = rays.map((rounded, k) => {
    // Rounded to float32 a unit vector is off by 1u in length. That is rounding of the input: the reference gets exact unit vectors. (Inside the horizon it matters:
    // 1/b² = w² + u² − 2u³ and E²/h² agree only for unit vectors, and there the first is a small difference of large numbers.)
    const ray = { ...rounded, n: normalize(rounded.n), out: normalize(rounded.out) };
    const path = follow(ray);
    const b2 = (ray.r * path.vt) ** 2 / path.E ** 2;
    return {
      ray,
      path,
      full: path.end === 'steps' ? follow(ray, 1, 1, 4000) : path,
      exact: traceSight(scale(ray.out, ray.r), ray.n, ray.normal, 1e-11),
      gpu: run.result.light.bent[k]!,
      straight: run.result.light.straight[k]!,
      // E ≤ 0, and every wide direction for an eye below r = 3, is 'hole' whichever way the comparison falls
      decided: path.E <= 0 || Math.abs(b2 / 27 - 1) > undecidable(path),
    };
  });
});

const label = (j: Judged): string =>
  `r = ${j.ray.r.toFixed(2)}, ${j.ray.kind}${j.ray.off ? ` ${j.ray.off}` : ''}, n·out = ${dot(j.ray.n, j.ray.out).toFixed(6)}`;

/** The worst of a list, and how many are over their bound. */
function report(what: string, rows: { error: number; bound: number; at: Judged }[]): string[] {
  const bad = rows.filter((x) => !(x.error <= x.bound)).sort((a, b) => b.error / b.bound - a.error / a.bound);
  return bad.slice(0, 5).map((x) => `${what}: ${x.error.toExponential(5)} > ${x.bound.toExponential(5)} at ${label(x.at)} (${bad.length} of ${rows.length})`);
}

test('sin, cos and atan2 of the device are as exact as the bounds assume, beyond [−π, π] too', () => {
  const { cos, sin, atan } = run.result.light.trig;
  let worst = 0;
  TRIG_ANGLES.forEach((x, k) => {
    const c = cos[k]!;
    const s = sin[k]!;
    worst = Math.max(worst, Math.abs(c - Math.cos(x)), Math.abs(s - Math.sin(x)), Math.abs(atan[k]! - Math.atan2(s, c)));
  });
  console.log(`trig: ${(worst / U).toFixed(2)} u`);
  expect(worst).toBeLessThan(TRIG);
});

test('the copy has the order of the method: halving the steps divides its error by 16', () => {
  // Rays well away from the shadow's edge; the ratio of the errors of RK4 and of the Hermite cubic is 2⁴ for small steps.
  const ratios: number[] = [];
  for (const j of judged) {
    if (j.ray.kind !== 'sphere' || j.path.end !== 'sky' || j.exact.fate !== 'sky') continue;
    const b2 = (j.ray.r * j.path.vt) ** 2 / j.path.E ** 2;
    if (Math.abs(b2 / 27 - 1) < 0.1) continue;
    // the shader's own step and half of it: at a quarter the errors (some 1e-9 rad) reach the floor of the comparison
    const coarse = angle(j.path.sky, j.exact.sky!);
    const fine = angle(follow(j.ray, 1, 2).sky, j.exact.sky!);
    if (fine > 1e-9) ratios.push(coarse / fine);
  }
  ratios.sort((a, b) => a - b);
  const median = ratios[ratios.length >> 1]!;
  console.log(`order: median ratio ${median.toFixed(1)} over ${ratios.length} rays`);
  // between fourth order (16) with a factor 2 of slack for the terms of the next order, which change sign from ray to ray
  expect(median).toBeGreaterThan(8);
  expect(median).toBeLessThan(32);
});

test('seen, E and L agree', () => {
  let left = 0;
  const wrong: string[] = [];
  for (const j of judged) {
    const { ray, path, exact, gpu } = j;
    // V = √(2/r) to 11u, n·out to 3u, their product and the sum one each; L = (n × out)·r: two products and a difference, then r
    expect(Math.abs(gpu.E - exact.E), label(j)).toBeLessThanOrEqual(U * (14 * path.V + Math.abs(exact.E) + 2));
    // exact.L = −x × n with |x| = r·|out|, and |out| is 1 to u
    expect(norm(sub(gpu.L, exact.L)), label(j)).toBeLessThanOrEqual(8 * U * ray.r);
    if (!j.decided) {
      left++;
      continue;
    }
    if (gpu.seen !== (exact.fate === 'sky' ? 1 : 0)) wrong.push(`${label(j)}: shader ${gpu.seen}, traceSight ${exact.fate}`);
  }
  console.log(`seen: ${judged.length} rays, ${left} undecidable in float32`);
  expect(wrong).toEqual([]);
});

test('every ray that is seen reaches the sky within the shader’s steps', () => {
  const short = judged.filter((j) => j.decided && j.path.seen === 1 && j.path.end !== 'sky');
  const worst = short.map((j) => `${label(j)}: needs ${j.full.steps.length} of ${MAX_STEPS} steps, sky off by ${angle(j.gpu.sky, j.exact.sky!).toFixed(3)} rad`);
  console.log(`ran out of steps: ${short.length}\n${worst.slice(0, 40).join('\n')}`);
  expect(short.length).toBe(0);
});

test('the direction on the sky agrees: method and rounding, each within its bound', () => {
  const method: { error: number; bound: number; at: Judged }[] = [];
  const rounding: typeof method = [];
  const groups = new Map<string, { method: number; rounding: number; total: number; n: number; vacuous: number }>();
  for (const j of judged) {
    if (!j.decided || j.path.end !== 'sky' || j.exact.fate !== 'sky' || j.path.seen !== 1) continue;
    const key = `r = ${j.ray.r.toFixed(2)} ${j.ray.kind}`;
    const g = groups.get(key) ?? { method: 0, rounding: 0, total: 0, n: 0, vacuous: 0 };
    groups.set(key, g);
    const b = skyBound(j.path);
    if (b.method + b.rounding > VACUOUS) {
      g.vacuous++;
      continue;
    }
    const m = angle(j.path.sky, j.exact.sky!);
    const r = angle(j.gpu.sky, j.path.sky);
    g.n++;
    g.method = Math.max(g.method, m);
    g.rounding = Math.max(g.rounding, r);
    g.total = Math.max(g.total, angle(j.gpu.sky, j.exact.sky!));
    method.push({ error: m, bound: b.method + 1e-9, at: j }); // 1e-9: traceSight's own tolerance, amplified up to a hundredfold
    rounding.push({ error: r, bound: b.rounding, at: j });
  }
  for (const [key, g] of groups) {
    console.log(`sky ${key}: method ${g.method.toExponential(1)}, rounding ${g.rounding.toExponential(1)}, shader − exact ${g.total.toExponential(1)} rad (${g.n} rays, ${g.vacuous} with vacuous bounds)`);
  }
  expect([...report('method', method), ...report('rounding', rounding)]).toEqual([]);
  // And what it means for the picture: a pixel is 62°/900 = 1.2e-3 rad there. Away from the shadow's edge the direction is right to half of that from every place.
  for (const [key, g] of groups) if (!key.includes('edge')) expect(g.total, key).toBeLessThan(6e-4);
});

/** Crossings that rounding or the method could move across the disk's rim (or the end of the path) are not judged. */
const marginal = (u: number, slack: number): boolean => u < 1 / DISK_OUTER + slack || u > 1 / DISK_INNER - slack;

test('nothing is reported for light with E ≤ 0, which cannot have left the disk', () => {
  // Outside the horizon all light has E > 0, so a way back with E ≤ 0 never gets there: traceSight returns 'hole' without crossings.
  const wrong = judged.filter((j) => j.decided && j.exact.E <= 0 && j.gpu.count > 0);
  const radii = [...new Set(wrong.map((j) => j.ray.r.toFixed(2)))];
  console.log(`E ≤ 0: ${wrong.length} of ${judged.filter((j) => j.exact.E <= 0).length} rays call cross(), eyes at r = ${radii.join(', ')}`);
  if (wrong[0]) console.log(`first: ${label(wrong[0])}, E = ${wrong[0].exact.E.toFixed(3)}, disk radius ${wrong[0].gpu.crossings[0]!.r.toFixed(3)}`);
  expect(wrong.length).toBe(0);
});

test('the disk crossings agree, second and third images included', () => {
  const radius: { error: number; bound: number; at: Judged }[] = [];
  const place: typeof radius = [];
  const lists: string[] = [];
  const count = [0, 0, 0, 0];
  const worst = new Map<number, { method: number; rounding: number; total: number }>();
  let skipped = 0;
  for (const j of judged) {
    // E ≤ 0 is the business of the test above; a path that runs out of steps that of the one before, here its first crossings are still judged
    if (!j.decided || j.exact.E <= 0) continue;
    const exact = j.exact.crossings.map((p) => ({ u: 1 / norm(p), position: p })).filter((c) => c.u > 1 / DISK_OUTER);
    const bounds = j.path.crossings.slice(0, 4).map((c) => crossingBound(j.path, c));
    for (let k = 0; k < Math.min(4, j.path.crossings.length, exact.length, j.gpu.crossings.length); k++) {
      const c = j.path.crossings[k]!;
      const g = j.gpu.crossings[k]!;
      const e = exact[k]!;
      const b = bounds[k]!;
      const total = b.u.method + b.u.rounding;
      if (total / c.u > VACUOUS || marginal(e.u, total)) {
        skipped++;
        break;
      }
      count[k]!++;
      const method = Math.abs(c.u - e.u);
      // r = 1/u: the division and the product with the direction add 5u and 2u
      const rounding = Math.abs(1 / g.r - c.u);
      radius.push({ error: method, bound: b.u.method + 1e-9, at: j });
      radius.push({ error: rounding, bound: b.u.rounding + 7 * U * c.u, at: j });
      // position = r·direction: the radius' relative error and the direction's angle
      place.push({ error: norm(sub(g.position, e.position)) * e.u, bound: (total / e.u) * (1 + VACUOUS) + b.angle + 7 * U + 1e-9, at: j });
      const w = worst.get(j.ray.r) ?? { method: 0, rounding: 0, total: 0 };
      worst.set(j.ray.r, { method: Math.max(w.method, method / e.u), rounding: Math.max(w.rounding, rounding / e.u), total: Math.max(w.total, Math.abs(g.r * e.u - 1)) });
    }
    // as many crossings on both sides, unless one of them is marginal or the steps ran out
    const n = Math.min(4, exact.length);
    const rim = exact.slice(0, 4).some((c, k) => marginal(c.u, bounds[k] ? bounds[k]!.u.method + bounds[k]!.u.rounding : 1e-4))
      || bounds.some((b, k) => marginal(j.path.crossings[k]!.u, b.u.method + b.u.rounding));
    if (j.gpu.count !== n && !rim && !(j.path.end === 'steps' && j.gpu.count < n)) {
      lists.push(`${label(j)}: shader ${j.gpu.count} crossings, traceSight ${n} at r = [${exact.map((x) => (1 / x.u).toFixed(3))}]`);
    }
  }
  for (const r of EYE_RADII) {
    const w = worst.get(Math.fround(r));
    if (w) console.log(`disk r = ${r}: relative radius, method ${w.method.toExponential(1)}, rounding ${w.rounding.toExponential(1)}, shader − exact ${w.total.toExponential(1)}`);
  }
  console.log(`disk: ${count.join(', ')} first to fourth crossings judged, ${skipped} marginal; ${lists.length} lists differ\n${lists.slice(0, 20).join('\n')}`);
  expect(count[1], 'second images are among them').toBeGreaterThan(50);
  expect(count[2], 'third images are among them').toBeGreaterThan(5);
  expect([...report('radius', radius), ...report('position', place)]).toEqual([]);
  expect(lists.slice(0, 8)).toEqual([]);
});

test('with strength 0 the light goes straight along n + √(2/r)·out, and what is seen stays physical', () => {
  // The shader starts the orbit u″ = −u with the slope of dx/dλ = n + V·out: a straight line in space from the eye along that vector.
  const rows: { error: number; bound: number; at: Judged }[] = [];
  let worst = 0;
  for (const j of judged) {
    expect(j.straight.seen, label(j)).toBe(j.gpu.seen);
    expect(j.straight.E, label(j)).toBe(j.gpu.E);
    if (!j.decided || j.path.seen !== 1) continue;
    const straight = follow(j.ray, 0);
    expect(straight.end, `a straight line that is seen reaches the sky: ${label(j)}`).toBe('sky');
    const d: Vec3 = [0, 1, 2].map((k) => j.ray.n[k]! + straight.V * j.ray.out[k]!) as Vec3;
    const b = skyBound(straight);
    const error = angle(j.straight.sky, d);
    worst = Math.max(worst, error);
    rows.push({ error, bound: b.method + b.rounding, at: j });
  }
  console.log(`straight: ${rows.length} rays, worst ${worst.toExponential(2)} rad`);
  expect(report('straight', rows)).toEqual([]);
});

test('raises no warning, and the eyes and edges asked for are there', () => {
  expect(new Set(rays.map((r) => r.r)).size).toBe(EYE_RADII.length);
  expect(rays.filter((r) => r.kind === 'edge' && Math.abs(Math.abs(r.off!) - 1e-4) < 1e-12).length).toBeGreaterThan(50);
  expect(SHADOW).toBeCloseTo(5.196152, 6);
  expect(relevantProblems(run)).toEqual([]);
});
