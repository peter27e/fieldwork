import { describe, expect, it } from 'vitest';
import { convexFaces, type Plane } from '../../src/physics/core/convex';
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';
import { mulberry32 } from './helpers';

const cube: Plane[] = ([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as Vec3[]).map((n) => ({ n, w: 1 }));
type Faces = ReturnType<typeof convexFaces>;
/** Six times the volume, from tetrahedra to the origin: positive only if the corners go round against the clock seen from outside. */
const volume = (faces: Faces): number => faces.reduce((sum, { corners: c }) => {
  for (let i = 2; i < c.length; i++) sum += dot(c[0]!, cross(c[i - 1]!, c[i]!));
  return sum;
}, 0) / 6;
/** Corners, edges, faces, with corners that lie on one spot counted once. */
function count(faces: Faces): [number, number, number] {
  const seen: Vec3[] = [];
  for (const f of faces) for (const c of f.corners) if (!seen.some((s) => norm(sub(s, c)) < 1e-9)) seen.push(c);
  return [seen.length, faces.reduce((n, f) => n + f.corners.length, 0) / 2, faces.length];
}

describe('a body cut out by planes', () => {
  it('cube: six squares, volume 8', () => {
    const faces = convexFaces(cube);
    expect(count(faces)).toEqual([8, 12, 6]);
    expect(volume(faces)).toBeCloseTo(8, 12);
    for (const f of faces) for (const c of f.corners) expect(Math.abs(dot(cube[f.plane]!.n, c) - 1)).toBeLessThan(1e-12);
  });

  it('cube with its corners cut off: eight triangles, six octagons', () => {
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): Plane => ({ n: normalize([x, y, z]), w: 2.5 / Math.sqrt(3) }))));
    const faces = convexFaces([...cube, ...corners]);
    expect(count(faces)).toEqual([24, 36, 14]);
    // each cut takes a corner with three edges of 1/2: volume (1/2)³/6
    expect(volume(faces)).toBeCloseTo(8 - 8 / 48, 12);
  });

  it('leaves out planes that touch nothing, or only an edge or a corner', () => {
    const more: Plane[] = [{ n: normalize([1, 1, 0]), w: 3 }, { n: normalize([1, 1, 0]), w: Math.SQRT2 }, { n: normalize([1, 1, 1]), w: Math.sqrt(3) }];
    const faces = convexFaces([...cube, ...more]);
    expect(faces.map((f) => f.plane)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(volume(faces)).toBeCloseTo(8, 12);
    expect(convexFaces([...more, ...cube]).map((f) => f.plane)).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('takes a plane that is given twice only once', () => {
    const faces = convexFaces([...cube, cube[2]!, { n: [1, 0, 0], w: 1 + 1e-13 }]);
    expect(faces.map((f) => f.plane)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(volume(faces)).toBeCloseTo(8, 12);
  });

  it('any planes around a ball: closed, convex, and outside of it', () => {
    const rand = mulberry32(5);
    for (let k = 0; k < 10; k++) {
      const planes = [...cube.map((p) => ({ ...p, w: 1.4 })), ...Array.from({ length: 30 }, (): Plane => {
        const z = 2 * rand() - 1;
        const a = 2 * Math.PI * rand();
        return { n: [Math.sqrt(1 - z * z) * Math.cos(a), Math.sqrt(1 - z * z) * Math.sin(a), z], w: 1 + 0.2 * rand() };
      })];
      const faces = convexFaces(planes);
      const [v, e, f] = count(faces);
      expect(v - e + f, `body ${k}`).toBe(2);
      for (const { corners } of faces) for (const c of corners) for (const p of planes) expect(dot(p.n, c)).toBeLessThan(p.w + 1e-9);
      expect(volume(faces)).toBeGreaterThan((4 / 3) * Math.PI);
      // the areas of a closed body, as arrows, add up to nothing
      const sum = faces.reduce((s: Vec3, { corners: c }) => {
        for (let i = 2; i < c.length; i++) s = add(s, scale(cross(sub(c[i - 1]!, c[0]!), sub(c[i]!, c[0]!)), 0.5));
        return s;
      }, [0, 0, 0]);
      expect(norm(sum)).toBeLessThan(1e-9);
    }
  });

  it('refuses planes that leave the body open', () => {
    expect(() => convexFaces(cube.slice(1))).toThrow(RangeError);
    expect(() => convexFaces([])).toThrow(RangeError);
  });
});
