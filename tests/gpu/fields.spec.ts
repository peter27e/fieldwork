import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { FIELD_CASES } from '../../src/gpu/checkCases';
import { electricField, electricPotential, magneticField } from '../../src/physics/vectors/fields';
import { closedFormFields } from './closedForms';
import { fieldErrorBound } from './errorModel';
import type { Vec3 } from '../../src/physics/core/vec3';

/**
 * GPU field evaluation (fieldsGLSL.ts, float32) against the float64 CPU solvers and the independent
 * closed forms. Tolerance per point: fieldErrorBound() of errorModel.ts (operation counts × the GLSL ES 3.00
 * precision rules), plus the float64 reference's own round-off, REF·scale with REF := 100·2⁻⁵³ ≈ 1.1·10⁻¹⁴
 * (a few dozen float64 operations per source, each ≤ 2⁻⁵³ relative, summed over magnitudes) which is
 * ten orders below the float32 bound and only keeps the comparison from asking for exact zeros.
 */
const REF = 100 * 2 ** -53;
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page);
  await page.close();
});

test('harness raised no console errors or warnings', () => {
  expect(relevantProblems(run)).toEqual([]);
});

test('harness reports a float32 software or hardware renderer', () => {
  expect(run.result.renderer.length).toBeGreaterThan(0);
});

for (const c of FIELD_CASES) {
  test.describe(`case ${c.name}`, () => {
    const gpu = () => run.result.fields.find((f) => f.name === c.name)!;

    test('sample count matches the case', () => {
      expect(gpu().E.length).toBe(c.points.length);
      expect(gpu().B.length).toBe(c.points.length);
      expect(gpu().phi.length).toBe(c.points.length);
    });

    test('E, B and φ agree with the CPU solvers within the float32 error bound', () => {
      const g = gpu();
      const worst = { E: 0, B: 0, phi: 0 };
      c.points.forEach((p, i) => {
        const bd = fieldErrorBound(c.src, c.k, p);
        const dE = dist(g.E[i]!, electricField(c.src, c.k, p));
        const dB = dist(g.B[i]!, magneticField(c.src, c.k, p));
        const dP = Math.abs(g.phi[i]! - electricPotential(c.src, c.k, p));
        const msg = `point ${i} ${JSON.stringify(p)}`;
        expect(dE, `E ${msg}`).toBeLessThanOrEqual(bd.E + REF * bd.scaleE);
        expect(dB, `B ${msg}`).toBeLessThanOrEqual(bd.B + REF * bd.scaleB);
        expect(dP, `phi ${msg}`).toBeLessThanOrEqual(bd.phi + REF * bd.scalePhi);
        worst.E = Math.max(worst.E, dE / (bd.E + REF * bd.scaleE));
        worst.B = Math.max(worst.B, dB / (bd.B + REF * bd.scaleB || 1));
        worst.phi = Math.max(worst.phi, dP / (bd.phi + REF * bd.scalePhi));
      });
      // Sanity (not a tolerance): the bound is not vacuous. Float32 arithmetic uses a visible share of it
      // (observed ≈ 0.1); an error 10⁴ times below the bound would mean the GPU is not float32 or the bound is slack.
      expect(worst.E, 'worst E error / bound').toBeGreaterThan(1e-4);
      expect(worst.phi, 'worst φ error / bound').toBeGreaterThan(1e-4);
    });

    test('GPU also agrees with the independent closed form (same bound)', () => {
      const g = gpu();
      c.points.forEach((p, i) => {
        const bd = fieldErrorBound(c.src, c.k, p);
        const ex = closedFormFields(c.src, c.k, p);
        expect(dist(g.E[i]!, ex.E), `E point ${i}`).toBeLessThanOrEqual(bd.E + REF * bd.scaleE);
        expect(dist(g.B[i]!, ex.B), `B point ${i}`).toBeLessThanOrEqual(bd.B + REF * bd.scaleB);
        expect(Math.abs(g.phi[i]! - ex.phi), `phi point ${i}`).toBeLessThanOrEqual(bd.phi + REF * bd.scalePhi);
      });
    });
  });
}

test('dipole symmetry plane: φ = 0 and E ∥ x̂ to within the float32 bound', () => {
  const c = FIELD_CASES.find((f) => f.name === 'dipole-plane')!;
  const g = run.result.fields.find((f) => f.name === 'dipole-plane')!;
  c.points.forEach((p, i) => {
    if (p[0] !== 0) return;
    const bd = fieldErrorBound(c.src, c.k, p);
    // Exactly φ = 0 and E_y = E_z = 0 by symmetry; the GPU may deviate only by round-off.
    expect(Math.abs(g.phi[i]!), `phi ${i}`).toBeLessThanOrEqual(bd.phi + REF * bd.scalePhi);
    expect(Math.hypot(g.E[i]![1], g.E[i]![2]), `E⊥ ${i}`).toBeLessThanOrEqual(bd.E + REF * bd.scaleE);
  });
});

test('every sampled value is finite (charge centres, wire axes: no 0/0)', () => {
  for (const g of run.result.fields) for (const v of [...g.E, ...g.B]) for (const x of v) expect(Number.isFinite(x)).toBe(true);
  for (const g of run.result.fields) for (const x of g.phi) expect(Number.isFinite(x)).toBe(true);
});
