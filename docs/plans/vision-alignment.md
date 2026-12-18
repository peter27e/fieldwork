> **Status: APPROVED by the user (2026-12-18), to be done before anything else.** The user added one
> rule (now in `VISION.md`, "Visible or not"): in Vectors, Matrices and Tensors a phenomenon need not be
> visible in the game, but it must act on the world. Implementation plan:
> `docs/plans/2026-12-18-vision-alignment-implementation.md`.

# Checking the code against VISION.md: what I'd change

I found no conflict between VISION.md and PROMPT.md. PROMPT.md says exaggerations and softening must be disclosed; VISION.md adds that they must be named settings, which fits.

## Already in line
- `src/physics/` is pure and can be queried at any point: `electricField(src, k, p)` and `magneticField(src, k, p)` work for any position. A player's body can use them as is.
- Exaggeration is already a named setting:
  - c and ε₀ are constants in the "What if?" panel
  - the time scale is fixed at 3000 steps/s
  - ball and wire radii are real model parameters
  - the tracers are labelled as an illustration
  - I found no hidden fudge factor in a solver
- Save, load, reset and pause exist. The GPU beams and tracers already take `bounds` as a parameter.

## What blocks reuse, and what I'd change (Vectors only, no new features)
1. **Mouse and camera are inside the simulation.**
   - Today `VectorsMode` (1400 lines) mixes the simulation with the UI, pointer input and the camera.
   - Split out a `VectorsSim` that knows nothing of the DOM, camera or Three.js. It holds the objects and constants, plus add/move/remove, step(dt), sampleAt(p) (E, B, φ, force on q at v), challenge judging, and serialize/reset.
   - `VectorsMode` becomes a thin adapter: it turns sliders, clicks and keys into calls on the sim.
   - Why now: the next five modes copy whatever pattern Vectors sets, so the split is cheapest before milestone 2.
2. **Probe and placement take screen pixels.**
   - Move the numeric work into the sim: `sampleAt(worldPoint)` and `add(object at worldPoint)`.
   - The mode keeps only the step from pixel to world point and the number formatting.
3. **One fixed world box.**
   - `BOUNDS = 12` cm, centred on the origin, is a global constant.
   - Replace it with a small region the sim gets: centre, half-size, and a named scale from world units to cm.
   - This also keeps float32 GPU positions local, so precision holds in a large game world.
4. **The view owns the whole scene.**
   - `VectorsView` creates its own `THREE.Scene`, camera, OrbitControls and post-processing pass.
   - Instead, it builds a `THREE.Group` that the mode adds to its scene. The camera and controls stay in the mode, so the sim's visuals can sit next to other things.
5. **Quality comes from global app state.**
   - The sim reads the app's quality signal itself.
   - Instead, pass quality in as settings (line density, swarm size, slice resolution), so each instance can run lower when far away. Pausing a single sim is just not calling step().

## Recorded only (no code now)
6. **Up close.** Beam particles and tracers are fixed-pixel points, field lines have a fixed pixel width, and the slice and isosurfaces are tied to the box's grid. I'd add one screenshot from inside the box next to a charge so we can see how bad it is, and fix it only if it's ugly.
7. **Later modes, flagged now as VISION.md asks:**
   - The black-hole ray tracer (milestone 4) should trace only a bounded sphere around the hole, not the full screen.
   - Quantum's 2D grid is a region by nature.
   - GPU source caps (MAX_CHARGES, MAX_WIRES) limit how many sources a region can hold.
8. **Game readiness note** in PROGRESS.md for milestone 1: reuse as is / hard in first person / frame time. The frame time needs your fps reading.

## Order and cost
- First the leftovers of the bug sweep and the ∇·E/∇×B slices (after the usage limit resets), then 1–5 in one pass, then 6 and 8.
- No behaviour change: all suites must stay green, and screenshots before and after must match.
- Roughly one to two agent runs, mostly moving code.
- The `Mode` interface from PROMPT.md stays; only what sits behind it changes.
