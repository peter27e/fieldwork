# Game engine blueprint

> **Status: reviewed by the user (2026-12-18).** The user answered the open questions; the answers are
> recorded in section 7 and worked into every section they change. The user approved merging this
> document and the four Matrices changes in 6.1. It changes no code. Q7 (save) and Q9
> (WebGPU) were decided on 2026-12-22 (7.1). Q6 and Q8 the user left to us; they are decided in 3.9 and 3.10.

Markers used throughout:
- **[code]**: checked in the code at 164fbbd.
- **[measured]**: a measured number from PROGRESS.md or `docs/progress-log.md` (the user's fps reading or the headless profile).
- **[est.]**: my estimate or inference. Measure it before relying on it.
- **⚠ could block the game**: a physics or technical choice that VISION.md says the user must hear about
  before it is built.
- **hardest: for Fable 5.2**: a work item the user wants handled by Fable 5.2 (two-way coupling between
  sims; acting on closed-form phenomena).
- Labels: G1–G9 are today's gaps (2.2); V, MA, T, R, QU, S plus a number are issues of Vectors, Matrices,
  Tensors, Relativity, Quantum, Strings (section 4); Q1–Q13 are the user's questions (section 7).
- Links point to the sources of the research in 3.9, 3.10 and 7.3; they are collected in section 9.

## 1. Goal and non-goals

**Goal.** Describe how the simulations of all six modes become parts of one engine that a first-person
game can run. Several simulations sit side by side in one world, act on the player and on each other,
and each one answers "what acts here?". Their visuals are an optional layer.

**Non-goals.**
- Story, goals, progression, world structure, art direction, and which in-world effect each phenomenon
  has. VISION.md says these are undecided. The user's answers in section 7 decide engine mechanisms
  (time scales, coupling, regions, the player's response), not these. Any example here is labelled
  "example only, not a proposal".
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

Saves are `{ app: 'fieldwork', version: 2, mode, scene, clock, state }` (version 1, without the clock and the running state, still loads). Vectors' `state` is
`{ v: 1, objects, view, constants, challenge, palette }`: `sim.serialize()` plus view settings [code].

### 2.2 Gaps for the game

From PROGRESS.md ("Game readiness", "Known bugs") and the code:

| # | Gap | Where | Cost to close |
|---|---|---|---|
| G1 | GPU glue is in the mode. After a sim change, `VectorsMode.afterSimChange` pushes sources into beam and tracers, `syncGuns` rebuilds the guns, and `render()` runs the queued beam steps (`gpuPending`, cap 480 per frame). A host that reuses `VectorsView` must copy this. | `vectorsMode.ts` | small: about 60 lines move into the view (6.1) |
| G2 | The zero-flux and Ampère challenges are judged only after a host runs `computeField` and calls `sim.setIntegrals(revision, …)`. The request mixes integrals with view settings (line density, iso resolution). | `VectorsMode.requestField` | small: the sim builds its own integrals request |
| G3 | One region per sim, tested alone. Several regions at once are untested. `Region` has no rotation; a host may turn the group a region hangs in (drags follow it since 2026-12-26). | `region.ts`, view | small test now (6.1); rotation later |
| G4 | A save holds the setup, not the running state: `deserialize` calls `load`, which restarts every particle at t = 0. | `vectorsSim.ts` | done 2026-12-22: `running()` / `resume()` in both sims, `capture()` in the modes |
| G5 | The beam's state exists only in float32 GPU textures. Nothing on the CPU can ask where the beam is; readback is used only by the test harness (`readRenderTargetPixelsAsync` in `gpgpu.ts`). The beam can be seen but cannot act on anything. | `gpuSwarm.ts` | see 3.7 |
| G6 | Up close: the charge halo becomes a flat disc; equipotentials show facets (72³ cells of 0.33 cm); slice texels are 0.125 cm; points and lines have fixed pixel sizes. Editing assumes an orbit camera. | view, mode | medium (3.8) |
| G7 | Source caps per region come from GPU uniform arrays: 16 charges, 8 wires, 4 guns. | `model.ts`, `fieldsTSL.ts` | fine per region |
| G8 | One sandbox alone takes a full 60 Hz frame or more at high and ultra (16.7–20 ms) [measured]. JS is ≈ 0.6 ms of it [measured, headless profile]. The GPU part is not split up. | — | measurement first (5.1) |
| G9 | Badge, honesty notes and probe formatting live in the mode (`InfoContent`, `ProbeReading`), not in the sim. A host that only has the sim cannot tell what is exaggerated. | `mode.ts` | small, later |

Already fit for the game [code]: the sim runs in Node with no stand-ins. It answers queries at any point,
inside or outside its cube. Exaggerations are named settings (c and ε₀ in "What if?", the time scale of
3000 steps/s, `worldPerCm`). Pausing one sim means not calling `step`. Detail comes in from the host.
`VectorsSim.add` already refuses an object when its kind is full (returns false) — the seed of the
refusal mechanism in 3.11.

## 3. Engine core

The core is the Vectors pattern made general:

```
player's real time ─┬─ TypeClock(Vectors) ── RegionClock ── VectorsSim ──(optional)── VectorsView ─┐
                    ├─ TypeClock(Matrices) ─ RegionClock ── MatricesSim ─(optional)── MatricesView ├─ host scene
                    └─ TypeClock(Quantum) ── RegionClock ── QuantumSim ──(optional)── QuantumView ─┘
sims ⇄ sims: two-way coupling through coupling ports (3.6)
bodies (player, objects, tools) ── act on and are acted on by each sim through the calls a slider uses
```

The **sim** is headless (natural units, local coordinates, fixed step). The **region** says where it sits,
what shape it has and how far its effects reach; the **clocks**, how fast its time runs against the
player's real time (one time scale per sim type). The **view** is optional and only reads the sim. The
host owns camera, input, the player, world physics (3.10) and the frame.

### 3.1 The simulation interface

Sketch, document only. It is extracted when the game starts (section 6), not now:

```ts
/** What the engine needs from every headless sim. Names follow VectorsSim. */
export interface RegionSim<State = unknown> {
  readonly region: Region;
  readonly revision: number;            // bumped by every change; views and workers compare it
  readonly rules: readonly RuleToggle[];// per-region toggles that relax a physical rule (3.11)
  step(dir: 1 | -1): boolean;           // one fixed step; false if impossible
  time(): number;                       // simulated time, natural units
  reset(): void;                        // back to t = 0 with the same setup
  serialize(): State;                   // carries its own version `v`
  deserialize(s: unknown): void;
  actOn(body: BodyProbe): BodyEffect;   // what the sim does to a body (3.5)
  coupling?: CouplingPort;              // two-way exchange with other sims (3.6)
  honesty(): Honesty;                   // badge and named exaggerations (5.5)
  jumpTo?(t: number): void;             // closed-form sims only, while nothing acts on them
}

/** One per sim type, shared by all its regions (Q1). Vectors today: DT = 0.25, 3000 steps/s. */
export interface SimTiming { dt: number; stepsPerSecond: number; reversible: boolean }

/** Every edit or action on a sim happens or is refused with a reason (Q5, 3.11). */
export type ActionResult = { ok: true } | { ok: false; reason: string; alternative?: string };
```

Deliberately not generic:
- **Objects.** A tool that places a charge knows it talks to a Vectors region. Each sim keeps its typed
  `add` / `remove` / in-place edit followed by `changed()`, as `VectorsSim` does; the typed calls return
  an `ActionResult`. A slider, a game tool and a Node test call the same methods.
- **Point queries.** Each mode keeps its own typed query (`fieldAt` → E, B, φ in Vectors; section 4 for
  the others). Only the effect on a body and the coupling port are generic.
- **Pause, speed, reverse.** They belong to the clocks (3.3), not the sim.

### 3.2 World and regions

**Decided (Q4):** a region's shape follows its effect (a black hole gets a sphere), and the fields of
large-effect sims may reach beyond their region.

```ts
export interface Region {
  center: Vec3;          // world position of the sim's local origin
  shape: RegionShape;    // in the sim's own length unit
  worldPerUnit: number;  // named visual scale: world units per local length unit
  /** Distance from the centre (local units) out to which bodies and coupled sims feel this sim. */
  reach: number;         // = the shape's extent for short-range sims; larger for e.g. a black hole
}
export type RegionShape =
  | { kind: 'box'; half: Vec3 }       // Vectors' cube, Matrices, a Quantum sheet (thin box), Tensors
  | { kind: 'sphere'; radius: number }; // black hole, atom; more kinds only when a sim needs one
```

- **Today → later.** Today `Region` is a cube (`halfSize`) with `worldPerCm`. Milestone 2 renames
  `worldPerCm` → `worldPerUnit` (6.1). `shape` and `reach` come when a sim needs them (Relativity B).
  A `rotation` comes only if the game needs it: `toLocal` then applies Rᵀ, and vector results (E, a
  force) must be rotated back to world axes. A world is a list of `{ id, sim, clocks, view? }`; a region
  without a view runs headless.
- **Three zones.** Inside the shape the sim runs its full physics. Between the shape and `reach` only
  its far field acts (on bodies and coupled sims). Beyond `reach` it is neglected. `reach` is chosen
  where the neglected effect falls below a stated tolerance; it is named and shown (5.5).
- **Black hole example of the seam** (example only, not a proposal): inside a sphere of radius R the sim
  is exact Schwarzschild; outside it hands its mass to the world's weak-field gravity Φ = −M/r (3.10).
  The weak field differs from Schwarzschild by terms of order (M/r)²: at R = 20 M about 0.25 % [est.].
- **Overlap.** Two regions of the same mode should be one sim, not two: fields of one linear theory
  superpose exactly inside one sim. Reaches of different modes overlap by design (Q4). Whether shapes
  may overlap is not decided (7.2).
- **Side by side.** Nothing global stops several sims today [code]: `VectorsSim` keeps its state in the
  instance. Module-level state is limited to the id counter in `model.ts` and scratch buffers in
  `src/physics/core/ode.ts` and `quadrature.ts`, safe on one thread because every call is synchronous.
- **Grids stay boxes.** GPU grids (Quantum's 512² sheet) are boxes by nature; a non-box shape around a
  grid sim is drawn and queried as a box.
- **Float precision.** GPU positions are already region-local [code]. A large world in float32 loses
  precision far from the origin: in metres, the spacing at 10 km is ≈ 1 mm. KSP solves this with a
  floating origin that keeps the active vessel near the origin ([Krakensbane][krak]); FIELDWORK
  needs the same once the world is large.

### 3.3 Clocks and time scales

**Decided (Q1):** each sim type keeps its own time scale; all regions of one type share it.

No single simulated time fits all modes. The only time shared by the world is the player's real time.
Each sim type maps it onto its physics with a named time scale:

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

Mechanism (sketch; `SimClock` and `FixedSteps` exist [code]):

```ts
/** One per sim type (Q1). */
interface TypeClock { timing: SimTiming; speed: number }
/** One per region: pause, budget, lag, and the observer's clock rate. */
class RegionClock {
  paused = false; reverse = false;   // reverse only if timing.reversible
  maxStepsPerFrame: number;          // budget; past it the region lags and says so
  lagging = false;
  /** Whole steps for `seconds` of the player's time. `rate` := region coordinate time per unit of the
   *  player's proper time: γ (special relativity), 1/√(1 − 2M/r) (static observer), else 1. */
  advance(seconds: number, type: TypeClock, rate?: number): number;
}
```

- **`rate`**: in Relativity the player's real time is their proper time τ, so the region's coordinate
  time advances by rate · Δτ. All other modes use 1.
- **Lag** is reported, never hidden, as the Vectors beam already does (480 steps per frame, then "slower
  than the clock") [code].
- **Crossing types.** A body that leaves a Vectors region (25 ns/s) for a 1 s/s region keeps its world
  speed, but its physical speed changes by a factor of 4·10⁷. Regions of the same type share a time
  scale (Q1), so crossing between them is exact. Across types it is an exaggeration to label, and the
  core difficulty of two-way coupling (3.6).
- **Reverse** runs per region, only where the sim is reversible and nothing couples to it.

### 3.4 Units and scale

Rules, as in CLAUDE.md, now per region:
- Solvers: natural units, local coordinates, correct equations.
- Between sims and the game: SI for the physical properties of bodies (charge in C, mass in kg); world
  units for positions and velocities, converted by the region's scales.
- Exaggeration only as (a) a named constant in "What if?" (c, ε₀, ħ, G), set per region (Q5, 3.11),
  (b) `worldPerUnit`, (c) the type's time scale · speed, (d) a named property or response strength of a
  body (3.5), (e) a named visual setting such as the black hole's lensing strength (4.4). Never a factor
  inside a solver.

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
- With c set to 0.1 in that region, the true-size walk is β ≈ 1.9: faster than that region's light.
  Under Q5 the engine refuses (3.11) instead of computing γ from it.

### 3.5 Bodies and tools

**Decided (Q3):** the player carries physical properties and is acted on, but the response must be
modest, charge in particular; in a crowded world strong reactions would feel bad. So every property has
a named, tunable response strength with a low default.

The player's body, a thrown object and a slider act on a sim through the same calls. Two directions:

1. **Sim acts on body.** The host converts the body to local units, calls `sim.actOn(body)`, converts the
   effect back to world units, sums over the regions whose `reach` includes the body, scales each
   contribution by the body's response strength for that property, and applies the sum in the body's
   integrator (3.10).
2. **Body acts on sim.** A body that carries a source (example only: the player's charge) is an ordinary
   sim object. The host moves it with the same edit and `changed()` that a drag uses.

```ts
/** A body as a sim sees it: position and velocity in local natural units, properties in SI. */
export interface BodyProbe {
  pos: Vec3; vel: Vec3; radius: number;
  sourceId?: string;  // the body's own source in this sim, left out of its query (no self-force)
  props: Readonly<{ charge_C?: number; mass_kg?: number /* more when a sim needs them */ }>;
}

/** The physical outputs a sim can give. Which ones the game uses is undecided (VISION.md). */
export interface BodyEffect {
  force?: Vec3;       // local natural units
  torque?: Vec3;
  clockRate?: number; // dτ/dt of a clock the body carries (Relativity); absent = 1
  map?: Mat3;         // linear map of the body's position and shape (Matrices); absent = identity
}

/** Named, tunable, low by default (Q3). Values are set later by play-testing. */
export interface BodyResponse { charge: number; mass: number /* one entry per property */ }
```

How a response strength works, so that sims stay correct:
- The sim computes with the body's stated property and receives the full reaction (Newton's third law
  holds inside every sim; its diagnostics stay valid).
- Only the body's own acceleration from forces that arise through property p is multiplied by its
  response strength k_p ∈ [0, 1] in the body's integrator. That is a named exaggeration on top of the
  physics (VISION.md rule 3), listed in the body's honesty entry (5.5).
- For the player's charge as a source, a small stated charge keeps its effect on sims modest; no extra
  factor is needed there.

Further notes:
- Vectors already has the core of `actOn`: `forceOn(q, v, p)` [code]. For a uniformly charged ball that
  overlaps no source, q · (E + v × B) at its centre is exact: away from sources every Cartesian component
  of E and B is harmonic, so its average over the ball equals its value at the centre.
- Moving a source every frame turns a static-field sim into a time-dependent one; the instantaneous field
  is then a quasi-static approximation, labelled (Q10, V1).
- The body–sim coupling is explicit: the body sees forces from the start of the frame while the region
  takes many steps (Vectors: 50 at 1×). This is first order in the frame time; energy between body and
  sim is not exactly conserved. Label it NUMERICAL with a drift read-out, or substep the body.

### 3.6 Coupling between sims (two-way) — hardest: for Fable 5.2

**Decided (Q2):** two-way coupling. The user expects it to be hard and calls it an important part of the game.

Mechanism (sketch):

```ts
/** What a sim offers other sims. Values cross the border in SI (or world units, see below). */
interface CouplingPort {
  provides: readonly Quantity[];                 // e.g. 'E', 'B', 'gravity', 'potential'
  sample(q: Quantity, worldPoints: Float64Array, out: Float64Array): void;
  accepts: readonly Quantity[];                  // external fields or sources it can take in
  applyExternal(q: Quantity, values: Float64Array): void;
  /** Energy gained from external fields since the last call, for the exchange ledger. */
  externalWork(): number;
}
```

Coupling loop, once per macro step Δ of real time (a frame, or a fixed 1/120 s):
1. Every coupled pair exchanges what the other accepts: B samples A at B's points and A samples B, from
   the states at the start of Δ (Jacobi) or in a fixed order (Gauss–Seidel).
2. Each sim advances its own fixed steps for Δ, at its own type's time scale.
3. **Exchange ledger**: the energy one sim gives must equal what the other receives. The sum of
   `externalWork()` over a pair is shown with its drift and a warning, like any conserved quantity.
4. If the ledger or a sim's own energy grows, iterate the exchange within Δ (implicit coupling) or
   shrink Δ. Explicit staggered coupling of stiff partners is known to go unstable; this is the main
   numerical risk (8).

Time scales. Coupled regions of the same type share a time scale (Q1), so their exchange is exact in
timing. Across types, Δ covers 25 ns of Vectors physics but 1 s of rigid-body physics. Instantaneous
values (a field at a point) cross without trouble; rates (force, power) do not: the same real second
means different physical durations. Proposed convention: exchange rates in world units per real second,
converting each side with its region's scales (3.4), and keep the ledger in world energy units. Physical
SI then holds within each sim but not across the pair; the coupling is labelled APPROXIMATION with the
exaggeration "coupled across time scales" (5.5).

What makes it hard:
- Stability and energy conservation of every pair, each with its own step and time scale.
- GPU-resident partners (Quantum ψ): their values arrive 1–3 frames late (3.7), and a delayed explicit
  coupling destabilises more easily. Either the GPU sim keeps a CPU-side reduced representation for
  the exchange, or the macro step waits for the read-back (a stall).
- Tests per pair: a closed case with a known exchange (e.g. two coupled oscillators with an exact
  solution) before any real pair.

Example of a physically clean pair (example only, not a proposal): an electron spin in a Vectors field of
1 B₀ ≈ 3.77 mT precesses at ω = γₑ · B ≈ 1.76·10¹¹ s⁻¹·T⁻¹ · 3.77·10⁻³ T ≈ 6.6·10⁸ s⁻¹, a period of
≈ 9.5 ns; at Vectors' 25 ns per real second that is about 2.6 turns per second. Its magnetic moment acts
back on Vectors as a tiny dipole source. Most pairs differ by many orders of magnitude in scale and need
named exaggerations.

### 3.7 Where work runs

| Where | What | Rule |
|---|---|---|
| Main thread | stepping CPU sims, `actOn` for bodies, coupling exchange, world physics (3.10), view sync, draw calls | Whatever a body or a coupled sim needs in this macro step must be answerable here, synchronously. |
| Web Worker | derived geometry and integrals (Vectors field lines, isosurfaces, Gauss/Ampère: exists); later surface meshes (Tensors), the Calabi-Yau mesh, black-hole tables | Replies carry the revision they were computed for and are ignored when stale, as `setIntegrals` does [code]. |
| GPU, view only | Vectors beam and tracers; black-hole image and world cube map; orbital volumes; string worldsheet | May be float32 within the error model. Acts on nothing. |
| GPU, sim state | Quantum ψ at 512² (and a disturbed orbital on a 3D grid, 4.5) | Has a float64 CPU reference in `src/physics/`, tested in Node, and a GPU cross-check (as Vectors). Its queries and coupling values are delayed (below). |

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

The interface and the CPU backend live in `src/modes/quantum/sim/`, the GPU backend in `src/gpu/`; the
host passes it in. Rule for "Visible or not" (VISION.md): state that must act on the world or on another
sim lives where it can be queried, on the CPU or on the GPU with a delayed reduction. GPU-only state
(today: the beam, G5) can be seen but cannot act.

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

Detail levels; the significance manager of 3.9 picks one per region:

| Level | When | Vectors example |
|---|---|---|
| full | on screen, near | as in the sandbox |
| reduced | on screen, far or small | fewer lines, smaller beam (`simScale`), iso grid 52³ |
| proxy | very far | one cheap mesh tinted by a summary value |
| none | off screen | no view work; the sim follows its tier (3.9) |

Up close in first person. The camera may stand inside a region. Fixes for G6, when the game needs them:
- Charges: an analytic sphere (ray–sphere test in the fragment shader) instead of a halo sprite.
- Slice and equipotentials: evaluate the field per fragment with the shader code that already exists
  (`src/gpu/fieldsTSL.ts`) instead of a 192² CPU texture or a 72³ mesh. Exact at any distance; cost ∝
  covered pixels · sources.
- Points and lines: world-sized near the camera instead of fixed pixel sizes.
- Depth: a world in metres with millimetre detail up close needs reversed-Z or a logarithmic depth buffer.
- Editing: tools place things along the eye ray. The sim already takes local points [code].

### 3.9 Regions far away or off screen (Q6) — decided (Claude, on the user's delegation, 2026-12-18)

The user asked us to look at how modern games handle expensive regions in the background and decide.
What they do:

| Game / engine | Far from the player | Source |
|---|---|---|
| Minecraft (Bedrock) | Two distances: render distance (4–96 chunks) and a smaller simulation distance (default 4, up to 12). Outside the simulation distance nothing ticks: mobs, crops and fluids stop. Up to 10 "ticking areas" (≤ 100 chunks each) stay active wherever they are. | [Microsoft Learn][mc] |
| Kerbal Space Program | Vessels beyond physics range go "on rails": their parts are packed into one object and their motion is computed only from the orbit; unloaded vessels are just a dot. A floating origin keeps the active vessel near the origin. | [kOS docs][kos], [Krakensbane][krak] |
| Factorio | The whole map keeps running: "all active entities are read at every tick of the game". Idle entities sleep (a completely full or empty belt line stops updating). Needed because the factory must keep producing, and for deterministic lockstep multiplayer. | [FFF #204][fff204], [wiki][fdesync] |
| Unreal Engine | Significance Manager: game code scores every object each frame against the viewers; objects reduce their own work (tick less often, switch off effects) within per-type budgets. World Partition streams grid cells around streaming sources; cells can be loaded without being activated. | [Epic: significance][ue-sig], [Epic: World Partition][ue-wp] |

Common pattern: a simulation distance inside a larger render distance; analytic "rails" for whatever has
a closed form; a few explicit always-on areas; a significance score that buys detail within a budget;
and always-on only where it is cheap (Factorio keeps it cheap by sleeping idle parts).

**Decision: significance tiers with rails.** Every frame a significance manager scores each region
(player inside or within `reach`; on screen; screen size; distance; coupled to an active region; GPU
cost) and puts it in one of three tiers:

| Tier | Which regions | Sim | View |
|---|---|---|---|
| Active | player inside or within reach; two-way coupled to an active region; inside the simulation distance | full fixed steps | full or reduced |
| Visible | on screen within render distance, beyond simulation distance | CPU sims keep stepping (µs each, Factorio-style); GPU-heavy sims step only within a budget of N heavy regions (N ≈ 2 by 5.1 [est.]), else lag (shown) | reduced or proxy |
| Dormant | off screen and beyond simulation distance | closed-form sims on rails: no work, `jumpTo(t)` exactly on return (KSP); numerical sims paused, clock stopped, labelled "paused while away"; they resume where they stopped | none |

Exception, like Minecraft's ticking areas: a region whose effect reaches the player or an active region
(a black hole's gravity, a coupling partner) stays at least Active-headless, whatever its visibility.
These are few and budgeted. A closed-form phenomenon that something has acted on is numerical (Q12) and
falls back from rails to pausing.

Why this one:
- Cost stays bounded. Catching up a paused numerical sim on return is rejected: at ≈ 2.4 ms per Quantum
  step [est.], a minute away at 3 steps per frame is 10 800 steps, ≈ 26 s of GPU work. Factorio-style
  always-on for everything is
  rejected for the GPU sims for the same reason; it is kept for the cheap CPU sims.
- Physics is never silently wrong: a region is exact (rails), running, or visibly paused.
- It reuses what exists: `jumpTo` for closed forms, the lag report of the beam, `setDetail` for views.

### 3.10 Walking, collisions and gravity (Q8) — decided (Claude, on the user's delegation, 2026-12-18)

The user asked for what modern games do, mixed with relativity to keep it accurate. What games do:

| Approach / engine | What it is | Web build | Determinism | Used by | Source |
|---|---|---|---|---|---|
| Kinematic character controller | The player is a capsule moved by a wanted displacement; the controller slides along walls, climbs steps, limits slopes, snaps to the ground. Standard for player movement. | Rapier and Jolt both ship one | — | Unity, Godot, Jolt, Rapier | [Rapier KCC][rkcc], [Jolt][jolt] |
| PhysX | NVIDIA's engine | WASM builds exist, not by the authors | only for a fixed platform and build | Unity's built-in 3D physics | [PlayCanvas][pc] |
| Havok | commercial AAA engine | none in the sources above | — | many AAA titles | not researched further |
| Jolt | C++, multi-core; character as rigid body or as "virtual" character | JoltPhysics.js: wasm 1.99 MB + 0.93 MB JS (1.0.0, uncompressed) | deterministic; across platforms only when built with `CROSS_PLATFORM_DETERMINISTIC`, which the prebuilt packages don't set | Horizon Forbidden West, Death Stranding 2; built into Godot since 4.4 | [Jolt][jolt], [unpkg][joltpkg], [PlayCanvas][pc], [Godot][godot] |
| Rapier | Rust compiled to WASM, bindings by its authors; character controller built in | wasm 3.08 MB (0.21.0, uncompressed) | `-deterministic` builds are cross-platform deterministic (slower than the standard builds) | web games; three.js addon | [Rapier][rdet], [npm][rnpm], [unpkg][rpkg] |

Both web engines have a three.js addon in the installed three r0.187 (`examples/jsm/physics/RapierPhysics.js`
loads `@dimforge/rapier3d-compat@0.21.0`, `JoltPhysics.js` loads `jolt-physics@1.0.0`) [code: installed
`node_modules`].

**Decision: Rapier with its kinematic character controller, plus world gravity from Relativity's
weak field, plus relativistic momentum where c is slowed.**
1. **Contacts, friction, stacking, the player capsule:** Rapier (deterministic build), Newtonian, on its
   own fixed step. Its controller has a settable up vector, so "up" can follow local gravity.
2. **Gravity:** the engine's constant g is switched off. Every dynamic body and the player get
   g = −∇Φ each physics step, where Φ is Relativity C's weak-field potential summed over the world's
   masses (the weak-field limit of general relativity is Newtonian gravity for slow bodies, so this is
   correct, not a game shortcut). Strong-field regions (a black hole, 4.4) take over inside their sphere
   with geodesic motion and hand their mass to Φ outside it (3.2). The same Φ gives every clock its rate
   √(1 + 2Φ/c²) and light its deflection; with real c these are tiny, so they are visible only where a
   region's c is slowed (Q5).
3. **Speed limit where c is slowed:** the body's integrator takes dp/dt = F with p = γ·m·v, which gives
   dv/dt = (F − (F·v)·v/c²) / (γ·m). Applied as an effective force on the Rapier body, no constant force
   pushes it past c; where c is real, γ ≈ 1 and this is the standard engine. Contact impulses stay
   Newtonian (labelled approximation inside slowed-c regions).
4. **Sim forces** reach bodies through `actOn` and response strengths (3.5).

Why: Rapier is the engine with cross-platform determinism out of the box, bindings maintained by its
authors and a built-in character controller; Jolt is the alternative (smaller WASM, multi-threaded, AAA
use) if determinism across machines does not matter or a custom build is acceptable. The gravity and
momentum rules turn the "mix with relativity" into two small, testable additions instead of a custom
physics engine.

### 3.11 Per-region constants, rule toggles and refusals (Q5)

**Decided (Q5):** "What if?" constants are set per region. Regions have toggles that let the player defy
specific physical rules. Without a toggle, an impossible action is refused with "cannot do X", the
reason, and a possible alternative.

```ts
interface RuleToggle { id: string; label: string; relaxes: string /* which rule */; on: boolean }
```

- Every typed edit or action returns an `ActionResult` (3.1). The sim knows its rules and words the
  reason; the game decides how to show it.
- Examples (example only, not a proposal): accelerating past a region's c → "cannot exceed light speed
  here (c is 0.1); you can coast at 0.09 c"; entering a slowed-c region faster than its c → refused at
  the border with the speed to slow to; holding position inside a black hole's horizon → "no thrust can
  hold you inside r = 2M; leave before you cross it"; a 17th charge in a Vectors region → "this region
  holds 16 charges" (the existing cap [code]).
- A toggle that is on marks the region "not our universe" for that rule (5.5).
- Borders where a constant changes need an entry rule for bodies whose state is invalid on the other
  side (the c example); every toggle and every border rule needs its own test (5.4).

## 4. The six modes

| Mode | State lives | Point query | Physical time per real s | Frame cost [est. unless marked] | Main open issue |
|---|---|---|---|---|---|
| Vectors | CPU; beam on GPU, view only | E, B, φ; force | ≈ 25 ns | CPU 0.6 ms [measured]; GPU unsplit | V3 beam cannot act |
| Matrices | CPU | A·x, det, eigen, flow | free | < 0.5 ms | MA1 border rule (to confirm) |
| Tensors | CPU | traction; ω, L; g, K | static / real / walking | < 0.5 ms; re-mesh in worker | T2 surface type |
| Relativity | CPU; images on GPU | Φ, g, dτ/dt, apparent direction | named | A ~1 ms; B 2–8 ms or < 1 ms with a table, plus world cube map; C ~1 ms | R2 orbits without time; R5 horizon crossing (required) |
| Quantum | GPU (A); CPU (B, C) | \|ψ\|², j, probabilities | named (~fs) | A 2–10 ms; B 1–4 ms; C ~0 | QU2 ψ on the GPU, also for coupling |
| Strings | CPU, closed form | X(t, σ), cusps, spectrum | named | < 0.5 ms | S1 numerical when acted on |

### 4.1 Vectors (milestone 1, built)

- **Holds** [code]: objects, constants, CPU Boris particles (float64), step index, challenge state.
  View-only: GPU beam (16 384 slots at simScale 1), tracers (5184), slice, lines, isosurfaces.
- **Point query** [code]: `fieldAt(p)` → E, B, φ; `fieldAtWorld(p)`; `forceOn(q, v, p)`.
- **Body query**: `actOn` = q · (E + v × B) at the body's centre, q from `props.charge_C` converted to nC,
  scaled on the body's side by its charge response (3.5).
- **Coupling port**: provides E, B (and φ); accepts external sources (a dipole from a spin, a moving
  charged body) as ordinary objects.
- **Needs from the core**: region, clocks (750 T₀/s), worker for derived geometry, GPU for the
  view-only beam.
- **Real time**: yes. One field evaluation sums ≤ 16 balls, 8 wires and 2 uniform fields: about a
  microsecond [est.].
- **Hard in first person**: G6 up close; editing on the orbit camera's work plane.
- **Cost**: CPU ≈ 0.6 ms per frame for the whole mode [measured, headless]. GPU: an unknown share of the
  16.7–20 ms high/ultra frame [measured total, bloom and resolution included].
- **V1, decided (Q10): quasi-static fields.** A moved source changes the field everywhere at once. With a
  slowed c this contradicts finite light speed, so moving sources make the region APPROXIMATION
  ("quasi-static fields") for now. Retarded (Liénard–Wiechert) fields may come later as a rule toggle:
  a position history per source and a retarded-time solve per query, ≈ 10 times the cost of an
  evaluation [est.].
- **V2: test particles only.** Particles feel fields but are not sources. Charged bodies pushed by the
  field work through 3.5; particles acting on each other would be new physics.
- **⚠ V3: the beam cannot act** (G5). If a beam must act on the world or couple, it needs a CPU
  representation or a delayed GPU reduction.

### 4.2 Matrices (milestone 2, starting)

- **Holds**: the matrix A (or a chain A₁·A₂), placed shapes, point clouds and vectors, the flow particles
  xₙ and the step index. Particles step exactly with M = e^(A·Δt) (contract), on the CPU in float64
  (6.1).
- **Point query**: `mapAt(p)` = A·p (the deformation) and `velocityAt(p)` = A·p (the flow ẋ = A·x), plus
  the contract's `det3`, `eigen3`, `svd3`, `flowKind`. All take microseconds [est.].
- **Body query**: `map` (the body is moved and deformed by A about the region centre), or the velocity
  A·p for a body carried by the flow. Which one, if any, the game uses is undecided.
- **Real time and cost**: a float64 swarm of 20 000 particles costs 15 flops each, 3·10⁵ flops per step
  [est. < 0.2 ms per frame with the buffer upload]. The grid deformation needs no custom shader: the
  region's group gets A as its matrix, and Three.js derives the normal matrix. Total < 0.5 ms [est.].
- **Hard in first person**: strong distortion for large ‖A‖; det A → 0 flattens the region, picking fails
  (no inverse to map rays back) and normals, which need (A⁻¹)ᵀ, are undefined; growing flows push
  particles out of the region.
- **Acted on (Q12, decided): numerical — hardest: for Fable 5.2.** A body or coupled sim that pushes the
  particles makes the flow ẋ = A·x + f(x, t); the exact step e^(A·Δt) then becomes an integrator with
  error control (e.g. an exponential integrator that keeps the exact linear part), NUMERICAL.
- **MA1: border rule (to confirm).** A linear map acts on all of space about one origin; cut off at a
  region's border it is no longer linear. With Q4 ("shape follows effect") the natural rule is: the map
  acts on the region's own contents, and the region's box is drawn as the image of the cube (exact;
  nothing outside changes). Alternatives: a blend to identity over a named width (not linear), or
  mapping the whole world (one Matrices region at a time). To confirm at game start (7.2).

### 4.3 Tensors (milestone 5)

**Scene A, stress.** Holds a symmetric σ set by the player, the block and the cutting plane's normal n;
no time. Query: traction t = σ·n, its normal and shear parts, principal stresses, von Mises stress; force
on a patch of area A with normal n: t · A. **Decided (Q13):** σ stays prescribed by the player; no
elasticity solver.

**Scene B, inertia.**
- Holds: blocks, their inertia tensor I, the state (L in the body frame, orientation q), a torque input τ.
  The preview integrator splits H into exact rotations, reversible, torque-free [code: `rigidBody.ts`].
- Query: ω, L, kinetic energy, orientation, the velocity ω × r of a body point.
- Body: the rigid body is itself an object in the world; a push is a torque input. The splitting needs a
  torque kick (cheap; PROMPT.md already has τ in Euler's equation).
- With world physics (3.10): Rapier owns translation and contacts; the Tensors sim owns the rotation.
  Contact torques enter as τ and break the torque-free invariants the diagnostics show.

**Scene C, metric.**
- Holds: a smooth surface X(u, v), geodesic walkers, transported arrows.
- Query: gᵢⱼ, Γᵏᵢⱼ and K at a point; the geodesic from a point and direction; parallel transport along any
  path, dVᵏ/dt + Γᵏᵢⱼ · Vⁱ · dxʲ/dt = 0.
- Body: a body moving freely on the surface follows a geodesic; an arrow it carries is transported along
  its path. One step costs microseconds [est.]; re-meshing after sculpting runs in a worker, 1–10 ms per
  edit [est.].
- **⚠ T2: the surface representation.** A height field cannot make a sphere, yet the PROMPT.md test runs
  on a sphere and a game may want closed surfaces. Milestone 5 should choose a representation with closed
  surfaces and analytic derivatives (example: smooth bumps on a base plane or sphere). A surface that is
  also a floor needs a collision mesh in the world physics (3.10).

### 4.4 Relativity (milestone 4)

**Scene A, near light speed.**
- Holds: the objects' worldlines in the stars' frame (position and velocity, or a history), the observer
  (position, velocity, proper time), c (named, per region: Q5).
- Query: apparent direction (aberration), Doppler factor D, apparent temperature D · T and radiance ∝ D⁴,
  the retarded ("seen") position, the Lorentz transform of an event.
- Body: the player is the observer. `clockRate` = 1/γ; the region clock's `rate` = γ (3.3).
- Cost: aberration per vertex in the shader (straight edges need dense tessellation); a retarded-time
  solve per object, closed form for uniform motion: < 1 ms for 1000 objects [est.]. Objects the player
  throws or accelerates need a history buffer.
- **R1, decided (Q5): c per region.** The world outside is not aberrated, and the border shows it. Bodies
  that would exceed the region's c are refused (3.11).

**Scene B, black hole.**
- Holds: M, the disk, dropped clocks, bodies (falling or under thrust).
- Query: dτ/dt = √(1 − 2M/r) for static clocks; geodesic motion of bodies; disk redshift g.
- **⚠ R2: orbits without time.** PROMPT.md gives massive particles in orbit form,
  d²u/dφ² + u = M/h² + 3M·u², which gives an orbit's shape, not where a body is at time t. To step a body
  in real time, the sim integrates the geodesic in proper time τ (dφ/dτ = h · u², dt/dτ = E/(1 − 2M/r)).
  Keep the u(φ) form for the tests.
- **R5, decided (Q11): the player can be pulled in.** Required, therefore:
  - Coordinates regular at the horizon, e.g. Painlevé–Gullstrand (time of a body falling from rest far
    away; flat spatial slices), for both bodies and rays. Schwarzschild coordinates stay for the tests.
  - The view of an infalling observer: Scene A's aberration at the player's velocity relative to the local
    free-fall frame, combined with the bent rays.
  - The end of a fall: a body that crosses r = 2M reaches r = 0 within a proper time of at most π·M (the
    maximum, for a free fall from rest at r = 2M; thrust only shortens it). The sim stops the
    body's integration before r → 0 and reports it; what that means in the game is undecided.
  - Thrust: some features (vehicle, power; to be decided later) let the player fly by safely. The τ
    integrator takes a proper acceleration (non-geodesic motion). Hovering at r needs
    a = M/(r² · √(1 − 2M/r)), which diverges at the horizon: a natural refusal (3.11).
- **R3/R4, decided (Q11): lensing of the light and the world around it.** The hole bends the starlight
  and the game world behind and around it, convincing and realistic-looking but not so strong that the
  surroundings become unreadable.
  - Renderer: a bounded sphere around the hole (vision-alignment plan). A per-pixel photon path takes
    ~100–300 RK4 steps; full screen (≈ 3.7 Mpx) is ≈ 7·10⁸ steps per frame, not real time; a bounded
    sphere at half resolution costs 2–8 ms [est.]. Alternative: by spherical symmetry the bending depends
    only on the impact parameter and the observer's radius, so a precomputed table gives deflection and
    disk crossings in about one texture fetch per pixel (< 1 ms [est.]), checked against the CPU ODE.
  - The world behind: rendered into a cube map from the hole's position, sampled along the bent rays.
    Cost ≈ 6 low-resolution renders of the surroundings per update, or one face per frame (6 frames old)
    [est.; depends on the world].
  - **`lensScale`, a named setting** (0 to 1, tuned in play): the drawn deflection is lensScale · α(b),
    where α(b) is the physical deflection. The shadow and the horizon stay at their physical size, so
    what the player sees falling in matches where bodies fall in. Bodies, clocks and every query use the
    full physics; only the picture is weakened. Honesty: listed as an exaggeration "lensing drawn at
    x % of its physical strength" (5.5).
  - The hole's far field: outside its sphere it contributes Φ = −M/r to the world gravity (3.2, 3.10).

**Scene C, many masses.**
- Holds: masses (position, velocity, mass), light rays, ships.
- Query: Φ(p), g = −∇Φ, clock rate √(1 + 2Φ/c²), deflection 4GM/(c²·b) per mass.
- Body: gravity on any body with mass; `clockRate`. The same Φ is the world gravity of 3.10.
- Cost: direct N-body is O(N²): N = 64 gives 2016 pairs per step, < 0.2 ms [est.]; lensing in one
  full-screen pass over ≤ 16 masses: ~1 ms [est.].
- **R6: instantaneous potential** (as V1, decided the same way): with c slowed, Φ still changes
  everywhere at once; the badge is already APPROXIMATION and the info says why.

### 4.5 Quantum (milestone 3)

**Scene A, wave lab.**
- Holds: ψ on 512² (complex float32 on the GPU), the painted potential V, the absorber mask, the absorbed
  probability, the measurement RNG state.
- Query: |ψ|²(p), probability current j(p), probability inside a rectangle, a measurement sample.
- Body: a body crossing the sheet can enter as a potential (its footprint painted, the call the brush
  uses). PROMPT.md's "measure" samples a position from |ψ|² and collapses ψ there, so it needs the whole
  density and a seeded, saved RNG.
- Cost: one split step is two 2D FFTs, 2 · 2 · 9 = 36 radix-2 passes plus the potential phases, each over
  262 144 cells at about 24 B of memory traffic per cell: ≈ 240 MB per step. At the M3's ~100 GB/s that is
  up to ≈ 2.4 ms per step if nothing stays in cache. With 2–4 steps per frame: 2–10 ms [est.]. Measure it
  first thing in milestone 3.
- Degrades by: a 256² grid (≈ 4.5 times cheaper), only at reset; fewer steps per frame (lag, reported);
  Dormant tier (3.9).
- **⚠ QU1: 2D only.** A 3D wavefunction at the same resolution (512³ ≈ 1.3·10⁸ cells) is far beyond real
  time. Quantum phenomena in the world stay on sheets, or on small 3D grids of about 64³ [est.].
- **⚠ QU2: ψ lives on the GPU** (3.7). Queries and coupling values arrive 1–3 frames late; a measurement
  needs a GPU reduction and sampling down its levels, not a 2 MB readback. Two-way coupling with this sim
  is the hardest pair (3.6).
- **QU3: periodic FFT domain with absorbing edges.** Probability that reaches the region's border is
  absorbed (counted, shown). A wave cannot leave its region.

**Scene B, atoms.** Chosen ψₙₗₘ and coefficients, closed form in time (`jumpTo(t)` exact); density at a
point. Volume ray marching: 1–4 ms at half resolution when it fills the screen [est.], or precomputed 3D
textures (128³ complex float32 ≈ 17 MB per state). The Bohr radius (0.053 nm) and the 2→1 beat period
h/(10.2 eV) ≈ 0.4 fs make visual and time scales named exaggerations. **Acted on (Q12): numerical** — a
wall or field inside an atom needs the 3D Schrödinger equation on a grid of about 64³ (262 144 cells, the
same count as Scene A; similar cost [est.]) — hardest: for Fable 5.2.

**Scene C, spin.** A spinor, B(t), the RNG; exact for piecewise constant B; ⟨σ⟩ and outcome
probabilities along any axis; cost ≈ 0. Coupled to a Vectors field (3.6), B varies continuously: the
step becomes a numerical propagator (exact rotation per step for the step's mean B), NUMERICAL and cheap.

### 4.6 Strings (milestone 6)

**Scene A, classical strings.**
- Holds: a′ and b′ (closed curves on the unit sphere, sampled or as Fourier series), or F′ for an open
  string. Closed form in t.
- Query: X(t, σ), Ẋ, X′; cusp times and positions; the point of the string nearest to a given point
  (contact); exact `jumpTo(t)` while free (the preview already evaluates at any t [code: `stringLoop.ts`]).
- Cost: 512 samples per frame plus the worldsheet mesh: < 0.5 ms [est.].
- Time: endpoints move at c. A 1 m string at real c changes on a time scale of L/c ≈ 3 ns, so a named time
  scale (or a slowed c) is unavoidable.
- **S1, decided (Q12): numerical when acted on — hardest: for Fable 5.2.** A string that a body pushes is
  no longer free. It needs a numerical solver for the forced Nambu–Goto string, with the constraints
  Ẋ·X′ = 0 and Ẋ² + X′² = 1 shown as drift; the badge becomes NUMERICAL while it is disturbed.

**Scenes B and C.** Data and a static mesh (the Calabi-Yau slice, 25 patches, built once in a worker);
≈ 0 per frame. The ILLUSTRATION badge and the "unconfirmed" note travel with the region (5.5).

## 5. Cross-cutting

### 5.1 Frame budget

One frame at 60 Hz is 16.7 ms. CPU and GPU run in parallel, so these are two budgets of about 16.7 ms
each, minus the browser's own work. Measured: one Vectors sandbox (default scene, the user's Mac) runs at
auto 60 fps (held at the display rate, headroom unknown), high 55–60 (16.7–18.2 ms), ultra 50–60 (up to
20 ms); JS takes ≈ 0.6 ms of a frame (headless profile). So the sandbox frame is GPU-bound [measured].

| Item | CPU ms | GPU ms | Basis |
|---|---|---|---|
| World without regions (terrain, objects, sky) | ? | ? | unknown: art direction undecided |
| World physics (Rapier, a few hundred bodies, player controller) | 0.5–2 | — | [est.] |
| Post-processing (bloom), once per frame | — | inside the measured total | not split |
| Vectors, full detail | 0.6 | unknown share of 16.7–20 | [measured] totals |
| Vectors, reduced detail | 0.3 | 1–3 | [est.] |
| Matrices | < 0.3 | < 0.5 | [est.] |
| Tensors, any scene | < 0.3 | < 0.5 | [est.] |
| Relativity A | < 1 | ~1 plus vertex cost | [est.] |
| Relativity B: bounded ray tracer / table | < 0.2 | 2–8 / < 1 | [est.] |
| Relativity B: world cube map for lensing | — | 6 low-res world renders per update, or 1 face per frame | [est.], world-dependent |
| Relativity C | < 0.3 | ~1 | [est.] |
| Quantum A, 512², 2–4 steps per frame | < 0.3 | 2–10 | [est.], memory bandwidth |
| Quantum B (closed form / 64³ grid when disturbed) | < 0.1 | 1–4 / 2–5 | [est.] |
| Strings | < 0.5 | < 0.5 | [est.] |
| Two-way coupling, per pair and macro step (CPU partners) | < 0.2 | — | [est.]; GPU partners add a read-back |

What follows:
- The sandbox alone already fills the frame at high and ultra. Before the game is planned, its GPU time
  must be split per pass on the user's Mac (GPU timestamp queries: `EXT_disjoint_timer_query_webgl2` on
  WebGL2 where the browser exposes it; timestamp queries on WebGPU).
- On these estimates, one or two GPU-heavy regions (Quantum A, a black hole with world lensing, a Vectors
  region at full detail) fit at full detail next to the world. The rest must be in the Visible or Dormant
  tier (3.9) [est.].
- The CPU is not the limit: all CPU sims, the coupling and world physics together cost a few ms [est.].

### 5.2 Save format and versioning

Today [code]: the app wrapper has `version: 2` (clock and running state; version 1 still loads); each mode versions its own state (`v: 1`); inside
Vectors' state, sim state and view settings are separate; a v1 round-trip test exists (without a
challenge scene, a known minor).

A world save (later) holds per region: id, mode, `Region`, clock state (step index, paused), the sim's
own `serialize()` with its own `v`, the region's rule toggles and constants, optionally the running state
and view settings; per type the time scale and speed; the bodies (id, properties, response strengths,
position, velocity); the coupling links.

Rules (cheap, from now on):
- Every sim state carries `v`. A loader accepts every older version through a migration; a fixture of
  each old version stays in the tests.
- Sim state and view settings stay separate.
- RNG state belongs to the sim state (Quantum measurement), so that a load reproduces the same future.
  The beam's emission is already a deterministic hash of slot and cycle [code].
- A save holds the full running state (Q7, decided 2026-12-22). It costs bytes for CPU particles, rigid bodies
  and strings (closed forms need only t), 0.5 MB of readback for a beam (128² · 2 · 16 B), 2 MB for ψ at
  512² (float32 complex), plus Rapier's world snapshot (`world.takeSnapshot()`).

### 5.3 Determinism

- CPU float64 steps are deterministic in one browser. The controls check sees exactly 0 px difference
  between identical runs [measured].
- Not across browsers: `Math.sin`, `Math.exp` and friends need not be correctly rounded, so V8 and
  JavaScriptCore may differ in the last bit, and chaotic runs (Dzhanibekov flip times, N-body) diverge.
  Rapier's determinism guide gives the same warning about `Math.sin` and `Math.cos` [rdet]. This matters
  only for replays shared across browsers or for multiplayer.
- World physics: Rapier's `-deterministic` builds are cross-platform deterministic; Jolt only with a
  custom build (3.10).
- GPU float32 results differ between GPUs and drivers. Compare them within the error model
  (`tests/gpu/errorModel.ts`), never bitwise.
- Inputs apply between steps [code: edits happen between frames]. Replays record inputs against each
  region's step index. Two-way coupling makes the order of exchange part of the result; it must be fixed.
- Randomness that matters is seeded and saved. Object ids use `Math.random` [code: `newId`]; no physics
  may depend on ids.

### 5.4 Testing

Exists [code]: physics tests per contract; headless sim tests (`tests/unit/vectorsSim.test.ts` and
neighbours); the layering test; GPU cross-checks with an error model; a render check of a moved region;
e2e checks; one up-close shot (`26-up-close.png`).

Add for each new sim, as it is built (cheap): the sim in Node with no view (step, add/move/remove,
queries, save/load round trip, reset, refusals); region mapping with a moved and scaled region; an
up-close screenshot of every scene; for GPU sim state (Quantum), the CPU float64 reference at small n
against the GPU, with the float32 norm drift reported separately (PROMPT.md).

Relativity (milestone 4): rays and bodies regular across r = 2M in the horizon-crossing coordinates;
proper time from rest at the horizon to r = 0 equals π·M; `lensScale` = 1 reproduces the physical
deflection (e.g. the critical impact parameter 3√3·M).

Add when the game starts: conversions (work on a body is the same in world and local units, given the
scales); clocks (time scale per type, `rate`, lag reports); body coupling with response strengths (the
sim's own conservation laws hold); two-way coupling on a closed case with a known solution, then per
pair, with the exchange ledger inside a stated bound; every rule toggle and border rule; tier changes of
the significance manager (rails return the exact state; paused sims resume unchanged); a fixed benchmark
world on the user's hardware with GPU timestamps.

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

- Exaggerations come from: per-region "What if?" constants and rule toggles that are on ("not our
  universe"); `worldPerUnit` other than true size; the type's time scale · speed; body properties and
  response strengths; couplings across time scales; a reach cut-off; `lensScale` below 1; paused or
  lagging regions.
- A region's badge is the weakest of its parts (EXACT, then NUMERICAL, APPROXIMATION, ILLUSTRATION).
  Acting on a closed form turns EXACT into NUMERICAL (Q12); moving sources turn Vectors into
  APPROXIMATION (Q10); a coupling adds its own label (3.6).
- A purely visual setting (`lensScale`) does not change the physics badge; it is listed as an
  exaggeration of the picture, so the player can tell that the image is weaker than the physics.
- How the game shows these is art direction, undecided. The engine guarantees only that every region and
  body can list them, machine-readable.
- `Badge` is defined in `src/modes/mode.ts`; a sim may not import it (layering). When sims report their
  badge, the type moves to `src/physics/core/`.

## 6. Migration path

### 6.1 Now: milestone 2 (Matrices) — approved by the user

Matrices copies the Vectors split: `MatricesSim` in `src/modes/matrices/sim/` (headless; exports `DT`
and `STEPS_PER_SECOND`; typed add/remove, `changed()` and `revision`; `serialize()` with `v: 1`;
challenge judging in the sim; queries `mapAt`, `velocityAt` and the contract's functions),
`MatricesView` (`THREE.Group`, `setDetail(MatricesDetail)`), and `MatricesMode` as the adapter.

The four changes the user approved:
1. **One `Region` for all sims.** Move `src/modes/vectors/sim/region.ts` to `src/physics/core/region.ts`
   (allowed by both layering rules, no rule change) and rename `worldPerCm` → `worldPerUnit` (13 lines in
   6 files; `Region` is not saved, so no format change). Each sim names its length unit. A Node test runs
   a `VectorsSim` and a `MatricesSim` in two regions side by side and checks world-point queries (closes
   the headless half of G3).
2. **No GPU or buffer glue in the mode.** The view's `sync(sim)` compares `sim.revision` and updates
   itself; per-frame visual steps go through `view.advance(steps, seconds)`. Move Vectors' glue (G1)
   into `VectorsView` in the same pass. Then "edit the sim, then `changed()`" is the one interface for
   sliders, tools and tests.
3. **Flow particles in the sim, on the CPU, in float64** (exact M = e^(A·Δt)); the view only draws them.
   The swarm can then act on the world, couple and be saved; it is also the starting point for the
   numerical flow of Q12.
4. **No worker.** Every derived quantity in Matrices costs microseconds; compute it in the sim, in sync.

One more step, tied to Q9 and adopted by the main session (cheap either way): write `MatricesView` with built-in
materials only (deformation through the group's matrix, 4.2), so it adds no GLSL to port if WebGPU is
chosen (7.3).

Not now: `RegionSim`, `RegionView`, the clocks, `World`, bodies, response strengths, coupling, rule
toggles, the significance manager, world physics, `Honesty`, the world save, the up-close fixes. They are
written when the game starts, from what six real sims have in common.

### 6.2 Milestones 3–7

| When | Engine-relevant step | Why |
|---|---|---|
| Before 3 | Final call on Q9. If WebGPU: port renderer, post-processing, lines and the three GPU solvers to TSL as its own step (7.3). | the cheapest moment |
| 3 Quantum | Measure the split step on the user's Mac first. Headless `QuantumSim` with an injected backend (CPU float64 for Node tests, GPU for 512²). Delayed queries through a GPU reduction. Seeded RNG in the state. Plan a CPU-side reduced state for coupling. | ⚠ QU2, Q7 |
| 4 Relativity | Massive bodies integrated in proper time, with thrust; horizon-crossing coordinates and the infalling view; bounded ray tracer or deflection table; world cube map; `lensScale`; `clockRate`; the hole's far field as Φ. | R2–R5, Q11 |
| 5 Tensors | Prescribed stress (Q13). Surface representation with closed surfaces and analytic derivatives. Torque input in the rigid-body splitting. | T2 |
| 6 Strings | `jumpTo(t)` on the closed forms; design the forced-string solver (hardest: for Fable 5.2). | S1, Q12 |
| 7 Polish | GPU timestamps per pass; section 5.1 filled with measured numbers; detail levels; Vectors up-close fixes (G6); G2. | frame budget |

### 6.3 When the game starts

1. Settle what is still open (7.2).
2. Extract `RegionSim`, `RegionView` and the clocks from the six sims; `ActionResult` and rule toggles;
   move `Badge` and `Honesty` into the sims.
3. Build `World`: regions with shapes and reach, type clocks, the significance manager (3.9), a shared
   worker pool, a floating origin, a first-person camera.
4. World physics (3.10): Rapier, the character controller, gravity from Φ, relativistic momentum in
   slowed-c regions.
5. Bodies: `actOn`, conversions (3.4), response strengths with low defaults (3.5).
6. Two-way coupling: ports, exchange ledger, closed test case, then pair by pair — hardest: for Fable 5.2.
7. Numerical versions of the closed-form phenomena that the game acts on (Matrices flow, strings,
   orbitals, spin) — hardest: for Fable 5.2.
8. World save as in 5.2 once Q7 is answered.

## 7. The user's decisions (2026-12-18) and what is still open

### 7.1 Decisions

| # | Question | Decision (user) | What it means for the engine |
|---|---|---|---|
| Q1 | How do regions keep time? | Each sim type keeps its own time scale, shared by all regions of that type, not per object. | `TypeClock` per type, `RegionClock` per region (3.3); exact crossings within a type, labelled across types. |
| Q2 | May sims act on each other? | Two-way. Expected to be hard; an important part of the game. | Coupling ports, macro steps, exchange ledger, convention across time scales (3.6) — hardest: for Fable 5.2. |
| Q3 | Does the player carry properties and get acted on? | Yes, but the response must be modest, charge in particular; strong reactions would feel bad in a crowded world. | Named response strength per property, low defaults; sims compute with the real property (3.5). |
| Q4 | Region shape, overlap and reach | A region's shape follows its effect (a black hole gets a sphere); fields of large-effect sims may reach beyond their region. | `shape` and `reach` in `Region`; three zones; seams such as the black hole's handover to Φ (3.2). |
| Q5 | Scope of "What if?" constants | Per region. Toggles let the player defy specific rules; without one, an impossible action is refused with "cannot do X", the reason and an alternative. | Per-region constants, `RuleToggle`, `ActionResult`, border entry rules (3.11). |
| Q6 | Regions off screen or far away | Left to us: look at what modern games do. Decided by Claude: significance tiers with rails (Active / Visible / Dormant; closed forms jump exactly on return, numerical sims pause visibly; regions whose effect reaches the player stay active). | 3.9. Revisit when the game starts, with measured costs. |
| Q8 | Walking, gravity, collisions | Left to us: what modern games do, mixed with relativity to keep it accurate. Decided by Claude: Rapier (deterministic build) with its kinematic character controller; gravity g = −∇Φ from Relativity's weak field; relativistic momentum where c is slowed; geodesics inside a black hole's sphere. | 3.10. Jolt stays the alternative; revisit when the game starts. |
| Q10 | Moving sources with a slowed c | Quasi-static, labelled APPROXIMATION, for now; retarded fields perhaps a future toggle. | 4.1 V1; 4.4 R6. |
| Q11 | Black hole | The player can be pulled in; some features (vehicle, power; to be decided) let the player fly by safely. It lenses the light and the world around it, realistic-looking but not so much that the surroundings are unreadable; the amount of warping is a named setting in code, the physics stays correct. | Horizon-crossing coordinates, infalling view, thrust, world cube map, `lensScale` (4.4). |
| Q12 | Acting on closed-form phenomena | Yes; those become numerical. | Numerical versions of Matrices flow, strings, orbitals, spin; badge EXACT → NUMERICAL while disturbed — hardest: for Fable 5.2. |
| Q13 | Tensors stress | Set directly by the player (prescribed). | No elasticity solver (4.3). |
| Q9 | WebGL2 or WebGPU | **WebGPU** (final, 2026-12-22), without a WebGL2 fallback. | Ported before milestone 3 (`docs/plans/2026-12-18-webgpu-switch.md`); 7.3 is the cost note from before the port. |
| Q7 | What a save holds | **The full running state** (2026-12-22), ψ and the beam included, "important for larger and more complex setups that take time to construct". | GPU state is read back when saving, so saving becomes asynchronous. Vectors and Matrices (setup only today, G4) follow. A share link cannot hold ψ (2 MB). Costs in 5.2. |

The user will later have credits for Fable 5.2 and wants it to handle the hardest tasks: acting on
closed-form phenomena and fields of different sims interfering with each other (two-way coupling). Those
items carry the mark "hardest: for Fable 5.2" in sections 3, 4 and 6.

### 7.2 Still open

| Item | State | Needed by |
|---|---|---|
| MA1: Matrices border rule | Natural rule under Q4: the map acts on the region's contents (4.2). To confirm. | game start |
| Shape overlap | Reaches overlap by design (Q4); whether shapes may overlap is not decided. | game start |
| Values of response strengths and `lensScale` | Named settings; values found by play-testing. | game |

### 7.3 What a WebGPU move costs (for Q9)

Written before the port, kept for the record; the port is done (7.1, Q9).

What would have to change in this codebase [code, counted at 164fbbd]:
- **11 custom `ShaderMaterial`s with about 400 lines of GLSL.** About 340 of those lines are the three GPU
  solvers and their helpers in `src/gpu/`: the Boris beam (`gpuSwarm.ts`, step and load passes plus point
  rendering), the flow tracers (`flowTracers.ts`, same structure), the field sampler (`fieldSampler.ts`),
  the shared field library (`fieldsGLSL.ts`) and the GPGPU helpers (`gpgpu.ts`, RGBA32F ping-pong
  targets). The rest are small view shaders: isosurface glow (`vectorsView.ts`), floor grid
  (`floorGrid.ts`), home (`home.ts`) and two previews (`previews.ts`).
- **WebGL-only add-ons:** bloom through `EffectComposer` with `UnrealBloomPass` and `OutputPass`
  (`render/post.ts`), and fat lines through `LineSegments2` / `LineMaterial` (`render/lines.ts`).
- **The GPU test harness:** `src/gpu/check.ts`, `gpu-check.html` and the 68 GPU tests read results back
  through WebGL.

What Three.js offers: the installed r0.187 ships `three.webgpu.js` and `three.tsl.js` [code: installed
`node_modules`]. The three.js manual says `WebGPURenderer` does not support `ShaderMaterial`,
`RawShaderMaterial` or `onBeforeCompile`; those must be ported to node materials and TSL, three.js's
shading language, which compiles to WGSL or to GLSL [three-wgpu]. `WebGPURenderer` falls back to WebGL2
for standard features where WebGPU is missing; compute shaders need the WebGPU backend [three-fb].
Bloom and fat lines have node-based versions in the installed r0.187 (`examples/jsm/tsl/display/BloomNode.js`;
`Line2NodeMaterial` with `examples/jsm/lines/webgpu/LineSegments2.js`) [code: installed `node_modules`;
not tried].

The .app: Electron bundles Chromium, and Chromium has shipped WebGPU on macOS since Chrome 113
[webdev], so an Electron .app gets it (inferred; Electron's own docs not checked). An app that uses the
system WebKit (e.g. Tauri, WKWebView) gets WebGPU only on macOS Tahoe 26 or later, where Safari 26 enables
it by default [gpuweb], [webkit-bug].

Cost and timing [est.]: the port is about 400 lines of GLSL to TSL, the post-processing chain, the line
material and the GPU test harness: roughly two to four agent runs, plus re-deriving the float32 error
model for the new kernels. It grows with every GLSL solver: the Quantum FFT (milestone 3) and the
black-hole renderer (milestone 4) are the big ones. The cheapest moment is after milestone 2 (with a
Matrices view that adds no GLSL, 6.1) and before milestone 3. WebGPU would also give compute shaders,
storage buffers and timestamp queries, which help the Quantum FFT, delayed reductions and the frame
budget.

## 8. Risks

Technical choices that could block the game, most serious first.

| Rank | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| 1 | **Frame budget.** One sandbox already fills the frame at high and ultra [measured]; its GPU cost is not split. Quantum A is estimated at 2–10 ms, a black hole at 2–8 ms plus a world cube map for lensing, world physics 0.5–2 ms CPU. | high / high | GPU timestamps per pass from milestone 3; significance tiers (3.9); table-based black hole; amortised cube map; measure before designing the world. |
| 2 | **Two-way coupling** (Q2). Explicit exchange between sims with different steps can go unstable; energy is exchanged between sims whose time scales differ by up to 10⁷, so no single physical clock conserves it; GPU-resident partners deliver late values. | high / high | Ledger in world energy units with a drift warning; implicit iteration or smaller macro steps when it grows; closed test case first, then pair by pair; CPU-side reduced state for GPU sims — hardest: for Fable 5.2. |
| 3 | **GPU-only state cannot act or couple** (G5, ⚠ QU2). The beam today and ψ at milestone 3 cannot be queried in sync. | high / high | Acting state on the CPU where cheap (6.1 item 3); delayed reductions where not; decide per phenomenon whether it is view-only. |
| 4 | **Relativity near the horizon** (R2, R5, now required by Q11): proper-time geodesics with thrust, horizon-crossing coordinates, an infalling view, and lensing of the world in one renderer. | medium / high | Build and test them at milestone 4 against exact results (π·M, 3√3·M, 3M, 6M). |
| 5 | **Closed forms become numerical** (Q12: S1, Matrices flow, orbitals, spin). New solvers with constraint drift and new tests; the 3D orbital grid costs as much as Scene A. | high / medium | Per phenomenon, before its milestone where possible — hardest: for Fable 5.2. |
| 6 | **Non-box regions and fields beyond regions** (Q4): seams between a region's exact physics and its far field (black hole → Φ), query cost growing with the number of reaching regions, grids that must stay boxes. | medium / medium | A stated tolerance per seam; `reach` named and shown; spatial index of reaches. |
| 7 | **Per-region constants and rule toggles** (Q5): bodies crossing borders where c changes; every toggle multiplies the cases to test; refusal wording per rule. | medium / medium | Entry rules at borders; one test per toggle and border rule; refusals come from the sims. |
| 8 | **Lensing weaker than the physics** (`lensScale` < 1): what the player sees differs from where light and bodies actually go (a probe aimed at a drawn star misses). | medium / medium | Horizon and shadow kept at physical size; the exaggeration listed in honesty; a full-strength view available for checking. |
| 9 | **WebGL2 ↔ WebGPU** (Q9): staying on WebGL2 locks in render-target GPGPU; moving costs a port that grows with every GLSL solver; a system-WebKit .app needs macOS 26. | medium / medium | Settled: ported to WebGPU before milestone 3. What stays: a system-WebKit .app needs macOS 26. |
| 10 | **Response strengths** (Q3): the player's response is scaled while the sim sees the full reaction, so momentum between player and sim does not balance. | low / medium | Listed as an exaggeration; sims stay correct; low defaults. |
| 11 | **Tensors surface representation** (T2): a height field cannot be closed. | low / medium | Decide at milestone 5 with the game in mind. |
| 12 | **Cross-browser determinism**: `Math.*` may differ between engines. | low / low | Only matters for shared replays or multiplayer; Rapier's deterministic build; seeded RNG and step-indexed inputs. |

## 9. Sources

Research for 3.9, 3.10 and 7.3, retrieved 2026-12-18. Link targets are listed below the list.

- [Microsoft Learn: Simulation Distance, Render Distance, and Ticking Areas (Minecraft Bedrock)][mc]
- [kOS documentation: Vessel Load Distance (KSP loaded, packed, on rails)][kos]
- [KSP API: Krakensbane (floating origin)][krak]
- [Factorio Friday Facts #204: Another day, another optimisation][fff204]
- [Factorio wiki: Desynchronization (deterministic lockstep)][fdesync]
- [Epic: Significance Manager in Unreal Engine][ue-sig]
- [Epic: World Partition in Unreal Engine][ue-wp]
- [Rapier: Character controller (JavaScript)][rkcc]
- [Rapier: Determinism (JavaScript)][rdet]
- [npm: @dimforge/rapier3d (standard and -deterministic builds)][rnpm]
- [unpkg: @dimforge/rapier3d@0.21.0 files (rapier_wasm3d_bg.wasm 3 082 103 B)][rpkg]
- [Jolt Physics README (shipped titles, determinism, character options)][jolt]
- [unpkg: jolt-physics@1.0.0 files (jolt-physics.wasm.wasm 1 993 586 B)][joltpkg]
- [PlayCanvas: Alternatives to ammo.js (engines, builds, determinism)][pc]
- [Godot 4.4 documentation: Using Jolt Physics][godot]
- [three.js manual: WebGPURenderer][three-wgpu]
- [three.js forum: TSL and WebGL2 vs WebGPU][three-fb]
- [web.dev: WebGPU is now supported in major browsers][webdev]
- [gpuweb wiki: Implementation Status][gpuweb]
- [WebKit Bugzilla 299237 (WebGPU in Safari 26 requires macOS Tahoe)][webkit-bug]

[mc]: https://learn.microsoft.com/en-us/minecraft/creator/documents/simulationrenderdistanceguide
[kos]: https://pgoddkos.readthedocs.io/en/latest/structures/misc/loaddistance.html
[krak]: https://www.kerbalspaceprogram.com/ksp/api/class_krakensbane.html
[fff204]: https://factorio.com/blog/post/fff-204
[fdesync]: https://wiki.factorio.com/Desynchronization
[ue-sig]: https://dev.epicgames.com/documentation/en-us/unreal-engine/significance-manager-in-unreal-engine
[ue-wp]: https://dev.epicgames.com/documentation/unreal-engine/world-partition-in-unreal-engine
[rkcc]: https://rapier.rs/docs/user_guides/javascript/character_controller
[rdet]: https://rapier.rs/docs/user_guides/javascript/determinism
[rnpm]: https://npmjs.com/package/@dimforge/rapier3d
[rpkg]: https://unpkg.com/@dimforge/rapier3d@0.21.0/?meta
[jolt]: https://github.com/jrouwe/JoltPhysics
[joltpkg]: https://unpkg.com/jolt-physics@1.0.0/dist/?meta
[pc]: https://developer.playcanvas.com/user-manual/physics/ammo-alternatives/
[godot]: https://docs.godotengine.org/en/4.4/tutorials/physics/using_jolt_physics.html
[three-wgpu]: https://threejs.org/manual/en/webgpurenderer
[three-fb]: https://discourse.threejs.org/t/tsl-and-webgl2-vs-webgpu/87974
[webdev]: https://web.dev/blog/webgpu-supported-major-browsers
[gpuweb]: https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
[webkit-bug]: https://bugs.webkit.org/show_bug.cgi?id=299237
