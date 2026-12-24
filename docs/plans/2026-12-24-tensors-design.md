# Milestone 5: Tensors (design)

Approved by the user on 2026-12-24 in conversation. The brief is `PROMPT.md`, "Mode 3: Tensors"; the game side is `docs/plans/game-engine-blueprint.md`, 4.3.
This file holds what was decided on top. Decided by the user: the surface is made of hills on base shapes; the block visibly deforms; a spinning top under gravity; walking on the
surface in first person; all three scenes in one go. The rest are my calls, listed for review in `PROGRESS.md`.

**Why:** the one idea of the mode is that components change when you turn your axes and the object does not. The game needs a push that turns a body, a curved ground to walk on, and
an answer to "what is the force on this patch?".

## In every scene
- **Your axes:** three coloured lines with a ball at each tip. Drag a ball and the axes turn, the components in the formula panel change, the object and the invariants stay.
  "Main axes" turns them into the principal axes, where the matrix is diagonal.
- **A second, flat view** next to the scene that shows the same state in its own way: Mohr's circles (stress), the sphere of the angular momentum seen from the body (inertia), the map in
  the coordinates u, v (surface).
- Badge, legend, info in three depths, guide, presets, live checks, full saves, Learn chapter, as in the other modes.

## Scene A: stress (EXACT)
- A block, 10 cm on a side, under a uniform stress σ that the player sets (blueprint Q13: prescribed, no elasticity solver). Nine cells in your axes to edit, or drag the arrow on a face:
  it is the force per area on that face, one column of σ. Its neighbour's arrow follows, because σ is symmetric.
- A cut through the block, turned by its normal: traction t = σ·n on it, split into push or pull along n and shear in the plane.
- Principal stresses, von Mises stress against the yield strength of the material (steel, aluminium, titanium, copper, rubber).
- The block deforms by Hooke's law, ε = ((1 + ν)·σ − ν·tr σ·1)/E, exact for a uniform stress. Drawn exaggerated by a named factor.
- Time turns the cut or your axes about z at a set speed, so that the point runs around Mohr's circle; there is nothing else in this scene that takes time.

## Scene B: inertia (NUMERICAL)
- Cubes of 10 cm on a grid, of wood, aluminium, steel or lead. Click a face to add one, right tool to remove one. The body has to hang together. At most 60 cubes.
- Euler's equation by splitting the energy into exact rotations, fourth order, reversible. |L| is kept to rounding, the energy to the error of the step.
- Throw it: about its longest, middle or shortest axis or a free one, a little beside it. The flip around the middle axis has to come from the equation alone.
- Poke: a push at the point that is clicked. The scene keeps the centre of mass in place and says so.
- On a pivot under gravity (user's choice): a point of the body is held, the weight turns it: precession and nutation. A motor torque τ along a fixed direction.
- A cube added during the spin brings no angular momentum: L stays, ω changes.

## Scene C: curved surface (NUMERICAL)
- X = b + f(b)·N(b): a base shape (plane, saddle, sphere, torus) with hills and dents f = Σ hᵢ·exp(−|b − pᵢ|²/(2·wᵢ²)). Closed shapes work, all derivatives are formulas.
  At most 24 hills. A dent that would reach the middle of the shape is refused.
- Coordinates u, v on each base shape. They may be singular (the poles of the sphere), the surface is not: paths and arrows are therefore moved in space (position on the base, tangent vector
  in 3D), never in u, v.
- Straightest paths (geodesics), one or a row of them, with an arrow carried along; loops drawn by hand, or a circle; the arrow comes back turned by ∬K dA (checked live).
- Colour: Gaussian curvature K. On a closed shape ∬K dA over all of it stays 4π or 0, whatever is sculpted (checked live).
- The mesh is computed on the CPU from the formulas of `src/physics/tensors/surface.ts` themselves (first planned: a second copy of them in a shader), so there is nothing to cross-check; the grid lines are drawn in the shader and stay sharp from up close.
- Walk on it (user's choice): the eye stands on the surface, "up" is its normal, and walking without turning is a straightest path.

## Challenges (two per scene)
A cut without shear; a load that squeezes hard and yet does not make the block yield; a body that flips; a body that is not a cube but turns alike about every axis; a loop that turns the
arrow by exactly 90°; a straightest path that reaches a flag behind a hill.

## Not included
- Stress that varies from place to place (needs an elasticity solver), breaking, plastic flow.
- Bodies that collide or fly; friction inside the body that makes it settle into its stablest spin.
- Shapes that merge or get holes.
- Shortest path between two points (a straightest path need not be the shortest).

## Approaches for the surface
- **Chosen: hills on base shapes.** Closed shapes, exact derivatives, coordinates that mean something. No merging, no new holes.
- Free clay (an implicit function): any shape, but no natural coordinates, and the scene is about what coordinates do.
- A height map: simplest, but never a sphere, on which the brief wants its test and the game may want a planet (blueprint T2).
