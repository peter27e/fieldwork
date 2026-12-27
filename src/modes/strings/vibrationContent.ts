import type { GuideStep, InfoContent } from '../mode';
import type { ParticleKind } from './sim/vibrationModel';

// String.raw keeps TeX backslashes as written.

export const VIBRATION_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag the background to turn the view, scroll to zoom. On top is the string as it is now, below it its past.' },
  { id: 'build', on: ['build'], title: 'Add a vibration', text: 'Press a field of the pad on the right: one quantum more. The small minus takes one away. Left and right wave have to reach the same level, or it is no particle.' },
  { id: 'ladder', on: ['object'], title: 'Climb the ladder', text: 'The star shows how heavy your state is and how it spins. Press any dot of the ladder, and the program builds a state that belongs there.' },
  { id: 'open', on: ['open'], title: 'Cut it open', text: '[O] turns a closed string into an open one and back. Open strings hold photons, closed ones gravitons.' },
  { id: 'dimensions', on: ['slider', 'number'], title: 'Take away dimensions', text: 'Move the slider from 26 to 10 and watch the dashed line of no mass: the lowest vibration is no longer without mass, and the theory contradicts itself.' },
  { id: 'up', on: ['view'], title: 'Look into the hidden direction', text: '[U] shows it as the height, instead of time. In this direction a string can swing without anyone seeing it move.' },
];

export const PARTICLES: Record<ParticleKind, { name: string; about: string }> = {
  unmatched: { name: 'No particle', about: 'the two waves have different levels' },
  misfit: { name: 'Does not fit', about: '' },
  tachyon: { name: 'Tachyon', about: 'its mass² is negative' },
  photon: { name: 'Photon', about: 'no mass' },
  scalar: { name: 'Particle without spin', about: 'no mass' },
  graviton: { name: 'Graviton', about: 'no mass' },
  dilaton: { name: 'Dilaton or axion', about: 'no mass' },
  hiddenPhoton: { name: 'Photon of a hidden direction', about: 'no mass' },
  hiddenScalar: { name: 'Shape of the hidden space', about: 'no mass' },
  heavy: { name: 'Heavy particle', about: '' },
};

export const VIBRATION_INFO: InfoContent = {
  title: 'Vibrations as particles',
  badge: 'ILLUSTRATION',
  badgeDetail: String.raw`**Exact:** the masses, the spins and the numbers of states of the simplest quantum string, the bosonic one, as long as it is left alone. **An illustration:** the moving shape. A quantum state has no definite shape; you see the classical string that has the same level and the same spin. **Whether particles are strings, nobody knows:** no experiment has confirmed it so far.`,
  levels: {
    intuition: String.raw`A guitar string can sound many notes. The idea of string theory: there is only one kind of string, far too small to be seen, and **what we take for different particles are its different notes.**

**The pad** on the right adds vibrations, one quantum at a time. Overtone 1 is the lowest. Each can turn one way (↺), the other way (↻), or swing to and fro in a direction hidden from us (⇅).

**The ladder** shows what comes out. More vibration is more energy, and energy is mass: a higher rung. How much it turns is its spin: further to the side.

**Lowest vibration, both waves turning the same way:** no mass and spin 2. That is just what a particle of gravity has to be, the graviton. Nobody had put gravity into the theory. It is there because the string is closed, and that is why people took strings seriously.

**At the bottom** is the string that does not vibrate at all. It has less than no mass (mass² is negative). Such a tachyon means that empty space is unstable in this theory, and is one of the reasons why it cannot be the final word. Superstrings do not have it.

Things to try:

- Turn both waves against each other. The string breathes instead of turning, and its spin is 0.
- Use different overtones on the left and on the right: the string becomes a propeller or a star.
- Give only one wave a vibration. No particle comes out: nobody could tell where on the string its beginning is.`,
    equation: String.raw`**Level.** Every quantum of the overtone $n$ counts $n$:

$$N=\sum_n n\cdot N_n,\qquad \tilde N=\sum_n n\cdot \tilde N_n$$

for the waves running left and right. An open string has only one.

**Mass** of an open and of a closed string in $D$ dimensions:

$$\alpha' M^2 = N-\frac{D-2}{24},\qquad \alpha' M^2 = 2\,(N+\tilde N)-\frac{D-2}{6}\quad\text{with } N=\tilde N$$

In $D=26$ this is $N-1$ and $4\,(N-1)$. The constant $\alpha'=1/(2\pi T_0)$ stands for the tension (with $\hbar=c=1$), and $\sqrt{\alpha'}$ is the length of a string.

**Spin.** Every quantum that turns brings $+1$ or $-1$, whatever its overtone. So the largest spin at a mass is reached with the lowest overtone alone:

$$J\le \alpha' M^2+1\ \text{(open)},\qquad J\le \tfrac12\,\alpha' M^2+2\ \text{(closed)}$$

These are the slanting edges of the ladder. In the 1960s the masses and spins of many particles were found to lie on such straight lines, and that was how strings began. (Those particles turned out to be made of quarks, held together by something much like a string.)

**Number of states** with 24 directions to swing in: $1, 24, 324, 3200, \dots$ for each wave.`,
    derivation: String.raw`**Why something is subtracted.** Every overtone in every direction is an oscillator, and quantum theory leaves it half a quantum even at rest: $\tfrac12\sum n$ for each direction. The sum has no end. Cut it off softly:

$$\sum_{n=1}^\infty n\,e^{-\varepsilon n}=\frac1{\varepsilon^2}-\frac1{12}+\dots$$

The first part is an energy per length and belongs to the tension. The second does not depend on how one cuts off. It leaves $-\tfrac1{24}$ for each direction, and the string can swing in $D-2$ of them: across its light, as light itself does.

**Why 26.** At $N=1$ there are $D-2$ states, one for each direction. A particle with mass can be brought to rest, and then all $D-1$ directions of space are alike for it: it would need $D-1$ states. So this one must have no mass:

$$1-\frac{D-2}{24}=0\quad\Rightarrow\quad D=26$$

At $N=2$ there are $\tfrac12(D-2)(D+1)$ states, and that is a complete set for a particle with mass in any $D$.

**Why both waves need the same level.** Moving the beginning of a closed string along it changes nothing one could measure. The quantity that does this moving is $N-\tilde N$, so it has to be zero.

**The 576 states without mass** of the closed string are $24\cdot 24$: 299 for the graviton, 276 for a relative of the photon, 1 for the dilaton, which sets how strongly strings act on each other. From our four dimensions they look like gravitons, photons and particles without spin, depending on which of their directions are hidden.

**Superstrings** have a second kind of vibration that takes away most of the zero-point energy. They need 10 dimensions, have no tachyon, and also contain matter like electrons. This scene does not simulate them.

**The picture.** With the amplitude $\sqrt{\alpha' N_n/n}$ for each wave the classical string has exactly the level and the spin of the state. For a single overtone that turns it is the exact motion of a relativistic string, the ends of an open one at the speed of light. Anything else is the motion in the time of light-cone coordinates, in which vibrations simply add up.`,
  },
  notes: [
    'Every state is drawn equally large. The bar has the length √α′ of a string. How long that is, nobody knows; guesses lie between 10⁻³⁵ and 10⁻³⁴ m, at least ten billion billion times smaller than a proton.',
    'Time is slowed down: the lowest vibration takes 5 s here. T₁ is its period; for a string of 10⁻³⁴ m it would be about 10⁻⁴² s.',
    'The simplest string theory has 22 hidden directions. The picture shows one of them, by colour, or as the height ([U]).',
    'A state with a definite number of vibrations has no definite phase. The phases in the picture are made up.',
    'A string without any vibration is drawn as a point. In quantum theory it still trembles; that is not drawn.',
    'The ladder ends at level 6. The real one goes on for ever.',
    'Stars and dust are decoration.',
  ],
};

export const VIBRATION_TERMS: Record<string, string> = {
  M: 'The mass of the particle, squared, in units of 1/α′.',
  N: 'Level of the wave running to the left: every quantum counts its overtone.',
  Nt: 'Level of the wave running to the right.',
  D: 'Dimensions of space and time together. Drag the number.',
  J: 'Spin in the plane you see: +1 for every quantum that turns one way, −1 for every one that turns the other.',
};

export const VIBRATION_PRESET_TEXT: Record<string, [string, string]> = {
  propeller: ['Propeller', 'The second overtone running left, the lowest one twice running right: a triangle with three sharp points that turns. A heavy particle with spin 3.'],
  photon: ['Photon', 'An open string with one quantum of its lowest vibration: no mass, spin 1.'],
  dilaton: ['Breathing ring', 'The lowest vibration on both waves, turning against each other: no mass and no spin.'],
  hidden: ['Half hidden', 'One wave turns where you can see it, the other swings in a hidden direction. From our four dimensions it looks like a photon.'],
  heavy: ['First heavy rung', 'Two quanta on each wave, all turning the same way: spin 4, the most there is with this mass.'],
  star: ['Star', 'The fourth overtone against four quanta of the lowest one.'],
  chord: ['Chord', 'An open string with three overtones at once, one of them turning backwards.'],
  tachyon: ['Silence', 'A string that does not vibrate. Its mass² is negative.'],
  tooFew: ['Ten dimensions', 'The photon again, but with too few directions: now it has a mass, and the theory no longer fits together.'],
};

export const VIBRATION_CHALLENGE_TEXT: Record<string, { title: string; goal: string; hint: string }> = {
  graviton: {
    title: 'Build the graviton',
    goal: 'Build the particle that would carry gravity: no mass, and spin 2.',
    hint: 'An open string with spin 2 is always heavy, so close it. How low the masses begin depends on the number of dimensions.',
  },
};
