# Milestone 2 physics contract (Matrices)

This file fixes module paths, signatures and conventions for the `src/physics/` code of milestone 2.
Tests are written against it before the solvers exist. `PROMPT.md` (Mode 2) is the source of truth for
the mathematics; `VISION.md` for how the mode is built (headless sim in a region, visuals only read
it). This file only pins down the API.

General rules (as in milestone 1)
- Pure TypeScript, 64-bit floats, no imports outside `src/physics/` (no three, no DOM).
- `Vec3` from `src/physics/core/vec3.ts`. Functions with an optional `out` write into it and return it.
- Imports in tests are relative and extensionless, e.g. `../../../src/physics/matrices/mat3`.
- Every tolerance in a test carries a comment deriving it from the method's error (unit roundoff
  ε = 2⁻⁵³ ≈ 1.11e-16, norms of the inputs, condition numbers). Never loosen one to pass.
- Matrices mode has no physical units: lengths and times are dimensionless. The badge is EXACT for
  the linear map, determinant and closed forms, NUMERICAL for eigen, SVD and the matrix exponential.

## 3 × 3 matrices (`src/physics/matrices/mat3.ts`)
Row-major: `A[3·i + j]` is row i, column j. Column j of A is the image A·eⱼ of the basis vector eⱼ.
```ts
export type Mat3 = [number, number, number, number, number, number, number, number, number];
export const identity3: () => Mat3;
export function fromColumns(a: Vec3, b: Vec3, c: Vec3): Mat3;
export function column(A: Mat3, j: 0 | 1 | 2, out?: Vec3): Vec3;
export function mul3(A: Mat3, B: Mat3, out?: Mat3): Mat3;         // A·B (out may alias neither)
export function mulVec3(A: Mat3, x: Vec3, out?: Vec3): Vec3;      // A·x
export function transpose3(A: Mat3, out?: Mat3): Mat3;
export function add3(A: Mat3, B: Mat3, out?: Mat3): Mat3;
export function scale3(A: Mat3, s: number, out?: Mat3): Mat3;
export function trace3(A: Mat3): number;
export function det3(A: Mat3): number;                            // a·(e·i − f·h) − b·(d·i − f·g) + c·(d·h − e·g)
export function frobenius3(A: Mat3): number;                      // √(Σ aᵢⱼ²)
/** Coefficients of det(λ·I − A) = λ³ − c₂·λ² + c₁·λ − c₀: c₂ = tr A, c₁ = sum of principal 2 × 2 minors, c₀ = det A. */
export function charPoly3(A: Mat3): { c2: number; c1: number; c0: number };
```

## Signed volume of a closed mesh (`src/physics/core/mesh.ts`)
The independent measurement for "det A matches the signed volume of the transformed unit cube".
```ts
/** Unit cube [0, 1]³: 8 vertices, 12 triangles, counter-clockwise seen from outside (normals point out). */
export function unitCubeMesh(): { positions: Vec3[]; triangles: [number, number, number][] };
/** Divergence theorem: V = (1/6)·Σ p₀·(p₁ × p₂) over the triangles. Positive for outward winding;
 *  a map with det < 0 turns the winding inside out, so the result is negative. */
export function signedVolume(positions: Vec3[], triangles: [number, number, number][]): number;
```

## Rotations (`src/physics/matrices/rotation.ts`)
Needed to play the SVD as rotate, stretch, rotate.
```ts
/** Rodrigues: rotation by |w| radians about w/|w| (right-handed); w = 0 gives I. */
export function rotationFromAxisAngle(w: Vec3, out?: Mat3): Mat3;
/** Inverse of the above for R ∈ SO(3): |w| ∈ [0, π]. At |w| = π the axis sign is not unique; any valid one is accepted. */
export function axisAngleFromRotation(R: Mat3, out?: Vec3): Vec3;
```

## Eigenvalues and eigenvectors (`src/physics/matrices/eigen.ts`)
A real 3 × 3 matrix has three real eigenvalues, or one real eigenvalue and a complex-conjugate pair
a ± i·b (b > 0). A complex pair is shown as rotation: in the real plane spanned by `re` and `im`, A
acts as scaling by √(a² + b²) and rotation by atan2(b, a).
```ts
export interface Complex { re: number; im: number }
export interface Eigen3 {
  /** All three eigenvalues; real ones first in descending order, then a complex pair (im > 0 first). */
  values: [Complex, Complex, Complex];
  /** Unit eigenvectors of the real eigenvalues, one per independent direction: A·v = λ·v.
   *  Fewer entries than real eigenvalues when A is defective (e.g. a shear); vectors of one
   *  eigenspace (e.g. λ·I) are orthonormal. */
  real: { lambda: number; v: Vec3 }[];
  /** For a complex pair λ = a + i·b: A·(re + i·im) = λ·(re + i·im), with |re|² + |im|² = 1. null when all are real. */
  complex: { lambda: Complex; re: Vec3; im: Vec3 } | null;
}
export function eigen3(A: Mat3): Eigen3;
```
Required accuracy (backward stable, e.g. a Hessenberg/real-Schur QR iteration, not the roots of the
cubic): residuals ‖A·v − λ·v‖ and ‖A·(re + i·im) − λ·(re + i·im)‖ near ε·‖A‖_F, also for repeated and
defective eigenvalues; the product of the eigenvalues equals det A and their sum tr A to the same order.

## Singular value decomposition (`src/physics/matrices/svd.ts`)
Convention chosen so that the decomposition can be animated (only proper rotations interpolate):
A = U·Σ·Vᵀ with U, V ∈ SO(3) (det = +1), Σ = diag(σ₁, σ₂, σ₃), σ₁ ≥ σ₂ ≥ |σ₃|, σ₁, σ₂ ≥ 0, and
sign(σ₃) = sign(det A). A reflection (det A < 0) is therefore the third stretch passing through zero,
shown when it occurs.
```ts
export interface Svd3 { U: Mat3; sigma: Vec3; V: Mat3; reflection: boolean } // reflection := σ₃ < 0
export function svd3(A: Mat3): Svd3;
/** The SVD played as a path, s ∈ [0, 3] (outside values are clamped): s ∈ [0, 1] rotates by Vᵀ (axis-angle, uniform speed),
 *  s ∈ [1, 2] stretches linearly from I to Σ, s ∈ [2, 3] rotates by U. pathSvd(svd, 0) = I,
 *  pathSvd(svd, 3) = A; the three stages compose as U(s)·Σ(s)·Vᵀ(s). */
export function svdPath(svd: Svd3, s: number, out?: Mat3): Mat3;
/** A⁻¹ = V·Σ⁻¹·Uᵀ, or null when |σ₃| ≤ minRcond·σ₁ (A flattens space to working precision). */
export function inverse3(A: Mat3, minRcond?: number): Mat3 | null; // default 1e-12
```
Required accuracy (e.g. one-sided Jacobi, not the eigenvalues of AᵀA, which lose small σ):
‖A − U·Σ·Vᵀ‖_F, ‖UᵀU − I‖_F and ‖VᵀV − I‖_F near ε·‖A‖_F (resp. ε); σ₁·σ₂·σ₃ = det A to the same order.

## Matrix exponential and the flow ẋ = A·x (`src/physics/matrices/expm.ts`)
```ts
/** e^(A·t), scaling and squaring with a Padé approximant (Higham 2005), valid for every real A
 *  (defective, rotations, large ‖A·t‖). t may be negative: e^(−A·t) is the inverse of e^(A·t). */
export function expm3(A: Mat3, t: number, out?: Mat3): Mat3;
/** x(t) = e^(A·t)·x₀, the exact solution of ẋ = A·x. */
export function flow3(A: Mat3, x0: Vec3, t: number, out?: Vec3): Vec3;
export interface FlowKind {
  /** max Re λ: < 0 every trajectory goes to the origin, > 0 some leave. */
  growth: number;
  /** b of a complex pair a ± i·b, 0 when all eigenvalues are real: trajectories turn about the real eigenvector at angular speed b. */
  rotation: number;
  /** growth < 0 and rotation > 0: every particle that does not start exactly on the real eigenvector line spirals into the origin. */
  spiralsIn: boolean;
}
export function flowKind(A: Mat3): FlowKind;
```
Identities the tests check: e^(A·(s + t)) = e^(A·s)·e^(A·t); e^(A·0) = I; det e^(A·t) = e^(t·tr A)
(Liouville); d/dt e^(A·t) = A·e^(A·t); closed forms: diagonal, rotation generator (→ Rodrigues),
nilpotent (I + A·t + A²·t²/2), and agreement with `expm2` of `src/physics/previews/linear2d.ts` on
block-diagonal matrices diag(B, d).

The particle swarm (thousands of particles, later on the GPU) steps exactly with the constant matrix
M = e^(A·Δt): x_{n+1} = M·x_n. The GPU version is cross-checked against `flow3` like the Vectors beam.

## Notes for the user (PROMPT.md rule 6)
- Challenge "design A so that every particle spirals into the origin": in 3D every real A has at
  least one real eigenvalue, so particles starting exactly on that eigenvector's line move straight
  in. This contract judges the challenge by `spiralsIn` (all Re λ < 0 and a complex pair), which
  every other particle obeys; the line itself has zero volume, so a random point cloud never hits it.
- The SVD sign convention above (rotations only, σ₃ carries the reflection) is a choice for the
  animation; the textbook SVD with σᵢ ≥ 0 and U, V orthogonal follows by flipping the sign of σ₃
  and of U's third column.
