import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const SURFACE_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag the background to turn the view, scroll to zoom.' },
  { id: 'hill', on: ['build'], title: 'Pull a hill', text: 'Take the tool [S], press on the ground and pull up. Pull down for a dent. The paths follow at once.' },
  { id: 'path', on: ['launch'], title: 'Send a path', text: 'With [T] press on the ground and drag: the path starts there and goes straight ahead, always.' },
  { id: 'loop', on: ['paint'], title: 'Carry an arrow round', text: 'With [C] draw a closed loop. The arrow is carried along without ever being turned, and still comes back turned.' },
  { id: 'axes', on: ['axes'], title: 'Turn your axes', text: 'Drag u′ or v′. The metric and the components of the white arrow change; its length and the curvature do not.' },
  { id: 'walk', on: ['walk'], title: 'Go for a walk', text: 'With [W] click where you want to stand. You look away from the camera. Walk with W A S D and look around by dragging. [Esc] brings you back.' },
];

export const SURFACE_INFO: InfoContent = {
  title: 'A curved surface',
  badge: 'NUMERICAL',
  badgeDetail: String.raw`The surface, its metric and its curvature are exact formulas (sums of bell-shaped hills on a plane, saddle, sphere or ring). Straightest paths and carried arrows are computed step by step (Runge–Kutta, fourth order, 1 cm per step). The checks show how well speed, direction and enclosed curvature agree.`,
  levels: {
    intuition: String.raw`Walk straight ahead on a hilly field, never turning left or right. Your track is a **straightest path** (a geodesic). On a map it looks bent. Nothing pushed you: **the ground itself decides what straight means.**

Two walkers who start side by side, both straight ahead, do not stay side by side. Behind a hill their tracks cross; on a saddle they part. That is how you notice from inside that a surface is curved, without ever leaving it. The measure for it is the **curvature** K: positive on a top and in a hollow, negative on a pass, zero on a plane and also on a rolled-up sheet of paper.

A second way to notice it: carry an arrow around a loop and take care never to turn it. **It comes back turned.** The angle tells how much curvature the loop encloses.

Coordinates are only labels on the ground. The **metric** says how long a step is that changes the labels by so and so much. Its numbers depend on the labels, the lengths do not. Gravity works the same way in Einstein's theory, with time as one more direction.

Things to try:

- Put one hill in the way of parallel paths: it gathers them like a lens.
- Load "A small planet", take the tool W and walk straight ahead: after about 13 m you are near your start again, but usually not exactly on it.
- On the ring, compare the outer side with the inner side.`,
    equation: String.raw`**Metric:** the length of a small step is

$$\mathrm ds^2 = g_{uu}\,\mathrm du^2 + 2\,g_{uv}\,\mathrm du\,\mathrm dv + g_{vv}\,\mathrm dv^2$$

With other axes, $(\mathrm du,\mathrm dv)^{\mathsf T}=J\,(\mathrm du',\mathrm dv')^{\mathsf T}$, the metric becomes $g'=J^{\mathsf T} g\,J$. The components of an arrow change the opposite way, with $J^{-1}$, so that its length stays.

**Straightest path**

$$\ddot u^k + \sum_{i,j}\Gamma^k_{ij}\,\dot u^i\,\dot u^j = 0$$

The $\Gamma$ (Christoffel symbols) say how the axes themselves turn from place to place. They are not a tensor: in a suitable map all of them are zero at one point. The curvature cannot be made to vanish like that.

**Curvature** (Gauss): $K=\kappa_1\,\kappa_2$, the product of the strongest and the weakest bending. Neighbouring straightest paths at the distance $d$ obey

$$\ddot d = -K\,d$$

**Carrying an arrow once around a loop** turns it by

$$\alpha=\iint_{\text{inside}} K\,\mathrm dA$$

On a sphere with the radius $R$: enclosed area divided by $R^2$.`,
    derivation: String.raw`**Straight ahead, seen from space.** A walker with the velocity $\vec v$ is held on the surface by a force along the normal $\vec n$ only: $\ddot{\vec x} = \mathrm{II}(\vec v,\vec v)\,\vec n$. The second fundamental form II says how strongly the surface bends in the direction of $\vec v$. A carried arrow obeys the same rule, $\dot{\vec a}=\mathrm{II}(\vec v,\vec a)\,\vec n$: it only gives way as much as it must to stay on the ground. That is what the program solves. In the coordinates $u,v$ these are exactly the equations with $\Gamma$, but without trouble at the poles.

**Gauss's remarkable theorem.** $K$ is made of II, which needs the space around. But it can be written with $g$ and its derivatives alone. So beings who live in the surface and never leave it can measure $K$. A sheet of paper can be rolled up without changing $g$, so its $K$ stays 0. It cannot be laid on a sphere without creases.

**Why the arrow turns.** Around a tiny rectangle with the sides $\mathrm du$ and $\mathrm dv$ the turns on opposite sides nearly cancel; what is left is $K\,\mathrm dA$. Fill the loop with tiny rectangles: on all inner sides the turns cancel, only the outer loop remains.

**All together (Gauss–Bonnet).** Over a whole closed surface $\iint K\,\mathrm dA = 2\pi\,\chi$, with $\chi=2$ for everything that can be kneaded from a ball and $\chi=0$ for a ring. Every hill brings as much negative curvature on its slopes as positive on its top. "Conserved & checks" adds it up: $4\pi$ or 0, however you sculpt.

**In four dimensions** $g$ has ten components and the curvature twenty (Riemann). Free fall is the straightest path through spacetime. That is the whole force of gravity.`,
  },
  notes: [
    'Lengths are in metres; the sphere has a radius of 2 m. A path runs 2 m per second of your time.',
    'The surface is lit so that its shape can be seen, which makes its colours darker or brighter. The map beside it shows the pure colours of the scale.',
    'The colour scale is linear for small curvatures and logarithmic beyond 0.1/m². Curvatures above 10/m² have the colour of the end.',
    'The axes u′ and v′ are drawn as 0.8 of a step on the plane and the saddle and as 0.4 of a step (radians) on the sphere and the ring.',
    'On the sphere the coordinates u and v break down at the poles, so the place where they are read stays 3° away. Paths, arrows and walkers have no trouble there.',
    'While you pull at a hill the picture is a little coarser, and very long paths are drawn only in part.',
    'On foot your eyes are 16 cm above the ground, and you walk 80 cm per second.',
  ],
};

export const SURFACE_TERMS: Record<string, string> = {
  metric: 'The metric at the place of your axes, in your axes.',
  arrow: 'The components of the white arrow in your axes.',
  length: 'Its length, from the metric and the components. It does not depend on the axes.',
  gamma: 'The Christoffel symbols: how your axes turn and stretch as you move on. On the bare plane they are 0. They are no tensor: with other axes from place to place they can be made 0 at any one point.',
  path: 'Straight ahead without turning.',
  carry: 'By how much the arrow comes back turned.',
  K: 'The curvature: the product of the strongest and the weakest bending.',
};

export const SURFACE_PRESET_TEXT: Record<string, string> = {
  hill: 'Eleven parallel paths meet one hill. Behind it they cross, as light does behind a lens.',
  dent: 'Two hills and a hollow. The top of a hill and the bottom of a hollow both have positive curvature.',
  sphere: 'The arrow is never turned on its way round, and still comes back turned.',
  planet: 'A little world with hills and hollows. Go for a walk with [W].',
  ring: 'On its outer side the ring gathers paths, on its inner side it drives them apart.',
  saddle: 'Negative curvature everywhere: neighbours part faster and faster.',
};

export const SURFACE_CHALLENGE_HINT: Record<string, string> = {
  quarter: 'The angle is the curvature inside the loop. On this sphere every square metre brings 1/4 radian, and 90° are π/2. Which part of the sphere is that? Pull at the white ball on the loop, or use the slider.',
  flag: 'Drag the tip of the yellow arrow at the start, on the left. The first hill bends the path; aim so that it bends it towards the flag, and come closer step by step.',
};
