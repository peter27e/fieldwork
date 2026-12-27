import { describe, expect, it } from 'vitest';
import { add, addScaled, cross, dot, norm, normalize, normSq, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { gaussLegendre } from '../../../src/physics/core/quadrature';
import {
  angularMomentum, closedStrand, cusps, driftOf, lengthOf, nearest, openStrand, position, tangent, velocity, type Strand,
} from '../../../src/physics/strings/strand';
import { knock, MOST_ARCS, type Blow } from '../../../src/physics/strings/knock';
import { slice, Wave, waveThrough, type Arc } from '../../../src/physics/strings/wave';
import { EPS, expectNear, expectVecNear, mulberry32, randomUnitVector, sumError, uniform } from '../helpers';
import { bookError, circle, randomLoop, randomOpen, sample, seam, square } from './shapes';

/** Between the ends of an arc the directions may be off by this (contract). */
const OFF = 1e-3;

/** The solver compares two sums over every piece, to 1e-7 of its length. The better one, with 2·6 Gauss points instead of 6, is off by 2⁻¹² of that; and the reference is right to 4e-12 of the sum. */
const SUMS = (b: Blow): number => (1e-7 * 2 ** -12 + 4e-12) * (2 * b.width + norm(b.impulse));

/**
 * ∫ f over the stretch that is hit, from join to join of the two waves (f may jump there). Near a cusp X′ is short, m at its shortest, and turns round within about m/40 (the waves turn by less than 40 rad per length).
 * So from the spot where it is shortest the parts grow by a factor of two each: the nearest singularity of f is then at least twice half a part away from its middle, and 10 Gauss points are right to (2 + √3)⁻²⁰ ≈ 4e-12.
 */
function overStretch(s: Strand, t: number, b: Blow, f: (sigma: number) => number[]): number[] {
  const L = lengthOf(s);
  const P = s.left.period;
  const [lo, hi] = s.open ? [Math.max(0, b.sigma - b.width), Math.min(L, b.sigma + b.width)] : [b.sigma - b.width, b.sigma + b.width];
  const joins = [lo, hi];
  for (const [w, at] of [[s.left, -t], [s.right, t]] as const) {
    for (let i = 0; i < w.count; i++) {
      for (let x = w.start(i) + at - P * Math.floor((w.start(i) + at - lo) / P); x < hi; x += P) joins.push(x);
    }
  }
  joins.sort((x, y) => x - y);
  const { nodes, weights } = gaussLegendre(10);
  let sum: number[] = [];
  const part = (a: number, b: number): void => {
    const h = (b - a) / 2;
    for (let k = 0; k < 10; k++) sum = f(a + h * (1 + nodes[k]!)).map((v, n) => (sum[n] ?? 0) + v * h * weights[k]!);
  };
  const speed = (x: number): number => norm(tangent(s, t, x));
  for (let i = 1; i < joins.length; i++) {
    const [a, z] = [joins[i - 1]!, joins[i]!];
    if (z - a < 1e-13) continue;
    let [p, q] = [a, z];
    for (let k = 0; k < 80; k++) {
      const [u, v] = [p + (q - p) / 3, q - (q - p) / 3];
      if (speed(u) < speed(v)) q = v;
      else p = u;
    }
    const spot = (p + q) / 2;
    const m = speed(spot);
    for (const end of [a, z]) {
      let far = Math.abs(end - spot);
      const to = (d: number): number => (end < spot ? spot - d : spot + d);
      while (far > 1e-14) {
        const near = far > m / 80 ? far / 2 : 0;
        part(Math.min(to(near), to(far)), Math.max(to(near), to(far)));
        far = near;
      }
    }
  }
  return sum;
}
const bell = (b: Blow, sigma: number): number => Math.max(0, 1 - ((sigma - b.sigma) / b.width) ** 2) ** 3;

/** What the definition says: momentum taken in per length at σ, and the sums along the string. */
function expected(s: Strand, t: number, b: Blow): { across(sigma: number): Vec3; taken: Vec3; energy: number; angular: Vec3 } {
  const N = overStretch(s, t, b, (sigma) => [bell(b, sigma)])[0]!;
  const across = (sigma: number): Vec3 => {
    const j = scale(b.impulse, bell(b, sigma) / N);
    const x = tangent(s, t, sigma);
    return addScaled(j, x, -dot(j, x) / normSq(x));
  };
  const sums = overStretch(s, t, b, (sigma) => {
    const j = across(sigma);
    const v = velocity(s, t, sigma);
    return [...j, Math.sqrt(1 + 2 * dot(v, j) + normSq(j)) - 1, ...cross(position(s, t, sigma), j)];
  });
  return { across, taken: sums.slice(0, 3) as Vec3, energy: sums[3]!, angular: sums.slice(4, 7) as Vec3 };
}

const hit = (s: Strand, t: number, b: Blow): { strand: Strand; taken: Vec3 } => {
  const r = knock(s, t, b);
  if (!r) throw new Error('too many arcs');
  return r;
};
const momentum = (s: Strand): Vec3 => scale(driftOf(s), lengthOf(s));
const ring = (L: number): Strand => {
  const l = circle(0, L, 60);
  return closedStrand(l, waveThrough(Array.from({ length: 60 }, (_, i) => scale(l.arc(i).from, -1)), L));
};

describe('knock', () => {
  it('a ring at rest, hit at a right angle to its plane, takes everything in and gets longer by ∫(√(1 + j²) − 1)dσ', () => {
    const s = ring(6);
    for (const p of [0.01, 0.8, 25]) {
      const b: Blow = { sigma: 2, impulse: [0, p, 0], width: 0.7 };
      const { strand, taken } = hit(s, 0, b);
      // along the ring there is nothing of the blow, so j⊥ is a polynomial of degree 6, for which the sums are exact but for rounding
      expectVecNear(taken, b.impulse, sumError(1000) * p, 'momentum taken in');
      expectVecNear(momentum(strand), b.impulse, bookError(strand, b.impulse), 'momentum of the string');
      expectNear(lengthOf(strand) - 6, expected(s, 0, b).energy, SUMS(b), `energy, p = ${p}`);
    }
  });

  it('for any string, at any time, momentum, energy and angular momentum grow by what the definition says', () => {
    const rand = mulberry32(641);
    const strings: [string, Strand][] = [['closed', randomLoop(rand, 6)], ['drifting', randomLoop(rand, 6, [0.4, 0, -0.3])], ['open', randomOpen(rand, 4)], ['open, drifting', randomOpen(rand, 4, [0, 0.5, 0])]];
    for (const [name, s] of strings) {
      const L = lengthOf(s);
      for (let i = 0; i < 6; i++) {
        const t = uniform(rand, -5, 5);
        const b: Blow = { sigma: uniform(rand, 0, L), impulse: scale(randomUnitVector(rand), uniform(rand, 0.05, 3)), width: uniform(rand, 0.2, 1.2) };
        const { strand, taken } = hit(s, t, b);
        const want = expected(s, t, b);
        const p = norm(b.impulse);
        expectVecNear(taken, want.taken, SUMS(b), `${name}: taken`);
        expectVecNear(sub(momentum(strand), momentum(s)), taken, sumError(s.left.count) * L + bookError(strand, b.impulse), `${name}: momentum`);
        expectNear(lengthOf(strand) - L, want.energy, SUMS(b), `${name}: energy`);
        // about the place that was hit, so that the size of X does not matter. Inside an arc of the length δ the string may lie OFF·δ beside its place
        const about = position(s, t, b.sigma);
        const J = (x: Strand, now: number): Vec3 => {
          const at = sub(position(x, now, 0), about);
          const moved = x.open ? openStrand(waveFrom(x, now), at) : closedStrand(waveFrom(x, now), waveFrom(x, now, true), at);
          return angularMomentum(moved);
        };
        const before = J(s, t);
        const after = J(strand, 0);
        const turned = sub(want.angular, cross(about, want.taken));
        expectVecNear(sub(after, before), turned, OFF * b.width * (p + b.width), `${name}: angular momentum`);
      }
    }
  });

  it('the string keeps its place at that moment', () => {
    const rand = mulberry32(642);
    for (const s of [randomLoop(rand, 6), randomOpen(rand, 4)]) {
      const L = lengthOf(s);
      for (let i = 0; i < 5; i++) {
        const t = uniform(rand, -5, 5);
        const b: Blow = { sigma: uniform(rand, 0, L), impulse: scale(randomUnitVector(rand), 2), width: 0.8 };
        const { strand } = hit(s, t, b);
        for (let k = 0; k <= 60; k++) {
          // the ends of the arcs are exact; between them, less than a tenth of the width, the direction is off by OFF at most
          expect(nearest(s, t, position(strand, 0, (k * lengthOf(strand)) / 60)).distance).toBeLessThan(OFF * 0.08);
          expect(nearest(strand, 0, position(s, t, (k * L) / 60)).distance).toBeLessThan(OFF * 0.08);
        }
      }
    }
  });

  it('where it was hit, it moves with (Ẋ + j⊥)/ε', () => {
    const s = ring(6);
    const b: Blow = { sigma: 2, impulse: [0.5, 0.9, 0.2], width: 0.9 };
    const t = 0.4;
    const { strand } = hit(s, t, b);
    const { across } = expected(s, t, b);
    let sigma2 = 1.1; // the stretch begins at 2 − 0.9, where nothing has changed yet
    let sigma = 1.1;
    const h = 1.8 / 4000;
    for (let i = 0; i < 4000; i++) {
      const mid = sigma + h / 2;
      const [v, j] = [velocity(s, t, mid), across(mid)];
      const e = Math.sqrt(1 + 2 * dot(v, j) + normSq(j));
      if (i % 200 === 100) {
        // σ of the new string by the midpoint rule: off by less than 1e-6
        expectVecNear(velocity(strand, 0, sigma2 + (e * h) / 2), scale(add(v, j), 1 / e), OFF + 2e-5, `velocity at ${mid}`);
        expectVecNear(tangent(strand, 0, sigma2 + (e * h) / 2), scale(tangent(s, t, mid), 1 / e), OFF + 2e-5, `tangent at ${mid}`);
      }
      sigma += h;
      sigma2 += e * h;
    }
  });

  it('outside the stretch nothing has changed', () => {
    const rand = mulberry32(643);
    for (const s of [randomLoop(rand, 6), randomOpen(rand, 6)]) {
      const t = 1.7;
      const b: Blow = { sigma: 3, impulse: [1, 1, -1], width: 1 };
      const { strand } = hit(s, t, b);
      const more = lengthOf(strand) - lengthOf(s);
      expect(more).toBeGreaterThan(0.1);
      // where an arc begins is a sum over the lengths before it, on both strings; the waves turn by less than 40 rad per length
      const round = 40 * (sumError(s.left.count) * s.left.period + sumError(strand.left.count) * strand.left.period);
      for (let i = 0; i < 40; i++) {
        const [a, z] = [uniform(rand, 0, 2), uniform(rand, 4, 6)];
        expectVecNear(velocity(strand, 0, a), velocity(s, t, a), round, 'before it: velocity');
        expectVecNear(tangent(strand, 0, a), tangent(s, t, a), round, 'before it: tangent');
        expectVecNear(position(strand, 0, a), position(s, t, a), round, 'before it: place');
        expectVecNear(velocity(strand, 0, z + more), velocity(s, t, z), round, 'after it: velocity');
        expectVecNear(position(strand, 0, z + more), position(s, t, z), round, 'after it: place');
      }
    }
  });

  it('is again a free string: both constraints, closed, ends free', () => {
    const rand = mulberry32(644);
    for (const s of [randomLoop(rand, 6), randomOpen(rand, 4), square(1.5)]) {
      const { strand } = hit(s, 0.3, { sigma: 0.4, impulse: [0.7, 1.1, -0.4], width: 1 });
      const L = lengthOf(strand);
      for (let i = 0; i < 200; i++) {
        const [t, sigma] = [uniform(rand, 0, 20), uniform(rand, 0, L)];
        const [v, x] = [velocity(strand, t, sigma), tangent(strand, t, sigma)];
        // l and r have the length 1 to 2·EPS; what is left are the products
        expectNear(dot(v, x), 0, 8 * EPS, 'Ẋ·X′');
        expectNear(normSq(v) + normSq(x), 1, 16 * EPS, 'Ẋ² + X′²');
        // once round adds half the difference of two sums over all arcs; the place itself is one of a few such periods
        if (!strand.open) expectVecNear(position(strand, t, sigma + L), position(strand, t, sigma), 2 * sumError(strand.left.count) * (t + 2 * L), 'closed');
      }
      // σ + t and L − t from the other end are one place on the wave but for rounding, and it turns by less than 40 rad per length
      if (strand.open) expect(norm(tangent(strand, 3.3, L))).toBeLessThan(40 * sumError(strand.left.count) * strand.left.period);
    }
  });

  it('cannot be pushed along itself: a blow along a straight side does nothing', () => {
    const s = square(2);
    const { strand, taken } = hit(s, 0, { sigma: 1, impulse: [5, 0, 0], width: 0.8 });
    expect(taken).toEqual([0, 0, 0]);
    expectNear(lengthOf(strand), 8, sumError(strand.left.count) * 8, 'length');
    for (const sigma of [0.3, 1, 1.7, 5]) expectVecNear(velocity(strand, 0, sigma), [0, 0, 0], 8 * EPS, 'at rest');
    expect(strand.left.corners()).toEqual(s.left.corners());
  });

  it('a corner that is hit sends a second one the other way', () => {
    const s = square(2);
    // at t = 0.5 the corner of σ = 2 has split: the part in the right wave is at 2.5
    expect(s.right.corners()).toHaveLength(4);
    const { strand } = hit(s, 0.5, { sigma: 2.5, impulse: [0.3, 1, 0], width: 0.4 });
    expect(strand.right.corners()).toHaveLength(4);
    expect(strand.left.corners()).toHaveLength(5);
  });

  it('an open string can be hit at its very end', () => {
    const s = openStrand(circle(0, 8, 60));
    for (const sigma of [0, lengthOf(s)]) {
      const b: Blow = { sigma, impulse: [0, 1, 0], width: 0.5 };
      const { strand, taken } = hit(s, 1, b);
      expectVecNear(taken, [0, 1, 0], sumError(1000), 'at a right angle to the plane of the rod: all of it');
      expectNear(lengthOf(strand) - lengthOf(s), expected(s, 1, b).energy, SUMS(b), 'energy');
      // exactly at this moment two arcs meet at the end, and their directions may be 2·OFF apart: |½(l + r)| ≥ 1 − (2·OFF)²/8
      expectNear(norm(velocity(strand, 0, 0)), 1, OFF ** 2 / 2, 'the end still moves at c');
      expectNear(norm(velocity(strand, 0.01, 0)), 1, 8 * EPS, 'and does so to rounding just after');
    }
  });

  it('a stretch over σ = 0 of a closed string is one like any other', () => {
    const rand = mulberry32(645);
    const s = randomLoop(rand, 6);
    const b: Blow = { sigma: 0.1, impulse: [0.4, -1, 0.6], width: 0.9 };
    const { strand, taken } = hit(s, 0.8, b);
    const want = expected(s, 0.8, b);
    expectVecNear(taken, want.taken, SUMS(b), 'taken');
    expectNear(lengthOf(strand) - 6, want.energy, SUMS(b), 'energy');
    // `sigma` counts round the string: one length further on is the same spot
    const same = hit(s, 0.8, { ...b, sigma: 6.1 });
    expectVecNear(same.taken, taken, SUMS(b), 'the same blow');
  });

  it('nothing hits nothing, and a blow wider than the string hits all of it', () => {
    const s = randomLoop(mulberry32(646), 5);
    const still = hit(s, 1, { sigma: 2, impulse: [0, 0, 0], width: 1 });
    expect(still.taken).toEqual([0, 0, 0]);
    // put together again from pieces, and those were a sum over the arcs
    expectNear(lengthOf(still.strand), 5, (sumError(1000) + sumError(still.strand.left.count)) * 5, 'length');
    for (const sigma of [0, 1.9, 4]) expectVecNear(velocity(still.strand, 0, sigma), velocity(s, 1, sigma), OFF, 'as before');
    const wide = hit(s, 1, { sigma: 2, impulse: [0, 1, 0], width: 99 });
    const half = hit(s, 1, { sigma: 2, impulse: [0, 1, 0], width: 2.5 });
    // half the string on either side is the most: these are the same blow, but for the rounding of the string's length
    expectVecNear(wide.taken, half.taken, 2 * sumError(1000), 'taken');
  });

  it('works on a cusp and close to one, at that moment and shortly before and after it, for soft and hard blows', () => {
    const rand = mulberry32(647);
    let nearest = Infinity;
    for (let i = 0; i < 3; i++) {
      const s = randomLoop(rand, 5);
      const longest = Math.max(...[s.left, s.right].flatMap((w) => Array.from({ length: w.count }, (_, k) => w.arc(k).length)));
      for (const c of cusps(s).flashes) {
        for (const off of [0, 1e-12, -1e-10, 1e-9, 1e-8, -1e-7, 1e-6, 1e-4, 1e-2]) {
          const p = [0.6, 30][Math.floor(rand() * 2)]!;
          const b: Blow = { sigma: c.sigma + uniform(rand, -0.2, 0.2), impulse: scale(randomUnitVector(rand), p), width: 0.5 };
          const t = c.t + off;
          const { strand, taken } = hit(s, t, b);
          const what = `${off} after a cusp, impulse ${p}`;
          nearest = Math.min(nearest, norm(tangent(s, t, c.sigma)));
          const round = sumError(s.left.count) * 5 + bookError(strand, b.impulse);
          expectVecNear(sub(momentum(strand), momentum(s)), taken, round, `momentum, ${what}`);
          const want = expected(s, t, b);
          // the turn of j⊥ may be narrower than the smallest piece, 2⁻²⁴ of an arc: then the momentum of that piece is missed, at most its length times the largest |j|
          const tol = SUMS(b) + 2 ** -24 * longest * ((35 / 32) * p) / b.width;
          expectVecNear(taken, want.taken, tol, `taken, ${what}`);
          expectNear(lengthOf(strand) - 5, want.energy, tol, `energy, ${what}`);
          // no more energy than momentum was offered: |Ẋ| ≤ 1. That holds at every point of the sums, and the bell they add up exactly
          expect(lengthOf(strand) - 5, what).toBeLessThanOrEqual(p + round);
        }
      }
    }
    expect(nearest).toBeLessThan(1e-10);
  });

  it('right on a cusp the string has a direction too, the one it has on both sides: no arc gets needlessly short there', () => {
    // the circles meet at a join of both, or half way between two joins, where the first piece has its middle: so the spot is looked at itself
    const half = (tilt: number): Wave => waveThrough(sample((x) => seam(1, 0, 0, tilt)(x + 1 / 48), 24), 5);
    for (const s of [closedStrand(circle(0, 5, 24), circle(1.1, 5, 24)), closedStrand(half(0), half(1.1))]) {
      expect(cusps(s).flashes.length).toBeGreaterThan(0);
      for (const c of cusps(s).flashes) {
        const { strand } = hit(s, c.t, { sigma: c.sigma, impulse: [0.5, 0.2, 0.4], width: 0.5 });
        for (const w of [strand.left, strand.right]) for (let i = 0; i < w.count; i++) expect(w.arc(i).length).toBeGreaterThan(1e-5);
      }
    }
  });

  it('turns round what comes towards it: the energy goes down to nothing and up again', () => {
    // after the time s a square at rest is a single point: there every piece moves at c, the one from 0 to 2 along z: l(σ + 2) and r(σ − 2) are both that of the second side
    const s = square(2);
    const at = 1;
    expectVecNear(velocity(s, 2, at), [0, 0, 1], 8 * EPS, 'before');
    // offered in the middle: twice what it carries
    const width = 0.6;
    const impulse: Vec3 = [0, 0, -2 * (32 / 35) * width];
    const { strand, taken } = hit(s, 2, { sigma: at, impulse, width });
    expectVecNear(taken, impulse, sumError(1000) * norm(impulse), 'nothing is along the string: it has no direction there');
    // ∫|1 − 2·(1 − x²)³|dx: the sign changes at x₀² = 1 − 2^(−1/3)
    const sum = (x: number): number => x - x ** 3 + (3 / 5) * x ** 5 - x ** 7 / 7;
    const x0 = Math.sqrt(1 - 2 ** (-1 / 3));
    const energy = 2 * width * (4 * sum(x0) - 2 * x0 + 1 - 2 * sum(1));
    // Where the sign changes |…| has a corner, and pieces are halved there 24 times. Those that keep less than 1e-14 of the string's energy are left out: at most two for each halving and corner
    expectNear(lengthOf(strand) - 8, energy - 2 * width, 2 * 2 * 24 * 1e-14 * 8, 'energy');
    const middle = at - width + energy / 2;
    expectVecNear(velocity(strand, 0, middle), [0, 0, -1], 8 * EPS, 'the middle flies back');
    expect(strand.left.corners()).toHaveLength(4 + 2);
  });

  it('a blow may be as weak as it likes', () => {
    // after half of the way to the point, the sides from 1 to 2 move as one
    const s = square(2);
    const v = velocity(s, 1, 1.5);
    expectNear(norm(v), Math.SQRT1_2, 4 * EPS, 'speed');
    for (const impulse of [[0, 1e-9, 0], [3e-9, 0, 1e-9], [-1e-9, 2e-9, 5e-9], [0, 1e-13, 0]] as Vec3[]) {
      const { strand, taken } = hit(s, 1, { sigma: 1.5, impulse, width: 0.4 });
      // sums over at most 12 arcs, together 8 long
      expectVecNear(momentum(strand), taken, 12 * 8 * EPS, 'momentum');
      expectNear(lengthOf(strand) - 8, dot(v, taken), 12 * 8 * EPS, 'energy: impulse · velocity. The square of the impulse is below rounding');
    }
  });

  it('blow after blow on the same spot: the arcs, cut at each other\'s joins every time, are joined again', () => {
    const rand = mulberry32(652);
    for (let i = 0; i < 4; i++) {
      let s: Strand = i % 2 ? randomLoop(rand, 20) : randomOpen(rand, 20);
      const counts: number[] = [];
      for (let k = 0; k < 8; k++) {
        s = hit(s, 0.01, { sigma: 7, impulse: scale(randomUnitVector(rand), 0.2), width: 1.5 }).strand;
        counts.push(s.left.count, s.right.count);
      }
      expect(Math.max(...counts)).toBeLessThan(400); // at most 334; without joining up to 751
    }
  });

  it('again and again on one spot while the clock stands: only what is across the way the string ran there counts, however short X′ has become', () => {
    // Nothing moves, so all that is hit comes from a smaller and smaller bit of the ring. In the end X′ has one direction there, the tangent of the ring at that spot, and what flies at c takes in as much energy as momentum
    const start = ring(6);
    let [known, folded] = [0, 0];
    for (const [p, width] of [[0.5, 0.1], [0.5, 0.6], [3, 0.2], [6, 1.2]] as const) {
      const impulse = scale(normalize([0.3, 0.8, -0.5]), p);
      let s = start;
      for (let k = 0; k < 40; k++) {
        const sigma = 2 + (lengthOf(s) - 6) / 2;
        const { strand, taken } = hit(s, 0, { sigma, impulse, width });
        const what = `${p} over ${width}, blow ${k}`;
        expectVecNear(sub(momentum(strand), momentum(s)), taken, bookError(s, impulse) + bookError(strand, impulse), `momentum, ${what}`);
        const lengths = Array.from({ length: 41 }, (_, i) => norm(tangent(s, 0, sigma + width * (i / 20 - 1))));
        const [least, most] = [Math.min(...lengths), Math.max(...lengths)];
        if (most < 0.01 && least > 1e-8) {
          const along = tangent(start, 0, nearest(start, 0, position(s, 0, sigma)).sigma);
          const across = addScaled(impulse, along, -dot(impulse, along));
          // An arc turns by 0.2 rad at most and is off by OFF at most. Both waves are rounded off alike, so every blow leaves X′ off by that share of itself. The bit that is hit is shorter than 2·width·0.01, and the ring turns by 2π/6 per length
          const tol = ((k + 1) * (OFF / 0.2) + 2 * width * most * ((2 * Math.PI) / 6)) * p;
          expectVecNear(taken, across, tol, `taken, ${what}`);
          expectNear(lengthOf(strand) - lengthOf(s), norm(across), tol + 2 * width * most ** 2, `energy, ${what}`);
          known++;
        }
        // folded to a point, to rounding: a point has no direction
        if (most < 1e-13) {
          expectVecNear(taken, impulse, sumError(1000) * p, `all of it, ${what}`);
          folded++;
        }
        s = strand;
      }
    }
    expect(known).toBeGreaterThan(30);
    expect(folded).toBeGreaterThan(5);
  });

  it('what is still stays still: a blow along the way a piece flies turns none of its parts', () => {
    const rand = mulberry32(651);
    for (let i = 0; i < 200; i++) {
      const width = uniform(rand, 0.1, 0.7);
      const at = uniform(rand, width, 2 - width);
      const { strand } = hit(square(2), 2, { sigma: at, impulse: [0, 0, uniform(rand, -4, 4)], width });
      for (const w of [strand.left, strand.right]) {
        for (let k = 0; k < w.count; k++) expect(norm(sub(w.arc(k).to, w.arc(k).from)), `blow ${i}, arc ${k}`).toBe(0);
      }
    }
  });

  it('takes a hundred blows: the books are right, it stays a free string, and the arcs do not pile up', () => {
    const rand = mulberry32(648);
    for (const first of [randomLoop(rand, 20), randomOpen(rand, 20)]) {
      let s = first;
      let sum: Vec3 = momentum(s);
      let most = 0;
      let off = sumError(s.left.count) * lengthOf(s);
      for (let i = 0; i < 100; i++) {
        const t = uniform(rand, 0, 10);
        const b: Blow = { sigma: uniform(rand, 0, lengthOf(s)), impulse: scale(randomUnitVector(rand), uniform(rand, 0, 2)), width: uniform(rand, 0.3, 3) };
        const { strand, taken } = hit(s, t, b);
        if (i % 33 === 32) {
          // it has gained what the definition says; right at a cusp that may miss as much as above, and the lengths are sums themselves
          const longest = Math.max(...[s.left, s.right].flatMap((w) => Array.from({ length: w.count }, (_, k) => w.arc(k).length)));
          const missed = (2 ** -24 * longest * ((35 / 32) * norm(b.impulse))) / b.width;
          const round = sumError(s.left.count) * lengthOf(s) + sumError(strand.left.count) * lengthOf(strand);
          expectNear(lengthOf(strand) - lengthOf(s), expected(s, t, b).energy, SUMS(b) + missed + round, `energy of blow ${i}`);
        }
        s = strand;
        sum = add(sum, taken);
        most = Math.max(most, s.left.count, s.right.count);
        // every blow adds its own rounding
        off += bookError(s, b.impulse);
      }
      expectVecNear(momentum(s), sum, off, 'momentum');
      expect(most).toBeLessThan(1300);
      for (let i = 0; i < 100; i++) {
        const [t, sigma] = [uniform(rand, 0, 40), uniform(rand, 0, lengthOf(s))];
        const [v, x] = [velocity(s, t, sigma), tangent(s, t, sigma)];
        expectNear(dot(v, x), 0, 8 * EPS, 'Ẋ·X′');
        // once round adds half the difference of what the blows have made of both waves; the place itself is a sum over a few periods
        if (!s.open) expectVecNear(position(s, t, sigma + lengthOf(s)), position(s, t, sigma), off + sumError(most) * (t + 2 * lengthOf(s)), 'closed');
      }
    }
  });

  it('a piece that is brought to rest in energy too leaves nothing behind that a later blow could stumble over', () => {
    // half of this open string flies along x at c, in short arcs: around the place where the energy goes through zero the pieces keep less than a sum of lengths can hold
    const still = (d: Vec3, n: number): Arc[] => Array.from({ length: n }, () => ({ from: d, to: d, length: 4 / n }));
    const s = openStrand(new Wave([...still([1, 0, 0], 300), ...still([-1, 0, 0], 300)]));
    expectVecNear(velocity(s, 2, 1), [1, 0, 0], 8 * EPS, 'before');
    let now = s;
    let t = 2;
    for (const p of [-1.3, 0.9, -2.1]) {
      now = hit(now, t, { sigma: 1, impulse: [p, 0, 0], width: 0.7 }).strand;
      for (let i = 0; i < now.left.count; i++) expect(now.left.arc(i).length).toBeGreaterThan(0);
      t = 0.01;
    }
  });

  it('gives up on a string that would keep too many arcs', () => {
    // corner after corner: none can be left out, and in the stretch each wave gets those of the other as well
    const rand = mulberry32(650);
    const zigzag = (n: number): Strand => openStrand(new Wave(Array.from({ length: n }, () => randomUnitVector(rand)).map((d) => ({ from: d, to: d, length: 20 / n }))));
    const b: Blow = { sigma: 5, impulse: [0, 0.1, 0], width: 1 };
    expect(knock(zigzag(MOST_ARCS - 2), 0.003, b)).toBeNull();
    expect(knock(zigzag(MOST_ARCS / 2), 0.003, b)).not.toBeNull();
  });

  it('gives up soon on a blow that takes too many pieces', () => {
    // Folded to a line that flies along z: both waves nearly the same, and what is left between them turns this way and that, 3000 times within the stretch. To follow all of it would take a minute, and this test may run for 5 s
    const rand = mulberry32(653);
    const near = (): Vec3 => normalize(addScaled([0, 0, 1], randomUnitVector(rand), 1e-4));
    const points = Array.from({ length: 6000 }, near);
    const s = openStrand(new Wave(points.map((from, i) => ({ from, to: points[(i + 1) % 6000]!, length: 40 / 6000 }))));
    expect(knock(s, 0, { sigma: 10, impulse: [30, 0, 0], width: 10 })).toBeNull();
  });

  it('refuses a blow that is none', () => {
    const s = ring(6);
    for (const b of [{ sigma: NaN, impulse: [0, 1, 0], width: 1 }, { sigma: 1, impulse: [0, Infinity, 0], width: 1 }, { sigma: 1, impulse: [0, 1, 0], width: 0 }] as Blow[]) {
      expect(() => knock(s, 0, b)).toThrow(RangeError);
    }
  });
});

/** The waves of a string as they are at time t, begun anew: the left one from σ + t, the right one from σ − t. */
function waveFrom(s: Strand, t: number, right = false): Wave {
  const w = right ? s.right : s.left;
  return new Wave(slice(w, right ? -t : t, (right ? -t : t) + w.period));
}
