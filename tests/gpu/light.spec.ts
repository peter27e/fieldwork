import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { U } from './errorModel';
import {
  ASIN_OF, DISK_INNER, DISK_OUTER, EYE_RADII, SHADOW, TRIG_ANGLES, lightRays, type LightRayCase, type LightRayResult,
} from '../../src/gpu/relativityCases';
import { LightTable, ROW, S_MIN, aim, meeting, read, type Aim } from '../../src/physics/relativity/lightTable';
import { traceSight } from '../../src/physics/relativity/photon';
import { addScaled, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';

/**
 * `src/gpu/lightTable.ts` in float32 against the same lookup in float64 (`aim` and `read`), with the same table. How exact the table itself is (1e-5) is the business of
 * tests/physics/relativity/lightTable.test.ts; here only rounding is judged, to first order (u = 2⁻²⁴; +, −, × u; a division 5u; a root 9u; see errorModel.ts):
 *
 *   V = √(2/r) to 11u; n·out to 6u (three products, two sums, both vectors are unit only to 1.5u)              E = 1 + V·n·out, v_r = n·out + V
 *   v_t = |n − out·(n·out)|: 9u from the vector, 12u·v_t from the root                                         and the direction `side` to 9u/v_t + 6u
 *   ψ = atan2(v_t, v_r): (|v_r|·δv_t + v_t·δv_r)/|v|² and the function itself
 *   d = |ψ_c − ψ|: δψ and the rounding of ψ_c and of the difference; for an eye far inside from X = (E − q)(E + q)·sin ψ_c/(|v|·(v_r − r·slope·v_t)), q = r·v_t/√27
 *   s = ln(d/e) − S_MIN and the column from it: 34u (division, logarithm next to 1, S_MIN) + 9u·|ln(d/e)|, which has the effect of changing d by that part of itself
 * What these do to the result is asked of the float64 lookup itself: it is read again with d, e and the meeting angle moved by their errors, up and down. The rest is direct:
 * a sum of four with the weights of the cubic (Σ|w| ≤ 1.25, each to 6u) is good to 14u of the largest, one step of RK4 over h ≤ 0.1 to 8u of |u| + h|w| + h²|u″|.
 */

/** Sin, cos, atan2 (absolute) and asin (relative) of the device. WGSL allows far more (2⁻¹¹ absolute, 4096 ULP); the first test asserts this. */
const TRIG = 8 * U;
/** Bounds above this say nothing (and the first-order estimate no longer holds); such results are counted, not judged. */
const VACUOUS = 0.3;
/** Of the table against the exact paths (contract): it also separates two rows or columns, where rounding may choose the other one. */
const TABLE = 1e-5;

const rays = lightRays();
const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));

interface Hit { u: number; bound: number; position: Vec3; place: number }
interface Judged {
  ray: LightRayCase;
  a: Aim;
  exact: ReturnType<typeof traceSight>;
  gpu: LightRayResult;
  /** False where float32 cannot decide whether the light comes from the sky. */
  decided: boolean;
  V: number;
  sky: Vec3;
  /** Of the direction on the sky (rad). */
  bound: number;
  hits: Hit[];
  /** The path ends so close to a crossing that rounding decides whether it is one. */
  grazing: boolean;
}

function judge(t: LightTable, rounded: LightRayCase, gpu: LightRayResult): Judged {
  // Rounded to float32 a unit vector is off by 1u in length: rounding of the input, counted in the bounds. The reference gets exact unit vectors.
  const ray = { ...rounded, n: normalize(rounded.n), out: normalize(rounded.out) };
  const { r, out, n, normal } = ray;
  const a = aim(t, out, n);
  const V = Math.sqrt(2 / r);
  const q = (r * a.vt) / Math.sqrt(27);
  const eE = U * (17 * V + Math.abs(a.E) + 2);
  const eVr = U * (6 + 11 * V + Math.abs(a.vr));
  const eVt = U * (9 + 12 * a.vt);
  const eq = (r / Math.sqrt(27)) * eVt + 8 * U * q;
  const v = Math.hypot(a.vr, a.vt);
  const turn = (Math.abs(a.vr) * eVt + a.vt * eVr) / (v * v) + TRIG;
  let ed = turn + 2 * U * t.edge;
  if (r < 2.5 && Math.abs(t.edge - a.psi) < 0.5) {
    const den = a.vr - r * t.slope * a.vt;
    const X = Math.sin(a.d);
    const eDen = eVr + r * Math.abs(t.slope) * (eVt + 4 * U * a.vt) + U * Math.abs(den);
    ed = (X * (((eE + eq) / Math.max(1e-300, Math.abs(a.E - q))) + (eE + eq) / Math.abs(a.E + q) + (a.vt * eVt + Math.abs(a.vr) * eVr) / (v * v) + eDen / Math.abs(den) + 24 * U)) / Math.cos(a.d) + TRIG * a.d;
  }
  const L = Math.log(a.d / a.e);
  ed += a.d * U * (34 + 9 * Math.abs(L) + 3 * Math.abs(L - S_MIN));
  // the shader keeps v_t and e at 1e-6 or more
  const ee = turn + (a.e < 2e-6 ? 1e-6 : 0);
  const eSide = (9 * U) / a.vt + 6 * U + (a.vt < 2e-6 ? 1 : 0);

  const over = dot(out, normal);
  const beside = dot(a.side, normal);
  const flat = Math.hypot(over, beside);
  const meet = meeting(out, a.side, normal);
  const eMeet = (6 * U * Math.abs(beside) + (Math.min(1, eSide) + 4 * U) * Math.abs(over)) / (flat * flat) + TRIG;
  const here = read(t, a, meet);
  const moved = [{ d: a.d + ed }, { d: Math.max(a.d - ed, 1e-3 * a.d) }, { e: a.e + ee }, { e: Math.max(a.e - ee, 1e-3 * a.e) }].map((m) => read(t, { ...a, ...m }, meet));
  const early = read(t, a, Math.max(1e-9, meet - eMeet));
  const late = read(t, a, meet + eMeet);
  const largest = Math.abs(here.phi - a.psi) + 1;
  const ePhi = Math.max(...moved.slice(0, 2).map((m) => Math.abs(m.phi - here.phi))) + Math.max(...moved.slice(2).map((m) => Math.abs(m.phi - here.phi))) + turn + U * (14 * largest + 3 * here.phi);
  const at = (phi: number): Vec3 => addScaled(scale(out, Math.cos(phi)), a.side, Math.sin(phi));
  const sideways = (phi: number): number => Math.min(1, eSide) * Math.abs(Math.sin(phi)) + 2 * TRIG + 6 * U;
  const s3 = 3 * t.strength;
  const hits: Hit[] = here.hits.map(({ angle: phi, u }, k) => {
    const change = (list: typeof moved): number => Math.max(0, ...list.map((m) => (m.hits[k] ? Math.abs(m.hits[k]!.u - u) : 1)));
    const h = phi - Math.floor(phi / ROW) * ROW;
    // in the first row the start itself is used: its slope is −u₀·v_r/v_t
    const start = phi < ROW ? (h / r) * (eVr / a.vt + (Math.abs(a.vr) * eVt) / (a.vt * a.vt) + 12 * U * Math.abs(a.vr / a.vt)) : 0;
    // |w| here, from the crossing moved by the error of its angle
    const w = Math.max(Math.abs((late.hits[k]?.u ?? u) - u), Math.abs((early.hits[k]?.u ?? u) - u)) / eMeet;
    const step = h < eMeet + 4 * U * phi || ROW - h < eMeet + 4 * U * phi ? 2 * TABLE * u : 0;
    const bound = change(moved.slice(0, 2)) + change(moved.slice(2)) + w * (eMeet + 2 * (k + 1) * U * phi) + start + step + 22 * U * (Math.abs(u) + h * w + h * h * Math.abs(u) * (s3 * Math.abs(u) + 1)) + 5 * U * u;
    return { u, bound, position: scale(at(phi), 1 / u), place: bound / u + eMeet + sideways(phi) + 7 * U };
  });
  const rim = here.hits.length ? here.hits.length * Math.PI + meet : meet;
  return {
    ray, a, gpu, V,
    exact: traceSight(scale(out, r), n, normal, 1e-11),
    decided: Math.abs(a.E) > eE && (a.E < 0 || (Math.abs(q - Math.abs(a.E)) > eE + eq && (q > a.E || Math.abs(a.vr) > eVr))),
    sky: at(here.phi),
    bound: ePhi + sideways(here.phi),
    hits,
    grazing: a.seen && [rim, rim - Math.PI].some((x) => Math.abs(x - here.phi) < ePhi + eMeet + 1e-6),
  };
}

let run: HarnessRun;
let bent: Judged[];
let straight: Judged[];
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page, 'light');
  await page.close();
  const table = new LightTable();
  const all = (strength: number, results: LightRayResult[]): Judged[] =>
    rays.map((ray, k) => {
      table.set(ray.r, strength);
      return judge(table, ray, results[k]!);
    });
  bent = all(1, run.result.light.bent);
  straight = all(0, run.result.light.straight);
});

const label = (j: Judged): string =>
  `r = ${j.ray.r.toFixed(2)}, ${j.ray.kind}${j.ray.off ? ` ${j.ray.off}` : ''}, n·out = ${dot(j.ray.n, j.ray.out).toFixed(6)}`;

/** The worst of a list, and how many are over their bound. */
function report(what: string, rows: { error: number; bound: number; at: Judged }[]): string[] {
  const bad = rows.filter((x) => !(x.error <= x.bound)).sort((a, b) => b.error / b.bound - a.error / a.bound);
  return bad.slice(0, 5).map((x) => `${what}: ${x.error.toExponential(5)} > ${x.bound.toExponential(5)} at ${label(x.at)} (${bad.length} of ${rows.length})`);
}

test('sin, cos, atan2 and asin of the device are as exact as the bounds assume', () => {
  const { cos, sin, atan, asin } = run.result.light.trig;
  let worst = 0;
  let small = 0;
  TRIG_ANGLES.forEach((x, k) => {
    const c = cos[k]!;
    const s = sin[k]!;
    worst = Math.max(worst, Math.abs(c - Math.cos(x)), Math.abs(s - Math.sin(x)), Math.abs(atan[k]! - Math.atan2(s, c)));
    small = Math.max(small, Math.abs(asin[k]! / Math.asin(ASIN_OF[k]!) - 1));
  });
  console.log(`trig: ${(worst / U).toFixed(2)} u absolute, asin ${(small / U).toFixed(2)} u relative`);
  expect(worst).toBeLessThan(TRIG);
  expect(small).toBeLessThan(TRIG);
});

test('seen, E and L agree with the exact path', () => {
  let left = 0;
  const wrong: string[] = [];
  for (const j of bent) {
    const { ray, exact, gpu, V } = j;
    expect(Math.abs(gpu.E - exact.E), label(j)).toBeLessThanOrEqual(U * (17 * V + Math.abs(exact.E) + 2));
    // exact.L = −x × n; two products and a difference, then r, and the lengths of both vectors
    expect(norm(sub(gpu.L, exact.L)), label(j)).toBeLessThanOrEqual(8 * U * ray.r);
    if (!j.decided) left++;
    else if (gpu.seen !== (exact.fate === 'sky' ? 1 : 0)) wrong.push(`${label(j)}: shader ${gpu.seen}, traceSight ${exact.fate}`);
  }
  console.log(`seen: ${bent.length} rays, ${left} undecidable in float32`);
  expect(left).toBeLessThan(0.03 * bent.length);
  expect(wrong).toEqual([]);
});

test('the direction on the sky agrees with the float64 lookup within the rounding, and with the exact path', () => {
  const rows: { error: number; bound: number; at: Judged }[] = [];
  const exact: typeof rows = [];
  const groups = new Map<string, { rounding: number; total: number; n: number; vacuous: number }>();
  for (const j of bent) {
    if (!j.decided || !j.a.seen) continue;
    const key = `r = ${j.ray.r.toFixed(2)} ${j.ray.kind}`;
    const g = groups.get(key) ?? { rounding: 0, total: 0, n: 0, vacuous: 0 };
    groups.set(key, g);
    if (j.bound > VACUOUS) {
      g.vacuous++;
      continue;
    }
    const error = angle(j.gpu.sky, j.sky);
    const total = angle(j.gpu.sky, j.exact.sky!);
    g.n++;
    g.rounding = Math.max(g.rounding, error);
    g.total = Math.max(g.total, total);
    rows.push({ error, bound: j.bound, at: j });
    exact.push({ error: total, bound: j.bound + TABLE, at: j });
  }
  for (const [key, g] of groups) console.log(`sky ${key}: rounding ${g.rounding.toExponential(1)}, shader − exact ${g.total.toExponential(1)} rad (${g.n} rays, ${g.vacuous} with vacuous bounds)`);
  console.log(`largest error ${Math.max(...rows.map((x) => x.error / x.bound)).toFixed(2)} of its bound`);
  expect([...report('rounding', rows), ...report('exact', exact)]).toEqual([]);
  // And what it means for the picture: a pixel is 62°/900 = 1.2e-3 rad there. Away from the shadow's edge the direction is right to a tenth of that from every place.
  for (const [key, g] of groups) if (!key.includes('edge')) expect(g.total, key).toBeLessThan(1.2e-4);
});

test('nothing is reported for light with E ≤ 0, which cannot have left the disk', () => {
  const inside = bent.filter((j) => j.decided && j.exact.E <= 0);
  expect(inside.length).toBeGreaterThan(50);
  expect(inside.filter((j) => j.gpu.count > 0).map(label)).toEqual([]);
});

test('the disk crossings agree, second and third images included', () => {
  const radius: { error: number; bound: number; at: Judged }[] = [];
  const place: typeof radius = [];
  const lists: string[] = [];
  const count = [0, 0, 0, 0];
  const worst = new Map<number, number>();
  let skipped = 0;
  const outside = (h: Hit): boolean => h.u >= 1 / DISK_OUTER && h.u <= 1 / DISK_INNER;
  for (const j of bent) {
    if (!j.decided) continue;
    // crossings that rounding could move across the rim of the disk, or past the end of the path, are not judged
    if (j.grazing || j.hits.some((h) => h.bound / h.u > VACUOUS || Math.min(Math.abs(h.u - 1 / DISK_OUTER), Math.abs(h.u - 1 / DISK_INNER)) <= h.bound)) {
      skipped++;
      continue;
    }
    // `order`: the how manieth time the path meets the plane, those too close to the hole included
    const want = j.hits.map((h, order) => ({ ...h, order })).filter(outside);
    if (j.gpu.count !== want.length) {
      lists.push(`${label(j)}: shader ${j.gpu.count} crossings, lookup ${want.length} at r = [${want.map((x) => (1 / x.u).toFixed(3))}]`);
      continue;
    }
    want.forEach((h, k) => {
      const g = j.gpu.crossings[k]!;
      count[h.order]!++;
      radius.push({ error: Math.abs(1 / g.r - h.u), bound: h.bound, at: j });
      place.push({ error: norm(sub(g.position, h.position)) * h.u, bound: h.place, at: j });
      worst.set(j.ray.r, Math.max(worst.get(j.ray.r) ?? 0, Math.abs(g.r * h.u - 1)));
    });
  }
  for (const [r, w] of worst) console.log(`disk r = ${r.toFixed(2)}: relative radius, rounding ${w.toExponential(1)}`);
  console.log(`disk: ${count.join(', ')} first to fourth images judged, ${skipped} marginal; ${lists.length} lists differ\n${lists.slice(0, 20).join('\n')}`);
  expect(skipped).toBeLessThan(0.05 * bent.length);
  expect(count[1], 'second images are among them').toBeGreaterThan(50);
  expect(count[2], 'third images are among them').toBeGreaterThan(5);
  expect([...report('radius', radius), ...report('position', place)]).toEqual([]);
  expect(lists.slice(0, 8)).toEqual([]);
});

test('with strength 0 the light goes straight along n + √(2/r)·out, and what is seen stays physical', () => {
  // The table starts the orbit u″ = −u with the slope of dx/dλ = n + V·out: a straight line in space from the eye along that vector.
  const rows: { error: number; bound: number; at: Judged }[] = [];
  straight.forEach((j, k) => {
    expect(j.gpu.seen, label(j)).toBe(bent[k]!.gpu.seen);
    expect(j.gpu.E, label(j)).toBe(bent[k]!.gpu.E);
    if (!j.decided || !j.a.seen) return;
    const d: Vec3 = [0, 1, 2].map((i) => j.ray.n[i]! + j.V * j.ray.out[i]!) as Vec3;
    rows.push({ error: angle(j.gpu.sky, d), bound: j.bound + 1e-6, at: j }); // 1e-6: the table's own float32 numbers and Taylor steps, at a bend of 0
  });
  console.log(`straight: ${rows.length} rays, worst ${Math.max(...rows.map((x) => x.error)).toExponential(2)} rad`);
  expect(report('straight', rows)).toEqual([]);
});

test('raises no warning, and the eyes and edges asked for are there', () => {
  expect(new Set(rays.map((r) => r.r)).size).toBe(EYE_RADII.length);
  expect(rays.filter((r) => r.kind === 'edge' && Math.abs(Math.abs(r.off!) - 1e-4) < 1e-12).length).toBeGreaterThan(50);
  expect(SHADOW).toBeCloseTo(5.196152, 6);
  expect(relevantProblems(run)).toEqual([]);
});
