import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const MOTION_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag the background to turn the view, scroll to zoom. The string never comes to rest: nothing slows it down.' },
  { id: 'cusp', on: ['reading'], title: 'Wait for the star', text: 'Where the two curves on the ball cross, a point of the string reaches the speed of light for a moment: a cusp. It flashes on the string and on the ball.' },
  { id: 'knock', on: ['poke'], title: 'Knock it', text: 'Drag on the string and let go. Time stands still while you aim. It takes in your push and flies off. [R] gives you the string back as it was.' },
  { id: 'draw', on: ['paint'], title: 'Draw a string', text: 'Draw a closed line on the ball: these are the directions of the waves that run to the left. With [D] you draw those that run to the right.' },
  { id: 'up', on: ['view'], title: 'Let time point up', text: '[U] stacks the past below the present. The veil becomes a tube, the way of the string through space and time.' },
  { id: 'sliders', on: ['slider', 'number'], title: 'Change it', text: 'Length, tension, speed, and curves from formulas are on the right. "Presets" has a whip, a square and a string that flies.' },
];

export const MOTION_INFO: InfoContent = {
  title: 'A moving string',
  badge: 'EXACT',
  badgeDetail: String.raw`The motion is a closed formula, not a simulation in steps: any moment is computed directly, with no error but rounding. It is the exact motion of a free relativistic string (Nambu–Goto) without quantum theory and without gravity. A knock is exact too, as a push in no time at all. **Whether such strings exist, nobody knows:** string theory has no experimental confirmation so far.`,
  levels: {
    intuition: String.raw`Imagine a rubber band without any stuff in it: nothing but tension. Its whole weight is the energy of being stretched. That is the string of string theory, only that this one is a few metres long, so that you can watch it.

Such a string cannot stay still. It pulls itself together, shoots through itself and opens again, for ever, and parts of it are always close to the speed of light.

**Two waves.** Whatever it does is made of two waves: one runs to the left along the string, one to the right, both at the speed of light. Neither changes on its way. On the ball you see the directions that each of them carries: blue for left, pink for right.

**Every spot moves with the mean of the two directions that meet in it.** If they point against each other, the spot stands still. If they agree, it moves at the speed of light. That happens where the two curves cross, and the string gets a sharp tip there, a **cusp**.

Things to try:

- Draw two curves that cross four times, and count the stars.
- Draw one that never crosses the other. It is harder than it looks, and like the seam of a tennis ball.
- Knock the string right at a tip.`,
    equation: String.raw`**The motion** (with $c=1$):

$$\vec X(t,\sigma)=\tfrac12\big[\vec L(\sigma+t)-\vec R(\sigma-t)\big],\qquad \vec L'=\vec l,\ \ \vec R'=\vec r$$

$\vec l$ and $\vec r$ are the directions on the ball: they always have length 1. $\sigma$ counts metres of string **at rest**, so every piece $d\sigma$ carries the energy $T_0\,d\sigma$, wherever it goes.

**Velocity and direction of the string:**

$$\dot{\vec X}=\tfrac12(\vec l+\vec r),\qquad \vec X'=\tfrac12(\vec l-\vec r)$$

From $|\vec l|=|\vec r|=1$ follow the two rules of a relativistic string:

$$\dot{\vec X}\cdot\vec X'=0,\qquad \dot{\vec X}^2+\vec X'^2=1$$

A string moves only across itself, and the faster it is somewhere, the more it is drawn together there. At a cusp $\vec l=\vec r$, so $|\dot{\vec X}|=1$ and $\vec X'=0$.

**The balance:** a string that closes needs $\oint\vec l\,du=\oint\vec r\,dv$, and a string at rest needs both to be zero: the curves have to be balanced around the middle of the ball.`,
    derivation: String.raw`**Where this comes from.** A point takes the path with the most time on its own clock. A string sweeps a surface, and takes the one whose area in space and time does not change to first order (Nambu–Goto):

$$S=-T_0\int \sqrt{(\dot X\cdot X')^2-\dot X^2X'^2}\;d\sigma\,dt$$

If one counts $\sigma$ in energy, this becomes the wave equation $\ddot{\vec X}=\vec X''$ together with the two rules above. Its solutions are two waves.

**Any curve you draw works.** A curve drawn by hand is hardly ever balanced. But there is exactly one speed at which an observer sees it balanced: directions shift towards the front for whoever moves, as the stars do in Relativity (aberration). The program looks for this speed and shows you the string as that observer sees it.

**Period.** After half a period of the waves the string is back in the same place: $\vec X(t+\tfrac L2,\sigma+\tfrac L2)=\vec X(t,\sigma)$ at rest.

**A cusp up close.** There $\vec X'=0$: in the distance $s$ along the string from the tip, the string is only about $s^2$ away from it in one direction and $s^3$ across it. That makes the sharp hook.

**A knock** adds the momentum $\vec\jmath(\sigma)$ to every piece at one moment. A string cannot be pushed along itself, so only the part across it counts, and

$$\varepsilon=|\vec l+\vec\jmath_\perp|=|\vec r+\vec\jmath_\perp|,\qquad \vec l_*=\frac{\vec l+\vec\jmath_\perp}{\varepsilon},\quad \vec r_*=\frac{\vec r+\vec\jmath_\perp}{\varepsilon}$$

are directions of length 1 again: a free string, with $\varepsilon$ times the energy per piece.

**The open string** has only one wave. Its ends throw it back, $\vec r(u)=\vec l(-u)$, so at an end both directions are the same all the time: free ends always move at the speed of light.

**What is left out.** Quantum theory (it decides which vibrations there are, and that strings have 26 or 10 dimensions), the gravity of the string, and that real strings could cut each other.`,
  },
  notes: [
    'Slowed down: light covers 2 m per second of yours, which is 150 million times too slow. What a string of 20 m does here in five seconds would take it 33 billionths of a second.',
    'The strings of string theory would be about 10⁻³⁵ m long. Cosmic strings, an idea about the early universe with the same equation, would be longer than galaxies. Neither has been seen.',
    'Stars and dust are decoration. The dust stands still, so that you can see the string fly. A star at a cusp marks the moment and is no light that the string would give off.',
    'The veil is a long exposure: every metre of string leaves the same light in every moment. It is bright where the string lay close together, and where you look along the surface. Its fine lines are the ways of the two waves.',
    'With time pointing up the height is left out. A string that moves up and down seems to stand still then.',
    'Colours are true to the legend; fast parts also glow more.',
    'After a knock the directions are exact at the ends of the short arcs that a curve is made of, and off by at most 0.06° in between (by up to 2° after very many knocks). Energy and momentum stay exact.',
  ],
};

export const MOTION_TERMS: Record<string, string> = {
  X: 'Where the spot σ of the string is at the time t.',
  l: 'The direction that the wave running to the left carries: a point of the blue curve.',
  r: 'The direction that the wave running to the right carries: a point of the pink curve.',
  v: 'The velocity of a spot, in units of c: the point in the middle between the two directions.',
  E: 'Energy: tension times length at rest. Its mass is this over c².',
  p: 'Momentum: only a knock can change it.',
};

/** Per preset: its title, and what it shows. */
export const MOTION_PRESET_TEXT: Record<string, [string, string]> = {
  circles: ['Two circles', 'Both curves are great circles, one tilted against the other. They cross twice, so twice per period a tip reaches the speed of light.'],
  ring: ['Ring', 'Both curves are the same circle: a ring that shrinks to a point, all of it at the speed of light, and opens again.'],
  rod: ['Doubled rod', 'The same circle, run through the other way round: a string folded in two that turns like a rod, its ends at the speed of light.'],
  openRod: ['Open rod', 'An open string that turns as fast as its energy allows. Particles that spin like this first led to strings.'],
  square: ['Square', 'A string with corners. Every corner splits into two kinks that run around it at the speed of light.'],
  smooth: ['Without cusps', 'Two curves like the seam of a tennis ball that never meet: no point ever reaches the speed of light.'],
  whip: ['Whip', 'An open string with free ends. They always move at the speed of light.'],
  flying: ['Flying string', 'The same laws at half the speed of light: the directions crowd towards the front of the ball.'],
};

export const MOTION_CHALLENGE_TEXT: Record<string, { title: string; goal: string; hint: string }> = {
  twoCusps: {
    title: 'Exactly two cusps',
    goal: 'Draw a closed string that has exactly two cusps per period: no more, no fewer. At least one of its curves has to be drawn by hand.',
    hint: 'Every crossing of the two curves is a cusp. Large, simple loops cross least often. Draw one around the front of the ball, turn the view by a quarter, and draw the other one.',
  },
  stop: {
    title: 'Stop the string',
    goal: 'This string flies past at half the speed of light. Bring it below 0.05 c with at most four knocks.',
    hint: 'Push against the green arrow, at a place where the string lies across it. What a push does along the string is lost.',
  },
};
