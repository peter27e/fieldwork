import { describe, expect, it } from 'vitest';
import { cross, norm, normalize, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { chargeDensity, currentDensity, cutCharges, cutWires, type CrossSection } from '../../../src/physics/vectors/crossSections';
import { electricField, magneticField } from '../../../src/physics/vectors/fields';
import { curlFD, divergenceFD } from '../../../src/physics/vectors/operators';
import type { Constants, FieldSources, PointCharge, Wire } from '../../../src/physics/vectors/types';

const k: Constants = { eps0: 1.7, c: 0.8 }; // not 1, so that a forgotten constant shows
const mu = 1 / (k.eps0 * k.c * k.c);
const HALF = 12;
const src = (charges: PointCharge[], wires: Wire[] = []): FieldSources => ({ charges, wires, uniformE: [0.3, -0.2, 0.1], uniformB: [0.1, 0.4, -0.3] });
const area = (o: CrossSection['outline']): number =>
  Math.abs(o.reduce((s, [x, z], i) => { const [u, w] = o[(i + 1) % o.length]!; return s + x * w - u * z; }, 0)) / 2;
/** Distance of a point to the axis of a wire. */
const off = (w: Wire, p: Vec3): number => norm(cross(sub(p, w.point), w.dir));
// geometry in float64 with numbers up to ~30 and square roots of differences: a few thousand ε
const EXACT = 1e-11;
const H = 0.01;
// central differences of a field that is linear inside a source are exact but for rounding, ε·|F|/H·(number of terms) ≈ 10⁻¹³ relative to the density; 10⁻⁹ leaves room for the uniform part
const FD = 1e-9;

describe('charged balls cut by a plane', () => {
  const ball: PointCharge = { pos: [1, 0.4, -2], q: -3, radius: 0.5 };

  it('the outline lies on the ball and in the square, and holds the area of the circle', () => {
    const [c, ...more] = cutCharges(src([ball]), k, 0.1, HALF);
    expect(more).toEqual([]);
    for (const [x, z] of c!.outline) expect(Math.abs(norm(sub([x, 0.1, z], ball.pos)) - 0.5)).toBeLessThan(EXACT);
    // a polygon with n corners on the circle covers the share sin(2π/n)/(2π/n) of it
    const n = c!.outline.length;
    expect(n).toBeGreaterThanOrEqual(48);
    expect(area(c!.outline)).toBeCloseTo(0.16 * (n / 2) * Math.sin((2 * Math.PI) / n), 11);
    expect(norm(sub(c!.center, [1, 0.1, -2]))).toBeLessThan(EXACT);
  });

  it('the value is ρ/ε₀, and it is what the divergence of the field gives there', () => {
    const s = src([ball, { pos: [-4, 0, 3], q: 2, radius: 0.25 }]);
    const cuts = cutCharges(s, k, 0.1, HALF);
    expect(cuts.map((c) => c.value)).toEqual([
      expect.closeTo(-3 / ((4 / 3) * Math.PI * 0.125 * k.eps0), 12), expect.closeTo(2 / ((4 / 3) * Math.PI * 0.25 ** 3 * k.eps0), 11),
    ]);
    for (const c of cuts) {
      const seen = divergenceFD((q, out) => electricField(s, k, q, out), c.center, H);
      // the other ball, about 7 cm away, adds an error of H²·|E‴| ≈ 10⁻⁴·q/(4πε₀·r⁵) < 10⁻⁸
      expect(Math.abs(seen - c.value)).toBeLessThan(FD * Math.abs(c.value) + 1e-8);
      expect(c.along).toBe(false);
    }
  });

  it('a plane that passes by or only touches cuts nothing; outside the density is exactly 0', () => {
    for (const y of [-0.1, 0.9, 5]) expect(cutCharges(src([ball]), k, y, HALF)).toEqual([]);
    expect(chargeDensity(src([ball]), k, [1.6, 0.4, -2])).toBe(0);
    expect(cutCharges(src([]), k, 0, HALF)).toEqual([]);
  });

  it('where balls overlap their densities add', () => {
    const s = src([{ pos: [0, 0, 0], q: 1, radius: 1 }, { pos: [0.2, 0, 0], q: 3, radius: 1 }]);
    const one = 1 / ((4 / 3) * Math.PI * k.eps0);
    expect(cutCharges(s, k, 0, HALF).map((c) => c.value)).toEqual([expect.closeTo(4 * one, 12), expect.closeTo(4 * one, 12)]);
    expect(chargeDensity(s, k, [-0.9, 0, 0])).toBeCloseTo(one, 12);
  });

  it('a ball at the edge of the square is cut off there', () => {
    const [c] = cutCharges(src([{ pos: [HALF, 0, 0], q: 1, radius: 1 }]), k, 0, HALF);
    expect(Math.max(...c!.outline.map(([x]) => x))).toBe(HALF);
    expect(c!.center[0]).toBeLessThan(HALF);
    expect(c!.value).toBeGreaterThan(0);
  });
});

describe('wires cut by a plane', () => {
  const make = (dir: Vec3, point: Vec3 = [1, 0, 2], current = 5): Wire => ({ point, dir: normalize(dir), current, radius: 0.3 });

  it('the outline lies on the wire: a circle for an upright one, an ellipse R by R/|d_y| for a slanted one', () => {
    for (const dir of [[0, 1, 0], [0, -1, 0], [1, 2, 0.5], [3, 1, -2]] as Vec3[]) {
      const w = make(dir);
      const [c, ...more] = cutWires(src([], [w]), k, 0.7, HALF);
      expect(more).toEqual([]);
      for (const [x, z] of c!.outline) expect(Math.abs(off(w, [x, 0.7, z]) - 0.3), `${dir}`).toBeLessThan(EXACT);
      const n = c!.outline.length;
      expect(area(c!.outline)).toBeCloseTo(((0.09 / Math.abs(w.dir[1])) * n * Math.sin((2 * Math.PI) / n)) / 2, 10);
      expect(off(w, c!.center)).toBeLessThan(EXACT);
      expect(c!.center[1]).toBe(0.7);
    }
  });

  it('the value is (μ₀·J)·ŷ, and it is what the curl of the field gives there', () => {
    for (const dir of [[0, 1, 0], [0, -1, 0], [1, 2, 0.5], [3, 1, -2]] as Vec3[]) {
      const w = make(dir);
      const s = src([], [w]);
      const [c] = cutWires(s, k, 0.7, HALF);
      const J = (mu * 5) / (Math.PI * 0.09);
      expect(c!.value).toBeCloseTo(J * w.dir[1], 10);
      const seen = curlFD((q, out) => magneticField(s, k, q, out), c!.center, H);
      const want = currentDensity(s, k, c!.center);
      expect(norm(sub(seen, want))).toBeLessThan(FD * J);
      expect(c!.along).toBe(false);
    }
  });

  it('a level wire in the plane is a strip across the square: its curl lies in the plane', () => {
    const w = make([1, 0, 1]);
    const [c] = cutWires(src([], [w]), k, 0.1, HALF);
    expect(c!.along).toBe(true);
    expect(c!.value).toBe(0);
    // on the surface of the wire, or cut off at the edge of the square
    for (const [x, z] of c!.outline) {
      const edge = Math.max(Math.abs(x), Math.abs(z));
      expect(edge).toBeLessThanOrEqual(HALF);
      expect(Math.abs(off(w, [x, 0.1, z]) - 0.3) < EXACT || edge === HALF).toBe(true);
    }
    expect(off(w, c!.center)).toBeLessThan(0.3);
    expect(norm(currentDensity(src([], [w]), k, c!.center))).toBeCloseTo((mu * 5) / (Math.PI * 0.09), 10);
    // above or below the plane it does not show
    expect(cutWires(src([], [w]), k, 0.3, HALF)).toEqual([]);
    expect(cutWires(src([], [w]), k, -2, HALF)).toEqual([]);
  });

  it('an almost level wire stays finite; one that meets the plane outside the square is left out', () => {
    const w = make([1, 1e-5, 0], [0, 0, 0]);
    const [c] = cutWires(src([], [w]), k, 0, HALF);
    expect(c!.outline.flat().every((x) => Number.isFinite(x) && Math.abs(x) <= HALF)).toBe(true);
    expect(area(c!.outline)).toBeGreaterThan(0.98 * 24 * 0.6);
    expect(cutWires(src([], [make([0, 1, 0], [HALF + 1, 0, 0])]), k, 0, HALF)).toEqual([]);
  });

  it('outside every wire μ₀·J is exactly 0; a wire without a current shows 0', () => {
    expect(currentDensity(src([], [make([0, 1, 0])]), k, [1.4, 0, 2])).toEqual([0, 0, 0]);
    expect(cutWires(src([], [make([0, 1, 0], [0, 0, 0], 0)]), k, 0, HALF)[0]!.value).toBe(0);
  });
});
