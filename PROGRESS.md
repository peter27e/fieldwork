# Progress

## Current milestone
Milestone 1: Foundation + Vectors (see PROMPT.md). In progress; `main` does not compile yet.

## Done (on `main`)
- Scaffold: Vite, strict TypeScript, Three.js, Vitest, Playwright; layering test for `src/physics/`.
- Physics API contract: `docs/contracts/milestone1-physics.md`.
- App shell: router + share links, undo/redo, save/load JSON, fixed-step clock (1/16×–16×, reverse),
  quality manager, GPU resource tracker, bloom post pipeline, keyboard shortcuts, `window.__fieldwork` debug hook.
- UI kit (plain TS + signals): sliders, toggles, choices, formula panel (hover terms, drag numbers),
  info panel (3 depth levels), legends, diagnostics with drift bars, probe, palette, toasts.
- Home screen: six portals with live preview sims, seamless fly-in/fly-out transition.
- Vectors mode: scene model, view, field-line/isosurface/flux worker, pointer editing, 8 presets,
  6 challenges judged by the simulation, slice heat maps, explanation texts.
- e2e specs: console errors, GPU leak loop, share-link round trip, challenge solvability, screenshots.

## In progress (side branches, unfinished, unreviewed)
- `wip/physics-tests`: Vitest tests for every contract module + colour maps. Needs review (each
  tolerance must carry a derivation comment) before merging.
- `wip/gpu`: `src/gpu/` (GLSL fields, GPU Boris swarm, flow tracers, check harness), `gpu-check.html`,
  `tests/gpu/`. Unfinished; CPU cross-check not yet run.

## Known bugs / open issues
- `main` does not typecheck: `src/physics/**` solvers, `src/render/colormaps.ts` and `src/gpu/*` are missing.
- `vectorsMode.ts` assumes a GPU API (`GpuSwarm(renderer, { side, lut })`, `count`, `speedRange()`,
  `FlowTracers(renderer, { count })`) that may not match `wip/gpu`.
- Nothing has run in a browser yet: no screenshots taken, no fps reading.
- Picking prefers any object over a Gauss surface, so a long wire behind a surface wins the click.

## Decisions and why
- Plain TypeScript UI with signals, no framework: small, fast, no virtual-DOM cost next to WebGL.
- Extra `src/app/` and `src/render/` folders: keep loop/routing and shared Three.js helpers out of modes.
- Vectors natural units ε₀ = c = 1, 1 cm, 1 nC: real lab scales, so SI read-outs are genuine.
- Charges as small balls, wires with finite radius: finite fields without fake softening; meaningful ∇·E, ∇×B.
- Relativistic Boris pusher, dt ≈ 8.34 ps: exactly reversible, |v| conserved in pure B; adjustable c for "What if?".
- Beams on GPU in float32, single particles on CPU in float64: speed vs. precision, both labelled.
- Field geometry in a Web Worker: dragging stays smooth.
- Agents: contract → independent test writer → separate solver implementer, so tests aren't fitted to code.
- Commits use the GitHub no-reply email; repo is public (github.com/peter27e/fieldwork).
- PWA, sound and the 2D potential-flow stretch goal deferred to polish.

## Later (not now)
After the web version works, package it as a desktop app with Electron (.app for macOS, AppImage
for Linux). Don't build that yet.

## Exact next step
Check out `wip/physics-tests`, review and finish the tests, merge into `main`. Then start a solver
agent (worktree) to implement `src/physics/**` and `src/render/colormaps.ts` until `npm test` passes
without editing tests. Then merge `wip/gpu`, align the mode with its API, run all checks and screenshots.
