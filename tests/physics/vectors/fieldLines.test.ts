import { describe, expect, it } from 'vitest';
import {
  seedElectricLines,
  seedMagneticLines,
  traceFieldLine,
  type FieldLine,
  type FieldLineOptions,
} from '../../../src/physics/vectors/fieldLines';
import { electricField } from '../../../src/physics/vectors/fields';
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { OUR_UNIVERSE, type FieldSources, type PointCharge, type Wire } from '../../../src/physics/vectors/types';
import { expectNear } from '../helpers';

const k = OUR_UNIVERSE;
const sources = (charges: PointCharge[], wires: Wire[] = [], uniformE: Vec3 = [0, 0, 0]): FieldSources => ({
  charges,
  wires,
  uniformE,
  uniformB: [0, 0, 0],
});
const options = (o: Partial<FieldLineOptions> = {}): FieldLineOptions => ({
  field: 'E',
  direction: 1,
  maxLength: 60,
  tol: 1e-8,
  bounds: 10,
  ...o,
});

function pointsOf(line: FieldLine): Vec3[] {
  expect(line.count).toBeGreaterThanOrEqual(2);
  expect(line.points.length).toBeGreaterThanOrEqual(3 * line.count);
  const out: Vec3[] = [];
  for (let i = 0; i < line.count; i++) out.push([line.points[3 * i], line.points[3 * i + 1], line.points[3 * i + 2]]);
  for (const p of out) expect(Number.isFinite(p[0] + p[1] + p[2])).toBe(true);
  return out;
}
const segLengths = (pts: Vec3[]) => pts.slice(1).map((p, i) => norm(sub(p, pts[i])));
const polyLength = (pts: Vec3[]) => segLengths(pts).reduce((a, b) => a + b, 0);
const maxNorm = (p: Vec3) => Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
const startOn = (c: PointCharge, alpha: number, phi = 0): Vec3 =>
  add(c.pos, scale([Math.sin(alpha) * Math.cos(phi), Math.sin(alpha) * Math.sin(phi), Math.cos(alpha)], c.radius));

/**
 * Position-error budget for an adaptive integration with local tolerance `tol` per step: errors
 * add up at most linearly over the steps (field lines here are not chaotic), so a conserved
 * function G drifts by ≤ steps·tol·max|∇G|. We allow a factor 10 for the error controller's
 * safety margins. (Assumes tol is an absolute position tolerance per step, as in DOPRI codes.)
 */
const driftBudget = (line: FieldLine, pts: Vec3[], tol: number, gradBound: (p: Vec3) => number) =>
  10 * Math.max(line.count, polyLength(pts)) * tol * Math.max(...pts.map(gradBound));

describe('traceFieldLine: electric field', () => {
  it('a single charge gives straight radial lines ending at the bounds', () => {
    const c: PointCharge = { pos: [0.3, -0.2, 0.1], q: 1, radius: 0.1 };
    const src = sources([c]);
    const seeds = seedElectricLines(src, 12);
    expect(seeds.length).toBe(12);
    for (const seed of seeds) {
      expect(seed.direction).toBe(1);
      const line = traceFieldLine(src, k, seed.start, options({ direction: seed.direction }));
      const pts = pointsOf(line);
      expect(line.end).toBe('bounds');
      const n = normalize(sub(seed.start, c.pos));
      let prev = -Infinity;
      for (const p of pts) {
        const d = sub(p, c.pos);
        // F/|F| is the constant vector n̂ along the ray: every RK stage is exact, round-off only.
        expect(norm(cross(d, n))).toBeLessThanOrEqual(1e-12 * (1 + norm(d)));
        expect(dot(d, n)).toBeGreaterThan(prev);
        prev = dot(d, n);
      }
      for (const p of pts.slice(0, -1)) expect(maxNorm(p)).toBeLessThanOrEqual(10);
      expect(maxNorm(pts[pts.length - 1])).toBeGreaterThanOrEqual(10 * (1 - 1e-9));
    }
  });

  it('a uniform field gives straight lines along ±E', () => {
    const src = sources([], [], [0.3, 0.4, 0]);
    for (const direction of [1, -1] as const) {
      const pts = pointsOf(traceFieldLine(src, k, [0.5, -0.5, 1], options({ direction })));
      const e: Vec3 = [0.6 * direction, 0.8 * direction, 0];
      for (const p of pts) {
        const d = sub(p, [0.5, -0.5, 1]);
        expect(norm(cross(d, e))).toBeLessThanOrEqual(1e-12 * (1 + norm(d)));
        expect(dot(d, e)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  describe('two charges on the z-axis (axisymmetric): Ψ = Σ qᵢ·cos θᵢ is constant along every line', () => {
    // cos θᵢ = (z − zᵢ)/|p − rᵢ|. Ψ is the Stokes flux function: E·∇Ψ = 0 for charges on the axis.
    const q1: PointCharge = { pos: [0, 0, -1], q: 2, radius: 0.1 };
    const q2: PointCharge = { pos: [0, 0, 1], q: -1, radius: 0.1 };
    const cs = [q1, q2];
    const src = sources(cs);
    const Psi = (p: Vec3) => cs.reduce((s, c) => s + (c.q * (p[2] - c.pos[2])) / norm(sub(p, c.pos)), 0);
    // |∇(q·cos θ)| = |q|·sin θ/r ≤ |q|/r.
    const gradPsi = (p: Vec3) => cs.reduce((s, c) => s + Math.abs(c.q) / Math.max(norm(sub(p, c.pos)), c.radius), 0);
    // Leaving q₁ at angle α from +z: Ψ ≈ 2·cos α + 1. Lines with cos α > 0 end on q₂ (Ψ there is
    // 2 − cos β ∈ [1, 3]); lines with cos α < 0 escape (Ψ at infinity is (q₁ + q₂)·cos θ ∈ [−1, 1]).
    const deg = Math.PI / 180;
    for (const [alphaDeg, phi, end] of [
      [10, 0, 'sink'],
      [35, 0.7, 'sink'],
      [60, 2.1, 'sink'],
      [120, 0, 'bounds'],
      [150, 4, 'bounds'],
    ] as [number, number, string][]) {
      it(`α = ${alphaDeg}°: ends '${end}', Ψ conserved to the integration tolerance`, () => {
        const tol = 1e-8;
        const line = traceFieldLine(src, k, startOn(q1, alphaDeg * deg, phi), options({ tol, bounds: 10 }));
        const pts = pointsOf(line);
        expect(line.end).toBe(end);
        const psi0 = Psi(pts[0]);
        const budget = driftBudget(line, pts, tol, gradPsi);
        // Ψ is the flux function of point charges, valid outside the balls only (inside a ball
        // the field is the linear interior field); the final point may lie inside the sink.
        const outside = (p: Vec3) => cs.every((c) => norm(sub(p, c.pos)) >= c.radius * (1 - 1e-12));
        for (const p of pts.filter(outside)) expectNear(Psi(p), psi0, budget, 'Ψ along the line');
        // Lines stay in their meridional plane: the azimuth never changes (E has no φ component).
        for (const p of pts.slice(1)) {
          const r = Math.hypot(p[0], p[1]);
          if (r > 1e-6) expectNear(Math.atan2(p[1], p[0]), phi > Math.PI ? phi - 2 * Math.PI : phi, budget / r + 1e-12, 'azimuth');
        }
        if (end === 'sink') {
          // The line reaches the negative ball.
          expect(norm(sub(pts[pts.length - 1], q2.pos))).toBeLessThanOrEqual(q2.radius * (1 + 1e-6));
        }
      });
    }
  });

  it('dipole: lines from the + end are sinks at the − end; backward lines from − are sources', () => {
    const plus: PointCharge = { pos: [0.1, 0.2, -0.5], q: 1, radius: 0.08 };
    const minus: PointCharge = { pos: [0.1, 0.2, 0.5], q: -1, radius: 0.08 };
    const src = sources([plus, minus]);
    const deg = Math.PI / 180;
    // Ψ = cos θ₊ − cos θ₋; a line leaving + at angle α has Ψ ≈ 1 + cos α and reaches out to
    // r ≈ d/Ψ (d = 1): for α ≤ 140° that is < 5, inside the bounds; for α = 177° it is ~ 700.
    for (const a of [20, 60, 100, 140]) {
      const line = traceFieldLine(src, k, startOn(plus, a * deg, 1), options({ bounds: 10 }));
      expect(line.end, `α = ${a}°`).toBe('sink');
      const pts = pointsOf(line);
      expect(norm(sub(pts[pts.length - 1], minus.pos))).toBeLessThanOrEqual(minus.radius * (1 + 1e-6));
    }
    expect(traceFieldLine(src, k, startOn(plus, 177 * deg, 1), options({ bounds: 10 })).end).toBe('bounds');
    for (const a of [30, 90, 150]) {
      // From the − ball, against E (direction −1), towards the + ball. Angle measured from −z.
      const start = add(minus.pos, scale([Math.sin(a * deg), 0, -Math.cos(a * deg)], minus.radius));
      const line = traceFieldLine(src, k, start, options({ direction: -1, bounds: 10 }));
      expect(line.end, `backward α = ${a}°`).toBe('source');
      const pts = pointsOf(line);
      expect(norm(sub(pts[pts.length - 1], plus.pos))).toBeLessThanOrEqual(plus.radius * (1 + 1e-6));
    }
  });

  it('segments are tangent to the field (chord vs field direction at the chord midpoint)', () => {
    const plus: PointCharge = { pos: [0, 0, -0.5], q: 1, radius: 0.08 };
    const minus: PointCharge = { pos: [0, 0, 0.5], q: -1, radius: 0.08 };
    const src = sources([plus, minus]);
    const line = traceFieldLine(src, k, startOn(plus, 1.2, 0.3), options());
    const pts = pointsOf(line);
    for (let i = 0; i + 1 < pts.length; i++) {
      const chord = sub(pts[i + 1], pts[i]);
      const h = norm(chord);
      if (h === 0) continue;
      const mid = scale(add(pts[i], pts[i + 1]), 0.5);
      const E = electricField(src, k, mid);
      const angle = Math.atan2(norm(cross(chord, E)), dot(chord, E));
      // A chord of a smooth curve deviates from the tangent at its midpoint by
      // h²·|γ‴|/24 + (h²·κ/8)·|∇Ê|. Near point charges every derivative of the direction field
      // scales with 1/r (r = distance to the nearest charge), so the deviation is ≲ (h/r)².
      const r = Math.min(norm(sub(mid, plus.pos)), norm(sub(mid, minus.pos)));
      expect(angle, `segment ${i}, h = ${h}, r = ${r}`).toBeLessThanOrEqual((h / r) ** 2 + 1e-9);
    }
  });

  it("stops with 'length' at maxLength", () => {
    const c: PointCharge = { pos: [0, 0, 0], q: 1, radius: 0.1 };
    const line = traceFieldLine(sources([c]), k, [0.1, 0, 0], options({ maxLength: 2, bounds: 100 }));
    expect(line.end).toBe('length');
    const pts = pointsOf(line);
    const L = polyLength(pts); // the line is straight, so the polyline length is the arc length
    const hmax = Math.max(...segLengths(pts));
    expect(L).toBeGreaterThanOrEqual(2 - hmax - 1e-9);
    expect(L).toBeLessThanOrEqual(2 + hmax + 1e-9);
  });

  it("stops with 'null' at the field zero between two equal charges", () => {
    const a: PointCharge = { pos: [-1, 0, 0], q: 1, radius: 0.1 };
    const b: PointCharge = { pos: [1, 0, 0], q: 1, radius: 0.1 };
    const line = traceFieldLine(sources([a, b]), k, [-0.9, 0, 0], options());
    expect(line.end).toBe('null');
    const pts = pointsOf(line);
    // It must have reached the null at the origin (|E| ≈ |∇E|·distance there).
    expect(norm(pts[pts.length - 1])).toBeLessThan(0.01);
  });

  it("a line starting outside the cube ends 'bounds' at once, with no point behind its start", () => {
    // A ball near a face of the workspace can stick out of it, so seeds on its surface can lie
    // outside. Such a line has nothing inside the cube from its start onwards; the boundary root
    // search assumes an inside start (g(0) < 0) and, without one, lands on the face *behind* the
    // start, against the tracing direction (here at (12, −1.67, 0) for E ∝ (0.3, 1, 0)).
    const src = sources([], [], [0.3, 1, 0]);
    const start: Vec3 = [12.5, 0, 0];
    const line = traceFieldLine(src, k, start, options({ bounds: 12 }));
    expect(line.end).toBe('bounds');
    expect(line.count).toBe(1);
    expect([line.points[0], line.points[1], line.points[2]]).toEqual(start);
  });

  it('respects maxPoints', () => {
    const c: PointCharge = { pos: [0, 0, 0], q: 1, radius: 0.1 };
    const line = traceFieldLine(sources([c]), k, [0, 0.1, 0], options({ maxPoints: 5, bounds: 1e6, maxLength: 1e6 }));
    expect(line.count).toBeLessThanOrEqual(5);
  });
});

describe('traceFieldLine: magnetic field', () => {
  it('around one wire: a circle of constant ρ, counter-clockwise about +I, ending closed', () => {
    const w: Wire = { point: [0.2, -0.1, 0], dir: [0, 0, 1], current: 1, radius: 0.05 };
    const src = sources([], [w]);
    const rho0 = 0.7;
    const start: Vec3 = [0.2 + rho0, -0.1, 0.3];
    for (const direction of [1, -1] as const) {
      const tol = 1e-8;
      const line = traceFieldLine(src, k, start, options({ field: 'B', direction, tol }));
      expect(line.end).toBe('closed');
      const pts = pointsOf(line);
      const budget = driftBudget(line, pts, tol, () => 1);
      let swept = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        expectNear(Math.hypot(p[0] - 0.2, p[1] + 0.1), rho0, budget, 'ρ');
        // B has no z component for a wire along z: z stays exactly constant.
        expectNear(p[2], 0.3, 1e-14, 'z');
        if (i > 0) {
          const a = Math.atan2(p[1] + 0.1, p[0] - 0.2) - Math.atan2(pts[i - 1][1] + 0.1, pts[i - 1][0] - 0.2);
          swept += a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
        }
      }
      const hmax = Math.max(...segLengths(pts));
      // Once round: the swept angle is 2π up to at most one step, in the right-hand sense.
      expectNear(swept, direction * 2 * Math.PI, hmax / rho0 + 1e-9, 'swept angle');
      expect(norm(sub(pts[pts.length - 1], start))).toBeLessThanOrEqual(1.01 * hmax + 1e-9);
    }
  });

  it("a curved line cut short by maxLength ends 'length' at arc length maxLength", () => {
    // Circle of radius ρ₀ = 1 about a wire: |B| = μ₀I/(2πρ₀) ≈ 0.16 everywhere on it, far from
    // any null. maxLength < 2π, so the line cannot close; its end must be 'length', and the end
    // point must sit at arc length s = maxLength (dx/ds = B̂ has the arc length as parameter), i.e.
    // at swept angle maxLength/ρ₀.
    const w: Wire = { point: [0, 0, 0], dir: [0, 0, 1], current: 1, radius: 0.05 };
    const src = sources([], [w]);
    const rho0 = 1;
    const start: Vec3 = [rho0, 0, 0.3];
    const tol = 1e-8;
    for (const maxLength of [1, 3, 3.7, 5]) {
      const line = traceFieldLine(src, k, start, options({ field: 'B', tol, maxLength }));
      expect(line.end, `maxLength = ${maxLength}`).toBe('length');
      const pts = pointsOf(line);
      let swept = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = Math.atan2(pts[i][1], pts[i][0]) - Math.atan2(pts[i - 1][1], pts[i - 1][0]);
        swept += a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
      }
      // The end point is the numerical solution at s = maxLength, so its along-track error is the
      // accumulated position error, bounded by driftBudget (|∇(ρ₀·angle)| = 1 on the circle).
      // A chord-length count instead overshoots by Σ(h − chord) ≈ Σ h³/(24ρ₀²) ≈ 4e-3 at
      // maxLength = 3, three orders above this budget.
      expectNear(rho0 * swept, maxLength, driftBudget(line, pts, tol, () => 1), `arc length, maxLength = ${maxLength}`);
    }
  });

  it('two parallel wires: Σ Iᵢ·ln ρᵢ is constant along each line (2D flux function A_z)', () => {
    const w1: Wire = { point: [-1, 0, 0], dir: [0, 0, 1], current: 1, radius: 0.05 };
    const w2: Wire = { point: [1, 0, 0], dir: [0, 0, 1], current: 0.5, radius: 0.05 };
    const ws = [w1, w2];
    const src = sources([], ws);
    const rho = (p: Vec3, w: Wire) => Math.hypot(p[0] - w.point[0], p[1] - w.point[1]);
    const A = (p: Vec3) => ws.reduce((s, w) => s + w.current * Math.log(rho(p, w)), 0);
    const gradA = (p: Vec3) => ws.reduce((s, w) => s + Math.abs(w.current) / rho(p, w), 0);
    // The X-point is at x = 1/3 with A = ln(4/3) + ½·ln(2/3) ≈ 0.085. Start (−1.5, 0) has A ≈ −0.235
    // (circles wire 1 only); start (−3, 0) has A ≈ 1.386 (circles both).
    for (const start of [
      [-1.5, 0, 0.2],
      [-3, 0, -0.4],
      [1.3, 0.1, 0],
    ] as Vec3[]) {
      const tol = 1e-8;
      const line = traceFieldLine(src, k, start, options({ field: 'B', tol }));
      expect(line.end).toBe('closed');
      const pts = pointsOf(line);
      const budget = driftBudget(line, pts, tol, gradA);
      for (const p of pts) {
        expectNear(A(p), A(start), budget, 'A_z along the line');
        expectNear(p[2], start[2], 1e-14, 'z');
      }
    }
  });
});

describe('seeding', () => {
  it('seedElectricLines: count ∝ |q|, start points on the ball surfaces, direction by sign, evenly spread', () => {
    const cs: PointCharge[] = [
      { pos: [0, 0, 0], q: 1, radius: 0.1 },
      { pos: [2, 0, 0], q: -2, radius: 0.15 },
      { pos: [0, 3, 1], q: 1.5, radius: 0.2 },
      { pos: [-2, -2, 0], q: 0, radius: 0.1 },
    ];
    const seeds = seedElectricLines(sources(cs), 8);
    const per = cs.map(() => [] as Vec3[]);
    for (const s of seeds) {
      const owner = cs.findIndex((c) => Math.abs(norm(sub(s.start, c.pos)) - c.radius) <= 1e-12 * (1 + c.radius));
      expect(owner, `seed ${s.start} on a ball surface`).toBeGreaterThanOrEqual(0);
      expect(s.direction).toBe(cs[owner].q > 0 ? 1 : -1);
      per[owner].push(normalize(sub(s.start, cs[owner].pos)));
    }
    expect(per.map((p) => p.length)).toEqual([8, 16, 12, 0]);
    for (const dirs of per) {
      if (dirs.length < 2) continue;
      let minSep = Infinity;
      for (let i = 0; i < dirs.length; i++)
        for (let j = i + 1; j < dirs.length; j++) minSep = Math.min(minSep, Math.acos(Math.min(1, dot(dirs[i], dirs[j]))));
      // N evenly spread points have spacing ≈ √(4π/N); a Fibonacci lattice keeps its minimum
      // spacing above ~0.6 of that for every N.
      expect(minSep).toBeGreaterThanOrEqual(0.5 * Math.sqrt((4 * Math.PI) / dirs.length));
    }
  });

  it('seedMagneticLines: perWire start points beside each wire, whose B lines close', () => {
    const ws: Wire[] = [
      { point: [-5, 0, 0], dir: [0, 0, 1], current: 1, radius: 0.1 },
      { point: [5, 0, 0], dir: normalize([0, 1, 1]), current: -2, radius: 0.2 },
    ];
    const seeds = seedMagneticLines(sources([], ws), 6);
    expect(seeds.length).toBe(12);
    const dist = (p: Vec3, w: Wire) => {
      const d = sub(p, w.point);
      return norm(sub(d, scale(w.dir, dot(d, w.dir))));
    };
    const counts = [0, 0];
    for (const p of seeds) {
      const owner = dist(p, ws[0]) < dist(p, ws[1]) ? 0 : 1;
      counts[owner]++;
      expect(dist(p, ws[owner])).toBeGreaterThan(0);
    }
    expect(counts).toEqual([6, 6]);
    // With only wire 1 present, its seeds give closed lines.
    const single = sources([], [ws[0]]);
    for (const p of seedMagneticLines(single, 4)) {
      expect(traceFieldLine(single, k, p, options({ field: 'B', bounds: 50 })).end).toBe('closed');
    }
  });
});
