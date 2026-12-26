import { describe, expect, it } from 'vitest';
import { cross, dot, norm, normalize, scale, sub, type Vec3 } from '../../src/physics/core/vec3';
import { gammaOf } from '../../src/physics/relativity/lorentz';
import { centre, cusps, driftOf, lengthOf, periodOf, position, velocity } from '../../src/physics/strings/strand';
import {
  MOTION_CHALLENGES, MOTION_PRESETS, MOTION_PRESET_ORDER, pointsOf, SLIDERS, strandOf, TRACE_POINTS, traced, type Curve, type MotionExperiment,
} from '../../src/modes/strings/sim/motionModel';
import { EPS, expectNear, expectVecNear, mulberry32, randomUnitVector, uniform } from '../physics/helpers';

const DEG = Math.PI / 180;
const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));
const curve = (c: Partial<Curve>): Curve => ({ turns: 1, waves: 0, height: 0, tilt: 0, drawn: null, corners: false, ...c });
/** A closed line round a random middle, `size` radians away from it, wobbling; `n` places on it, not evenly spaced, and a hand that shakes by `jitter`. */
function stroke(rand: () => number, size: number, n: number, jitter: number, upTo = 0.96): { ideal: (x: number) => Vec3; points: Vec3[] } {
  const m = randomUnitVector(rand);
  const e = normalize(cross(m, randomUnitVector(rand)));
  const f = cross(m, e);
  const phase = uniform(rand, 0, 6);
  const ideal = (x: number): Vec3 => {
    const a = 2 * Math.PI * x;
    const r = size * (1 + 0.25 * Math.sin(2 * a + phase));
    return [0, 1, 2].map((k) => Math.cos(r) * m[k]! + Math.sin(r) * (Math.cos(a) * e[k]! + Math.sin(a) * f[k]!)) as Vec3;
  };
  const points = Array.from({ length: n }, (_, i) => {
    const x = (upTo * (i + 0.4 * Math.sin(i))) / n;
    return normalize(sub(ideal(Math.max(0, x)), scale(randomUnitVector(rand), jitter)));
  });
  return { ideal, points };
}

describe('curves from sliders', () => {
  it('times round, waves, height and tilt are what they say', () => {
    for (const turns of [1, 2, 3]) for (const waves of [1, 2, 5]) for (const height of [10, 54, 80]) {
      const p = pointsOf(curve({ turns, waves, height }));
      // round the y axis: the longitude goes up by 360° per turn
      let round = 0;
      let ups = 0;
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length]!;
        round += Math.atan2(a[2] * b[0] - a[0] * b[2], a[0] * b[0] + a[2] * b[2]);
        if (a[1] <= 1e-12 && b[1] > 1e-12) ups++;
      });
      expectNear(round, 2 * Math.PI * turns, 1e-9, 'round');
      expect(ups).toBe(waves);
      // at worst the highest point lies half a step beside a point: 1 − cos(π·waves/points)
      expectNear(Math.max(...p.map((a) => Math.asin(a[1]))) / DEG, height, height * 0.5 * (Math.PI * waves / p.length) ** 2 + 1e-9, 'height');
    }
    const flat = pointsOf(curve({ turns: 2, waves: 3, height: 40 }));
    const tilted = pointsOf(curve({ turns: 2, waves: 3, height: 40, tilt: 35 }));
    const [c, s] = [Math.cos(35 * DEG), Math.sin(35 * DEG)];
    flat.forEach((a, i) => expectVecNear(tilted[i]!, [a[0], a[1] * c - a[2] * s, a[1] * s + a[2] * c], 8 * EPS, 'turned about x'));
  });
});

describe('curves drawn by hand', () => {
  it('a shaky line that does not quite close becomes a smooth closed one near it, evenly divided, in tenths of a degree', () => {
    const rand = mulberry32(701);
    for (let i = 0; i < 40; i++) {
      const { ideal, points } = stroke(rand, uniform(rand, 0.3, 1.2), 60 + (i % 7) * 100, 0.01);
      const drawn = traced(points)!;
      expect(drawn).toHaveLength(2 * TRACE_POINTS);
      expect(drawn.every(Number.isInteger)).toBe(true);
      const p = pointsOf(curve({ drawn }));
      expect(p).toHaveLength(TRACE_POINTS);
      const fine = Array.from({ length: 2000 }, (_, k) => ideal(k / 2000));
      // off by the shaking (0.01), by the open 4 % of up to 6.2 that are bridged straight (0.25²/8 = 0.008) and at bends by the smoothing (twice 0.1²/4 = 0.005)
      for (const x of p) expect(Math.min(...fine.map((y) => norm(sub(x, y))))).toBeLessThan(0.023);
      // tenths of a degree: each point is off by up to 0.0012, the difference of two steps by four times that
      const steps = p.map((x, k) => angle(x, p[(k + 1) % p.length]!));
      expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.005);
      // and it runs the way it was drawn
      const area = p.reduce<Vec3>((v, x, k) => { const c = cross(x, p[(k + 1) % p.length]!); return [v[0] + c[0], v[1] + c[1], v[2] + c[2]]; }, [0, 0, 0]);
      const meant = fine.reduce<Vec3>((v, x, k) => { const c = cross(x, fine[(k + 1) % fine.length]!); return [v[0] + c[0], v[1] + c[1], v[2] + c[2]]; }, [0, 0, 0]);
      expect(dot(area, meant)).toBeGreaterThan(0);
    }
  });

  it('refuses what is no line: nothing, a click, a tremble on the spot, no numbers', () => {
    const p = normalize([1, 2, 3]);
    expect(traced([])).toBeNull();
    expect(traced([p])).toBeNull();
    expect(traced([p, p, p, p])).toBeNull();
    expect(traced(stroke(mulberry32(702), 0.02, 50, 0).points)).toBeNull();
    expect(traced([p, [NaN, 0, 1], [0, 1, 0], [0, 0, 1]])).toBeNull();
    expect(traced([p, [0, 0, 0], [0, 1, 0], [0, 0, 1]])).toBeNull();
  });

  it('a hand that rests somewhere on its way and trembles there leaves no trace of it', () => {
    const rand = mulberry32(704);
    const { ideal, points } = stroke(rand, 0.8, 200, 0);
    const rest = Array.from({ length: 3000 }, () => normalize(sub(points[90]!, scale(randomUnitVector(rand), 0.01))));
    const p = pointsOf(curve({ drawn: traced([...points.slice(0, 90), ...rest, ...points.slice(90)]) }));
    const fine = Array.from({ length: 2000 }, (_, k) => ideal(k / 2000));
    for (const x of p) expect(Math.min(...fine.map((y) => norm(sub(x, y))))).toBeLessThan(0.023);
    // and the drawn line is still held evenly, all the way round
    for (const y of fine) expect(Math.min(...p.map((x) => norm(sub(x, y))))).toBeLessThan((0.8 * 1.25 * 2 * Math.PI) / TRACE_POINTS);
  });

  it('a ring has to be about 5° wide to be a curve', () => {
    // the ring is up to a quarter wider and narrower than its size
    for (let seed = 710; seed < 730; seed++) {
      expect(traced(stroke(mulberry32(seed), 0.06, 80, 0).points), `${seed}, small`).toBeNull();
      expect(traced(stroke(mulberry32(seed), 0.12, 80, 0).points), `${seed}, large`).not.toBeNull();
    }
  });

  it('there and back on the same line is a curve as well', () => {
    const there = Array.from({ length: 40 }, (_, i): Vec3 => [Math.cos(i / 40), Math.sin(i / 40), 0]);
    const drawn = traced([...there, ...there.toReversed()])!;
    const s = strandOf({ ...MOTION_PRESETS.circles!, left: curve({ drawn }) });
    expect(lengthOf(s)).toBeCloseTo(MOTION_PRESETS.circles!.length, 9);
  });
});

/** Every rule a string of this scene has to follow, whatever it is made of. */
function expectSound(e: MotionExperiment, name: string): void {
  const s = strandOf(e);
  const v = scale(e.heading, e.speed);
  const g = gammaOf(v);
  const L = lengthOf(s);
  // rounding of sums over up to 1000 arcs, blown up by γ² ≤ 5.3
  const tol = 1000 * 6 * EPS * L;
  expect(s.open, name).toBe(e.open);
  expectNear(L, g * e.length, tol, `${name}: energy γ·L`);
  expectVecNear(driftOf(s), v, 1000 * 6 * EPS, `${name}: velocity`);
  const T = e.start * periodOf(s);
  expectVecNear(centre(s, T), [0, 0, 0], tol, `${name}: begins in the middle`);
  for (let i = 0; i < 20; i++) {
    const [t, sigma] = [T + 0.37 * i, (L * i) / 20];
    if (!e.open) expectVecNear(position(s, t, sigma + L), position(s, t, sigma), tol, `${name}: closed`);
    expect(norm(velocity(s, t, sigma)), name).toBeLessThanOrEqual(1 + 8 * EPS);
  }
}

describe('strings of a setup', () => {
  it('every preset and challenge closes, begins in the middle, has its energy and its velocity', () => {
    expect(Object.keys(MOTION_PRESETS).sort()).toEqual([...MOTION_PRESET_ORDER].sort());
    for (const [name, e] of [...Object.entries(MOTION_PRESETS), ...Object.entries(MOTION_CHALLENGES)]) expectSound(e, name);
  });

  it('so does any other: sliders at their ends, drawn curves, open, flying', () => {
    const rand = mulberry32(703);
    const end = (id: keyof typeof SLIDERS): number => SLIDERS[id][rand() < 0.5 ? 0 : 1];
    for (let i = 0; i < 60; i++) {
      const some = (): Curve => (i % 3 === 0 ? curve({ drawn: traced(stroke(rand, uniform(rand, 0.1, 1.4), 80, 0.01).points) }) : curve({ turns: end('turns'), waves: end('waves'), height: end('height'), tilt: end('tilt') }));
      const speed = i % 2 ? uniform(rand, 0, SLIDERS.speed[1]) : 0;
      expectSound({ open: i % 4 === 1, length: end('length'), tension: 1, speed, heading: randomUnitVector(rand), start: rand(), left: some(), right: some() }, `string ${i}`);
    }
  });

  it('the presets show what they promise', () => {
    const of = (id: string) => { const e = MOTION_PRESETS[id]!; return { e, s: strandOf(e), T: e.start * periodOf(strandOf(e)) }; };
    const fastest = (id: string, share = 1): number => {
      const { s } = of(id);
      let v = 0;
      for (let i = 0; i < 100; i++) for (let k = 0; k < 100; k++) v = Math.max(v, norm(velocity(s, (i / 100) * periodOf(s), ((k + 0.5) / 100) * share * lengthOf(s))));
      return v;
    };
    // two circles that cross at a right angle: at two opposite directions, each once per period
    expect(cusps(of('circles').s).flashes).toHaveLength(2);
    // the ring begins at its largest: round, at rest, and is a point a quarter of a turn of the waves later, when all of it moves at c
    const ring = of('ring');
    for (let i = 0; i < 8; i++) {
      expectNear(norm(position(ring.s, ring.T, (i * ring.e.length) / 8)), ring.e.length / (2 * Math.PI), 1e-9, 'round');
      expectNear(norm(velocity(ring.s, ring.T, (i * ring.e.length) / 8)), 0, 1e-9, 'at rest');
      expectNear(norm(position(ring.s, ring.T + ring.e.length / 4, (i * ring.e.length) / 8)), 0, 1e-9, 'a point');
    }
    // the rod is straight and turns: its two folds, opposite each other, always at c
    const rod = of('rod');
    for (const t of [0, 1.3, 4]) {
      // X = (L/2π)·cos(2πσ/L + phase) along a direction that turns: the folds are where that is ±1, a quarter of the string away from where it is 0
      const p = Array.from({ length: 1000 }, (_, k) => (k * rod.e.length) / 1000);
      const fold = p.reduce((a, b) => (norm(position(rod.s, rod.T + t, b)) > norm(position(rod.s, rod.T + t, a)) ? b : a));
      const far = position(rod.s, rod.T + t, fold);
      expectNear(norm(far), rod.e.length / (2 * Math.PI), 1e-4, 'half its length');
      for (const x of [fold, fold + rod.e.length / 2]) expect(norm(velocity(rod.s, rod.T + t, x))).toBeGreaterThan(1 - 1e-4);
      for (const x of p) expectNear(norm(cross(position(rod.s, rod.T + t, x), normalize(far))), 0, 1e-9, 'straight');
    }
    // the open rod: X = (L/π)·cos(πσ/L) along a direction that turns
    const open = of('openRod');
    expectNear(norm(position(open.s, open.T, 0)), open.e.length / Math.PI, 1e-9, 'half its length');
    expectNear(norm(position(open.s, open.T, open.e.length / 2)), 0, 1e-9, 'its middle');
    // the square has four straight sides at the start, at rest
    const square = of('square');
    for (let i = 0; i < 4; i++) {
      const [a, m, b] = [0, 0.5, 1].map((x) => position(square.s, square.T, ((i + x) * square.e.length) / 4)) as [Vec3, Vec3, Vec3];
      expectNear(norm(sub(b, a)), square.e.length / 4, 1e-9, 'side');
      expectNear(norm(sub(m, scale([a[0] + b[0], a[1] + b[1], a[2] + b[2]], 0.5))), 0, 1e-9, 'straight');
      expectNear(norm(velocity(square.s, square.T, ((i + 0.5) * square.e.length) / 4)), 0, 4 * EPS, 'at rest');
    }
    expect(cusps(of('smooth').s)).toEqual({ flashes: [], lasting: false });
    expect(fastest('smooth')).toBeLessThan(0.9999);
    expect(cusps(of('whip').s).flashes.length).toBeGreaterThan(0);
    expect(of('flying').e.speed).toBeGreaterThan(0.3);
  });
});
