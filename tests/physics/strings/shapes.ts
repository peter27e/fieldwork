/** Curves of directions and strings for the tests of `src/physics/strings/`. */
import { add, norm, normalize, scale, type Vec3 } from '../../../src/physics/core/vec3';
import { balanced, boosted, Wave, waveThrough } from '../../../src/physics/strings/wave';
import { closedStrand, lengthOf, openStrand, type Strand } from '../../../src/physics/strings/strand';
import { randomUnitVector, sumError, uniform } from '../helpers';

export const TAU = 2 * Math.PI;

/** Goes `turns` times round the y axis while its height swings `waves` times; then tilted about x. */
export const seam = (turns: number, waves: number, height: number, tilt = 0) => (x: number): Vec3 => {
  const lon = TAU * turns * x;
  const lat = height * Math.sin(TAU * waves * x);
  const [a, b, c] = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
  return [a, b * Math.cos(tilt) - c * Math.sin(tilt), b * Math.sin(tilt) + c * Math.cos(tilt)];
};

export const sample = (f: (x: number) => Vec3, n: number): Vec3[] => Array.from({ length: n }, (_, i) => normalize(f(i / n)));

/** Points of a random smooth closed curve, off centre like one drawn by hand. The part from the harmonics stays below 0.9 of the constant part, so the direction is defined everywhere. */
export function doodle(rand: () => number, n = 90): Vec3[] {
  const parts = [1, 2, 3].map((k) => ({ k, c: scale(randomUnitVector(rand), 0.35 / k), s: scale(randomUnitVector(rand), 0.35 / k) }));
  const middle = scale(randomUnitVector(rand), 1.45);
  return sample((x) => parts.reduce<Vec3>((v, p) => add(v, add(scale(p.c, Math.cos(TAU * p.k * x)), scale(p.s, Math.sin(TAU * p.k * x)))), middle), n);
}

export const circle = (tilt: number, period: number, n = 24, turns = 1): Wave => waveThrough(sample(seam(turns, 0, 0, tilt), n), period);
export const randomWave = (rand: () => number, period: number): Wave => balanced(waveThrough(doodle(rand), period));

/** A random loop, drifting if v is given. */
export function randomLoop(rand: () => number, L: number, v?: Vec3): Strand {
  const [l, r] = [randomWave(rand, L), randomWave(rand, L)];
  const at = scale(randomUnitVector(rand), uniform(rand, 0, 2));
  return v ? closedStrand(boosted(l, v), boosted(r, v), at) : closedStrand(l, r, at);
}

export const randomOpen = (rand: () => number, L: number, v?: Vec3): Strand => {
  const l = randomWave(rand, 2 * L);
  return openStrand(v ? boosted(l, v) : l, scale(randomUnitVector(rand), uniform(rand, 0, 2)));
};

const still = (dir: Vec3, length: number): { from: Vec3; to: Vec3; length: number } => ({ from: dir, to: dir, length });
export const SIDES: Vec3[] = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];

/** A square at rest in the plane y = 0 with side s, first corner at `at`: Ẋ = 0, so l = X′ and r = −X′. */
export const square = (s: number, at: Vec3 = [0, 0, 0]): Strand =>
  closedStrand(new Wave(SIDES.map((d) => still(d, s))), new Wave(SIDES.map((d) => still(scale(d, -1), s))), at);

/**
 * Rounding in the books of a blow that made this string. Its momentum is a sum over the arcs of a wave; what it has taken in is one over the pieces of the stretch that was hit,
 * at most 701 where this bound is used (counted).
 */
export const bookError = (made: Strand, impulse: Vec3): number => sumError(made.left.count) * lengthOf(made) + sumError(1000) * norm(impulse);
