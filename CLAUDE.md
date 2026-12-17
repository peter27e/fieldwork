# FIELDWORK

Interactive physics and math sandbox. The full brief is `PROMPT.md`; read it before changing behaviour.

## Commands
- `npm run dev`: dev server (http://localhost:5173)
- `npm test`: physics and unit tests (Vitest, node)
- `npm run typecheck`: TypeScript strict check
- `npm run build`: typecheck + production build into `dist/`
- `npm run test:gpu`: CPU-vs-GPU cross-checks in headless Chromium (Playwright)
- `npm run test:e2e`: end-to-end checks (console errors, GPU leak loop, screenshots)
- `npm run shots`: screenshots of every scene into `shots/` (git-ignored); open and look at them

## Layout
- `src/physics/`: pure TypeScript, float64, no imports from outside `src/physics/` (enforced by `tests/unit/layering.test.ts`)
- `src/gpu/`: GLSL versions of heavy solvers, cross-checked against `src/physics/` on small cases
- `src/render/`: shared Three.js helpers (bloom, colour maps, lines, typography)
- `src/app/`: loop, router, transitions, quality manager, GPU resource tracker
- `src/modes/`: one folder per mode, each implementing the `Mode` interface in `src/modes/mode.ts`
- `src/ui/`: shared interface (plain TypeScript + small signals store, no framework)
- `tests/physics/`, `tests/unit/`: Vitest; `tests/gpu/`, `tests/e2e/`: Playwright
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
- Sound deferred to the polish milestone (listed there in PROMPT.md).
- Vectors stretch goal (2D potential flow) deferred; not part of milestone 1.
- Vectors time: dt = 0.25 natural units ≈ 8.34 ps, 3000 steps per real second at 1× (≈ 25 ns/s).
  Single test particles: CPU float64 Boris. Beams from guns: GPU float32 Boris (`src/gpu/`), capped
  at 480 substeps per frame; past that the beam lags the clock and the diagnostics say so.
  Reverse runs test particles backwards exactly; beams pause (emission and removal are irreversible).
- Field lines, equipotentials and the Gauss/Ampère integrals run in a Web Worker
  (`src/modes/vectors/fieldWorker.ts`) so dragging stays smooth.
- Flow tracers are labelled an illustration (direction only), never presented as particles.

## Agent workflow
- Contracts in `docs/contracts/` first; an independent agent writes the physics tests from them, a second
  agent implements the solvers without touching the tests. Integration, UI and review stay in the main session.
- Debug hook in the running app: `window.__fieldwork` (enter/home/preset/challenge/serialize/memory …),
  used by the Playwright specs.

## Status / next steps (paused 2026-12-17, milestone 1 in progress)
Main (`main`) holds the app shell, UI kit, home screen with six portal previews, and the full Vectors
mode code (view, field worker, editing, presets, challenges, slice overlay) plus e2e specs. It does NOT
compile yet: the physics solvers (`src/physics/**` except `core/vec3.ts` and `vectors/types.ts`),
`src/render/colormaps.ts` and `src/gpu/*` are missing.

Open branches (agent worktrees under `.claude/worktrees/`, nothing committed on either yet):
- `worktree-agent-aba163bcc7ebbed56`: physics tests from `docs/contracts/milestone1-physics.md`.
  Uncommitted files exist in the worktree (`tests/physics/{core,vectors,previews}/*.test.ts`,
  `tests/physics/helpers.ts`, `tests/unit/colormaps.test.ts`) and may be incomplete; the agent had not
  reported back. Review them (every tolerance needs a derivation comment), commit on the branch, merge.
- `worktree-agent-a381ce75a1bb2c5bf`: GPU layer (`src/gpu/`: fieldsGLSL, gpuSwarm, flowTracers, gpgpu,
  emission, fieldSampler, check harness; `gpu-check.html`; `tests/gpu/`). Uncommitted and unfinished;
  delete its scratch files (`_rp.html`, `probe.json`, `probe.png`, `tests/gpu/_*.spec.ts`) before merging.

Remaining order of work:
1. Finish/review the physics tests; merge the test branch into `main`.
2. Solver agent (worktree): implement `src/physics/**` and `src/render/colormaps.ts` against the
   contract until `npm test` passes, without editing tests. Report any test believed wrong instead.
3. Finish/merge the GPU branch. Align `vectorsMode.ts` with its real API: `GpuSwarm(renderer,
   { side, lut })`, `setFields`, `setGuns`, `step(n, dt)`, `reset`, `points`, `setQuality`, `count`,
   `speedRange()`; `FlowTracers(renderer, { count })`, `setFields`, `setField`, `update`, `points`.
4. `npm run typecheck`, `npm test`, `npm run test:gpu`, `npm run test:e2e`; fix until green.
5. `npm run shots`; look at every screenshot in `shots/`, fix visual problems, repeat.
6. Commit, show the test output to the user, explain how to try it (`npm run dev`), ask for an fps
   reading, wait for feedback before milestone 2.
