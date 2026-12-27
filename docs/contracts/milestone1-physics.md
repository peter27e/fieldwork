# Milestone 1 physics contract

This file fixes module paths, signatures and conventions for the `src/physics/` code of
milestone 1. Tests are written against it before the solvers exist. The spec in
`PROMPT.md` (Mode 1) is the source of truth for the physics; this file only pins down the API.

General rules
- Pure TypeScript, 64-bit floats, no imports outside `src/physics/` (no three, no DOM).
- Vectors are `Vec3 = [number, number, number]` from `src/physics/core/vec3.ts` (already written).
- Shared types live in `src/physics/vectors/types.ts` (already written). Read it first.
- Functions with an optional `out` argument write into it and return it.
- Imports in tests are relative and extensionless, e.g. `../../../src/physics/vectors/fields`.

## Natural units of Vectors mode (`src/physics/vectors/units.ts`)
ε₀ = 1, c = 1, μ₀ := 1/(ε₀·c²) in our universe ("What if?" may change ε₀ and c via `Constants`).
Base units: length L₀ = 1 cm, charge Q₀ = 1 nC, time T₀ = L₀/c ≈ 33.36 ps.
Derived: mass M₀ = Q₀²·T₀²/(ε₀·L₀³) = μ₀·Q₀²/L₀ ≈ 1.2566e-22 kg, E₀ = Q₀/(ε₀·L₀²) ≈ 1.1294e6 V/m,
B₀ = E₀/c ≈ 3.767e-3 T, I₀ = Q₀/T₀ ≈ 29.98 A, φ₀ = E₀·L₀ ≈ 11 294 V, W₀ = Q₀·φ₀ (J).
SI constants: CODATA 2022 (c = 299 792 458 m/s, ε₀ = 8.8541878188e-12 F/m, e = 1.602176634e-19 C,
mₑ = 9.1093837139e-31 kg, mₚ = 1.67262192595e-27 kg, m_α = 6.6446573450e-27 kg).

```ts
export const UNITS: {
  L0_m: number; T0_s: number; Q0_C: number; M0_kg: number;
  E0_V_per_m: number; B0_T: number; I0_A: number; PHI0_V: number; W0_J: number;
  c_m_per_s: number; eps0_SI: number; mu0_SI: number; e_C: number;
};
export type ParticleKind = 'electron' | 'positron' | 'proton' | 'alpha';
export const PARTICLES: Record<ParticleKind, { q: number; m: number; label: string }>; // natural units
export const toSI: { length(x: number): number; time(x: number): number; charge(x: number): number;
  mass(x: number): number; efield(x: number): number; bfield(x: number): number; current(x: number): number;
  potential(x: number): number; energy(x: number): number; energyEV(x: number): number };
export const fromSI: { /* same keys, inverse maps (energyEV takes eV) */ };
```

## Core numerics (`src/physics/core/`)
`ode.ts`
```ts
export type Deriv = (t: number, y: Float64Array, dydt: Float64Array) => void;
export function rk4Step(f: Deriv, t: number, y: Float64Array, h: number, out: Float64Array): void;
/** Dormand–Prince 5(4): out = 5th-order solution, err = difference to the embedded 4th-order one. */
export function dopri5Step(f: Deriv, t: number, y: Float64Array, h: number, out: Float64Array, err: Float64Array): void;
```
`quadrature.ts`
```ts
export function gaussLegendre(n: number): { nodes: Float64Array; weights: Float64Array }; // on [−1, 1]
export function integrateGL(f: (x: number) => number, a: number, b: number, n: number): number;
/** Adaptive Gauss–Kronrod (G7/K15), global error target tol (absolute). Begins with `panels` equal panels (1 if left out); what lies between the
 *  nodes of all of them is never seen. The claimed error comes from two estimates since 2026-12-26: |K15 − G7| alone is zero wherever a kink lies
 *  in the wrong place of a panel, which was then taken for finished. Stops where rounding sets the limit, at 50ε·∫|f|, however little is asked for. */
export function adaptiveGK(f: (x: number) => number, a: number, b: number, tol: number, panels?: number):
  { value: number; error: number; evaluations: number };
/** ∫₀¹∫₀¹ f(x)(y) dy dx from nx · ny cells of 6 × 6 Gauss points, divided where f is not smooth enough; `tol` per cell. (Added for milestone 5.) */
export function adaptiveCells(f: (x: number) => (y: number) => number, nx: number, ny: number, tol: number, most?: number): number;
/** ∫ f from the first of `points` to the last, piece by piece; `tol` for all of it. At the points f may have a kink or start like a square root. (Added 2026-12-26.) */
export function integratePieces(f: (x: number) => number, points: readonly number[], tol: number):
  { value: number; error: number; evaluations: number };
```
`roots.ts` (added 2026-12-26). f is smooth on [a, b], is asked only there, and turns at most once within two of the n equal steps it is looked at in.
```ts
/** The ends of n equal steps from a to b: n + 1 places. */
export function places(a: number, b: number, n: number): number[];
/** Where f changes sign in [a, b), in order, each to 1e-9 of a step. Two of them closer together than a step are found as well. */
export function signChanges(f: (x: number) => number, a: number, b: number, n: number): number[];
/** The least value of f on [a, b]. */
export function least(f: (x: number) => number, a: number, b: number, n: number): number;
```
`fft.ts`
```ts
/** In-place radix-2 complex FFT, n a power of two. Forward: X_k = Σ x_j·e^(−2πi·jk/n), unscaled.
 *  Inverse (inverse = true): x_j = (1/n)·Σ X_k·e^(+2πi·jk/n). */
export function fft(re: Float64Array, im: Float64Array, inverse?: boolean): void;
/** Angular wavenumbers for a periodic grid of n points over length L, in FFT order. */
export function fftWavenumbers(n: number, L: number): Float64Array;
```
`isosurface.ts`
```ts
import type { ScalarGrid } from '../vectors/types';
export function sampleGrid(fn: (p: Vec3) => number, origin: Vec3, spacing: number, n: [number, number, number]): ScalarGrid;
/** Triangle mesh of {value = level}. Vertices are shared between triangles (welded), so a closed
 *  isosurface that does not touch the grid boundary is watertight: every edge is used by exactly
 *  two triangles. Counter-clockwise winding gives normals pointing towards increasing values. */
export function extractIsosurface(grid: ScalarGrid, level: number): { positions: Float64Array; indices: Uint32Array };
```

## Fields (`src/physics/vectors/fields.ts`)
```ts
export function electricField(src: FieldSources, k: Constants, p: Vec3, out?: Vec3): Vec3;
/** Potential, zero at infinity for the charges; the uniform field adds −E·p. */
export function electricPotential(src: FieldSources, k: Constants, p: Vec3): number;
export function magneticField(src: FieldSources, k: Constants, p: Vec3, out?: Vec3): Vec3;
export function chargeDensity(src: FieldSources, p: Vec3): number;
export function currentDensity(src: FieldSources, p: Vec3, out?: Vec3): Vec3;
```
Inside a charge ball (distance r < a from its centre): E = q·(p − pos)/(4π·ε₀·a³), φ = q·(3 − r²/a²)/(8π·ε₀·a).
Inside a wire (ρ < a): |B| = μ₀·I·ρ/(2π·a²).

## Boris pusher (`src/physics/vectors/boris.ts`)
Relativistic Boris with staggered velocity: after `borisInit`, `u` lives half a step behind `pos`.
One step (dt > 0): kick u with E, B at pos (half E kick, magnetic rotation using γ of the half-kicked u,
half E kick), then drift pos += dt·u/γ. With dt < 0 the step runs as drift then kick, so
`borisStep(s, …, −dt)` exactly inverts `borisStep(s, …, dt)` up to round-off.
```ts
export function gammaFromU(u: Vec3, c: number): number; // √(1 + |u|²/c²)
export function borisInit(s: ParticleState, src: FieldSources, k: Constants, dt: number): void; // u(t) → u(t − dt/2)
export function borisStep(s: ParticleState, src: FieldSources, k: Constants, dt: number): void;
/** Proper velocity synchronised with pos (half kick forward), for diagnostics. */
export function synchronizedU(s: ParticleState, src: FieldSources, k: Constants, dt: number, out?: Vec3): Vec3;
/** (γ − 1)·m·c² + q·φ(pos), using synchronizedU. Conserved by the exact motion in static fields. */
export function particleEnergy(s: ParticleState, src: FieldSources, k: Constants, dt: number): number;
```

## Field lines (`src/physics/vectors/fieldLines.ts`)
Lines solve dx/ds = ±F/|F| (arc-length parameter) with adaptive Dormand–Prince.
```ts
export interface FieldLineOptions {
  field: 'E' | 'B'; direction: 1 | -1; maxLength: number; tol: number;
  bounds: number; // half-size of the axis-aligned cube centred on the origin
  maxPoints?: number;
}
export type LineEnd = 'sink' | 'source' | 'bounds' | 'length' | 'closed' | 'null';
export interface FieldLine { points: Float64Array /* xyz triples */; count: number; end: LineEnd }
export function traceFieldLine(src: FieldSources, k: Constants, start: Vec3, opts: FieldLineOptions): FieldLine;
/** Start points on the charge balls' surfaces, count ∝ |q|, spread evenly (Fibonacci sphere). */
export function seedElectricLines(src: FieldSources, linesPerUnitCharge: number): { start: Vec3; direction: 1 | -1 }[];
/** Start points beside each wire, for B lines (which close around wires). */
export function seedMagneticLines(src: FieldSources, perWire: number): Vec3[];
```
'sink' = entered a ball whose charge absorbs the line (opposite sign to the travel direction), 'source'
likewise for backward tracing, 'closed' = returned to its start (B lines), 'null' = |F| fell to ~0.

## Field operators (`src/physics/vectors/operators.ts`)
Central differences with step h, error O(h²).
```ts
export function gradientFD(f: (p: Vec3) => number, p: Vec3, h: number, out?: Vec3): Vec3;
export function divergenceFD(F: (p: Vec3, out: Vec3) => Vec3, p: Vec3, h: number): number;
export function curlFD(F: (p: Vec3, out: Vec3) => Vec3, p: Vec3, h: number, out?: Vec3): Vec3;
```

## Where the sources cut a level plane (`src/physics/vectors/crossSections.ts`)
Gauss's and Ampère's laws in differential form: ∇·E = ρ/ε₀ inside the charged balls, ∇×B = μ₀·J inside the wires, exactly 0 everywhere else.
```ts
/** ρ/ε₀ at p: the sum over the balls that hold p. */
export function chargeDensity(src: FieldSources, k: Constants, p: Vec3): number;
/** μ₀·J at p: the sum over the wires that hold p. */
export function currentDensity(src: FieldSources, k: Constants, p: Vec3, out?: Vec3): Vec3;
export interface CrossSection {
  /** Its outline in the plane, x and z in order, cut off at the edge of the square |x|, |z| ≤ half. */
  outline: [number, number][];
  /** A point inside: the centroid of the outline. */
  center: Vec3;
  /** Balls: ρ/ε₀ there. Wires: (μ₀·J)·ŷ there. */
  value: number;
  /** A wire that runs along the plane: its curl lies in the plane and has no ŷ part. */
  along: boolean;
}
/** Where the plane y = height cuts the balls (circles) and the wires (ellipses; a strip for a level wire). Sources that only touch the plane are left out. */
export function cutCharges(src: FieldSources, k: Constants, height: number, half: number): CrossSection[];
export function cutWires(src: FieldSources, k: Constants, height: number, half: number): CrossSection[];
```

## Gauss surface (`src/physics/vectors/gauss.ts`)
Surface shape: see `ClosedSurface` in types.ts. Flux is computed by adaptive quadrature over (θ, φ),
not from the enclosed charge. Where the surface enters or leaves a charge ball the field has a kink. The integral over each ring is
divided there, and the one over the rings where the number of kinks changes; otherwise a thin cut, or a small one next to a wide one, could be
stepped over without noticing. The loop below is divided in the same way where it enters or leaves a wire.
Surface and loop have to be star-shaped about their centre: r > 0 in every direction, all bumps together. While one drags, `limitBump` in the mode stops dents next to
each other in time (dozens of them, placed in rings on purpose, still get to the centre).
The flux is asked for at no less than 1e-13 of all that can go in and out (|E₀| times the area and |q|/ε₀), which is what rounding allows.
```ts
export function surfacePoint(s: ClosedSurface, theta: number, phi: number, out?: Vec3): Vec3;
/** ∂X/∂θ × ∂X/∂φ, pointing outward (zero at the poles). */
export function surfaceNormalArea(s: ClosedSurface, theta: number, phi: number, out?: Vec3): Vec3;
export function isInsideSurface(s: ClosedSurface, p: Vec3): boolean;
export function surfaceArea(s: ClosedSurface, tol?: number): number;
export function enclosedVolume(s: ClosedSurface, tol?: number): number;
export function electricFlux(s: ClosedSurface, src: FieldSources, k: Constants, tol?: number):
  { flux: number; errorEstimate: number; evaluations: number };
/** Total charge inside. cut = some charge ball crosses the surface, however little (caps down to 1e-6 of its radius are found);
 *  its part inside is then computed by quadrature, to 1e-9·|q|. Only a second cut of the same ball that is narrower than 0.05 rad and begins right
 *  behind the end of a wide one can be missed, about 1e-7·|q|. */
export function enclosedCharge(s: ClosedSurface, src: FieldSources): { charge: number; cut: boolean };
```

## Ampère loop (`src/physics/vectors/ampere.ts`)
Loop shape: see `ClosedLoop` in types.ts. e₁ = perpendicular(normal) from vec3.ts, e₂ = normal × e₁.
```ts
export function planeBasis(normal: Vec3): [Vec3, Vec3];
export function loopPoint(l: ClosedLoop, t: number, out?: Vec3): Vec3;
export function loopTangent(l: ClosedLoop, t: number, out?: Vec3): Vec3; // dX/dt
export function magneticCirculation(l: ClosedLoop, src: FieldSources, k: Constants, tol?: number):
  { circulation: number; errorEstimate: number; evaluations: number };
/** Current threading the loop, positive along +normal. cut = a wire's cross-section crosses the loop, however little (slivers down
 *  to 1e-6 of its radius are found); its part inside is then computed by quadrature, to 1e-9·|I|. */
export function enclosedCurrent(l: ClosedLoop, src: FieldSources): { current: number; cut: boolean };
```

## Home-screen preview physics (`src/physics/previews/`)
Small but real solvers for the portals of modes not built yet.

`linear2d.ts`: exact matrix exponential of a real 2×2 matrix (all cases: distinct real, complex,
repeated and defective eigenvalues).
```ts
export type Mat2 = [number, number, number, number]; // row-major [a, b, c, d]
export function expm2(A: Mat2, t: number): Mat2;          // e^(A·t)
export function flow2(A: Mat2, x0: [number, number], t: number): [number, number];
```
`rigidBody.ts`: torque-free rigid body, Euler's equations I·ω̇ + ω × (I·ω) = 0 in the body frame,
integrated by symmetric splitting of H = Σ Lᵢ²/(2Iᵢ) into exact rotations (reversible, conserves |L|).
```ts
export interface RigidBodyState { L: Vec3; /** body-frame angular momentum */ q: [number, number, number, number]; /** w,x,y,z body→space */ }
export function rigidBodyStep(s: RigidBodyState, I: Vec3, dt: number): void; // dt < 0 inverts
export function rigidBodyEnergy(s: RigidBodyState, I: Vec3): number;          // Σ Lᵢ²/(2Iᵢ)
export function spatialAngularMomentum(s: RigidBodyState, out?: Vec3): Vec3; // R(q)·L, conserved
export function angularVelocity(s: RigidBodyState, I: Vec3, out?: Vec3): Vec3; // body frame
```
`wave1d.ts`: 1D Schrödinger equation iħ ∂ψ/∂t = −(ħ²/2m)∂²ψ/∂x² + Vψ with ħ = m = 1, periodic grid
x_j = −L/2 + j·L/n, Strang split-step Fourier (half potential, full kinetic, half potential).
```ts
export interface Wave1D { n: number; L: number; dx: number; x: Float64Array; V: Float64Array; re: Float64Array; im: Float64Array; t: number }
export function createWave1D(n: number, L: number, V?: (x: number) => number): Wave1D;
/** ψ = (2πσ²)^(−1/4)·exp(−(x − x0)²/(4σ²) + i·k0·x); σ is the standard deviation of |ψ|². */
export function setGaussian(w: Wave1D, x0: number, sigma: number, k0: number): void;
export function waveStep(w: Wave1D, dt: number): void;
export function waveNorm(w: Wave1D): number;          // Σ |ψ|²·dx
export function positionMean(w: Wave1D): number;
export function positionStd(w: Wave1D): number;
```
`pointLens.ts`: weak-field point-mass lens (G = c = 1), badge APPROXIMATION.
```ts
export function deflectionAngle(M: number, b: number): number;               // 4M/b
export function einsteinRadius(M: number, Dl: number, Ds: number, Dls: number): number; // √(4M·Dls/(Dl·Ds))
/** Lens equation β = θ − θ_E²·θ/|θ|² (angles on the sky, 2D). */
export function lensMap(theta: [number, number], thetaE: number): [number, number];
/** The two image positions along the source direction: θ± = (β ± √(β² + 4θ_E²))/2. */
export function imagePositions(beta: number, thetaE: number): [number, number];
```
`stringLoop.ts` (since milestone 6 a reference for the tests, in `tests/physics/strings/`): exact classical closed string (c = 1), X(t, σ) = ½[a(σ − t) + b(σ + t)] with
the Burden-type loop a′(u) = (cos mu, sin mu, 0), b′(v) = (cos ψ·cos nv, sin nv, sin ψ·cos nv),
m, n positive integers, a(0) = b(0) chosen so that a, b are the antiderivatives with zero mean.
```ts
export interface StringLoop { m: number; n: number; psi: number }
export function stringPosition(l: StringLoop, t: number, sigma: number, out?: Vec3): Vec3;
export function stringVelocity(l: StringLoop, t: number, sigma: number, out?: Vec3): Vec3; // ∂X/∂t
export function stringTangent(l: StringLoop, t: number, sigma: number, out?: Vec3): Vec3;  // ∂X/∂σ
```

## Colour maps (`src/render/colormaps.ts`, tested in `tests/unit/`)
Built in OKLab so that perceptual steps are even.
```ts
export function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number];
export function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number];
export function srgbEncode(x: number): number; // linear → sRGB transfer
export function srgbDecode(x: number): number;
export type ColormapKind = 'sequential' | 'diverging' | 'cyclic';
/** n·3 floats, sRGB-encoded, each in [0, 1]. */
export function buildColormap(kind: ColormapKind, n?: number): Float32Array;
```
- sequential (magnitude): OKLab lightness strictly increasing from dark to bright; consecutive OKLab
  steps ΔE equal within ±10 %.
- diverging (sign): dark at the centre, lightness symmetric (L(i) = L(n−1−i)), hues of the two halves
  clearly different (one warm, one cool); steps even within ±10 % on each half.
- cyclic (phase): steps even within ±10 %, and the wrap step (last → first) is like any other step.
