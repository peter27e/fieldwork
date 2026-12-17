import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { BOUNDS, OUR, TRACER_CASES as T } from '../../src/gpu/checkCases';
import { electricField, magneticField } from '../../src/physics/vectors/fields';
import { fieldErrorBound, U } from './errorModel';
import type { Vec3 } from '../../src/physics/core/vec3';

/**
 * Flow tracers (flowTracers.ts): one update of 1/60 s after 30 warm-up frames. A tracer that was not respawned
 * moves one midpoint step of arc length ds = speed·dt along F̂ (ds = 0.033 < 0.04, so one substep):
 *   p′ = p + ds·F̂(p + ½·ds·F̂(p)).
 * The float64 CPU field + the same rule gives the reference p′. Tolerance (errorModel.ts' field bound δF at
 * the evaluation point, |∂F̂/∂x| ≤ gradF/|F| with gradF from fieldErrorBound):
 *   |δp′| ≤ 4u·|p′|                                   position sum, midpoint sum, uStep's rounding
 *         + ds·( 2·δF/|F|                             direction error of F̂ from the field error
 *              + 20u                                  normalisation (dot 5u, inversesqrt 4u+3.5u), division 5u, products
 *              + (gradF/|F|)·2u·(|p| + ds) ).         midpoint position error turned into a direction error
 * Tracers that respawned are checked for a justified reason and a valid new position.
 */
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

test('harness raised no console errors or warnings', () => {
  expect(relevantProblems(run)).toEqual([]);
});

const MIN_FIELD = 10 ** -3.5; // default logRange[0] of FlowTracers
const len = (v: number[]): number => Math.hypot(v[0]!, v[1]!, v[2]!);

for (const kind of ['E', 'B'] as const) {
  test.describe(`field ${kind}`, () => {
    const src = T[kind];
    const F = (p: Vec3): Vec3 => (kind === 'E' ? electricField(src, OUR, p) : magneticField(src, OUR, p));
    const bound = (p: Vec3) => {
      const b = fieldErrorBound(src, OUR, p);
      return kind === 'E' ? { d: b.E, grad: b.gradE } : { d: b.B, grad: b.gradB };
    };
    const get = () => run.result.tracers.find((t) => t.field === kind)!;
    const ds = Math.fround(T.speed * (1 / 60));

    test('all tracers alive before the step, ages advance by dt', () => {
      const t = get();
      t.before.forEach((b, i) => {
        expect(b.age, `before ${i}`).toBeGreaterThanOrEqual(0);
        const a = t.after[i]!;
        if (a.age > 0) expect(Math.abs(a.age - (b.age + Math.fround(t.dt))), `age ${i}`).toBeLessThanOrEqual(4 * U * (b.age + t.dt));
      });
    });

    test('moving tracers follow the midpoint rule along F̂ within the float32 bound', () => {
      const t = get();
      let moved = 0;
      t.before.forEach((b, i) => {
        const a = t.after[i]!;
        if (a.age <= 0) return;
        moved++;
        const p = b.pos;
        const F1 = F(p);
        const m1 = len(F1);
        const mid: Vec3 = [p[0] + (0.5 * ds * F1[0]) / m1, p[1] + (0.5 * ds * F1[1]) / m1, p[2] + (0.5 * ds * F1[2]) / m1];
        const F2 = F(mid);
        const m2 = len(F2);
        const ref: Vec3 = [p[0] + (ds * F2[0]) / m2, p[1] + (ds * F2[1]) / m2, p[2] + (ds * F2[2]) / m2];
        const bd = bound(mid);
        const tol = 4 * U * len(ref) + ds * ((2 * bd.d) / m2 + 20 * U + (bd.grad / m2) * 2 * U * (len(p) + ds));
        const err = Math.hypot(a.pos[0] - ref[0], a.pos[1] - ref[1], a.pos[2] - ref[2]);
        expect(err, `tracer ${i}`).toBeLessThanOrEqual(tol);
        // step length is ds (to the same bound)
        expect(Math.abs(Math.hypot(a.pos[0] - p[0], a.pos[1] - p[1], a.pos[2] - p[2]) - ds), `length ${i}`).toBeLessThanOrEqual(tol + 4 * U * len(p));
      });
      expect(moved).toBeGreaterThan(t.before.length / 2);
    });

    test('respawned tracers had a reason and land on a valid point', () => {
      const t = get();
      let respawned = 0;
      t.before.forEach((b, i) => {
        const a = t.after[i]!;
        if (a.age > 0) return;
        respawned++;
        // Valid reason, evaluated on the float64 step with the float32 slack: left the cube, entered a charge ball,
        // |F| fell below the cut-off. (Lifetime ≥ 0.5·uMaxAge = 2 s is far above the 0.5 s age, so not a reason.)
        const p = b.pos;
        const F1 = F(p);
        const m1 = len(F1);
        const mid: Vec3 = [p[0] + (0.5 * ds * F1[0]) / m1, p[1] + (0.5 * ds * F1[1]) / m1, p[2] + (0.5 * ds * F1[2]) / m1];
        const F2 = F(mid);
        const m2 = len(F2);
        const ref: Vec3 = [p[0] + (ds * F2[0]) / m2, p[1] + (ds * F2[1]) / m2, p[2] + (ds * F2[2]) / m2];
        const slack = 4 * U * len(ref) + ds * 1e-3; // position slack at the thresholds
        const dF = bound(ref).d;
        const out = Math.max(...ref.map(Math.abs)) > BOUNDS - slack;
        const inCharge = src.charges.some((c) => Math.hypot(ref[0] - c.pos[0], ref[1] - c.pos[1], ref[2] - c.pos[2]) < c.radius + slack);
        const weak = m1 < MIN_FIELD + bound(p).d || m2 < MIN_FIELD + bound(mid).d || len(F(ref)) < MIN_FIELD + dF;
        expect(out || inCharge || weak, `respawn of tracer ${i} at ${JSON.stringify(p)} unjustified`).toBe(true);
        // new point: inside the cube, outside charges, strong enough field (or age −1 if four tries failed)
        if (a.age === 0) {
          expect(Math.max(...a.pos.map(Math.abs))).toBeLessThanOrEqual(BOUNDS);
          expect(src.charges.every((c) => Math.hypot(a.pos[0] - c.pos[0], a.pos[1] - c.pos[1], a.pos[2] - c.pos[2]) >= c.radius - 4 * U * len(a.pos))).toBe(true);
          expect(len(F(a.pos)) + bound(a.pos).d).toBeGreaterThanOrEqual(MIN_FIELD);
        } else {
          expect(a.age).toBe(-1);
        }
      });
      // most tracers keep going; respawn is the exception
      expect(respawned).toBeLessThan(t.before.length / 2);
    });
  });
}
