# Contract: physics of Strings (milestone 6)

Pure TypeScript, float64, in `src/physics/strings/`. `Vec3` from `src/physics/core/vec3.ts`. Functions do not change their arguments unless stated. c = 1; the tension is T₀ = 1, so a length along the string
(measured by its energy) is an energy.

## Waves (`wave.ts`)
What runs along a string in one direction is a periodic function of one length u whose values are unit vectors: directions of movement. It is a chain of arcs. It may jump between two arcs: a corner of the string.
```ts
/** A turn from one unit vector to another on the great circle between them (less than half a turn), at constant speed, over the length `length` of u. */
export interface Arc { from: Vec3; to: Vec3; length: number }
export class Wave {
  /** RangeError without arcs, for a length that is not positive, for vectors that are not of length 1 (to 1e-9), and for opposite ends. */
  constructor(arcs: readonly Arc[]);
  readonly count: number;
  readonly period: number;
  arc(i: number): Arc;
  /** u where arc i begins; start(count) = period. */
  start(i: number): number;
  /** At any real u. At a jump: the value after it. */
  value(u: number, out?: Vec3): Vec3;
  /** ∫₀ᵘ value, a closed formula. */
  integral(u: number, out?: Vec3): Vec3;
  /** Mean of the value over a period; |mean| ≤ 1. */
  readonly mean: Vec3;
  /** Mean over a period of integral(u) − u·mean. */
  readonly middle: Vec3;
  /** ∫ integral × value over the period from 0. */
  readonly area: Vec3;
  /** Where the value jumps by more than `angle` (radians, default 0.07: smaller ones can come from `fitted`). */
  corners(angle?: number): number[];
}
/** The arcs from u0 to u1 > u0 (any reals), the outer ones cut. */
export function slice(w: Wave, u0: number, u1: number): Arc[];
/** w(−u). */
export function mirrored(w: Wave): Wave;
/** Closed chain of great circles through the points, the same angle per length everywhere. RangeError if they do not make a curve. */
export function waveThrough(points: readonly Vec3[], period: number): Wave;
/** The one arc with a given integral and length whose ends differ in the direction of `along`: the integral is met to rounding. RangeError where no arc below half a turn has it: 2/π·length < |integral| ≤ length. */
export function arcWith(integral: Vec3, length: number, along: Vec3): Arc;
/** The same for any |integral| ≤ length: where one arc would have to turn by more than about 90°, two that stand still, with a jump in the direction of `along` between them. */
export function arcsWith(integral: Vec3, length: number, along: Vec3): Arc[];
/** A stretch of a wave that is given by formulas: values at the ends and in the middle, where the middle comes (share of the length), integral and length. `arcFor`: the arc that stands for it, or null if the
 *  two are more than 2.5e-4 apart: then the stretch has to be cut in two. */
export interface Stretch { first: Vec3; mid: Vec3; last: Vec3; share: number; integral: Vec3; length: number }
export function arcFor(s: Stretch): Arc | null;
/** Neighbours that one arc can stand for (to `close` at every join, default 2.5e-4) become one, with the same integral and length. Corners stay. */
export function thinned(arcs: readonly Arc[], close?: number): Arc[];
/** The same for waves that are cut at the same places: neighbours become one only where one arc will do in each of them. They stay cut at the same places and are rounded off alike, so their difference stays right to a share of
 *  itself (5e-3), where it is much smaller than 2.5e-4 too. */
export function inStep(waves: readonly (readonly Arc[])[], close?: number): Arc[][];
/** value of a − value of b at x, for two arcs of the same length: right to rounding of itself from point to point, however close they are. */
export function apart(a: Turn, b: Turn, x: number): Vec3;
/** Thinned until there are at most `most` arcs, twice as coarse each time, up to 0.016. There may be more left: corners stay. */
export function fitted(arcs: readonly Arc[], most: number): readonly Arc[];
/** The wave seen from a frame that moves with velocity v (RangeError above γ = 3000, where rounding would show). (1, value)·du is a light-like four-vector, so du′ = γ·(1 − v·value)·du. Integral and period transform to rounding. The values in
 *  between are arcs again and off by less than 1e-3: 0.06°, which nobody sees, and ten times less would take three times as many arcs. */
export function boosted(w: Wave, v: Vec3): Wave;
/** The wave seen from the frame in which its mean is zero, stretched to the same period. RangeError if it is a single direction, or nearly: a curve smaller than about 0.001 rad. */
export function balanced(w: Wave): Wave;
/** Every length multiplied so that the period is this one. */
export function stretched(w: Wave, period: number): Wave;
```

## One string (`strand.ts`)
Called `Strand` because `String` is taken. With the waves l (to smaller σ) and r (to larger σ), and L(v) = ∫₀ᵛ l, R(u) = ∫₀ᵘ r:
X(t, σ) = at + ½·[L(σ + t) − R(σ − t)], Ẋ = ½·[l(σ + t) + r(σ − t)], X′ = ½·[l(σ + t) − r(σ − t)].
In the brief's notation l = b′ and r = −a′ (closed), l(u) = F′(u) and r(u) = F′(−u) (open). Then Ẋ·X′ = ¼·(|l|² − |r|²) = 0 and Ẋ² + X′² = ½·(|l|² + |r|²) = 1.
```ts
export interface Strand {
  readonly open: boolean;
  /** Period: the length of a closed string, twice the length of an open one. */
  readonly left: Wave; readonly right: Wave;
  /** X(0, 0). */
  readonly at: Vec3;
}
/** RangeError unless both waves have the same period and the same mean (to 1e-9): otherwise the string would not close. */
export function closedStrand(left: Wave, right: Wave, at?: Vec3): Strand;
/** Free ends: r(u) = l(−u). */
export function openStrand(left: Wave, at?: Vec3): Strand;
/** Length and energy. σ runs from 0 to it. */
export function lengthOf(s: Strand): number;
/** Velocity of the whole string: the mean of either wave. Momentum = drift · length. */
export function driftOf(s: Strand): Vec3;
/** After this time the string has the same shape again: half its length (closed), its length (open). */
export function periodOf(s: Strand): number;
export function position(s: Strand, t: number, sigma: number, out?: Vec3): Vec3;
export function velocity(s: Strand, t: number, sigma: number, out?: Vec3): Vec3;
/** X′. */
export function tangent(s: Strand, t: number, sigma: number, out?: Vec3): Vec3;
/** Centre of energy. */
export function centre(s: Strand, t: number): Vec3;
/** ∫ X × Ẋ dσ about the origin. The same at every time. */
export function angularMomentum(s: Strand): Vec3;
/** Momentum and angular momentum summed along the string as it is at time t: what the scene compares with the formulas. */
export function measured(s: Strand, t: number): { momentum: Vec3; angular: Vec3 };

export interface Cusp { /** in [0, periodOf) */ t: number; /** in [0, L) */ sigma: number; at: Vec3; /** direction in which it moves at c */ dir: Vec3 }
/** Points that reach c for a moment: crossings of the two curves on the sphere. `lasting`: the curves run along each other for a stretch (a flat string), so that points move at c for longer; those are not
 *  listed. The ends of an open string always move at c and are not listed either. */
export function cusps(s: Strand): { flashes: Cusp[]; lasting: boolean };
/** Shift of a cusp to the first time it happens at or after t. */
export function nextAt(s: Strand, c: Cusp, t: number): Cusp;

/** The spot closest to a point. */
export function nearest(s: Strand, t: number, p: Vec3): { sigma: number; distance: number };
/** The spot closest to a ray (`dir` a unit vector); `along`: how far along the ray. */
export function nearestToRay(s: Strand, t: number, origin: Vec3, dir: Vec3): { sigma: number; distance: number; along: number };
```

## Knock (`knock.ts`)
A blow so short that nothing moves meanwhile adds momentum j(σ) per length. Along itself a string cannot be pushed, so only j⊥ = j − (j·X′)·X′/X′² counts. With ε = |l + j⊥| = |r + j⊥| = √(1 + 2·Ẋ·j⊥ + j⊥²),
the new string has l* = (l + j⊥)/ε and r* = (r + j⊥)/ε, and what was the length dσ is now ε·dσ. The shape at that moment stays, both constraints hold again, energy and momentum grow by what the blow gave.
```ts
export interface Blow {
  /** Middle. */
  sigma: number;
  /** Momentum offered, over the whole stretch. */
  impulse: Vec3;
  /** Half the stretch that is hit; at most half of a closed string. */
  width: number;
}
/** The string after a blow at time t: j(σ) = impulse·(1 − x²)³/N with x = (σ − blow.sigma)/width, N so that the impulse is offered in full, also where the stretch reaches beyond an end.
 *  Its own time begins at the blow, σ = 0 stays the same spot, and position(after, 0, …) is the shape position(s, t, …) had. Before the stretch both waves are what they were, after it they are only moved on.
 *  `taken`: the momentum it has really taken in, ∫j⊥ dσ. null if a wave would keep more than `MOST_ARCS` arcs, or
 *  if the blow would have to be cut into more than `MOST_PIECES` pieces (about 0.3 s): only a string that has been hit many times on one spot can come to that. */
export function knock(s: Strand, t: number, blow: Blow): { strand: Strand; taken: Vec3 } | null;
```
Closure and the balance of momentum hold to rounding, and so do the places of the string at the ends of the new arcs, because every arc is made to have the right integral (`arcWith`). Between the ends of an arc
the new directions are off by less than 1e-3, as in `boosted`, and a place by less than 5e-4 of the arc's length (a few hundredths of a millimetre on a string of 20 m). Only when a wave gets more than 900 arcs, after many blows, is it `fitted` as a whole, so that the search for cusps stays quick: then directions
are off by up to 0.03 (2°) at the joins in the worst case, and the books are as exact as before. Arcs that leave a gap below 0.065 count as joined. A blow that takes nearly all energy out of a piece can widen such a gap; beyond 0.065 it counts
as a corner, and a cusp that falls right into it is missed (seen after a dozen strong blows and more).

Many blows on one spot while nothing moves: each makes X′ = ½·(l − r) shorter by 1/ε, by ten powers of ten after a dozen of them. What counts is still only the part across X′, so its direction has to survive: both new waves are thinned in step,
and l − r is put together from what the arcs differ in (`apart`), not as a difference of values. On a ring, where the answer is known, a blow is so right to 1 % down to |X′| = 1e-8. Below |l − r| = 1e-11 it is only what the arcs were rounded off by;
from there on the stretch counts as folded to a point, which has no direction, and all of the blow counts.

## Spectrum (`spectrum.ts`)
α′·M², bosonic, D dimensions of spacetime, critical for D = 26. d = D − 2: the directions across the string's light, in which it can swing.
```ts
/** N − (D − 2)/24. */
export function openMass2(N: number, D?: number): number;
/** 2·(N + Ñ) − (D − 2)/6, for N = Ñ. */
export function closedMass2(N: number, Nt: number, D?: number): number;
/** Number of states with level N when the string can swing in d directions: the coefficient of q^N in ∏ₙ (1 − qⁿ)^(−d). RangeError beyond 2⁵³, where it would not be exact. */
export function statesAt(N: number, d: number): number;
/** The same, sorted by the spin J = −N … N in one plane: entry J + N is the coefficient of z^J·q^N in ∏ₙ 1/[(1 − z·qⁿ)·(1 − qⁿ/z)·(1 − qⁿ)^(d−2)], for d ≥ 2. */
export function statesBySpin(N: number, d: number): number[];
```

## The classical motion that belongs to a state (`swing.ts`)
Lengths in units of √α′. `Vec3` here is [x, y, h]: the plane one sees and one hidden direction.
```ts
/** `count` quanta of the overtone n. turn: round the plane one sees, one way or the other; 0: to and fro in the hidden direction. An open string has only the left wave. */
export interface Vibration { side: 'left' | 'right'; n: number; turn: 1 | -1 | 0; count: number }
/** N (left) and Ñ (right): Σ n·count. */
export function levelsOf(v: readonly Vibration[]): [number, number];
/** Spin in the plane one sees: Σ turn·count. */
export function spinOf(v: readonly Vibration[]): number;
/** What runs along the string in one direction, a function of u = σ + t (left) or σ − t (right) with the period 2π, and its derivative. Of an open string: right(u) = left(−u). */
export function running(v: readonly Vibration[], open: boolean, side: 'left' | 'right', u: number, out?: Vec3): Vec3;
export function runningSlope(v: readonly Vibration[], open: boolean, side: 'left' | 'right', u: number, out?: Vec3): Vec3;
```
X(t, σ) = left(σ + t) + right(σ − t) with 0 ≤ σ ≤ π (open) or 2π (closed). A vibration that turns contributes √(count/n)·(cos, sin) of turn·(n·(σ + t) + φ), or of turn·(n·(t − σ) + φ) on the right;
one in the hidden direction √(2·count/n)·cos of the same. The phases φ are fixed and made up: a state with a definite number of vibrations has none.
These amplitudes give each wave the level (1/2π)·∫|slope|² = Σ n·count, and the string the angular momentum J = Σ turn·count (in units of ħ, tension 1/(2πα′)): the values of the state.
With the time X⁰ = 2·√N·t (N the level of one wave) the rod of one overtone is the exact classical one, its ends at c.

## A circle as extra dimension (`circle.ts`)
ρ := R/√α′, D = 26.
```ts
/** n: momentum, w: winding, N and Ñ: levels. */
export interface Wound { n: number; w: number; N: number; Nt: number }
/** N − Ñ = n·w (the sign is a convention). */
export function allowed(s: Wound): boolean;
/** α′·M² = (n/ρ)² + (w·ρ)² + 2·(N + Ñ − 2). */
export function woundMass2(s: Wound, rho: number): number;
/** The state with n and w exchanged: the same mass at the radius 1/ρ. */
export function dual(s: Wound): Wound;
/** All masses α′·M² ≤ most at ρ, the smallest first, with all their allowed states. Masses closer than 1e-9 are one. */
export function woundSpectrum(rho: number, most: number): { mass2: number; states: Wound[] }[];
/** How fast the classical string goes round the circle, in c: momentum over energy, without the energy of the zero point. 0 for a string with nothing at all. */
export function roundSpeed(s: Wound, rho: number): number;
```

## Slice of the quintic (`quintic.ts`)
```ts
/** Point [Re z₁, Im z₁, Re z₂, Im z₂] of z₁⁵ + z₂⁵ = 1: z₁ = e^(2πik₁/5)·(cosh ζ)^(2/5), z₂ = e^(2πik₂/5)·(−i·sinh ζ)^(2/5), ζ = x + iy, |x| ≤ 1, 0 ≤ y ≤ π/2, k₁, k₂ ∈ {0, …, 4}. */
export function quinticPoint(x: number, y: number, k1: number, k2: number): Vec4;
/** |z₁⁵ + z₂⁵ − 1|. */
export function quinticError(z: Vec4): number;
/** [Re z₁, Re z₂, cos α·Im z₁ + sin α·Im z₂]. */
export function shadow(z: Vec4, alpha: number): Vec3;
/** What the shadow leaves out: cos α·Im z₂ − sin α·Im z₁. Together with the shadow it has the length of z. */
export function leftOut(z: Vec4, alpha: number): number;
/** Two directions along the surface at z, at right angles and of the same length |z₁|⁴ + |z₂|⁴ under the root: (−z₂⁴, z₁⁴) and i times that. Never zero, also not at the corners, where the formula in ζ has no derivative. */
export function quinticTangents(z: Vec4): [Vec4, Vec4];
/** A net over the 25 pieces, k₁ running fastest: per piece (across + 1)·(along + 1) points, x running fastest. `across` even, so that x = 0, where pieces meet, is on the net. */
export function quinticNet(across: number, along: number): { z: Float64Array /* 4 per point */; at: Float64Array /* x, y per point */; index: Uint32Array; points: number; indices: number /* both per piece */ };
/** What the first so many pieces make together, counted from the edges that are glued: separate parts, holes, open ends. */
export function quinticTopology(pieces: number): { parts: number; holes: number; ends: number };
```
The 25 pieces hang together: the edge y = 0, x < 0 of k₂ is the edge y = 0, x > 0 of k₂ + 1, and the edge y = π/2, x > 0 of k₁ is the edge y = π/2, x < 0 of k₁ + 1. Open edges are only at |x| = 1.

## Convex bodies (`src/physics/core/convex.ts`), for the diamond of the intro
```ts
/** The body lies where n·x ≤ w; n has the length 1. */
export interface Plane { n: Vec3; w: number }
/** The faces of the body that several planes leave of space: the number of the plane and its corners, against the clock seen from outside. A plane that touches the body in an edge or a corner at most has none, and one given twice counts once.
 *  Throws a RangeError without planes, or if the body has no end on some side. */
export function convexFaces(planes: readonly Plane[]): { plane: number; corners: Vec3[] }[];
```

## For the tests
- Two uniform great circles, once round, normals at the angle ψ: `stringPosition` of `tests/physics/strings/stringLoop.ts` is the same string (exact formula).
- Rotating rod, open: F′ once round a great circle in the period 2L. Length of the rod 2L/π, J = L²/(2π) = α′E² with α′ = 1/(2π·T₀). Closed, the same rod folded double (r(u) = l(−u) once round in the period L): J = L²/(4π) = α′E²/2.
- Ring at rest (r(u) = −l(u)), radius L/(2π): it shrinks as (L/2π)·|cos(2πt/L)| and is a point after L/4.
- Square at rest with the side s = L/4: corners split and run at c; at t = s/2 it is a square turned by 45°, at t = s a point. (Each side moves inwards only where a corner has passed.)
- Knock of a string at rest: energy after it √(1 + j²) per length, so ΔE = ∫(√(1 + j⊥²) − 1)dσ. A blow along a straight stretch changes nothing.
- Boost of a loop at rest by v: energy γ·L, momentum −γ·v·L. The world surface is the same: a point X(t, σ), transformed, lies on the string of the other frame.
- States for d = 24: 1, 24, 324, 3200, 25650, 176256, 1073720. d = 1: the partitions 1, 1, 2, 3, 5, 7, 11.
- At the level N = 1 there are D − 2 states, as many directions as a vector without mass has; one with mass needs D − 1. At N = 2 there are (D − 2)·(D + 1)/2, a symmetric tensor without trace in D − 1 directions, whatever D is.
- The largest spin at the level N is N, once: J = α′·M² + 1 (open). Closed: 2N, so J = α′·M²/2 + 2.
- Graviton N = Ñ = 1: M² = 0; tachyon −4/α′ (closed), −1/α′ (open). At ρ = 1 the state n = w = 1, N = 1, Ñ = 0 has no mass.
