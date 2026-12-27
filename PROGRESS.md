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
**Milestone 6 (Strings) is built, reviewed and tested** (2026-12-27) and waits for the user to look at it and close it. Design approved by the user: `docs/plans/2026-12-26-strings-design.md`; physics contract: `docs/contracts/milestone6-physics.md`; choices made: item 9
of "Needs your review". The moving string has passed the user's look test (2026-12-26); vibrations, hidden circle, hidden shape, the intro and the Learn chapter are new since then. **Milestone 5 (Tensors) is done**: closed by the user on 2026-12-26. Design in
`docs/plans/2026-12-24-tensors-design.md`, log in `docs/progress-log.md`. **Milestone 4 (Relativity) is done**: closed by the user on 2026-12-24. Design in
`docs/plans/2026-12-23-relativity-design.md`, log in `docs/progress-log.md`. **Milestone 3 (saves, Quantum) is done**: closed by the user on 2026-12-23. Design in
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
  is unknown; measured 2026-12-26, see the session log: 2 to 5 ms on ultra, 0.2 ms more for each single
  particle with its trail); high and ultra took a full 60 Hz frame or more (up to 18–20 ms) for one sandbox on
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

### Game readiness (milestone 5, Tensors), as of 2026-12-24
- Reuse as is: `StressSim`, `BodySim`, `SurfaceSim` (`src/modes/tensors/sim/`) run headless in a `Region`, step, judge their challenges, save and load exactly.
- Curved ground: `Surface.hit` (ray against ground), `SurfaceSim.groundAtWorld` (the ground above the nearest point of the bare shape, its normal and curvature), `enter` / `go` / `lookBy` / `leave` (a player who stands on it, "up" is the normal of the
  ground). Walking without turning is a straightest path, so a small planet leads you back to where you started. Pulling hills up while someone stands on them works: they are lifted along.
- Bodies: `BodySim.poke` (a push at a point) and `velocityAtWorld` (speed of the body at a point, for touching it). Missing for a game: bodies that move along, fall, collide and rub.
- Stress: `stressAtWorld`, `forceOn(n, area)` ("what is the force on this patch?"), `share` (1 = it gives way). The stress is the same everywhere in the block; a bridge that bends needs an elasticity solver.
- Scales: block 10 cm, cubes 10 cm, ground 6 m across or 4 m in diameter, eyes 16 cm above it. Exaggerated only by named settings: deformation of the block (×150 for steel), arrows ω and L (cube root).
- Cost: 1.7 to 2.2 ms per frame on ultra in every preset of the three scenes (WebKit on the user's Mac, quiet GPU, running).

### Game readiness (milestone 6, Strings), as of 2026-12-27
- Reuse as is: `MotionSim`, `VibrationSim`, `CircleSim`, `ShapeSim` (`src/modes/strings/sim/`) run headless in a `Region`, step, judge their challenges, save and load exactly. Any moment can be jumped to.
- For a player among moving strings: `nearest(p)` and `nearestToRay(origin, dir)` (which spot of which string, how far), `place` and `velocityOf` (where a spot is, how fast), `totals` (energy, momentum, spin), `knock(string, spot, push, width)`.
- **Whatever acts on a string is an event of the film** (`sim/film.ts`: a string ends, others begin, exact in between). A cut or a join is one more kind of event, and nothing below has to change for it; strings with corners and with drift are in
  the solver and in the saves already. Missing: the cut itself, and a push that lasts (pulling, dragging, wind), which needs a forced solver (blueprint S1). A string does not feel the player or other strings by itself.
- For the look of the world: `src/render/sky.ts` (stars and dust), `thread.ts` (a glowing thread), `gem.ts` (a cut stone, light followed by the real laws), `balls.ts` (balls that stay round however near one comes), `FatLines({ glow })`, and films
  over 33 powers of ten in `intro/` (every level has a size and is drawn from far away and from inside).
- Up close: threads, balls, stone and the hidden shape stay smooth. The veil is a net of 384 points along the string, so from very near its edge is a chain of straight pieces.
- Scales: strings of 4 to 40 m with light at 2 m per second (scene A), of about 1 length unit elsewhere. A string of real size could never be met by a player; it stays a scene of its own or an openly exaggerated one.
- Cost on ultra (Safari's engine, 1440 × 812 @2x): 2 to 3.4 ms per frame in the four scenes, the film 1.5 to 5.5 ms.

Milestone 1 is done only when (from `PROMPT.md`):
1. All physics tests pass, and their output is shown to the user.
2. Every scene is screenshotted, the screenshots are looked at, and visual problems are fixed.
3. No console errors; no GPU memory leak over repeated mode switching.
4. Every object and slider visibly changes the simulation.
5. Every scene has an honesty badge, a legend and an info panel.
6. The user tries it (`npm run dev`), reports an fps reading, and gives feedback.

## Session log (current milestone, newest last; update on every commit)
Milestones 1 to 5: `docs/progress-log.md`. When a milestone closes, move its entries there.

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
7. Relativity (milestone 4), choices made while you were away; they stood when the user closed the milestone on 2026-12-24. Constants at the top of `flightModel.ts`, `holeModel.ts`, `massesModel.ts` in `src/modes/relativity/sim/`:
   - Warp run: light travels 20 m/s, the ship cruises at 0.95 c. "Warp strength" 0 to 3, 1 is real; other values are marked as not real. The engine stops at γ = 100, nature does not.
   - The glow of bodies and of the disk is moved into the visible range (a real disk around this hole would shine in the ultraviolet or infrared); shifts are exact relative to that.
   - Black hole: does not turn (Schwarzschild). Default mass: Sagittarius A*. Only the first, brightest picture of each clock is drawn, as a dot, without its size.
   - A falling eye takes shorter steps near the hole, so that the last moments can be watched.
   - Many masses: light slowed to 250 km/s and stars drawn far too large, else nothing would be seen; the info panel says so. First order in Φ/c²: no gravitational waves, no turning ellipses.
     Bodies that touch merge (can be switched off). Ten bodies at most.
   - Challenges: 4 s younger than the twin at home; both lamps at the same moment; light around the hole 1.5 times (the map hides the circle of light until then); a clock in orbit at 80 %; the Einstein ring (the view has to stand still for 0.7 s).
   - The spacetime diagram grows with the flight, up to 6 times, then follows you and leaves the flashes behind (T sends new ones).

8. Tensors (milestone 5), choices made while you were away; they stood when the user closed the milestone on 2026-12-26. Constants at the top of `stressModel.ts`, `bodyModel.ts`, `surfaceModel.ts` in `src/modes/tensors/sim/`:
   - Stress: at most 4 times the strength of the material can be set. Past the yield strength the scene warns and goes on drawing Hooke's law. Deformation drawn ×150 for steel, ×20 to ×250 for the other metals, ×1.5 for rubber (a slider).
     Time only turns the cut or your axes; there is nothing else here that takes time.
   - Inertia: cubes of 10 cm, 60 at most, the body has to hang together. It stays in place (a push moves only its rotation) and never hits its stand or the floor. A motor drives up to 50 rad/s.
   - A cube added or taken away during the spin: L stays as it is, ω changes.
   - Surface: plane 6 m across, saddle 5.2 m, ball 2 m in radius, ring 2 m + 0.85 m; at most 24 hills, up to 1.2 m high; paths of 40 m at most. Too steep or too deep is refused with a message.
     The colour scale of the curvature ends at 10 /m².
   - On foot: eyes 16 cm above the ground, 80 cm per second. The clock can stand still while you walk.
   - Six challenges instead of the three of the brief (two per scene). A shear below 3 %, a quarter turn to within 1°, the flag to within 10 cm.
   - A path or loop that is alone on the ground starts the clock at 0. A preset or challenge of the curved surface also sets the camera back (Undo brings your view back); in the other scenes your view stays.
   - Keys: E main axes in all three scenes; the letters differ from scene to scene, because M, P, F, H and others belong to the whole program.

9. Strings (milestone 6), choices made while you were away:
   - Between the ends of an arc a direction may be off by 1e-3 (see the log, "physics of the moving string"). After many blows (more than 900 arcs in a wave) it may be 0.03 (2°) in the worst case, so that the search for cusps stays quick. A string with more than 2000 corners takes no further blow, and neither does one that was hit so often on one spot that the next blow would take more than about 0.3 s to work out; the scene says so.
   - A knock belongs to what happens, not to the setup (like the poke in Tensors): R gives back the string without knocks, a link does not hold them, Undo does not take one back. A save holds them and plays them again when it is loaded.
   - At most 100 knocks in one film, and no string gets energy for more than 200 m. Lengths 4 to 40 m, tension 0.1 to 10 N, speed up to 0.9 c. The length slider keeps the string as far in its period as it was.
   - Challenge "two cusps": a closed string without knocks, at least one curve drawn by hand. Challenge "stop": a string at 0.5 c brought below 0.05 c with at most 4 knocks.
   - Time is slowed so that light takes a second for 2 m (6.67 ns per second at ×1). Pulling 1 m on a string of 1 N gives it 1 N·m/c, spread over ±1.2 m (a slider); pulls below 12 cm do nothing.
   - The veil shows the last 15 % of L/c in space and the last 40 % with time pointing up (a slider). The camera flies along with the string ([C] switches it off).
   - The ball has the place of the Mohr circles in Tensors, not next to the string in space: there it would cover it, and one could not draw on it while the string flies past.
   - Keys: A and D choose the wave to draw, U lets time point up, C the camera.
   - Hidden circle: radius 0.2 to 5 string lengths, momentum and winding up to 4, ladder up to α′M² = 12. Above that the string is held at the top, with an arrow at its number. Swings along the tube are drawn at 15 % and only show that it vibrates.
   - Intro: 36 s. "Smallest ever seen" is 10⁻¹⁹ m (what the large colliders resolve), the string 10⁻³⁵ m (near the Planck length; the theory leaves its size open). Atoms are drawn as balls of 0.3 Å, so that one can look between them. The three quarks
     are the ones that make a proton a proton; the many short-lived ones between them are left out.
   - Hidden shape: it turns by 12° per second at ×1, the net has 40 × 20 cells per piece, and the slice is cut off at |x| = 1. The 5 × 5 × 5 copies in the lattice are drawn far too large and far too few, and the notes say so.

## Repository map
- `PROMPT.md`: full brief. `CLAUDE.md`: rules and decisions. `PROGRESS.md`: this file.
- `docs/contracts/milestone1-physics.md`: the exact API (signatures, formulas, units) of every physics
  module. Tests and solvers are both written against it. Read it before touching `src/physics/`.
- `docs/contracts/milestone2-physics.md`: the same for Matrices (`src/physics/matrices/`, `core/mesh.ts`).
- `src/physics/matrices/`: `mat3` (row-major), `rotation` (Rodrigues), `eigen` (Francis QR), `svd`
  (Jacobi, rotations only, `svdPath`), `expm` (Padé, `flow3`, `flowKind`). `src/physics/core/mesh.ts`: cube, signed volume.
- `src/physics/core/region.ts`: `Region` (centre, half-size, `worldPerUnit`), `toLocal` / `toWorld`, `clampToRegion`, shared by all sims.
- `src/physics/core/roots.ts`: where a smooth function changes sign (thin pairs included), its least value; `quadrature.ts`: Gauss–Legendre and adaptive rules, whole or divided at kinks (`integratePieces`).
- `vite.config.ts`: also takes the numbered getters out of three.js (Safari's arrays, see the session log of 2026-12-26).
- `src/physics/`: pure TypeScript, float64, may not import anything outside `src/physics/`
  (enforced by `tests/unit/layering.test.ts`). `core/format.ts` holds the number formatters (`fmt`, `fmtSI`, …).
- `src/render/`: shared Three.js helpers (`post.ts` bloom pipeline, `colormapTexture.ts`, `lines.ts`, `dots.ts` sized points,
  `buffers.ts` reused vertex buffers, `gpuMemory.ts` counters for the leak tests, `labels.ts`, `floorGrid.ts`, `colormaps.ts` the OKLab colour maps).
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
    `fieldWorker.ts`: runs `fieldCompute` in a Web Worker. `sliceOverlay.ts`: heat maps, and the cuts through charges and wires (`src/physics/vectors/crossSections.ts`). `content.ts`: explanation texts.
- `src/physics/quantum/`: units, FFT, split step on the CPU, wave packets, barrier formula, detector, hydrogen, atom sampling, spin. Contract: `docs/contracts/milestone3-physics.md`.
  `src/gpu/waveSolver.ts`: the same split step on the GPU.
- `src/modes/quantum/`: `quantumMode.ts` passes everything on to the open scene; per scene a sim in `sim/` (`waveSim`, `atomSim`, `spinSim`, presets and challenges in `*Model`), `*View`, `*Scene`, `*Content`;
  `glyphs.ts`, `colors.ts`. Shared with Relativity: `src/modes/multiScene.ts` (a mode with several scenes), `src/modes/sceneBase.ts` (camera, pointer of one scene).
- `src/physics/relativity/`: `lorentz` (boosts, aberration, Doppler, events), `pilot` (constant thrust, own time), `schwarzschild` (closed formulas), `photon` (light to the eye, the shadow, where and when a thing is seen),
  `fall` (bodies and light forwards in time, through the horizon), `weakField` (n bodies, clocks, bent light to first order), `units`. `src/physics/core/blackbody.ts`: colour of a hot body. Contract: `docs/contracts/milestone4-physics.md`.
  Shaders: `src/render/warp.ts` (any mesh as a fast observer sees it), `src/render/starlight.ts` (blackbody colours, starry sky), `src/gpu/lightTable.ts` (light around the hole, read from the table of `src/physics/relativity/lightTable.ts`), `src/gpu/weakLens.ts` (lens of many masses).
- `src/modes/relativity/`: `relativityMode.ts`; scenes `flight*` (with `spacetimePanel.ts`, `lookControls.ts`), `hole*` (`holeEye.ts` what the eye sees, `holeMap.ts` the map), `masses*` (`massesSky.ts` the lensed picture);
  sims in `sim/` (`flightSim`, `holeSim` + `holeSight`, `massesSim`, each with its `*Model`: presets, challenges, limits).
- `src/physics/tensors/`: `symmetric` (symmetric 3 × 3 tensors, principal axes, invariants), `stress` (cut, von Mises, Hooke), `rigidBody` (inertia of cubes, Euler's equation by splitting), `surface` (hills on
  base shapes, all derivatives as formulas), `geodesic` (straightest paths, carried arrows, enclosed curvature). Contract: `docs/contracts/milestone5-physics.md`.
- `src/physics/strings/`: `wave` (a periodic curve of unit vectors made of great-circle arcs: integral, boost, balance), `strand` (one string from two waves: place, velocity, cusps, conserved quantities, nearest spot), `knock` (a blow, exact books).
  `spectrum` (masses, numbers of states), `swing` (the classical motion of a state), `circle` (wound strings, T-duality), `quintic` (slice of the Calabi–Yau space). Contract: `docs/contracts/milestone6-physics.md`.
- `src/modes/strings/`: `stringsMode.ts`; the scene `motion*` with `ball.ts` + `ballPanel.ts` (the glass ball with the two waves, drawing on it); the scene `vibration*` with `ladderPanel.ts` (masses and spins); the scene `circle*` with `tube.ts` (glass) and `massPanel.ts` (all masses at every radius); the scene `shape*` with `shapeMesh.ts` (the body on the GPU) and `slicePanel.ts` (both complex planes, the dial); shared: `worldsheet.ts` +
  `sheetTable.ts` (the veil, computed on the GPU from a table of both waves), `thread.ts` (the glowing string); `learn/`. `sim/`, without a view: `film` (strings and events in time), `motionModel` (curves, presets, challenges), `motionSim`,
  `vibration*`, `circle*`, `shape*` (`…Model`: presets and limits, `…Sim`), `common` (checks of loaded data). Shared: `src/render/sky.ts` (stars and dust behind a scene). `intro/`: the film of the first visit (`journey` script and sizes, `introView` picture,
  `introPanel` texts and scale, `intro` plays it); its things: `src/render/gem.ts` + `stone.ts` (cut diamond), `balls.ts`, `src/physics/core/convex.ts` (faces of a body given by planes).
- `src/modes/tensors/`: `tensorsMode.ts`; scenes `stress*` (with `mohrPanel.ts`), `body*` (`spherePanel.ts`: L seen from the body), `surface*` (`surfaceMesh.ts`, `mapPanel.ts`); shared: `axesHandle.ts` (your axes),
  `learn/`; sims in `sim/`. Shared with Strings: `src/ui/flatPanel.ts` (the flat view beside the scene). Shared with Quantum: `src/render/arrow.ts` (solid arrow), `src/render/dragging.ts` (what the pointer is on, dragging on a ball or a plane).
- `tests/e2e/`: Playwright specs (console errors, leak loop, share link, challenge solvability, screenshots; `matrices*.spec.ts` for Matrices; `layout.spec.ts` for bottom-bar/panel overlap at many widths; `pixels.ts` helper).
- `tests/gpu/`: Playwright CPU-vs-GPU specs on `gpu-check.html` (harness `src/gpu/check.ts`, cases
  `src/gpu/checkCases.ts`, float32 error model `tests/gpu/errorModel.ts`).
- `tests/safari/`: `run.ts` plays every preset in Safari's engine, in windows of its own (`window.swift`): `npm run test:safari`.
- `tests/physics/`, `tests/unit/`: Vitest, one file per contract module.

## Branches
- `main`: all finished work (see "Done"). `wip/physics-tests` and `wip/gpu` were merged into it
  (2026-12-17) and deleted on 2026-12-18, locally and on GitHub.
- `tensors`: milestone 5, finished; all of it is in `main`. The worktree `.claude/worktrees/webgpu` has it checked out.
- `worktree-agent-*`: removed on 2026-12-24 with the user's permission, worktrees included (nothing in them was missing from `main`,
  except an unreviewed benchmark spec that nobody needs any more).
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
- E2E timing (2 workers): whole suite 10.4 min on 2026-12-21, 8.4 min on 2026-12-26; the controls checks are one test per object, 25–50 s each (the old single ~10 min test is gone).
- All modes, Quantum included: around 60 fps (user, 2026-12-23, after milestone 3; quality level not named; 60 Hz screen, so the headroom does not show). Relativity on ultra: "fps is good" (user, 2026-12-24).
- Times taken in Chromium are too good for Safari: its engine needed up to three times as long for the same shaders on the same Mac. Measure there too: `FW_WINDOWS=1 npm run test:safari` (with `FW_ONLY=relativity` for one mode).
- Many masses with ten stars, the most the scene allows, does not hold 60 fps on ultra (at most 29 ms per frame, taken while another page was drawing).
- Matrices: fps 60 on high and ultra since the WebGPU port (user; 43 on ultra before); the flow particles are on the CPU (≤ 50 000, float64). `analysis()` limits 1e-9 / 1e-12 in the diagnostics are plain thresholds without a written derivation (not test tolerances). Changing A while the flow runs does not reset the carried flow map (it stays the product of the steps taken, which is what Liouville's check uses).

- Two tabs with the same scene (seen while reading `Keeper.read`, never observed): if one tab is copying its state from the GPU at the very moment the other one keeps its own, the older one is still written. The next save of the
  tab in use (10 s at most while it runs, or closing it) puts it right.
- `src/physics/previews/pointLens.ts` is used by nothing but its own test, since the lens on the main menu is computed in a shader. In the polish milestone: compare the shader with it, or take it out.
- Strings, hidden circle: in a window only 1100 px wide the partner tube is half behind the right column; at 1280 px the last sign of its title is cut, from 1366 px on all is free. For the polish milestone.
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
1. Milestone 6 (Strings, the last mode of the brief) waits for the user: a look at vibrations, hidden circle, hidden shape, the intro and the Learn pages, the choices in item 9 of "Needs your review", and the permission to push (GitHub stands at `f05d372`, everything after it is local).
   Once the user closes it: move its log to `docs/progress-log.md`, then plan milestone 7 (polish: transitions, sound, balance of the challenges, performance, README; the five older modes get the look of Strings).
2. Later, from the user: the Linux benchmark (`wip/webgpu-trial`). Open question MA1 (border rule) at game start.
