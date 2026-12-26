import { describe, expect, it } from 'vitest';
import { add, norm, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { centre, closedStrand, position } from '../../../src/physics/strings/strand';
import { levelsOf, running, runningSlope, spinOf, type Vibration } from '../../../src/physics/strings/swing';
import { diff4Vec, EPS, expectNear, expectVecNear, mulberry32, uniform } from '../helpers';
import { circle, TAU } from './shapes';

const one = (n: number, turn: 1 | -1 | 0, count = 1, side: 'left' | 'right' = 'left'): Vibration => ({ side, n, turn, count });
/** Up to eight kinds of vibration at random. */
function mixture(rand: () => number, open: boolean): Vibration[] {
  const kinds = new Map<string, Vibration>();
  for (let i = 0; i < 8; i++) {
    const v = one(1 + Math.floor(5 * rand()), ([1, -1, 0] as const)[Math.floor(3 * rand())]!, 1 + Math.floor(3 * rand()), open || rand() < 0.5 ? 'left' : 'right');
    kinds.set(`${v.side}${v.n}${v.turn}`, v);
  }
  return [...kinds.values()];
}
const at = (v: Vibration[], open: boolean, t: number, sigma: number): Vec3 => add(running(v, open, 'left', sigma + t), running(v, open, 'right', sigma - t));
const speed = (v: Vibration[], open: boolean, t: number, sigma: number): Vec3 => add(runningSlope(v, open, 'left', sigma + t), scale(runningSlope(v, open, 'right', sigma - t), -1));
/** Mean over a period with 64 even points: exact for waves up to the 63rd, and products of two overtones ≤ 5 go up to the 10th. */
const mean = (f: (u: number) => number): number => Array.from({ length: 64 }, (_, i) => f((TAU * i) / 64)).reduce((a, b) => a + b) / 64;

describe('levels and spin of a list of vibrations', () => {
  it('counts overtone times number, and turns', () => {
    const v = [one(1, 1, 2), one(3, -1), one(2, 0, 4, 'right')];
    expect(levelsOf(v)).toEqual([5, 8]);
    expect(spinOf(v)).toBe(1);
    expect(levelsOf([])).toEqual([0, 0]);
    expect(spinOf([])).toBe(0);
  });
});

describe('the classical motion that belongs to a state', () => {
  it('each wave carries the level of its vibrations: ⟨|slope|²⟩ = Σ n·count', () => {
    const rand = mulberry32(700);
    for (let i = 0; i < 40; i++) {
      const v = mixture(rand, false);
      const [N, Nt] = levelsOf(v);
      // a sum of at most 24 products of size ≤ N, each right to a few EPS
      for (const [side, level] of [['left', N], ['right', Nt]] as const) expectNear(mean((u) => norm(runningSlope(v, false, side, u)) ** 2), level, 200 * EPS * (N + Nt), side);
    }
  });

  it('the string has the angular momentum of its vibrations, open and closed', () => {
    const rand = mulberry32(701);
    for (let i = 0; i < 40; i++) {
      for (const open of [true, false]) {
        const v = mixture(rand, open);
        const t = uniform(rand, -20, 20);
        // J = 1/(2π)·∫(x·ẏ − y·ẋ)dσ over the string: 2π for a closed one, π for an open one, which is half of the mean over 2π because it lies on itself there
        const J = mean((s) => {
          const [x, w] = [at(v, open, t, s), speed(v, open, t, s)];
          return x[0] * w[1] - x[1] * w[0];
        }) * (open ? 0.5 : 1);
        const [N, Nt] = levelsOf(v);
        expectNear(J, spinOf(v), 400 * EPS * (1 + N + Nt), open ? 'open' : 'closed');
      }
    }
  });

  it('the slope is the derivative', () => {
    const rand = mulberry32(702);
    const h = 0.01;
    for (let i = 0; i < 40; i++) {
      const v = mixture(rand, i % 2 === 0);
      for (const side of ['left', 'right'] as const) {
        const u = uniform(rand, -10, 10);
        const size = v.reduce((s, x) => s + Math.sqrt((2 * x.count) / x.n), 0);
        // h⁴·n⁵/30 with n ≤ 5, and rounding
        expectVecNear(diff4Vec((x) => running(v, i % 2 === 0, side, x), u, h), runningSlope(v, i % 2 === 0, side, u), size * ((h ** 4 * 5 ** 5) / 30 + (30 * EPS) / h), side);
      }
    }
  });

  it('an open string is thrown back at its ends: right(u) = left(−u), and no tension pulls there', () => {
    const rand = mulberry32(703);
    for (let i = 0; i < 20; i++) {
      const v = mixture(rand, true);
      const [t, u] = [uniform(rand, -10, 10), uniform(rand, -10, 10)];
      expectVecNear(running(v, true, 'right', u), running(v, true, 'left', -u), 0, 'mirrored');
      for (const end of [0, Math.PI]) {
        // the arguments of the two waves differ by whole periods, up to rounding of about 20 rad·EPS, times overtone and size
        const pull = add(runningSlope(v, true, 'left', end + t), runningSlope(v, true, 'right', end - t));
        expectNear(norm(pull), 0, 2000 * EPS * (1 + levelsOf(v)[0]), 'X′ at an end');
      }
    }
  });

  it('two waves that turn the same way: a rod folded double, 2√N to each side; against each other: a ring that shrinks', () => {
    const rod = [one(1, 1), one(1, 1, 1, 'right')];
    const ring = [one(1, 1), one(1, -1, 1, 'right')];
    for (let i = 0; i < 40; i++) {
      const t = (TAU * i) / 40;
      const points = Array.from({ length: 80 }, (_, k) => at(rod, false, t, (TAU * k) / 80));
      const far = points.reduce((a, b) => (norm(b) > norm(a) ? b : a));
      // among 80 points one lies within TAU/160 of the end, where cos is 1 − x²/2
      expectNear(norm(far), 2, 2 * (TAU / 160) ** 2 / 2 + 8 * EPS, 'half length');
      for (const p of points) expectNear(p[0] * far[1] - p[1] * far[0], 0, 32 * EPS, 'on a line');
      const r = Array.from({ length: 80 }, (_, k) => norm(at(ring, false, t, (TAU * k) / 80)));
      expectNear(Math.max(...r) - Math.min(...r), 0, 32 * EPS, 'round');
    }
  });

  it('is the exact relativistic string for one overtone, with the time X⁰ = 2√N·t: the same rod as in `strand.ts`', () => {
    for (const N of [1, 3]) {
      const v = [one(1, 1, N), one(1, 1, N, 'right')];
      // the closed rod of `strand.ts`: length at rest L, half length L/(2π) = 2√N; it turns from x towards −z
      const L = 4 * Math.PI * Math.sqrt(N);
      const rod = closedStrand(circle(0, L, 48), circle(Math.PI, L, 48));
      const farthest = (p: Vec3[]): Vec3 => p.reduce((a, b) => (norm(b) > norm(a) ? b : a));
      const ends = (t: number): [Vec3, Vec3] => {
        const own = 2 * Math.sqrt(N) * t;
        const middle = centre(rod, own);
        return [farthest(Array.from({ length: 96 }, (_, k) => at(v, false, t, (TAU * k) / 96))), farthest(Array.from({ length: 96 }, (_, k) => sub(position(rod, own, (k * L) / 96), middle)))];
      };
      const angle = ([a, b]: [Vec3, Vec3]): number => Math.atan2(a[1], a[0]) - Math.atan2(-b[2], b[0]);
      const first = angle(ends(0));
      for (let i = 0; i < 24; i++) {
        const t = (TAU * i) / 24;
        const both = ends(t);
        // 96 points miss an end by at most TAU/192, and cos x ≥ 1 − x²/2
        expectNear(norm(both[0]), norm(both[1]), 2 * Math.sqrt(N) * (TAU / 192) ** 2, 'half length');
        // all points of a rod lie in one direction, whichever is the farthest. Rounding of 48 arcs, about 48·EPS·L, over the half length
        expectNear(Math.sin(angle(both) - first), 0, 1000 * EPS, 'as far round');
      }
      const fastest = Math.max(...Array.from({ length: 96 }, (_, k) => norm(speed(v, false, 0.7, (TAU * k) / 96)))) / (2 * Math.sqrt(N));
      expectNear(fastest, 1, (TAU / 192) ** 2, 'the ends move at c');
    }
  });

  it('a hidden vibration moves nothing one can see, and a turning one nothing hidden', () => {
    const rand = mulberry32(704);
    for (let i = 0; i < 20; i++) {
      const u = uniform(rand, -10, 10);
      const hidden = running([one(2, 0, 3)], false, 'left', u);
      expect([hidden[0], hidden[1]]).toEqual([0, 0]);
      expect(running([one(2, 1, 3)], false, 'left', u)[2]).toBe(0);
    }
    expect(running([], true, 'left', 1)).toEqual([0, 0, 0]);
  });

  it('writes into the vector it is given', () => {
    const out: Vec3 = [9, 9, 9];
    expect(running([one(1, 1)], false, 'left', 0.3, out)).toBe(out);
    expect(norm(out)).toBeCloseTo(1, 14);
    expect(runningSlope([one(1, 0)], false, 'left', 0.3, out)).toBe(out);
    expect([out[0], out[1]]).toEqual([0, 0]);
  });
});
