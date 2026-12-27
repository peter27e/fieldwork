import { describe, expect, it } from 'vitest';
import { add, addScaled, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../../src/physics/core/vec3';
import { integrateGL } from '../../../src/physics/core/quadrature';
import { addVelocities, gammaOf } from '../../../src/physics/relativity/lorentz';
import { apart, arcFor, arcsWith, arcWith, balanced, boosted, fitted, inStep, mirrored, slice, stretched, thinned, Turn, Wave, waveThrough, type Arc } from '../../../src/physics/strings/wave';
import { EPS, expectNear, expectVecNear, mulberry32, randomUnitVector, sumError, uniform } from '../helpers';
import { circle, doodle, sample, seam, TAU } from './shapes';

const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));

/** Random arcs with jumps between them, up to 0.4 rad and 0.05 … 0.5 long. */
function chain(rand: () => number, n: number): Wave {
  return new Wave(Array.from({ length: n }, () => {
    const from = randomUnitVector(rand);
    const side = normalize(cross(from, randomUnitVector(rand)));
    const t = uniform(rand, 0, 0.4);
    return { from, to: normalize([0, 1, 2].map((k) => from[k]! * Math.cos(t) + side[k]! * Math.sin(t)) as Vec3), length: uniform(rand, 0.05, 0.5) };
  }));
}

/** ∫ f over the period, arc by arc. 8 Gauss points per arc: the integrands are products of sines of at most 0.4 rad, so the error 0.4¹⁶/16! ≈ 2e-20 is far below rounding. */
const summed = (w: Wave, f: (u: number) => number): number =>
  Array.from({ length: w.count }, (_, i) => integrateGL(f, w.start(i), w.start(i + 1), 8)).reduce((a, b) => a + b, 0);
const vector = (f: (k: number) => number): Vec3 => [f(0), f(1), f(2)];

describe('Wave', () => {
  it('has values of length 1 everywhere', () => {
    const rand = mulberry32(601);
    for (let j = 0; j < 20; j++) {
      const w = chain(rand, 12);
      // two unit vectors and their right angle, each rounded: a few EPS
      for (let i = 0; i < 200; i++) expectNear(norm(w.value(uniform(rand, -9, 9))), 1, 8 * EPS, '|value|');
    }
  });

  it('starts and ends its arcs where they were given, and lists them again', () => {
    const w = chain(mulberry32(602), 9);
    for (let i = 0; i < w.count; i++) {
      const a = w.arc(i);
      expectVecNear(w.value(w.start(i)), a.from, 8 * EPS, `start of arc ${i}`);
      // just before the end: at most 0.4 rad per 0.05 of length, times 1e-9
      expectVecNear(w.value(w.start(i + 1) - 1e-9), a.to, 1e-8, `end of arc ${i}`);
      expectNear(w.start(i + 1) - w.start(i), a.length, 8 * EPS * w.period, 'length');
    }
    expect(w.start(w.count)).toBe(w.period);
  });

  it('turns at constant speed inside an arc', () => {
    const w = new Wave([{ from: [1, 0, 0], to: [Math.cos(1.2), 0, Math.sin(1.2)], length: 3 }]);
    for (const x of [0, 0.3, 1.1, 2.9]) expectVecNear(w.value(x), [Math.cos(0.4 * x), 0, Math.sin(0.4 * x)], 8 * EPS, `value at ${x}`);
  });

  it('integral, mean, middle and area agree with sums over the arcs', () => {
    const rand = mulberry32(603);
    for (let j = 0; j < 10; j++) {
      const w = chain(rand, 12);
      const P = w.period;
      const round = 40 * EPS; // 12 arcs and 8 points each, added up
      expectVecNear(w.integral(P), vector((k) => summed(w, (u) => w.value(u)[k]!)), round * P, 'integral');
      expectVecNear(scale(w.mean, P), w.integral(P), round * P, 'mean');
      expectVecNear(w.middle, vector((k) => summed(w, (u) => w.integral(u)[k]! - u * w.mean[k]!) / P), 2 * round * P, 'middle');
      expectVecNear(w.area, vector((k) => summed(w, (u) => cross(w.integral(u), w.value(u))[k]!)), 2 * round * P * P, 'area');
      for (let i = 0; i < 20; i++) {
        const u = uniform(rand, 0, P);
        const arc = Array.from({ length: w.count }, (_, n) => n).findLast((n) => w.start(n) <= u)!;
        const sum = vector((k) => {
          let s = integrateGL((x) => w.value(x)[k]!, w.start(arc), u, 8);
          for (let n = 0; n < arc; n++) s += integrateGL((x) => w.value(x)[k]!, w.start(n), w.start(n + 1), 8);
          return s;
        });
        expectVecNear(w.integral(u), sum, round * P, `integral to ${u}`);
      }
    }
  });

  it('repeats itself, and its integral grows by the same amount each time', () => {
    const w = chain(mulberry32(604), 7);
    const total = w.integral(w.period);
    for (const k of [-3, -1, 1, 4]) {
      for (const u of [0.11, 0.7, 1.3]) {
        // u + k·P is rounded to EPS·|k|·P; the value turns at most 8 rad per length
        expectVecNear(w.value(u + k * w.period), w.value(u), 40 * EPS * Math.abs(k) * w.period, 'value');
        expectVecNear(sub(w.integral(u + k * w.period), w.integral(u)), scale(total, k), 40 * EPS * Math.abs(k) * w.period, 'integral');
      }
    }
  });

  it('a great circle at constant speed is the formula, however few arcs it is made of', () => {
    for (const n of [3, 12, 100]) {
      const w = circle(0, 5, n);
      const k = TAU / 5;
      for (const u of [0, 0.4, 1.9, 4.8]) {
        // sums over n arcs
        expectVecNear(w.value(u), [Math.cos(k * u), 0, -Math.sin(k * u)], (n + 10) * EPS, `value, ${n} arcs`);
        expectVecNear(w.integral(u), [Math.sin(k * u) / k, 0, (Math.cos(k * u) - 1) / k], (n + 10) * EPS * 5, `integral, ${n} arcs`);
      }
      expectVecNear(w.mean, [0, 0, 0], (n + 10) * EPS, 'mean');
    }
  });

  it('stays exact where an arc hardly turns, down to not at all', () => {
    for (const t of [0, 1e-12, 1e-9, 1e-7, 1e-4]) {
      const w = new Wave([{ from: [1, 0, 0], to: [Math.cos(t), Math.sin(t), 0], length: 2 }]);
      expectNear(norm(w.value(1.3)), 1, 4 * EPS, 'length');
      // ∫₀² (cos(t·u/2), sin(t·u/2)) du to second order; the next term is t³/12 < 1e-13
      expectVecNear(w.integral(2), [2 - (t * t) / 3, t, 0], 8 * EPS + t ** 3, `integral, turn ${t}`);
    }
  });

  it('jumps: gives the value after the jump and lists it as a corner', () => {
    const w = new Wave([{ from: [1, 0, 0], to: [0, 1, 0], length: 1 }, { from: [0, 0, 1], to: [0, 1, 0], length: 2 }, { from: [0, 1, 0], to: [1, 0, 0], length: 1 }]);
    expectVecNear(w.value(1), [0, 0, 1], 2 * EPS, 'after the jump');
    expect(w.corners()).toEqual([1]);
    expect(circle(0, 1).corners()).toEqual([]);
    // two arcs that `fitted` has put 0.0315 off at worst, each to its own side, gape by 0.063: that is none
    const gaping = (gap: number): Wave => new Wave([0, gap].map((a) => ({ from: [Math.cos(a), Math.sin(a), 0], to: [Math.cos(a), Math.sin(a), 0], length: 1 })));
    expect(gaping(0.063).corners()).toEqual([]);
    expect(gaping(0.08).corners()).toEqual([0, 1]);
    // from the end of the last arc to the start of the first one is a jump like any other
    expect(new Wave([{ from: [1, 0, 0], to: [0, 1, 0], length: 1 }]).corners()).toEqual([0]);
  });

  it('made again from its arcs, as a save does it, is the same to the last bit', () => {
    const rand = mulberry32(619);
    for (let j = 0; j < 30; j++) {
      const w = j % 2 ? balanced(waveThrough(doodle(rand), uniform(rand, 1, 30))) : chain(rand, 12);
      const again = new Wave(Array.from({ length: w.count }, (_, i) => w.arc(i)));
      expect(again).toEqual(w);
      for (let i = 0; i < 20; i++) {
        const u = uniform(rand, -50, 50);
        expect(again.value(u)).toEqual(w.value(u));
        expect(again.integral(u)).toEqual(w.integral(u));
      }
    }
  });

  it('refuses what is no chain of directions', () => {
    const x: Vec3 = [1, 0, 0];
    expect(() => new Wave([])).toThrow(RangeError);
    for (const length of [0, -1, NaN, Infinity]) expect(() => new Wave([{ from: x, to: x, length }])).toThrow(RangeError);
    expect(() => new Wave([{ from: [1.1, 0, 0], to: x, length: 1 }])).toThrow(RangeError);
    expect(() => new Wave([{ from: x, to: [NaN, 0, 0], length: 1 }])).toThrow(RangeError);
    expect(() => new Wave([{ from: x, to: [-1, 0, 0], length: 1 }])).toThrow(RangeError); // which way round?
  });
});

describe('apart', () => {
  it('is the difference of the values of two arcs', () => {
    const rand = mulberry32(671);
    for (let i = 0; i < 50; i++) {
      const [a, b] = [0, 1].map(() => new Turn({ from: randomUnitVector(rand), to: randomUnitVector(rand), length: 2 })) as [Turn, Turn];
      // on one side four products of factors up to 2, on the other two values
      for (const x of [0, 0.3, 1, 2]) expectVecNear(apart(a, b, x), sub(a.value(x), b.value(x)), 16 * EPS, `at ${x}`);
    }
  });

  it('of two arcs that are nearly the same: goes on smoothly from point to point, where the difference of the values is only their rounding', () => {
    const rand = mulberry32(672);
    for (const off of [1e-4, 1e-8, 1e-12]) {
      for (let i = 0; i < 20; i++) {
        const from = randomUnitVector(rand);
        const side = normalize(cross(from, randomUnitVector(rand)));
        const t = uniform(rand, 0.3, 1);
        const to = addScaled(scale(from, Math.cos(t)), side, Math.sin(t));
        const moved = (v: Vec3): Vec3 => normalize(addScaled(v, randomUnitVector(rand), off));
        const [a, b] = [new Turn({ from, to, length: 1 }), new Turn({ from: moved(from), to: moved(to), length: 1 })];
        for (let k = 0; k < 10; k++) {
          const x = uniform(rand, 0.1, 0.9);
          const [d, e, f] = [x - 1e-8, x, x + 1e-8].map((y) => apart(a, b, y)) as [Vec3, Vec3, Vec3];
          // Over 1e-8 it is straight, but for (1e-8)² of its size. What is left is the rounding of 4 values: 4 products each, together 20 times `off` at most (the direction of the turn moves by up to 2·off/sin 0.3)
          expect(norm(sub(add(d, f), scale(e, 2))), `${off} apart`).toBeLessThan(4 * 8 * EPS * 20 * off);
        }
      }
    }
  });
});

describe('slice and mirrored', () => {
  it('a slice is the same wave between its ends, over several periods too', () => {
    const rand = mulberry32(605);
    const w = chain(rand, 8);
    for (const [u0, u1] of [[0.2, 0.25], [0.3, 2], [-1.7, w.period], [0, 2.5 * w.period], [w.start(3), w.start(5)]] as const) {
      const part = new Wave(slice(w, u0, u1));
      expectNear(part.period, u1 - u0, 40 * EPS * w.period, 'length');
      for (let i = 0; i < 30; i++) {
        const x = uniform(rand, 0, u1 - u0);
        // places are rounded to a few EPS·P, the value turns at most 8 rad per length; and a jump could lie right there, but these numbers avoid it
        expectVecNear(part.value(x), w.value(u0 + x), 200 * EPS * w.period, 'value');
        expectVecNear(part.integral(x), sub(w.integral(u0 + x), w.integral(u0)), 200 * EPS * w.period, 'integral');
      }
    }
  });

  it('a mirrored wave runs backwards', () => {
    const rand = mulberry32(606);
    const w = chain(rand, 8);
    const m = mirrored(w);
    expectNear(m.period, w.period, 8 * EPS * w.period, 'period');
    for (let i = 0; i < 40; i++) {
      const u = uniform(rand, -5, 5);
      expectVecNear(m.value(u), w.value(-u), 200 * EPS * w.period, 'value');
      expectVecNear(m.integral(u), scale(w.integral(-u), -1), 200 * EPS * w.period, 'integral');
    }
  });
});

describe('waveThrough', () => {
  it('goes through the points in turn, as fast everywhere, and closes', () => {
    const points = doodle(mulberry32(607), 40);
    const w = waveThrough(points, 3);
    expect(w.count).toBe(40);
    expectNear(w.period, 3, 60 * EPS, 'period');
    const speed = angle(points[0]!, points[1]!) / (w.start(1) - w.start(0));
    points.forEach((p, i) => {
      expectVecNear(w.arc(i).from, p, 4 * EPS, `point ${i}`);
      expectVecNear(w.arc(i).to, points[(i + 1) % 40]!, 4 * EPS, `end ${i}`);
      // angles of about 0.03 are known to EPS/0.03
      expect(angle(p, points[(i + 1) % 40]!) / w.arc(i).length / speed).toBeCloseTo(1, 12);
    });
    expect(w.corners(0.001)).toEqual([]);
  });

  it('leaves out points that repeat, and refuses what is no curve', () => {
    const [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[];
    expect(waveThrough([a!, a!, b!, c!, c!, a!], 1).count).toBe(3);
    expect(() => waveThrough([a!, a!], 1)).toThrow(RangeError);
    expect(() => waveThrough([], 1)).toThrow(RangeError);
    expect(() => waveThrough([a!, [-1, 0, 0], b!], 1)).toThrow(RangeError);
  });
});

describe('arcWith', () => {
  it('meets the integral and the length to rounding, and turns the way it is told', () => {
    const rand = mulberry32(608);
    for (let i = 0; i < 300; i++) {
      const length = uniform(rand, 0.01, 4);
      const dir = randomUnitVector(rand);
      const along = randomUnitVector(rand);
      // shares from 0.65 (nearly half a turn) up to exactly 1 (no turn)
      const share = i % 5 === 0 ? 1 : i % 5 === 1 ? 1 - 1e-12 * rand() : uniform(rand, 0.65, 1);
      const a: Arc = arcWith(scale(dir, share * length), length, along);
      expect(a.length).toBe(length);
      const w = new Wave([a]);
      // the angle is found to rounding, and the integral depends on it at most as length·angle/12
      expectVecNear(w.integral(length), scale(dir, share * length), 16 * EPS * length, `integral, share ${share}`);
      if (share < 1 - 1e-6) expect(dot(sub(a.to, a.from), along)).toBeGreaterThan(0);
    }
  });

  it('makes no turn out of the rounding of sums: where nothing turns, the arc is still', () => {
    // 1 − |integral|/length = 6·EPS would be an angle of 2·√(6·6·EPS) = 1.8e-7
    for (const k of [-6, -1, 0, 1, 6]) {
      const a = arcWith([0, 0, -3 * (1 - k * EPS)], 3, [k * EPS, 0, 0]);
      expect(norm(sub(a.to, a.from))).toBe(0);
      expectVecNear(a.from, [0, 0, -1], 2 * EPS, 'direction');
    }
    // but a wave that swings to and fro has a shorter integral for a reason, and keeps it
    const swing = new Wave([arcWith([0, 0, 1 - 1e-9], 1, [0, 0, 0])]);
    expectVecNear(swing.integral(1), [0, 0, 1 - 1e-9], 16 * EPS, 'integral');
  });

  it('refuses an integral that no arc below half a turn has', () => {
    expect(() => arcWith([0.6, 0, 0], 1, [0, 1, 0])).toThrow(RangeError); // half a turn has 2/π ≈ 0.637
    expect(() => arcWith([1.001, 0, 0], 1, [0, 1, 0])).toThrow(RangeError);
    expect(() => arcWith([NaN, 0, 0], 1, [0, 1, 0])).toThrow(RangeError);
  });
});

describe('arcsWith', () => {
  it('meets every integral that is no longer than the length, with one arc or two', () => {
    const rand = mulberry32(613);
    for (const share of [0, 1e-12, 1e-3, 0.3, 0.63, 0.8, 0.95, 1]) {
      for (let i = 0; i < 20; i++) {
        const length = uniform(rand, 1e-9, 2);
        const integral = scale(randomUnitVector(rand), share * length);
        const along = randomUnitVector(rand);
        const a = arcsWith(integral, length, along);
        expect(a).toHaveLength(share > 0.9 ? 1 : 2);
        const w = new Wave(a);
        expectNear(w.period, length, 2 * EPS * length, 'length');
        expectVecNear(w.integral(length), integral, 16 * EPS * length, `integral, share ${share}`);
        if (share < 1) expect(dot(sub(a.at(-1)!.to, a[0]!.from), along)).toBeGreaterThan(0);
      }
    }
    for (const integral of [[0, 0.5, 0], [0, 0, 0]] as Vec3[]) expectVecNear(new Wave(arcsWith(integral, 1, [0, 0, 0])).integral(1), integral, 8 * EPS, 'no direction given');
  });

  it('gives back a real jump: both values and where it is', () => {
    const rand = mulberry32(616);
    for (let i = 0; i < 40; i++) {
      const p = randomUnitVector(rand);
      const q = i < 5 ? scale(p, -1) : randomUnitVector(rand);
      const share = uniform(rand, 0.1, 0.9);
      const sum = [0, 1, 2].map((k) => share * p[k]! + (1 - share) * q[k]!) as Vec3;
      if (norm(sum) > 0.85) continue; // one arc
      const [a, b] = arcsWith(scale(sum, 3), 3, sub(q, p));
      expectVecNear(a!.from, p, 60 * EPS, 'before');
      expectVecNear(b!.from, q, 60 * EPS, 'after');
      expectNear(a!.length, 3 * share, 60 * EPS, 'where');
    }
  });
});

describe('arcFor', () => {
  const [x, y, z]: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const on = (a: number): Vec3 => [Math.cos(a), Math.sin(a), 0];
  /** An honest arc from −h to h. */
  const honest = (h: number) => ({ first: on(-h), mid: x!, last: on(h), share: 0.5, integral: scale(x!, Math.sin(h) / h), length: 1 });

  it('finds the arc of a stretch that is one, also if its middle comes earlier', () => {
    const a = arcFor(honest(0.2))!;
    expectVecNear(a.from, on(-0.2), 8 * EPS, 'from');
    expectVecNear(a.to, on(0.2), 8 * EPS, 'to');
    // the same arc, asked after a quarter of the way
    expect(arcFor({ ...honest(0.2), mid: on(-0.1), share: 0.25 })).toEqual(a);
    expect(arcFor({ ...honest(0.2), share: 0.25 })).toBeNull();
  });

  it('is null for what is none: a bend, a jump, a detour between the three values', () => {
    expect(arcFor({ ...honest(0.2), mid: normalize([1, 0, 0.01]) })).toBeNull();
    expect(arcFor({ ...honest(0.2), last: y! })).toBeNull();
    expect(arcFor({ first: x!, mid: x!, last: x!, share: 0.5, integral: scale(x!, 0.5), length: 1 })).toBeNull();
    expect(arcFor({ first: x!, mid: x!, last: x!, share: 0.5, integral: [0, 0, 0], length: 1 })).toBeNull();
    expect(arcFor({ first: x!, mid: x!, last: x!, share: 0.5, integral: scale(z!, 1), length: 1 })).toBeNull();
  });
});

describe('thinned', () => {
  it('makes one arc of many short ones, but keeps corners, integral and length', () => {
    const smooth = Array.from({ length: 60 }, (_, i) => ({ from: [Math.cos(i / 300), Math.sin(i / 300), 0] as Vec3, to: [Math.cos((i + 1) / 300), Math.sin((i + 1) / 300), 0] as Vec3, length: 0.01 }));
    // after 0.2 rad it jumps back to the start and turns on at a right angle to the first way
    const turned = smooth.map((a) => ({ ...a, from: [a.from[0]!, 0, a.from[1]!] as Vec3, to: [a.to[0]!, 0, a.to[1]!] as Vec3 }));
    const all = [...smooth, ...turned];
    const few = thinned(all);
    expect(few.length).toBeLessThan(20);
    const [a, b] = [new Wave(all), new Wave(few)];
    expect(b.corners()).toHaveLength(2);
    expectNear(b.corners()[1]!, 0.6, 200 * EPS, 'the jump is where it was');
    expectNear(b.period, 1.2, 200 * EPS, 'length');
    for (let i = 0; i < few.length; i++) expectVecNear(b.integral(b.start(i)), a.integral(b.start(i)), 200 * EPS, 'integral at a join');
    for (let u = 0.005; u < 1.2; u += 0.01) expectVecNear(b.value(u), a.value(u), 1e-12, 'they are the same circles');
  });

  it('keeps a jump even if the wave is back on the same circle after a hundredth of the length', () => {
    const on = (a: number, off = 0): Vec3 => normalize([Math.cos(a), Math.sin(a), off]);
    /** A piece of a circle, of which a short part begins or ends beside it. */
    const beside = (before: number, after: number): Arc[] => [
      { from: on(0), to: on(0.01), length: 1 }, { from: on(0.01, before), to: on(0.0101, after), length: 0.01 }, { from: on(0.0101), to: on(0.0201), length: 1 },
    ];
    expect(thinned(beside(0, 0))).toHaveLength(1);
    expect(thinned(beside(0.01, 0)).length).toBeGreaterThan(1);
    expect(thinned(beside(0, 0.01)).length).toBeGreaterThan(1);
    // and a last short part in which it turns on 15 times as fast
    expect(thinned([{ from: on(0), to: on(0.01), length: 1 }, { from: on(0.01), to: on(0.0115), length: 0.01 }])).toHaveLength(2);
  });
});

describe('inStep', () => {
  /** Two waves cut at the same places, `off` apart, the way from the one to the other the same everywhere. */
  const pair = (off: number): [Arc[], Arc[]] => {
    const curve = seam(1, 3, 0.7, 0.4);
    const points = Array.from({ length: 1001 }, (_, i) => curve(i / 1000));
    const beside = points.map((p) => normalize(addScaled(p, [0.6, 0, 0.8], off)));
    const arcs = (p: Vec3[]): Arc[] => p.slice(1).map((to, i) => ({ from: p[i]!, to, length: 0.005 }));
    return [arcs(points), arcs(beside)];
  };
  const waves = (arcs: Arc[][]): [Wave, Wave] => [new Wave(arcs[0]!), new Wave(arcs[1]!)];

  it('leaves both waves cut at the same places, and their difference is right to a share of itself, however small it is', () => {
    for (const off of [1e-3, 1e-6, 1e-9]) {
      // for a hundredth of its length the second one is somewhere else
      const [l, r] = pair(off);
      const all = [l, r.map((a, i) => (i < 500 || i >= 510 ? a : { ...a, from: scale(a.from, -1), to: scale(a.to, -1) }))];
      const few = inStep(all);
      expect(few[0]!.length).toBe(few[1]!.length);
      expect(few[0]!.length).toBeLessThan(1000 / 3);
      const [a, b] = waves(all);
      /** How far the difference is off, as a share of itself, where the second wave is next to the first. */
      const missed = ([p, q]: [Wave, Wave]): number => {
        let worst = 0;
        for (let u = 0.0021; u < 5; u += 0.01) {
          if (u > 2.5 && u < 2.55) continue;
          const was = sub(a.value(u), b.value(u));
          worst = Math.max(worst, norm(sub(sub(p.value(u), q.value(u)), was)) / norm(was));
        }
        return worst;
      };
      // an arc turns by 0.2 rad at most and is off by 1e-3 at most. Both waves are rounded off alike, so their difference is off by that share of itself; and it is one of two values, each of them rounded
      expect(missed(waves(few)), `${off} apart`).toBeLessThan(1e-3 / 0.2 + (4 * EPS) / off);
      // each on its own, they would be cut at different places from there on
      if (off < 1e-5) expect(missed(waves(all.map((w) => thinned(w)))), `${off} apart, each on its own`).toBeGreaterThan(1);
    }
  });

  it('a corner in one of the waves stays a join in both; integral and length are kept', () => {
    const [l, r] = pair(0.01);
    const turned = r.map((a, i) => (i < 500 ? a : { ...a, from: scale(a.from, -1), to: scale(a.to, -1) }));
    const few = inStep([l, turned]);
    const [[a, b], [p, q]] = [waves([l, turned]), waves(few)];
    for (const [w, was] of [[p, a], [q, b]] as const) {
      const joins = Array.from({ length: w.count }, (_, i) => w.start(i));
      // 500 lengths are added up on both sides
      expect(Math.min(...joins.map((x) => Math.abs(x - 2.5)))).toBeLessThan(sumError(1000) * 5);
      expectNear(w.period, 5, sumError(1000) * 5, 'length');
      expectVecNear(w.integral(4.9999), was.integral(4.9999), 1e-3 * 0.005 + sumError(1000) * 5, 'integral up to the last bit of the last arc');
    }
    expect(q.corners()).toContain(q.start(Array.from({ length: q.count }, (_, i) => q.start(i)).findIndex((x) => Math.abs(x - 2.5) < 1e-9)));
    expect(p.corners().some((x) => Math.abs(x - 2.5) < 1e-9)).toBe(false);
  });
});

describe('fitted', () => {
  it('gets a wave down to a number of arcs, no coarser than needed, with the same integral and length', () => {
    const w = waveThrough(doodle(mulberry32(617), 2000), 10);
    const arcs = Array.from({ length: w.count }, (_, i) => w.arc(i));
    let coarser = 0;
    for (const most of [5000, 200, 60, 30]) {
      const f = new Wave(fitted(arcs, most));
      expect(f.count).toBeLessThanOrEqual(most === 5000 ? 2000 : most);
      expectNear(f.period, 10, 2000 * EPS * 10, 'length');
      expectVecNear(f.integral(10), w.integral(10), 2000 * EPS * 10, 'integral');
      let off = 0;
      for (let i = 0; i < 1000; i++) off = Math.max(off, norm(sub(f.value(i / 100), w.value(i / 100))));
      expect(off).toBeGreaterThanOrEqual(coarser);
      // each pass may be off by 2, 4, … 2⁶ times 2.5e-4 at a join, and they add up; between the joins of arcs as short as these it is hardly more
      expect(off).toBeLessThan(0.0315);
      expect(f.corners()).toEqual([]); // the gaps at the joins are none
      coarser = off;
    }
    expect(fitted(arcs, 5000)).toBe(arcs); // few enough: as they were
  });

  it('leaves corners, however many, and large arcs that nearly come round', () => {
    const rand = mulberry32(618);
    const zigzag = Array.from({ length: 50 }, () => randomUnitVector(rand)).map((d) => ({ from: d, to: d, length: 1 }));
    expect(fitted(zigzag, 10)).toEqual(zigzag);
    const on = (deg: number): Vec3 => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0];
    const arc = (a: number, b: number, length: number): Arc => ({ from: on(a), to: on(b), length });
    // the last two begin and end close together, but after a jump: no arc below half a turn has the integral of both
    for (const large of [[arc(0, 175, 175), arc(175, 350, 175), arc(350, 360, 10)], [arc(0, 175, 175), arc(5, 6, 60)], [arc(0, 1, 60), arc(180, 5, 175)]]) {
      expect(fitted(large, 1)).toEqual(large);
    }
  });
});

describe('stretched', () => {
  it('has the period that is asked for, and the same values at the same share of it', () => {
    const w = chain(mulberry32(614), 6);
    const s = stretched(w, 10);
    expectNear(s.period, 10, 60 * EPS, 'period');
    for (const x of [0.03, 0.31, 0.77]) expectVecNear(s.value(10 * x), w.value(w.period * x), 200 * EPS, 'value');
  });
});

describe('boosted', () => {
  const cases = [0.05, 0.4, 0.9, 0.99];

  it('integral and length transform as a four-vector, at the ends of the new arcs', () => {
    const rand = mulberry32(609);
    for (const speed of cases) {
      const w = waveThrough(doodle(rand), 6);
      const v = scale(randomUnitVector(rand), speed);
      const g = gammaOf(v);
      const b = boosted(w, v);
      const place = (u: number): number => g * (u - dot(v, w.integral(u)));
      // each arc is met to rounding of its larger parts, which are γ times as large
      const round = 20 * w.count * EPS * g * 6;
      for (let i = 1; i <= b.count; i++) {
        // where the end of the new arc is in the old wave: `place` grows with u, at least as fast as 1/(2γ)
        let [lo, hi] = [0, 6];
        for (let k = 0; k < 60; k++) {
          const mid = (lo + hi) / 2;
          if (place(mid) < b.start(i)) lo = mid;
          else hi = mid;
        }
        const I = w.integral(hi);
        const k = ((g * g) / (g + 1)) * dot(v, I) - g * hi;
        expectVecNear(b.integral(b.start(i)), vector((n) => I[n]! + k * v[n]!), 2 * g * round, `integral at arc ${i}, |v| = ${speed}`);
      }
      expectNear(b.period, place(w.period), round, 'period');
    }
  });

  it('directions change as those of light do', () => {
    const rand = mulberry32(610);
    for (const speed of cases) {
      const w = waveThrough(doodle(rand), 6);
      const v = scale(randomUnitVector(rand), speed);
      const g = gammaOf(v);
      const b = boosted(w, v);
      for (let i = 0; i < 300; i++) {
        const u = uniform(rand, 0, 6);
        // the contract allows 1e-3 between the ends of arcs
        expectVecNear(b.value(g * (u - dot(v, w.integral(u)))), addVelocities(scale(v, -1), w.value(u)), 1e-3, `value, |v| = ${speed}`);
      }
    }
  });

  it('refuses frames as fast as light or nearly so', () => {
    const w = circle(0, 1);
    for (const v of [1, 1.2, 1 - 1e-8, NaN]) expect(() => boosted(w, [0, v, 0])).toThrow(RangeError);
    expect(boosted(w, [0, 1 - 1e-7, 0]).period).toBeGreaterThan(1000);
  });

  it('keeps corners as corners', () => {
    const w = new Wave([{ from: [1, 0, 0], to: [1, 0, 0], length: 1 }, { from: [0, 1, 0], to: [0, 1, 0], length: 1 }]);
    const v: Vec3 = [0.5, 0, 0];
    const b = boosted(w, v);
    expect(b.corners()).toHaveLength(2);
    const g = gammaOf(v);
    // along v the wave is shorter by γ·(1 − v), across it longer by γ
    expectNear(b.corners()[1]!, g * 0.5, 8 * EPS, 'where the corner is now');
    expectNear(b.period, g * 1.5, 8 * EPS, 'period');
  });
});

describe('balanced', () => {
  it('has the mean zero and the same period for any curve that is drawn', () => {
    const rand = mulberry32(611);
    for (let i = 0; i < 40; i++) {
      const w = waveThrough(doodle(rand), 7);
      expect(norm(w.mean)).toBeGreaterThan(0.3); // it really was off balance
      const b = balanced(w);
      expect(norm(b.mean)).toBeLessThan(b.count * EPS); // a sum over its arcs
      expectNear(b.period, 7, 2 * b.count * EPS * 7, 'period');
    }
  });

  it('works for a tiny drawing too: it is spread over the whole sphere', () => {
    const rand = mulberry32(612);
    for (const size of [0.1, 0.01, 0.002]) {
      const small = doodle(rand).map((p) => normalize([1, size * p[1]!, size * p[2]!] as Vec3));
      const b = balanced(waveThrough(small, 1));
      expect(norm(b.mean)).toBeLessThan(b.count * EPS);
      // balanced means: in every direction there is something of it on both sides
      for (let k = 0; k < 50; k++) {
        const d = randomUnitVector(rand);
        const heights = Array.from({ length: 200 }, (_, i) => dot(d, b.value(i / 200)));
        expect(Math.min(...heights)).toBeLessThan(0);
        expect(Math.max(...heights)).toBeGreaterThan(0);
      }
    }
  });

  it('turns a small circle into a great one', () => {
    const rim = (x: number): Vec3 => [Math.sin(0.3) * Math.cos(TAU * x), Math.cos(0.3), Math.sin(0.3) * Math.sin(TAU * x)];
    const b = balanced(waveThrough(sample(rim, 120), 4));
    for (let i = 0; i < 100; i++) {
      const u = (4 * i) / 100;
      // the arcs between 120 points cut the corners of the circle by 0.3·(2π/120)²/8 ≈ 1e-4, on the sphere the balance stretches by up to 1/0.15; and the contract's 1e-3
      expectNear(b.value(u)[1], 0, 1.7e-3, 'height over the equator');
    }
    // and it is passed at constant speed
    for (let i = 0; i < 20; i++) expectNear(angle(b.value(i / 5), b.value(i / 5 + 0.5)), TAU / 8, 2 * 1.7e-3, 'turn in an eighth of the period');
  });

  it('leaves a balanced wave as it is', () => {
    const w = circle(0.4, 3, 90);
    const b = balanced(w);
    for (const u of [0, 0.7, 2.2]) expectVecNear(b.value(u), w.value(u), 200 * EPS, 'value');
  });

  it('refuses a single direction, and a curve that is nearly one', () => {
    expect(() => balanced(new Wave([{ from: [0, 1, 0], to: [0, 1, 0], length: 2 }]))).toThrow(RangeError);
    const speck = doodle(mulberry32(615)).map((p) => normalize([1, 1e-5 * p[1]!, 1e-5 * p[2]!] as Vec3));
    expect(() => balanced(waveThrough(speck, 1))).toThrow(RangeError);
  });

  it('balances the baseball seam by symmetry without moving it', () => {
    const w = waveThrough(sample(seam(1, 2, 0.8), 160), 2);
    // two waves per turn: the parts cancel but for rounding
    expect(norm(w.mean)).toBeLessThan(200 * EPS);
  });
});
