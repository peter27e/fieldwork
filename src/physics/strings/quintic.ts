/** A slice of the quintic Calabi–Yau space: the surface z₁⁵ + z₂⁵ = 1 in four dimensions, in 25 pieces (docs/contracts/milestone6-physics.md). */
import type { Vec3 } from '../core/vec3';

/** [Re z₁, Im z₁, Re z₂, Im z₂] */
export type Vec4 = [number, number, number, number];

/** (a + ib)^(2/5) for a ≥ 0, turned by k fifths of a circle. */
function root(a: number, b: number, k: number): [number, number] {
  const r = Math.hypot(a, b) ** 0.4;
  const angle = 0.4 * Math.atan2(b, a) + (2 * Math.PI * k) / 5;
  return [r * Math.cos(angle), r * Math.sin(angle)];
}

export function quinticPoint(x: number, y: number, k1: number, k2: number): Vec4 {
  const [ch, sh] = [Math.cosh(x), Math.sinh(x)];
  // as a sine it is exactly 0 at the edge y = π/2, where five pieces meet
  const [cos, sin] = [Math.sin(Math.PI / 2 - y), Math.sin(y)];
  // cosh ζ = ch·cos y + i·sh·sin y and −i·sinh ζ = ch·sin y − i·sh·cos y: neither leaves the right half plane, so the roots have no jump
  return [...root(ch * cos, sh * sin, k1), ...root(ch * sin, -sh * cos, k2)];
}

export function quinticError([a, b, c, d]: Vec4): number {
  const fifth = (x: number, y: number): [number, number] => {
    const [u, v] = [x * x - y * y, 2 * x * y];
    const [p, q] = [u * u - v * v, 2 * u * v];
    return [p * x - q * y, p * y + q * x];
  };
  const [p, q] = [fifth(a, b), fifth(c, d)];
  return Math.hypot(p[0] + q[0] - 1, p[1] + q[1]);
}

export const shadow = (z: Vec4, alpha: number): Vec3 => [z[0], z[2], Math.cos(alpha) * z[1] + Math.sin(alpha) * z[3]];

export const leftOut = (z: Vec4, alpha: number): number => Math.cos(alpha) * z[3] - Math.sin(alpha) * z[1];

export function quinticTangents([a, b, c, d]: Vec4): [Vec4, Vec4] {
  const fourth = (x: number, y: number): [number, number] => {
    const [u, v] = [x * x - y * y, 2 * x * y];
    return [u * u - v * v, 2 * u * v];
  };
  // z₁⁴·dz₁ + z₂⁴·dz₂ = 0
  const [p, q] = [fourth(a, b), fourth(c, d)];
  const t: Vec4 = [-q[0], -q[1], p[0], p[1]];
  return [t, [-t[1], t[0], -t[3], t[2]]];
}

/** Pieces along k₁ and along k₂. */
const FIVE = 5;
const PIECES = FIVE * FIVE;

export function quinticNet(across: number, along: number): { z: Float64Array; at: Float64Array; index: Uint32Array; points: number; indices: number } {
  if (!Number.isSafeInteger(across) || !Number.isSafeInteger(along) || across < 2 || across % 2 !== 0 || along < 1) throw new RangeError('a net needs whole numbers of cells, an even one across');
  const row = across + 1;
  const points = row * (along + 1);
  const indices = 6 * across * along;
  const z = new Float64Array(4 * PIECES * points);
  const at = new Float64Array(2 * PIECES * points);
  const index = new Uint32Array(PIECES * indices);
  for (let piece = 0, v = 0, t = 0; piece < PIECES; piece++) {
    const first = v;
    for (let j = 0; j <= along; j++) {
      for (let i = 0; i <= across; i++, v++) {
        const [x, y] = [-1 + (2 * i) / across, (Math.PI / 2) * (j / along)];
        at.set([x, y], 2 * v);
        z.set(quinticPoint(x, y, piece % FIVE, Math.floor(piece / FIVE)), 4 * v);
      }
    }
    for (let j = 0; j < along; j++) {
      for (let i = 0; i < across; i++, t += 6) {
        const a = first + j * row + i;
        index.set([a, a + 1, a + row + 1, a, a + row + 1, a + row], t);
      }
    }
  }
  return { z, at, index, points, indices };
}

/** Things that are put together two by two. */
class Groups {
  private readonly parent: number[];
  constructor(count: number) {
    this.parent = Array.from({ length: count }, (_, i) => i);
  }
  of(i: number): number {
    while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]!]!;
    return i;
  }
  join(i: number, k: number): void {
    this.parent[this.of(i)] = this.of(k);
  }
  /** How many groups these belong to. */
  among(items: readonly number[]): number {
    return new Set(items.map((i) => this.of(i))).size;
  }
}

export function quinticTopology(pieces: number): { parts: number; holes: number; ends: number } {
  if (!Number.isSafeInteger(pieces) || pieces < 1 || pieces > PIECES) throw new RangeError(`there are 1 to ${PIECES} pieces`);
  // corners of a piece, round it: (−1, 0), (0, 0), (1, 0), (1, π/2), (0, π/2), (−1, π/2); its side s goes from corner s to the next
  const all = Array.from({ length: 6 * pieces }, (_, i) => i);
  const corners = new Groups(6 * pieces);
  const bodies = new Groups(pieces);
  const glued = new Set<number>();
  for (let p = 0; p < pieces; p++) {
    const [k1, k2] = [p % FIVE, Math.floor(p / FIVE)];
    // side 0 (y = 0, x < 0) lies on side 1 (y = 0, x > 0) of the next k₂, side 3 (y = π/2, x > 0) on side 4 (y = π/2, x < 0) of the next k₁: the outer corner on the outer one, the middle on the middle
    for (const [side, q, other, pairs] of [
      [0, k1 + FIVE * ((k2 + 1) % FIVE), 1, [[0, 2], [1, 1]]],
      [3, ((k1 + 1) % FIVE) + FIVE * k2, 4, [[3, 5], [4, 4]]],
    ] as const) {
      if (q >= pieces) continue;
      for (const [a, b] of pairs) corners.join(6 * p + a, 6 * q + b);
      bodies.join(p, q);
      glued.add(6 * p + side).add(6 * q + other);
    }
  }
  // the sides that lie on no other one form rings: the open ends
  const open = all.filter((side) => !glued.has(side));
  const rings = new Groups(6 * pieces);
  const from = (side: number): number => corners.of(side);
  const to = (side: number): number => corners.of(side % 6 === 5 ? side - 5 : side + 1);
  for (const side of open) rings.join(from(side), to(side));
  const ends = rings.among(open.map(from));
  const parts = bodies.among(all.slice(0, pieces));
  const euler = corners.among(all) - (open.length + glued.size / 2) + pieces;
  // corners − sides + pieces = 2·parts − 2·holes − ends
  return { parts, holes: (2 * parts - ends - euler) / 2, ends };
}
