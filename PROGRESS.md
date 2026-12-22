# Progress

Read this first if you are new to the project (human or AI). It tells you what exists, what is
missing, and exactly what to do next. Then read `PROMPT.md` (the full brief) and `CLAUDE.md` (rules).

## What this project is
FIELDWORK is a browser-based, interactive physics and math sandbox with six modes: Vectors,
Matrices, Tensors, Relativity, Quantum, Strings. Stack: strict TypeScript, Vite, Three.js (WebGPU,
shaders in TSL), KaTeX, Vitest (physics/unit tests), Playwright (GPU and end-to-end tests). No UI framework.
The brief splits the work into milestones 1–7; each milestone must be fully finished (no stubs),
tested, screenshotted and reviewed by the user before the next one starts.

Repo: https://github.com/peter27e/fieldwork (public). Local path used so far:
`/Users/peterpeer/Desktop/complex_sim`.

## Getting started
- Requirements: Node 26+ (used: 26.11.1), npm; macOS or Linux. Dev machine: Apple M3.
- `npm ci`, then `npx playwright install chromium` (once, for the browser tests).
- Commands (also in `CLAUDE.md`): `npm run dev` (http://localhost:5173), `npm test`,
  `npm run typecheck`, `npm run build`, `npm run test:gpu`, `npm run test:e2e`, `npm run shots`.
- Git: commits use the GitHub no-reply address `342713030+peter27e@users.noreply.github.com`
  (set in the repo's local git config). Never commit a private email; the repo is public.
  End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` when an AI wrote them.

## Current milestone
**Milestone 3 (Quantum), step 1 (saves) is built and waits for the user's try-out**; design and order of steps in
`docs/plans/2026-12-22-quantum-design.md`. Next step after the user's go: the wave lab. **Milestone 2 (Matrices) is done**: closed by the user on 2026-12-22, together with the decision to switch
to WebGPU. **The WebGPU port is done for the Mac** and merged into `main` on 2026-12-22 (plan `docs/plans/2026-12-18-webgpu-switch.md`, log of
2026-12-22 below); the user benchmarks Linux later with the trial page on `wip/webgpu-trial`.
Milestone 1 (Foundation + Vectors) is done: you tried it, reported the fps, confirmed the formula-panel fix and
gave the go-ahead. Its record follows.

Milestone 1: Foundation + Vectors. **Done** (point 6 below).
As of 2026-12-18 on `main` (8d1e68d, vision alignment and the formula-panel fix merged): typecheck
clean, `npm test` 314/314, `npm run test:gpu` 68/68, `npm run test:e2e` 18/18, build succeeds.
Points 1–5 are met; point 6: fps reported (below), first feedback (formula panel jitter) fixed;
more feedback welcome.

### Game readiness (milestone 1, Vectors), as of 2026-12-18
- Reuse as is: `VectorsSim` runs headless in a `Region` (centre, half-size, `worldPerUnit`) and answers
  `fieldAt` / `fieldAtWorld` / `forceOn` at any point, steps particles, judges challenges and saves
  and loads (format `v: 1`). `VectorsView` is one `THREE.Group` placed by the region; picking takes
  a ray and a camera, not pixels. Quality comes in as `VectorsDetail`.
- Holds up close (`shots/26-up-close.png`, camera 0.84 cm from the +2 nC charge): field lines and
  labels stay sharp; the probe still lands on the charge (hit point 0.25 cm from its centre, its radius).
- Hard in first person: up close the charge's halo sprite becomes a flat white disc over a quarter
  of the screen (no sense of a ball); equipotential surfaces show flat facets (marching cubes at
  72³ over 24 cm, cells of 0.33 cm); the slice heat map shows square texels (192 px over 24 cm,
  0.125 cm each). Editing assumes an orbit camera (placing on the work plane). One region per sim;
  several regions at once are untested. Recorded only, not fixed (plan item 6).
- GPU glue (beam, tracer updates after a sim change): resolved 2026-12-20, `view.sync(sim)` /
  `view.advance(...)` do it; the slice overlay is still driven by the mode. Still in the mode: the
  zero-flux and Ampère challenges judge only after a host runs `computeField` and passes the result
  to `sim.setIntegrals` (the mode does this through its worker).
- Frame time (user's reading, 2026-12-18, `main`, default scene untouched, on the user's Mac):
  auto 60 fps, high 55–60, ultra 50–60. Auto holds 60 (it is capped by the display, so the headroom
  is unknown); high and ultra take a full 60 Hz frame or more (up to 18–20 ms) for one sandbox on
  its own. For the game, one Vectors region must fit in a share of the frame next to everything
  else: that budget is the open question, not reached yet.

### Game readiness (milestone 2, Matrices), as of 2026-12-21
- Reuse as is: `MatricesSim` runs headless in a `Region` (same `Region` as Vectors, `worldPerUnit` 3) and answers
  `mapAt` / `velocityAt` / `velocityAtWorld`, `analysis()` (det, measured volume, eigen, SVD, flow kind, residuals,
  commutator), `flowMap` and `volume()` (Liouville), `mapStage` (the SVD or the chain played part-way), `dragColumn`,
  judges five challenges and saves and loads (`v: 1`). `MatricesView` is one `THREE.Group` placed by the region
  (`render/regionRoot.ts`, shared with Vectors); `view.sync(sim, display)` does all of it, no GPU glue in the mode.
  Picking takes a ray (`pick.ts`), not pixels. Quality comes in as `MatricesDetail` (fraction of flow particles drawn).
- The view uses built-in three.js materials only, no new GLSL; the deformation is the matrix of one group. That is
  what keeps the WebGPU decision open.
- Mirrored space: with det A < 0 three.js swaps front and back faces for the mirrored group. Thick lines are screen
  quads, so they vanished (found by looking at screenshots); `FatLines` now uses `DoubleSide`.
- Flow particles run on the CPU in float64 (50 000 at most, exact step e^(A·Δt)); drawing is a fraction of them.
  Measured by the user (2026-12-21): see the session log. Several regions at once: only the Node test with a Vectors and a Matrices sim.
- Hard in first person: the unit sphere is coloured per vertex (64 × 32), so up close it shows facets; objects are
  capped at 24; editing assumes an orbit camera (arrows are dragged in the plane across the line of sight).

Milestone 1 is done only when (from `PROMPT.md`):
1. All physics tests pass, and their output is shown to the user.
2. Every scene is screenshotted, the screenshots are looked at, and visual problems are fixed.
3. No console errors; no GPU memory leak over repeated mode switching.
4. Every object and slider visibly changes the simulation.
5. Every scene has an honesty badge, a legend and an info panel.
6. The user tries it (`npm run dev`), reports an fps reading, and gives feedback.

## Session log (newest last; update on every commit)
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

## Needs your review
Decisions taken while you were away that you should check.
0. `docs/plans/vision-alignment.md`: approved; plan in `docs/plans/2026-12-18-vision-alignment-implementation.md`.
1. `tests/physics/vectors/fields.test.ts`, "E = −∇φ": the truncation bound used r = |p − charge|,
   but the 5th derivative is evaluated anywhere on the ±2h stencil, so r must be |p − charge| − 2h.
   Changed; the tolerance grows by at most ~8 % at the closest points. Derivation in the comment.
2. Comment-only fixes (assertions unchanged): continuity offsets at ball and wire surfaces
   (fields), least-squares slope bias 12·r_g/(Ω·T²) not 6·… (Boris E×B), operator and quadrature
   tolerances that had no derivation, rigid-body energy estimate (|ω|² ≈ 0.70, not |ω| ≲ 0.7).
   All test files are now reviewed, the previews and colour maps included.
3. Milestone 2 physics tests: written with the solvers by the same author, then reviewed by an independent
   Sonnet agent against the contract (result in the 2026-12-20 log: no solver bug, two tests and some assertions added).
   If you want the strict workflow, a fresh agent can still write a second test file from the contract alone.
   `eigen3` throws on NaN/Infinity input; `mat3InputProblem` (mat3.ts) refuses such matrices with a short
   message, and the Matrices mode must call it on every typed matrix before the solvers.
4. Matrices (milestone 2): please try it (`npm run dev`, Matrices portal): both readings (Map / Flow), the five
   challenges, dragging the basis arrows, two matrices in the chain. Tried 2026-12-21 (fps and bug above); still
   to check: judgment calls to check: flow-map hold at ‖F‖ = 10⁶, match tolerance 3 %, commute tolerance 1 %,
   the diagnostics limits 1e-9 (carried volume) and 1e-12 (eigen / SVD residual).

## Repository map
- `PROMPT.md`: full brief. `CLAUDE.md`: rules and decisions. `PROGRESS.md`: this file.
- `docs/contracts/milestone1-physics.md`: the exact API (signatures, formulas, units) of every physics
  module. Tests and solvers are both written against it. Read it before touching `src/physics/`.
- `docs/contracts/milestone2-physics.md`: the same for Matrices (`src/physics/matrices/`, `core/mesh.ts`).
- `src/physics/matrices/`: `mat3` (row-major), `rotation` (Rodrigues), `eigen` (Francis QR), `svd`
  (Jacobi, rotations only, `svdPath`), `expm` (Padé, `flow3`, `flowKind`). `src/physics/core/mesh.ts`: cube, signed volume.
- `src/physics/core/region.ts`: `Region` (centre, half-size, `worldPerUnit`), `toLocal` / `toWorld`, `clampToRegion`, shared by all sims.
- `src/physics/`: pure TypeScript, float64, may not import anything outside `src/physics/`
  (enforced by `tests/unit/layering.test.ts`). `core/format.ts` holds the number formatters (`fmt`, `fmtSI`, …).
- `src/render/`: shared Three.js helpers (`post.ts` bloom pipeline, `colormapTexture.ts`, `lines.ts`, `dots.ts` sized points,
  `buffers.ts` reused vertex buffers, `gpuMemory.ts` counters for the leak tests, `labels.ts`, `floorGrid.ts`). Missing: `colormaps.ts` (OKLab colour maps, in the contract).
- `src/gpu/`: heavy solvers as WebGPU compute shaders: `gpuSwarm.ts` (Boris beam), `flowTracers.ts`, `fieldSampler.ts`, the shared field
  library `fieldsTSL.ts`, the toolkit `gpgpu.ts` (storage buffers, kernels, hash), `check.ts` + `checkCases.ts` (test harness).
- `src/app/`: `app.ts` (main loop, mode switching, shortcuts, `window.__fieldwork` debug hook),
  `router.ts` (URL + share links), `history.ts` (undo/redo), `clock.ts` (fixed step), `quality.ts`,
  `sceneFile.ts` (file format), `sceneStore.ts` (kept scenes in IndexedDB), `keeper.ts` (when they are kept),
  `resources.ts` (GPU resource tracker).
- `src/ui/`: `learn.ts` (Learn reader), `learnTypes.ts` (page, demo and question types), `demoKit.ts` (demo painter and mounting), `modeUI.ts` (all panels), `guide.ts` (guide progress, seen flag), `slider.ts`, `signals.ts`, `dom.ts`, `tex.ts`, `icons.ts`, `styles.css`.
- `src/modes/mode.ts`: the `Mode` interface every mode implements. `src/modes/registry.ts`: list of modes.
- `src/modes/matrices/sim/`: `MatricesSim` (headless: chain, flow particles, flow map, analysis, five challenges, save/load) and `model.ts` (scene types, presets, challenges).
- `src/modes/matrices/`: `matricesMode.ts` (adapter: camera, pointer, UI, both readings), `matricesView.ts` (`MatricesView`, one `THREE.Group`),
  `pick.ts` (ray picking), `colors.ts`, `content.ts` (explanation and guide texts). `src/ui/matrixInput.ts`: the 3 × 3 grid. `src/render/orbitUse.ts`: camera-use detection for the guide. `src/render/regionRoot.ts`: region placement and ray helpers shared with Vectors.
- `src/modes/home/`: home screen (`home.ts`), the six live portal previews (`previews.ts`), `learn.ts` (Start-here pages). Each built mode has `learn.ts` (its pages, questions) and `learnDemos.ts` (its experiments), pictures in `learn/`; the registry lists the chapter.
- `src/modes/vectors/`: Vectors mode.
  - `sim/`: the simulation with no view, imports only `src/physics/` (layering test).
    `vectorsSim.ts` (`VectorsSim`: objects, constants, fixed step, particles, challenge judging,
    save/load, `fieldAt` / `forceOn`), `model.ts`
    (scene types), `presets.ts` (presets and challenge setups), `particlesSim.ts` (CPU test
    particles), `fieldCompute.ts` (field lines, equipotentials, integrals; run by the worker).
  - `vectorsMode.ts`: adapter (camera, orbit controls, scene, worker, pointer editing, selection,
    controls, formulas, legends, diagnostics, UI side of challenges).
  - `vectorsView.ts`: `VectorsView`, a `THREE.Group` placed by the region with every visual.
    `fieldWorker.ts`: runs `fieldCompute` in a Web Worker. `sliceOverlay.ts`: heat maps. `content.ts`: explanation texts.
- `tests/e2e/`: Playwright specs (console errors, leak loop, share link, challenge solvability, screenshots; `matrices*.spec.ts` for Matrices; `layout.spec.ts` for bottom-bar/panel overlap at many widths; `pixels.ts` helper).
- `tests/gpu/`: Playwright CPU-vs-GPU specs on `gpu-check.html` (harness `src/gpu/check.ts`, cases
  `src/gpu/checkCases.ts`, float32 error model `tests/gpu/errorModel.ts`).
- `tests/physics/`, `tests/unit/`: Vitest, one file per contract module.

## Branches
- `main`: all finished work (see "Done"). `wip/physics-tests` and `wip/gpu` were merged into it
  (2026-12-17) and deleted on 2026-12-18, locally and on GitHub.
- `worktree-agent-*` (5, with worktrees under `.claude/worktrees/`): the 2026-12-18 Opus agents. All
  their committed work is merged; one worktree holds an uncommitted benchmark spec. Remove them after
  the open tasks are done (`docs/plans/open-agent-tasks.md`).
- The GPU-spec agent's worktree and branch were removed on 2026-12-18 (fully merged, no extra commits).
- `vision-alignment` and `fix-formula-jitter` were merged into `main` and deleted on 2026-12-18, with
  their worktrees and the comparison worktree `.claude/worktrees/baseline`.

## Done (on `main`)
- Scaffold, strict TS config, Vite/Vitest/Playwright configs, layering test.
- Physics API contract for milestone 1.
- App shell: routing and share links, undo/redo, save/load JSON, fixed-step clock (speeds 1/16×–16×,
  single step, reverse), quality presets with auto resolution scaling, GPU resource tracking, bloom,
  keyboard shortcuts (`?` lists them).
- UI kit: sliders (log scale, type-in value, "our universe" tick), toggles, choices, formula panel
  (hover a term to highlight it in the scene, drag a number to change it), info panel with three depth
  levels and honesty notes, legends, diagnostics with drift bars and warnings, probe, palette, toasts.
- Home screen: six portals with live preview simulations; unbuilt modes are labelled "not built yet";
  seamless fly-in/fly-out transition into a mode.
- Vectors mode, complete in code: charges, wires, uniform E/B, test particles, particle guns, Gauss
  surface, Ampère loop; editing in the scene; field lines, equipotentials, arrow grid, flow tracers,
  slice heat maps; live Gauss/Ampère checks and energy drift; 8 presets; 6 challenges; "What if?" ε₀ and c.
- Playwright specs for console errors, GPU leaks, share links, challenge solvability, screenshots.
- Vision alignment (2026-12-18): Vectors split into a headless `VectorsSim` running in a `Region`, a
  `VectorsView` that is one `THREE.Group`, and quality passed in as `VectorsDetail`; layering rule for
  `src/modes/*/sim/`; checked against the old version and reviewed.
- Matrices mode (2026-12-21): view, mode, UI, five challenges, tests; tried by the user, formula drag bug fixed, waiting for their OK.
- "How to use" guide in Matrices and Vectors (2026-12-21): six steps per mode, ticked by real use, `G` reopens.
- Learn on the main menu (2026-12-21): 14 pages, 10 experiments with goals, about 26 questions for Vectors and Matrices; progress kept in the browser.
- Playback bar vs formula panel (2026-12-21): `layoutBottom()` in `modeUI.ts` keeps the bar centred when there is room, else moves it between the formula panel and the right column (the panel shrinks, not below 360 px), else stacks the formula panel above the bar (cards leave room via `--formula-h`). Skipped while the UI is collapsed; rail hidden handled. Test: `tests/e2e/layout.spec.ts` (all presets of both modes, 1100–1920 px).
- Formula panel: hovering a term no longer makes the page jitter (user's try-out feedback, 2026-12-18).

## Known bugs / open issues
- Only one fps reading so far (default scene). Heavier scenes (a gun beam, the trap preset) are unmeasured on real hardware.
- Review minors on the Vectors split (deferred, none visible in the sandbox): drag-plane normals assume
  no rotated parent; `SliceOverlayView` still defaults its half-size to 12; Delete removes by id, so a
  hand-edited file with duplicate ids loses both; `localRay` does not refresh `root.matrixWorld`;
  `Readonly<Region>` is shallow; the v1 round-trip test has no challenge scene; a stray
  `QualityState` literal for the default detail in `vectorsMode.ts`.
- Field-line cut detection is sampling-based: a sliver thinner than ~0.007 cm could be missed.
- The ∇·E / ∇×B slices are honest but sparse: nonzero only inside the charges and wires, a few
  pixels at the default sizes (a bigger ball or wire shows more).
- E2E timing (2026-12-21, 2 workers): whole suite 10.4 min; the controls checks are one test per object, 25–50 s each (the old single ~10 min test is gone).
- Matrices: fps 60 on high and ultra since the WebGPU port (user; 43 on ultra before); the flow particles are on the CPU (≤ 50 000, float64). `analysis()` limits 1e-9 / 1e-12 in the diagnostics are plain thresholds without a written derivation (not test tolerances). Changing A while the flow runs does not reset the carried flow map (it stays the product of the steps taken, which is what Liouville's check uses).

- Learn: the order demo's second goal needs the first solved again in the same visit; demos start fresh each time a page opens.

## Decisions and why
- Plain TypeScript UI with signals, no framework: small and fast next to WebGL.
- Extra `src/app/` and `src/render/` folders: keep the loop/routing and shared Three.js helpers out of modes.
- Vectors natural units ε₀ = c = 1, 1 cm, 1 nC, time unit 1 cm/c ≈ 33.4 ps: real lab scales, so SI read-outs are real.
- Charges as small uniformly charged balls, wires with finite radius: finite fields without fake
  softening, and meaningful ∇·E and ∇×B inside them.
- Relativistic Boris pusher, dt = 0.25 natural units ≈ 8.34 ps, 3000 steps/s at 1×: exactly reversible,
  |v| conserved in a pure B field; adjustable c for "What if?".
- Single particles on the CPU in float64; beams on the GPU in float32, capped at 480 substeps per frame.
  Both are labelled in the UI.
- Field geometry and integrals in a Web Worker, so dragging stays smooth.
- Flow tracers are always labelled an illustration of direction, never particles.
- Agent workflow: contract → an independent agent writes tests → a separate agent writes solvers
  without editing tests, so tests aren't fitted to the code. Never loosen a tolerance to pass.
- PWA, sound and the 2D potential-flow stretch goal deferred to the polish milestone.

## Later (not now)
After the web version works, package it as a desktop app with Electron (.app for macOS, AppImage
for Linux). Don't build that yet.

## Exact next step
Read `CLAUDE.md`, `PROMPT.md`, `VISION.md` and this file first.
1. Milestone 3: the user tries the saves (step 1). After their go: step 2, the wave lab, starting with a measurement of the split step on the Mac
   (`docs/plans/2026-12-22-quantum-design.md`). Later, from the user: the Linux benchmark (`wip/webgpu-trial`). Open question MA1 (border rule) at game start.
2. Finish the open agent work in `docs/plans/open-agent-tasks.md` (fuller ∇·E / ∇×B slices; three review leads) with
   fresh Opus agents in worktrees, review, merge, then remove the old `.claude/worktrees/agent-*` worktrees and branches.
3. Look at the deferred review minors under "Known bugs".
