import { nextRandom, type RandomState } from '../core/random';
import type { Vec3 } from '../core/vec3';
import { radial, sphericalHarmonic, superposition, type Component, type Quantum } from './hydrogen';

/** The real factor f(r, θ) of an orbital: ψ_nlm = f·e^(i·m·φ). */
export function profile(q: Quantum, r: number, theta: number): number {
  return radial(q.n, q.l, r) * sphericalHarmonic(q.l, q.m, [Math.sin(theta), 0, Math.cos(theta)])[0];
}

const R_BINS = 2048;
const C_BINS = 1024;
/** Past r = 30·n the electron is found with a probability below 1e-10. */
const reach = (n: number): number => 30 * n;

/** Running sums of a density over equal bins, scaled to end at 1. */
function cumulative(bins: number, density: (i: number) => number): Float64Array {
  const out = new Float64Array(bins + 1);
  for (let i = 0; i < bins; i++) out[i + 1] = out[i]! + density(i);
  const total = out[bins]!;
  for (let i = 1; i <= bins; i++) out[i]! /= total;
  return out;
}

/** The place in [0, 1] where the running sum reaches u, linear inside a bin. */
function invert(sums: Float64Array, u: number): number {
  let lo = 0;
  let hi = sums.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (sums[mid]! <= u) lo = mid;
    else hi = mid;
  }
  const width = sums[hi]! - sums[lo]!;
  return (lo + (width > 0 ? (u - sums[lo]!) / width : 0.5)) / (sums.length - 1);
}

const radialCache = new Map<string, Float64Array>();
const angularCache = new Map<string, Float64Array>();

function radialSums(n: number, l: number): Float64Array {
  const key = `${n} ${l}`;
  let s = radialCache.get(key);
  if (!s) {
    const h = reach(n) / R_BINS;
    s = cumulative(R_BINS, (i) => ((i + 0.5) * h * radial(n, l, (i + 0.5) * h)) ** 2);
    radialCache.set(key, s);
  }
  return s;
}

function angularSums(l: number, m: number): Float64Array {
  const key = `${l} ${Math.abs(m)}`;
  let s = angularCache.get(key);
  if (!s) {
    s = cumulative(C_BINS, (i) => {
      const c = -1 + (2 * (i + 0.5)) / C_BINS;
      return sphericalHarmonic(l, Math.abs(m), [Math.sqrt(1 - c * c), 0, c])[0] ** 2;
    });
    angularCache.set(key, s);
  }
  return s;
}

/** Draws positions of the electron from |ψ|² (method and accuracy: docs/contracts/milestone3-physics.md). */
export class PositionSampler {
  private readonly weights: number[];

  constructor(private readonly components: readonly Component[]) {
    if (components.length === 0) throw new RangeError('PositionSampler: no state');
    this.weights = components.map((c) => c.re * c.re + c.im * c.im);
  }

  draw(t: number, rng: RandomState): Vec3 {
    const total = this.weights.reduce((a, b) => a + b, 0);
    for (;;) {
      let u = nextRandom(rng) * total;
      let k = 0;
      while (k < this.weights.length - 1 && u >= this.weights[k]!) u -= this.weights[k++]!;
      const c = this.components[k]!;
      const r = reach(c.n) * invert(radialSums(c.n, c.l), nextRandom(rng));
      const cos = -1 + 2 * invert(angularSums(c.l, c.m), nextRandom(rng));
      const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
      const phi = 2 * Math.PI * nextRandom(rng);
      const p: Vec3 = [r * sin * Math.cos(phi), r * sin * Math.sin(phi), r * cos];
      const accept = nextRandom(rng);
      if (this.components.length === 1) return p;
      const psi = superposition(this.components, t, p);
      const theta = Math.acos(cos);
      let bound = 0;
      for (let j = 0; j < this.components.length; j++) bound += this.weights[j]! * profile(this.components[j]!, r, theta) ** 2;
      if (accept * bound * this.components.length < psi[0] * psi[0] + psi[1] * psi[1]) return p;
    }
  }
}

/** Radius of the ball around the nucleus that holds the electron with probability `share`, averaged over time (states of equal l and m beat in r). */
export function radiusHolding(components: readonly Component[], share: number): number {
  const inside = (r: number): number =>
    components.reduce((s, c) => {
      const sums = radialSums(c.n, c.l);
      const x = Math.min(1, r / reach(c.n)) * R_BINS;
      const i = Math.min(R_BINS - 1, Math.floor(x));
      return s + (c.re * c.re + c.im * c.im) * (sums[i]! + (x - i) * (sums[i + 1]! - sums[i]!));
    }, 0);
  let lo = 0;
  let hi = Math.max(...components.map((c) => reach(c.n)));
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    if (inside(mid) < share) lo = mid;
    else hi = mid;
  }
  return hi;
}
