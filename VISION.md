# Vision: where FIELDWORK is going

Read this together with `PROMPT.md`. `PROMPT.md` says what to build now; this file says what it is
for. If the two conflict, ask the user before acting.

## The long-term goal

The sandbox described in `PROMPT.md` is the foundation of a real game. What we build now is, in
effect, that game's simulation engine.

- The game is played in first person.
- It has a little of the feel of No Man's Sky (exploring strange places and discovering things), but
  much smaller and simpler.
- It revolves around the math and physics themselves. The simulated phenomena are the world, its
  obstacles and the player's tools, not decoration.
- Phenomena may be exaggerated so that they can be seen, felt and played with at human scale.

Story, goals, progression, world structure and art direction are undecided. They will be discussed
once the environments and the behaviour of objects are simulated correctly. Until then, don't
design or build any of them, and don't guess at them in the code.

## What this changes now

The modes, milestones and physics tests in `PROMPT.md` stay the same, and correct simulation still
comes first. But build every simulation so the game can reuse it:

1. **Independent of the interface.** A simulation does not depend on the home screen, the UI, the
   mouse or a particular camera. A slider, a thrown object and a first-person player all act on it
   through the same interface.
2. **General interactions.** Objects and fields interact in general ways. Anything can be added,
   moved or removed while the simulation runs, and any point can be asked "what is the field, force
   or curvature here?", so that a player's body can be affected too.
3. **Real and exaggerated kept apart.** Solvers use the correct equations. Exaggeration is either a
   changed constant (such as a slower c) or a visual scale applied on top, and always a named,
   adjustable setting. Never hide a fudge factor inside a solver.
4. **No simulation owns the whole screen or world.** A simulation can run in a limited region, at a
   chosen position and scale, next to other things.
5. **Save, load, reset, pause, degrade.** State can be saved, loaded and reset. A simulation can be
   paused, or run at lower quality when it is far away or off screen.
6. **Holds up close.** Visuals look right from inside and up close, not only from an orbiting camera.

Don't over-engineer this. Use the simplest structure that keeps these options open, and add no
feature that only the future game would need.

## Visible or not (user's decision, 2026-12-18)

In Vectors, Matrices and Tensors the phenomena don't have to be visible in the game, but each one
must have an effect in the world: it pushes, bends, deforms or otherwise acts on objects or the
player. So every simulation must run and answer queries with no visuals at all; its visuals are an
optional layer that only reads its state. Which effects these are is undecided: don't design them yet.

## Reporting

- At the end of each milestone, add a short **Game readiness** note to `PROGRESS.md`: what can be
  reused as is, what would be hard in first person, and how much frame time it costs.
- If a physics or technical choice would block the game later, tell the user before building it.
