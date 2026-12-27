# Progress log, milestones 1 to 6

Older entries of the session log in `PROGRESS.md`, moved here unchanged when a milestone closes (oldest first). A record to look things up in,
not needed at the start of a session. "Above" and "below" in an entry refer to this file or to `PROGRESS.md` as it was then.

Session 2026-12-17, evening, user AFK. User's standing decisions for this session: commit to `main`
and push as we go; solvers are written by separate Sonnet agents in git worktrees that may not edit
tests; a test that is clearly wrong may be fixed, but every such fix is listed under "Needs your review"
with its derivation, and no tolerance is loosened without a written derivation.
- 23:31 Baseline on `main`: `npm test` 1/1 (only the layering test); `npm run typecheck` 37 errors, all
  from the missing modules; e2e smoke spec fails because Vite cannot resolve `physics/vectors/fields`.
  `wip/physics-tests` on top of `main`: 17 files, ~181 cases, all fail only with "Cannot find module"
  (files complete, no TODO/skip). `wip/gpu` vs `vectorsMode.ts` API gaps: `GpuSwarm` takes
  `colormap?: Texture` (mode passes `lut`) and has no `speedRange()` (has `setBetaRange`);
  `FlowTracers` takes `side` (mode passes `count`).
- 23:40 Merged `wip/physics-tests` into `main` unreviewed (`99a20b7`) so solver agents can start.
  Two Sonnet agents started in worktrees (`.claude/worktrees/`, git-ignored):
  A = `core/ode`, `core/quadrature`, `vectors/{units,fields,boris,fieldLines,operators,gauss,ampere}`;
  B = `core/fft`, `core/isosurface`, `previews/*`, `render/colormaps`. Main session meanwhile:
  test review (step 1), then `wip/gpu` merge and API alignment (step 3).
- 23:49 Test review so far (core/ode, quadrature, fft, isosurface, vectors/units, fields, boris,
  operators, fieldLines): sound; physics claims re-derived by hand (CODATA values, Boris polygon radius,
  Störmer–Verlet symplecticity, flux functions, separatrices). Fixed four wrong or missing derivation
  comments; one bound corrected (see "Needs your review"). Agent B finished: `core/fft`,
  `core/isosurface` (marching tetrahedra, 6 tets per cube), `previews/*`, `render/colormaps` (OKLab,
  resampled at equal arc length) merged; their 82 tests pass on `main`. It reported no wrong tests.
  Agent A (vectors + ode + quadrature) still running. Still to review: gauss, ampere, previews, colormaps.
- 23:51 Gauss and Ampère tests reviewed (sound; 5th-derivative bounds corrected in comments). Agent A
  finished and merged: `core/ode`, `core/quadrature` (adaptive G7/K15, global worst-panel bisection),
  `vectors/*`. **`npm test`: 18 files, 251 tests, all pass.** Typecheck now fails only on the two
  missing GPU modules. Agent notes worth knowing: field-line steps are capped at 0.2 × distance to the
  nearest source; 'null' = |F| < 1e-6 × Σ|Fᵢ|; 'closed' = back within ¼ step of the start; Gauss flux
  is nested adaptive GK in (θ, φ); a ball cut by the surface is integrated in a cone aimed at the ball;
  cut detection for balls and wires is by sampling (a sliver thinner than ~0.007 could be missed).
  Next: merge `wip/gpu`, align its API with `vectorsMode.ts`.
- 23:58 Merged `wip/gpu`. Aligned `vectorsMode.ts` with it: swarm gets `colormap` (not `lut`),
  tracers get `side` (72² ≈ 5000, not `count`), the beam's β colour range is chosen by the mode
  (2 × fastest gun, ≤ 1) and passed to `setBetaRange` so legend and shader agree. Also fixed a hidden
  bug: the mode passed an already quality-scaled side and `setQuality` scaled it by √simScale again;
  both systems are now built at simScale 1 (`SWARM_SIDE` 128, `TRACER_SIDE` 72) and `setQuality` is
  called at init and on every quality change (tracers were never rescaled before).
  **`npm run typecheck` and `npm run build` pass for the first time.** Playwright port is now
  `FW_PORT` (default 5199). Next: GPU specs by a Sonnet agent (own worktree, port 5201) while the main
  session runs e2e and screenshots.
- 00:04 First e2e run: 9/10 pass (all 6 challenges solvable through the physics, share link,
  screenshots run, no console errors). Two findings, both from the headless test environment, not
  the app: (1) ANGLE logs "GPU stall due to ReadPixels" even for a blank WebGL page that only clears
  its canvas (verified standalone), now ignored by exactly that text; (2) the GPU leak test's texture
  count jumped once by 12 at a timing-dependent cycle: under the 'auto' preset the render scale
  adapts to the slow software frame rate and each resize frees the app-level bloom targets (11 bloom
  + 1 scene target) until they next render. The test now fixes the 'high' preset; counts are then
  constant (18 geometries / 32 textures / 21 programs) over 20 switches. GPU-spec agent finished:
  `tests/gpu/{fields,boris,reversal,emission,tracers,leaks}.spec.ts` (66 tests, tolerances derived
  from `tests/gpu/errorModel.ts`) and one GPU fix (emission direction normalised; GLSL leaves sin/cos
  precision open, |u| was off by ~6e-6). Its weak spot: the accumulated float32 trajectory bound is
  vacuous at long times for the Kepler cases, so energy and angular momentum are checked instead.
  **Now: typecheck clean, `npm test` 251/251, `npm run test:gpu` 66/66.** Next: full e2e, then
  screenshots (step 5).
- 00:25 Full e2e 10/10. Screenshot review (step 5), first pass over 11 of 26 shots; fixed (`e9ee8c6`):
  charge labels unreadable on the glow (backdrop + offset); weak field lines invisible (magnitude map
  started near black; now from t = 0.3, legend matches via `LegendSpec.from`); φ slice nearly flat
  (linear map of a 1/r field; now asinh "signed log", labelled; ∇·E/∇×B deliberately stay linear);
  legend ticks like "42661" (now 4.3·10⁴); controls squeezed by a long legend (legend scrolls, controls
  keep ≥ 40 %); "V m"/"T m" → V·m, T·m; home title overlapped the top portals (moved into the ring's
  centre, as its comment intended); Strings preview too faint. Verified on re-shot images.
  Seen and fine: home, default scene, Gauss, wires, trap, info panel, |∇φ| slice, gate challenge,
  fly-in. Still to look at: cyclotron, E×B, quadrupole, empty, curl slice, 3D lines, formula panel,
  the other challenges, hover, fly-out.
- 00:55 Screenshot pass 2: all 26 shots reviewed. Fixed:
  - ∇·E and ∇×B slices painted finite-difference error as structure. Both are exactly 0 outside the
    sources, so the 99.5th-percentile scale (the sources cover < 0.5 % of the plane) was set by the FD
    error, e.g. 2·(μ₀I/2π)·h²·cos 4θ/ρ⁴ around a wire (four lobes, both signs). Now scaled to the largest
    source density (ρ/ε₀ in a ball, μ₀J in a wire); the error is then < (h/R)² ≈ 1 % and invisible.
    Legend checked by hand: shot wire I = 2, R = 0.5 cm → μ₀J = 0.959 T/m, legend 0.96.
  - Plane-mode B circles stopped at 1.6 cm (fixed ratio 1.55, at most 6), so none reached the Ampère
    loop. Now radii r₀·qⁱ with ln q ∝ 1/(|I|·density) (equal flux per line, so a stronger wire gets
    denser circles) out to 0.8·box.
  - Home badges get a dark fill (stars showed through the text).
  Full e2e 10/10, unit 251/251 after these.
- 01:40 Milestone point 4 ("every object and slider visibly changes the simulation") now has a check:
  `tests/e2e/controls.spec.ts`. Two runs from the same serialized scene differ only by one action
  (place an object, or ten arrow-key presses on one slider); both are advanced by the same exact
  number of `singleStep`s and compared pixel by pixel in the 3D view (labels and probe masked).
  Identical runs differ by exactly 0 px, so the check is deterministic. Threshold: ≥ 0.1 % of the
  view changed. It found:
  - **Bug: arrow keys could not move the Line density slider** (2 % of its range is 0.44, rounding to
    the step of 1 put it back). Same with Shift for Ball radius and the stretches. Now a key press
    always moves at least one step (`src/ui/slider.ts`).
  - Its own first mistakes (placement at the pointer, which was in a corner; beam compared after only
    2 ns). Fixed in the spec.
  Set `FW_CONTROLS_DUMP=<folder>` to keep every compared picture.
- 01:45 Added an fps read-out next to the Quality menu (smoothed frame rate, plus the render scale
  when auto quality has lowered it), so you can read the fps for point 6 without dev tools.
- 02:20 Verified after these changes: typecheck clean, `npm test` 251/251, full `npm run test:e2e`
  12/12 in 14.1 min (controls check: every object 1.7–14 % of the view changed, every slider
  0.19–66 %; the smallest is ε₀, which scales E uniformly and so shows only in the particle's path).
- 02:35 Fixed the known picking bug (a wire behind a Gauss surface stole clicks on it). New rule in
  `src/modes/vectors/pickRule.ts`: an object wins only if it lies in front of or inside the nearest
  surface, i.e. before the ray's exit hit (the surface is double-sided); Alt still prefers the
  surface. Unit-tested (`tests/unit/pickRule.test.ts`, 7 cases). `npm test` 258/258, smoke and
  challenge e2e 9/9.
- 02:45 Main-thread profile of the default Vectors scene (headless, CDP sampling profiler, 5 s):
  JavaScript ≈ 0.6 ms per frame; the rest of each frame is the page waiting for SwiftShader, which
  does the GPU's work on the CPU in headless runs. So the frame rate on real hardware is set by
  GPU work, not by our JS.
  Final state of this session: typecheck clean; `npm test` 258/258 (19 files); `npm run test:gpu`
  66/66; `npm run test:e2e` 12/12; `npm run build` succeeds. Milestone 1 waits for your try-out.

Session 2026-12-18. User's decisions: clear up bugs and unclear code before anything bigger; make the
controls check faster and the ∇·E / ∇×B slices fuller, in parallel; agents now run on Opus, not Sonnet.
The merged `wip/*` branches were deleted (user's go-ahead).
- Removed the finished GPU-spec agent's worktree and branch (fully merged).
- Five Opus agents started in git worktrees, each on its own branch, none pushing to `main`:
  three review agents (A: `src/physics` + `src/gpu`; B: `src/modes/vectors`; C: `src/app`, `src/ui`,
  `src/render`, `src/modes/home`, `src/modes/mode.ts`), each fixing confirmed bugs test-first and
  making small clarity edits; D: faster controls check (same coverage and thresholds); E: fuller
  ∇·E / ∇×B slices (still honest). The main session reviews each branch before merging.
- The network dropped twice and every agent was resumed; then the 5-hour usage limit (resets
  11:40 Europe/Zurich) stopped all five mid-task. Their committed work was reviewed and merged
  (`38fa383`, `95c479c`, `494b224`, `ca7299a`); typecheck clean, `npm test` 300/300 (29 files).
  Bugs fixed, each with a test written first:
  - Physics (A): a curved field line stopped by `maxLength` ended 'null' instead of 'length' (the
    arc parameter advanced by the chord, not the step); a line seeded outside the cube got a point
    behind its start; Ampère's enclosed current missed a thin wire cut by the loop (an adaptive rule
    over [0, 2π] can miss the narrow window, so it now integrates only over the window, found by
    bisection) and missed cuts between two curve samples of a large loop (rim test added). Clarity:
    named step caps and substep constants, corrected Boris "symplectic" comment and Gauss tolerance
    comment.
  - App/UI (C): a share link with valid JSON that is not a scene threw an unhandled rejection (now a
    toast); an unknown scene id from a URL or file wiped the undo history (now ignored); auto quality
    never raised the render scale again on a 60 Hz display (frames at the refresh rate now count as
    headroom; a raise is a probe that is reverted if it makes frames slow, with growing waits);
    home previews ran faster at high refresh rates (fixed steps with a carried remainder);
    `fmt`/`fmtSI` printed 10.00·10⁵ and 1000 m (round before choosing exponent and prefix);
    an emptied slider type-in set 0 (now unchanged); sliders expose aria-valuenow/-min/-max/-text;
    cyclic colour maps had period (n − 1)/n instead of 1.
  - Vectors (B): the field worker is split into a pure `fieldCompute.ts` (tested in Node) and a thin
    worker shell; the zero-flux and Ampère challenges could pass on integrals of an older scene
    (now judged only when the reply belongs to the current scene revision); the trap challenge was
    timed from t = 0 instead of the electron's launch; the cyclotron's first lap was timed from the
    wrong start; edits that change no field (surface, loop, gun) reset the energy baseline and hid
    drift warnings; leaving a challenge left its gate/target drawn; duplicating ignored the charge,
    wire and gun caps; Cmd/Ctrl+X flipped the selected charge; uniform-field lines left the box
    when the field was nearly vertical; the equipotential legend was linear while the surfaces are
    coloured on a signed log scale.
  - Controls check (D, first step): the old check spent 214 s comparing PNGs in the page, 234 s
    polling screenshots for "settled" and 249 s in `locator.press` waits. Now: a read-only
    `__fieldwork.settled()` (no queued steps; the mode's optional `settled()` reports no pending
    worker reply, slice, object sync or GPU steps), comparison in Node, plain key presses. All 33
    changed fractions are identical to the old check's.
- Not finished when the limit hit (worktrees kept under `.claude/worktrees/`, branches
  `worktree-agent-*`): A was probing whether the Gauss flux quadrature misses the narrow peak of a
  ball close to a large surface (R = 10); C was checking the legend's middle tick for asinh scales;
  B was mid-review; D had an uncommitted benchmark spec (`tests/e2e/zz-bench.spec.ts`, not merged)
  and had not yet measured the new total time; E (fuller slices) had made no changes yet.
- Added `VISION.md` (the game this engine is for: first person, phenomena as world and tools) at the
  user's request; `CLAUDE.md` now tells every session to read it and to ask if it conflicts with
  `PROMPT.md`. The code was checked against it; proposed changes wait for the user's OK.

Session 2026-12-18, afternoon. User's decisions: do the vision alignment first, before the open
agent tasks, "so we don't go too far away from the goal"; new rule in `VISION.md` ("Visible or not"):
in Vectors, Matrices and Tensors a phenomenon need not be visible in the game but must act on the
world (specifics undecided).
- Baseline run of every suite on untouched `main` (3a6521b) started in a detached worktree
  `.claude/worktrees/baseline` (port 5210), so the refactor can be compared with it, screenshots
  included. The previous e2e attempt (11:48–11:54) was cut off by the session's end mid leak test
  ("Channel closed", graceful browser shutdown), not a failure.
- Implementation plan: `docs/plans/2026-12-18-vision-alignment-implementation.md` (6 tasks).
- Executing it on branch `vision-alignment` (worktree `.claude/worktrees/vision`), so `npm run dev`
  in the main folder keeps serving untouched `main` for the user's try-out.
  - Task 1: pure files moved to `src/modes/vectors/sim/` (model, presets, particlesSim,
    fieldCompute); layering test: `src/modes/*/sim/` imports only `src/physics/` and its own folder.
  - Task 2: `VectorsSim` (`sim/vectorsSim.ts`) holds the objects, constants, CPU particles, fixed
    step, challenge judging and save/load, and answers `fieldAt(p)` and `forceOn(q, v, p)`; it runs
    in Node with no stand-ins. `VectorsMode` (1458 → 1158 lines) adapts it to screen, pointer and UI.
    The pure number formatters moved from `ui/dom.ts` to `physics/core/format.ts` (the sim words its
    challenge progress with them). Unit 307/307; e2e smoke, challenges, routing 11/11.
  - Task 3: the global `BOUNDS = 12` is gone. `sim/region.ts`: `Region { center, halfSize,
    worldPerCm }` (`SANDBOX_REGION` = origin, 12 cm, 1); the sim works in local cm, `fieldAtWorld`
    maps world points. Particle stop, clamping, worker, slice, view and GPU beam/tracer bounds all
    read `halfSize`. Unit 310/310.
  - Task 4: `VectorsView` is a `THREE.Group` (`root`) placed by the region (`placeRoot`); it owns
    every visual (lines, objects, GPU beam, tracers, slice, trap sphere, labels) and takes rays,
    not pixels. The mode owns scene, camera and orbit controls and renders; probe and placement go
    pixel → world ray → local point → `sim.fieldAt` / `sim.add`. The controls check caught one
    regression on the way (picking without the camera cannot raycast the charges' halo sprites;
    `pick` now takes the camera). Unit 312/312; e2e smoke, challenges, controls 11/11.
  - Task 5: quality comes in as `VectorsDetail { simScale, isoResolution }` (`view.setDetail`,
    `detailFor(quality)` in the mode); neither the sim nor the view reads app state. Unit 313/313.
  - Task 6, checked against the baseline: typecheck clean, `npm test` 313/313 (baseline 300 + 13 new),
    `test:gpu` 66/66, `test:e2e` 16/16 (7.9 min), build succeeds. GPU memory after 1 and 21 mode
    switches: 18 geometries / 32 textures / 21 programs, the same as the baseline. All 32
    "visibly changes" fractions of the controls check equal the baseline's to three decimals.
    Screenshots: two runs of the baseline against each other give the noise floor (animated
    tracers, beam, portal previews, starfield); the branch stays at it in every shot except one
    thing: the "Conserved & checks" panel draws 1 px higher (1007 px). The DOM layout is identical
    to 0.001 px in the same run, so this is Chromium's pixel snapping of a composited layer, not a
    layout change. New shot `26-up-close.png` through a test-only debug call
    `__fieldwork.camera(position, target)` (`Mode.setCamera`, optional): no existing hook could move the camera.
- User's fps reading on `main` (default scene): auto 60, high 55–60, ultra 50–60 (Game readiness note).
- Whole-branch review (fresh Opus reviewer): "with fixes", 0 critical, 2 important, 7 minor. Fixed:
  the floor grid was shaded from world coordinates, so any region other than the sandbox lost it
  (now `src/render/floorGrid.ts`, shaded from the plane's own coordinates; new GPU check renders it
  at the sandbox and in a region moved 40 cm at half scale: identical); world ray → local cm had no
  test (now pure `localRay` / `planePointLocal`, tested with a moved and scaled region). Minors are
  listed under "Known bugs". Unit 314/314, GPU 68/68.
- User's try-out feedback: hovering the formula panel made the whole page jitter. Cause: the term
  note sat inside the panel, which sizes itself to its content; a long note widened it (and for
  three terms made it taller), the centred formulas moved 30–100 px, the term left the cursor, the
  note cleared, the panel shrank, and the cycle repeated every frame, switching the term's scene
  highlight on and off with it. Fixed on branch `fix-formula-jitter`: the note floats just above the
  panel, out of its layout, and the panel is stacked above the info panel so the note stays readable
  there. New `tests/e2e/formula.spec.ts` (panel and term stay still for every term; note above the
  info panel), both RED before the fix.
- Both branches merged into `main` locally (user's choice): `vision-alignment` fast-forwarded, then
  `fix-formula-jitter` (8d1e68d; PROGRESS.md conflict, both entries kept). Merged result: typecheck
  clean, unit 314/314, GPU 68/68, e2e 18/18, build succeeds. Branches and their worktrees removed,
  the baseline worktree too; `main` pushed to GitHub at the user's request.
- User confirmed the formula fix and gave the go-ahead for milestone 2 ("just the very first part";
  usage budget low). Written: `docs/contracts/milestone2-physics.md`: `mat3.ts` (row-major `Mat3`,
  det, charPoly), `core/mesh.ts` (signed volume of the transformed unit cube, the independent check of
  det), `rotation.ts` (Rodrigues and its inverse), `eigen.ts` (real/complex, defective cases,
  backward stable), `svd.ts` (U, V rotations, σ₃ carries the reflection, plus `svdPath` for rotate,
  stretch, rotate), `expm.ts` (Padé scaling and squaring, `flow3`, `flowKind`). Two notes for the
  user in it: the spiral challenge in 3D, and the SVD sign convention.
- Game engine blueprint (`docs/plans/game-engine-blueprint.md`, Opus agent on branch `game-engine-blueprint`):
  how the six modes' sims become one engine for the first-person game. The user answered its questions
  (recorded in its section 7 and in VISION.md): own time scale per sim type, two-way coupling, player
  acted on with modest response strengths, region shape follows the effect, per-region constants with
  rule toggles, closed forms may be disturbed, black hole pulls the player in with a tunable visual warp,
  stress set by the player, leaning WebGPU. Left to us and decided: far regions in significance tiers
  with exact rails for closed forms (3.9); Rapier with gravity from Relativity's weak field (3.10).
  Open: what a save holds (Q7), the final WebGPU call (before milestone 3). The user wants Fable 5.2
  for the hardest items (two-way coupling, disturbing closed forms) once they have credits.
- User chose the WebGPU switch now (2026-12-18). Checked first: headless Playwright Chromium gets a WebGPU
  device (SwiftShader) with `--enable-unsafe-webgpu`; Electron 45.8.2 gets WebGPU on the user's Mac (Metal),
  compute and GPU timing work in both. Plan `docs/plans/2026-12-18-webgpu-switch.md` (branch `webgpu`):
  renderer and field kernels with the GPU harness; Boris swarm and tracers as compute shaders; view layer,
  leaks, device loss and a baseline comparison. State when work stopped on 2026-12-18 (saved 2026-12-22, does not
  compile yet): field library, buffer toolkit, field sampler and floor grid ported; swarm and tracers not. User also decided: saves hold the full running state, to be
  reconsidered when the heavy GPU sims arrive.

Session 2026-12-20 (Opus, high effort, usage budget low). Task: review Codex's milestone 2 physics draft
(`codex_physics/`, untracked, its own empty git repo) and bring it into our code.
- Reviewed every solver against the contract: Padé [13/13] coefficients and θ₁₃ match Higham 2005; the
  Francis double-shift first column and the deflation are right; one-sided Jacobi SVD with frames completed
  by cross products (both proper) and σ₃'s sign from (u₃·Av₃); Rodrigues with 1 − cos = 2·sin²(θ/2) and the
  half-turn axis from the symmetric part; cube winding checked by hand (all normals outward). No physics bug.
- Ported, not copied: Codex used `{x, y, z}` vectors and `node:test`; ours are `[x, y, z]` tuples and Vitest.
  New: `src/physics/matrices/{mat3,rotation,eigen,svd,expm}.ts`, `src/physics/core/mesh.ts`;
  tests `tests/physics/matrices/{mat3,rotation,svd,eigen,expm}.test.ts`, `tests/physics/core/mesh.test.ts`,
  shared matrices in `tests/physics/matrices/cases.ts`. Changes on the way: `svdPath` clamps s to [0, 3]
  (contract updated); `mulVec3` safe when out aliases x (tested); the block test now uses `expm2` from
  `previews/linear2d.ts` as the contract asks (Codex had its own copy, the module was not in its folder);
  tolerance comments rewritten as derivations (the mesh bound became the worst case 260u·‖A‖³ instead of
  an unexplained 96u, a derived widening, not one to make a test pass: it passed at 96u).
- Extra stress run (throwaway, not committed): 4000+ matrices (rotated Jordan blocks, near-defective splits
  of 1e-9, permutations, entries over six decades, 1e±300): worst eigen residual 19u·‖A‖, SVD 8u·‖A‖,
  e^(At)·e^(−At) = I to 2u; no throw, no improper frame, σ₃'s sign always that of det A.
- Unit 336/336 (314 + 22), typecheck clean. No UI change, so GPU/e2e not rerun.
- Your decisions: (a) while usage is low, the main session writes the important code and one Sonnet agent
  reviews, tests, updates PROGRESS and commits (also in CLAUDE.md); (b) typed matrices are checked with
  `mat3InputProblem` and refused with a short message (no Yes/No: "Yes" would crash the solver);
  (c) you deleted `codex_physics/`.
- Independent review by a Sonnet agent (tests and solvers read against the contract). No solver bug found;
  no test compared an implementation with itself; tolerances are derived. Gaps closed with new tests:
  sign(σ₃) = sign(det A) on every case with resolved det; known spectra (diagonal, skew generator
  ±i·√14, spiral block, exact); flowKind for node, source and unstable spiral. Unit 339/339
  (337 + 2 tests, plus extra flowKind assertions), typecheck clean.

### 2026-12-20, Engine, blueprint 6.1 changes 1 and 2
- Change 1: `Region` moved to `src/physics/core/region.ts`; `worldPerCm` → `worldPerUnit`; `clampToRegion(r, x, margin)`
  takes the margin; `SANDBOX_REGION` and `REGION_MARGIN_CM` (0.2) live in `sim/vectorsSim.ts`. New
  `tests/unit/regions.test.ts`: two `VectorsSim`s in two regions stay independent (MatricesSim joins when it exists).
- Change 2: no GPU glue in the mode. `VectorsSim` has `epoch` (bumped by `load`/`reset`) and `forwardSteps`
  (monotone). `VectorsView.sync(sim)` follows revision/epoch/forwardSteps (fields, guns, β range, swarm
  visibility, beam restart on load/reset); `advance(seconds, tracers, dt)` runs the beam steps (forward only,
  `GPU_STEPS_CAP` 480, now in the view) and the tracers; `syncedWith(sim)` feeds `settled()`.
  `vectorsMode` lost gpuPending/gunKey/betaMax/syncGuns.
- Review: behaviour matches the old code. One fix: `sync` no longer clears `gunKey` on an epoch change (reset
  alone does not bump `revision`, and a cleared key would have restarted the beam on the next unrelated edit).
  No reference to the old path or `worldPerCm` remains outside the historical plan docs.
- Unit 342/342 (39 files), typecheck clean, build ok, GPU 68/68, e2e 18/18 (8.0 min). Playwright needs port
  5199 free of the Vite lock: another dev server (5173) was running, so a second one was started with `--bypass-lock`.

### 2026-12-20, MatricesSim (headless)
- `src/modes/matrices/sim/`: `model.ts` (cube, sphere, cloud, vector objects; `FlowSetup`; 9 presets; challenges
  `match` (≤ 2 matrices, up to the cube's 48 symmetries, game tolerance 3 % of ‖T‖_F) and `spiral` (`flowKind().spiralsIn`)),
  `matricesSim.ts` (`MatricesSim`: chain A = A₁·A₂ with `addFactor` putting the new factor first, `changed()` /
  `revision` / `epoch`, typed edits returning `ActionResult` and refusing NaN/Infinity via `mat3InputProblem`,
  flow particles on the CPU in float64 with the exact step M = e^(A·Δt), Δt = 1/60, reversible, stop-at-edge as in
  Vectors, `analysis()` cached per revision with det and the measured cube volume, `mapAt` / `velocityAt` /
  `velocityAtWorld`, `serialize` / `deserialize` v: 1). Blueprint 6.1 changes 3 and 4 are done (no worker).
- Review fixes: `deserialize` now validates objects (kind, string id, finite numbers) and flow numbers; `setFlow` /
  `load` sanitise count/spread/seed (NaN → 0, spread ≥ 0). Tests added for these. Main session then centred the match
  challenge's cube on the origin ([−½, ½]³; the reviewer noted that with [0,1]³ "A = T·S" matched only up to a
  translation), so a match lands in place on the outline T·[−½, ½]³.
- Tests: `tests/unit/matricesSim.test.ts`; `regions.test.ts` runs a Vectors and a Matrices region side by side.
  Unit 353/353 (40 files), typecheck clean, build ok. GPU/e2e not run (no UI changed).

### 2026-12-21, Matrices mode (view, mode, UI, challenges)
- `MatricesView` / `MatricesMode` / `pick.ts` / `colors.ts` / `content.ts`: one scene, two readings of A: Map (the
  transport bar plays the SVD, or the chain one matrix after the other) and Flow (ẋ = A·x, reversible particles).
  Matrix grids (`src/ui/matrixInput.ts`) and action buttons in `modeUI.ts`; `regionRoot.ts` taken out of `vectorsView.ts`.
- `MatricesSim` grew: `dragColumn` (drag a basis image through the chain), `find`, `flowMap` + `volume()`,
  `mapStage`, residuals and commutator in `analysis()`; three more challenges (`mirror`, `flatten`, `commute`), five in
  total. `inverse3` in `physics/matrices/svd.ts` (null when |σ₃| ≤ minRcond·σ₁).
- Bug found by looking at screenshots: with det A < 0 all thick lines (grid, cube edges) vanished. Fix: `DoubleSide` in
  `src/render/lines.ts`; guarded by the e2e check "grid of a mirrored space" (0.000 % of pixels lit before, 2.375 % after).
- Review (this session): UI labels `length ×` and the carried-volume `×` prefix changed to words (DIN 1302: × only for
  the cross product). No sim import outside `src/physics/` and its own folder. GPU memory is identical after 1 and 13
  Matrices visits (leak spec).
- Playwright now runs 2 workers (about 3.8 cores per headless page, 8-core machine); the controls specs are one test per object.
- fps in headless software rendering says nothing about real hardware; the user's readings are in the next entry.

### 2026-12-21, Matrices try-out: formula drag bug, fps
- User's fps readings, Matrices: 60 fps on high in every preset; 43 fps on ultra in every preset (target 60).
  Ultra renders 1.78 times the pixels of high (device pixel ratio 2 instead of 1.5). The same fps in every preset
  suggests the limit is pixels, not the simulation: likely, not measured.
- Bug (user): in the formula panel only the first two rows of the matrix could be dragged. Cause: KaTeX ends each
  matrix column with a second `.vlist-r` that holds only an empty depth strut; it lay over row 3 and the bottom of
  row 2 and took the pointer. Fix: `.formula .vlist-r + .vlist-r { pointer-events: none; }` in `src/ui/styles.css`.
  Test: `tests/e2e/matrices.spec.ts`, "each of the nine numbers in the formula can be dragged, over its whole height"
  (replaces the old test that only dragged entry 1). Checks: typecheck clean, `npm test` 388/388, build ok,
  e2e matrices + formula + slider 11/11.
- Checks: typecheck clean; `npm test` 388/388 (43 files); build ok; `npm run test:gpu` 68/68 (14 s); `npm run test:e2e` 42/42 (10.4 min with 2 workers).

### 2026-12-21, "How to use" guide (Matrices and Vectors)
- A card with six steps per mode that tick when the user really does them (`ctx.did(action)`; `GuideProgress` in `src/ui/guide.ts`).
  Opens by itself on the first visit (closing or finishing stores `fieldwork.guide.seen`), `G` or the top-bar button reopens it
  (a finished guide starts over), and it shares its place with the explanation panel. Camera use counts only if the camera really
  moved (`src/render/orbitUse.ts`). The `?` overlay now says: drag empty space orbits, right drag slides.
- Review: guide texts checked against the code (keys 1-6, V, R, B, Shift); progress survives undo/redo re-attach; no bug found.
- Checks: typecheck clean; `npm test` 394/394 (44 files, 1.8 s); build ok; `npm run test:gpu` 68/68 (13 s); `npm run test:e2e` 45/45 (12.0 min, 2 workers).

### 2026-12-21, Learn (main menu), pages, experiments, questions
- A "Learn" button on the main menu (or `L`) opens a reader (`src/ui/learn.ts`, a modal `<dialog>`): 14 short pages in three
  chapters (Start here: 2, Vectors: 6, Matrices: 6), pictures in `src/modes/*/learn/*.jpg`, numbered markers on the screen
  pictures. It remembers the page; "Open ..." buttons at a page's end close it and fly into the scene with that preset.
- Ten small flat 2D experiments with goals (`src/ui/demoKit.ts`: canvas painter, drag handles that also take arrow keys, sliders,
  buttons; demos in `src/modes/{vectors,matrices}/learnDemos.ts`). They call the real functions of `src/physics/` and say what is
  simplified. About 26 multiple-choice questions; every answer explains itself, retry allowed. Done goals and questions are kept
  in localStorage `fieldwork.learn.done`; a finished page gets a tick in the list.
- Pictures are retaken with `npm run learn:pictures` (spec `tests/e2e/learn-pictures.spec.ts`, skipped in normal runs).
- Bug fixed in `src/ui/slider.ts`: arrow keys could not move a slider with a coarse step when the value was e.g. 0.3
  (3 · 0.1 is 0.30000000000000004, so "did it move?" said yes); now compared with a margin of half a step. Covered in `tests/e2e/learn.spec.ts`.
- Review (every page text, answer and explanation checked against the physics and the code; right-hand rule, flux of the gauss
  preset, electron circling direction, eigenvalues of the demo matrix, units of the flux read-out): no wrong statement found.
  Fixed: the matrices "flat" goal accepted det A = 0.01 (tips snap to tenths, so that is a sliver, not flat); now exactly 0 (test added).
  A comment on the eigenvector tolerance was inexact (1° and 2°), corrected. Known small thing: the order demo's second goal needs
  the first one solved again in the same visit (demos start fresh each time a page opens).
- Checks: typecheck clean; `npm test` 422/422 (46 files, 1.9 s); build ok; `npm run test:gpu` 68/68 (13 s); `npm run test:e2e` 49 passed, 3 skipped (by design, incl. the picture retake), 12.3 min, 2 workers; no failures, no flaky tests.

### 2026-12-22, Learn: a correct answer jumped to the right edge (reported by the user)
- A correct answer became a hollow green rectangle on the right of the screen. Cause: the modes' right-hand column was styled by a
  global `.right` class, and Learn marks a correct answer (and its explanation) with the class `right`, so both were taken out of the
  page and stretched into that column. Fix: the column's class is now `side-column`. The other classes Learn shares with the global
  styles were checked: only buttons, labels and the panel header, on purpose.
- New test in `tests/e2e/learn.spec.ts`: answers and explanation keep their place when marked (failed before the fix).
- Checks: typecheck clean; `npm test` 422/422; learn and layout e2e specs 8/8; screenshot `shots/learn-answered.png` looked at.
  The full e2e suite, `test:gpu` and the build were not rerun.

### 2026-12-22, Learn: "Reset answers" (asked for by the user)
- A "Reset answers" button next to "Check yourself" clears the questions of that page: marks, explanations, the saved progress and
  the page's tick in the list. It shows only when there is something to clear (a wrong answer counts). The experiment's goals and
  the other pages are kept; there is no button that resets all pages at once. The first Learn page mentions it.
- New test in `tests/e2e/learn.spec.ts` (failed before the button existed), including after a reload.
- Checks: typecheck clean; `npm test` 422/422; learn and layout e2e specs 9/9; screenshots `shots/learn-reset.png` and
  `shots/learn-00.png` looked at. The full e2e suite, `test:gpu` and the build were not rerun.

### 2026-12-22, Labels showed before the portal opened (reported by the user)
- Flying into a mode, its number labels ("+2.00 nC", "A·e₁") floated between the portals from the first frame; the same on the way
  out. Cause: the scene is drawn only inside the portal, but its labels are HTML in `#scene-overlay`, above the canvas, and nothing
  clipped that layer. Fix: `Home.portalWindow()` gives the portal's outline on the screen and how far the mode has faded in; the loop
  in `app.ts` applies both to the overlay on every frame of a flight and clears them afterwards.
- New `tests/e2e/transition.spec.ts` (Vectors and Matrices, in and out) stops the clock at exact moments of the flight; both failed
  before the fix. Screenshots `shots/fly-*.png` looked at.
- Checks: typecheck clean; `npm test` 422/422; build ok; `npm run test:gpu` 68/68. Full `npm run test:e2e` (2 workers): 50 passed,
  3 skipped, 6 failed by timeout in 30.8 min while Spotlight and Siri kept the Mac busy (load about 10 without the tests); the same
  6 rerun with one worker: 6/6 passed (7.1 min). This also covers the two Learn changes above.

### 2026-12-22, WebGPU: decision and trial (branch `wip/webgpu-trial`)
- The user decided to switch to WebGPU (blueprint Q9), starting with a trial: one solver and the glow. If the Mac or the Linux machine
  does badly, we stay on WebGL2. `PROMPT.md` still says WebGL2; change it when the trial has passed on both.
- Trial page: `webgpu-trial.html` + `src/trial/` (throwaway, 17 s, "Copy the results" button; `?only=accuracy|speed|glow`). The Boris beam
  as a compute shader (WGSL maths in `wgslFn`, loops and buffers in TSL), checked against the float64 CPU solver with the bounds of
  `tests/gpu/errorModel.ts`, unchanged: WGSL §15.7.4 guarantees the same f32 accuracy as GLSL ES 3.00 for + − × / inverseSqrt.
- Mac (M3, Chromium 160, Metal): accuracy all pass (worst 61 % of the bound, ExB). Solver alone: 2–3.4× faster at 16k particles, about
  equal at 65k and 262k. Whole frame at 2560 × 1440 (65k particles, 20 steps, 4× MSAA, glow): WebGL2 16–20 ms, WebGPU 3–5 ms, by two
  methods (back to back, one at a time). Glow: 0.34 of 255 levels average difference, 0.14 % of pixels off by more than 8.
- Found, needed for the port: (1) `UnrealBloomPass` multiplies the strength by 3, `BloomNode` does not: use 3 × strength. (2) `pass()` and
  `bloom()` run once per browser frame (`nodeFrame.frameId`), so several renders in one frame (home portals, tests) need a node-frame
  update. (3) WGSL sin/cos are specified on [−π, π] only. (4) WGSL may assume there is no NaN, so the beam's NaN guard must be rewritten.
  (5) Points are 1 px in WebGPU: use instanced quads. (6) Three's timestamp sums count overlapping passes twice; they are not frame times.
- Playwright: Chromium with `channel: 'chromium'` and `--use-angle=metal --enable-gpu` runs WebGPU (and WebGL2) on the Mac's real GPU;
  the default headless shell has no WebGPU adapter.
- Linux (gpuweb wiki, 2026-10-02): Chrome 147+ with NVIDIA driver 535.183.01+ on Wayland; X11 needs flags; Firefox only in Nightly.
- Not tested yet: the user's own browser, and the RTX 4080 machine.
- Checks: typecheck clean; `npm test` 422/422; build ok. App code untouched, so browser suites not rerun.

### 2026-12-22, WebGPU: the port of the whole app (branch `webgpu`), done for the Mac
- WebGL2 and GLSL are gone from `src/`; there is no fallback. The solvers are compute shaders on storage buffers, everything drawn uses
  node materials. Same public APIs, same physics, no tolerance changed. The trial page is not on this branch (it is on `wip/webgpu-trial`).
- New for the user: a message when the browser has no WebGPU (or refuses a device), and "The GPU was reset. Reload to continue." with a
  button when the GPU goes away.
- Compared with `main` (71f347d): 22 scenes, same seeds and steps, at pixel ratio 1, eight of them again at 2. They look the same; what
  remains is anti-aliasing and the random places of tracers. The comparison found one bug of the port, fixed: the field arrows were
  white and glowing (three.js builds the shader without instance colours if the first frame comes before the first `setColorAt`).
- Left as is: in single frames the thin shaft of the Tensors preview arrow has a gap when it is exactly vertical.
- Kept on purpose: lines are drawn DPR times their nominal width on Retina screens, as the WebGL version did (`lines.ts`).
- Frame time of the whole app on the M3, ultra, 2560 × 1440, headless, no display limit: WebGL2 9–12 ms, WebGPU 2–5 ms (corrected for work
  still queued on the GPU, at most 14 %). The user's own readings are below.
- Checks: typecheck clean; `npm test` 425/425 (new: `tests/unit/buffers.test.ts`); `npm run test:gpu` 70/70 (11 s) and the e2e suite 61 passed, 3 skipped (the Learn picture
  maker), both on the real GPU; build ok; GPU memory equal after 1 and 21 mode switches, buffers now included.
- Not tested: Safari, Edge, a real driver reset (the test destroys the device), the RTX 4080 machine.

### 2026-12-22, WebGPU: flying in showed the blown-up preview (reported by the user)
- Flying into a mode, the portal kept showing its 512-pixel preview, stretched over the whole screen, and the real scene popped in at the
  end; the same on the way out. A bug of the port: the portal's two texture nodes start with the same texture, three.js merged them into
  one slot, and swapping in the mode's picture did nothing. Fix: `mergeable = false` on the node that is swapped (`home.ts`).
- Missed at first because only still scenes had been compared with the old version. New test in `tests/e2e/transition.spec.ts`: landing must
  change less than 0.1 % of the picture (26 % with the bug, 0.000 % now, both modes; the user confirmed the flight). The debug hook's `settled()` now also works in flight.
- All other pictures of the e2e suite compared with the WebGL ones: what differs is the moment they were taken.
- Checks: typecheck clean; `npm test` 425/425; full `npm run test:e2e` 63 passed, 3 skipped (3.0 min); `test:gpu` 70/70 and build ok before the merge.

### 2026-12-22, WebGPU: the user's fps readings on the Mac
- Matrices on ultra: a constant 42–43 fps before the port, 60 now, so the target of milestone 2 is met on ultra too. Everything else about 60
  on high and ultra, as before. 60 is most likely the display's limit, so these readings do not show how much headroom is left.
- Compared with this, the headless frame times above are too good in absolute terms (Matrices on ultra before the port: 11 ms measured, about
  23 ms on the user's screen). Use them to compare versions, not to predict fps.

### 2026-12-22, decision: a save holds the full running state (blueprint Q7)
- The user's reason: "important for larger and more complex setups that take time to construct". It applies to every mode.
- What exists today: Vectors and Matrices save the setup only, loading restarts at t = 0; leaving a mode or reloading the page discards
  the scene. Both are part of the milestone 3 design discussion.

### 2026-12-22, Milestone 3, step 1: saves (design and plan approved in conversation)
- Design `docs/plans/2026-12-22-quantum-design.md` (order: saves, wave lab, atoms, spin; the user tries each step), plan `docs/plans/2026-12-22-saves.md`.
- Tasks 1–5: `VectorsSim`, `MatricesSim` and `GpuSwarm` hand out their running state and continue from it bit for bit (exact tests, forwards and
  backwards, beam births included); `Mode.capture()` adds the running state and the camera to the setup; `src/app/sceneFile.ts` writes typed arrays and NaN
  into JSON. Files of the old format are fixtures in `tests/fixtures/`. A damaged running state costs only the running state, with a message.
- Task 6: the last state of each scene is kept in IndexedDB and comes back on entering the mode or reloading, clock and camera included. "Start fresh"
  in the Presets tab; Undo after it, a preset, a file or a link brings the old scene back with its running state. Share links hold the setup only, and say so.
- Found while testing: a reload of a running page fell back to the last periodic write (5 s in the test, 10 s at worst); now at most about 1 s (8 of 8
  runs per mode group). Playwright misses a file dialog unless something listens from the start of the test. Energy drift values are sampled once per
  frame, so they are not part of an exact comparison.
- Review by a Sonnet agent, five findings, all fixed with tests: no Undo after loading a file with the same setup; Redo then Undo returned to an old
  moment; an idle second tab overwrote newer work; Back and Forward over the just shared link rewound the run; two quick presets mixed up the history.
- Checks: `npm test` 468/468, `npm run test:gpu` 73/73, `npm run test:e2e` 76 passed and 3 skipped (the Learn picture maker), build and typecheck clean.
- Limit, as before: Undo of an ordinary edit (moving a charge) restarts the scene at t = 0. The wave lab must do better (design, step 2).
- Frame times with and without the reading are the same (headless, ultra, 2560 × 1440: 99 % of frames within 16.8 ms, both modes).

### 2026-12-22, instructions updated for the current Claude models (asked for by the user)
- Instructions name the model family (Opus, Sonnet), not a version, and commits use the attribution line of the running model.
- `CLAUDE.md`, "Agent workflow": the two rules that contradicted each other (separate test and solver agents; one reviewer) now say when each
  applies. The user's decisions are unchanged. `docs/plans/open-agent-tasks.md` follows it, and its worker count is corrected.
- Agents for review, quick fixes and similar small jobs run on Sonnet 5.6 or newer (the user's choice). Checked in the session records: the
  review of the saves already ran on Sonnet 5.6.
- The log of milestones 1 and 2 moved unchanged to `docs/progress-log.md`, so a session starts with a much shorter `PROGRESS.md`.

### 2026-12-22, Milestone 3, physics of all three scenes and the GPU wave solver
- The user's four decisions for the building are in the design document: all three scenes now, finished steps go to `main`, waves in flat 2D, open
  choices decided and listed under "Needs your review".
- Contract `docs/contracts/milestone3-physics.md`. Two Sonnet agents wrote the tests from it without seeing a solver (101 tests, tried against throwaway
  solvers and against bugs put in on purpose); the solvers in `src/physics/quantum/` were written in parallel. One disagreement: `measureSpin`
  normalised its axis twice, so its probability differed from `probabilityUp` in the last bit. Fixed in the solver.
- GPU split step at 512²: 0.19 ms per step on the M3. Same numbers bit for bit whether steps are sent in one batch or one by one.
- float32 loses norm systematically because √½ is a little too small there (1e-7 per step). The kinetic factor makes up for half of it, which is what
  wave packets lose; what is left is at most 5e-8 per step.
- Trap: `toReadOnly()` in TSL changes the node it is called on. `readOnly()` in `src/gpu/waveSolver.ts` makes a second node on the same buffer.
- The GPU specs load the wave checks separately (`gpu-check.html?part=wave`), so the whole suite takes 11 s.
- Checks: `npm test` 569/569, `npm run test:gpu` 80/80, typecheck clean.

### 2026-12-22: Quantum, wave lab on screen
- `src/modes/quantum/`: `sim/` (scene without a view, tested in Node with the CPU solver), `waveView.ts` (the surface and the walls read ψ and V straight
  from the solver's buffers, no copies), `waveScene.ts` (pointer, tools, panels), `sceneBase.ts` (camera and pointer shared by the three scenes),
  `quantumMode.ts` (scenes; everything else passes through to the open scene), `learn.ts` with seven demos (written by a Sonnet agent).
- New in the mode interface: `tools()` / `tool()` / `setTool()` (the left bar offers tools instead of objects), `sceneOf(preset)` (a Learn page names only
  the preset), `TimeInfo.maxStepsPerFrame` (the clock drops steps beyond it, never single steps).
- Measured at 1440 × 900, double resolution, on the M3: high 384 fps, ultra 233 fps, ultra at ×8 123 fps.
- Checks: `npm test` 614/614, typecheck clean.

### 2026-12-22: Quantum, atoms
- `sim/atomSim.ts` (mixtures of up to four hydrogen states, closed form, runs in both directions; beats with the light they belong to; energy measurement;
  looks drawn from |ψ|²), `atomView.ts`, `atomScene.ts`, `atomContent.ts`; new physics file `src/physics/quantum/atomSampling.ts` (contract extended).
- How the cloud is drawn: an orbital is f(r, θ)·e^(imφ) with a real f, so one RGBA texture over (r, θ) holds four states (`sim/atomTable.ts`). The shader computes
  ψ from it at every point of every line of sight. No 3D grid, so it stays smooth from up close. The cloud is drawn at half resolution, the cut face in full.
- `tests/e2e/quantum-atoms.spec.ts` compares the GPU's picture of the cut face with the closed form: within 3 of 255 in each colour channel.
- Traps: in TSL a branch written as `If(x, () => y.assign(…))` returns a node, which becomes a `return` of the shader; use braces. A render target is cleared with
  the renderer's clear alpha, which is 1.
- Measured at 1440 × 900, double resolution, on the M3 (another browser test running beside it): high 211 fps, ultra 84 fps, inside the cloud 93 and 58 fps.

### 2026-12-22: Quantum, spin
- `sim/spinSim.ts` (one spin ½; static field, turning field always on or in pulses, measurements along any axis, tally, both directions of time), `spinView.ts`,
  `spinScene.ts`, `spinContent.ts`. Field, axis and spin are turned by dragging their tips; near a coordinate axis they snap to it.
- The checks compare the run with Rabi's formula while it applies. The flip challenge is judged once the one allowed pulse is over.
- "Turn with the pink field" shows the frame that turns with B₁: the path becomes a plain circle around the field that is left there.
- `tests/unit/spinSim.test.ts`, `tests/e2e/quantum-spin.spec.ts`.

### 2026-12-22: Quantum, browser tests and Learn pictures
- A Sonnet agent wrote the wave lab's browser tests (`quantum.spec.ts`, `quantum-leaks.spec.ts`, `quantum-shots.spec.ts`, Quantum cases in the guide, layout, saves and
  transition specs) and took the Learn pictures; it found and fixed a loaded wave growing for a second, teal teeth at the foot of high walls and a hyphen as minus.
- Leak and layout tests now go through all three scenes. The cloud of an atom fades out over the last fifth of the radius instead of ending at a rim.
- Checks: `npm test` 652/652, `npm run test:gpu` 80/80, all e2e specs 114 passed, build clean.

### 2026-12-22: Quantum, review by two Sonnet agents (wave lab; atoms and spin), 14 findings, all fixed with tests
- Spin: the step was of second order, which drifted from Rabi's formula by up to 4 % within minutes at 5 mT. Now fourth order (Magnus): at most 6.5e-5 after ten minutes at ×16. Contract and
  physics tests changed first. An honest flip was refused if the drive was set while time ran. With no field an invisible handle sat in the middle. A pulse sent backwards in time did
  nothing. The frequency "in step" went stale: it is a live row of the checks now, and says when there is none.
- Atoms: the button already lit threw away dots, time and measurement. 1s is 0.6 nm across in the picture, not 0.3.
- Wave lab: each challenge could be passed without doing it (edge off for a while; a packet that only visits the square; two packets without a wall). The verdict on the stripes could be that
  of dots already cleared. A link to the packets already running did not start anew. The energy share of long, fast packets was up to 4 points too low. Start fresh kept the detector's resolution.
- Both norm checks: rounding adds up (at most 5.2e-8 per step in 32 bits, 16 ε in 64), so a long healthy run turned red. The limits now grow with the number of steps, from the derived
  bound. The GPU test was tightened to it (it allowed twice as much).
- The legend no longer loses its last lines in any mode: the controls above it give way first (down to 40 % of the column, as before).
- Checks: `npm test` 661/661, all Quantum, guide, layout and saves specs.

### 2026-12-22: Quantum, tried out by a Sonnet agent as a new user; merged into `main`
- All five challenges were solved with the real mouse from what the app says. 15 findings: false or misleading sentences (shapes of orbitals with m ≠ 0, where the scale is shown, the
  frequency after turning the field), how-to steps that failed when read slowly, hints for "Trap it" and the stripes. All corrected.
- Lists in the explanations were running text with hyphens, in all three modes: `renderRichText` makes lists of them now (`tests/unit/tex.test.ts`).
- The wave lab opens turned by 35°, so that one can see through the slits; Learn pictures retaken from there. A mixture of more than two states is written on two lines.
- Checks: `npm test` 664/664, `npm run test:gpu` 80/80, all e2e specs 118 passed, build clean.

### 2026-12-23, milestone 3 closed by the user ("everything looks good"); milestone 4 (Relativity) begins
- fps: around 60 in all modes. The choices in item 5 of "Needs your review" stand.
- Checked before the design: the weak-field metric of the brief (Scene C) makes a planet's orbit precess by 4/3 of the true value (numerically 1.33334 at a = 10⁶ M, e = 0.2;
  Schwarzschild 1.000005; it has β = 0 in the post-Newtonian formula (2 + 2γ − β)/3). So it may be used for light and clocks, not for the precession of orbits.
- Design approved, with one addition by the user: the world should warp around the player at high speed, with a demo in the sim ("Warp run" in the flight scene; `VISION.md`).
- The user allows pushing every finished, fully checked step of this milestone to `main` on GitHub, and up to five Sonnet agents.

### 2026-12-23, physics of Relativity: contract, tests, solvers
- Contract `docs/contracts/milestone4-physics.md`, solvers in `src/physics/relativity/` and `src/physics/core/blackbody.ts`, 138 tests written from the contract by two Sonnet agents who
  did not see the solvers (13 more, for `seenLight`, by the main session with independent equations). All physics tests: 533/533.
- What the tests found: `interval` lost a digit, `addVelocities` refused light, and `advanceBody` did not check the error of the body's own time (0.4 % off for a long smooth thrust). All
  three fixed in the solvers. One test was corrected, not a solver: the colour-matching fit used widths rounded from the constants printed in the paper (item 6 below).
- The black hole per pixel on the GPU (`src/gpu/lightPath.ts`, sky in `src/render/starlight.ts`) takes 4 to 8 ms per frame at 2880 × 1800 on the user's Mac. The sky was the slow part (25 ms
  before): now a star's colour is only computed for the pixels it reaches. No table of paths is needed. (Wrong for Safari, see 2026-12-24.)

### 2026-12-23, Relativity: the flight scene
- `src/modes/relativity/`: `FlightSim` (no view), `FlightView`, `SpacetimePanel` (2D diagram above the scene), `LookControls` (first person). Six courses, two challenges.
- The warp is a shader part of its own, `src/render/warp.ts`: it moves every vertex to where its light comes from; seen and measured, bodies at rest and moving ones.
- `MultiSceneMode` and `SceneBase` are shared by Quantum and Relativity now (`src/modes/multiScene.ts`, `src/modes/sceneBase.ts`).
- Looked at: all courses at several speeds, forwards, backwards and sideways. Still to do: Learn chapter.
- Tests of `FlightSim` (Sonnet agent) found: a crash once |β| rounds to 1 (the engine now stops pushing at γ = 100 and says so), a wrong power in the energy check for thrust across the motion,
  and a way to pass the twin challenge by slowing light down in between. All fixed at the cause.
- GPU cross-checks `tests/gpu/light.spec.ts` and `warp.spec.ts` (Sonnet agent) against float64, method and rounding judged apart. They found three errors of `lightPath`, now fixed:
  too few steps next to the shadow's edge, false pictures of the disk for light with E ≤ 0, and paths from inside the horizon that lost 1/b² (the slope now comes from E and L there).
  Away from the edge every direction is right to less than half a pixel, from r = 0.3 to 60.
- The black hole scene: `HoleEye` (every pixel's light followed back, disk, stars, clocks where their light comes from: `sim/holeSight.ts`) and `HoleMap` (space as a flat or curved map, throw clocks
  and light with the mouse). Seven presets, two challenges. Looked at: all presets, the whole fall to the centre, throwing by mouse; 60 fps in auto at 1440 × 900 @2x.
- The many-masses scene (APPROXIMATION): `MassesSim` (AU, suns, years; light slowed to 250 km/s; Forest–Ruth steps; bodies that touch merge), `MassesSky` (each pixel's light bent by all masses to
  first order, `src/gpu/weakLens.ts`: double images, Einstein rings), `MassesView` (paths, light rays, clock rates in the plane). Six presets, the Einstein ring challenge. The energy limit has a derived term
  for the kink in the pull where two bodies start to overlap (found by trying "beam" with stars at rest: drift 5.8e-5 against a limit of 3e-8). Ultra at 1440 × 900 @2x: 6 to 17 ms per frame.
- Learn chapter "Relativity" (written by a Sonnet agent, read and looked at in the main session): eight pages, each with a flat demo, six with a picture from the scenes.
- `HoleSim`: eye held, falling or in orbit; clocks, thrown bodies, flashes; light forwards in time (`shootLight`, `advanceLight`) and `turningPoints` are new in the contract.
- Tests of the black hole scene (Sonnet, `tests/unit/holeSim.test.ts`, `holeSight.test.ts`; end-to-end in `tests/e2e/relativity.spec.ts`, `relativity-leaks.spec.ts`)
  found real errors, all fixed in the code: the search for the light of a clock could run forever with the eye deep inside; a clock seen near the horizon had a
  wrong rate; NaN could get in through `add`/`change`; both challenges could be passed the wrong way; after a reload the thrown thing was not selected.
  The time of the light is now split into a part that is regular at the horizon and a closed function of r (`Timed` in `photon.ts`), and the search runs in
  1 − e^(−gap/4), in which the approach to the horizon is a straight line: `HoleSight.see` went from about 90 ms to 1 ms per clock for an eye inside.
- Tests of the many-masses scene and the lens shader (Sonnet, `tests/unit/massesSim.test.ts`, `tests/gpu/lens.spec.ts`; float32 against float64 at most 0.12 of the rounding bound). Fixed after them:
  small heavy stars that pass through each other lost up to 11 % of the energy, hidden by a far too generous limit: a step is now divided so that no pair can turn more than 0.05 rad in one part
  (a fixed number for given masses and radii), the limit follows the method's error terms and never exceeds 0.1 %; a merged star keeps its mass when something else is changed and is removed with
  everything it is made of; Undo of a mass leaves the body where it is; the Einstein ring challenge judges only its own two stars, and the blue one no longer falls into the other after half a minute.
- Guide tests for the three scenes (`tests/e2e/guide.spec.ts`); messages stay as long as they take to read and go when another scene takes their place; a missing button in an end-to-end test fails after 15 s.
- Code review (Sonnet), fixed: after Undo in many masses another body could be selected; a link to most presets of many masses opened edge-on, and one to "Fall in" looked past the hole (a setup now names the
  preset it began with, `view.from`, which gives the first view); V in the middle of a drag on the map left the hidden map turning; the clock at home was wrong in the measured view for a flight that is not along
  the course; the panel of a body that has left stayed; Mercury's orbit turns millions of times more slowly than the rosette, not 100 000 times; the ring challenge now needs light at 250 km/s and only its two stars.
  The shortcuts card lists the keys of the open scene and leaves out what they take over (`Mode.shortcuts`).
- New test `relativity-controls.spec.ts`: every slider, switch and choice of the three scenes, read from the panel, changes the picture (36 controls; the mass of the hole only the readings, as the scene says). It found:
  "Brightness shift" of the black hole did almost nothing, because the disk was drawn with luminance^0.2 (now ^0.8 with a soft upper end: the side that comes towards you is clearly brighter); and after Undo of a new
  speed or direction the star or clock was no longer selected, and a clock got a new number.
- Try-out as a new user (Sonnet agent, changed nothing), every finding checked and fixed in the main session. Shared by all modes: numbers under a root in the formulas can be dragged; a slider without steps stops at round
  numbers (r = 3 exactly, with the mouse); Home and End work on a slider instead of leaving the scene; a button's tip names a key only if the scene does not use it; the same message is not stacked, three at most; the panels
  fit in windows down to 1100 × 700. Flight: γ formula with a negative speed and with enough digits near c; the diagram keeps flashes, you and the arrow in view; a speed cut by a slow light comes back with a faster one;
  the twin challenge counts the metres to the gate; near houses are drawn from smaller pieces (2.9 ms per frame, as before); the train comes sooner. Hole: "you" on the curved map too; the photon challenge no longer shows
  its answer; "A clock falls" shows both clocks. Masses: degrees with a power of ten no longer break the formula; the ring counts once the view stands still for 0.7 s; "Merged" belongs to what is there. A line in the
  picture says why it is black (flying away from the light, or only the hole in view). Tests for these in `flightSim`, `massesSim`, `slider`, `layout.spec`, `relativity.spec`.
- Full pass before the merge (2026-12-23): `npm test` 1027/1027, end-to-end 157 passed (7 more only make Learn pictures and are skipped), GPU cross-checks 97/97, build succeeds.
  Three end-to-end tests failed while both halves ran at once (load average 24); the cause was in each test, not in the app: one compared pictures in 'auto' quality after a reload, one closed a tab after a fixed 1.5 s
  instead of waiting until the edit was kept, one expected the second tab not to open the scene just kept by the first. Corrected; the tab test was checked against an app without the protection it is about, and fails there.
  Run the halves of the end-to-end suite one after the other, not at once.

### 2026-12-24, the user's reading of Relativity; black hole and many masses made faster
- The user on ultra: near light speed 60 fps, black hole 20 to 30, many masses about 50; otherwise "looks good".
- Why the times of 2026-12-23 did not show it: they were taken in Chromium. Safari's engine needs up to three times as long for the same shaders on the same Mac. **Measure in WebKit too** (a window with a `WKWebView`
  and WebGPU, frames drawn back to back with two in flight, time per finished frame, with nothing else using the GPU). Milliseconds per frame there, ultra, 1440 × 812 @2x, before → after:
  hole from afar 27.8 → 4.8, close to the disk 29.4 → 4.8, at r = 4 13.4 → 3.7, the fall 24.4 → 6.1; masses: ring 13.4 → 5.8, pair 19.1 → 7.7, five stars 31.2 → 10.8; warp run 2.4 → 2.2.
  Ten stars, the most the scene allows, 95 → 29 (taken while another page was drawing, so both are too high): still more than a 60 Hz frame on ultra.
- Light around the hole: all paths of a picture depend on the eye's distance and one angle, so they are followed once on the CPU in float64 (`src/physics/relativity/lightTable.ts`, 640 paths, only when the distance or the
  drawn bending changes) and each pixel looks its own up (`src/gpu/lightTable.ts`) instead of taking 10 to 60 steps. Table against `traceSight`: at most 1e-5 rad and 1e-5 of the radius on the disk; shader against the same
  lookup in float64: at most 0.14 of the derived rounding bound. Old and new pictures of six places, the fall included, differ in about 0.02 % of the pixels or fewer. `lightPath.ts` and its error model are gone.
- Starry sky (`starlight.ts`): stars sit in cells on the faces of a cube and never reach over the edge of their cell, so a pixel looks into one cell per layer instead of eight. Other stars than before, the same look.
- Many masses: a body is only searched along the bent way of the light where the bending can reach it (`lensBend` gives the reach in w; tested: no light is shifted further); the grid costs nothing while it is off.
- Found on the way and fixed: a star **behind** the eye was also drawn in front of it, mirrored (on `main` since 2026-12-23). Test in `relativity.spec.ts`, seen to fail before.
- Full pass: `npm test` 1043/1043 in 83 files, GPU cross-checks 96/96, end-to-end 158 passed (the 7 that only make Learn pictures were not run), build succeeds.

### 2026-12-24, milestone 4 closed by the user ("fps is good, let's close relativity")
- Read again on ultra in Safari after the black hole and many masses were made faster. The choices in item 7 of "Needs your review" stand.

### 2026-12-24, milestone 5 begins: design and contract
- The user chose: hills on base shapes for the surface, a block that visibly deforms, a spinning top under gravity, walking on the surface, all three scenes in one go.
  Also allowed: pushing finished steps to `main`, up to five Sonnet agents, the leftovers in `docs/plans/open-agent-tasks.md` if there is time.
- Contract written before any code. Main calls: paths and arrows on the surface are moved in space, not in u, v (no trouble at the poles); the top is integrated by splitting, fourth order.

### 2026-12-24, Tensors: physics
- `src/physics/tensors/`: `symmetric` (Jacobi), `stress`, `rigidBody` (splitting with Suzuki's composition), `surface`, `geodesic`; 102 tests written by two Sonnet agents from the contract without
  seeing the solvers, all green. One of them had widened a tolerance: undone, the principal axes are now straightened once at the end instead (8ε).
- Gauss and Bonnet as a cross-check of everything together: on all four shapes with hills an arrow comes back turned by ∬K dA to 1e-8, and ∬K dA over a sculpted sphere is 4π to 13 digits.

### 2026-12-24, Tensors: the three sims without a view
- `src/modes/tensors/sim/`: a block under stress, a body of cubes that is thrown or held, a surface to sculpt with paths, a carried arrow and a walker. Presets, six challenges, saves.
- A Sonnet agent wrote 90 tests and found 13 faults, all fixed: among them the motor and a lighter material could spin a body without limit (the motor now switches itself off at 50 rad/s, and a run
  backwards undoes that), start directions of the ring and planet presets were not quite along the surface, names such as `constructor` passed as a material, a refused cube counted as a change.
- Dragging a hill in the heaviest scene (24 narrow hills, 45 paths of 40 units) takes 40 ms instead of 400.

### 2026-12-24, Tensors: the three scenes on screen
- Stress (block cut open, arrows to drag, Mohr's circles), Inertia (body of cubes, ω and L, sphere with the lines of equal energy, stand and floor when it is held), Curved surface (hills to pull,
  paths, loop with a carried arrow, map in u and v, walking on it). Guide, info in three depths, formulas, legends and checks for each.
- The mesh of the surface is computed from `Surface.jet` on the CPU, not by a second copy of the formulas in a shader as first planned: one source, nothing to cross-check.
- Shared parts taken out of the spin view: `src/render/arrow.ts`, `src/render/dragging.ts`. `FatLines` has an option for lines that lie on a surface.

### 2026-12-24, Tensors: Learn chapter
- Eight pages (`src/modes/tensors/learn/`): an arrow and its numbers, the force on a cut, Mohr's circle, inertia, the wing nut, the top, lengths on a map, an arrow that comes back turned.
  Each has a demo run by the solvers of the scenes, two goals and three questions; `tests/unit/learnTensors.test.ts` checks the demos against formulas worked out on their own.

### 2026-12-24, the flash when landing in a mode (all modes)
- For one frame after flying in, the enlarged preview was drawn instead of the scene (`App.frame` drew the home screen once more). Fixed; `transition.spec.ts` now also looks at that one frame.
- Tensors: a drag is dropped when its object goes away under it (undo, preset, Delete); releasing after that crashed the curved surface.

### 2026-12-24, Tensors: corrections from five Sonnet agents (review of the code, two try-outs, a check of the Learn chapter, browser tests)
- Physics: over the narrowest and steepest ground that the scene allows, paths were off by up to 3·10⁻² and the sums of curvature by up to 3·10⁻², above the limits shown. Steps get shorter near narrow hills
  (`Surface.parts`, `stride`), sums are divided where needed (`adaptiveCells`). Now below 10⁻⁶ and 10⁻⁸, pinned by tests.
- Curved surface: the clock runs from 0 until nothing moves any more (it counted on for ever, so that running backwards showed nothing for a long time, and below 0 new paths did not start). The camera stays above a ground
  with an edge. Presets and challenges start with the view from the front. Arrows are seen faintly through a hill. The ring shows paths that are gathered outside and driven apart inside. [C] instead of [O] for the loop.
- Stress: steps of the cells follow the strength of the material, up to its limit; rounding noise is written as 0; pull and push have a colour each in the legend. Inertia: joints of the cubes drawn in the material (gaps thinner
  than a pixel broke into dots), smooth way of a fast axis, a stronger poke, a note when the motor has switched itself off.
- All modes: each scene has its own progress in the guide (it kept the steps of the scene before), messages of a scene go with it, Esc closes the shortcuts first, hints of the tools lie above other panels.
- Learn: six statements that were wrong or true only with a condition (Mohr's circle holds in one plane; chalk breaks under pull, steel slips under shear; Mercator's map), and many smaller ones in wording.
- Browser tests: `tensors*.spec.ts` (51 tests with a real mouse), Tensors in the guide, layout, saves and transition specs.
- Vectors: the lead "the Gauss flux misses a ball just outside a large surface" was checked and is no fault (worst of 3000 places 10⁻¹³); a test pins it.

### 2026-12-24, leftovers in Vectors (allowed by the user for after Tensors)
- ∇·E and ∇×B on the slice: where the plane cuts a charge or a wire, the cut is outlined and drawn on top of the source, with ρ/ε₀ or μ₀·J·ŷ next to it; the legend says that it is exactly 0 everywhere else, or
  that nothing is cut at this height. A level wire says that its current runs along the slice. The probe reads the value at the pointer itself (∇·E and ∇×B from Gauss's and Ampère's laws: exactly 0 in empty space, no rounding noise) and no longer at the nearest of 192 × 192
  points. Charges do not shine while ∇·E is shown, or their glow would hide it.
- The review of `vectorsMode.ts`, `vectorsView.ts`, `presets.ts` and `content.ts`, cut off before, is finished (Sonnet agent; each finding checked in the code, tests written first). Fixed: a moved Gauss surface or loop
  was still drawn at its old place, and a turned loop in its old plane; a level wire had no field lines in work-plane mode; the speed handle of a particle turned round close to it; a selected Gauss surface did not light
  up, or stayed lit; Undo or Delete in the middle of a drag went on with the drag; holding X flipped the sign again and again; a wire without a current or a charge of 0 hid the lines of a uniform field; four wrong statements in
  the explanation. Tests: `tests/e2e/vectors-objects.spec.ts`, `tests/unit/fieldCompute.test.ts`.
- Legends: the words next to a coloured dot are in the normal text colour in every mode (a dark colour made them unreadable), and dark dots have a rim.
- Test pass on `be580e7`, Tensors and these leftovers together: physics and unit 1308/1308, GPU and browser 327 passed, 0 failed (8 run only on request), build and typecheck clean, no console errors, no GPU leak in any
  mode. All pictures of Tensors and Vectors looked at.
- The middle tick of a signed logarithmic legend is right: all such scales in the program go from −x to +x.

### 2026-12-26, milestone 5 closed by the user ("tensor 60fps, all modes, ultra, looks good")
- "All modes" is taken to mean the three scenes of Tensors. The choices in item 8 of "Needs your review" stand.

### 2026-12-26, leftovers in Vectors ("Clean up vector leftovers")
- **Gauss's and Ampère's law where a surface or loop cuts a charge or wire** (listed as "field-line cut detection" by mistake). Both sides of the check looked for a cut at fixed sample points and did not know where
  the field has its kink, so each could step over a thin cut in its own way: up to 1·10⁻⁴ apart, while the warning comes at 10⁻⁶; on pulled-out shapes 7 to 44 of 100 such places gave a false warning. Now the places
  where the surface or loop enters a ball or wire are found first: (distance from its centre or axis)² − a² is as smooth as the surface itself (`src/physics/core/roots.ts`, which also finds two changes of sign closer
  together than its steps), and every integral is divided there (`integratePieces`).
- **The first review found a fault of the same kind, and its cause led to three more**: a small second cut right behind the end of a wide one was still missed; a hole that opens inside a wide cut; a wire whose rim runs
  close to the loop's centre (off by up to 6.8·10⁻⁶, above the warning); and the quadrature's own estimate |K15 − G7|, which is zero wherever a kink lies in the wrong place of a panel, so that the panel was taken for
  finished. There are two estimates now that are not small at the same places, and the integral over the rings is divided exactly where the number of kinks on a ring changes.
- **The second review found two scenes on which the new solver never came to an end** (not committed at any time): a strong uniform field through a large surface without a charge, where the quadrature went after its own
  rounding, and a ball that is the same sphere as the surface. The quadrature now stops at 50ε·∫|f|, the flux is asked for at no less than 1·10⁻¹³ of what can go in and out, the same sphere is recognised, and the number of
  divisions has a limit. A search through scenes made of slider values, equal and touching spheres included, found no other: 2032 surfaces and 82 691 loops, at most 1 million points; the old solver went over 2 million 63 times.
- **Two dents next to each other could push a surface or loop through its own centre** (older than this work, found by the same search). It then has no inside, and the check gave a warning of up to 15 %. `limitBump`
  (`sim/model.ts`) stops a dent when about a tenth of the radius is left around it: right next to a dent of −0.6 a second one goes to −0.4, from 0.7 rad on to −0.6 as before. Older scenes with deeper dents load as they were.
- A thin wire on a large loop (0.05 cm on 25 cm) lost five digits in the enclosed current; a cross product instead of a difference keeps them (error 10⁻¹⁴ instead of 5·10⁻¹¹).
- Checked with the final code at new random places: at 2198 cut balls the two sides differ by at most 5.4·10⁻¹⁰, at 1475 where a second cut or a hole has only just begun by 2.7·10⁻⁹, at 78 504 wires by 8.3·10⁻¹¹, on 187 000
  shapes pushed and pulled at random by 1.5·10⁻⁹; of 4871 balls cut by a millionth to a ten-thousandth of their radius none is missed. What can still escape is a second cut narrower than 0.05 rad right behind the end of a wide
  one, about 1·10⁻⁷ of the ball. With one of four balls cut the flux takes 22 ms instead of 47 and the charge inside 11 instead of 145, with none cut 6.4 instead of 5.1; the slowest of 220 random places 0.1 s instead of 1.0.
- **Frame times of the heavier scenes** (WebKit on the user's Mac, ultra, 1440 × 812 @2x, every frame worth 1/60 s): presets 1.8 to 5.2 ms (gun beam 5.2, trap 2.0). The fullest scene, 16 charges, 8 wires, 4 guns and every
  overlay: 6.7 ms, at ×16 15 ms.
- **Every array in Safari was on a slow path**, found while measuring single particles: ten electrons took 15.3 ms per frame, twenty 29.5. three.js gives its shader nodes getters named 0 … 31 on a prototype, and from
  then on WebKit treats all arrays of the page with care (`map` 7 times slower, `splice` at the front 36 times). `vite.config.ts` takes these getters out of three.js; the shaders of sprites, batched meshes, billboards,
  metal and glass come out the same, character by character. Ten electrons now take 3.3 ms, twenty 5.5; the other modes had short arrays only and are as fast as before. In a shader write `matrix.element(0)`, not `matrix[0]`.
  With any three.js other than 0.187 the build stops and says where to look, because another version may use the getters in other places (tried with 0.188, which has them too).
- The review minors: a drag in a region that its host has turned follows the pointer; a ray meets a region where it is now, not where it was drawn last; `Region` is read-only through and through; the slice is told its size;
  no made-up quality at the start; a save in the middle of a challenge has a round-trip test (seen to fail without its palette and without its challenge).
- Files edited by hand: an id that is missing or taken twice is replaced; a direction of any length counts by where it points; an object with damaged numbers is left out, and so is one with sizes far from all that the app
  can make (below 0.001 or above 1000 cm). Before, such an object could break off the loading halfway, stop the field lines or keep the integrals busy for minutes.

### 2026-12-26, a reload could lose the last seconds of a running scene (found by the browser tests)
- A page that closes writes the latest reading during `beforeunload`. The write began in time but waited for an event in the page before the browser kept it, and was dropped if the page was gone by then (5 to 30 ms). The
  scene came back as at the last regular write, up to ten seconds older. Quantum has the largest state: 10 of 68 reloads in Chromium, 2 of 56 in Safari's engine. There since the saves came in (milestone 3).
- `commit()` ends the write without the page (`src/app/sceneStore.ts`): none lost in 68 and 56 reloads. A new test in `saves.spec.ts` holds the page still after the write while a worker looks; without the fix it fails every time.
- Test pass on the final code, everything of this day together: physics and unit 1382/1382, GPU and browser 329 passed, 0 failed (8 run only on request), types and build clean.

### 2026-12-26, "it crashes on the fall in preset" (the user, in Safari)
- The page hung, and it could in any browser. `traceSight` had no exit for light from inside the horizon that leads inwards again, and followed it into the centre with ever shorter steps. That happens to all light with next to
  no energy: it leaves the horizon and is back within one step of the path. With the coarse steps of `dark()` (the note "Every path of light you look along leads into the hole", five times a second, since `47b819b` of
  2026-12-24) it was all light with E below 0.005 to 0.02, and each of its five directions passes E = 0 once in a fall. In Safari's engine three of four runs hung.
- Such light now belongs to the hole at once, and no path takes more than 20 000 steps (the longest of 6.9 million random ones: 4143). 18 falls in Safari's engine ran through.
- Why no test had seen it: the one from inside the horizon left out |E| < 0.02, and the browser test goes through the fall in six leaps. The new one goes from E = 10⁻¹⁴ to 1 at three tolerances and compares with the exact
  criterion b < 3√3.
- Searched for more of the kind: all 74 presets of the eleven scenes in Safari's engine under a watchdog, at ×1, with random mouse and keys, at ×16; about 256 000 random bodies, thrusts and rays in the other loops of Relativity. Nothing
  else hangs.
- Test pass: physics and unit 1384/1384, GPU and browser 329 passed, 0 failed (8 run only on request), types and build clean.
- Corrected later the same day: this entry first said 24 falls, "three of three second falls" and 290 000. The numbers above are the ones that were measured.

### 2026-12-26, milestone 6 (Strings) begins
- The user approved the plan, with three decisions: a string can be knocked; cutting it comes later, but the basis allows for it and for anything else that acts on a string; the intro is a zoom.
  Their wish for the look of the game, cool and spacey, is in `VISION.md`.
- Written: design and physics contract. A string is two curves of unit vectors (directions of movement) on a sphere, made of great-circle arcs: exact at any time, and it can hold corners, drift, knocks and later cuts.

### 2026-12-26, physics of the moving string
- `src/physics/strings/`: `wave.ts` (a curve of directions; seen from a moving frame, balanced so that the string closes), `strand.ts` (the string, its cusps, momentum, the nearest spot), `knock.ts` (a blow). 72 tests, written first.
  Compared with the closed formula of two circles, the rotating rod (J = α′E²), the ring, the square, the same string seen by a moving observer, and cusps counted in a second way.
- The tests were tested too, with 66 versions of the code that were made wrong on purpose: 64 are caught, the other two only cost speed. This showed four real mistakes that the first tests had let through: a blow right next to a cusp
  could end in an error, and so could one that brings a piece to rest; a closed string of exactly three arcs lost its cusps; the limit for the number of arcs counted only half of an open string.
- One accuracy in the contract was changed, not to pass a test but for speed: between the ends of its arcs a direction after a blow or in another frame may be off by 1e-3 (0.06°) instead of 1e-4. With 1e-4 every string had three times
  as many arcs, and the search for cusps grows with their square. Closure, energy and momentum are not touched by it: they stay exact to rounding.
- After many blows a wave had thousands of arcs, and the search for cusps took 0.13 s. Now a wave with more than 900 arcs is drawn a little more coarsely (`fitted`), so a smooth string takes a hundred blows and more, and the search stays
  under about 15 ms. A string made again from its arcs is the same to the last bit, which saves need. Straight pieces stay exactly straight after a blow; before, rounding could turn them by 3e-7, and one test had only passed by luck. Now 81 tests.

### 2026-12-26, the moving string without a picture
- `src/modes/strings/sim/`: `film.ts` (which strings there are at which step; an event ends one and begins others, and time runs back through it), `motionModel.ts` (curves from sliders or drawn by hand, eight presets, two challenges),
  `motionSim.ts` (setup, clock, knocks, checks, questions of a host, saves). 45 tests in `tests/unit/`.
- **The search for the nearest spot missed places** up to 6.5 mm away on the square: where a string has corners, a stretch of it can lie on one single spot, and the search for a dip stopped at such a stretch. Now every smooth piece of the
  string is looked at by itself, and a piece is left out only if it cannot hold the nearest spot (|X′| ≤ 1 gives a hard bound). Below 1 ms for every preset. `core/roots.ts`, which Vectors uses, is as it was before, `bottom` is exported.
- After a knock the string is in the same place to rounding at the ends of its arcs, and to a few hundredths of a millimetre between them; the contract said "to rounding" everywhere.
- The tests were tested with 60 mistakes made on purpose. The first tests let 17 of them through: 16 gaps in the tests, all closed now, and one condition that could never matter, which is gone.

### 2026-12-26, the moving string on screen (ready for the look test)
- `src/modes/strings/`: the scene "Moving string" in the look the user asked for. A star sky with dust (`src/render/sky.ts`, from Relativity's sky, with finer stars), the string as a glowing thread coloured by its speed, its trail as a
  thin veil with the lines of both waves on it, a ball of glass with the two curves, a star where a cusp flashes. With time pointing up the trail becomes a tube with a time axis, and past cusps stay on it as stars.
- With the mouse: drag on the string to knock it (time stands still while you aim, the stretch that will be hit glows), draw either wave on the ball. Undo, links, saves and reloads as in the other modes.
- **"No experiment has confirmed it so far" has to be readable all the time** (brief). As a label of the scene it was covered by panels in narrow windows. It is part of the `Mode` interface now (`note`): one sentence that the shared
  interface puts below the playback bar, also while the panels are hidden.
- **The camera jolted by 4 cm at a knock.** The centre of energy really jumps there, because the energy comes in at one spot. The camera, which flies along with it, now follows a jump softly.
- A thick bright line of the usual kind shows its joints and looks like a ribbon. `FatLines` has a glow now: it fades to the sides, and where two pieces overlap the brighter one counts instead of the sum.
- A spin that is only rounding was shown as 4.5·10⁻⁵⁶ J·s; it says 0 now, like the momentum before.
- Learn: three pages with experiments (tension against a rubber band, two waves, tips in a flat world) and eight questions. Pages for the other two scenes come with them.
- Frame times on ultra (Safari's engine, 1440 × 812 @2x): 2.6 to 2.7 ms in all eight presets, 3.3 with time up, 5.6 after 100 knocks, the most there can be. Loading such a save takes 0.8 s, one with five knocks 0.07 s.
- The portal on the main menu shows the same string in the same light instead of the thin line from milestone 1 (home screen 2.5 ms per frame). The guide ticks "Wait for the star" when a cusp is really there; before, it did so after 1.2 s.
- Tests: 11 browser tests of its own, a leak test (nothing left over after 11 rounds) and screenshots, plus Strings in the shared ones (layout, guide, flight in, reload). `npm test` 1521, `npm run test:gpu` 96, `npm run test:e2e` 251 passed (8.4 min),
  9 skipped, which only take the Learn pictures. After that run came the portal, the guide's tick and Escape while drawing; the four specs they touch ran again, 35 passed.

### 2026-12-26, look test passed ("it looks good, fps is good on ultra settings")
- The look of the moving string stands, and with it the look for the game. The five commits up to `f05d372` are on GitHub.

### 2026-12-26, physics of the other two scenes
- `src/physics/strings/`: `spectrum` (masses in any number of dimensions, number of states of a level, also sorted by spin), `swing` (the classical motion that belongs to a state), `circle` (a wound string: masses, partner at 1/R, the
  complete list of masses up to a limit), `quintic` (the slice of the Calabi–Yau space). 39 tests, written first.
- The picture of a state is more than decoration: its waves carry exactly the level and the spin of the state, for any mixture of vibrations, and for one overtone it is the exact relativistic rod or ring. It stays an illustration, because a
  quantum state has no such definite shape.
- The tests were tested with 54 mistakes made on purpose. Two got through at first (both gaps in the tests, closed); one is left that changes nothing.

### 2026-12-26, vibrations as particles, on screen
- Scene "Vibrations": you add quanta one by one on a pad (overtone 1 to 4, turning one way, the other way, or swinging in a hidden direction, on the wave to the left and the one to the right). The string takes the shape that belongs to the state, with
  its past below it as a column of light, and a star moves on a ladder of masses: a rung for every level with its number of states, a dot for every spin. A press on a dot builds a state that belongs there.
- `[U]` changes the height from time to the hidden direction, `[O]` opens or closes the string, `[X]` takes all vibrations away. Colour says how far out the string is in the hidden direction; the pointer reads the number.
- A slider for the dimensions (4 to 30): away from 26 the lowest vibration has a mass, but only as many directions as something without mass. The rung turns red and the name says "Does not fit".
- Challenge: build the graviton, starting from an open string in 10 dimensions. The ladder does not build it for you there.
- The veil and the glowing thread of the moving string draw this string too: the veil now takes any string that is two waves with a table (`Woven`). New in the shared interface: a table of counters (`src/ui/counters.ts`); the flat view beside a scene
  moved from Tensors to `src/ui/flatPanel.ts`.
- **The names of the live checks were written only once**, so "Levels left and right" stayed when the string was opened and had only one. They follow the state now, in every mode.
- 23 unit tests of the simulation (62 mistakes made on purpose, 61 noticed, the last one changes nothing), 9 browser tests of its own, plus layout, guide and screenshots. Frame times on ultra (Safari's engine, 1440 × 812 @2x): 2.2 to 2.9 ms.

### 2026-12-27, the hidden circle, on screen
- Scene "Hidden circle": a direction of space rolled up, next to its partner with the radius α′/R. Two tubes of glass, both to the same scale, a string on each, and between them the ladder of all masses there are with this circle. Both strings always
  float at the same height, which is their mass, while momentum round the circle (green) and winding (purple) change places. In each tube stands a column of light with the parts of the mass.
- Drag a tube wider or narrower, press a rung to take a state with its mass (again for the next one), `[T]` changes sides. In the flat view: every mass at every radius, a picture that is its own mirror image. It stays at R = √α′ when you come near.
- A change of a slider never makes the string jump: it goes on from where it is, and time runs back exactly.
- Two challenges: the radius at which the circle is its own partner, and a string that is wound, vibrates and still has no mass (it exists only at that radius).
- 21 unit tests of the simulation, written first (77 mistakes made on purpose, 76 noticed, the last one changes nothing: that mass is never negative), 10 browser tests of its own, plus layout, guide, screenshots and a leak test for each scene of Strings.
  Frame times on ultra (Safari's engine, 1440 × 812 @2x): 2.9 to 3.0 ms.

### 2026-12-27, the hidden shape, on screen
- Scene "Hidden shape": the slice z₁⁵ + z₂⁵ = 1 of the quintic Calabi–Yau space as a polished body before the stars. It lies in four dimensions, so one sees its shadow; time, a dial and a slider turn it through the fourth direction. The colour says how
  far a point is out in the direction that the shadow leaves out. It is a scene of its own, not a second view of the hidden circle as planned: the two have nothing on screen in common.
- 1 to 25 pieces, with holes and open ends counted from the pieces and the edges where they meet (25 pieces: 6 holes, 5 ends). The pointer reads the point under it, and a flat view shows where it comes from in both complex planes.
- `[E]` puts a small copy at every point of a lattice of ordinary space: what "hidden dimensions" means.
- The body is made on the GPU from a fixed net of points; the light uses the exact directions along the surface at every pixel. New physics for it, tests first: `leftOut`, `quinticTangents`, `quinticNet`, `quinticTopology`.
- Only setting the angle sets it. At first every change wrote the angle just shown into the setup, and Undo made the shape jump.
- This scene has no challenge (the five of the plan are in the other scenes): the shared interface leaves out the tab "Challenges" then, and the guide does not send you there. With four scenes the top bar was too long for a window 1100 pixels wide:
  below 1180 pixels only the ring of the name FIELDWORK is left.
- 10 new tests of the physics and 15 of the simulation (62 mistakes made on purpose, 61 noticed, the last one changes nothing), 9 browser tests, one of which compares colours in the picture with the formula (38 mistakes in picture and scene, 36 noticed, two
  change nothing visible). Memory is the same after 1 and 11 rounds. Frame times on ultra (Safari's engine, 1440 × 812 @2x): 2.6 to 3.4 ms.

### 2026-12-27, the veil on the GPU against the string itself
- `tests/gpu/veil.spec.ts`: 2700 points of the veil in each of nine pictures (all presets, knocked strings, more strings than fit, after a million periods, with time pointing up and on the way there, a vibrating string) are computed by the shader and
  compared with the string in float64. All lie within the bound for rounding (at most 0.68 of it, 0.02 mm on 20 m). A picture checks that each string is shown exactly as long as it was there. 36 mistakes made on purpose, all noticed.
- `Weave` in `worldsheet.ts` holds the points, so picture and check use the same formulas. The harness page has a part for it (`gpu-check.html?part=veil`).

### 2026-12-27, the intro of Strings
- On the first visit a film of 36 seconds plays: a diamond of 1 cm, the atoms in it, one atom, its nucleus, a proton with its quarks, the smallest distance any experiment has seen (10⁻¹⁹ m), 16 powers of ten in the dark, a string of 10⁻³⁵ m, and
  the sentence that no experiment has confirmed it. Beside the picture stands a scale of all sizes, in it rings that are 1, 2, 5, 10 … across. Badge ILLUSTRATION: the sizes are real, the looks are made up.
- `[Esc]` skips it, `[Space]` holds it, the button "Intro" beside the permanent note plays it again. It does not play for someone who comes by a link or from Learn, and it comes again if one leaves in the middle. The scene waits behind it, its clock too.
  Where the system asks for less motion it is a row of pictures that stand still.
- For the shared interface: any mode can have such a film (`Mode.intro`). For the game: a cut stone (`src/render/gem.ts`, light followed through it by the real laws), balls that stay round however near one comes (`balls.ts`).
- **The stone was far too slow at first**: 23 to 78 ms per frame in Safari's engine, 461 ms for a single one when it fills the picture, because every pixel tested all 73 planes for each of five turns and three colours. The stone looks the same
  in each of its 16 sectors, so 7 planes are enough, and Newton's method from outside finds the exact way out in at most 5 steps. While it fills the picture, fewer turns are followed.
  The whole film takes 1.5 to 5.5 ms per frame now (ultra, 1440 × 812 @2x), the longest single one 17 ms.
- Found by the tests: whoever left in the middle had no panels in the next mode; a link opened while the film played was loaded behind it.
- The star of a cusp (also in the moving string) ended in a step one could see, because its picture had 8 bits. It has 16 now.
- 19 unit tests (script, stone, convex bodies; 60 mistakes made on purpose, all noticed after three gaps were closed), 9 browser tests; one measures nucleus and string in the picture against the scale. `npm test` 1649, and the browser tests of all that
  was touched, 112.

### 2026-12-27, the rest of the Learn chapter
- Four more pages, so seven: "One string, many particles" (add quanta, find every particle on a rung), "Why 26 dimensions?" (what is left of 1 + 2 + 3 + … once the overtones are faded out, and the number of dimensions in which one vibration has no mass),
  "Rolled-up directions" (waves and turns on a circle; the same two costs on a wide and on a narrow one), "The hidden shape" (shadows of a cube, then of a cube with four dimensions). With questions, and pictures of the scenes.
- Tests first, then checked with 47 mistakes made on purpose: eight got through at first; five were gaps in the tests, three conditions that were not needed (removed).
- The preset "Clover" is called "Propeller" now: its string is a triangle with three sharp points that turns.

### 2026-12-27, every preset in Safari's engine, as a command
- `npm run test:safari` plays all 103 presets, the film of Strings and the main menu in Safari's engine: at normal speed, with wild mouse and keys, and 16 times as fast, in about 75 seconds. It is how the hang of "Fall in" would have been found; Chromium
  did not show it. Each mode runs in two windows of its own with a watchdog; a page that is silent for four seconds is reported with the preset and a sample of what it was doing.
- With `FW_WINDOWS=1` it gives the times per frame on ultra. Checked with pages that hang, throw errors, stop drawing or do not load: all noticed. Three rounds with different mouse and keys: nothing hangs.

### 2026-12-27, review of milestone 6
- Read the texts, scenes, views, the intro and the shared changes; the physics solvers only in part, they had been tested hard already.
- Fixed: the hidden shape said [Space] makes it turn, but it turns by itself and [Space] stops it. One note gave another length of a string than the other texts, without saying it is a guess. The intro said all sizes are real, also that of
  the string. The hidden shape took sine and cosine on the GPU outside ±π, where they are not specified; they are computed on the CPU now.
- `npm test` 1661, type check clean, the specs of the hidden shape, the intro and the vibrations (27) passed. 1500 random changes and knocks on the moving string stayed inside the limits of its checks.
- Its open points, fixed afterwards (tests first for the two that change what the program does): a link to the very scene that was left there started the film; ⌘S and ⌘O during the film opened the browser's own dialogs; "the nearest star" in the film would
  be the Sun, so it says "stars"; Learn claimed too much about other theories; the main menu looked for the cusps of its string in every frame; the closed formula of a string, which only tests use, moved from `src/` to `tests/physics/strings/`.
- After these fixes: `npm test` 1661, GPU checks 100, the specs of the film and the addresses 13, all passed. The whole browser suite: 305 passed, 12 skipped, none failed (10.6m).

### 2026-12-27, second part of the review (solvers, veil, Safari command, styles, tests)
- Each point was checked with numbers first; those not named here are still under "Exact next step".
- `cusps` skipped every pair of neighbouring arcs of an open string, but only neighbours that are joined cannot cross. With corners between them they can: 17 of 47 cusps had been found in 398 random strings, now all.
- A damaged save whose numbers make no string (a knock at step 1e13, an infinite blow) is refused like any other damaged one, instead of ending in an error.
- Gaps between arcs up to 0.065 count as joined now (0.04 before): the passes of `fitted` add up to 0.063 at worst. What really widens gaps is a blow that takes nearly all energy out of a piece (from 0.001 to 0.07 in one blow); beyond the limit it counts as
  a corner, and a cusp that falls right into it is missed. That is written in the contract now. A string with so many blows has hundreds of cusps.
- The veil of a vibrating string ended at half a period with a hard edge, although its slider goes to 1.5 T₁. With time pointing up it is drawn over its whole length now and fades out at its end; seen in space it keeps to half a period, or it would lie on itself.
  A long past hangs down further, so the string stays in the picture (it used to leave it at the top). The note at the bottom has a dark backing, because labels can lie behind it. Longest veil, ultra, Safari's engine: 3.9 ms per frame.
- `npm run test:safari` said "no errors" but heard only those that end a script. It reports now what three.js and the graphics write to the console, and a worker that does not start; it fails when a mode of the program is not played or nothing is there to
  play, and it takes its server with it when it is stopped from outside. Tried with a wrong buffer, a shader with a mistake, two broken workers, a registry it cannot read and three signals. With all that: 105 played, nothing hangs, no errors.

### 2026-12-27, a freeze when one spot is hit again and again (found while the tests of `knock` got their tolerances)
- Whoever stopped the clock and hit the same spot some 15 to 60 times could freeze the page: 28 of 177 random films of such blows never came to an end. Every blow makes X′ = ½·(l − r) there shorter by 1/ε. After a dozen it is 1e-11 of its length, and the difference
  of two values that are nearly the same is only their rounding, another one at every point. The solver looked for a direction that settles and halved every piece 24 times.
- Fixed at the root: l − r is put together from what the two arcs differ in (`apart`), so it has no noise from point to point. Below 1e-11 there is no direction left, and all of the blow counts. On top of that a blow may be cut into 20,000 pieces at most (about 0.3 s);
  a blow that needs more is refused with a message (1 of 16,000 in 240 random films). None ran away any more, nor did any of 28,900 blows with up to 1e20 times the usual strength.
- Found with the exact answer for a ring: after some blows on one spot up to 24 % of the momentum went in wrongly (the books agreed with each other, but the wrong part of the blow counted), because both waves were thinned on their own. They are thinned in step now (`inStep`): right to 1 %
  down to |X′| = 1e-8. Also: a cusp exactly half way between two joins made needlessly short arcs.
- `knock.test.ts`: every tolerance is derived from the rounding of the sums now (`sumError`, `bookError`), and the check that could not fail is one of the energy. New tests for all of the above, each seen to fail with the old solver. `npm test`: 1670 passed.

### 2026-12-27, the checks that could not fail (last points of the review)
- Every tolerance in the tests of the four Strings scenes is derived from the rounding of its sums and angles now; none is wider than before, many are 10 to 1000 times tighter. Where both sides do the same arithmetic the tests ask for equality.
- Changing sides on the hidden circle is compared with a twin that did not change sides, also after it has moved on. The veil on the GPU: every point has to have the node of the grid that belongs to it, not just any (a grid in which every second cell repeats its neighbour
  passed before). Time up: the test really drags at the string, where it is drawn and where it is in space, and there is no knock. Each was seen to fail with a fault put into the program.

### 2026-12-27, a dark speck in the older modes (found by the whole browser suite)
- The dark backing of the sentence below the playback bar (`5e0bd1c`) was drawn in modes without a sentence too: an empty box of 16 × 2 px at the bottom. The layout check of eleven scenes noticed it. The line is hidden now when nothing is in it.
  Only the specs of Strings had been run after that change of the styles; `CLAUDE.md` says now which one belongs to it.
- The check of the energy in the test with a hundred blows: with every blow a millionth too strong, or its bell a thousandth too narrow, it is the only one in that test that fails.

### 2026-12-27, all runs on the final code of milestone 6 (`6d8d0fb`)
- `npm test` 1670 passed. GPU checks 100 passed. Whole browser suite: 306 passed, 12 skipped (the pictures for Learn, taken only on request), none failed (10.6 min). `npm run test:safari`: 105 played, none hangs, no errors (64 s). Type check and build clean.
- Hammering in the running app: 40 blows with the mouse on one spot while the clock stands. All arrive, the longest gap between two pictures is 26 ms, every drift stays inside its limit.
- All pictures of the four scenes looked at once more. Only a narrow window has a flaw, see "Known bugs".
