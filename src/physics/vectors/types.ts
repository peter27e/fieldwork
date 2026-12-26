import type { Vec3 } from '../core/vec3';

/**
 * Vectors mode, natural units (see units.ts): ε₀ = 1 and c = 1 in our universe,
 * μ₀ := 1/(ε₀·c²). Length unit 1 cm, charge unit 1 nC, time unit 1 cm / c.
 */
export interface Constants {
  /** Vacuum permittivity in natural units (1 in our universe). */
  eps0: number;
  /** Speed of light in natural units (1 in our universe). */
  c: number;
}

export const OUR_UNIVERSE: Readonly<Constants> = Object.freeze({ eps0: 1, c: 1 });

/** μ₀ := 1/(ε₀·c²). */
export const mu0 = (k: Constants): number => 1 / (k.eps0 * k.c * k.c);

/**
 * A source charge, modelled as a uniformly charged ball of radius `radius` > 0.
 * Outside the ball its field is exactly the Coulomb field of a point charge.
 * Inside, E = q·(r − r₀) / (4π·ε₀·a³). Test particles pass through it.
 */
export interface PointCharge {
  pos: Vec3;
  q: number;
  radius: number;
}

/**
 * An infinitely long straight wire through `point` with unit direction `dir`.
 * Current `current` flows along +dir, spread uniformly over a circular cross
 * section of radius `radius` > 0. Outside: |B| = μ₀·I / (2π·ρ); inside:
 * |B| = μ₀·I·ρ / (2π·a²). Direction by the right-hand rule: B ∥ dir × ρ̂.
 * Wires are electrically neutral.
 */
export interface Wire {
  point: Vec3;
  dir: Vec3;
  current: number;
  radius: number;
}

export interface FieldSources {
  charges: PointCharge[];
  wires: Wire[];
  /** Uniform electric field filling all space. Its potential is −E·r (zero at the origin). */
  uniformE: Vec3;
  /** Uniform magnetic field filling all space. */
  uniformB: Vec3;
}

/** A charged test particle. `u` := γ·v is the proper velocity (momentum per mass). */
export interface ParticleState {
  pos: Vec3;
  u: Vec3;
  q: number;
  m: number;
}

/** A Gaussian bump on a closed surface or loop, used to deform it. */
export interface SurfaceBump {
  /** Unit direction (in the surface's local frame, before the axis stretch) of the bump centre. */
  dir: Vec3;
  /** Relative radial change at the bump centre. All bumps together have to leave r > 0 in every direction, or the shape passes through its own centre and has no inside. */
  amplitude: number;
  /** Angular width (standard deviation) in radians, > 0. */
  width: number;
}

/**
 * A smooth closed surface: the unit sphere, pushed radially by bumps, then stretched
 * by `axes`, scaled by `radius` and moved to `center`:
 *   X(θ, φ) = center + radius · diag(axes) · ( r(n̂) · n̂ ),   r(n̂) = 1 + Σ aₖ·exp(−γₖ²/(2wₖ²))
 * where n̂ = (sin θ cos φ, sin θ sin φ, cos θ) and γₖ is the angle between n̂ and dirₖ.
 */
export interface ClosedSurface {
  center: Vec3;
  radius: number;
  axes: Vec3;
  bumps: SurfaceBump[];
}

/** A bump on a planar loop, at polar angle `angle` within the loop's plane. */
export interface LoopBump {
  angle: number;
  amplitude: number;
  width: number;
}

/**
 * A smooth planar closed loop for Ampère's law. In the plane through `center` with
 * unit normal `normal`, using the in-plane basis (e₁, e₂) from planeBasis(normal):
 *   X(t) = center + radius · r(t) · (sx·cos t · e₁ + sy·sin t · e₂),   t ∈ [0, 2π)
 *   r(t) = 1 + Σ aₖ·exp(−δₖ(t)²/(2wₖ²)), δₖ the wrapped angle difference t − angleₖ.
 * Orientation: counter-clockwise seen from +normal (right-hand rule with the normal).
 */
export interface ClosedLoop {
  center: Vec3;
  normal: Vec3;
  radius: number;
  stretch: [number, number];
  bumps: LoopBump[];
}

/** A 3D scalar field sampled on a regular grid; x varies fastest. */
export interface ScalarGrid {
  nx: number;
  ny: number;
  nz: number;
  origin: Vec3;
  spacing: number;
  values: Float64Array;
}
