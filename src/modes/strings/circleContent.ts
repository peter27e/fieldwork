import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const CIRCLE_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag the background to turn the view, scroll to come closer. The thinner a tube, the more it looks like a line: that is how a direction of space could hide.' },
  { id: 'radius', on: ['move', 'slider'], title: 'Change the circle', text: 'Drag a tube sideways, or drag in the diagram on the left. One circle shrinks, its partner grows, and both strings keep the same height, which is their mass.' },
  { id: 'wind', on: ['build'], title: 'Wind the string', text: 'Give it momentum (n) and winding (w) with the sliders. What is winding on one side is momentum on the other.' },
  { id: 'rung', on: ['object'], title: 'Press a rung', text: 'Every line between the tubes is a mass a string can have here. Press one, and the string takes this state.' },
  { id: 'swap', on: ['view'], title: 'Change sides', text: '[T] makes the partner the circle. Nothing one could measure has changed.' },
  { id: 'special', on: ['tip'], title: 'Find the special radius', text: 'Move R to exactly 1. The circle is its own partner there, and nothing is smaller than that.' },
];

export const CIRCLE_INFO: InfoContent = {
  title: 'A hidden circle',
  badge: 'ILLUSTRATION',
  badgeDetail: String.raw`**Exact:** all masses, for the simplest quantum string, as long as it is left alone, and that they are the same with the circle and with its partner. **An illustration:** the strings on the tubes. A quantum state has no definite shape. **Whether there are hidden directions, nobody knows.** No experiment has found one so far.`,
  levels: {
    intuition: String.raw`A garden hose looks like a line from far away. An ant on it knows better: it can also walk **round** it. A direction of space could be rolled up like this at every point of space, too small for anyone to have noticed.

**A particle** can only run round such a circle. Its wave has to fit onto the circle, so its momentum comes in steps, and a smaller circle makes them larger. (Green.)

**A string** can do one more thing: be wound round it, like a rubber band round a finger. That takes energy too, and a larger circle takes more. (Purple.)

**Now put both together.** Make the circle smaller: the green steps grow, the purple ones shrink. Look at the partner on the right, whose circle is as large as the first one is small: with momentum and winding exchanged it has **exactly the same masses**. Whatever one measures, one cannot tell in which of the two one lives.

So for strings there is no "smaller than a string". Shrink a circle further, and it behaves like one that grows. This is called T-duality, and no theory of points has it.

Things to try:

- Drag the radius to 5: many green rungs, close together. A large circle is nearly an open direction. Then drag it to 0.2: the same picture in purple.
- Set R = 1, n = 1, w = 1 and no further vibrations: a particle without mass that exists only at this radius.
- Take momentum and winding away. The string then does not notice the circle at all.`,
    equation: String.raw`**Mass** of a closed string with one direction of space rolled up to a circle of radius $R$ (26 dimensions, $\hbar=c=1$):

$$M^2=\left(\frac nR\right)^2+\left(\frac{w\,R}{\alpha'}\right)^2+\frac{2}{\alpha'}\,(N+\tilde N-2)$$

with the momentum $n$ and the winding $w$, both whole numbers, and the levels $N$ and $\tilde N$ of the two waves.

**A condition** connects them:

$$N-\tilde N=n\cdot w$$

A string that is wound and also runs round must have more vibration on one of its waves: you see $|n\cdot w|$ ripples running along it.

**T-duality.** Exchange

$$R\;\leftrightarrow\;\frac{\alpha'}{R},\qquad n\;\leftrightarrow\;w$$

The first two terms change places, the others stay. Every mass is the same, and so is everything else one can calculate. At $R=\sqrt{\alpha'}$ the circle is its own partner.

**Seen from far away** nobody notices the circle. One sees particles of different mass instead, with $n$ and $w$ as two kinds of charge.`,
    derivation: String.raw`**Momentum.** Once round the circle the wave $e^{ipy}$ has to be the same again: $p\cdot 2\pi R=2\pi n$, so $p=n/R$.

**Winding.** Wound $w$ times the string is at least $2\pi R\,|w|$ long. Its tension is $T_0=1/(2\pi\alpha')$, so this costs the energy $|w|\,R/\alpha'$.

**Both waves.** Round the circle the string is $Y=\alpha' p\,\tau-w\,R\,\sigma$, a sum of a wave to the left and one to the right with the momenta

$$p_L=\frac nR-\frac{w\,R}{\alpha'},\qquad p_R=\frac nR+\frac{w\,R}{\alpha'}$$

Changing sides leaves $p_R$ as it is and turns $p_L$ round. Energy and spin contain only the squares $p_L^2$ and $p_R^2$, so nothing changes. That is the whole proof for the free string.

**The condition.** A string must not slide along itself: $\dot X\cdot X'$, added up along it, is zero. The circle gives $-n\cdot w$ to this sum and the vibrations give $N-\tilde N$.

**The special radius.** With $n=w=\pm1$, $N=1$ and $\tilde N=0$ the mass is

$$\alpha' M^2=\left(\frac{\sqrt{\alpha'}}{R}-\frac{R}{\sqrt{\alpha'}}\right)^2$$

It is zero only at $R=\sqrt{\alpha'}$. There are four such states with $n=\pm1$, $w=\pm1$. Together with the two photons that the circle always brings along they turn into the carriers of two new forces, of the same kind as the weak one.

**How small would it be?** If light could run round it, colliders would have noticed a circle larger than about $10^{-19}$ m. If only gravity could, it might be up to about 0.03 mm.`,
  },
  notes: [
    'Both tubes and the radius are to the same scale. The larger one always fills the same space in the picture.',
    'The height shows α′M² and not a length: a string floats at the height of its mass. Swings along the tube are drawn much too small.',
    'Turns that lie exactly on each other are drawn a little apart, so that one can count them.',
    'Only one direction is rolled up here. The other 21 that this theory needs besides are left out.',
    'Time is slowed down: light goes four string lengths √α′ in a second here.',
    'The ladder ends at α′M² = 12. The real one goes on for ever.',
    'Stars, dust and what the glass mirrors are decoration.',
  ],
};

export const CIRCLE_TERMS: Record<string, string> = {
  M: 'The mass of the particle, squared, in units of 1/α′.',
  momentum: 'Energy of running round the circle: larger for a smaller circle.',
  winding: 'Energy of being wound round it: larger for a larger circle.',
  vibration: 'Energy of the vibrations, less what the quantum theory takes off.',
  N: 'Level of the wave running to the left: every quantum counts its overtone.',
  Nt: 'Level of the wave running to the right.',
};

export const CIRCLE_PRESET_TEXT: Record<string, [string, string]> = {
  spiral: ['Twice round', 'Wound twice round the circle, with one step of momentum. For the partner it is the other way round.'],
  wound: ['Rubber band', 'Wound once and at rest. For the partner it is not wound at all and runs round instead.'],
  runner: ['Runner', 'Not wound, but running round a small circle. For the partner it is a rubber band at rest.'],
  crown: ['Crown', 'Three steps of momentum on a string wound once: three ripples run round it.'],
  wide: ['Wide circle', 'The green rungs lie close together: a large circle is nearly an open direction.'],
  narrow: ['Narrow circle', 'Now it is the purple rungs. The masses are the same as with the wide circle.'],
  special: ['The special radius', 'The circle is exactly as large as a string. Momentum and winding together make a new particle without mass.'],
  unaware: ['Not involved', 'Neither momentum nor winding, like a graviton: its mass does not depend on the circle.'],
};

export const CIRCLE_CHALLENGE_TEXT: Record<string, { title: string; goal: string; hint: string }> = {
  own: { title: 'Its own partner', goal: 'Find the radius at which the circle and its partner are the same.', hint: 'Watch how the partner changes while you change the circle. Arrow keys on the slider take small steps.' },
  massless: {
    title: 'Wound, but without mass',
    goal: 'Find a string that is wound round the circle, vibrates, and still has no mass.',
    hint: 'Both momentum and winding cost energy, so take as little as possible of each, and no further vibrations. Then only the radius is left.',
  },
};
