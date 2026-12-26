# Milestone 4 physics contract (Relativity)

This file fixes module paths, signatures and conventions for the `src/physics/` code of milestone 4. Tests are written against it before the
solvers exist, by someone who does not see the solvers. `PROMPT.md` (Mode 4) is the source of truth for the mathematics,
`docs/plans/2026-12-23-relativity-design.md` for what was decided on top. This file only pins down the API.

General rules (as in milestones 1 to 3)
- Pure TypeScript, 64-bit floats, no imports outside `src/physics/` (no three, no DOM).
- `Vec3` from `src/physics/core/vec3.ts`. Imports in tests are relative and extensionless.
- Every tolerance in a test carries a comment deriving it from the method's error (unit roundoff ε = 2⁻⁵³, order of the method, terms left out).
  Never loosen one to pass.
- No function changes its arguments unless its description says so.
- "Direction of sight" n: unit vector from the eye towards where the light comes from. The light itself travels along −n.

## Blackbody light (`src/physics/core/blackbody.ts`)
```ts
/** Planck's law per wavelength, B_λ(T) in W·sr⁻¹·m⁻²·nm⁻¹. 0 for T ≤ 0. No overflow for small nm·T. */
export function planck(nm: number, T: number): number;
/** CIE 1931 2° colour matching functions, the multi-lobe fit of Wyman, Sloan and Shirley (2013) with the constants of its Table 1. */
export function cie1931(nm: number): Vec3;
/** 683 lm/W · ∫ B_λ·(x̄, ȳ, z̄) dλ over 360 to 830 nm. The second entry is the luminance in cd/m². */
export function blackbodyXYZ(T: number): Vec3;
/** Linear sRGB (D65) of an XYZ colour; may be negative outside the gamut. */
export function xyzToLinearSrgb(xyz: Vec3): Vec3;
/** Colour alone: linear sRGB, negative parts set to 0, largest part 1. (0, 0, 0) for T ≤ 0. */
export function blackbodyColor(T: number): Vec3;
```
A blackbody at T seen with Doppler factor D is exactly a blackbody at D·T, in every wavelength and in absolute radiance. So its total radiance goes with D⁴ and
what the eye gets of it is `blackbodyXYZ(D·T)`. A star too small to be resolved also shrinks in solid angle by D², so its light goes with `blackbodyXYZ(D·T)`/D².

## Special relativity (`src/physics/relativity/lorentz.ts`), c = 1
β is the velocity of the observer in the rest frame of the stars. All boosts are pure (no rotation of the axes).
```ts
export type SpacetimeEvent = [t: number, x: number, y: number, z: number];
/** γ = 1/√(1 − β²). Throws a RangeError if |β| ≥ 1. */
export function gammaOf(beta: Vec3): number;
/** Celerity u = γβ, and back: β = u/√(1 + u²) (always slower than light). */
export function celerity(beta: Vec3): Vec3;
export function betaOf(u: Vec3): Vec3;                      // rounds to 1 for u above about 10⁷
/** The event in the frame that moves with β: t′ = γ(t − β·x), x′ = x + (γ²/(γ+1)·β·x − γt)·β. */
export function boost(e: SpacetimeEvent, beta: Vec3): SpacetimeEvent;
/** −Δt² + |Δx|². */
export function interval(a: SpacetimeEvent, b: SpacetimeEvent): number;
/** Velocity, in the outer frame, of something that moves with v in a frame that itself moves with u: u ⊕ v. |u| < 1; v may be light, |v| = 1. */
export function addVelocities(u: Vec3, v: Vec3): Vec3;
/** Direction of sight in the observer's frame for direction n in the rest frame of the stars: cos θ′ = (cos θ + β)/(1 + β·cos θ), same azimuth. Unit vector. */
export function aberrate(n: Vec3, beta: Vec3): Vec3;
/** D = γ(1 + β·n): frequency for the observer over frequency in the rest frame of the stars. */
export function doppler(n: Vec3, beta: Vec3): number;
/** Where the eye sees a point that rests at x (stars' frame, relative to the eye): the event on the eye's past light cone, in the observer's frame:
 *  x′ = x + (γ²/(γ+1)·β·x + γ|x|)·β. Direction = aberrate(x/|x|, β), distance = doppler(x/|x|, β)·|x|. */
export function seenAt(x: Vec3, beta: Vec3): Vec3;
/** Where the observer measures it: the point's position at the observer's own moment t′ = 0: x − (γ/(γ+1))·(β·x)·β, so x∥/γ along β. */
export function measuredAt(x: Vec3, beta: Vec3): Vec3;
/** For a point at x now, moving with constant w (|w| < 1): the time t ≤ 0 at which it sent the light that arrives at the origin now: |x + w·t| = −t. */
export function retardedTime(x: Vec3, w: Vec3): number;
/** β for the picture when the warp is drawn `scale` times as strong: same direction, rapidity scale·artanh|β|. scale ≥ 0; the result is kept below 1 (γ ≤ 10⁶). */
export function warpBeta(beta: Vec3, scale: number): Vec3;
/** The slowest frame in which two events happen at the same time: β = Δt·Δx/|Δx|². Null if they are not spacelike (|Δt| ≥ |Δx|). */
export function simultaneousFrame(a: SpacetimeEvent, b: SpacetimeEvent): Vec3 | null;
```

## The pilot (`src/physics/relativity/pilot.ts`), c = 1
```ts
export interface Pilot {
  x: Vec3;        // position in the stars' frame
  u: Vec3;        // celerity γβ
  t: number;      // time at home (stars' frame)
  tau: number;    // the pilot's own time
}
/** `dtau` of the pilot's time with proper acceleration a, whose axes are those of the pure boost at the start of the step. Exact for a thrust that keeps its
 *  direction for the pilot (hyperbolic motion, any starting velocity), whatever the size of dtau ≥ 0. a = 0 coasts exactly. Changes p.
 *  Across the motion the axes of the pure boost turn a little against the pilot's gyroscopes during a step (Thomas precession), so many short steps with the same a mean "always
 *  the same direction on the axes of the pure boost", and one long step "the same direction for the gyroscopes". Along the motion both are the same. */
export function thrustStep(p: Pilot, a: Vec3, dtau: number): void;
```
With s = a·Δτ (vector), S = sinh|s|, C = cosh|s|, ŝ its direction, γ and u before the step: Δ(t′, x′) = (S/|a|, (C − 1)/|a|·ŝ) in the frame at the start and new
4-velocity (C, S·ŝ) there; both go back to the stars' frame with the boost of −β. No division by |a|: small and zero thrust are as accurate as large.

## Around a black hole: closed forms (`src/physics/relativity/schwarzschild.ts`), G = c = M = 1
All radii are the Schwarzschild r (circumference/2π), in units of GM/c².
```ts
export const HORIZON = 2, PHOTON_SPHERE = 3, ISCO = 6;
export const CRITICAL_IMPACT: number;                       // 3√3
/** dτ/dt of a clock at rest at r: √(1 − 2/r); 0 for r ≤ 2. */
export function staticRate(r: number): number;
/** dτ/dt of a clock on a circular orbit: √(1 − 3/r); 0 for r ≤ 3. */
export function circularRate(r: number): number;
/** Speed on a circular orbit as measured by someone at rest there: 1/√(r − 2), for r > 3. NaN for r ≤ 3. */
export function circularSpeed(r: number): number;
/** Ω = dφ/dt = r^(−3/2). */
export function orbitalRate(r: number): number;
/** Energy and angular momentum per mass on a circular orbit: (1 − 2/r)/√(1 − 3/r), √r/√(1 − 3/r). NaN for r ≤ 3. */
export function circularEnergy(r: number): number;
export function circularMomentum(r: number): number;
/** Frequency far away over frequency in the disk, g = √(1 − 3/r)/(1 − Ωλ); λ = photon's angular momentum over energy, positive along the rotation. */
export function diskShift(r: number, lambda: number): number;
/** Closest approach of light with impact parameter b > 3√3: largest root of r³ − b²r + 2b² = 0. NaN for b ≤ 3√3. */
export function closestApproach(b: number): number;
/** Total bending of light from far away to far away, exact (elliptic integral). Infinity at and below 3√3. */
export function deflection(b: number): number;
/** Exact advance of the closest point per orbit between the turning points rMin < rMax: 2∫_{−π/2}^{π/2} dt/√(1 − 2(u₁ + u₂ + u(t))) − 2π, u₁ = 1/rMax, u₂ = 1/rMin,
 *  u(t) = (u₁+u₂)/2 + (u₂−u₁)/2·sin t. Written so that nothing cancels for wide orbits. NaN if there is no such bound orbit (1 − 2u₁ − 4u₂ ≤ 0). */
export function periapsisAdvance(rMin: number, rMax: number): number;
/** Nearest and farthest radius of a bound orbit with energy E < 1 and angular momentum L per mass, from the roots of 2u³ − u² + 2u/L² + (E² − 1)/L² = 0.
 *  Null if the body is not bound outside the hole (E ≥ 1, or it falls in). Equal radii on a circle. */
export function turningPoints(E: number, L: number): [rMin: number, rMax: number] | null;
/** Height of Flamm's paraboloid, 2√(2(r − 2)); 0 for r ≤ 2. */
export function flamm(r: number): number;
/** Speed at which space falls in: √(2/r). */
export function rainSpeed(r: number): number;
/** Time (own time = T) to fall from r₁ to r₂ < r₁ for someone who fell from rest far away: (√2/3)(r₁^{3/2} − r₂^{3/2}). */
export function rainTime(r1: number, r2: number): number;
```

## Coordinates that fall in (used by the next two modules)
Painlevé–Gullstrand: ds² = −dT² + |dx − V·dT|², x flat Cartesian with |x| = r, V(x) = −√(2/r)·x/r. Regular at r = 2. T is the time of the "rain", observers who fell from
rest far away; they move with dx/dT = V and their axes are the Cartesian ones. A clock at rest runs at √(1 − 2/r) in T as in Schwarzschild's t. Every observer is given by the velocity
β relative to the rain. At rest at r > 2 that is β = +√(2/r)·x/r.

## Light (`src/physics/relativity/photon.ts`)
For light of energy 1 in the rain's frame seen in direction n: energy at infinity E = 1 + √(2/r)·(n·x)/r, angular momentum L = −x × n. Followed backwards from the eye it starts with
dx/dλ = n − V(x) and obeys d²x/dλ² = −3h²x/r⁵ with h = |L|, inside the horizon too. First integral: |dx/dλ|² = E² + 2h²/r³.
```ts
export interface Sight {
  /** 'sky': the light came from far away, from direction `sky`. 'hole': the way back ends at the horizon or the centre, or E ≤ 0: nothing is seen there. */
  fate: 'sky' | 'hole';
  sky: Vec3 | null;
  E: number;
  L: Vec3;
  /** Where the way back crosses the plane through the centre with normal `plane`, outside r = 2, nearest to the eye first. */
  crossings: Vec3[];
}
/** Follow the light seen by a rain observer at x (any r > 0) in direction n backwards. `tol`: relative error per unit of angle (default 1e-10); near the critical impact
 *  parameter it grows like the path itself. Without `plane` (a normal of any length) there are no crossings.
 *  An eye outside sees 'hole' as soon as the way back reaches r = 2, one inside as soon as it leads inwards again (light with E ≈ 0). At most 4 crossings are listed.
 *  It comes to an end for every direction and every tol: after 10 turns or 20 000 steps the light counts as the hole's. */
export function traceSight(x: Vec3, n: Vec3, plane?: Vec3, tol?: number): Sight;
/** Velocity of someone at rest at x relative to the rain, √(2/r)·x/r. Throws a RangeError for r ≤ 2. */
export function restBeta(x: Vec3): Vec3;

/** For an eye at radius r: in which direction (rain frame) it sees things at other places, by the shortest way round the hole. */
export interface SeenMap { readonly r: number }
export function seenMap(r: number): SeenMap;
/** Direction of sight (rain frame) in which an eye at x, |x| = m.r, sees a point at p. Null if none arrives (p at r ≤ 2 for an eye outside). Error below 1e-3 rad for
 *  |p| from 2.05 to 100 and angles between x and p up to 0.98π. */
export function seenDirection(m: SeenMap, x: Vec3, p: Vec3): Vec3 | null;
/** The same, followed exactly instead of read from the table, with the time T the light was under way. One answer outside. Two for a point inside the horizon seen from further
 *  in (|x| < |p| < 2): light sent outwards and light sent inwards both reach the eye; the first answer is the one with E > 0. Empty if none arrives. */
export interface SeenLight {
  n: Vec3;
  delay: number;
  /** Momentum of this light at p in the rain's frame there, if its energy in the rain's frame at the eye is 1. A body at p with momentum P per mass sends it with
   *  frequency γ|sent| − P·sent; the eye gets γ(1 + β·n). Their ratio is D. */
  sent: Vec3;
}
/** `m` gives the first guess; null: found by halving, quicker for a few points per place of the eye. Empty where no path is found. */
export function seenLight(m: SeenMap | null, x: Vec3, p: Vec3): SeenLight[];
```

## Table of paths (`src/physics/relativity/lightTable.ts`)
For a picture with millions of lines of sight from one place. A path lies in a plane and, for an eye at radius r, depends on one number: the angle ψ = atan2(v_t, v_r) between the
outward direction and the start of the way back, v = n + √(2/r)·x̂. Straight light arrives from the angle φ = ψ, bent light from φ = ψ + bend(ψ). The edge of the shadow lies at
ψ_c = atan2(u₀, −w_c), w_c = (1 − 3u₀)·√((1 + 6u₀)/27), u₀ = 1/r; light from the sky has ψ < ψ_c. There the bend grows like −ln|ψ − ψ_c|, so the columns are evenly spaced in
s = ln(d/(D − d)), with d = |ψ − ψ_c| and D the width of that side: close to the edge and close to the radial directions they lie as dense as needed.
```ts
export class LightTable {
  /** Columns per side of the edge (default 320). */
  constructor(columns?: number);
  /** Follow all paths for an eye at r > 0. `strength`: part of the bending that is drawn (0: straight lines, 1: physics). True if anything had to be computed. */
  set(r: number, strength?: number): boolean;
  /** Layout for the GPU, float32: see the file. */
  readonly bend: Float32Array; readonly nodes: Float32Array;
}
/** Where a line of sight enters the table: fate, start of the way back (v_r, v_t), ψ, its distances d to the edge of the shadow and e to the radial direction. */
export function aim(t: LightTable, out: Vec3, n: Vec3): Aim;
/** The angle φ the light arrives from, and u = 1/r at the angles `meet` + k·π (k < 4) on the way. */
export function read(t: LightTable, a: Aim, meet?: number): { phi: number; hits: { angle: number; u: number }[] };
/** The first angle in (0, π] at which the path's plane meets the plane through the centre with this normal. */
export function meeting(out: Vec3, side: Vec3, normal: Vec3): number;
/** All three together: direction of the sky and the crossings of a ring (inner ≤ r ≤ outer, inner ≥ 4) for an eye at `out`·r, as the shader does it, but in float64. */
export function lookUp(t: LightTable, out: Vec3, n: Vec3, ring?: { normal: Vec3; inner: number; outer: number }): { seen: boolean; sky: Vec3; crossings: Vec3[] };
```
Error of `lookUp` against `traceSight`: at most 1e-5 rad for the sky (a pixel at the strongest zoom, 12° over 1864 pixels, is 1.1e-4 rad) and 1e-5 relative for the radius of a crossing,
for light that misses the edge by more than 1e-5·b. Crossings are found up to φ = 4π. The shader reading it is `src/gpu/lightTable.ts`.

## Bodies (`src/physics/relativity/fall.ts`)
The momentum per mass p in the rain's frame (a flat Cartesian vector) makes it a Hamiltonian system in T: H = γ + p·V(x), γ = √(1 + |p|²).
dx/dT = p/γ + V, dp/dT = √2·r^(−3/2)·(p − (3/2)(p·x̂)x̂), dτ/dT = 1/γ. Proper acceleration a (axes of the pure boost from the rain's frame) adds (a + p·(p·a)/(γ+1))/γ to dp/dT.
```ts
export interface FallingBody { x: Vec3; p: Vec3; T: number; tau: number }
/** H, the conserved energy per mass (1 = at rest far away). */
export function bodyEnergy(b: FallingBody): number;
/** x × p, conserved. */
export function bodyMomentum(b: FallingBody): Vec3;
/** A body at x (r > 2) with velocity v as measured by someone at rest there. T = tau = 0. Throws a RangeError for r ≤ 2 or |v| ≥ 1. */
export function launch(x: Vec3, v: Vec3): FallingBody;
/** Its velocity as measured by someone at rest where it is; null for r ≤ 2. */
export function velocityAtRest(b: FallingBody): Vec3 | null;
/** Where the fall ends: at this radius the tidal forces grow without limit and nothing is integrated further. */
export const CENTRE = 0.02;
/** Move the body by dT > 0 with adaptive steps (Dormand–Prince 5(4)). `tol` (default 1e-10) is the largest error per step: of x relative to r, of p relative to 1 + |p|, of the
 *  own time relative to the length of the step. Returns 'centre' if it reached r = CENTRE;
 *  then the body stays there with the T and tau of its arrival. Changes b. */
export function advanceBody(b: FallingBody, dT: number, thrust?: Vec3, tol?: number): 'moving' | 'centre';
/** Proper acceleration that holds a body in place at x: 1/(r²·√(1 − 2/r)) outwards. Throws a RangeError for r ≤ 2. */
export function hoverThrust(x: Vec3): Vec3;
```

Light in the same coordinates, forwards in time: dx/dT = k/|k| + V, dk/dT = √2·r^(−3/2)·(k − (3/2)(k·x̂)x̂). H = |k| + k·V(x) and x × k are conserved.
```ts
export interface LightRay { x: Vec3; k: Vec3; T: number }
/** A flash from someone at rest at x (r > 2) into the direction `dir` (unit vector, that person's axes), |k| = 1 for the rain there, T = 0. RangeError for r ≤ 2. */
export function shootLight(x: Vec3, dir: Vec3): LightRay;
/** As `advanceBody`; the error of k counts relative to |k|. */
export function advanceLight(l: LightRay, dT: number, tol?: number): 'moving' | 'centre';
/** H and x × k. */
export function lightEnergy(l: LightRay): number;
export function lightMomentum(l: LightRay): Vec3;
```

## Many masses (`src/physics/relativity/weakField.ts`), first order in Φ/c²
`m` is G·M, so G does not appear. A mass is a ball of even density: outside −m/r, inside −m(3R² − r²)/(2R³).
```ts
export interface Mass { x: Vec3; v: Vec3; m: number; radius: number }
export function potential(p: Vec3, masses: readonly Mass[]): number;
export function gravity(p: Vec3, masses: readonly Mass[]): Vec3;       // −∇Φ
/** dτ/dt of a clock at p moving with v: √(1 + 2Φ/c² − (1 − 2Φ/c²)v²/c²); 0 where that would be negative. */
export function clockRate(p: Vec3, v: Vec3, masses: readonly Mass[], c: number): number;
/** One step of Newton's gravity between all masses, fourth order, symplectic and time-reversible (Forest–Ruth). Two masses closer than R = R₁ + R₂ attract
 *  each other as a point and a ball of radius R do, so the force stays finite and equal and opposite. Changes the masses. */
export function nbodyStep(masses: Mass[], dt: number): void;
export function totalEnergy(masses: readonly Mass[]): number;          // kinetic + the potential energy that belongs to that force, times G
export function totalMomentum(masses: readonly Mass[]): Vec3;          // Σ m·v
export function totalAngularMomentum(masses: readonly Mass[]): Vec3;   // Σ m·x × v
/** First-order change of the direction of sight n from x for light from far away: Σ (2m/(c²b))(1 + s/d)·e, with d the distance eye–mass, s = d·cos of the angle to it,
 *  b the distance of the mass from the line, e the unit vector from the line to the mass. n + bend is where the light came from. Masses are points here; b = 0 adds nothing. */
export function bend(x: Vec3, n: Vec3, masses: readonly Mass[], c: number): Vec3;
/** How far the way back has moved sideways from the straight line at distance D: Σ (2m/(c²b))(D·s/d + d_D − d)·e, d_D = distance of the mass from the point x + D·n. */
export function shiftAt(x: Vec3, n: Vec3, D: number, masses: readonly Mass[], c: number): Vec3;
/** Angle of the Einstein ring, √(4m/c² · (D_S − D_L)/(D_L·D_S)). 0 if the source is not behind the lens. */
export function einsteinAngle(m: number, c: number, dLens: number, dSource: number): number;
/** Path of light from x along n (unit vector) through the field at this moment, with the index of refraction 1 − 2Φ/c²: d²x/dσ² = ½∇(index²), |dx/dσ| = index. RK4 with
 *  `steps` equal steps of σ = length/steps. Returns steps + 1 points, x first. */
export function traceLight(x: Vec3, n: Vec3, masses: readonly Mass[], c: number, length: number, steps: number): Vec3[];
```

## Constants (`src/physics/relativity/units.ts`)
```ts
export const C_SI = 299792458;               // m/s
export const GM_SUN = 1.32712440018e20;      // m³/s²
export const AU_M = 1.495978707e11;          // m
export const SUN_LENGTH_M: number;           // GM/c² = 1476.625… m
export const SUN_TIME_S: number;             // GM/c³ = 4.92549…e-6 s
```

## Known values the tests should hold
Critical impact 3√3, photon sphere 3, innermost stable orbit 6; deflection → 4/b + 15π/(4b²); Mercury (a = 5.7909e10 m, e = 0.20563, period 87.969 d) ≈ 43″ per century; two
boosts compose to the velocity-addition formula (up to a rotation if they are not parallel); the longest fall from the horizon to the centre takes π of own time (from rest
at r = 2); luminance of a blackbody at 2042 K ≈ 6·10⁵ cd/m² (the old definition of the candela).
