# Vision alignment (Vectors) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split Vectors mode into a headless simulation (`VectorsSim`) that runs, answers "what is the
field / force here?" and judges challenges with no view, DOM, camera, worker or quality signal, plus a
view that is a `THREE.Group` placed by a region, so a later first-person game can reuse it.

**Architecture:** A new `src/modes/vectors/sim/` folder holds everything pure (scene model, presets,
CPU particles, field computation, region maths, `VectorsSim`); a layering test keeps it free of
Three.js, DOM, `ui/` and `app/`. `VectorsMode` becomes the adapter: it owns the camera, OrbitControls,
the `THREE.Scene`, the field worker, pointer editing, selection, palette rules, UI specs and
persistence of passed challenges, and turns all of them into calls on the sim. `VectorsView` builds a
`THREE.Group` (`root`) placed by the sim's region and owns every visual (GPU beam, tracers, slice,
labels).

**Tech Stack:** TypeScript (strict), Three.js 0.187, Vitest (Node), Playwright (headless Chromium).

**Spec:** `docs/plans/vision-alignment.md` (approved proposal, items 1–6 and 8) and `VISION.md`
(points 1–6 and "Visible or not").

## Global Constraints

- No behaviour change: all suites must stay green, and screenshots before and after must match.
- Don't over-engineer: use the simplest structure that keeps the options open; add no feature that only the future game would need.
- The `Mode` interface from PROMPT.md stays; only what sits behind it changes.
- Never loosen a tolerance; every tolerance has a comment deriving it. Don't change existing assertions (moving an import path or adapting `tests/unit/vectorsHarness.ts` is allowed and must be listed in the commit message).
- Saved scenes and share links stay format `v: 1` and keep loading.
- DIN 1302 notation in all UI strings.
- Before every commit: `npx tsc --noEmit` clean and `npm test` green; update `PROGRESS.md`. End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Baseline for "no behaviour change": the run on untouched `main` (3a6521b) in `.claude/worktrees/baseline`, including its `shots/`.

## Review Focus

1. A region that is not the identity (moved or scaled): picking, dragging, placing and the probe must still land under the cursor. Test in Task 4 (group transform = `toWorld`).
2. A share link or JSON file saved before the refactor must load and re-save unchanged. Test in Task 2 (v1 round-trip).
3. A worker reply that arrives after a preset load, reset or challenge switch must not judge the new scene. Covered by the existing `vectorsJudging` tests, which must pass unchanged.
4. Window resize after the camera moved into the mode: no stretched picture, lines keep their pixel width. Test in Task 4 (`resize` sets the aspect).
5. Repeated mode switching must not leak GPU memory now that the view owns the beam, tracers and slice. Covered by `tests/e2e/smoke.spec.ts` (leak loop) in Task 6.

---

### Task 1: `sim/` folder and its layering rule

**Files:**
- Move (git mv): `src/modes/vectors/{model,presets,particlesSim,fieldCompute}.ts` → `src/modes/vectors/sim/`
- Modify: every importer (`vectorsMode.ts`, `vectorsView.ts`, `sliceOverlay.ts`, `fieldWorker.ts`, `tests/unit/*.ts` import paths only)
- Test: `tests/unit/layering.test.ts`

**Interfaces:**
- Produces: the rule "a file under `src/modes/<mode>/sim/` imports only from `src/physics/` and from its own `sim/` folder, and no package". Later modes follow it.

- [ ] **Step 1: Write the test.** Add `it('src/modes/*/sim imports only src/physics and its own sim folder', …)` to `layering.test.ts`, reusing `listTs` and `importRe`; offenders are listed as `<file> imports '<spec>'`. `expect(offenders).toEqual([])`. It must also fail on a package import (check by temporarily adding `import 'three'` to a sim file, then remove it).
- [ ] **Step 2: Move the four files** with `git mv`, fix import paths. No code changes.
- [ ] **Step 3: Run** `npx tsc --noEmit && npm test`. Expected: clean, 301 tests pass.
- [ ] **Step 4: Commit** "Vectors: pure sim/ folder with a layering rule".

### Task 2: `VectorsSim`, headless

**Files:**
- Create: `src/modes/vectors/sim/vectorsSim.ts`
- Modify: `src/modes/vectors/vectorsMode.ts` (delegates), `tests/unit/vectorsHarness.ts`
- Test: `tests/unit/vectorsSim.test.ts`

**Interfaces:**
- Produces (in `vectorsSim.ts`):
  - `export const DT = 0.25; export const STEPS_PER_SECOND = 3000;` (moved from the mode, comments kept)
  - `export interface FieldSample { E: Vec3; B: Vec3; phi: number }`
  - `export interface Integrals { flux: FieldResponse['flux']; circulation: FieldResponse['circulation'] }`
  - `export interface SimState { objects: VObject[]; constants: Constants; challenge: string | null }`
  - `export class VectorsSim`, constructor `(events: { passed?(id: string): void } = {})` (Task 3 adds the region parameter in front). Public members:
    - state: `objects: VObject[]`, `k: Constants`, `get src(): FieldSources`, `revision: number`, `sims: Map<string, SimParticle>`, `stopAt: Map<string, number>`, `stepIndex: number`, `cyc` (lap timer), `challenge: string | null`, `passed: Set<string>`, `progress: string`
    - editing: `find(id: string | null): VObject | undefined`, `changed(): { fieldsChanged: boolean; relaunched: boolean }` (today's `touch()` minus GPU/view work; call after any mutation of objects or `k`), `load(objects: VObject[]): void` (today's `setObjects` minus view settings and selection), `full(kind: VKind): boolean` (no toast; the mode toasts), `add(o: VObject): boolean`, `remove(id: string): void`, `duplicate(id: string): VObject | null`
    - time: `step(dir: 1 | -1): boolean` (false when reversing at step 0), `reset(): void`, `time(): number`, `checkEnergies(): void` (today's every-6th-frame loop)
    - queries: `fieldAt(p: Vec3): FieldSample`, `forceOn(q: number, v: Vec3, p: Vec3): Vec3` (q·(E + v×B), natural units)
    - challenges: `startChallenge(id: string): ChallengeSetup | null` (loads its objects, returns view and palette for the mode), `endChallenge(): void`, `setIntegrals(revision: number, r: Integrals): void`, `judge(): void` (today's `judgeField`; the mode skips it while dragging, as now)
    - persistence: `serialize(): SimState`, `deserialize(s: unknown): void` (today's validation: `validObject`, `positive`)
  - The mode keeps: view settings, selection, palette restriction (`palIds`), `resp` for display, `localStorage` of passed challenges, toasts, commits, GPU sync. Its `serialize()` still returns `{ v: 1, objects, view, constants, challenge, palette }`.
- Harness: `priv` becomes a proxy that reads and writes a member on the sim if the sim has it, else on the mode, so `h.priv.sims`, `h.priv.cyc`, `h.priv.objects`, `h.priv.src`, `h.priv.selected`, `h.priv.view` keep working with no test-file change.

- [ ] **Step 1: Write the failing tests** in `vectorsSim.test.ts` (none uses `inert` or the harness):
  - `runs with no view, worker or DOM`: `new VectorsSim()`, `load([uniformB along +y with magnitude 0.01, electron at origin along +x, β = 0.01])`, 1000 × `step(1)`; the position moved, and `| |u| − |u₀| | / |u₀| ≤ 1e-12` (Boris rotation preserves |u| in a pure B field; round-off ≈ 4 ulp per step · 1000 steps ≈ 9e-13).
  - `fieldAt is the physics functions`: two charges and a wire; `toEqual` `electricField`, `magneticField`, `electricPotential` at `[1, 2, -3]`.
  - `forceOn is q·(E + v×B)`: uniform E = (1, 0, 0), B = (0, 0, 2), q = −1, v = (0, 0.5, 0) → `toEqual([-2, 0, 0])`.
  - `caps`: `add` of a 17th charge returns false and adds nothing.
  - `passed event`: `startChallenge('null')` (fixed +2 nC at (−3, 0, 0), target at (2, 0, 2)); `add` +2 nC, radius 0.25, at the mirror point (7, 0, 4), `changed()`, `judge()` twice → `events.passed` called exactly once, with `'null'` (the two fields cancel at the target up to rounding; clearance 5.4 cm > 0.75 cm).
  - New file `tests/unit/vectorsPersistence.test.ts`, `a v1 scene round-trips`: a fixed `v: 1` scene literal (two charges, wire, surface, full `DEFAULT_VIEW`, constants {eps0: 1, c: 1}, challenge null, palette null) → `mode.deserialize(x); expect(mode.serialize()).toEqual(x)`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/vectorsSim.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `VectorsSim`** by moving code out of `VectorsMode` (no rewrites of the physics or judging logic); make the mode delegate; adapt the harness.
- [ ] **Step 4: Run** `npx tsc --noEmit && npm test`. Expected: all pass, existing test files unchanged.
- [ ] **Step 5: Commit** "Vectors: VectorsSim runs headless; the mode is its adapter".

### Task 3: A region instead of the global `BOUNDS`

**Files:**
- Create: `src/modes/vectors/sim/region.ts`
- Modify: `sim/model.ts` (remove `BOUNDS`), `sim/vectorsSim.ts`, `vectorsMode.ts`, `vectorsView.ts`, `sliceOverlay.ts`
- Test: `tests/unit/vectorsSim.test.ts`

**Interfaces:**
- Produces (in `region.ts`):
  - `export interface Region { center: Vec3; halfSize: number; worldPerCm: number }` — `center` in world units, `halfSize` in cm (the sim's local cube is ±halfSize around its origin), `worldPerCm` a named visual scale (world units per physical cm; never used inside a solver).
  - `export const SANDBOX_REGION: Region = { center: [0, 0, 0], halfSize: 12, worldPerCm: 1 }`
  - `toLocal(r: Region, world: Vec3): Vec3` = (world − center)/worldPerCm; `toWorld(r: Region, local: Vec3): Vec3`; `insideRegion(r: Region, p: Vec3): boolean` (|pᵢ| ≤ halfSize, local); `clampToRegion(r: Region, x: number): number` (to ±(halfSize − 0.2), today's `clampB`)
- `VectorsSim` constructor becomes `(region: Region = SANDBOX_REGION, events = {})`, `readonly region`, plus `fieldAtWorld(world: Vec3): FieldSample`.
- Every former `BOUNDS` use reads `region.halfSize`: particle stop, clamping, worker `bounds`, view grid/box/arrows/wire length/trail clipping, slice extent, `GpuSwarm` and `FlowTracers` `bounds` option (now passed explicitly instead of their default 12).

- [ ] **Step 1: Write the failing tests:**
  - `toLocal / toWorld`: region `{ center: [100, 0, -50], halfSize: 12, worldPerCm: 0.01 }`, `toLocal(r, [100.05, 0, -50])` → x `toBeCloseTo(5, 10)` (100.05 carries ≤ 1 ulp(100) ≈ 1.4e-14 of rounding, ÷ 0.01 → 1.4e-12); `toWorld(toLocal(p))` ≈ p to the same bound.
  - `fieldAtWorld` at the world image of local `[1, 2, -3]` `toEqual`s `fieldAt([1, 2, -3])` within that bound.
  - `a particle stops at the region's edge`: region halfSize 2; electron from origin along +x at β = 0.1 with no fields stops after `ceil(2 / (0.1 · DT))` ± 1 steps, and `stopAt` holds it.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** `region.ts` and replace every `BOUNDS` (`grep -rn BOUNDS src/modes` must return nothing; `src/gpu/checkCases.ts` keeps its own test constant).
- [ ] **Step 4: Run** `npx tsc --noEmit && npm test`. Expected: all pass.
- [ ] **Step 5: Commit** "Vectors: the sim runs in a region (centre, half-size, world units per cm)".

### Task 4: The view is a group; camera, probe and placement go through world points

**Files:**
- Modify: `vectorsView.ts`, `vectorsMode.ts`, `tests/unit/vectorsHarness.ts`
- Test: `tests/unit/vectorsView.test.ts` (new), `tests/unit/vectorsSim.test.ts`

**Interfaces:**
- `VectorsView`:
  - constructor `(ctx: { renderer: THREE.WebGLRenderer; overlay: HTMLElement }, region: Region)`; `readonly root: THREE.Group` with `root.position = center`, `root.scale = worldPerCm`; it owns and adds to `root` the GPU beam (`swarm`), flow tracers (`tracers`), slice (`slice`) and trap sphere, and disposes them.
  - `pick(ray: THREE.Ray, preferSurface?: boolean): Pick | null` (`Pick.point` in local cm), `planePoint(ray: THREE.Ray, h: number): Vec3 | null` (local plane y = h), `updateLabels(camera: THREE.Camera, width: number, height: number)`, `resize(width: number, height: number, dpr: number)` (line resolution only).
  - Removed: `scene`, `camera`, `controls`, `render()`, `ray()`, `addToScene()`.
- `VectorsMode` owns `scene: THREE.Scene` (with `view.root`), `camera` (same settings: fov 42, near 0.05, far 400, position (15, 13, 19)), `controls` (same OrbitControls settings), and `render()` does `controls.update(); view.updateLabels(…); ctx.post.render(scene, camera)`. It builds rays from the pointer; drag maths runs in world space with anchors converted by `toWorld`, results by `toLocal` (positions) and `÷ worldPerCm` (lengths: handle speed, bump amplitude).
- Probe: `pixel → ray → view.pick / view.planePoint → local point → sim.fieldAt(local)`; formatting stays in the mode. Placement: same path into `sim.add`.

- [ ] **Step 1: Write the failing tests:**
  - `vectorsView.test.ts` / `the root group maps like toWorld`: a `THREE.Group` set up by the view's exported `placeRoot(group: THREE.Group, r: Region)` with region `{ center: [3, -2, 7], halfSize: 12, worldPerCm: 2.5 }`; `group.updateMatrixWorld(); group.localToWorld(v)` equals `toWorld(r, v)` for v = (1, 2, −3) to 1e-12 (a few ulp of numbers ≤ 15).
  - `vectorsView.test.ts` / `resize sets the camera aspect` (uses the harness): `mode.resize(800, 400)` → `priv.camera.aspect === 2`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**; harness gives the view stand-in `{ slice: { legend: null }, eRange, bRange, swarm: { count: 0 } }` overrides as needed.
- [ ] **Step 4: Run** `npx tsc --noEmit && npm test`, then `FW_PORT=5211 npx playwright test tests/e2e/smoke.spec.ts tests/e2e/challenges.spec.ts tests/e2e/controls.spec.ts`. Expected: all pass (controls: same 33 changed fractions as the baseline log).
- [ ] **Step 5: Commit** "Vectors: the view is a THREE.Group; the mode owns camera and controls; probe and placement use world points".

### Task 5: Quality passed in

**Files:**
- Modify: `vectorsView.ts`, `vectorsMode.ts`

**Interfaces:**
- `export interface VectorsDetail { simScale: number; isoResolution: number }`; `view.setDetail(d: VectorsDetail)` (beam and tracer counts); the mode maps the app's quality signal to it (`isoResolution`: 96 if simScale ≥ 2, 72 if ≥ 1, else 52, as now) and puts `isoResolution` into worker requests. Neither the sim nor the view reads `ctx.quality`.

- [ ] **Step 1: Implement** (pure move; covered by existing tests and the leak loop).
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test` and `grep -n quality src/modes/vectors/vectorsView.ts src/modes/vectors/sim/*.ts` (expected: no `ctx.quality`).
- [ ] **Step 3: Commit** "Vectors: quality comes in as detail settings".

### Task 6: Verify against the baseline, up-close shot, readiness note

**Files:**
- Modify: `tests/e2e/screenshots.spec.ts`, `PROGRESS.md`, `CLAUDE.md` (layout: `sim/` rule)

- [ ] **Step 1:** Add one screenshot `26-up-close.png`: default scene, camera 0.8 cm from the +2 nC charge looking at the −2 nC charge (set through a debug call the spec already has, or `__fieldwork` if needed — add no new hook if an existing one works).
- [ ] **Step 2: Run** the full suites: `npx tsc --noEmit`, `npm test`, `npm run test:gpu`, `npm run test:e2e`, `npm run build`. Expected: all green; compare counts with the baseline log.
- [ ] **Step 3:** Compare every shot in `shots/` with the baseline's `shots/` (pixel difference per image; any image that differs beyond the animated parts — tracers, beam — gets opened and looked at). Open `26-up-close.png` and record what holds up and what does not (item 6: record only, fix only if ugly).
- [ ] **Step 4:** `PROGRESS.md`: session log, Game readiness note for milestone 1 (reuse as is / hard in first person / frame time: pending the user's fps reading), repository map with `sim/`. `CLAUDE.md`: the `sim/` layering rule under Layout.
- [ ] **Step 5: Commit** "Vision alignment: verified against the baseline; up-close shot; game readiness note".
