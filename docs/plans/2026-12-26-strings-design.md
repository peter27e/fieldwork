# Milestone 6: Strings (design)

Approved by the user on 2026-12-26 in conversation. The brief is `PROMPT.md`, "Mode 6: Strings"; the game side is `docs/plans/game-engine-blueprint.md`, 4.6.
This file holds what was decided on top. Decided by the user: a string can be knocked; cutting comes later, but the basis has to allow for it and for anything else that acts on a string;
the intro is a zoom; the mode looks spacey, and so will the game. The rest are my calls, listed for review in `PROGRESS.md`.

**Why:** the one idea of the mode is that everything could be one thing that vibrates in different ways, and that nobody has confirmed it. The game needs strings it can act on, and that answer
"where are you, how fast?" with no picture at all.

## In every scene
- A permanent note that string theory is a mathematical framework without experimental confirmation so far.
- An intro of about 30 seconds on the first visit, skippable: a zoom from a piece of matter to an atom, its nucleus, a quark, and on through 16 powers of ten into which no experiment has seen, to a string.
- Badge, legend, info in three depths, guide, presets, live checks, full saves, Learn chapter, as in the other modes.

## Scene A: a moving string (EXACT)
- Next to the string floats a ball. On it lie two closed curves, one for the waves that run to the left and one for those that run to the right. A point of a curve is a direction of movement;
  a point of the string moves with the mean of the two directions that meet there. Where the curves cross, both agree and the string reaches c for a moment: a cusp.
  (In the brief's words: the curves are b′ and −a′. The minus sign is what lets a cusp be a crossing.)
- The player draws the curves, or sets them with sliders (times round, waves, height, tilt). A drawn curve is shifted into balance by the Lorentz transformation that brings its waves to rest, the same
  shift of directions as at high speed in Relativity. It exists for every curve that is not a single point.
- Closed loops and open strings with free ends (one curve; the ends always move at c). Its trail is a surface, in space or with time pointing up.
- **Knock:** a short blow, spread over a stretch of the string. Only the part across the string acts. The string is then a new free string: exact again, longer by the energy it took in, and it flies off.
- A knock is part of the film: running time backwards goes back through it.
- Lengths in metres, times in nanoseconds, slowed down by a named factor. The tension sets the scale of the energy and how hard the string is to knock; the motion does not depend on it.

## Everything that acts on a string
- A scene holds a list of strings. An event replaces one of them by new ones at a moment: a knock one by one, a cut (later) one by two. Between events every string is exact.
- A string may have corners and may drift, which is what a cut leaves behind. Both are in the solver and in the saves from the first version.
- Any place in space, and any ray, can ask for the nearest spot on a string.
- A push that lasts is not an event; it needs the forced solver of blueprint S1 (hardest: for Fable 5.2) and comes with the game.

## Scene B: vibrations as particles (mass spectrum EXACT, picture ILLUSTRATION)
- Vibrations are added one by one: which overtone, running left or right (closed string), turning left or right in the plane one can see, or swinging in one of the hidden directions.
  A ladder shows M² of the state, its name where it has one, and the number of states on each rung.
- The classical picture fits: both turning the same way is a rotating rod (graviton), against each other a breathing ring.
- A slider for the number of dimensions D: the lowest vibration has D − 2 directions, as many as a particle without mass, but its mass is zero only for D = 26. Superstrings (10) are text.

## Scene C: hidden dimensions (mass spectrum EXACT, shape ILLUSTRATION)
- A string wound around a circle of radius R, sliders for R, n and w. Two ladders side by side, for R and for α′/R with n and w exchanged, stay the same.
- The slice of the quintic Calabi-Yau space from the brief, to be turned in space and in the fourth dimension.

## Challenges
Draw a string with exactly two cusps per period; stop a flying string with knocks; build the graviton; find the radius that T-duality maps to itself; find a wound string without mass.

## The look
- Spacey: the star sky of Relativity behind every scene, the string a glowing thread, its trail a thin veil of light, cusps as flashes, the ball of glass.
- Colour keeps its meaning (speed, direction of the waves, phase) and its legend. 60 fps in Safari on the user's Mac.
- **Look test:** the first moving string is shown to the user before the rest is built. What they like goes to the other modes in the polish milestone. In Vectors, Matrices and Quantum small dots are data,
  so a sky there has to be quiet enough not to be taken for them.

## Not included
- The cut itself, strings that join, a push that lasts, the gravity of a string.
- Superstrings as a simulation; sound (polish milestone).

## Approaches for the moving string
- **Chosen: the two waves as curves made of great-circle arcs.** The directions have length 1 by construction and their integrals are closed formulas, so both constraints and all conserved quantities hold to
  rounding at any time, and any moment can be jumped to. Drawn curves, corners, drift, knocks and later cuts all stay inside this one form.
- A grid with a time step: takes any push, but only approximately, and it breaks down at cusps. It will be needed for the forced string in the game.
- Fourier series: exact too, but their directions have length 1 only for special formulas, so a drawn curve would not fit.
