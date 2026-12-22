import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const ATOM_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag to turn the atom, scroll to zoom in.' },
  { id: 'cut', on: ['object'], title: 'Cut it open', text: 'Press [C]. The side facing you is taken away, and you see what is inside.' },
  { id: 'mix', on: ['number'], title: 'Change the mixture', text: 'Under "State", choose another n or l, or drag m, the share or the phase. Two different n make the cloud move.' },
  { id: 'repeat', on: ['repeat'], title: 'Look for the electron', text: 'Press [N]: a hundred atoms prepared alike, one look at each. The dots fill the cloud.' },
  { id: 'measure', on: ['measure'], title: 'Measure the energy', text: 'Press [X]. One of the energies comes out, by chance, and the beat stops.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R] to prepare the same mixture again.' },
];

export const ATOM_INFO: InfoContent = {
  title: 'Atoms',
  badge: 'EXACT',
  badgeDetail: String.raw`Every state is the known closed form of the hydrogen atom, and time only turns the phases of the states, so nothing is stepped and no error builds up. The model leaves out the electron's spin, relativity (corrections of about 1 in 20 000), the motion of the nucleus (1 in 2000) and light: a real excited atom would soon send out light and fall to the ground state.`,
  levels: {
    intuition: String.raw`This is a **hydrogen atom**: one electron held by one proton. The cloud shows where the electron is likely to be found. The brighter the cloud, the better the chance. Colour is the **phase** of the wave, as in the wave lab.

The electron does not run round the nucleus on a track. In a state of fixed energy only the colour turns. Where the cloud is bright and where it is dark **does not change at all**. That is why atoms are stable and all alike.

Each such state has three numbers:

- **n** sets the energy and, roughly, the size. The atom grows with $n^2$.
- **l** counts how much the state turns. $l=0$ (s) is round. With $m=0$, $l=1$ (p) has two lobes, and $l=2$ (d) two lobes and a ring.
- **m** says how much of this turning goes round the vertical axis. For $m\neq0$ the cloud is a ring or several, dark on the axis, and the colours run round it once or more.

Now **mix** two states of different energy. Their phases turn at different speeds. Where they agree the cloud is bright, and a moment later it is bright somewhere else: the cloud **swings**. An electron that swings like this gives off light of exactly that frequency. This is where the colours of glowing gases come from.

Things to try:

- Cut open the shells of "5s".
- Mix 1s with 2s instead of 2p. The cloud breathes, but its middle stays in place. Such an atom gives off almost no light.
- "Almost a planet" mixes four large states. The electron really is on one side then, and goes round.
- Take the red-line challenge.`,
    equation: String.raw`**States of fixed energy**, with $a_0 = 0.0529$ nm:

$$\psi_{nlm}(r,\theta,\varphi) = R_{nl}(r)\,Y_{lm}(\theta,\varphi),\qquad E_n = -\frac{13.6\text{ eV}}{n^2}$$

with $n = 1, 2, \dots$, $\;0\le l<n$, $\;-l\le m\le l$. $R_{nl}$ has $n-l-1$ zeros (dark shells), $Y_{lm}$ is dark on $l-|m|$ cones around the axis (one of them can be the plane through the nucleus), and on the axis itself if $m\neq0$. The rest of $m$ is the factor $e^{\mathrm im\varphi}$, which only sets the phase.

**Mixtures.** Any sum is a possible state as well:

$$\psi(t) = \sum_k c_k\,e^{-\mathrm iE_kt/\hbar}\,\psi_k,\qquad \sum_k|c_k|^2 = 1$$

$|c_k|^2$ is the share: the chance of finding the energy $E_k$.

**The beat.** With two energies

$$|\psi|^2 = |c_1\psi_1|^2 + |c_2\psi_2|^2 + 2\,\mathrm{Re}\!\left[c_1^*c_2\,\psi_1^*\psi_2\,e^{-\mathrm i(E_2-E_1)t/\hbar}\right],$$

so the cloud repeats after $T = 2\pi\hbar/(E_2-E_1)$. This is also the period of the light with photon energy $E_2 - E_1$.

**What swings.** The mean position moves only if $\langle\psi_1|\vec r\,|\psi_2\rangle\neq0$. That needs $l$ to differ by exactly 1, and $m$ by at most 1. These are the **selection rules** for light.

**Measuring the energy** gives one $E_n$ with the chance $\sum|c_k|^2$ over the states with this $n$. Only these states are left afterwards.`,
    derivation: String.raw`**Where the states come from.** The electron feels the potential $-e^2/4\pi\varepsilon_0r$. It is the same in all directions, so the equation splits into an angular and a radial one. The angular one is solved by the spherical harmonics $Y_{lm}$. The radial one, in units of $a_0$ and hartree (27.2 eV), is

$$-\tfrac12\,u'' + \Big[\frac{l(l+1)}{2r^2} - \frac1r\Big]u = E\,u,\qquad u = r\,R.$$

Solutions that stay finite at $r=0$ and vanish far away exist only for $E = -1/2n^2$. They are

$$R_{nl} = \sqrt{\Big(\frac2n\Big)^3\frac{(n-l-1)!}{2n\,(n+l)!}}\;e^{-r/n}\Big(\frac{2r}n\Big)^l L^{2l+1}_{n-l-1}\!\Big(\frac{2r}n\Big)$$

with the Laguerre polynomials $L$.

**The picture.** For every pixel the brightness is added up along the line of sight. At each point $\psi$ is computed from this closed form, looked up in a table over $r$ and $\theta$ that is accurate to 0.1 %. Each bit of the cloud also hides a little of what lies behind it. So the brightness on the screen is not a plain sum of $|\psi|^2$: it is made to show the shape.

**The check** under "Conserved & checks" adds up $|\psi|^2$ and $\vec r\,|\psi|^2$ over about 37 000 points of space at the present moment. It does not use that the states are normalised, nor the formula for the mean position. Both must agree.

**The dots** are drawn from $|\psi|^2$ exactly: a state is chosen by its share, a point from that state alone, and it is kept with the probability that the interference allows.

**Larger atoms** are not like this: their electrons repel each other, and no closed form exists. The shapes and names of the states are still used for them as a first picture.`,
  },
  notes: [
    'Every atom is magnified to the same size on the screen. The ruler below it gives the real scale: from 0.6 nm across for 1s to 14 nm for 7s.',
    'Time is slowed down so that the fastest beat of the mixture takes 5 s at speed ×1. The clock shows the real time in femtoseconds.',
    'Full brightness is reached where |ψ|² has the value given in the checks. Brightness follows the square root of |ψ|² (adjustable), so the thin outer parts are visible.',
    'The picture holds 99.9 % of each state. The cloud has no edge in reality; here it is faded out over the last fifth of the radius, where the electron is found in 0.5 to 5 % of all looks.',
    'The nucleus is drawn as a dot. On this scale the real one, 0.0017 pm across, would be far too small to see.',
    'With several states of the same n, this model has them stand still against each other. In a real atom tiny effects (spin, relativity, the vacuum) separate their energies a little, and they drift apart slowly.',
  ],
};

export const ATOM_TERMS: Record<string, string> = {
  share: 'The share of a state: the chance of finding its energy.',
  turn: 'The phase of every state turns, at a speed given by its energy.',
  state: 'A state of fixed energy: n, l, m.',
  level: 'The energy depends on n alone.',
  beat: 'The cloud repeats after this time. Light with this period has the colour given here.',
  swing: 'How far the mean position swings. 0: no light with this beat (a "forbidden" line).',
};

export const ATOM_PRESET_TEXT: Record<string, string> = {
  beat: '1s and 2p in equal parts. The cloud swings up and down 2.5 million billion times a second.',
  ground: 'The electron as deep down as it can be. It fills a ball, densest at the nucleus. Its most likely distance from there is 0.053 nm.',
  dumbbell: 'Two states that turn opposite ways round the axis. Together they do not turn: two lobes along x.',
  hybrid: '2s and 2p have the same energy. Mixed, they are lopsided, and stay so. Chemical bonds use this.',
  clover: 'm = 2 and m = −2 together: four lobes in a ring.',
  ring: 'l and m as large as possible for n = 4: a ring round the axis, with three turns of the colours.',
  shells: 'Five shells with dark gaps between them. Cut it open with C.',
  rydberg: 'Four large rings, n = 4 to 7. They add up on one side only, and this side goes round.',
};

export const ATOM_CHALLENGE_HINT: Record<string, string> = {
  redline: 'The energy difference must be 1.89 eV: look at −13.6 eV/n² for n = 1, 2, 3. And l has to differ by exactly 1.',
};
