# Milestone 3 physics contract (Quantum)

This file fixes module paths, signatures and conventions for the `src/physics/` code of milestone 3. Tests are written
against it before the solvers exist, by someone who does not see the solvers. `PROMPT.md` (Mode 5) is the source of truth
for the mathematics, `docs/plans/2026-12-22-quantum-design.md` for what was decided on top. This file only pins down the API.

General rules (as in milestones 1 and 2)
- Pure TypeScript, 64-bit floats, no imports outside `src/physics/` (no three, no DOM).
- `Vec3` from `src/physics/core/vec3.ts`. Imports in tests are relative and extensionless.
- Every tolerance in a test carries a comment deriving it from the method's error (unit roundoff ε = 2⁻⁵³, order of the
  method, tails cut off by a finite box, statistical error of a sample of size N). Never loosen one to pass.
- A complex number is a pair `[re, im]` or a pair of arrays `re`, `im`.

## Random numbers (`src/physics/core/random.ts`)
The state is one unsigned 32-bit integer, so it can be saved and continued. Same generator as `rng` in the Matrices model.
```ts
export interface RandomState { s: number }                    // unsigned 32-bit integer
export function randomState(seed: number): RandomState;       // s = seed >>> 0
/** Mulberry32: advances the state, returns a number in [0, 1), a multiple of 2⁻³². */
export function nextRandom(r: RandomState): number;
/** Two independent standard normal numbers (Box–Muller) from two calls of `nextRandom`. Always finite. */
export function nextNormalPair(r: RandomState): [number, number];
```

## Units (`src/physics/quantum/units.ts`)
Wave lab: ħ = mₑ = 1 and the length unit is 1 nm. Then the energy unit is ħ²/(mₑ·nm²) and the time unit mₑ·nm²/ħ.
Atoms: Hartree atomic units (ħ = mₑ = e = 4πε₀ = 1). Values from CODATA 2018 or 2022 (they agree to 9 digits).
```ts
export const WAVE_ENERGY_EV: number;     // ≈ 0.0761996 eV
export const WAVE_TIME_FS: number;       // ≈ 8.63799 fs
export const BOHR_NM: number;            // 0.0529177…
export const HARTREE_EV: number;         // 27.2113…
export const ATOMIC_TIME_FS: number;     // 0.0241888…
/** Gyromagnetic ratio of the electron, |γ| = gₑ·μ_B/ħ, in rad/ns per mT: ≈ 0.17608596. */
export const GAMMA_E: number;
```

## Wave on a sheet (`src/physics/quantum/wave2d.ts`)
i ∂ψ/∂t = −½∇²ψ + Vψ − iWψ on a periodic square of side L with n × n cells, n a power of two. W ≥ 0 is the rate of an absorbing
layer. Cell (ix, iy) has index `j = iy·n + ix` and its centre at x = (ix − n/2)·dx, y = (iy − n/2)·dx, dx = L/n.
```ts
export interface Wave2D {
  readonly n: number; readonly L: number; readonly dx: number;
  re: Float64Array; im: Float64Array;     // ψ, n² each
  V: Float64Array;                        // potential
  W: Float64Array | null;                 // absorption rate, null = none
  lost: Float64Array;                     // probability absorbed in each cell since the last setPackets / collapse
  t: number;
}
export interface Packet {
  x: number; y: number;
  sigma: number;                          // standard deviation of |ψ|² along x and along y
  kx: number; ky: number;                 // mean momentum (ħ = 1)
  weight?: number;                        // real amplitude factor, default 1
}
export function createWave2D(n: number, L: number): Wave2D;   // ψ = 0, V = 0, W = null; throws RangeError if n is not a power of two ≥ 2
/** Coordinate of cell column (or row) i. */
export function cellCoordinate(n: number, L: number, i: number): number;
/** ψ = c·Σ weight·exp(−((x−x₀)² + (y−y₀)²)/(4σ²) + i·(kx·(x−x₀) + ky·(y−y₀)))/√(2πσ²), sampled at the cell centres
 *  (no periodic images); c makes Σ|ψ|²·dx² = 1. Sets lost = 0, t = 0. An empty list gives ψ = 0. */
export function setPackets(w: Wave2D, packets: readonly Packet[]): void;
/** `steps` Strang steps of size dt: e^(−i(V−iW)dt/2) · F⁻¹ e^(−ik²dt/2) F · e^(−i(V−iW)dt/2). Second order in dt, exact for V = W = 0,
 *  unitary for W = null. What the layer removes from a cell is added to `lost` there, so Σ|ψ|²dx² + Σ lost stays 1 to rounding.
 *  dt < 0 runs backwards exactly when W = null; with W set it throws a RangeError. */
export function splitStep(w: Wave2D, dt: number, steps?: number): void;
export interface Rect { x0: number; y0: number; x1: number; y1: number }   // cells whose centre is inside, edges included
export interface WaveReading {
  norm: number;                           // Σ|ψ|²·dx²
  lost: number;                           // Σ lost
  x: number; y: number;                   // Σ x|ψ|²dx² (not divided by the norm), likewise y
  kinetic: number;                        // ½Σk²|ψ̂|² with Parseval's normalisation: ⟨ψ|−½∇²|ψ⟩
  potential: number;                      // ΣV|ψ|²·dx²
  inside: number;                         // Σ|ψ|²·dx² over the cells in `window` (0 without one)
}
export function observe(w: Wave2D, window?: Rect): WaveReading;
/** Quadratic layer along all four edges: W = strength·(1 − d/width)² for a cell centre at distance d < width from the nearest
 *  edge of the square [−L/2, L/2]², 0 further in. */
export function absorbingLayer(n: number, L: number, width: number, strength: number): Float64Array;
/** Amplitude factor of a Gaussian detector of resolution s that found the electron at (x₀, y₀): ψ → c·exp(−|r − r₀|²/(4s²))·ψ with c
 *  such that Σ|ψ|²dx² = 1. The wave keeps its local phase, so it keeps its momentum. lost = 0; t is unchanged.
 *  Distances are to the nearest periodic image. Returns false, changing nothing, if nothing of ψ is there (norm below 1e-300). */
export function collapse(w: Wave2D, x0: number, y0: number, s: number): boolean;
```

### Drawing a position (`src/physics/quantum/sampling.ts`)
```ts
/** Index j with probability weights[j]/Σweights (weights ≥ 0, finite), by inverting the cumulative sum at u ∈ [0, 1).
 *  Never returns an index of weight 0. Returns −1 if all weights are 0. */
export function sampleIndex(weights: ArrayLike<number>, u: number): number;
export type Detection =
  | { where: 'sheet'; x: number; y: number }      // found by the detector
  | { where: 'edge'; x: number; y: number }       // the absorbing edge had taken it, in this cell
  | null;                                         // there is no wave at all
/** One run of the position experiment: with probability Σlost/(Σ|ψ|²dx² + Σlost) the edge had it; otherwise a cell with probability
 *  ∝ |ψ|², a uniform place inside the cell, plus a normal error of standard deviation s in x and in y (the detector's resolution),
 *  wrapped back into the square. `psi` holds re, im alternating; `lost` may be null. */
export function detect(psi: ArrayLike<number>, lost: ArrayLike<number> | null, n: number, L: number, s: number, r: RandomState): Detection;
```

## Hydrogen (`src/physics/quantum/hydrogen.ts`)
Atomic units, nucleus of charge 1 and infinite mass at the origin. 1 ≤ n ≤ 7, 0 ≤ l < n, |m| ≤ l (RangeError otherwise).
```ts
export function hydrogenEnergy(n: number): number;                       // −1/(2n²)
/** R_nl(r) ≥ 0 just outside the origin, ∫₀^∞ R²·r² dr = 1. R₁₀ = 2e^(−r). */
export function radial(n: number, l: number, r: number): number;
/** Y_lm(θ, φ) with the Condon–Shortley phase, ∫|Y|²dΩ = 1. Y₁₁ = −√(3/8π)·sinθ·e^(iφ). `dir` need not be a unit vector; at the origin
 *  the direction is taken as +z. */
export function sphericalHarmonic(l: number, m: number, dir: Vec3): [number, number];
/** ψ_nlm(p) = R_nl(|p|)·Y_lm(p). The axis is +z. */
export function orbital(n: number, l: number, m: number, p: Vec3): [number, number];
export interface Component { n: number; l: number; m: number; re: number; im: number }   // amplitude c at t = 0
/** The same state with Σ|c|² = 1. Components with equal (n, l, m) are added up first; zero sum gives an empty list. */
export function normaliseComponents(cs: readonly Component[]): Component[];
/** Σ cᵢ·e^(−iEᵢt)·ψᵢ(p). */
export function superposition(cs: readonly Component[], t: number, p: Vec3): [number, number];
/** ⟨a|r|b⟩ = ∫ ψ_a*·(x, y, z)·ψ_b d³r for unit amplitudes: three complex numbers. Exact selection rules: 0 unless |l_a − l_b| = 1 and |m_a − m_b| ≤ 1. */
export function dipole(a: { n: number; l: number; m: number }, b: { n: number; l: number; m: number }): [[number, number], [number, number], [number, number]];
/** ⟨r⟩(t) = Σᵢⱼ cᵢ*·cⱼ·e^(i(Eᵢ−Eⱼ)t)·⟨i|r|j⟩ for a normalised state. */
export function meanPosition(cs: readonly Component[], t: number): Vec3;
/** ⟨H⟩ = Σ|c|²·E. */
export function meanEnergy(cs: readonly Component[]): number;
```

## Spin ½ (`src/physics/quantum/spin.ts`)
χ = a|↑⟩ + b|↓⟩ along z, stored as `[Re a, Im a, Re b, Im b]`, |a|² + |b|² = 1. In a field the electron's Bloch vector turns about +B at the
rate γ·B: H = (ħ/2)·γ·B·σ with γ = `GAMMA_E` > 0 (the electron's moment points against its spin).
```ts
export type Spinor = [number, number, number, number];
export function spinUpAlong(n: Vec3): Spinor;                             // n need not be a unit vector; the overall phase is free
export function blochVector(s: Spinor): Vec3;                             // (⟨σx⟩, ⟨σy⟩, ⟨σz⟩)
/** e^(−i·w·σ/2)·χ: turns the Bloch vector right-handed by |w| about w/|w|. Unitary to rounding; w = 0 changes nothing. */
export function rotateSpinor(s: Spinor, w: Vec3): Spinor;
export function probabilityUp(s: Spinor, axis: Vec3): number;             // (1 + ⟨σ⟩·n̂)/2, in [0, 1]
/** Outcome +1 if u < probabilityUp, else −1, and the state after it: spin up or down along the axis. */
export function measureSpin(s: Spinor, axis: Vec3, u: number): { outcome: 1 | -1; state: Spinor };
/** A static field plus a field of size b1 turning about +z with angular frequency w: B(t) = B₀ + b1·(cos(wt + phase), sin(wt + phase), 0). mT and ns. */
export interface SpinField { b0: Vec3; b1: number; w: number; phase: number }
export function fieldAt(f: SpinField, t: number): Vec3;
/** One step of the fourth-order Magnus method: with B₁, B₂ = B(t + (½ ∓ √3/6)·dt), rotation by ½·γ·dt·(B₁ + B₂) − (√3/12)·(γ·dt)²·B₁×B₂.
 *  Exact for a constant field, fourth order in dt otherwise, unitary, and exactly undone by the step from t + dt with −dt.
 *  (Second order with the field at the middle of the step until 2026-12-22: at 5 mT that error reached 4 % within a minute on the screen.) */
export function spinStep(s: Spinor, f: SpinField, t: number, dt: number): Spinor;
/** Rabi's formula: probability of ↓ at time t for a spin that starts ↑ with B₀ = b0·ẑ: Ω²/(Ω² + Δ²)·sin²(½·t·√(Ω² + Δ²)), Ω = γ·b1, Δ = w − γ·b0. */
export function rabi(b0: number, b1: number, w: number, t: number): number;
```

## What the tests must show (from `PROMPT.md`, "Verify", and the design)
- The free Gaussian spreads as σ(t) = σ₀·√(1 + (t/(2σ₀²))²) and moves with ⟨x⟩ = x₀ + kx·t; the norm stays 1.
- Second order in dt (observed order) in a smooth potential; time reversal returns the start.
- Harmonic oscillator: ½(x² + y²) eigenstates have energy (nx + ny + 1); a displaced packet returns after one period.
- Tunnelling: transmission of a wide 1D-like packet through a barrier agrees with the exact plane-wave formula averaged over the packet's momenta.
- The absorbing layer: norm + lost = 1; what comes back is small and what is absorbed agrees with e^(−2∫W dx/v) along the path.
- Sampling: chi-square of many draws against |ψ|²; the share found at the edge; outcomes reproducible from the state.
- Hydrogen: normalised and orthogonal by independent quadrature; ψ satisfies the Schrödinger equation (finite differences);
  dipole elements against known values (⟨1s|z|2p₀⟩ = 128√2/243); ⟨r⟩ = ½(3n² − l(l+1)).
- Spin: precession at γB, Rabi's formula, unitarity, measurement statistics, repeated measurement gives the same result.

## `src/physics/quantum/atomSampling.ts` (added for the atoms scene)
- `profile(q, r, theta): number` is the real factor f of an orbital: ψ_nlm = f(r, θ)·e^(i·m·φ).
- `class PositionSampler(components)`; `draw(t, rng): Vec3` gives one position with probability density |ψ(r, t)|², in Bohr radii. Method: pick a
  component with probability |c|², draw r, θ and φ from that component alone, and accept with |ψ|²/(K·Σ|c_k|²·|ψ_k|²) for K components. By
  Cauchy–Schwarz that is never above 1, so the accepted points follow |ψ|² exactly, up to the tables of r and θ (piecewise constant density: 2048
  bins to r = 30·n, 1024 bins in cosθ).
- `radiusHolding(components, share): number`: the radius of the ball in which the electron is found with probability `share`, averaged over time.
