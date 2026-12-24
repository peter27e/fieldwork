# Contract: physics of Tensors (milestone 5)

Pure TypeScript, float64, in `src/physics/tensors/`. `Vec3` from `src/physics/core/vec3.ts`, `Mat3` (row-major, nine numbers) from `src/physics/matrices/mat3.ts`. Functions do not change
their arguments unless stated. Space is right-handed with y up.

## Symmetric tensors (`symmetric.ts`)
```ts
/** xx, yy, zz, yz, zx, xy. */
export type Sym3 = [number, number, number, number, number, number];
export function symToMat(s: Sym3): Mat3;
/** The symmetric part of A. */
export function matToSym(A: Mat3): Sym3;
/** S·n. */
export function apply(s: Sym3, n: Vec3): Vec3;
/** Components in axes whose unit vectors are the rows of R (R ∈ SO(3)): S′ = R·S·Rᵀ. */
export function inAxes(s: Sym3, R: Mat3): Sym3;
/** The way back: S = Rᵀ·S′·R. */
export function fromAxes(s: Sym3, R: Mat3): Sym3;
/** I₁ = tr S, I₂ = ½·((tr S)² − tr S²), I₃ = det S. */
export function invariants(s: Sym3): { I1: number; I2: number; I3: number };
export interface Principal {
  /** Eigenvalues, the largest first. */
  values: Vec3;
  /** Rows: the unit eigenvectors in the same order, right-handed (det = +1), orthonormal to rounding also where eigenvalues are equal. */
  axes: Mat3;
}
export function principal(s: Sym3): Principal;
```

## Stress (`stress.ts`)
Stress in MPa. Positive normal stress is pull. t is the force per area that the side of the cut towards which n points exerts on the other side.
```ts
export interface Traction { t: Vec3; /** n·t */ normal: number; /** t − (n·t)·n */ shear: Vec3; /** |shear| */ tau: number }
export function traction(s: Sym3, n: Vec3): Traction;   // n: unit vector
/** √(½·((xx − yy)² + (yy − zz)² + (zz − xx)²) + 3·(yz² + zx² + xy²)); 0 for equal pressure from all sides. */
export function vonMises(s: Sym3): number;
/** Largest shear stress on any cut: (σ₁ − σ₃)/2. */
export function maxShear(s: Sym3): number;
export interface Elastic { /** Young's modulus, MPa */ E: number; /** Poisson's ratio */ nu: number }
/** Hooke's law for an isotropic body: ε = ((1 + ν)·σ − ν·tr σ·1)/E. Off-diagonal: tensor components (half the engineering shear angle). */
export function strain(s: Sym3, m: Elastic): Sym3;
/** Inverse of `strain`: σ = E/(1 + ν)·(ε + ν/(1 − 2ν)·tr ε·1). */
export function stressOf(e: Sym3, m: Elastic): Sym3;
```

## Rigid body (`rigidBody.ts`)
SI units. `q = [w, x, y, z]` turns vectors of the body into space; L is held in the body's axes.
```ts
export interface Cube { /** centre */ at: Vec3; edge: number; mass: number }
export interface MassProps { mass: number; com: Vec3; /** about the centre of mass, in the axes of `at` */ I: Sym3 }
/** Solid, uniform cubes with edges along the axes. A cube alone has I = m·a²/6 about every axis. Throws a RangeError for no cubes or a mass or edge that is not positive. */
export function massOf(cubes: readonly Cube[]): MassProps;
/** Steiner: the tensor about a point at the distance vector d from the centre of mass, I + m·(d²·1 − d·dᵀ). */
export function shiftInertia(I: Sym3, mass: number, d: Vec3): Sym3;

export type Quat = [number, number, number, number];
export function toSpace(q: Quat, v: Vec3): Vec3;
export function toBody(q: Quat, v: Vec3): Vec3;

export interface Top {
  readonly I: Sym3;
  readonly principal: Principal;
  /** m·g·(centre of mass − pivot) in body axes; [0, 0, 0] for a body that floats. */
  readonly weight: Vec3;
}
/** I about the point that is held (or about the centre of mass if none is). Throws a RangeError unless I is positive definite. */
export function makeTop(I: Sym3, weight?: Vec3): Top;
export interface TopState { L: Vec3; q: Quat }
/** I⁻¹·L in body axes. */
export function omega(s: TopState, top: Top): Vec3;
/** ½·ω·L. */
export function kinetic(s: TopState, top: Top): number;
/** weight · (Rᵀ·ŷ): the height of the centre of mass above the pivot times m·g. */
export function potential(s: TopState, top: Top): number;
/**
 * Euler's equation I·ω̇ + ω × (I·ω) = τ and q̇ = ½·q ⊗ ω for a step dt (may be negative), in place. τ is the torque of the weight plus `torque`, a constant vector in space.
 * Fourth order in dt, and symmetric: a step dt followed by a step −dt gives the start back to rounding. Without torque, |L| and L in space are kept to rounding whatever dt is;
 * with weight alone, so is the part of L along y. |q| stays 1 to rounding.
 */
export function stepTop(s: TopState, top: Top, dt: number, torque?: Vec3): void;
```
For the tests. Free body, I₁ < I₂ < I₃, 2E·I₂ < L² (Landau & Lifshitz, Mechanics, § 37):
ω₁ = √((2E·I₃ − L²)/(I₁(I₃ − I₁)))·cn θ, ω₂ = √((2E·I₃ − L²)/(I₂(I₃ − I₂)))·sn θ, ω₃ = √((L² − 2E·I₁)/(I₃(I₃ − I₁)))·dn θ, θ = t·√((I₃ − I₂)(L² − 2E·I₁)/(I₁I₂I₃)),
k² = (I₂ − I₁)(2E·I₃ − L²)/((I₃ − I₂)(L² − 2E·I₁)), up to signs and the start of time. Symmetric body (I₁ = I₂): its axis goes round L at the rate |L|/I₁. Heavy symmetric top, steady
precession at the tilt θ and the rate Ω about the vertical: I₁·Ω²·cos θ − I₃·ω₃·Ω + m·g·l = 0, with ω₃ the whole angular velocity along the axis.

## Curved surface (`surface.ts`)
Lengths in the local unit. A **base point** b is a point of the bare base shape in 3D; the surface point above it is X(b) = b + f(b)·N(b), with the hills
f(b) = f₀(b) + Σ hᵢ·exp(−|b − pᵢ|²/(2·wᵢ²)) (distances straight through space) and N the unit normal of the base.
```ts
export type Shape =
  | { kind: 'plane'; half: number }              // b = (x, 0, z), |x|, |z| ≤ half; N = ŷ; f₀ = 0
  | { kind: 'saddle'; half: number; a: number }  // the same with f₀ = (x² − z²)/(2a)
  | { kind: 'sphere'; R: number }                // |b| = R; N = b/R
  | { kind: 'torus'; R: number; r: number };     // axis y; R from the axis to the middle of the tube, r radius of the tube
export interface Hill { /** base point */ at: Vec3; height: number; width: number }

/** The surface to second order at one point. Index 1, 2: along the orthonormal base tangents t1, t2, with t1 × t2 = N. */
export interface Jet {
  b: Vec3; X: Vec3;
  /** Unit normal, on the side of N. */
  n: Vec3;
  t1: Vec3; t2: Vec3;
  /** ∂X along t1 and t2. */
  X1: Vec3; X2: Vec3;
  /** First fundamental form X₁·X₁, X₁·X₂, X₂·X₂ and second n·X₁₁, n·X₁₂, n·X₂₂, in coordinates whose directions at b are t1, t2. */
  g: [number, number, number]; h: [number, number, number];
  /** Gaussian curvature det h/det g. */
  K: number;
}
/** Metric in the coordinates u, v: g_uu, g_uv, g_vv; Γᵘ_uu, Γᵘ_uv, Γᵘ_vv, Γᵛ_uu, Γᵛ_uv, Γᵛ_vv; K. */
export interface Metric { g: [number, number, number]; gamma: [number, number, number, number, number, number]; K: number }

export class Surface {
  constructor(shape: Shape, hills?: readonly Hill[]);
  readonly shape: Shape; readonly hills: readonly Hill[];
  /** f. */
  height(b: Vec3): number;
  point(b: Vec3): Vec3;
  jet(b: Vec3): Jet;
  /** The base point closest to p (on the plane and saddle: straight below or above it, not clipped to `half`). */
  onBase(p: Vec3): Vec3;
  /** False beyond the edge of a plane or saddle. */
  inside(b: Vec3): boolean;
  /** dX: a tangent vector of the base at j.b to the tangent vector of the surface, and the way back. */
  push(j: Jet, db: Vec3): Vec3;
  pull(j: Jet, v: Vec3): Vec3;
  /** Shortest curve on the bare base from a to c at t ∈ [0, 1], and its derivative by t. Plane, saddle: straight in x, z. Sphere: great circle. Torus: linear in u and v, each the short way round. */
  between(a: Vec3, c: Vec3, t: number): { b: Vec3; db: Vec3 };
  /** Coordinates, right-handed seen from the side of N. Plane, saddle: u = x, v = −z. Sphere: u longitude ∈ (−π, π], v latitude, b = R·(cos v·cos u, sin v, −cos v·sin u).
   *  Torus: u around the axis, v around the tube, b = ((R + r·cos v)·cos u, r·sin v, −(R + r·cos v)·sin u). */
  coords(b: Vec3): [number, number];
  fromCoords(u: number, v: number): Vec3;
  /** ∂b/∂u and ∂b/∂v of the bare base. */
  tangents(u: number, v: number): [Vec3, Vec3];
  /** Length over which the surface changes: the narrowest hill, or the base shape. */
  finest(): number;
  /** How many equal parts a step of this length from b needs (1 where no hill is near), so that crossing a hill costs less than 1e-7. */
  parts(b: Vec3, length: number): number;
  /** Singular at the poles of the sphere. */
  metric(u: number, v: number): Metric;
  /** First point of the surface on a ray (`dir` a unit vector), within `max`. */
  hit(origin: Vec3, dir: Vec3, max?: number): { b: Vec3; distance: number } | null;
  /** ∬K dA over the whole surface. 4π for the sphere and 0 for the torus whatever the hills are; for plane and saddle over the square. */
  totalCurvature(): number;
}
/** The same metric in coordinates u′, v′ with (u, v)ᵀ = J·(u′, v′)ᵀ, J = [a, b, c, d] constant, row by row: g′ = Jᵀ·g·J, Γ′ = J⁻¹·Γ·(J, J). K stays. */
export function changeCoords(m: Metric, J: readonly [number, number, number, number]): Metric;
```

## Paths and carried arrows (`geodesic.ts`)
With the second fundamental form II, a straightest path and an arrow a carried along any path x(t) obey, in space, ẍ = II(ẋ, ẋ)·n and ȧ = II(ẋ, a)·n. That is
ẍᵏ + Γᵏᵢⱼ·ẋⁱ·ẋʲ = 0 and ȧᵏ + Γᵏᵢⱼ·ẋⁱ·aʲ = 0 without coordinates, so there is no pole to stumble over.
```ts
export interface Walker { b: Vec3; /** velocity in space, tangent to the surface */ v: Vec3; /** carried arrow, tangent; or none */ a: Vec3 | null }
/** One step of RK4 along a straightest path, in place (dt may be negative). Fourth order. Nothing is renormalised, so |v|, |a| and the angle between them show the error. */
export function walk(s: Surface, w: Walker, dt: number): void;
/** A step dt in as many parts as the ground needs where it begins (`Surface.parts`). What the scenes use; the same start gives the same path. */
export function stride(s: Surface, w: Walker, dt: number): void;
/** Turn the tangent vector v by an angle (anticlockwise seen from the side of n). */
export function turn(j: Jet, v: Vec3, angle: number): Vec3;
/** Signed angle in (−π, π] from a to c, anticlockwise seen from the side of n. */
export function angleFrom(j: Jet, a: Vec3, c: Vec3): number;
/** Carry the arrow a along the curves `between` successive base points of `path`. Steps no longer than `step` (default 0.02) on the base. Returns the arrow at each point of `path`. */
export function carry(s: Surface, path: readonly Vec3[], a: Vec3, step?: number): Vec3[];
/** ∬K dA inside the closed loop through the points (the last is joined to the first), each part counted as often as the loop goes round it, anticlockwise positive. By Gauss and Bonnet an
 *  arrow carried once around comes back turned by this angle (up to whole turns). null for a loop that goes round the torus and encloses nothing.
 *  On the sphere the side that does not hold the point opposite to the loop's middle counts as inside. */
export function enclosedCurvature(s: Surface, loop: readonly Vec3[]): number | null;
```
For the tests: sphere K = 1/R², an arrow around a loop turns by area/R²; torus K = cos v/(r·(R + r·cos v)); saddle K = −1/a² / (1 + (x² + z²)/a²)²; straightest paths on the sphere are great circles;
on a shape that is round about y (hills only on the axis) x·v_φ (Clairaut: distance from the axis times the velocity around it) is kept; K from g alone (Brioschi's formula) equals det h/det g.
