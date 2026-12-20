import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/physics/core/vec3';
import { toWorld } from '../../src/physics/core/region';
import { det3, frobenius3, type Mat3, mul3 } from '../../src/physics/matrices/mat3';
import { flow3 } from '../../src/physics/matrices/expm';
import { DT, MatricesSim, SANDBOX_REGION } from '../../src/modes/matrices/sim/matricesSim';
import { CHALLENGES, PRESET_ORDER, PRESETS, type MatricesScene } from '../../src/modes/matrices/sim/model';

const U = 2 ** -53;
const spiral: Mat3 = [-0.2, -1, 0, 1, -0.2, 0, 0, 0, -0.5];
const sceneWith = (factors: Mat3[], count = 200): MatricesScene => ({ factors, objects: [], flow: { count, spread: 2, seed: 7 } });

describe('MatricesSim: the chain and its analysis', () => {
  it('A = A₁·A₂ (A₂ first); swapping changes the product; det matches the measured cube volume', () => {
    const sim = new MatricesSim();
    const R: Mat3 = [0, -1, 0, 1, 0, 0, 0, 0, 1];
    const S: Mat3 = [2, 0, 0, 0, 1, 0, 0, 0, 1];
    sim.load(sceneWith([R, S]));
    expect(sim.matrix()).toEqual(mul3(R, S)); // integer entries: exact
    sim.swapFactors();
    expect(sim.matrix()).toEqual(mul3(S, R));
    expect(sim.matrix()).not.toEqual(mul3(R, S));
    for (const id of PRESET_ORDER) {
      sim.loadPreset(id);
      const a = sim.analysis();
      // same bound as tests/physics/core/mesh.test.ts: 260u·‖A‖³ (worst case of 12 triple products)
      expect(Math.abs(a.measuredVolume - a.det)).toBeLessThanOrEqual(260 * U * frobenius3(a.A) ** 3);
      expect(a.det).toBe(det3(a.A));
    }
  });

  it('refuses NaN/Infinity entries and chains longer than two, with a reason', () => {
    const sim = new MatricesSim();
    const before = sim.revision;
    const r = sim.setEntry(0, 1, 2, Number.NaN);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('Row 2, column 3');
    expect(sim.revision).toBe(before);
    expect(sim.addFactor().ok).toBe(true);
    expect(sim.addFactor().ok).toBe(false);
    expect(sim.removeFactor(0).ok).toBe(true);
    expect(sim.removeFactor(0).ok).toBe(false);
    expect(sim.setEntry(0, 0, 1, 0.5).ok).toBe(true);
    expect(sim.matrix()[1]).toBe(0.5);
  });

  it('every preset loads and gives a finite analysis', () => {
    const sim = new MatricesSim();
    for (const id of PRESET_ORDER) {
      expect(sim.loadPreset(id)).toBe(true);
      const a = sim.analysis();
      expect(Number.isFinite(a.det) && Number.isFinite(a.flow.growth)).toBe(true);
      expect(PRESETS[id]!.title.length).toBeGreaterThan(0);
    }
  });
});

describe('MatricesSim: exact flow particles', () => {
  it('xₙ = e^(A·n·DT)·x₀ to roundoff', () => {
    const sim = new MatricesSim();
    sim.load(sceneWith([spiral]));
    const x0 = Array.from(sim.positions);
    const n = 600;
    for (let k = 0; k < n; k++) sim.step(1);
    // Each step multiplies by M = e^(A·DT), accurate to ≲ 50u (expm3), and rounds ≤ 3u per component;
    // ‖M‖ ≤ 1 here (Re λ < 0, A's symmetric part is negative definite), so errors do not grow:
    // ≲ n·53u·|x₀| after n steps, plus flow3's own ≲ 50u·2ˢ (s ≤ 1 for ‖A·10‖₁ ≈ 12). Bound n·64u·|x₀|.
    for (let i = 0; i < 200; i++) {
      const p: Vec3 = [x0[3 * i]!, x0[3 * i + 1]!, x0[3 * i + 2]!];
      const exact = flow3(spiral, p, n * DT);
      const got = [sim.positions[3 * i]!, sim.positions[3 * i + 1]!, sim.positions[3 * i + 2]!];
      expect(Math.hypot(got[0]! - exact[0], got[1]! - exact[1], got[2]! - exact[2])).toBeLessThanOrEqual(n * 64 * U * Math.hypot(...p));
    }
  });

  it('runs backwards to the start (reversible to roundoff), and reset is exact', () => {
    const sim = new MatricesSim();
    sim.load(sceneWith([spiral]));
    const x0 = Array.from(sim.positions);
    const n = 300;
    for (let k = 0; k < n; k++) sim.step(1);
    for (let k = 0; k < n; k++) sim.step(-1);
    expect(sim.step(-1)).toBe(false);
    // Forward and back: 2n multiplications by M or M⁻¹ (each ≲ 53u relative, see above), and
    // M⁻¹·M = I to ≲ 100u; ‖M⁻¹‖ ≤ e^(0.5·DT) per step, ≤ e^(2.5) ≈ 12 over 300 steps backwards:
    // ≲ 2n·53u·12·|x| ≈ 3.8e5·u·|x|; bound 4e5·u·|x| with the spread 2·√3 as |x|.
    let worst = 0;
    for (let i = 0; i < x0.length; i++) worst = Math.max(worst, Math.abs(sim.positions[i]! - x0[i]!));
    expect(worst).toBeLessThanOrEqual(4e5 * U * 2 * Math.sqrt(3));
    for (let k = 0; k < 50; k++) sim.step(1);
    sim.reset();
    expect(Array.from(sim.positions)).toEqual(x0);
  });

  it('a growing flow stops particles at the edge, and reversing brings them back', () => {
    const sim = new MatricesSim();
    sim.load(sceneWith([[1, 0, 0, 0, 1, 0, 0, 0, 1]])); // x(t) = eᵗ·x₀: all leave the ±4 cube by t = ln(4/|x₀|∞)
    const x0 = Array.from(sim.positions);
    const n = 300; // t = 5: e⁵ ≈ 148 > 4/|x₀|∞ unless |x₀|∞ < 0.027
    for (let k = 0; k < n; k++) sim.step(1);
    expect(sim.activeCount()).toBeLessThan(5);
    for (const v of sim.positions) expect(Math.abs(v)).toBeLessThan(4 * Math.exp(DT) + 1e-9); // stopped one step past the edge at most
    for (let k = 0; k < n; k++) sim.step(-1);
    expect(sim.activeCount()).toBe(200);
    // ≤ 2n steps of ≲ 53u with ‖M‖, ‖M⁻¹‖ ≤ e^(DT): each particle is stepped out and back the same number of times
    let worst = 0;
    for (let i = 0; i < x0.length; i++) worst = Math.max(worst, Math.abs(sim.positions[i]! - x0[i]!));
    expect(worst).toBeLessThanOrEqual(2 * n * 53 * U * 4);
  });
});

describe('MatricesSim: queries, challenges, persistence', () => {
  it('velocityAtWorld is A·p in world units per time unit', () => {
    const sim = new MatricesSim({ center: [10, -5, 2], halfSize: 4, worldPerUnit: 2 });
    sim.load(sceneWith([spiral]));
    const p: Vec3 = [1, 2, -1];
    const v = sim.velocityAtWorld(toWorld(sim.region, p));
    const w = sim.velocityAt(p);
    // world → local divides by 2 (exact, power of two) and subtracts the centre (≤ 1 ulp of 10):
    // a point error ≲ 1e-15, times ‖A‖ ≈ 1.5, times the scale 2: bound 1e-14.
    for (let i = 0; i < 3; i++) expect(Math.abs(v[i]! - 2 * w[i]!)).toBeLessThanOrEqual(1e-14);
  });

  it('spiral challenge: judged by spiralsIn, passed once', () => {
    const passed: string[] = [];
    const sim = new MatricesSim(SANDBOX_REGION, { passed: (id) => passed.push(id) });
    sim.startChallenge('spiral');
    expect(sim.passed.has('spiral')).toBe(false);
    sim.setFactor(0, [-1, 0, 0, 0, -2, 0, 0, 0, -3]); // node: no rotation
    expect(sim.passed.has('spiral')).toBe(false);
    expect(sim.progress).toContain('straight in');
    sim.setFactor(0, spiral);
    sim.setFactor(0, [...spiral]);
    expect(passed).toEqual(['spiral']);
  });

  it('match challenge: the target up to a cube symmetry, with at most two matrices', () => {
    const sim = new MatricesSim();
    const ch = sim.startChallenge('match')!;
    const T = ch.target!;
    expect(sim.passed.has('match')).toBe(false);
    // T·S with S a cube symmetry (swap x and y, flip z) maps the cube onto the same shape
    const S: Mat3 = [0, 1, 0, 1, 0, 0, 0, 0, -1];
    sim.addFactor();
    sim.setFactor(0, T);
    sim.setFactor(1, S);
    expect(sim.matchError(T)).toBeLessThanOrEqual(10 * U);
    expect(sim.passed.has('match')).toBe(true);
    expect(CHALLENGES.match!.goal.length).toBeGreaterThan(0);
  });

  it('serialize / deserialize round trip; invalid saves are refused', () => {
    const sim = new MatricesSim();
    sim.loadPreset('noncommuting');
    sim.setFlow({ count: 123, spread: 1.5, seed: 9 });
    const saved = JSON.parse(JSON.stringify(sim.serialize()));
    const other = new MatricesSim();
    expect(other.deserialize(saved).ok).toBe(true);
    expect(other.serialize()).toEqual(sim.serialize());
    expect(Array.from(other.positions)).toEqual(Array.from(sim.positions)); // same seed, both at t = 0
    expect(other.matrix()).toEqual(sim.matrix());
    const bad = { ...saved, factors: [[1, 2, 3, 4, null, 6, 7, 8, 9]] };
    expect(other.deserialize(bad).ok).toBe(false);
    expect(other.deserialize({ v: 2 }).ok).toBe(false);
    expect(other.deserialize({ ...saved, objects: [{ kind: 'cube', id: 'x', center: [0, 0, null], size: 1 }] }).ok).toBe(false);
    expect(other.deserialize({ ...saved, objects: [{ kind: 'blob', id: 'x' }] }).ok).toBe(false);
    expect(other.deserialize({ ...saved, flow: { count: Number.NaN, spread: 1, seed: 1 } }).ok).toBe(false);
    other.setFlow({ count: Number.NaN, spread: -1, seed: 1 });
    expect(other.flow.count).toBe(0);
    other.setFlow(sim.flow);
    expect(other.matrix()).toEqual(sim.matrix()); // unchanged after refusals
  });
});
