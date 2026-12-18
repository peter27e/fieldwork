# Game engine blueprint

> **Status: draft for the user's review** (2026-12-18, branch `game-engine-blueprint`, based on `main` 164fbbd).
> It changes no code. Nothing in it is a decision until the user approves it. Open questions are in
> section 7, risks in section 8.

Markers used throughout:
- **[code]**: checked in the code at 164fbbd.
- **[measured]**: a measured number from PROGRESS.md (the user's fps reading or the headless profile).
- **[est.]**: my estimate or inference. Measure it before relying on it.
- **⚠ could block the game**: a physics or technical choice that VISION.md says the user must hear about
  before it is built.
- Labels: G1–G9 are today's gaps (2.2); V, MA, T, R, QU, S plus a number are issues of Vectors, Matrices,
  Tensors, Relativity, Quantum, Strings (section 4); Q1–Q13 are open questions (section 7).

## 1. Goal and non-goals

**Goal.** Describe how the simulations of all six modes become parts of one engine that a first-person
game can run. Several simulations sit side by side in one world. Each one answers "what acts here?".
Their visuals are an optional layer.

**Non-goals.**
- Story, goals, progression, world structure, art direction, and which in-world effect each phenomenon
  has. VISION.md says these are undecided. Any example here is labelled "example only, not a proposal".
- Building the engine now. Section 6 separates the few cheap changes for milestone 2 from everything
  that waits until the game is built.
- Changing the sandbox, the `Mode` interface or any physics in PROMPT.md. `Mode` stays the sandbox's
  adapter; the game would use sims and views directly.

## 2. What exists today

### 2.1 The Vectors split [code]

| Part | File | What it does |
|---|---|---|
| `VectorsSim` | `src/modes/vectors/sim/vectorsSim.ts` (464 lines) | Objects (`VObject[]`), constants `k`, CPU float64 test particles, fixed step `DT = 0.25` (≈ 8.34 ps), `step(dir: 1 \| -1)`, `reset()`, `add` / `remove` / `duplicate`, then `changed()` (bumps `revision`). Queries: `fieldAt(p)`, `fieldAtWorld(p)`, `forceOn(q, v, p)`. Challenge judging. `serialize()` → `SimState { objects, constants, challenge }`. No DOM, no Three.js (layering test). |
| `Region` | `src/modes/vectors/sim/region.ts` (29 lines) | `{ center, halfSize, worldPerCm }`, `toLocal`, `toWorld`, `clampToRegion`. Axis-aligned cube, no rotation. `SANDBOX_REGION` = origin, 12 cm, 1. |
| `VectorsView` | `src/modes/vectors/vectorsView.ts` (1011 lines) | One `THREE.Group` (`root`) placed by `placeRoot(root, region)`. Lines, objects, GPU beam (`GpuSwarm`, 128² slots), flow tracers (72²), slice (192² texture computed on the CPU), labels. Picks with rays, not pixels. `setDetail(VectorsDetail { simScale, isoResolution })`. |
| `VectorsMode` | `src/modes/vectors/vectorsMode.ts` (1185 lines) | Implements `Mode`: camera, orbit controls, field worker, pointer editing, selection, UI, formulas. Maps the app's `QualityState` to `VectorsDetail` (`detailFor`). |
| Field worker | `fieldWorker.ts`, `sim/fieldCompute.ts` | Field lines, equipotentials, Gauss and Ampère integrals. Replies are tagged with the sim revision of their request. |
| App loop | `src/app/app.ts`, `src/app/clock.ts` | One `SimClock` for the active mode: `advance(realDt, mode.time().stepsPerSecond)` gives n steps, then `mode.step(dt)` n times and `mode.render(alpha)`. Frame time capped at 0.1 s, at most 2000 steps per frame. |
| Previews | `src/modes/home/previews.ts`, `src/physics/previews/` | Six small sims run side by side on the home screen, each with its own `FixedSteps` clock (400, 250 and 350 steps/s for Vectors, Tensors, Quantum). The only place today where several sims run at once. |

Saves are `{ app: 'fieldwork', version: 1, mode, scene, state }`. Vectors' `state` is
`{ v: 1, objects, view, constants, challenge, palette }`: `sim.serialize()` plus view settings [code].

### 2.2 Gaps for the game

From PROGRESS.md ("Game readiness", "Known bugs") and the code:

| # | Gap | Where | Cost to close |
|---|---|---|---|
| G1 | GPU glue is in the mode. After a sim change, `VectorsMode.afterSimChange` pushes sources into beam and tracers, `syncGuns` rebuilds the guns, and `render()` runs the queued beam steps (`gpuPending`, cap 480 per frame). A host that reuses `VectorsView` must copy this. | `vectorsMode.ts` | small: about 60 lines move into the view |
| G2 | The zero-flux and Ampère challenges are judged only after a host runs `computeField` and calls `sim.setIntegrals(revision, …)`. The request mixes integrals with view settings (line density, iso resolution). | `VectorsMode.requestField` | small: the sim builds its own integrals request |
| G3 | One region per sim, tested alone. Several regions at once are untested. `Region` has no rotation; drag-plane normals assume no rotated parent. | `region.ts`, view | small test now; rotation later |
| G4 | A save holds the setup, not the running state: `deserialize` calls `load`, which restarts every particle at t = 0. | `vectorsSim.ts` | small for CPU particles; the beam needs a readback |
| G5 | The beam's state exists only in float32 GPU textures. Nothing on the CPU can ask where the beam is; readback is used only by the test harness (`readRenderTargetPixelsAsync` in `gpgpu.ts`). The beam can be seen but cannot act on anything. | `gpuSwarm.ts` | see 3.7 |
| G6 | Up close: the charge halo becomes a flat disc; equipotentials show facets (72³ cells of 0.33 cm); slice texels are 0.125 cm; points and lines have fixed pixel sizes. Editing assumes an orbit camera. | view, mode | medium (3.8) |
| G7 | Source caps per region come from GPU uniform arrays: 16 charges, 8 wires, 4 guns. | `model.ts`, `fieldsGLSL.ts` | fine per region |
| G8 | One sandbox alone takes a full 60 Hz frame or more at high and ultra (16.7–20 ms) [measured]. JS is ≈ 0.6 ms of it [measured, headless profile]. The GPU part is not split up. | — | measurement first (5.1) |
| G9 | Badge, honesty notes and probe formatting live in the mode (`InfoContent`, `ProbeReading`), not in the sim. A host that only has the sim cannot tell what is exaggerated. | `mode.ts` | small, later |

Already fit for the game [code]: the sim runs in Node with no stand-ins. It answers queries at any point,
inside or outside its cube. Exaggerations are named settings (c and ε₀ in "What if?", the time scale of
3000 steps/s, `worldPerCm`). Pausing one sim means not calling `step`. Detail comes in from the host.

## 3. Engine core

The core is the Vectors pattern made general:

```
player's real time ─┬─ RegionClock ── VectorsSim ──(optional)── VectorsView ─┐
                    ├─ RegionClock ── MatricesSim ─(optional)── MatricesView ├─ host scene, camera
                    └─ RegionClock ── QuantumSim ──(optional)── QuantumView ─┘
bodies (player, objects, tools) ── query and edit each sim through the same calls a slider uses
```

The **sim** is headless (natural units, local coordinates, fixed step). The **region** says where it sits
and at what visual scale; the **clock**, how fast its time runs against the player's real time. The
**view** is optional and only reads the sim. The host owns camera, input, the player and the frame.

### 3.1 The simulation interface

Sketch, document only. It is extracted when the game starts (section 6), not now:

```ts
/** What the engine needs from every headless sim. Names follow VectorsSim. */
export interface RegionSim<State = unknown> {
  readonly region: Readonly<Region>;
  readonly timing: SimTiming;
  readonly revision: number;            // bumped by every change; views and workers compare it
  step(dir: 1 | -1): boolean;           // one fixed step; false if impossible
  time(): number;                       // simulated time, natural units
  reset(): void;                        // back to t = 0 with the same setup
  serialize(): State;                   // carries its own version `v`
  deserialize(s: unknown): void;
  actOn(body: BodyProbe): BodyEffect;   // what the sim does to a body (3.5)
  honesty(): Honesty;                   // badge and named exaggerations (5.5)
  jumpTo?(t: number): void;             // closed-form sims only: any time, exactly
}

export interface SimTiming {
  dt: number;              // fixed step, natural units (Vectors: DT = 0.25)
  stepsPerSecond: number;  // at 1× (Vectors: STEPS_PER_SECOND = 3000)
  reversible: boolean;
}
```

Deliberately not generic:
- **Objects.** A tool that places a charge knows it talks to a Vectors region. Each sim keeps its typed
  `add` / `remove` / in-place edit followed by `changed()`, as `VectorsSim` does. A slider, a game tool
  and a Node test call the same methods.
- **Point queries.** Each mode keeps its own typed query (`fieldAt` → E, B, φ in Vectors; section 4 for
  the others). Only the effect on a body is generic.
- **Pause, speed, reverse.** They belong to the clock (3.3), not the sim.

### 3.2 World and regions

Generalised `Region`:

```ts
export interface Region {
  center: Vec3;          // world position of the sim's local origin
  halfSize: number;      // half the cube's edge, in the sim's own unit (cm, dimensionless, M, …)
  worldPerUnit: number;  // named visual scale: world units per local length unit
}
```

The only change is `worldPerCm` → `worldPerUnit`: Matrices has no length unit and Relativity measures
in M. Each sim names its unit in its doc comment. A `rotation` comes later, and only if the game needs
it: `toLocal` then applies Rᵀ, and vector results (E, a force) must be rotated back to world axes.
A world is a list of `{ id, sim, clock, view? }`; a region without a view runs headless.

- **Side by side.** Nothing global stops several sims today [code]: `VectorsSim` keeps its state in the
  instance. Module-level state is limited to the id counter in `model.ts` and scratch buffers in
  `src/physics/core/ode.ts` and `quadrature.ts`. The scratch buffers are safe for several sims on one
  thread because every call is synchronous; a worker gets its own copy.
- **Overlap.** Two regions of the same mode should be one sim, not two: fields of one linear theory
  superpose exactly inside one sim. Regions of different modes may overlap; their effects add on a body
  and their visuals overlap. Whether overlap is allowed at all is Q4.
- **Reach.** Coulomb and gravity reach everywhere. `halfSize` bounds only particles and visuals, and
  `fieldAt` already works outside the cube [code]. Whether a region acts on bodies outside its cube is Q4.
- **Float precision.** GPU positions are already region-local (the beam works in local cm) [code]. A
  large world in float32 loses precision far from the origin: in metres, the spacing at 10 km is ≈ 1 mm. A
  floating origin (rendering relative to the camera) is a game-time mechanism.

### 3.3 Clocks and time scales

No single simulated time fits all modes. The only time shared by the world is the player's real time.
Each region maps it onto its own physics with a named time scale:

timeScale := dt · stepsPerSecond (natural time units per real second at 1×)

| Mode | Natural time unit | Time scale | Physical time per real second |
|---|---|---|---|
| Vectors | T₀ = 1 cm / c ≈ 33.4 ps | 750 T₀/s [code] | ≈ 25 ns |
| Matrices | dimensionless | free; any dt is exact (e^(A·Δt)) | none (no units) |
| Tensors A (stress) | none, static | — | — |
| Tensors B (inertia) | s | 1 s/s possible [est.] | real time |
| Tensors C (metric) | arc length | set by walking speed | — |
| Relativity A | c slowed in "What if?" | named c | real time, slowed light |
| Relativity B | M / c (G = c = 1) | named [est.] | chosen, e.g. a few M / c per second |
| Relativity C | orbit periods | named [est.] | e.g. days |
| Quantum A–C | ħ = m = 1 | named [est.] | chosen; an electron at nm scale changes in ~fs |
| Strings | L / c (c = 1, string length L) | named [est.] | chosen; at real c a 1 m string changes in ~3 ns |

Mechanism (sketch; `SimClock` and `FixedSteps` per region, both exist [code], plus two additions):

```ts
/** How a region's time follows the player's. Every field is a named, adjustable setting. */
class RegionClock {
  speed = 1; paused = false; reverse = false;  // reverse only if timing.reversible
  maxStepsPerFrame: number;                     // budget; past it the region lags and says so
  lagging = false;
  /** Whole steps for `seconds` of the player's time. `rate` := region coordinate time per unit of the
   *  player's proper time: γ (special relativity), 1/√(1 − 2M/r) (static observer), else 1. */
  advance(seconds: number, timing: SimTiming, rate?: number): number;
}
```

- **`rate`** is new. In Relativity the player's real time is their proper time τ, so the region's
  coordinate time must advance by rate · Δτ. All other modes use 1.
- **Lag** is reported, never hidden: the Vectors beam already does this (480 steps per frame, then
  "slower than the clock" in the diagnostics) [code].
- **Crossing regions.** A body that leaves a Vectors region (25 ns/s) and enters a region at 1 s/s keeps
  its world speed, but its physical speed changes by a factor of 4·10⁷. That is an exaggeration to label,
  and the main reason why coupling sims is hard (3.6).
- **Reverse** runs per region, only where the sim is reversible.

### 3.4 Units and scale

Rules, as in CLAUDE.md, now per region:
- Solvers: natural units, local coordinates, correct equations.
- Between sims and the game: SI for the physical properties of bodies (charge in C, mass in kg); world
  units for positions and velocities, converted by the region's scales.
- Exaggeration only as (a) a named constant in "What if?" (c, ε₀, ħ, G), (b) `worldPerUnit`,
  (c) `timeScale` · speed, or (d) a named property of a body. Never a factor inside a solver.

Conversions for a body (no region rotation; T := timeScale · speed):

```
p_local = (p_world − center) / worldPerUnit
v_local = v_world / (worldPerUnit · T)
a_world = a_local · worldPerUnit · T²
```

Because of T², the time scale dominates how strongly any force from a sim moves a body in the world.

Example (example only, not a proposal): a game world in metres; the player walks at 1.4 m/s through a
Vectors region at today's 750 T₀/s.
- `worldPerUnit` = 1 m per cm (the field drawn 100 times larger): v_local = 1.4 / (1 · 750) ≈ 1.9·10⁻³ c.
- `worldPerUnit` = 0.01 m per cm (true size): v_local ≈ 0.19 c.
- With c set to 0.1 in "What if?", the true-size walk is β ≈ 1.9: faster than that region's light. The
  engine must report β ≥ 1 instead of computing γ from it. What the game then does is Q5.

### 3.5 Bodies and tools

The player's body, a thrown object and a slider act on a sim through the same calls. Two directions:

1. **Sim acts on body.** The host converts the body to local units, calls `sim.actOn(body)`, converts the
   effect back to world units, sums over the regions that reach the body, and applies the sum in its own
   integrator.
2. **Body acts on sim.** A body that carries a source (example only: a charge the player holds) is an
   ordinary sim object. The host moves it with the same edit and `changed()` that a drag uses.

```ts
/** A body as a sim sees it: position and velocity in local natural units, properties in SI. */
export interface BodyProbe {
  pos: Vec3; vel: Vec3; radius: number;
  sourceId?: string;  // the body's own source in this sim, left out of its query (no self-force)
  /** Properties the game gave the body; each sim reads only those it knows. */
  props: Readonly<{ charge_C?: number; mass_kg?: number /* more when a sim needs them */ }>;
}

/** The physical outputs a sim can give. Which ones the game uses is undecided (VISION.md). */
export interface BodyEffect {
  force?: Vec3;       // local natural units
  torque?: Vec3;
  clockRate?: number; // dτ/dt of a clock the body carries (Relativity); absent = 1
  map?: Mat3;         // linear map of the body's position and shape (Matrices); absent = identity
}
```

Notes:
- Vectors already has the core of `actOn`: `forceOn(q, v, p)` [code]. For a uniformly charged ball that
  overlaps no source, q · (E + v × B) at its centre is exact: away from sources every Cartesian component
  of E and B is harmonic, so its average over the ball equals its value at the centre. A ball that
  overlaps a source gets an approximation, to be named.
- Moving a source every frame turns a static-field sim into a time-dependent one. `changed()` already
  restarts the particles' energy baselines when the fields change [code]; with a source moving all the
  time the energy check loses its meaning, and the instantaneous field is a quasi-static approximation
  (⚠ V1).
- The coupling is explicit: the body sees the force from the start of the frame while the region takes
  many steps in that frame (Vectors: 50 at 1×). This is first order in the frame time, so energy between
  body and sim is not exactly conserved. Either label it NUMERICAL with a drift read-out, or substep the
  body with the region (one query per step).

### 3.6 Coupling between sims

None of the six modes needs another one today. Options for the game (Q2):

| Option | What | Cost | Badge |
|---|---|---|---|
| A. None | Sims are independent and meet only through bodies (3.5). | nothing | unchanged |
| B. One-way through SI | A receiving sim samples another region's query at its own points every step, converted through SI. | small per pair (sampling, unit conversion); the two regions must share a time scale, or the coupling is itself an exaggeration | APPROXIMATION (no back-reaction) |
| C. Two-way co-simulation | Both sims step together and exchange state every step (operator splitting). | high: common step and time scale, a stability analysis and tests for every pair | NUMERICAL with drift |

Example for B (example only, not a proposal): an electron spin in a field of 1 B₀ ≈ 3.77 mT precesses
at ω = γₑ · B ≈ 1.76·10¹¹ s⁻¹·T⁻¹ · 3.77·10⁻³ T ≈ 6.6·10⁸ s⁻¹, a period of ≈ 9.5 ns. At Vectors' 25 ns per
real second that is about 2.6 turns per second: visible, and both sides stay in real SI. Most pairs are
not so lucky. A Vectors potential (cm, kV, ns) used as the potential of a Quantum sheet (nm, eV, fs)
differs by many orders of magnitude in length and time and would need a named exaggeration.

### 3.7 Where work runs

| Where | What | Rule |
|---|---|---|
| Main thread | stepping CPU sims, `actOn` for bodies, view sync, draw calls | Whatever a body needs in this frame must be answerable here, synchronously. |
| Web Worker | derived geometry and integrals (Vectors field lines, isosurfaces, Gauss/Ampère: exists); later surface meshes (Tensors), the Calabi-Yau mesh, black-hole tables | Replies carry the revision they were computed for and are ignored when stale, as `setIntegrals` does [code]. |
| GPU, view only | Vectors beam and tracers; black-hole image; orbital volumes; string worldsheet | May be float32 within the error model. Acts on nothing. |
| GPU, sim state | Quantum ψ at 512² | Has a float64 CPU reference in `src/physics/`, tested in Node, and a GPU cross-check (as Vectors). Its queries are delayed (below). |

"Headless" means no view, DOM, camera or app state. It does not mean "no GPU". A GPU-backed sim gets a
compute backend from the host:

```ts
/** Implemented twice: CPU float64 (Node tests, small grids) and GPU float32 (src/gpu/). */
interface WaveBackend {
  step(n: number): void;
  probabilityIn(rect: Rect): Delayed<number>;  // GPU reduction, read back asynchronously
  paintPotential(rect: Rect, value: number): void;
}
interface Delayed<T> { value: T | null; atStep: number }  // from an earlier step; never blocks
```

The layering rule allows this: the interface and the CPU backend live in `src/modes/quantum/sim/`, the GPU
backend in `src/gpu/`, and the host passes it in. A worker with `OffscreenCanvas` could later move a GPU
sim off the main thread.

Rule for "Visible or not" (VISION.md): state that must act on the world lives where it can be queried,
on the CPU or on the GPU with a delayed reduction. GPU-only state (today: the beam, G5) can be seen but
cannot act.

### 3.8 Views and first person

A view is a `THREE.Group` that reads its sim and never writes to it [code: `VectorsView`]. Generalised:

```ts
interface RegionView<S, D> {
  readonly root: THREE.Group;   // placed by placeRoot(root, region); local units inside
  sync(sim: S): void;           // rebuild what changed since the last revision (takes over G1's glue)
  advance(steps: number, realSeconds: number): void;  // view-only GPU state (beam, tracers)
  setDetail(d: D): void;
  pick(ray: THREE.Ray, camera: THREE.Camera): unknown;
  dispose(): void;
}
```

Detail levels; the host picks one per region from distance, screen size and visibility:

| Level | When | Vectors example |
|---|---|---|
| full | on screen, near | as in the sandbox |
| reduced | on screen, far or small | fewer lines, smaller beam (`simScale`), iso grid 52³ |
| proxy | very far | one cheap mesh tinted by a summary value |
| none | off screen | no view work; the sim still steps or pauses (Q6) |

Degrade rules:
- Views degrade freely. Detail never changes the physics.
- A sim degrades only by pausing, by running slower than its clock (reported), or by a resolution change
  at a defined moment such as a reset. Never silently mid-run: a coarser Quantum grid gives a different
  wave, which would act differently on the world.
- Closed-form sims (Matrices flow, Strings, spin, orbitals) can skip all work while unseen and
  `jumpTo(t)` exactly when seen again.

Up close in first person. The camera may stand inside a region. Fixes for G6, when the game needs them:
- Charges: an analytic sphere (ray–sphere test in the fragment shader) instead of a halo sprite.
- Slice and equipotentials: evaluate the field per fragment with the GLSL that already exists
  (`src/gpu/fieldsGLSL.ts`, used by beam and tracers) instead of a 192² CPU texture or a 72³ mesh. Exact
  at any distance; cost ∝ covered pixels · sources.
- Points and lines: world-sized near the camera instead of fixed pixel sizes.
- Depth: a world in metres with millimetre detail up close needs reversed-Z or a logarithmic depth buffer.
- Editing: tools place things along the eye ray (at a hit point or a fixed distance). The sim already
  takes local points [code], so only tool code changes.

## 4. The six modes

| Mode | State lives | Point query | Physical time per real s | Frame cost [est. unless marked] | Main ⚠ |
|---|---|---|---|---|---|
| Vectors | CPU; beam on GPU, view only | E, B, φ; force | ≈ 25 ns | CPU 0.6 ms [measured]; GPU unsplit | V1 quasi-static fields with slowed c |
| Matrices | CPU | A·x, det, eigen, flow | free | < 0.5 ms | MA1 linear map vs region border |
| Tensors | CPU | traction; ω, L; g, K | static / real / walking | < 0.5 ms; re-mesh in worker | T1 prescribed stress; T2 surface type |
| Relativity | CPU; images on GPU | Φ, g, dτ/dt, apparent direction | named | A ~1 ms; B 2–8 ms or < 1 ms with a table; C ~1 ms | R2 orbits without time; R5 horizon |
| Quantum | GPU (A); CPU (B, C) | \|ψ\|², j, probabilities | named (~fs) | A 2–10 ms; B 1–4 ms; C ~0 | QU1 2D only; QU2 ψ on the GPU |
| Strings | CPU, closed form | X(t, σ), cusps, spectrum | named | < 0.5 ms | S1 exact only while untouched |

### 4.1 Vectors (milestone 1, built)

- **Holds** [code]: objects, constants, CPU Boris particles (float64), step index, challenge state.
  View-only: GPU beam (16 384 slots at simScale 1), tracers (5184), slice, lines, isosurfaces.
- **Point query** [code]: `fieldAt(p)` → E, B, φ; `fieldAtWorld(p)`; `forceOn(q, v, p)`.
- **Body query**: `actOn` = q · (E + v × B) at the body's centre, q from `props.charge_C` converted to nC.
  Exact for a uniformly charged ball that overlaps no source (3.5).
- **Needs from the core**: region, clock (750 T₀/s), worker for derived geometry, GPU for the
  view-only beam. Nothing else.
- **Real time**: yes. One field evaluation sums ≤ 16 balls, 8 wires and 2 uniform fields: about a
  microsecond [est.]. A beam at 0.1 c crosses the 24 cm cube in ≈ 8 ns, i.e. 0.3 s real at 1×.
- **Hard in first person**: G6 up close; editing on the orbit camera's work plane; the beam cannot act (G5).
- **Cost**: CPU ≈ 0.6 ms per frame for the whole mode [measured, headless]. The slice recomputes 192²
  field values at most every 120 ms while it is dirty [code], duration unmeasured. GPU: an unknown share
  of the 16.7–20 ms high/ultra frame [measured total, bloom and resolution included].
- **Degrades by**: `VectorsDetail` (exists); line density; tracers and slice off first, the beam last.
- **⚠ V1, could block the game: quasi-static fields.** The Coulomb and wire fields are static; a moved
  source changes the field everywhere at once. That is exact for sources at rest and fine in the sandbox,
  where drags are far slower than c. In a game where c is slowed so that motion near c can be felt, or
  where the player carries a charge at 0.19 c (3.4), the instantaneous update contradicts the finite c
  the particles obey. Options in Q10.
- **⚠ V2: test particles only.** Particles feel fields but are not sources, and charges do not move under
  forces. A charged object pushed by the field works through the body loop (3.5). Particles that act on
  each other (a beam that repels itself) are not in PROMPT.md and would be new physics.
- **⚠ V3**: G5, the beam cannot act.

### 4.2 Matrices (milestone 2, starting)

- **Holds**: the matrix A (or a chain A₁·A₂), placed shapes, point clouds and vectors, the flow particles
  xₙ and the step index. Particles step exactly with M = e^(A·Δt) (contract).
- **Point query**: `mapAt(p)` = A·p (the deformation) and `velocityAt(p)` = A·p (the flow ẋ = A·x), plus
  the contract's `det3`, `eigen3`, `svd3`, `flowKind`. All take microseconds [est.].
- **Body query**: `map` (the body is moved and deformed by A about the region centre), or the velocity
  A·p for a body carried by the flow. Which one, if any, the game uses is undecided.
- **Needs from the core**: region (dimensionless unit), clock (free time scale; steps are exact for any
  dt). No worker, no GPU sim state.
- **Real time and cost**: yes. A float64 swarm of 20 000 particles costs 15 flops each, 3·10⁵ flops per
  step [est. < 0.2 ms per frame with the buffer upload]. The grid deformation is one matrix in the vertex
  shader. Total < 0.5 ms [est.].
- **Hard in first person**: a camera inside transformed space sees strong distortion when ‖A‖ is large;
  det A → 0 flattens the region, picking fails (no inverse to map rays back) and normals, which need
  (A⁻¹)ᵀ, are undefined; growing flows push particles out of the cube (removed there, as in Vectors).
- **Degrades by**: fewer drawn particles (view); the simulated count changes only at reset.
- **⚠ MA1, could block the game: a global map in a bounded region.** A linear map acts on all of space
  about one origin. Cut off at a region's border, the result is no longer linear. Options in Q4 and Q12:
  (a) map only the region's own contents and draw the region's box as the image of the cube (exact;
  nothing outside changes); (b) blend to identity near the border over a named width (not linear, so
  APPROXIMATION or ILLUSTRATION); (c) map the whole world (one Matrices region at a time; other sims'
  physics is not invariant under arbitrary linear maps).
- **⚠ MA2**: the contract plans the swarm "later on the GPU". If it goes there, it can be seen but cannot
  act (as G5). Section 6.1 recommends the CPU.

### 4.3 Tensors (milestone 5)

**Scene A, stress.**
- Holds: a symmetric σ set by the player, the block, the cutting plane's normal n. No time.
- Query: traction t = σ·n, its normal and shear parts, principal stresses, von Mises stress. Force on a
  patch of area A with normal n: t · A.
- **⚠ T1, could block the game: σ is prescribed and uniform**, not computed from loads. If the game wants
  stress caused by the world (example only: a body standing on a beam), that needs an elasticity solver
  (finite elements): new physics, a new contract, NUMERICAL, a few ms per solve in a worker for a few
  thousand elements [est.]. Q13.

**Scene B, inertia.**
- Holds: blocks, their inertia tensor I, the state (L in the body frame, orientation q), a torque input τ.
  The preview integrator splits H into exact rotations, reversible, torque-free [code: `rigidBody.ts`].
- Query: ω, L, kinetic energy, orientation, the velocity ω × r of a body point.
- Body: the rigid body is itself an object in the world; a push is a torque input. The splitting needs a
  torque kick (cheap; PROMPT.md already has τ in Euler's equation).
- Hard in first person: the sim owns only rotation. Translation and contacts belong to the game's world
  physics (Q8). Contact torques break the torque-free invariants the diagnostics show.

**Scene C, metric.**
- Holds: a smooth surface X(u, v), geodesic walkers, transported arrows.
- Query: gᵢⱼ, Γᵏᵢⱼ and K at a point; the geodesic from a point and direction; parallel transport along any
  path, dVᵏ/dt + Γᵏᵢⱼ · Vⁱ · dxʲ/dt = 0.
- Body: a body moving freely on the surface follows a geodesic; an arrow it carries is transported along
  its path. A first-person body on the surface is feasible: one step costs microseconds [est.].
- Cost: re-meshing after sculpting, in a worker, 1–10 ms per edit [est.]; per frame < 0.5 ms.
- **⚠ T2, could block the game: the surface representation.** A height field z = h(x, y) cannot make a
  sphere, yet the PROMPT.md test runs on a sphere and a game may want closed surfaces. Milestone 5 should
  choose a representation with closed surfaces and analytic derivatives (example: smooth bumps on a base
  plane or sphere), so that K carries no grid noise. A surface that is also a floor needs a collision
  mesh in the world physics (Q8).

### 4.4 Relativity (milestone 4)

**Scene A, near light speed.**
- Holds: the objects' worldlines in the stars' frame (position and velocity, or a history), the observer
  (position, velocity, proper time), c (named).
- Query: apparent direction (aberration), Doppler factor D, apparent temperature D · T and radiance ∝ D⁴,
  the retarded ("seen") position, the Lorentz transform of an event.
- Body: the player is the observer. `clockRate` = 1/γ; the clock's `rate` = γ (3.3).
- Cost: aberration per vertex in the shader (straight edges need dense tessellation); a retarded-time
  solve per object, closed form (a quadratic) for uniform motion: < 1 ms for 1000 objects [est.].
- Hard in first person: "seen" rendering with light travel time needs every object's past positions.
  Objects the player throws or accelerates need a history buffer and a root solve per object or vertex.
- **⚠ R1: slowed c per region or for the whole world** (Q5). Per region, the world outside is not
  aberrated and the border shows it. For the whole world, every renderer and every sim that uses c
  (Vectors' Boris pusher) changes with it.

**Scene B, black hole.**
- Holds: M, the disk, dropped clocks, massive test bodies.
- Query: dτ/dt = √(1 − 2M/r) for static clocks; geodesic motion of bodies; disk redshift g.
- **⚠ R2, could block the game: orbits without time.** PROMPT.md gives massive particles in orbit form,
  d²u/dφ² + u = M/h² + 3M·u². It contains no time: it gives an orbit's shape, not where a body is at
  time t. To step a ship or a dropped clock in real time, the sim must integrate the geodesic in proper
  time τ, with dφ/dτ = h · u² and dt/dτ = E/(1 − 2M/r) for the coordinate time. Keep the u(φ) form for
  the tests; plan the τ form at milestone 4.
- **⚠ R3: renderer cost** (flagged in `vision-alignment.md`). A per-pixel photon path takes ~100–300 RK4
  steps; full screen (≈ 3.7 Mpx) is ≈ 7·10⁸ steps per frame, not real time next to anything else; a
  bounded sphere at half resolution costs 2–8 ms [est.]. Alternative: by spherical symmetry the bending
  depends only on the impact parameter and the observer's radius, so a precomputed table gives deflection
  and disk crossings in about one texture fetch per pixel (< 1 ms [est.]), checked against the CPU ODE.
- **⚠ R4: what the hole bends.** In a world, bent rays should show the world behind the hole, not only a
  star background. That needs the world rendered into a cube map from the hole's position: six extra
  views every frame or every few frames, several ms [est.]. Q11.
- **⚠ R5, could block the game: approaching the horizon.** No static observer exists at r ≤ 2M, and
  Schwarzschild coordinates are singular at the horizon. If the player may come close or fall in, the
  renderer needs the infalling observer's view (Scene A's aberration at the local velocity) and
  coordinates that cross the horizon (e.g. Painlevé–Gullstrand). Q11.

**Scene C, many masses.**
- Holds: masses (position, velocity, mass), light rays, ships.
- Query: Φ(p), g = −∇Φ, clock rate √(1 + 2Φ/c²), deflection 4GM/(c²·b) per mass.
- Body: gravity on any body with mass; `clockRate`.
- Cost: direct N-body is O(N²): N = 64 gives 2016 pairs per step, < 0.2 ms [est.]. Lensing in one
  full-screen pass over ≤ 16 masses: ~1 ms [est.].
- **⚠ R6: instantaneous potential** (as V1). With c slowed, masses move at a sizeable fraction of c and
  Φ still changes everywhere at once. The badge is already APPROXIMATION; the info must say this too.

### 4.5 Quantum (milestone 3)

**Scene A, wave lab.**
- Holds: ψ on 512² (complex float32 on the GPU), the painted potential V, the absorber mask, the absorbed
  probability, the measurement RNG state.
- Query: |ψ|²(p), probability current j(p), probability inside a rectangle, a measurement sample.
- Body: a body crossing the sheet can enter as a potential (its footprint painted, the call the brush
  uses). PROMPT.md's "measure" samples a position from |ψ|² and collapses ψ there, so it needs the whole
  density and a seeded, saved RNG.
- Needs from the core: an injected GPU backend (3.7), delayed queries, a seeded RNG in the saved state,
  a named time scale.
- Cost: one split step is two 2D FFTs, 2 · 2 · 9 = 36 radix-2 passes plus the potential phases, each over
  262 144 cells at about 24 B of memory traffic per cell: ≈ 240 MB per step. At the M3's ~100 GB/s that is
  up to ≈ 2.4 ms per step if nothing stays in cache. With 2–4 steps per frame: 2–10 ms [est.]. The
  heaviest region; measure it first thing in milestone 3.
- Degrades by: a 256² grid (≈ 4.5 times cheaper), only at reset; fewer steps per frame (lag, reported);
  pause off screen.
- Hard in first person: the sheet is 2D in a 3D world (a wall or floor with |ψ|² as height). Up close,
  512² over 5 m gives 1 cm texels: fine.
- **⚠ QU1, could block the game: 2D only.** A 3D wavefunction at the same resolution (512³ ≈ 1.3·10⁸
  cells) is far beyond real time. Quantum phenomena in the world stay on sheets, or on small 3D grids of
  about 64³ at most [est.].
- **⚠ QU2: ψ lives on the GPU** (3.7). Queries arrive 1–3 frames late. A measurement needs a GPU
  reduction (a mip-style sum) and sampling down its levels, not a 2 MB readback.
- **⚠ QU3: periodic FFT domain with absorbing edges.** Probability that reaches the region's border is
  absorbed (counted and shown). A wave cannot leave its region into the world.

**Scene B, atoms.**
- Holds: chosen ψₙₗₘ and their coefficients; closed form in time, so `jumpTo(t)` is exact.
- Query: density at a point (exact), expectation values.
- Cost: volume ray marching ∝ covered pixels · samples. Up close the volume fills the screen: 1–4 ms at
  half resolution [est.], or precomputed 3D textures (128³ complex float32 ≈ 17 MB per state).
- Scale: the Bohr radius is 0.053 nm and the 2→1 beat period is h/(10.2 eV) ≈ 0.4 fs, so both visual and
  time scale are named exaggerations.

**Scene C, spin.**
- Holds: a spinor (two complex numbers), B(t), the RNG. Exact for piecewise constant B.
- Query: ⟨σ⟩ and outcome probabilities along any axis. Cost ≈ 0.

### 4.6 Strings (milestone 6)

**Scene A, classical strings.**
- Holds: a′ and b′ (closed curves on the unit sphere, sampled or as Fourier series), or F′ for an open
  string. Closed form in t.
- Query: X(t, σ), Ẋ, X′; cusp times and positions; the point of the string nearest to a given point
  (contact); exact `jumpTo(t)` (the preview already evaluates at any t [code: `stringLoop.ts`]).
- Body: what a string does to a body is undecided; position and velocity of every string point are
  enough for contact detection.
- Cost: 512 samples per frame plus the worldsheet mesh: < 0.5 ms [est.].
- Time: endpoints move at c. A 1 m string at real c moves on a time scale of L/c ≈ 3 ns, so a named time
  scale (or a slowed c, as in Relativity A) is unavoidable.
- **⚠ S1, could block the game: exact only while untouched.** The closed form holds only for a free
  string. If a body may push a string, it is no longer free: it needs a numerical solver for the forced
  Nambu–Goto string, with the constraints Ẋ·X′ = 0 and Ẋ² + X′² = 1 shown as drift, and the badge becomes
  NUMERICAL. The same holds for the Matrices flow, the spin and the orbitals. Q12.

**Scenes B and C.** Data and a static mesh (the Calabi-Yau slice, 25 patches, built once in a worker);
≈ 0 per frame. The ILLUSTRATION badge and the "unconfirmed" note travel with the region (5.5).

## 5. Cross-cutting

### 5.1 Frame budget

One frame at 60 Hz is 16.7 ms. CPU and GPU run in parallel, so these are two budgets of about 16.7 ms
each, minus the browser's own work.

Measured: one Vectors sandbox (default scene, the user's Mac) runs at auto 60 fps (held at the display
rate, headroom unknown), high 55–60 (16.7–18.2 ms), ultra 50–60 (up to 20 ms); JS takes ≈ 0.6 ms of a
frame (headless profile). So the sandbox frame is GPU-bound [measured].

| Item | CPU ms | GPU ms | Basis |
|---|---|---|---|
| World without regions (terrain, objects, sky) | ? | ? | unknown: art direction undecided |
| Post-processing (bloom), once per frame | — | inside the measured total | not split |
| Vectors, full detail | 0.6 | unknown share of 16.7–20 | [measured] totals |
| Vectors, reduced detail | 0.3 | 1–3 | [est.] |
| Matrices | < 0.3 | < 0.5 | [est.] |
| Tensors, any scene | < 0.3 | < 0.5 | [est.] |
| Relativity A | < 1 | ~1 plus vertex cost | [est.] |
| Relativity B: bounded ray tracer / table | < 0.2 | 2–8 / < 1 | [est.] |
| Relativity C | < 0.3 | ~1 | [est.] |
| Quantum A, 512², 2–4 steps per frame | < 0.3 | 2–10 | [est.], memory bandwidth |
| Quantum B | < 0.1 | 1–4 | [est.] |
| Strings | < 0.5 | < 0.5 | [est.] |

What follows:
- The sandbox alone already fills the frame at high and ultra. Before the game is planned, its GPU time
  must be split per pass on the user's Mac (`EXT_disjoint_timer_query_webgl2`, where the browser exposes
  it).
- On these estimates, one or two GPU-heavy regions (Quantum A, Relativity B, a Vectors region at full
  detail) fit at full detail next to the world. The rest must be reduced, proxies or off screen [est.].
- The CPU is not the limit: all CPU sims together cost a few ms [est.].

### 5.2 Save format and versioning

Today [code]: the app wrapper has `version: 1`; each mode versions its own state (`v: 1`); inside
Vectors' state, sim state and view settings are separate; a v1 round-trip test exists (without a
challenge scene, a known minor).

A world save (later) holds per region: id, mode, `Region`, clock state (step index, speed, paused), the
sim's own `serialize()` with its own `v`, optionally the running state (Q7) and view settings; plus the
bodies (id, properties, position, velocity).

Rules (cheap, from now on):
- Every sim state carries `v`. A loader accepts every older version through a migration; a fixture of
  each old version stays in the tests.
- Sim state and view settings stay separate.
- RNG state belongs to the sim state (Quantum measurement), so that a load reproduces the same future.
  The beam's emission is already a deterministic hash of slot and cycle [code].
- Setup or running state (Q7): today a load restarts at t = 0. A full running state costs bytes for CPU
  particles, rigid bodies and strings (exact sims need only t), 0.5 MB of readback for a beam
  (128² · 2 · 16 B), 2 MB for ψ at 512² (float32 complex).

### 5.3 Determinism

- CPU float64 steps are deterministic in one browser. The controls check sees exactly 0 px difference
  between identical runs [measured].
- Not across browsers: `Math.sin`, `Math.exp` and friends need not be correctly rounded, so V8 and
  JavaScriptCore may differ in the last bit, and chaotic runs (Dzhanibekov flip times, N-body) diverge.
  This matters only for replays shared across browsers or for multiplayer.
- GPU float32 results differ between GPUs and drivers. Compare them within the error model
  (`tests/gpu/errorModel.ts`), never bitwise.
- Inputs apply between steps [code: edits happen between frames]. Replays record inputs against each
  region's step index.
- Randomness that matters is seeded and saved. Object ids use `Math.random` [code: `newId`]; no physics
  may depend on ids.

### 5.4 Testing

Exists [code]: physics tests per contract; headless sim tests (`tests/unit/vectorsSim.test.ts` and
neighbours); the layering test; GPU cross-checks with an error model; a render check of a moved region;
e2e checks; one up-close shot (`26-up-close.png`).

Add for each new sim, as it is built (cheap): the sim in Node with no view (step, add/move/remove,
queries, save/load round trip, reset); region mapping with a moved and scaled region; an up-close
screenshot of every scene; for GPU sim state (Quantum), the CPU float64 reference at small n against the
GPU, with the float32 norm drift reported separately (PROMPT.md).

Add when the game starts: conversions (work on a body is the same in world and local units, given the
scales); clocks (time scale, `rate`, lag reports); body coupling (energy drift of a body–sim pair within
a stated bound); several regions with views (render check); a fixed benchmark world on the user's
hardware with GPU timers.

### 5.5 Honesty in the game

Today the badge, its detail and the notes are built in the mode (`InfoContent`) [code]. Mechanism for the
game (later):

```ts
interface Honesty {
  badge: Badge;    // EXACT | NUMERICAL | APPROXIMATION | ILLUSTRATION
  detail: string;  // the method, or what is neglected
  exaggerations: { id: string; label: string; value: number; ourValue: number; unit: string }[];
}
```

- Exaggerations come from "What if?" constants, `worldPerUnit` other than true size, `timeScale` · speed,
  named body properties, couplings (one-way is APPROXIMATION), and paused or lagging regions.
- A region's badge is the weakest of its parts (EXACT, then NUMERICAL, APPROXIMATION, ILLUSTRATION). A
  body affected by several regions shows each.
- How the game shows these is art direction, undecided. The engine guarantees only that every region
  can list them, machine-readable.
- `Badge` is defined in `src/modes/mode.ts`; a sim may not import it (layering). When sims report their
  badge, the type moves to `src/physics/core/`.

## 6. Migration path

### 6.1 Now: milestone 2 (Matrices)

Matrices copies the Vectors split: `MatricesSim` in `src/modes/matrices/sim/` (headless; exports `DT`
and `STEPS_PER_SECOND`; typed add/remove, `changed()` and `revision`; `serialize()` with `v: 1`;
challenge judging in the sim; queries `mapAt`, `velocityAt` and the contract's functions),
`MatricesView` (`THREE.Group`, `setDetail(MatricesDetail)`), and `MatricesMode` as the adapter.

What it should do differently from Vectors (each small):
1. **One `Region` for all sims.** Move `src/modes/vectors/sim/region.ts` to `src/physics/core/region.ts`
   (allowed by both layering rules, no rule change) and rename `worldPerCm` → `worldPerUnit` (13 lines in
   6 files; `Region` is not saved, so no format change). Each sim names its length unit.
2. **No GPU or buffer glue in the mode.** The view's `sync(sim)` compares `sim.revision` and updates
   itself; per-frame visual steps go through `view.advance(steps, seconds)`. Move Vectors' glue (G1:
   `afterSimChange`, `syncGuns`, `gpuPending` with the 480 cap) into `VectorsView` in the same pass. This
   settles step 3 of PROGRESS.md's "Exact next step". Benefit: "edit the sim, then `changed()`" becomes
   the one interface for sliders, tools and tests.
3. **Flow particles in the sim, on the CPU, in float64** (exact M = e^(A·Δt)); the view only draws them.
   The GPU swarm from the contract only if a measured particle count needs it. Then the swarm can act on
   the world and be saved (MA2).
4. **No worker.** Every derived quantity in Matrices costs microseconds; compute it in the sim, in sync.
5. **One Node test**: a `VectorsSim` and a `MatricesSim` in two different regions step side by side and
   answer world-point queries correctly. Closes the headless half of G3.

Not now: `RegionSim`, `RegionView`, `RegionClock`, `World`, bodies and `actOn`, coupling, `Honesty`, the
world save, the up-close fixes. They are written when the game starts, from what six real sims have in
common.

### 6.2 Milestones 3–7

| Milestone | Engine-relevant step | Why |
|---|---|---|
| 3 Quantum | Measure the split step on the user's Mac before building the scene around it. Headless `QuantumSim` with an injected backend: CPU float64 for Node tests, GPU float32 in `src/gpu/`. Delayed queries through a GPU reduction. Seeded RNG in the state. | first GPU-resident sim state (⚠ QU2, Q7) |
| 4 Relativity | Massive bodies integrated in proper time (u(φ) kept for the tests). Bounded ray tracer or deflection table. `clockRate` from the sim. Horizon coordinates only if Q11 says so. | R2–R5 |
| 5 Tensors | Surface representation with closed surfaces and analytic derivatives. Torque input in the rigid-body splitting. Prescribed stress labelled as such (Q13). | T1, T2 |
| 6 Strings | `jumpTo(t)` on the closed forms. | S1 |
| 7 Polish | GPU timers per pass; section 5.1 filled with measured numbers; detail levels; Vectors up-close fixes (G6); G2. | frame budget |

### 6.3 When the game starts

1. Answer the open questions that shape the engine: Q1–Q4, Q6, Q8.
2. Extract `RegionSim`, `RegionView` and `RegionClock` from the six sims; move `Badge` and `Honesty` into
   the sims.
3. Build `World`: regions, clocks, a shared worker pool, a floating origin, a first-person camera.
4. Bodies and `actOn` with the conversions of 3.4; coupling as Q2 decides.
5. World save as in 5.2 and Q7.
6. Budget: detail levels per region from distance and the measured costs.

## 7. Open questions

None of these needs an answer before milestone 2 finishes. "Needed by" is the latest sensible moment.

| # | Question | Options and cost | Needed by |
|---|---|---|---|
| Q1 | How do regions keep time? | (a) Each region keeps its own named time scale, as today: cheap; bodies that cross regions change physical speed by large factors (labelled). (b) One time scale for the whole world; sims change constants instead (e.g. a slower c): more "not our universe" settings, and fs-scale Quantum cannot share a scale with second-scale Tensors. (c) Own scales, but regions that couple must share one: moderate. | game start |
| Q2 | May sims act on each other? | (A) No, only through bodies: free. (B) One-way through SI: small per pair, APPROXIMATION. (C) Two-way co-simulation: high cost per pair, NUMERICAL. Details in 3.6. | game start |
| Q3 | Which physical properties do bodies carry, and is the player acted on directly? | (a) The player carries named properties (charge, mass, …), possibly exaggerated (e.g. q/m), and feels forces: needs the 3.4 conversions, a player integrator that takes external forces, drift labels. (b) Only tools and objects carry properties; the player is never pushed: simplest. (c) Decided per region. | game start |
| Q4 | Region shape, overlap and reach | Shape: axis-aligned cubes (today, free) / oriented boxes (small: rotation in `toLocal`, vectors rotated back) / other volumes (more). Overlap between modes: forbidden (free) / allowed (effects add; visuals overlap). Reach of long-range fields: inside only (a non-physical cut, labelled) / everywhere (each body queries every region) / a named taper (an exaggeration, labelled). | game start |
| Q5 | Scope of "What if?" constants (c, ħ, G) | Per region: borders visibly inconsistent, and a body can be faster than one region's light (3.4); what happens then must be defined. Per world: every sim and renderer that uses the constant changes together. | milestone 4 |
| Q6 | Regions off screen or far away | Pause (time stops while unseen; labelled) / keep stepping at full cost / run slower (lag, labelled) / jump exactly when seen again (closed-form sims only). Can differ per mode. | game start |
| Q7 | What does a save hold? | Setup only: cheap; running things restart. Full running state: bytes for CPU sims, MBs and readbacks for GPU sims. | milestone 3 (ψ) |
| Q8 | Ordinary motion (walking, gravity, collisions) | Own minimal character controller and collisions: small, deterministic, limited. A WebAssembly physics library: a dependency of 1–2 MB [est.], more features, its integrator must be coupled to sims as in 3.5. Gravity from a sim (Relativity C) for the whole world: one consistent gravity, but that sim must then cover every body everywhere. | game start |
| Q9 | Graphics platform for the game | WebGL2 (PROMPT.md, now): no compute shaders, GPGPU through render targets. WebGPU: compute, storage buffers, timestamp queries; every GLSL solver (beam, tracers, fields, Quantum FFT, ray tracer) would be rewritten. Desktop packaging (Electron, already "Later" in PROGRESS.md) allows either. The cost of a switch grows with every GLSL solver. | before milestone 3 |
| Q10 | Moving sources with a slowed c (V1, R6) | Quasi-static, labelled APPROXIMATION while sources move: free. Retarded (Liénard–Wiechert) fields: a position history per source and a retarded-time solve per query, ≈ 10 times the cost of an evaluation [est.], NUMERICAL. | milestone 4 |
| Q11 | Black hole: horizon and lensing (R4, R5) | Player stays far: Schwarzschild coordinates and a static observer suffice. Player may approach or fall in: horizon-crossing coordinates and an infalling observer's view, more work in milestone 4. Lens the world behind the hole (cube map, several ms) or only a star background (free). | milestone 4 |
| Q12 | May the game act on closed-form phenomena (S1, MA1)? | No: free strings, matrix flow, orbitals and spin stay EXACT and cheap. Yes: numerical solvers, NUMERICAL badges, new tests per phenomenon. | game start (MA1), milestone 6 (S1) |
| Q13 | Tensors stress (T1) | Prescribed, as in PROMPT.md: free. Computed from loads (finite elements): new contract, worker, NUMERICAL. | milestone 5 |

## 8. Risks

Technical choices that could block the game, most serious first.

| Rank | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| 1 | **Frame budget.** One sandbox already fills the frame at high and ultra [measured]; its GPU cost is not split; Quantum A is estimated at 2–10 ms, Relativity B at 2–8 ms. Several regions plus a world may not fit at all on the M3. | high / high | GPU timers per pass from milestone 3; per-region detail levels; table-based black hole; measure before designing the world. |
| 2 | **GPU-only state cannot act** (G5, ⚠ QU2, MA2). The beam today and ψ at milestone 3 cannot be queried in sync. "Visible or not" requires every phenomenon in Vectors, Matrices and Tensors to act on the world. | high / high | Keep acting state on the CPU where it is cheap (6.1 item 3); delayed GPU reductions where not; decide per phenomenon whether it is view-only. |
| 3 | **Relativity's time** (R2, R5). The orbit form has no time; clock rates depend on the observer; Schwarzschild coordinates fail at the horizon. If milestone 4 builds only u(φ) and a static-observer renderer, bodies cannot be stepped and the player cannot approach the hole. | medium / high | τ-form geodesics and the clock `rate` at milestone 4; Q5, Q11 before it starts. |
| 4 | **Instantaneous fields with a slowed c** (V1, R6). Exaggerating c for the game makes quasi-static fields visibly acausal. | medium / medium | Label it (free) or add retarded fields (Q10). |
| 5 | **Exact only while untouched** (S1, MA1, orbitals, spin). Interaction turns EXACT closed forms into numerical problems with new solvers and tests. | medium / medium | Q12 per phenomenon before its milestone. |
| 6 | **Region borders for global phenomena**: a linear map of all space, long-range fields, absorbing quantum edges. | medium / medium | Q4; one documented border rule per mode. |
| 7 | **WebGL2 GPGPU lock-in**: every new GLSL solver raises the cost of moving to WebGPU. | medium / medium | Q9 before milestone 3 adds the FFT. |
| 8 | **Tensors representation** (T1, T2): prescribed stress; a height-field surface cannot be closed. | low / medium | Decide at milestone 5 with the game in mind. |
| 9 | **Cross-browser determinism**: `Math.*` may differ between engines. | low / low | Only matters for shared replays or multiplayer; seeded RNG and step-indexed inputs anyway. |
