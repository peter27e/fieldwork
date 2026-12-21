import type { GuideStep, InfoContent } from '../mode';
import type { Lattice } from './matricesView';

// String.raw keeps TeX backslashes as written (\vec x stays \vec x).

export const MATRICES_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag empty space to turn the view, scroll to zoom. The right button slides it.' },
  { id: 'tip', on: ['tip'], title: 'Bend space', text: 'Drag the ball at the tip of a coloured arrow. The three arrows are the columns of A, and space follows them.' },
  { id: 'number', on: ['number'], title: 'Change a number', text: 'Drag a number in the formula sideways, or type one into the grid under Controls.' },
  { id: 'reset', on: ['reset'], title: 'Play the map', text: 'Press [R]. Every matrix is the same three moves: rotate, stretch, rotate.' },
  { id: 'object', on: ['object'], title: 'Place an object', text: 'Drag a shape from the left bar into the scene, or press [1] to [4]. It shows up where A sends it.' },
  { id: 'reading', on: ['reading'], title: 'Turn it into a flow', text: 'Press [V]. Now A gives each point a velocity, and particles follow it. The spiral under Presets shows it best.' },
];

export const MATRICES_INFO: InfoContent = {
  title: 'Space as clay',
  badge: 'EXACT',
  badgeDetail: String.raw`Everything shown is a closed form, evaluated in 64-bit numbers: the map is the product $A\cdot\vec x$, and the flow is advanced with $\vec x_{n+1} = e^{A\,\Delta t}\cdot\vec x_n$, which has no time-step error. Eigenvectors, singular values and $e^{A\,\Delta t}$ are computed down to rounding error. What is left over is shown live under "Conserved & checks".`,
  levels: {
    intuition: String.raw`A **matrix** is a recipe for moving all of space at once. It says where three arrows go: the arrow one step along x, the arrow one step along y and the arrow one step along z. Those are the three coloured arrows. Everything else follows, because every point is so many steps along each of them, and it stays that many steps along the new arrows. That is why straight lines stay straight and the grid stays evenly spaced.

The **determinant** is what happens to volume. If it is 2, every shape doubles its volume, whatever its form. If it is 0, space is squashed flat and there is no way back. If it is negative, space has been turned inside out, like a glove or a mirror image.

Most arrows change direction. The few that do not are the **eigenvectors** (yellow lines): the matrix only makes them longer, shorter or flips them. If a matrix turns space, there may be only one such line, the axis it turns around.

Every matrix, however wild, is the same three moves: **rotate, stretch along the axes, rotate again**. Press reset (R) to watch it.

The **flow** reads the same nine numbers in another way. Now $A\cdot\vec x$ is not where a point goes, but how fast it moves when it is at $\vec x$. Yellow lines are still special: a particle on one runs straight in or straight out.

Things to try:

- Drag the tip of a coloured arrow, and watch its column in the matrix change.
- Drag one arrow into the plane of the other two: the determinant reaches 0 and the cube goes flat.
- Load "A·B ≠ B·A" and press X to swap the two matrices.
- Switch the spiral preset between Map and Flow.`,
    equation: String.raw`**The map.** The columns of $A$ are the images of the basis vectors, so

$$A\cdot\vec x = x_1\,(A\cdot\vec e_1) + x_2\,(A\cdot\vec e_2) + x_3\,(A\cdot\vec e_3).$$

Doing $A_2$ first and $A_1$ second is the product $A_1\cdot A_2$, read from right to left. In general $A_1\cdot A_2 \neq A_2\cdot A_1$.

**Determinant.** $\det A$ is the signed volume of the image of the unit cube. The checks panel measures that volume from the cube's faces, without using the formula for $\det A$, and compares.

**Eigenvectors.** $A\cdot\vec v = \lambda\,\vec v$ with $\vec v \neq \vec 0$. The numbers $\lambda$ solve $\det(A - \lambda I) = 0$. This is a cubic, so there is always at least one real $\lambda$. The other two can be a pair $\lambda = a \pm b\,\mathrm i$. No arrow keeps its direction then, but a whole plane is turned into itself: the yellow ellipse shows it.

**Singular values.** $A = U\cdot\Sigma\cdot V^\mathsf{T}$: rotate by $V^\mathsf{T}$, stretch the axes by $\sigma_1 \ge \sigma_2 \ge |\sigma_3|$, rotate by $U$. The unit sphere becomes an ellipsoid with half-axes $|\sigma_i|$.

**The flow.** $\dot{\vec x} = A\cdot\vec x$ is solved by

$$\vec x(t) = e^{A t}\cdot\vec x_0,\qquad e^{A t} := \sum_{k=0}^{\infty}\frac{(A t)^k}{k!}.$$

On an eigenvector this is $\vec x(t) = e^{\lambda t}\,\vec x_0$. If every $\lambda$ has a negative real part, all particles end at the origin. A complex pair $a \pm b\,\mathrm i$ makes them circle with angular speed $b$ while their distance changes like $e^{a t}$.

Volumes carried by the flow change by the factor $\det e^{A t} = e^{t\,\mathrm{tr} A}$.`,
    derivation: String.raw`**Why the columns are enough.** A map is linear if $f(\vec x + \vec y) = f(\vec x) + f(\vec y)$ and $f(c\,\vec x) = c\,f(\vec x)$. Write $\vec x = \sum_j x_j\,\vec e_j$. Then $f(\vec x) = \sum_j x_j\,f(\vec e_j)$, so the three images $f(\vec e_j)$ fix everything. Put them side by side as columns and you have $A$.

**Why the determinant is the same for every shape.** Fill the shape with tiny cubes. By linearity every cube turns into a copy of the same small parallelepiped, so every volume is scaled by the same factor, and the unit cube shows which. Its image has the edges $\vec a_1, \vec a_2, \vec a_3$ (the columns) and the signed volume $\vec a_1\cdot(\vec a_2\times\vec a_3) = \det A$.

**Rotate, stretch, rotate.** $A^\mathsf{T}\cdot A$ is symmetric, so it has perpendicular eigenvectors $\vec v_i$ with eigenvalues $s_i \ge 0$. Set $\sigma_i := \sqrt{s_i}$. For $i \neq j$

$$(A\cdot\vec v_i)\cdot(A\cdot\vec v_j) = \vec v_i\cdot(A^\mathsf{T}\cdot A\cdot\vec v_j) = s_j\,\vec v_i\cdot\vec v_j = 0,$$

so the images are perpendicular too, with lengths $\sigma_i$. Call their directions $\vec u_i$: then $A\cdot\vec v_i = \sigma_i\,\vec u_i$, which is $A\cdot V = U\cdot\Sigma$. We choose $U$ and $V$ as proper rotations, so that they can be played as a motion. If $\det A < 0$, the sign has to go somewhere, and it goes into $\sigma_3$: during the stretch the third axis shrinks through zero and comes out on the other side.

**A complex pair is a rotation.** Take $A\cdot(\vec p + \mathrm i\,\vec q) = (a + b\,\mathrm i)\,(\vec p + \mathrm i\,\vec q)$ and split it into real and imaginary parts: $A\cdot\vec p = a\,\vec p - b\,\vec q$ and $A\cdot\vec q = b\,\vec p + a\,\vec q$. So the plane of $\vec p$ and $\vec q$ is mapped into itself, and in the flow

$$\vec x(t) = e^{a t}\,(\cos(b t)\,\vec p - \sin(b t)\,\vec q)$$

is a solution: a turn along an ellipse, times a growth or decay.

**The step is exact.** The powers of $A t$ and $A s$ commute, so $e^{A(s+t)} = e^{A s}\cdot e^{A t}$. Many steps $e^{A\,\Delta t}$ therefore land exactly on $e^{A t}\cdot\vec x_0$, up to rounding, and $e^{-A\,\Delta t}$ undoes a step.

**Volumes in the flow (Liouville).** Over a short time $\mathrm dt$ space is mapped by $I + A\,\mathrm dt$, whose determinant is $1 + \mathrm{tr}A\,\mathrm dt$ to first order. So $\dot V = \mathrm{tr}A\cdot V$ and $V(t) = e^{t\,\mathrm{tr}A}\,V_0$.`,
  },
  notes: [
    'Lengths and times are pure numbers here: a matrix has no units. In the flow, one time unit passes per second at speed ×1.',
    'Playing the map from the identity to $A$ is a way of drawing it, not a process in time: only the end, $A$, is "the" map. The stages themselves are exact.',
    'The map acts on everything inside the box, about the origin. The box and the floor grid are the unmoved reference.',
    'Colours carry meaning. Orange, green and blue mark what runs along the first, second and third basis vector. Yellow marks directions that keep their line. The tint of a cube shows the sign of $\\det A$. A sphere is coloured by how much each direction is stretched, and particles by their speed (log scale).',
    'Particles that leave the box stop at its edge, and return if time runs backwards. Objects carried by the flow are hidden once they are well outside.',
    'At lower quality settings only some of the particles are drawn; all of them are simulated.',
    'Challenges accept small deviations, because you drag by hand: 3 % for shapes and arrows, 1 % for "order does not matter".',
    'In three dimensions one eigenvalue is always real. A particle placed exactly on that eigenvector\'s line runs straight in without circling; the spiral challenge therefore asks for a complex pair and all $\\mathrm{Re}\\,\\lambda < 0$.',
  ],
};

/** Shown while a formula term is hovered. */
export const TERM_NOTES: Record<string, string> = {
  map: 'The matrix: it moves every point x to A·x. The grid, the objects and the coloured arrows all follow it.',
  col1: 'First column: where the basis vector e₁ goes. Drag the orange tip, or drag these numbers.',
  col2: 'Second column: where e₂ goes. Drag the green tip, or drag these numbers.',
  col3: 'Third column: where e₃ goes. Drag the blue tip, or drag these numbers.',
  point: 'A point before the map: the grey outlines.',
  det: 'The signed volume of the image of a unit cube. Zero: flat. Negative: turned inside out.',
  eigen: 'A direction that the matrix does not turn, only stretches by λ (yellow).',
  sigma: 'The stretch factors: half-axes of the ellipsoid that the unit sphere becomes (pink).',
  rotation: 'A proper rotation: it turns space without stretching it.',
  velocity: 'The velocity of a particle that is at x right now: colour and streak length.',
  start: 'Where the particle started at t = 0. Reset brings all of them back there.',
  carried: 'What the flow has done to space up to time t: the grid and the objects are carried along.',
};

export interface PresetText {
  description: string;
  /** Which reading of A the preset opens with. */
  reading: 'map' | 'flow';
  lattice?: Lattice;
  singular?: boolean;
}

export const PRESET_TEXT: Record<string, PresetText> = {
  identity: { description: 'Nothing moves. Drag the coloured tips from here.', reading: 'map' },
  shear: { description: 'Slides layers over each other. Volume stays, and one eigen-direction is missing.', reading: 'map' },
  stretch: { description: 'Longer along x, shorter along y: the sphere becomes an ellipsoid.', reading: 'map', singular: true },
  rotation: { description: 'Only the axis of the rotation keeps its direction; the other two eigenvalues are complex.', reading: 'map' },
  reflection: { description: 'A mirror: space passes through flat and comes out inside out.', reading: 'map' },
  flatten: { description: 'The third direction is lost. No matrix can bring it back.', reading: 'map' },
  spiral: { description: 'Thousands of particles turn around the z axis and sink into the origin.', reading: 'flow', lattice: 'off' },
  saddle: { description: 'Drawn in along two directions, thrown out along the third.', reading: 'flow', lattice: 'off' },
  noncommuting: { description: 'Stretch, then rotate. Press X to swap: a different result.', reading: 'map' },
};

export const CHALLENGE_TEXT: Record<string, { hint: string; reading: 'map' | 'flow' }> = {
  match: { reading: 'map', hint: 'The columns are the edges of the target. Find where the three edges of the cube have to go; the outline has 48 correct answers.' },
  spiral: { reading: 'flow', hint: 'Turning needs entries of opposite sign across the diagonal, for example ±1. Sinking needs a negative trace, and the third direction has to sink too.' },
  mirror: { reading: 'map', hint: 'The mirror plane is at right angles to the arrow. Where does it send e₁? And e₂? e₃ lies in the plane.' },
  flatten: { reading: 'map', hint: 'The arrow is e₁ + e₂ + e₃, so the three columns have to add up to it. For a flat image they must lie in one plane.' },
  commute: { reading: 'map', hint: 'A stretch commutes with a rotation if it treats all directions that the rotation mixes alike. Which direction does it not mix?' },
};
