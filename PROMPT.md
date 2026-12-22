# Build "FIELDWORK": an interactive physics and math sandbox

Build a visually striking sandbox game where the player explores math and physics by acting on real simulations. Nothing on screen is a canned animation: every motion comes from an equation being solved live, and when the player drags, drops, paints or tunes something, the environment responds because the equation's inputs changed.

There are six modes, chosen from a home screen: Vectors, Matrices, Tensors, Relativity, Quantum, Strings.

The player is a curious student who knows calculus and some mechanics and is teaching himself the rest. He should be able to play first and understand second.

## How to work

1. Start with a short plan: architecture, file layout, and the numerical method and main risk for each mode. Show it to me and wait for my OK.
2. Build one milestone at a time (list at the end). Finish each one completely, with no stubs or placeholder scenes, then stop, tell me how to try it, and wait for feedback.
3. Write the physics test before the solver it tests. If a test fails, fix the physics. Never loosen a tolerance just to get a pass; if one is truly wrong, explain why and ask.
4. Look at your own work. Take Playwright screenshots of every scene, open them, and fix anything ugly, unreadable or broken before you call it done. Headless browsers often use software rendering, so don't judge frame rate from them; ask me for the fps reading on my machine.
5. Commit after each working step. Keep a `CLAUDE.md` with the commands, conventions and decisions so far.
6. If a formula below looks wrong to you, say so and show the derivation. Don't silently change it or silently follow it.

## Tech

- TypeScript (strict), Vite, Three.js on WebGPU with shaders in TSL (no WebGL2 fallback), KaTeX for formulas, Vitest for physics tests, Playwright for screenshots. Use current stable versions.
- It must run in a normal browser on both a MacBook Air M3 and a Linux desktop with an RTX 4080. No backend, no accounts, works offline after install.
- Target 60 fps at 2560 × 1440 on the MacBook. Cap the device pixel ratio, scale sim resolution automatically, and offer a quality setting that uses the bigger GPU.
- Layers:
  - `physics/`: pure TypeScript with 64-bit floats, no rendering imports, fully unit-tested.
  - `gpu/`: shader versions of the heavy solvers, cross-checked against the CPU versions on small cases.
  - `modes/`: one folder per mode, all implementing the same interface (init, step, render, controls, formulas, challenges, dispose).
  - `ui/`: shared interface.
- Use a fixed simulation timestep with an accumulator, independent of frame rate.
- Use natural units inside the solvers. Show SI values in the UI wherever a real scale makes sense.

## Honesty rules

These matter as much as the visuals.

- Every scene carries a badge:
  - **EXACT**: closed-form solution
  - **NUMERICAL**: equation solved numerically; show the method and the live error
  - **APPROXIMATION**: name what is neglected
  - **ILLUSTRATION**: a picture of an idea, not a simulation
- Exaggerated scales, false colours, softening terms and absorbing boundaries are fine, but say so in the scene's info panel.
- Show live conserved quantities (energy, momentum, norm and so on) with their drift. If a conserved quantity drifts past its limit, show a warning instead of hiding it.
- Strings mode says clearly that string theory is a mathematical framework with no experimental confirmation so far.

## Shared interaction

- **Object palette:** drag things into the scene, then move, rotate, resize, duplicate and delete them.
- **Sliders** for every parameter in the governing equation. Changes apply live.
- **Time controls:** pause, single step, slow motion, fast forward, reset. Reverse only where the equation and integrator really are reversible.
- **Probe:** hover anywhere to read the local field values with units.
- **Formula panel:** the governing equation with live numbers. Hovering over a term highlights what it affects in the scene, and dragging a number in the formula changes the scene.
- **Three depth levels** for explanations: intuition, equation, derivation.
- **"What if?" panel:** change constants such as c, ħ or G, with a clear "not our universe" indicator.
- **Presets**, undo/redo, and save/share of a scene through a URL or JSON file.
- **Challenges:** 4 to 6 optional puzzles per mode, judged by the simulated physics, never by a script. Examples are given per mode.
- Keyboard shortcuts for everything common, with a `?` overlay.
- Notation follows DIN 1302: `·` for multiplication, `×` only for the cross product, `:=` for definitions, `ln` / `lg` / `lb` for logarithms.

## Look and feel

- Home screen: a dark space with six portals. Each is a small live simulation of its mode that reacts to the mouse. Choosing one flies the camera into it, with no hard cut.
- Give each mode its own palette and character, with shared typography and controls so it feels like one game.
- Aim for "scientific instrument crossed with deep space": crisp lines, glowing fields, restrained bloom, lots of black. Avoid generic purple gradients and card-grid layouts.
- Colour must carry meaning (sign, phase, magnitude, redshift). Use perceptually uniform colour maps for magnitude and cyclic ones for phase, always with a legend.
- The UI stays out of the way and collapses completely with one key.
- Optional sound, off by default, driven by simulation values.

---

## Mode 1: Vectors (fields and forces)

**Place:** positive and negative charges, current-carrying wires, uniform fields, test particles.

**Physics**
- Coulomb field: E(r) = Σ qᵢ (r − rᵢ) / (4πε₀ |r − rᵢ|³)
- Long straight wire: |B| = μ₀I / (2πρ), direction by the right-hand rule
- Lorentz force: dp/dt = q(E + v × B), integrated with the Boris method
- Field operators as overlays: gradient, divergence, curl

**See:** 3D field lines, GPU particles that follow the field, equipotential surfaces, arrow grids.

**Act:** drag a charge and watch the field reshape. Stretch a closed surface around charges and read its flux live. Fire particles and trap them.

**Challenges:** steer a particle through a gate using only a magnetic field; build a field that is zero at a given point.

**Tests**
- Flux through a closed surface equals Q_enclosed/ε₀, and is unchanged when the surface is deformed without crossing a charge.
- Cyclotron radius equals m·v⊥ / (|q|B) for non-relativistic speeds.
- Circulation of B around the wire equals μ₀I.

**Stretch:** 2D potential flow (uniform flow + doublet + vortex = lifting cylinder), checked against lift per length |L′| = ρU|Γ|.

## Mode 2: Matrices (space as clay)

**Place:** shapes, point clouds, vectors, a 3 × 3 matrix you can grab.

**Physics / math**
- Linear map x ↦ Ax, with columns shown as the images of the basis vectors
- Determinant as signed volume scale
- Eigenvectors: Av = λv, including what complex eigenvalues look like (rotation)
- Singular value decomposition A = UΣVᵀ, played as rotate, stretch, rotate (with reflections shown when they occur)
- Dynamical system ẋ = Ax with solution x(t) = e^(At) x₀

**See:** a deforming 3D grid, the unit sphere becoming an ellipsoid, eigenvector lines that hold their direction, phase-space flow with thousands of particles.

**Act:** drag the basis vectors directly and the matrix updates, or edit numbers and space updates. Chain matrices and swap their order to see AB ≠ BA. Flatten space and watch the determinant hit zero.

**Challenges:** match a target shape with at most two matrices; design A so that every particle spirals into the origin.

**Tests**
- det A matches the measured signed volume of the transformed unit cube.
- Residuals of Av − λv and A − UΣVᵀ are near machine precision.
- e^(A(s+t)) = e^(As) e^(At).

## Mode 3: Tensors (things that don't depend on your axes)

Core idea to get across: components change when you rotate the axes, the object doesn't. Keep a "rotate my axes" handle in every scene, showing components changing while invariants stay fixed.

**Scene A, stress:** a block under a uniform stress state the player sets. A cutting plane can be rotated freely.
- Traction tᵢ = σᵢⱼ nⱼ, axis change σ′ = RσRᵀ, principal stresses, von Mises stress

**Scene B, inertia:** build a rigid body from blocks and spin it.
- Euler's equation in the body frame: I·ω̇ + ω × (I·ω) = τ
- Must show the intermediate-axis flip (Dzhanibekov effect) emerging from the equation

**Scene C, metric:** sculpt a curved surface.
- ds² = gᵢⱼ dxⁱ dxʲ, Christoffel symbols, geodesics, Gaussian curvature K
- Parallel-transport an arrow around a loop and see it come back rotated

**Challenges:** find the cut with zero shear; build a body that flips; find a loop that rotates the arrow by exactly 90°.

**Tests**
- Trace and determinant of σ are unchanged under rotation.
- Torque-free motion conserves kinetic energy and |L|.
- On a sphere, the rotation from parallel transport equals the enclosed area divided by R².

## Mode 4: Relativity

**Scene A, near light speed (special relativity):** fly through a field of stars and objects with c slowed down so effects are visible.
- γ = 1/√(1 − β²), Lorentz transformation, velocity addition
- For a source at angle θ from the direction of motion, measured in the rest frame of the stars:
  - aberration: cos θ′ = (cos θ + β) / (1 + β cos θ)
  - Doppler factor: D = γ(1 + β cos θ), ν′ = Dν
  - a blackbody at temperature T looks like one at D·T, and its total radiance scales with D⁴
- Render what the eye sees, including light travel time, so objects look rotated rather than simply squashed. Offer a toggle between "measured" and "seen".
- A linked spacetime diagram where the player drags events and boosts the frame.

**Scene B, black hole (general relativity):** a Schwarzschild black hole ray-traced per pixel, with a star background and an accretion disk.
- Photon path with G = c = 1: d²x/dλ² = −3M h² x / r⁵, where h = |x × dx/dλ| is constant. The equivalent orbit form is d²u/dφ² + u = 3Mu² with u = 1/r.
- Massive particles: d²u/dφ² + u = M/h² + 3Mu²
- Disk redshift for a distant observer: g = √(1 − 3M/r) / (1 − Ωλ), with Ω = √(M/r³) and λ the photon's angular momentum over energy, positive along the disk's rotation
- Static clocks: dτ/dt = √(1 − 2M/r). Let the player drop clocks at different radii and compare them.
- Spatial curvature shown as Flamm's paraboloid, z = 2√(r_s(r − r_s)). Explain that it depicts space only. Don't use the rubber-sheet picture as an explanation of gravity.

**Scene C, many masses:** place stars and planets freely and watch light and orbits bend.
- Weak-field metric: ds² = −(1 + 2Φ/c²)c²dt² + (1 − 2Φ/c²)dx²
- Badge it APPROXIMATION and explain why Schwarzschild solutions can't simply be added together.

**Challenges:** find the radius where light orbits; make an Einstein ring; put a ship in orbit so that its clock runs at a given rate.

**Tests** (G = c = 1 where not stated)
- The critical impact parameter is 3√3·M, the photon sphere is at 3M, and the innermost stable circular orbit is at 6M.
- Weak deflection approaches 4GM/(c²b).
- Perihelion advance matches 6πGM/(c²a(1 − e²)), giving about 43″ per century for Mercury.
- Composing two boosts matches the velocity-addition formula.

**Stretch:** rotating (Kerr) black hole; gravitational-wave inspiral.

## Mode 5: Quantum

**Scene A, wave lab:** a 2D wavefunction evolving live on the GPU, at 512 × 512 or better.
- iħ ∂ψ/∂t = −(ħ²/2m)∇²ψ + Vψ
- Split-step Fourier: ψ(t + Δt) ≈ e^(−iVΔt/2ħ) F⁻¹[ e^(−iħk²Δt/2m) F[ e^(−iVΔt/2ħ) ψ ] ]
- The FFT makes the domain periodic, so add an absorbing edge with a toggle, and count absorbed probability separately from numerical error.
- Hue shows phase; brightness and height show |ψ|².

**Act:** paint walls, wells and barriers with a brush while the wave is moving. Launch wave packets with chosen momentum and width. Press "measure" to sample a position from |ψ|² and collapse ψ to a narrow packet there. Repeat many times to build up the double-slit pattern hit by hit.

**Scene B, atoms:** hydrogen orbitals ψₙₗₘ rendered in 3D as glowing volumes. Superpose states and watch the density oscillate at (Eₙ − Eₘ)/ħ.

**Scene C, spin:** a qubit on the Bloch sphere in a magnetic field the player controls, with measurement along any axis.

**Challenges:** tunnel at least 20 % of a packet through a barrier; trap a packet; flip a spin with a timed pulse.

**Tests**
- Norm is conserved to 1e-6 on the CPU with absorption off. Report the drift of the 32-bit GPU version separately.
- A free Gaussian spreads as σ(t) = σ₀√(1 + (ħt/(2mσ₀²))²).
- Transmission through a rectangular barrier for E < V₀ matches T = [1 + V₀² sinh²(κa) / (4E(V₀ − E))]⁻¹ with κ = √(2m(V₀ − E))/ħ. Use a packet narrow in momentum, or average T over its momentum distribution. Make the barrier a whole number of grid cells wide, because rounding the width shifts T by several percent.
- Harmonic oscillator energies are ħω(n + ½). Hydrogen orbitals are normalised and orthogonal.

## Mode 6: Strings

Start with a 30-second intro: what the idea is, and that it is unconfirmed.

**Scene A, classical relativistic strings (EXACT).** Units with c = 1.
- Closed string: X(t, σ) = ½[a(σ − t) + b(σ + t)] with |a′| = |b′| = 1
- In the rest frame, a′ and b′ are closed curves on the unit sphere that average to zero. Let the player draw those two curves and watch the resulting string move.
- Where b′ = −a′, a point of the string momentarily reaches the speed of light and forms a cusp. Highlight these and show the crossing on the sphere.
- Open string with free ends: X(t, σ) = ½[F(t + σ) + F(t − σ)] with |F′| = 1. The endpoints move at c.
- Render the worldsheet as a surface traced through spacetime.

**Scene B, vibrations as particles.** Pluck modes and see which state in the spectrum they correspond to.
- Bosonic open string: M² = (N − 1)/α′
- Bosonic closed string: M² = (2/α′)(N + Ñ − 2) with N = Ñ
- Point out the tachyon at the lowest level, the massless spin-2 state (graviton) at N = Ñ = 1, and why the bosonic theory needs 26 dimensions while superstrings need 10.
- The animated shape is only a classical picture of a quantum state. Badge it ILLUSTRATION; the mass spectrum itself is EXACT.

**Scene C, hidden dimensions.** Wrap a string around a circular dimension of radius R.
- M² = (n/R)² + (wR/α′)² + (2/α′)(N + Ñ − 2), with |N − Ñ| = |nw| and the sign set by convention
- Sliders for R, n and w. Show the spectrum staying identical under R → α′/R with n ↔ w (T-duality).
- A rotatable 2D slice of the quintic Calabi-Yau space, z₁⁵ + z₂⁵ = 1, projected to 3D. With ζ = x + iy, −1 ≤ x ≤ 1, 0 ≤ y ≤ π/2 and k₁, k₂ ∈ {0, …, 4}:
  - z₁ = e^(2πik₁/5) (cosh ζ)^(2/5)
  - z₂ = e^(2πik₂/5) (−i sinh ζ)^(2/5)
  - Badge it ILLUSTRATION.

**Challenges:** draw a string with exactly two cusps per period; find the radius where T-duality maps the circle to itself; build the graviton state.

**Tests**
- The constraints Ẋ·X′ = 0 and Ẋ² + X′² = 1 hold everywhere.
- A rigidly rotating open string gives J = α′E² (ħ = c = 1, tension T₀ = 1/(2πα′)).
- The spectrum is invariant under T-duality.
- Calabi-Yau slice points satisfy z₁⁵ + z₂⁵ = 1 to near machine precision.

---

## Milestones

1. **Foundation + Vectors:** app shell, home screen, shared interaction, formula panel, test setup, and Mode 1 fully finished. This sets the quality bar, so take your time with it. Portals for unbuilt modes show a live preview and are marked as not built yet.
2. **Matrices**
3. **Quantum**
4. **Relativity**
5. **Tensors**
6. **Strings**
7. **Polish:** transitions, sound, challenges balance, performance pass, README.

A milestone is done when:
- all physics tests pass, and you show me the output
- every scene has been screenshotted, looked at and fixed
- there are no console errors, and switching modes repeatedly doesn't leak GPU memory
- every object and slider visibly changes the simulation through the equations
- every scene has its badge, legend and info panel

Start now with the plan.
