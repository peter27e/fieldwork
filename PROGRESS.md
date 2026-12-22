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
**Milestone 3 (Quantum) is built, all three scenes in one go** (the user's decision of 2026-12-22), and waits for the user to try the saves and the scenes. Design in
`docs/plans/2026-12-22-quantum-design.md`, state in the session log below, choices to look at in item 5 of "Needs your review". **Milestone 2 (Matrices) is done**: closed by the user on 2026-12-22, together with the decision to switch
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

Milestone 1 is done only when (from `PROMPT.md`):
1. All physics tests pass, and their output is shown to the user.
2. Every scene is screenshotted, the screenshots are looked at, and visual problems are fixed.
3. No console errors; no GPU memory leak over repeated mode switching.
4. Every object and slider visibly changes the simulation.
5. Every scene has an honesty badge, a legend and an info panel.
6. The user tries it (`npm run dev`), reports an fps reading, and gives feedback.

## Session log (current milestone, newest last; update on every commit)
Milestones 1 and 2, up to the WebGPU port: `docs/progress-log.md`. When a milestone closes, move its entries there.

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
5. Quantum (milestone 3), choices made while you were away. All are constants at the top of `src/modes/quantum/sim/waveModel.ts` or `waveView.ts`:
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
  `sceneBase.ts` (camera, pointer), `glyphs.ts`, `colors.ts`.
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
1. Milestone 3: fps reported (around 60 in all modes, 2026-12-23). Still open: the user's feedback on the saves and the three Quantum scenes, and item 5 of "Needs your review". Then fix what they find, move the milestone's log
   to `docs/progress-log.md` and discuss milestone 4. Later, from the user: the Linux benchmark (`wip/webgpu-trial`). Open question MA1 (border rule) at game start.
2. Finish the open agent work in `docs/plans/open-agent-tasks.md` (fuller ∇·E / ∇×B slices; three review leads),
   following the agent workflow in `CLAUDE.md`, then remove the old `.claude/worktrees/agent-*` worktrees and branches.
3. Look at the deferred review minors under "Known bugs".
