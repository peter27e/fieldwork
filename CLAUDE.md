# FIELDWORK

At the start of every session, read PROMPT.md, VISION.md, PROGRESS.md and the recent git log.
`docs/progress-log.md` holds the older log entries; look something up there only when you need it.
VISION.md says where the project is going (a first-person game built on these simulations); if it
conflicts with PROMPT.md, ask the user before acting.
Update PROGRESS.md before every commit.

Interactive physics and math sandbox. The full brief is `PROMPT.md`; read it before changing behaviour.

## Commands
- `npm run dev`: dev server (http://localhost:5173)
- `npm test`: physics and unit tests (Vitest, node)
- `npm run typecheck`: TypeScript strict check
- `npm run build`: typecheck + production build into `dist/`
- `npm run test:gpu`: CPU-vs-GPU cross-checks in headless Chromium (Playwright; the real GPU on a Mac), plus a render check that
  the floor grid moves and scales with its region
- `npm run test:e2e`: end-to-end checks (console errors, GPU leak loop, screenshots). Styles and `src/ui/` belong to all modes: after a change there at least `npx playwright test e2e/layout.spec.ts` (15 s)
- `npm run shots`: screenshots of every scene into `shots/` (git-ignored); open and look at them
- `npm run test:safari`: plays every preset in Safari's engine under a watchdog (Mac only, about 75 s); with `FW_WINDOWS=1` it measures times per frame on ultra. The user runs Safari, and Chromium's times are up to 3× too good

## Layout
- `src/physics/`: pure TypeScript, float64, no imports from outside `src/physics/` (enforced by `tests/unit/layering.test.ts`)
- `src/gpu/`: heavy solvers as WebGPU compute shaders (TSL), cross-checked against `src/physics/` on small cases
- `src/render/`: shared Three.js helpers (bloom, colour maps, lines, dots, buffers, typography)
- `src/app/`: loop, router, transitions, quality manager, GPU resource tracker
- `src/modes/`: one folder per mode, each implementing the `Mode` interface in `src/modes/mode.ts`
- `src/modes/<mode>/sim/`: the mode's simulation with no view (scene state, stepping, judging, save/load,
  "field/force at a point"); imports only `src/physics/` and its own folder (enforced by
  `tests/unit/layering.test.ts`). The rest of the mode folder adapts it to screen, pointer and UI (VISION.md)
- `src/ui/`: shared interface (plain TypeScript + small signals store, no framework)
- `tests/physics/`, `tests/unit/`: Vitest; `tests/gpu/`, `tests/e2e/`: Playwright; `tests/safari/`: a program of its own (Swift window, script in `run.ts`)
- `docs/contracts/`: API contracts written before tests and solvers

## Rules
- Physics test first, then the solver. If a test fails, fix the physics. Never loosen a tolerance to pass;
  every tolerance carries a comment deriving it from the method's error.
- Fixed simulation timestep with an accumulator; rendering interpolates.
- Natural units inside solvers, SI in the UI where a real scale makes sense.
- Every scene: honesty badge (EXACT / NUMERICAL / APPROXIMATION / ILLUSTRATION), legend, info panel,
  live conserved quantities with drift and a warning past the limit.
- Notation DIN 1302: `·` multiplication, `×` cross product only, `:=` definitions, `ln`/`lg`/`lb`.
- Colour carries meaning: perceptually uniform maps for magnitude, cyclic for phase, always a legend.
- Commit after each working step.

## Decisions
- UI in plain TypeScript with signals, no React.
- Extra top-level folders `app/` and `render/` besides the required four.
- Vectors mode units: ε₀ = c = 1, μ₀ := 1/(ε₀·c²); 1 length unit = 1 cm, 1 charge unit = 1 nC,
  1 time unit = 1 cm / c ≈ 33.4 ps. These are real lab scales, so SI values shown are real.
- Charges are uniformly charged balls (finite radius), wires have a finite circular cross-section:
  outside they are exactly Coulomb / μ₀I/(2πρ); this keeps fields finite without fake softening.
- Boris pusher is relativistic with adjustable c so "What if c?" works; dt < 0 runs it backwards exactly.
- PWA / service worker deferred to the polish milestone.
- Every mode supplies `guide()` steps (the "how to use" card); the app ticks them through `ctx.did(...)`.
- Sound deferred to the polish milestone (listed there in PROMPT.md).
- Vectors stretch goal (2D potential flow) deferred; not part of milestone 1.
- Vectors time: dt = 0.25 natural units ≈ 8.34 ps, 3000 steps per real second at 1× (≈ 25 ns/s).
  Single test particles: CPU float64 Boris. Beams from guns: GPU float32 Boris (`src/gpu/`), capped
  at 480 substeps per frame; past that the beam lags the clock and the diagnostics say so.
  Reverse runs test particles backwards exactly; beams pause (emission and removal are irreversible).
- Field lines, equipotentials and the Gauss/Ampère integrals run in a Web Worker
  (`src/modes/vectors/fieldWorker.ts`) so dragging stays smooth.
- Flow tracers are labelled an illustration (direction only), never presented as particles.
- Matrices (milestone 2): `Mat3` is row-major; SVD uses rotations only (U, V ∈ SO(3)) with σ₃ < 0 for
  a reflection, so it can be played as rotate, stretch, rotate; the spiral challenge is judged by
  all Re λ < 0 and a complex pair (`flowKind`). API in `docs/contracts/milestone2-physics.md`.
- Vectors is split for VISION.md: `VectorsSim` (`sim/vectorsSim.ts`) runs headless in a `Region`
  (`src/physics/core/region.ts`: centre, half-size in the local unit, `worldPerUnit` as a named visual scale); `VectorsView` is a `THREE.Group`
  placed by the region that only reads the sim; `VectorsMode` owns camera, orbit controls, worker,
  pointer, selection and UI, and passes quality in as `VectorsDetail`. Later modes follow this pattern.
- Game engine: `docs/plans/game-engine-blueprint.md` (the user's decisions in its section 7). For milestone 2
  (approved): `Region` moves to `src/physics/core/region.ts` with `worldPerUnit`; the view updates itself
  from the sim (`view.sync(sim)`), so no GPU glue stays in a mode (Vectors too); no worker for Matrices;
  a Node test runs two sims in two regions.
- Saves hold the full running state, GPU state included (user, 2026-12-22, blueprint Q7). `Mode.serialize()` is the setup (undo, share links);
  `Mode.capture()` adds `run` (running state) and `camera`. Everything is read during the call, only GPU copies are awaited. Resuming is exact: tests
  compare without a tolerance. A sim offers `running()` / `resume(run)`; `resume` refuses damaged input and changes nothing then.
  Files (`src/app/sceneFile.ts`, version 2) also hold the clock; every older format stays loadable, with a fixture in `tests/fixtures/`.
- The last state of every scene is kept in the browser (`SceneStore` on IndexedDB, `Keeper` decides when). A scene from a link or from Learn replaces it
  only once it is changed; with two tabs, the one that changed it last keeps it. An action that replaces the whole scene goes through `App.replace`, so Undo brings the old one back with its running state.
- WebGPU only (user, 2026-12-22): `WebGPURenderer`, no WebGL2 fallback; a browser without it gets a message. Import from
  `'three/webgpu'` and `'three/tsl'`, never `'three'` (every class would exist twice). Shaders in TSL; raw WGSL only through
  `wgslFn`, with the reason in a comment. Solver state lives in storage buffers (`Vec4Buffer`, `ComputeKernel` in `src/gpu/gpgpu.ts`).
  Traps: a point is 1 px (use `src/render/dots.ts`), no `LineLoop`, WGSL may assume there is no NaN or infinity, `sin`/`cos` are
  specified on [−π, π] only, coloured instances only through `colouredInstances` (`src/render/buffers.ts`), render targets are not flipped
  (sample at 1 − v on a mesh), buffers are freed only by `dispose()`, texture nodes that start with the same texture share one
  slot (set `mergeable = false` on a node whose `value` is swapped later), a column is `matrix.element(0)`, not `matrix[0]`: `vite.config.ts` takes
  three's numbered getters out, because with them every array of the page is slow in Safari.
- Matrices (milestone 2): one scene with two readings of A: Map (A as a shape change) and Flow (ẋ = A·x). The
  transport bar plays the map: its SVD (rotate, stretch, rotate) or the chain one matrix after the other.
  Five challenges: match, spiral, mirror, flatten, commute.
- Quantum (milestone 3): three scenes behind one mode (`quantumMode.ts`): wave lab (split step on the GPU, ħ = mₑ = 1, nm), atoms (closed form, up to four states), spin (ns, mT). Not a
  palette but tools in the left bar (`tools()`). Contract: `docs/contracts/milestone3-physics.md`; choices made: item 5 of "Needs your review" in PROGRESS.md.
- TSL traps found there: `toReadOnly()` changes the node it is called on (use `readOnly()` from `src/gpu/waveSolver.ts`); a branch `If(x, () => node)` returns from the shader, so use braces;
  a render target is cleared with the renderer's clear alpha (1) unless `setClearAlpha(0)`.
- Relativity (milestone 4): three scenes behind one mode: near light speed (exact, c slowed to 20 m/s), black hole (c = G = M = 1, coordinates of falling space, Painlevé–Gullstrand), many masses (AU, years, suns; first
  order in Φ/c², c slowed to 250 km/s). Modes with several scenes extend `MultiSceneMode` and `SceneBase` (`src/modes/`). The warp around a fast player is a shader part for any mesh (`src/render/warp.ts`), made for the game.
  Contract: `docs/contracts/milestone4-physics.md`; choices made: item 7 of "Needs your review" in PROGRESS.md.
- Near the horizon integrate only what is regular there and add the logarithm in closed form (`Timed` in `photon.ts`); every search and every adaptive step has a limit, so none can run forever.
- Tensors (milestone 5): three scenes behind one mode: stress (MPa, cm; the stress is set, not solved for), inertia (cubes of 10 cm, SI), curved surface (metres; hills as formulas on a plane, saddle, sphere or torus).
  The surface moves paths and arrows in space, never in u, v, which break down at the poles; its mesh is built on the CPU from `Surface.jet`, so no formula exists twice.
  Steps on real ground go through `stride`, which cuts them up near narrow hills, not through a bare `walk`. Contract:
  `docs/contracts/milestone5-physics.md`; choices made: item 8 of "Needs your review" in PROGRESS.md.
- Strings (milestone 6): a string is two closed curves of unit vectors made of great-circle arcs (`Wave`), so it is exact at any time. Whatever acts on it is an event of the film (`sim/film.ts`): it ends one string and begins others.
  Knocks work this way, a cut or a join later too, with nothing changed below. A knock belongs to the running state, not to the setup. Contract: `docs/contracts/milestone6-physics.md`; choices made: item 9 of "Needs your review" in PROGRESS.md.
- The look of Strings is the one the game is meant to have (VISION.md): `src/render/sky.ts` behind the scene, thin lines with `FatLines({ glow })`, where the brighter piece counts, so joints do not show.
- Strings has four scenes behind one mode: moving string (exact, metres), vibrations, hidden circle (radius in string lengths), hidden shape (no challenge there, so the tab "Challenges" is left out).
- `Mode.intro`: a film that opens a mode on the first visit (`src/modes/strings/intro/`). While it plays the clock of the scene waits and it gets all keys; a link, an example from Learn or another scene ends it. Its sizes are real, its looks made up.
- `Mode.note`: one sentence about a whole mode that stays on screen below the playback bar (Strings: not confirmed by any experiment, as the brief demands).
- Keys: `onKey` in `src/app/app.ts` lists the global letters; a mode gets a key first (except `H` and `?`), so a tool on a global letter hides that function. Free: a c d e j k n o q s t u v w x y z (Strings uses t, e, o, u, x, c, a, d in single scenes).
- Learn: every built mode supplies a `learn` chapter in the registry (pages with a demo and questions); demos use `src/physics`, are flat 2D and say so.

## Agent workflow
- Contracts in `docs/contracts/` come first, whoever writes the code. Integration and UI stay in the main session.
- Now, while the usage budget is low (user, 2026-12-20; until the user says otherwise): the main session writes everything
  important (tests, solvers, integration); one Sonnet agent reviews it, makes the quick fixes, runs the tests, updates
  PROGRESS.md and commits.
- Agents for review, quick fixes and similar small jobs run on Sonnet 5.6 or newer (user, 2026-12-22): `model: "sonnet"`.
- With a normal budget: one Opus agent writes the physics tests from the contract, a second one implements the solvers without
  touching the tests, each in its own git worktree; the main session reviews and merges.
- Work marked "hardest: for Fable 5.2" in the blueprint: ask the user whether credits for it are available before starting it.
- One Vite dev server per folder (Vite refuses a second one): run browser tests against a running one with `FW_PORT=<its port>`, or give agents a worktree of their own.
- Name models by family (Opus, Sonnet) in instructions and agent calls, so they always mean the newest version.
- Debug hook in the running app: `window.__fieldwork` (enter/home/preset/challenge/serialize/memory …),
  used by the Playwright specs.

