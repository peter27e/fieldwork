/** Stress in a body: force on a cut, principal and equivalent stress, Hooke's law. Stress in MPa, pull positive. Contract: docs/contracts/milestone5-physics.md. */
import { addScaled, dot, norm, type Vec3 } from '../core/vec3';
import { apply, principal, type Sym3 } from './symmetric';

export interface Traction {
  /** Force per area that the side towards which n points exerts on the other side. */
  t: Vec3;
  /** n·t: positive pulls. */
  normal: number;
  /** t − (n·t)·n */
  shear: Vec3;
  /** |shear| */
  tau: number;
}

/** t = σ·n on a cut with the unit normal n. */
export function traction(s: Sym3, n: Vec3): Traction {
  const t = apply(s, n);
  const normal = dot(n, t);
  const shear = addScaled(t, n, -normal);
  return { t, normal, shear, tau: norm(shear) };
}

/** Von Mises: the pull in a bar that comes equally close to yielding. */
export const vonMises = ([xx, yy, zz, yz, zx, xy]: Sym3): number =>
  Math.sqrt(0.5 * ((xx - yy) ** 2 + (yy - zz) ** 2 + (zz - xx) ** 2) + 3 * (yz * yz + zx * zx + xy * xy));

/** Largest shear stress on any cut: (σ₁ − σ₃)/2. */
export function maxShear(s: Sym3): number {
  const { values } = principal(s);
  return (values[0] - values[2]) / 2;
}

export interface Elastic {
  /** Young's modulus, MPa. */
  E: number;
  /** Poisson's ratio. */
  nu: number;
}

/** Hooke's law, isotropic: ε = ((1 + ν)·σ − ν·tr σ·1)/E. Off-diagonal components are half the shear angle. */
export function strain(s: Sym3, m: Elastic): Sym3 {
  const p = m.nu * (s[0] + s[1] + s[2]);
  return s.map((x, i) => ((1 + m.nu) * x - (i < 3 ? p : 0)) / m.E) as Sym3;
}

/** The stress that belongs to a strain. */
export function stressOf(e: Sym3, m: Elastic): Sym3 {
  const p = (m.nu / (1 - 2 * m.nu)) * (e[0] + e[1] + e[2]);
  return e.map((x, i) => (m.E / (1 + m.nu)) * (x + (i < 3 ? p : 0))) as Sym3;
}
