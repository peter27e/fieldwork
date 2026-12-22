# Milestone 4: Relativity (design)

Approved by the user on 2026-12-23 in conversation. The brief is `PROMPT.md`, "Mode 4: Relativity"; the game side is `docs/plans/game-engine-blueprint.md`, 4.4.
This file holds what was decided on top.

**Why:** Relativity is the next milestone, and the game needs two things from it: a black hole that can pull the player in, and a world that warps
around the player at high speed (the user, 2026-12-23: "when i travel at higher speeds stuff should just start warping around the player").

## Order
All three scenes in one go, the user tries them at the end: flight, black hole, many masses. The fall into the hole reuses the view of the flight scene.
Contract first, then physics tests, then solvers. Every finished, fully checked step goes to `main` on GitHub. Up to five Sonnet agents assist.

## Scene A: near light speed
- First person: W A S D thrust, mouse to look. Light is slowed (named constant c, "What if?"). Thrust is a proper acceleration, so nothing passes c.
- The scene runs on the pilot's own time; the clock at home runs γ times as fast. Both are shown.
- **Seen**: an event on the pilot's past light cone goes through the Lorentz transformation, for a point at rest x′ = x + ((γ − 1)(x·n) + γβ|x|)·n, with the pilot at
  the origin. That one line holds light travel time, contraction and aberration. **Measured**: x∥/γ, everything at one moment of the pilot's time.
- Colour: a blackbody at T looks like one at D·T. Radiance scales with D⁴, the light of a star that is only a point with D² (its solid angle shrinks by D²).
- **Warp run** (the user's wish): a dense course of towers, arches and road, flown from rest to near c. Two knobs, both named: a slower c (the honest one: then
  ordinary speeds warp) and `warpScale`, which draws the picture for the rapidity warpScale·η. 1 is the real physics, 0 is off. It changes the picture only.
  The warp is a shader part of its own in `src/render/`, usable on any object, not only in this scene.
- A linked spacetime diagram: the pilot's worldline, light cones, events to drag; changing the frame changes the pilot's speed.

## Scene B: black hole (Schwarzschild, G = c = 1)
- Every pixel follows its light path: stars, a disk with its redshift, the shadow. First measured on the user's Mac; if it is too slow, a table of paths that is tested
  against the full calculation (by symmetry a path depends only on the observer's radius and the angle to the hole).
- Bodies move in proper time in coordinates that are regular at the horizon (Painlevé–Gullstrand), with thrust. Clocks to drop, bodies to throw, light rays to shoot,
  Flamm's paraboloid with the note that it shows space only.
- The player can fall in. The view uses the flight scene's aberration at the speed relative to space falling in. The ride ends before r = 0.
- `lensScale` (0 to 1): how strongly the picture bends light. Shadow, bodies, clocks and queries always use the full physics.
- Precession of orbits is shown and tested here, Mercury's 43″ per century included.

## Scene C: many masses (APPROXIMATION)
- Stars, planets and ships placed freely; the background is bent by all masses.
- The weak-field metric of the brief is used for light (4GM/(c²b)) and clocks. Slow bodies follow Newton's gravity, which is what the metric gives at the order it
  is good for. Used beyond that, it makes orbits precess by 4/3 of the true value (it has β = 0 in (2 + 2γ − β)/3; checked numerically: 1.33334).

## Challenges
Come home younger than the twin; find the frame in which two flashes are simultaneous; find the radius where light orbits; put a ship in orbit so that its clock
runs at a given rate; make an Einstein ring.

## Not included
- Kerr, gravitational waves (stretch goals of the brief).
- Travel faster than light. A warp bubble (Alcubierre) is a known solution that needs negative energy; it can be added later if the user wants it.
- The game's world drawn into a cube map for lensing: there is no world yet. The tracer takes its background as a function of direction, so it can be added.

## Approaches for drawing the warp
- **Chosen: move every vertex** by the formula above, in the vertex shader. Works for any mesh, exact at the vertices, about as cheap as ordinary drawing. Long straight edges
  need many vertices.
- Bend the finished picture: cheap and works on everything, but there is nothing to show from behind the player, and it blurs where the picture is stretched.
- Trace a ray per pixel: exact everywhere, but every object would need its own intersection code.
