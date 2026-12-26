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

The look should be cool and spacey, so that the game is unique and entertaining (user, 2026-12-26). Strings gets that look
first; the finished modes follow in the polish milestone. Its details stay open.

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

## Engine decisions (user, 2026-12-18)

The user answered the engine questions of `docs/plans/game-engine-blueprint.md`; they are recorded in
its section 7 and are binding for the engine. In short: each sim type keeps its own time scale; sims
act on each other both ways; the player carries properties and is acted on, with modest, tunable
response strengths; a region's shape follows its effect, and large effects may reach beyond it;
"What if?" constants are per region, with toggles to defy specific rules, and an impossible action is
refused with the reason and an alternative; the game may act on closed-form phenomena (they become
numerical); the black hole can pull the player in, lenses the world around it, and its visual warping
is a named setting to tune. The app runs on WebGPU (final, 2026-12-22), and a save holds the full running
state (2026-12-22). At high speed the world visibly warps around the player (2026-12-23): the real effect near light speed, made to happen at
playable speeds by a slower c, its strength a named setting; the demo is in Relativity's flight scene. These decide no story, goals,
progression, world structure or art direction.

## Reporting

- At the end of each milestone, add a short **Game readiness** note to `PROGRESS.md`: what can be
  reused as is, what would be hard in first person, and how much frame time it costs.
- If a physics or technical choice would block the game later, tell the user before building it.
