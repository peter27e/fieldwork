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
  When an AI wrote the commit, end the message with the `Co-Authored-By` line that Claude Code gives for the running model.

## Current milestone
**Milestone 4 (Relativity) is built; the user tried it on 2026-12-24 ("looks good") and found two scenes too slow on ultra**, which are now two to five times as fast (log of that day). Open: the user's new fps reading, then the milestone can close (choices to check: item 7 of "Needs your review"). Design, approved by the user on 2026-12-23: `docs/plans/2026-12-23-relativity-design.md`. **Milestone 3 (saves, Quantum) is done**: closed by the user on 2026-12-23. Design in
`docs/plans/2026-12-22-quantum-design.md`, log in `docs/progress-log.md`. **Milestone 2 (Matrices) is done**: closed by the user on 2026-12-22, together with the decision to switch
to WebGPU. **The WebGPU port is done for the Mac** and merged into `main` on 2026-12-22 (plan `docs/plans/2026-12-18-webgpu-switch.md`, log of
2026-12-22 in `docs/progress-log.md`); the user benchmarks Linux later with the trial page on `wip/webgpu-trial`.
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
  Measured by the user (2026-12-21, 2026-12-22): see `docs/progress-log.md`. Several regions at once: only the Node test with a Vectors and a Matrices sim.
- Hard in first person: the unit sphere is coloured per vertex (64 × 32), so up close it shows facets; objects are
  capped at 24; editing assumes an orbit camera (arrows are dragged in the plane across the line of sight).

### Game readiness (milestone 3, Quantum), as of 2026-12-22
- Reuse as is: `WaveSim`, `AtomSim` and `SpinSim` run headless in a `Region`, step, judge their challenges, save and load. Each view is one `THREE.Group` placed by the
  region and reads only its sim; picking takes a ray. `SceneBase` (camera, orbit controls, pointer) is what a first-person host replaces.
- At a point: `AtomSim.psiAt` and `SpinSim.fields` / `chance` answer at once. In the wave lab ψ lives on the GPU, so a point is answered a few frames later
  (`readCell`); walls (`V`) are known at once. There is no force on a player from any of the three.
- Sizes are magnified and time is slowed by a different factor in each scene (48 nm, up to 14 nm, a sphere that is not a place). A world that shows two of them needs
  signs for both, as the blueprint's scale rule says.
- Holds up close: the cloud is computed per pixel, so it stays smooth from inside (93 fps on high, 58 on ultra); the wave surface has 192 to 512 cells per side.
- Hard in first person: a wave lab costs 0.19 ms of GPU time per step at 512², 400 steps per second at ×1, whether one looks at it or not; several at once are untested. The cloud is
  drawn in half resolution into one picture per atom before the scene, so it does not know what stands in front of it inside the ball. Painted round walls show fine
  hatching. The turning field, the axis and the spin are dragged on a sphere around the middle, which works from any camera outside it.

### Game readiness (milestone 4, Relativity), as of 2026-12-23
- Reuse as is: `FlightSim`, `HoleSim`, `MassesSim` run headless in a `Region`, step, judge their challenges, save and load; `HoleSight` (what an eye sees of the clocks) has no view either.
- The warp is ready for the game: `src/render/warp.ts` bends any mesh in the vertex shader for a player with velocity β, with colour and brightness of the light, and `warpScale` from 0 (off) over 1
  (real) to more. It needs a speed of light slow enough for the player's speeds (the flight scene uses 20 m/s) and meshes with short edges: an edge longer than about a tenth of its
  distance shows as a straight line where it should be a curve. Collisions and picking have to use the unwarped world (`FlightSim.measured`), not what is drawn.
- The player's own motion: `src/physics/relativity/pilot.ts` (engine, own time, any direction) and `fall.ts` (near a black hole, through the horizon, with thrust) take a push per step, as a
  first-person host has it. `MassesSim.depth` gives the potential at a point, its gradient the pull; ships in it have mass 0.
- The black hole fills the whole view: a picture per pixel on a screen of its own (`holeEye.ts`). A hole that stands in a world with other things needs its light bent in front of what is
  behind it: `src/gpu/weakLens.ts` does that far away (first order), close to the hole `LightPaths` (`src/gpu/lightTable.ts`) has to be asked per pixel; its table holds for one distance of the eye. Not built.
- Scales: light at 20 m/s (flight), GM/c² as the unit (hole, any mass), light at 250 km/s and stars drawn 60 times too large (masses). A world that shows two of them needs signs for both.
- Cost: on ultra at 1440 × 812 @2x (M3, Safari's engine, 2026-12-24) the hole takes 4 to 6 ms per frame, the warp run 2 ms, masses 6 to 11 ms (up to five stars). Hole and masses are per-pixel; in a small part of the view they cost that part.

Milestone 1 is done only when (from `PROMPT.md`):
1. All physics tests pass, and their output is shown to the user.
2. Every scene is screenshotted, the screenshots are looked at, and visual problems are fixed.
3. No console errors; no GPU memory leak over repeated mode switching.
4. Every object and slider visibly changes the simulation.
5. Every scene has an honesty badge, a legend and an info panel.
6. The user tries it (`npm run dev`), reports an fps reading, and gives feedback.

## Session log (current milestone, newest last; update on every commit)
Milestones 1 to 3: `docs/progress-log.md`. When a milestone closes, move its entries there.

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
   Sonnet agent against the contract (result in `docs/progress-log.md`, 2026-12-20: no solver bug, two tests and some assertions added).
   If you want the strict workflow, a fresh agent can still write a second test file from the contract alone.
   `eigen3` throws on NaN/Infinity input; `mat3InputProblem` (mat3.ts) refuses such matrices with a short
   message, and the Matrices mode must call it on every typed matrix before the solvers.
4. Matrices (milestone 2): please try it (`npm run dev`, Matrices portal): both readings (Map / Flow), the five
   challenges, dragging the basis arrows, two matrices in the chain. Tried 2026-12-21 (fps and bug: `docs/progress-log.md`); still
   to check, judgment calls: flow-map hold at ‖F‖ = 10⁶, match tolerance 3 %, commute tolerance 1 %,
   the diagnostics limits 1e-9 (carried volume) and 1e-12 (eigen / SVD residual).
5. Quantum (milestone 3), choices made while you were away; accepted on 2026-12-23. All are constants at the top of `src/modes/quantum/sim/waveModel.ts` or `waveView.ts`:
   - Sheet 48 nm wide, 512² cells, step 34 as, 400 steps per second at ×1. The grid is the same at every quality, so results never depend on it.
   - Absorbing edge 6 nm deep. Slow waves are partly thrown back (2 % at 0.09 eV); the info panel says so.
   - "Repeat" draws many runs from the present wave without collapsing it; "Measure" collapses it. The dots are cleared when walls, packet or edge change.
   - Challenges: tunnel 20 % beyond what a ball could do; trap 80 % at every moment from the start until 43 fs, with at least 0.3 eV; fringes with one packet, exactly two
     openings, 300 dots and contrast 0.35. All three need the absorbing edge on all the time.
   - Picture: brightness ∝ √|ψ|², the scale follows the largest value (shown in the checks), wall height drawn compressed.
   - Atoms: every atom is magnified to the same size (a ruler gives the scale), time is slowed so that the fastest beat takes 5 s, at most four states in a mixture.
     A fifth challenge that the brief does not name: "The red line" (make the atom swing at 656 nm). "Measure" finds the energy, "100 looks" the position.
   - Spin: 20 ns per second, fields up to 5 mT, field arrows drawn with the square root of the field. The turning field is a truly rotating one (Rabi's formula is
     exact for it), not one that swings back and forth. The flip needs 98 %, one pulse, and the static field left alone.
6. Relativity, physics tests: `tests/physics/core/blackbody.test.ts` compared with widths of 16.0, 26.7 … nm; the paper (Wyman, Sloan, Shirley 2013, Table 1) prints their inverses 0.0624,
   0.0374 … 1/nm, and the rounded widths differ by up to 7·10⁻⁶. The test now holds the printed numbers; no tolerance changed.
7. Relativity (milestone 4), choices made while you were away. Constants at the top of `flightModel.ts`, `holeModel.ts`, `massesModel.ts` in `src/modes/relativity/sim/`:
   - Warp run: light travels 20 m/s, the ship cruises at 0.95 c. "Warp strength" 0 to 3, 1 is real; other values are marked as not real. The engine stops at γ = 100, nature does not.
   - The glow of bodies and of the disk is moved into the visible range (a real disk around this hole would shine in the ultraviolet or infrared); shifts are exact relative to that.
   - Black hole: does not turn (Schwarzschild). Default mass: Sagittarius A*. Only the first, brightest picture of each clock is drawn, as a dot, without its size.
   - A falling eye takes shorter steps near the hole, so that the last moments can be watched.
   - Many masses: light slowed to 250 km/s and stars drawn far too large, else nothing would be seen; the info panel says so. First order in Φ/c²: no gravitational waves, no turning ellipses.
     Bodies that touch merge (can be switched off). Ten bodies at most.
   - Challenges: 4 s younger than the twin at home; both lamps at the same moment; light around the hole 1.5 times (the map hides the circle of light until then); a clock in orbit at 80 %; the Einstein ring (the view has to stand still for 0.7 s).
   - The spacetime diagram grows with the flight, up to 6 times, then follows you and leaves the flashes behind (T sends new ones).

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
- `src/physics/quantum/`: units, FFT, split step on the CPU, wave packets, barrier formula, detector, hydrogen, atom sampling, spin. Contract: `docs/contracts/milestone3-physics.md`.
  `src/gpu/waveSolver.ts`: the same split step on the GPU.
- `src/modes/quantum/`: `quantumMode.ts` passes everything on to the open scene; per scene a sim in `sim/` (`waveSim`, `atomSim`, `spinSim`, presets and challenges in `*Model`), `*View`, `*Scene`, `*Content`;
  `glyphs.ts`, `colors.ts`. Shared with Relativity: `src/modes/multiScene.ts` (a mode with several scenes), `src/modes/sceneBase.ts` (camera, pointer of one scene).
- `src/physics/relativity/`: `lorentz` (boosts, aberration, Doppler, events), `pilot` (constant thrust, own time), `schwarzschild` (closed formulas), `photon` (light to the eye, the shadow, where and when a thing is seen),
  `fall` (bodies and light forwards in time, through the horizon), `weakField` (n bodies, clocks, bent light to first order), `units`. `src/physics/core/blackbody.ts`: colour of a hot body. Contract: `docs/contracts/milestone4-physics.md`.
  Shaders: `src/render/warp.ts` (any mesh as a fast observer sees it), `src/render/starlight.ts` (blackbody colours, starry sky), `src/gpu/lightTable.ts` (light around the hole, read from the table of `src/physics/relativity/lightTable.ts`), `src/gpu/weakLens.ts` (lens of many masses).
- `src/modes/relativity/`: `relativityMode.ts`; scenes `flight*` (with `spacetimePanel.ts`, `lookControls.ts`), `hole*` (`holeEye.ts` what the eye sees, `holeMap.ts` the map), `masses*` (`massesSky.ts` the lensed picture);
  sims in `sim/` (`flightSim`, `holeSim` + `holeSight`, `massesSim`, each with its `*Model`: presets, challenges, limits).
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
- All modes, Quantum included: around 60 fps (user, 2026-12-23, after milestone 3; quality level not named; 60 Hz screen, so the headroom does not show).
- Matrices: fps 60 on high and ultra since the WebGPU port (user; 43 on ultra before); the flow particles are on the CPU (≤ 50 000, float64). `analysis()` limits 1e-9 / 1e-12 in the diagnostics are plain thresholds without a written derivation (not test tolerances). Changing A while the flow runs does not reset the carried flow map (it stays the product of the steps taken, which is what Liouville's check uses).

- Two tabs with the same scene (seen while reading `Keeper.read`, never observed): if one tab is copying its state from the GPU at the very moment the other one keeps its own, the older one is still written. The next save of the
  tab in use (10 s at most while it runs, or closing it) puts it right.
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
- Agent workflow (`CLAUDE.md`): with a normal budget one agent writes the tests from the contract and another the solvers
  without editing tests, so tests aren't fitted to the code; on a low budget an independent review takes that role.
- PWA, sound and the 2D potential-flow stretch goal deferred to the polish milestone.

## Later (not now)
After the web version works, package it as a desktop app with Electron (.app for macOS, AppImage
for Linux). Don't build that yet.

## Exact next step
Read `CLAUDE.md`, `PROMPT.md`, `VISION.md` and this file first.
1. Milestone 4 (Relativity): the user reads the fps of the black hole and of many masses again (ultra, Safari); then close the milestone (its log moves to `docs/progress-log.md`). Later, from the user: the Linux benchmark (`wip/webgpu-trial`). Open question
   MA1 (border rule) at game start.
2. Finish the open agent work in `docs/plans/open-agent-tasks.md` (fuller ∇·E / ∇×B slices; three review leads),
   following the agent workflow in `CLAUDE.md`, then remove the old `.claude/worktrees/agent-*` worktrees and branches.
3. Look at the deferred review minors under "Known bugs".
