/**
 * The parts of `MatricesSim` that Matrices mode builds on: dragging a basis image through a chain, the
 * carried flow map (Liouville), the stages the map is played through, the live residuals, and the
 * mirror, flatten and commute challenges.
 */
import { describe, expect, it } from 'vitest';
import { MatricesSim, DT, FLOW_MAP_LIMIT } from '../../src/modes/matrices/sim/matricesSim';
import { CHALLENGES, CHALLENGE_ORDER, MAX_OBJECTS, PRESETS, type MatricesScene } from '../../src/modes/matrices/sim/model';
import { column, det3, frobenius3, identity3, mul3, type Mat3 } from '../../src/physics/matrices/mat3';
import { expm3 } from '../../src/physics/matrices/expm';
import { svd3 } from '../../src/physics/matrices/svd';
import type { Vec3 } from '../../src/physics/core/vec3';

const U = 2 ** -53;
const scene = (factors: Mat3[]): MatricesScene => ({ factors, objects: [], flow: { count: 10, spread: 2, seed: 3 } });
const make = (...factors: Mat3[]): MatricesSim => {
  const s = new MatricesSim();
  s.load(scene(factors));
  return s;
};
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((x, i) => x - b[i]!));

const P: Mat3 = [1, 0.5, 0, -0.3, 1.2, 0.4, 0, 0.2, 0.9];
const Q: Mat3 = [0.8, -0.6, 0.1, 0.5, 1.1, 0, 0.3, 0, -1.4];
const spiral: Mat3 = [-0.2, -1, 0, 1, -0.2, 0, 0, 0, -0.5];

describe('dragColumn: move the image of a basis vector', () => {
  it('one matrix: its column is the dropped point, exactly', () => {
    const s = make(P);
    expect(s.dragColumn(0, 1, [0.3, -2, 0.7])).toEqual({ ok: true });
    expect(column(s.matrix(), 1)).toEqual([0.3, -2, 0.7]);
    expect(column(s.matrix(), 0)).toEqual(column(P, 0));
  });

  it('a chain: editing either factor puts A·eⱼ at the point and leaves the other images alone', () => {
    for (const f of [0, 1]) {
      for (const j of [0, 1, 2] as const) {
        const s = make(P, Q);
        const before = s.matrix();
        const other = [...s.factors[1 - f]!];
        const q: Vec3 = [1.5, -0.25, 0.75];
        expect(s.dragColumn(f, j, q).ok).toBe(true);
        // F' = F + L⁻¹·(q − aⱼ)·(row j of R⁻¹): inverse3 is good to 512u·κ, κ ≤ ‖·‖_F·‖·⁻¹‖_F < 10 for
        // P and Q, and the product back multiplies by norms ≤ 3: ≲ 512u·10·3·|q − aⱼ| < 5e4·u.
        const tol = 5e4 * U;
        expect(dist(column(s.matrix(), j), q)).toBeLessThanOrEqual(tol);
        for (const k of [0, 1, 2] as const) if (k !== j) expect(dist(column(s.matrix(), k), column(before, k))).toBeLessThanOrEqual(tol);
        expect(s.factors[1 - f]).toEqual(other);
      }
    }
  });

  it('refuses, with the reason, when the other matrix flattens space', () => {
    const s = make(P, [1, 0, 0, 0, 1, 0, 0, 0, 0]);
    const before = s.serialize();
    const r = s.dragColumn(0, 2, [0, 0, 1]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/flat/);
    expect(s.serialize()).toEqual(before);
    // the flat one itself can still be edited: only the matrix after it has to be undone
    expect(s.dragColumn(1, 2, [0, 0, 1]).ok).toBe(true);
    expect(s.dragColumn(0, 0, [Number.NaN, 0, 0]).ok).toBe(false);
  });
});

describe('flow map: what ẋ = A·x does to space', () => {
  it('is e^(A·t), and its volume follows Liouville: det = e^(t·tr A)', () => {
    const s = make(spiral);
    const n = 240;
    for (let k = 0; k < n; k++) s.step(1);
    // as for the particles (matricesSim.test.ts): ≲ 53u per step, no growth since ‖M‖ ≤ 1
    expect(dist(s.flowMap, expm3(spiral, n * DT))).toBeLessThanOrEqual(n * 64 * U * Math.sqrt(3));
    const v = s.volume();
    expect(v.expected).toBeCloseTo(Math.exp(-0.9 * n * DT), 12);
    // each column is off by ≤ n·64u relative; det is linear in each: 3·n·64u of the product of lengths
    expect(v.drift).toBeLessThanOrEqual(3 * n * 64 * U);
  });

  it('keeps the bookkeeping when A changes on the way, and reset gives the identity', () => {
    const s = make(spiral);
    for (let k = 0; k < 60; k++) s.step(1);
    s.setFactor(0, [0.3, 0, 0.2, 0, -0.1, 0, 0, 0.5, 0.2]);
    for (let k = 0; k < 60; k++) s.step(1);
    expect(s.volume().expected).toBeCloseTo(Math.exp(-0.9 + 0.4), 12);
    expect(s.volume().drift).toBeLessThanOrEqual(3 * 120 * 64 * U);
    s.reset();
    expect(s.flowMap).toEqual(identity3());
    expect(s.volume()).toEqual({ measured: 1, expected: 1, drift: 0 });
  });

  it('is held once it has grown past the limit, and running backwards restores it', () => {
    const s = make([3, 0, 0, 0, 3, 0, 0, 0, 3]);
    const n = 400; // e^(3·6.7) ≈ 5·10⁸ > the limit
    for (let k = 0; k < n; k++) s.step(1);
    expect(s.flowMapHeld).toBe(true);
    expect(frobenius3(s.flowMap)).toBeLessThan(FLOW_MAP_LIMIT * Math.exp(3 * DT) * 1.001);
    for (let k = 0; k < n; k++) s.step(-1);
    expect(s.flowMapHeld).toBe(false);
    // scalar matrices: forward and back the same number of steps, ≤ 2n·53u relative
    expect(dist(s.flowMap, identity3())).toBeLessThanOrEqual(2 * n * 53 * U * Math.sqrt(3));
  });
});

describe('stages of the map', () => {
  it('SVD path: identity, then Vᵀ, Σ·Vᵀ, and exactly A at the end', () => {
    const s = make(P, Q);
    expect(s.stageCount('svd')).toBe(3);
    expect(s.mapStage('svd', 0)).toEqual(identity3());
    expect(s.mapStage('svd', 3)).toEqual(s.matrix());
    const R = s.mapStage('svd', 1);
    expect(Math.abs(det3(R) - 1)).toBeLessThanOrEqual(128 * U); // a rotation: svd.test.ts
  });

  it('factor by factor: the rightmost matrix acts first', () => {
    const s = make(P, Q);
    expect(s.stageCount('factors')).toBe(2);
    expect(s.mapStage('factors', 0)).toEqual(identity3());
    expect(s.mapStage('factors', 2)).toEqual(s.matrix());
    // svdPath(·, 3) = the factor to 128u·‖F‖ (svd.test.ts)
    expect(dist(s.mapStage('factors', 1), Q)).toBeLessThanOrEqual(128 * U * frobenius3(Q));
    // continuous across the join
    expect(dist(s.mapStage('factors', 1 + 1e-9), Q)).toBeLessThan(1e-7);
  });
});

describe('analysis: residuals and order', () => {
  it('eigen, SVD and volume residuals are near machine precision for every preset', () => {
    for (const id of Object.keys(PRESETS)) {
      const s = new MatricesSim();
      s.loadPreset(id);
      const r = s.analysis().residuals;
      // tolerances of the physics tests: eigen and SVD 128u·‖A‖, volume 260u·‖A‖³, relative here
      expect(r.eigen, id).toBeLessThanOrEqual(128 * U);
      expect(r.svd, id).toBeLessThanOrEqual(128 * U);
      expect(r.volume, id).toBeLessThanOrEqual(260 * U);
    }
  });

  it('the commutator is 0 for one matrix and for commuting ones, and not for the A·B ≠ B·A preset', () => {
    expect(make(P).analysis().commutator).toBe(0);
    expect(make([2, 0, 0, 0, 3, 0, 0, 0, 1], [5, 0, 0, 0, 1, 0, 0, 0, 7]).analysis().commutator).toBe(0);
    const s = new MatricesSim();
    s.loadPreset('noncommuting');
    // ‖[R, D]‖_F = √2·sin 30°·(1.6 − 0.7), over ‖R‖·‖D‖ = √3·√(1.6² + 0.7² + 1)
    expect(s.analysis().commutator).toBeCloseTo((Math.SQRT2 * 0.5 * 0.9) / (Math.sqrt(3) * Math.sqrt(4.05)), 12);
  });
});

it('knows when every direction is an eigenvector', () => {
  expect(make([1.3, 0, 0, 0, 1.3, 0, 0, 0, 1.3]).analysis().everyDirection).toBe(true);
  expect(make([0, 0, 0, 0, 0, 0, 0, 0, 0]).analysis().everyDirection).toBe(true);
  expect(make([1.3, 0, 0, 0, 1.3, 0, 0, 0, 1.31]).analysis().everyDirection).toBe(false);
  expect(make([1, 0.01, 0, 0, 1, 0, 0, 0, 1]).analysis().everyDirection).toBe(false);
});

describe('challenges', () => {
  it('there are 4 to 6, and none is already solved when it starts', () => {
    expect(CHALLENGE_ORDER.length).toBeGreaterThanOrEqual(4);
    expect(CHALLENGE_ORDER.length).toBeLessThanOrEqual(6);
    for (const id of CHALLENGE_ORDER) {
      const s = new MatricesSim();
      s.startChallenge(id);
      expect(s.passed.size, id).toBe(0);
      expect(s.progress, id).not.toBe('');
    }
  });

  it('mirror: only the reflection that turns the marked arrow around counts', () => {
    const s = new MatricesSim();
    const v = s.startChallenge('mirror')!.mark!;
    expect(v).toEqual([1, 1, 0]);
    s.setFactor(0, [-1, 0, 0, 0, -1, 0, 0, 0, 1]); // half-turn about z: v → −v, but not a mirror
    expect(s.passed.has('mirror')).toBe(false);
    s.setFactor(0, [-1, 0, 0, 0, -1, 0, 0, 0, -1]); // point inversion: moves the mirror plane too
    expect(s.passed.has('mirror')).toBe(false);
    s.setFactor(0, [0, -1, 0, -1, 0, 0, 0, 0, 1]);
    expect(s.passed.has('mirror')).toBe(true);
  });

  it('flatten: a plane, not a line or a point, with the marked arrow unmoved', () => {
    const s = new MatricesSim();
    const v = s.startChallenge('flatten')!.mark!;
    s.setFactor(0, [1, 0, 0, 0, 1, 0, 0, 0, 0]); // flat, but the arrow moves
    expect(s.passed.has('flatten')).toBe(false);
    const k = 1 / 3;
    s.setFactor(0, [k, k, k, k, k, k, k, k, k]); // keeps v but squashes everything onto its line
    expect(s.passed.has('flatten')).toBe(false);
    s.setFactor(0, [1, 0, 0, 0, 1, 0, 1, 0, 0]);
    expect(s.mapAt(v)).toEqual(v);
    expect(Math.abs(svd3(s.matrix()).sigma[2])).toBeLessThan(1e-15);
    expect(s.passed.has('flatten')).toBe(true);
  });

  it('commute: a real stretch beside the given rotation, in either order', () => {
    const s = new MatricesSim();
    const R = s.startChallenge('commute')!.given!;
    s.setFactor(1, [2, 0, 0, 0, 2, 0, 0, 0, 2]); // commutes, but changes no shape
    expect(s.passed.has('commute')).toBe(false);
    s.setFactor(1, [2, 0, 0, 0, 1, 0, 0, 0, 1]); // changes shapes, does not commute
    expect(s.passed.has('commute')).toBe(false);
    s.setFactor(0, identity3()); // giving up the rotation is no solution
    s.setFactor(1, [1, 0, 0, 0, 1, 0, 0, 0, 2]);
    expect(s.passed.has('commute')).toBe(false);
    s.setFactor(0, R);
    expect(s.passed.has('commute')).toBe(true);
    const t = new MatricesSim();
    t.startChallenge('commute');
    t.setFactor(0, [1, 0, 0, 0, 1, 0, 0, 0, 2]);
    t.setFactor(1, R);
    expect(t.passed.has('commute')).toBe(true);
    expect(dist(mul3(R, [1, 0, 0, 0, 1, 0, 0, 0, 2]), t.matrix())).toBeLessThanOrEqual(8 * U);
    expect(CHALLENGES.commute!.goal).toMatch(/A₁·A₂ = A₂·A₁/);
  });
});

it('objects are capped, with a reason', () => {
  const s = make(P);
  for (let i = 0; i < MAX_OBJECTS; i++) expect(s.add({ kind: 'vector', id: `v${i}`, v: [1, 0, 0] }).ok).toBe(true);
  const r = s.add({ kind: 'vector', id: 'one-more', v: [1, 0, 0] });
  expect(r.ok).toBe(false);
  expect(s.objects.length).toBe(MAX_OBJECTS);
});
