# WebGPU Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status: done on 2026-12-22 for the Mac** (Linux benchmarks: the user, later). The checkboxes below were not ticked one by one;
> this note and the log (`docs/progress-log.md`, 2026-12-22) are the record. The user confirmed the switch on 2026-12-22 after a trial
> (`wip/webgpu-trial`), so the branch also contains `main` up to 71f347d, and the baseline was that commit, not c34d552.
>
> What was done differently, and why:
> - **Lines:** an own TSL material (`src/render/lines.ts`), not `Line2NodeMaterial`, which paints over other transparent things.
> - **No `gpuTimes()`:** three.js adds up overlapping passes, so the sums are not frame times.
> - **Dots:** instanced quads with an own material (`src/render/dots.ts`), shared by the beam, the tracers, Matrices and the previews.
> - **NaN guard of the beam:** a bound on |u| instead of a NaN test, because WGSL may assume there is no NaN.
> - **Tests on the real GPU:** on a Mac Playwright uses `channel: 'chromium'` with Metal. The software adapter stays for other systems.
> - **Message without WebGPU:** no mention of a desktop app, since there is none yet.
> - **Approaches not taken:** three.js's WebGL2 fallback (cannot run the compute shaders, twice the testing) and both renderers side
>   by side (two versions of every solver to keep correct).

**Goal:** FIELDWORK renders and computes with WebGPU (Three.js `WebGPURenderer`, TSL) instead of WebGL2 (GLSL), with
the same visuals, the same GPU cross-checks and the same behaviour as before.

**Architecture:** One renderer for the whole app, `WebGPURenderer` from `three/webgpu`, initialised before the first
frame. Every custom shader becomes a TSL node material; the GPGPU passes (render-to-texture ping-pong) become compute
shaders on storage buffers. Public APIs of the GPU and render modules stay the same apart from the renderer type, so
modes and the UI barely change. The port is behaviour-preserving: no new features except a WebGPU-missing message,
device-loss handling and a GPU-timing debug hook.

**Tech Stack:** TypeScript (strict), Three.js r0.187 (`three/webgpu`, `three/tsl`, node-material addons), Vite,
Vitest, Playwright (headless Chromium with SwiftShader WebGPU).

**Spec:** the user's decision of 2026-12-18 ("let's just do the switch now") and `docs/plans/game-engine-blueprint.md`
section 7.3 (what the move costs, what Three.js offers). Feasibility checked on 2026-12-18 by the main session:
headless Playwright Chromium gets a WebGPU device (SwiftShader fallback adapter, compute and `timestamp-query`
work) only with `--enable-unsafe-webgpu`; Electron 45.8.2 (Chromium 156) gets WebGPU on the user's Mac (Apple,
`metal-3`, compute and `timestamp-query` work).

**Branch / worktree:** `webgpu` in `.claude/worktrees/webgpu`, from `main` at c34d552.

## Global Constraints
- Read `CLAUDE.md`, then `docs/plans/game-engine-blueprint.md` 7.3, then this plan. Read the installed Three.js
  sources for the exact current API (`node_modules/three/build/three.webgpu.js`, `three.tsl.js`,
  `node_modules/three/examples/jsm/tsl/`, `examples/jsm/lines/webgpu/`); r0.187 has both `PostProcessing` and
  `RenderPipeline`: use whichever the source does not mark deprecated.
- Work only in `/Users/peterpeer/Desktop/complex_sim/.claude/worktrees/webgpu`; start every shell command with
  `cd /Users/peterpeer/Desktop/complex_sim/.claude/worktrees/webgpu &&`. `node_modules` is a symlink: never commit it;
  stage files by name, never `git add -A`. Commit on `webgpu` only; never push, switch branches or change git config.
  End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't edit `PROGRESS.md`,
  `CLAUDE.md`, `PROMPT.md`, `VISION.md` or the blueprint (the main session updates them at the end).
- Imports: `import * as THREE from 'three/webgpu'` and TSL from `'three/tsl'` in every file under `src/`; no
  `from 'three'` imports remain (types included), so no class exists twice.
- WebGPU is required: no WebGL2 fallback backend. After `await renderer.init()`, if
  `renderer.backend.isWebGPUBackend !== true` or `navigator.gpu` is missing, show the WebGPU-missing message instead of
  the app.
- No GLSL remains in `src/` at the end (`grep -rni "glsl\|ShaderMaterial\|WebGLRenderer\|WebGLRenderTarget" src/`
  prints nothing). Shaders are TSL; raw WGSL only through TSL's `wgslFn` where TSL cannot express the code, with a
  comment saying why.
- The public APIs of `GpuSwarm`, `FlowTracers`, `FieldSampler` (`src/gpu/`), `Post`, `FatLines`, `makeFloorGrid`
  (`src/render/`) keep their names, parameters and return types; only `THREE.WebGLRenderer` becomes
  `THREE.WebGPURenderer`. Constants keep their values: `MAX_SWARM_GUNS = 4`, `MAX_SUBSTEPS = 64`,
  `MAX_FIELD_CHARGES = 16`, `MAX_FIELD_WIRES = 8`, the 480-substep-per-frame beam cap.
- GPU numerics stay float32 and are cross-checked against the float64 CPU code exactly as now
  (`tests/gpu/errorModel.ts`). Never loosen a tolerance. Where a WGSL built-in has a different accuracy than its
  GLSL ES 3.0 counterpart (WGSL spec, "Floating Point Accuracy"), re-derive that term and cite the spec section in the
  comment; any other failure is a kernel bug to fix.
- Behaviour-preserving, judged against `main` (c34d552): screenshots within the noise floor of two baseline runs
  against each other; the 33 "visibly changes" fractions of `tests/e2e/controls.spec.ts` equal the baseline's to three
  decimals; GPU memory after 1 and 21 mode switches equal.
- Playwright: every agent uses its own `FW_PORT` (5211–5215) and runs only the specs it needs; headless Chromium
  renders WebGPU on SwiftShader (CPU), so it is slow. Stop only processes you started.
- Before every commit: `npx tsc --noEmit` clean and `npm test` (314 tests) green. DIN 1302 notation in comments and
  UI strings. No subagents.

## Review Focus
1. A browser without WebGPU (or with WebGPU off) must show a readable message, not a blank page or a console error.
   → Task 1, test `webgpu-missing message`.
2. Mode switching must not leak storage buffers, compute pipelines or render targets, which WebGL's
   `renderer.info.memory` never counted. → Task 3, the leak test counts them.
3. A GPU device loss (laptop sleep, driver reset) must show a message with a reload button, not a frozen canvas.
   → Task 3, test `device loss shows the reload message`.
4. Resizing the window or changing the device pixel ratio mid-scene must keep the image sharp and unstretched, with no
   console errors (WebGPU reconfigures the canvas context). → Task 3, test `resize keeps the canvas size`.
5. An async readback (`read()`, `sample()`) still pending when its mode exits must resolve or reject quietly, never
   throw into the console. → Task 2, test `read after dispose is quiet`.

---

### Task 1: WebGPU renderer, field kernels and the GPU check harness

**Files:**
- Modify: `src/main.ts` (WebGPU detection and message), `src/app/app.ts` (renderer creation, async init, render
  targets, `memory()` debug call), `src/modes/mode.ts` (renderer type), `playwright.config.ts`
  (`--enable-unsafe-webgpu` added to the existing launch args).
- Modify: `src/gpu/gpgpu.ts` (compute helpers on storage buffers replace `ComputePass`, `createFloatTarget`,
  `readRows`, `gpuFinished`; the hash, LUT and grey-ramp helpers become TSL), `src/gpu/fieldsGLSL.ts` → rename to
  `src/gpu/fieldsTSL.ts` (the field library as TSL functions; `FieldUniforms`, `createFieldUniforms`,
  `packFieldUniforms` keep their roles), `src/gpu/fieldSampler.ts`, `src/render/floorGrid.ts`.
- Modify: `src/gpu/check.ts`, `src/gpu/checkCases.ts`, `gpu-check.html` (harness on `WebGPURenderer`),
  `tests/gpu/harness.ts` (drop the WebGL-only "GPU stall due to ReadPixels" filter if it no longer occurs; keep the
  rule that nothing else is filtered).
- Test: `tests/gpu/fields.spec.ts`, `tests/gpu/floorGrid.spec.ts` (unchanged assertions), new
  `tests/e2e/webgpu.spec.ts`.

**Interfaces:**
- Produces: `App.renderer: THREE.WebGPURenderer`; `ModeContext.renderer: THREE.WebGPURenderer` (`src/modes/mode.ts`);
  in `src/gpu/gpgpu.ts` the storage and compute helpers Task 2 builds on (choose names; document them in the file
  header); `src/gpu/fieldsTSL.ts` exports `fieldE(p)` and `fieldB(p)`, usable inside TSL `Fn`s and fed by `FieldUniforms`.
- Consumes: nothing new.

- [ ] **Step 1: Write the failing test `webgpu-missing message`** in `tests/e2e/webgpu.spec.ts`: with
  `page.addInitScript(() => { Object.defineProperty(navigator, 'gpu', { value: undefined }); })`, open `/` and
  expect the text `FIELDWORK needs WebGPU` to be visible, no canvas, and no console errors (use `watchConsole`).
- [ ] **Step 2: Switch the harness and config first:** add `--enable-unsafe-webgpu`; make `src/gpu/check.ts` create a
  `WebGPURenderer` and `await renderer.init()`. Run `FW_PORT=5211 npx playwright test tests/gpu/fields.spec.ts
  tests/gpu/floorGrid.spec.ts`. Expected: FAIL (the field kernels and floor grid are still GLSL).
- [ ] **Step 3: Port** `gpgpu.ts`, the field library, `FieldSampler` and the floor grid to TSL / compute. The floor
  grid shades from the plane's own coordinates, as now.
- [ ] **Step 4: App renderer:** `src/app/app.ts` creates `new THREE.WebGPURenderer({ antialias: true })` (keep the
  current options that still exist), awaits `init()` before the first frame (construct the app through an async
  factory called from `main.ts`), turns `portalTarget` into `THREE.RenderTarget` (`HalfFloatType`, `samples: 4`).
  `main.ts` shows exactly `FIELDWORK needs WebGPU, which this browser does not provide. It runs in current Chrome,
  Edge and Safari, and in the desktop app.` when `navigator.gpu` is missing or the backend is not WebGPU.
- [ ] **Step 5: Verify:** `npx tsc --noEmit` clean, `npm test` 314/314, the two GPU specs and
  `tests/e2e/webgpu.spec.ts` pass. Other e2e specs may still fail at runtime because view shaders are ported in
  Task 3; say so in the report.
- [ ] **Step 6: Commit** (files by name).

### Task 2: Boris swarm and flow tracers as compute shaders

**Files:**
- Modify: `src/gpu/gpuSwarm.ts`, `src/gpu/flowTracers.ts` (and `src/gpu/gpgpu.ts` only to add helpers).
- Test: `tests/gpu/boris.spec.ts`, `tests/gpu/emission.spec.ts`, `tests/gpu/reversal.spec.ts`,
  `tests/gpu/tracers.spec.ts`, `tests/gpu/leaks.spec.ts` (unchanged assertions); new test in
  `tests/gpu/readAfterDispose.spec.ts` (or a case inside `check.ts` with its spec).

**Interfaces:**
- Consumes: Task 1's storage/compute helpers in `src/gpu/gpgpu.ts`, `fieldE`/`fieldB` from `src/gpu/fieldsTSL.ts`,
  `THREE.WebGPURenderer`.
- Produces: `GpuSwarm` and `FlowTracers` with their current public methods (`step`, `update`, `read`, `reset`,
  `setFields`, `setGuns`, `setPointSize`, `setQuality`, `dispose`, …) unchanged.

- [ ] **Step 1: Write the failing test `read after dispose is quiet`:** in the harness, start `swarm.read(16)` and
  `tracers.read(16)`, call `dispose()` before awaiting, then await both; expected: each promise resolves (possibly to
  an empty array) or rejects with an error the caller catches, and the page logs no console error or page error.
- [ ] **Step 2: Run** `FW_PORT=5212 npx playwright test tests/gpu` and record which specs fail (expected: boris,
  emission, reversal, tracers, leaks, the new test).
- [ ] **Step 3: Port** the Boris step and the emission/load pass, then the tracers, to compute shaders on storage
  buffers. Port the hash exactly (emission statistics depend on it). WebGPU has no point size: draw particles as
  instanced sprites (e.g. `SpriteNodeMaterial` / `PointsNodeMaterial` with a size node reading the storage buffer) so
  `setPointSize(px)` keeps its meaning in screen pixels. Readback through the renderer's async buffer read.
- [ ] **Step 4: Verify:** all of `tests/gpu` green (68 existing + the new test), `npx tsc --noEmit` clean,
  `npm test` 314/314.
- [ ] **Step 5: Commit.**

### Task 3: View layer, leaks, device loss and the baseline comparison

**Files:**
- Modify: `src/render/post.ts` (bloom through the node post-processing pipeline and `BloomNode`), `src/render/lines.ts`
  (`Line2NodeMaterial` with the WebGPU `LineSegments2`), `src/modes/vectors/vectorsView.ts` (isosurface glow
  material), `src/modes/home/home.ts` (portal materials), `src/modes/home/previews.ts` (preview materials),
  `src/app/resources.ts` (node materials' textures and storage buffers tracked and disposed), every remaining file
  under `src/` that still imports `'three'` (switch to `'three/webgpu'`), `src/app/app.ts`
  (`memory()` counts, device-loss handler, `gpuTimes()` debug call), `tests/e2e/helpers.ts` (the `memory()` type).
- Test: `tests/e2e/smoke.spec.ts` (leak test counts storage buffers and pipelines), new tests in
  `tests/e2e/webgpu.spec.ts`; all of `tests/e2e`.

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `window.__fieldwork.memory(): { geometries: number; textures: number; programs: number; buffers: number }`
  (`programs` = render plus compute pipelines the renderer holds, `buffers` = storage/attribute buffers; take them from
  `renderer.info` and the backend, documented in the code); `window.__fieldwork.gpuTimes(): { render: number; compute:
  number }` in ms for the last frame, from `trackTimestamp: true` (0 where the adapter lacks `timestamp-query`);
  `window.__fieldwork.loseDevice(): void` (test-only: destroys the GPU device).

- [ ] **Step 1: Write the failing tests** in `tests/e2e/webgpu.spec.ts`:
  - `device loss shows the reload message`: enter Vectors, call `__fieldwork.loseDevice()`, expect the text
    `The GPU was reset` and a `Reload` button within 5 s, and no uncaught page error.
  - `resize keeps the canvas size`: enter Vectors, resize the viewport 1600×900 → 900×700 → 1600×900, after each
    expect `canvas.width === Math.round(clientWidth · devicePixelRatio · renderScale)` (read `renderScale` from the
    quality state) and no console errors.
  - `gpu timing is reported`: after 60 frames in Vectors, `gpuTimes()` returns finite numbers ≥ 0 and `render > 0`
    (SwiftShader exposes `timestamp-query`).
  - In `smoke.spec.ts`, the leak test also expects `after.buffers === base.buffers`.
- [ ] **Step 2: Baseline:** create a baseline worktree from `main` (c34d552) at
  `.claude/worktrees/webgpu-baseline` (symlink `node_modules`), run its `npm run shots` and its controls spec with
  `FW_PORT=5214` twice to measure the noise floor (as in `PROGRESS.md`, "Task 6, checked against the baseline").
- [ ] **Step 3: Port** the remaining view materials, post-processing and lines; add the device-loss handler (message
  `The GPU was reset. Reload to continue.` with a `Reload` button) and the debug calls.
- [ ] **Step 4: Verify:** `FW_PORT=5213 npm run test:e2e` all green (18 existing + 3 new); `npm run test:gpu` green;
  `npm run build` succeeds; screenshots of the branch against the baseline within the noise floor (look at every
  shot; report any difference with its cause); the 33 controls fractions equal to three decimals; memory after 1 and
  21 switches equal. `grep -rni "glsl\|ShaderMaterial\|WebGLRenderer\|WebGLRenderTarget" src/` and
  `grep -rn "from 'three'" src/` print nothing.
- [ ] **Step 5: Remove the baseline worktree** you created (`git worktree remove`, after removing its `node_modules`
  link) and **commit.**
