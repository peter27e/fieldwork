import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const SHAPE_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag to turn the shape and scroll to come closer.' },
  { id: 'turn', on: ['move', 'slider'], title: 'Turn it through the fourth direction', text: 'Drag the dial on the left. The clock turns it too, and [Space] stops and starts the clock. The shape stays the same, only its shadow changes.' },
  { id: 'build', on: ['build'], title: 'Build it piece by piece', text: 'Set the slider "Pieces" to 1, then drag it up to 25. The name above the shape counts holes and open ends.' },
  { id: 'point', on: ['reading'], title: 'Point at it', text: 'The two planes on the left show where this point comes from.' },
  { id: 'everywhere', on: ['view'], title: 'At every point of space', text: '[E] puts a tiny copy at every point of ordinary space. That is the idea of hidden dimensions.' },
];

export const SHAPE_INFO: InfoContent = {
  title: 'The hidden shape',
  badge: 'ILLUSTRATION',
  badgeDetail: String.raw`**Exact:** every point drawn solves the equation of the surface. **An illustration:** you see the shadow of a slice. The whole shape has six dimensions, the slice two, and it lies in four. **Nobody knows** whether nature has hidden dimensions, or which shape they would have.`,
  levels: {
    intuition: String.raw`Superstrings need **nine** directions of space. We see three. The other six could be rolled up so small that nobody has noticed, not to a circle but to a shape like this one: a **Calabi–Yau space**.

**At every point of space** there would be such a shape, as there is a loop at every point of a carpet. Press [E] to see it. Whoever moves through the room moves through it as well, without noticing.

**Why does the shape matter?** Strings are small enough to vibrate in these directions too. As the body of a violin decides how it sounds, this shape would decide which particles there are, which forces, and how strong they are.

**What you see** is a slice. Even that needs four dimensions, so the picture is its shadow. Where the shape seems to pass through itself, the two parts are apart in the fourth direction: look at the colours, orange is out one way and blue the other. It turns through this direction as time runs; [Space] stops it and starts it again.

**Which shape is the right one?** That is the trouble. Lists hold almost half a billion ways to build one, and nobody has found a rule that picks one. This one, the best known, would give 100 families of particles. We see three.`,
    equation: String.raw`**The slice** is the surface

$$z_1^5+z_2^5=1$$

with two complex numbers $z_1,z_2$: four real directions, two conditions, so two dimensions are left.

**In 25 pieces.** With $\zeta=x+iy$, $-1\le x\le 1$, $0\le y\le\frac\pi2$ and $k_1,k_2\in\{0,\dots,4\}$

$$z_1=e^{2\pi ik_1/5}\,(\cosh\zeta)^{2/5},\qquad z_2=e^{2\pi ik_2/5}\,(-i\sinh\zeta)^{2/5}$$

solves the equation, because $\cosh^2\zeta-\sinh^2\zeta=1$. Each piece is the same patch, turned by fifths of a circle in both planes.

**The shadow** takes both real parts and a mixture of the imaginary ones:

$$\left(\operatorname{Re}z_1,\;\operatorname{Re}z_2,\;\cos\alpha\cdot\operatorname{Im}z_1+\sin\alpha\cdot\operatorname{Im}z_2\right)$$

What it leaves out, $\cos\alpha\cdot\operatorname{Im}z_2-\sin\alpha\cdot\operatorname{Im}z_1$, is the colour.

**The whole space** is the quintic

$$Z_0^5+Z_1^5+Z_2^5+Z_3^5+Z_4^5=0$$

with five complex numbers, of which only the ratios count: four ratios, one condition, so three complex or six real dimensions.`,
    derivation: String.raw`**Why these spaces?** Without matter Einstein's equation says that space has no Ricci curvature, $R_{ab}=0$. It may still be curved. Closed spaces of this kind with six dimensions, in which one of the symmetries of superstrings (supersymmetry) survives, are the Calabi–Yau spaces. That such a geometry exists on the quintic was conjectured by Calabi and proved by Yau in 1977. There is no formula for it. This picture shows the shape as it lies in the space of the $z$, not its true distances.

**Counting holes.** At $z_2=0$ five pieces meet, and at $z_1=0$ too. The 25 pieces have 60 different corners and 100 different edges:

$$60-100+25=-15=2-2\cdot h-e$$

With $e=5$ open ends there are $h=6$ holes. The ends go on for ever: there $|z_1|$ and $|z_2|$ grow, and the picture is cut off at $|x|=1$. A smooth curve of degree $d$ has $\frac{(d-1)(d-2)}2$ holes, for $d=5$ again 6.

**Families of particles.** The whole quintic has the Euler number $-200$. In the simplest superstring models the number of families is half of that without the sign, so 100. Other Calabi–Yau spaces give three.

**Turning in four dimensions** keeps all lengths. A turn by $\alpha$ in the plane of $\operatorname{Im}z_1$ and $\operatorname{Im}z_2$, then the last coordinate dropped: that is the shadow above.`,
  },
  notes: [
    'A slice of two dimensions, through a space of six, seen as a shadow in three.',
    'The picture is cut off at |x| = 1. The surface goes on without end there.',
    'Nothing here has a size. If there were hidden dimensions, a guess is 10⁻³⁵ m; nobody has seen any.',
    'The turning has nothing to do with time in nature. The clock counts degrees.',
    'The copies are drawn far too large and far too few: there would be one at every point, without gaps.',
    'Light, lamps, stars and what the body mirrors are decoration.',
  ],
};

export const SHAPE_TERMS: Record<string, string> = {
  z1: 'A complex number: two directions, a real and an imaginary one.',
  z2: 'A second complex number: two more directions.',
  zeta: 'The place on a piece: ζ = x + iy, x from −1 to 1, y from 0 to π/2.',
  k: 'Which of the 25 pieces: five turns in each plane.',
  alpha: 'The angle of the shadow. At 0° it shows Im z₁, at 90° Im z₂.',
};

export const SHAPE_PRESET_TEXT: Record<string, [string, string]> = {
  whole: ['The whole slice', 'All 25 pieces: six holes and five open ends.'],
  one: ['One piece', 'A single patch. All others are the same one, turned by fifths of a circle.'],
  flower: ['Five round a corner', 'Five pieces meet in a point and close to a disc. It is smooth there.'],
  everywhere: ['At every point of space', 'Ordinary space as a lattice, with the same small shape at each of its points.'],
};
