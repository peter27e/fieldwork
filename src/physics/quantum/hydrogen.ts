/**
 * Bound states of hydrogen in closed form (Hartree units, a fixed nucleus of charge 1 at the origin, no spin, no relativity).
 * Everything here is evaluated, not integrated in time: a superposition only turns the phases of its components.
 */
import type { Vec3 } from '../core/vec3';
import { gaussLegendre } from '../core/quadrature';

export const MAX_N = 7;

export interface Quantum {
  n: number;
  l: number;
  m: number;
}

/** A state and its complex amplitude at t = 0. */
export interface Component extends Quantum {
  re: number;
  im: number;
}

type Complex = [number, number];

function check(n: number, l = 0, m = 0): void {
  if (![n, l, m].every(Number.isInteger) || n < 1 || n > MAX_N || l < 0 || l >= n || Math.abs(m) > l) {
    throw new RangeError(`hydrogen: no state n = ${n}, l = ${l}, m = ${m} (1 ≤ n ≤ ${MAX_N}, 0 ≤ l < n, |m| ≤ l)`);
  }
}

export function hydrogenEnergy(n: number): number {
  check(n);
  return -0.5 / (n * n);
}

/** a!/b! for whole numbers. */
function factorialRatio(a: number, b: number): number {
  let r = 1;
  for (let k = b + 1; k <= a; k++) r *= k;
  for (let k = a + 1; k <= b; k++) r /= k;
  return r;
}

/** R_nl = √((2/n)³·(n−l−1)!/(2n·(n+l)!))·e^(−ρ/2)·ρ^l·L(ρ), ρ = 2r/n, with the associated Laguerre polynomial from its recurrence. */
export function radial(n: number, l: number, r: number): number {
  check(n, l);
  const rho = (2 * r) / n;
  const degree = n - l - 1;
  const alpha = 2 * l + 1;
  let previous = 0;
  let L = 1;
  for (let k = 0; k < degree; k++) {
    const next = ((2 * k + 1 + alpha - rho) * L - (k + alpha) * previous) / (k + 1);
    previous = L;
    L = next;
  }
  const c = Math.sqrt(((2 / n) ** 3 * factorialRatio(degree, n + l)) / (2 * n));
  return c * Math.exp(-0.5 * rho) * rho ** l * L;
}

/**
 * Y_lm from the normalised Legendre recurrence. The factor (sinθ·e^(iφ))^m is ((x + iy)/r)^m, so there is no angle to compute and no
 * special case at the poles.
 */
export function sphericalHarmonic(l: number, m: number, dir: Vec3): Complex {
  if (!Number.isInteger(l) || !Number.isInteger(m) || l < 0 || Math.abs(m) > l) throw new RangeError(`sphericalHarmonic: no l = ${l}, m = ${m}`);
  const r = Math.hypot(dir[0], dir[1], dir[2]);
  const x = r > 0 ? dir[0] / r : 0;
  const y = r > 0 ? dir[1] / r : 0;
  const z = r > 0 ? dir[2] / r : 1;
  const a = Math.abs(m);
  let c = Math.sqrt(1 / (4 * Math.PI));
  for (let k = 1; k <= a; k++) c *= -Math.sqrt((2 * k + 1) / (2 * k));
  let previous = 0;
  let P = c;
  for (let k = a + 1; k <= l; k++) {
    const up = Math.sqrt((4 * k * k - 1) / (k * k - a * a));
    const down = Math.sqrt(((k - 1) ** 2 - a * a) / (4 * (k - 1) ** 2 - 1));
    const next = up * (z * P - (k === a + 1 ? 0 : down * previous));
    previous = P;
    P = next;
  }
  let re = P;
  let im = 0;
  for (let k = 0; k < a; k++) [re, im] = [re * x - im * y, re * y + im * x];
  if (m >= 0) return [re, im];
  const sign = a % 2 === 0 ? 1 : -1; // Y_(l,−m) = (−1)^m·conj(Y_lm)
  return [sign * re, -sign * im];
}

export function orbital(n: number, l: number, m: number, p: Vec3): Complex {
  check(n, l, m);
  const R = radial(n, l, Math.hypot(p[0], p[1], p[2]));
  const Y = sphericalHarmonic(l, m, p);
  return [R * Y[0], R * Y[1]];
}

export function normaliseComponents(cs: readonly Component[]): Component[] {
  const sum = new Map<string, Component>();
  for (const c of cs) {
    check(c.n, c.l, c.m);
    const key = `${c.n} ${c.l} ${c.m}`;
    const s = sum.get(key);
    if (s) {
      s.re += c.re;
      s.im += c.im;
    } else sum.set(key, { n: c.n, l: c.l, m: c.m, re: c.re, im: c.im });
  }
  const out = [...sum.values()].filter((c) => c.re !== 0 || c.im !== 0);
  const norm = Math.sqrt(out.reduce((s, c) => s + c.re * c.re + c.im * c.im, 0));
  if (!(norm > 0)) return [];
  return out.map((c) => ({ ...c, re: c.re / norm, im: c.im / norm }));
}

/** c·e^(−iEt) */
function amplitude(c: Component, t: number): Complex {
  const a = -hydrogenEnergy(c.n) * t;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return [c.re * cos - c.im * sin, c.re * sin + c.im * cos];
}

export function superposition(cs: readonly Component[], t: number, p: Vec3): Complex {
  let re = 0;
  let im = 0;
  for (const c of cs) {
    const a = amplitude(c, t);
    const v = orbital(c.n, c.l, c.m, p);
    re += a[0] * v[0] - a[1] * v[1];
    im += a[0] * v[1] + a[1] * v[0];
  }
  return [re, im];
}

const radialCache = new Map<string, number>();

/**
 * ∫₀^∞ R_a·R_b·r³ dr. With u = (1/n_a + 1/n_b)·r the integrand is a polynomial of degree ≤ 15 times e^(−u); past u = 90 it holds less than
 * 1e-20 of the total, and 128 Gauss points resolve the rest to rounding.
 */
function radialDipole(a: Quantum, b: Quantum): number {
  const key = [`${a.n} ${a.l}`, `${b.n} ${b.l}`].sort().join('|');
  const hit = radialCache.get(key);
  if (hit !== undefined) return hit;
  const end = 90 / (1 / a.n + 1 / b.n);
  const { nodes, weights } = gaussLegendre(128);
  let s = 0;
  for (let i = 0; i < nodes.length; i++) {
    const r = 0.5 * end * (1 + nodes[i]!);
    s += weights[i]! * radial(a.n, a.l, r) * radial(b.n, b.l, r) * r ** 3;
  }
  s *= 0.5 * end;
  radialCache.set(key, s);
  return s;
}

/** ⟨l_a m_a| sinθ·e^(±iφ) |l_b m_b⟩ (sign ±1) or ⟨l_a m_a| cosθ |l_b m_b⟩ (sign 0). */
function angular(a: Quantum, b: Quantum, sign: 1 | 0 | -1): number {
  if (a.m !== b.m + sign || Math.abs(a.l - b.l) !== 1) return 0;
  const l = b.l;
  const m = b.m;
  const up = a.l === l + 1;
  if (sign === 0) {
    const k = up ? l + 1 : l;
    return Math.sqrt((k * k - m * m) / (4 * k * k - 1));
  }
  const q = sign * m;
  return up
    ? -sign * Math.sqrt(((l + q + 1) * (l + q + 2)) / ((2 * l + 1) * (2 * l + 3)))
    : sign * Math.sqrt(((l - q) * (l - q - 1)) / ((2 * l - 1) * (2 * l + 1)));
}

export function dipole(a: Quantum, b: Quantum): [Complex, Complex, Complex] {
  check(a.n, a.l, a.m);
  check(b.n, b.l, b.m);
  if (Math.abs(a.l - b.l) !== 1 || Math.abs(a.m - b.m) > 1) return [[0, 0], [0, 0], [0, 0]];
  const R = radialDipole(a, b);
  const plus = R * angular(a, b, 1);
  const minus = R * angular(a, b, -1);
  // x = (r₊ + r₋)/2, y = (r₊ − r₋)/(2i) with r± = r·sinθ·e^(±iφ)
  return [[0.5 * (plus + minus), 0], [0, 0.5 * (minus - plus)], [R * angular(a, b, 0), 0]];
}

export function meanPosition(cs: readonly Component[], t: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  const amp = cs.map((c) => amplitude(c, t));
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const d = dipole(cs[i]!, cs[j]!);
      // conj(cᵢ)·cⱼ; the pair (j, i) adds the complex conjugate, and ⟨i|r|i⟩ = 0
      const re = amp[i]![0] * amp[j]![0] + amp[i]![1] * amp[j]![1];
      const im = amp[i]![0] * amp[j]![1] - amp[i]![1] * amp[j]![0];
      for (const k of [0, 1, 2] as const) out[k] += 2 * (re * d[k][0] - im * d[k][1]);
    }
  }
  return out;
}

export function meanEnergy(cs: readonly Component[]): number {
  return cs.reduce((s, c) => s + (c.re * c.re + c.im * c.im) * hydrogenEnergy(c.n), 0);
}
