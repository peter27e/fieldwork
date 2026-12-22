# Milestone 3: saves, then Quantum (design)

Approved by the user on 2026-12-22 in conversation. The brief is `PROMPT.md`, "Mode 5: Quantum"; this file holds what was decided on top.

**Why:** Quantum is the next milestone. Saves come first because the user wants the full running state kept: "important for larger and
more complex setups that take time to construct".

## Order (the user tries each step before the next starts)
1. **Saves**, all modes. A file continues exactly where it stopped. The last scene of each mode is kept by itself, across leaving the mode
   and reloading the page. Old files still load. Plan: `docs/plans/2026-12-22-saves.md`.
2. **Wave lab** (Scene A). First measure the split step on the user's Mac. Hue is phase; height and brightness are |ψ|². Paint walls and
   wells, launch packets, measure; a repeat button builds the double-slit pattern hit by hit. Undo takes back a wall without rewinding the wave.
3. **Atoms** (Scene B): pick orbitals, mix them, watch the density beat.
4. **Spin** (Scene C): a qubit on the Bloch sphere, a field the player controls, measurement along any axis.

Challenges: the brief's three (tunnel, trap, flip a spin) and a fourth, making the double-slit fringes appear. Quantum gets a guide and a
Learn chapter like the other modes.

## Decided for the building (user, 2026-12-22)
- All three scenes are built in one go; the user tries them afterwards. Every finished and fully checked step goes to `main`.
- The wave lab is a flat 2D sheet, absorbed at the edge, with the absorbed part counted and shown.
- Open choices: take what fits the brief best, keep it easy to change, list it under "Needs your review" in `PROGRESS.md`.

## How the wave lab works
- **Units:** ħ = mₑ = 1, lengths in nm. The sheet is 48 nm wide with 512² cells; one step is 1/256 of the time unit (34 as).
- **Solver:** `GpuWave` (`src/gpu/waveSolver.ts`). A workgroup transforms a whole row or column in its own memory, so a time step is two passes over
  the grid. Measured on the user's Mac: 0.19 ms per step (the blueprint feared 2.4 ms). The same splitting in float64 is `src/physics/quantum/wave2d.ts`;
  `WaveBackend` (`src/physics/quantum/backend.ts`) is what the sim sees of either.
- **State:** the setup is small: the packets at t = 0, the painted shapes in order (later ones cover earlier ones), edge, brush and detector. ψ and
  what each cell has absorbed are running state. So Undo can take back a wall without touching the wave.
- **Measuring:** a detector of resolution s finds the electron at a place drawn from |ψ|²; ψ is multiplied by a Gaussian of that width there, which
  keeps its local momentum. If the edge had absorbed it, it is found there. "Repeat" draws many runs of the same experiment from the same |ψ|², without
  collapsing anything, and says so.

## Not included
- Walls or fields inside an atom (needs a 3D Schrödinger solver; blueprint 4.5, "hardest: for Fable 5.2").
- Two-way coupling with other sims, world saves.

## Approaches for saves
- **Chosen: setup and running state side by side.** `serialize()` stays the setup (undo, share links); a new asynchronous `capture()` adds
  the running state, GPU buffers included. Costs one more method per mode; undo stays small and instant.
- One state for everything: undo would copy megabytes per edit and wait for the GPU, and a share link cannot hold a wave (2 MB).
- Setup plus a replay of all inputs: small files, but loading takes as long as the run did, and GPU results differ between machines.

## Decided along the way (Claude's calls)
- Reset (R) keeps its meaning: the same objects, back to t = 0. A fresh scene comes from a new "Start fresh" button in Presets, undoable.
- A scene opened from a share link or from Learn replaces the kept one only once it is changed; Undo then leads back to the kept one's setup.
- Flow tracers are not saved: they are an illustration and drift at random.
- The camera is saved in files and kept scenes, not in undo steps or links.
