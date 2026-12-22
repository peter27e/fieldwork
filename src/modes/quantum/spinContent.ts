import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const SPIN_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag to turn the view, scroll to zoom.' },
  { id: 'pulse', on: ['launch'], title: 'Send a pulse', text: 'Press [T]. From now on the pink field comes in pulses. It turns in step with the spin, so every pulse tips it further, down or up again.' },
  { id: 'field', on: ['move'], title: 'Turn the field', text: 'Drag the tip of the orange arrow. The spin circles around the field, wherever it points. The pink field is out of step now and hardly does anything.' },
  { id: 'repeat', on: ['repeat'], title: 'Ask a hundred spins', text: 'Press [N]: a hundred spins in this state are measured along the white axis. Drag an end of the axis to turn it.' },
  { id: 'measure', on: ['measure'], title: 'Ask this one', text: 'Press [X]. The answer is + or −, and the spin now points that way.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R]. The spin starts from the beginning.' },
];

export const SPIN_INFO: InfoContent = {
  title: 'Spin',
  badge: 'NUMERICAL',
  badgeDetail: String.raw`Every step of 0.05 ns is a rotation of the state. In a static field this is the exact solution. For the turning field the method (Magnus) has an error of fourth order in the step. In every chance shown here it stays below $10^{-4}$, even after ten minutes at speed ×16. The length of the state is kept to rounding.`,
  levels: {
    intuition: String.raw`An electron is a tiny magnet, and this magnet is called its **spin**. The purple arrow shows its state.

The arrow is **not** a little stick that you could look at. It means: if you measure along **this** direction, the answer is certain. Along any other direction you still get only one of **two** answers, + or −, and the arrow tells you the chances. The closer the axis is to the arrow, the surer the +.

After a measurement the arrow points along the answer. What it was before is gone.

**In a magnetic field** the arrow does not turn towards the field. It **circles** around it, always at the same angle, like a tilted spinning top. Twice the field, twice as fast: 28 million turns per second for every millitesla.

**How to turn it over?** A weak second field (pink) helps, if it turns **in step** with the arrow. Then it pushes in the same sense at every moment, and the small pushes add up. Out of step they cancel. This is **resonance**. MRI scanners do it with the spins of the protons in your body, and some quantum computers with single electrons.

Things to try:

- Watch "Resonance", then switch on "Turn with the pink field": the complicated path becomes a simple circle.
- Compare with "Out of step". The arrow never gets all the way down.
- In "Measuring in a row", measure along x, turn the axis back to z and measure again. The spin was certainly up at the start. Is it still?
- Take the flip challenge.`,
    equation: String.raw`**The state** has two complex numbers, one for each answer along z:

$$|\chi\rangle = a\,|{\uparrow}\rangle + b\,|{\downarrow}\rangle,\qquad |a|^2+|b|^2 = 1$$

The arrow is the vector of the mean values $\vec s = (\langle\sigma_x\rangle,\langle\sigma_y\rangle,\langle\sigma_z\rangle)$. For a single spin its length is always 1, so it ends on a sphere: the **Bloch sphere**. Opposite points of the sphere are the two answers of one measurement.

**Measuring** along the unit vector $\vec n$, at the angle $\theta$ to the arrow:

$$P(+) = \frac{1+\vec s\cdot\vec n}{2} = \cos^2\frac\theta2$$

**In the field** $\vec B$ the energy is $H = \frac\hbar2\,\gamma\,\vec B\cdot\vec\sigma$ with $\gamma = 0.176$ rad/(ns·mT), and the arrow follows

$$\frac{\mathrm d\vec s}{\mathrm dt} = \gamma\,\vec B\times\vec s.$$

It circles with the **Larmor frequency** $f_0 = \gamma B/2\pi$, 28.02 MHz per mT.

**With a turning field** $B_1$ of frequency $f$ across a static field along z, a spin that starts up is found down with the chance (**Rabi's formula**)

$$P(\downarrow) = \frac{\Omega^2}{\Omega^2+\Delta^2}\,\sin^2\!\Big(\tfrac12\sqrt{\Omega^2+\Delta^2}\;t\Big),\qquad \Omega = \gamma B_1,\quad \Delta = 2\pi(f-f_0).$$

In step ($\Delta=0$) it flips completely after $t = \pi/\gamma B_1$. The checks compare the run with this formula.`,
    derivation: String.raw`**From two numbers to an arrow.** With $\sigma_x=\begin{pmatrix}0&1\\1&0\end{pmatrix}$, $\sigma_y=\begin{pmatrix}0&-\mathrm i\\\mathrm i&0\end{pmatrix}$, $\sigma_z=\begin{pmatrix}1&0\\0&-1\end{pmatrix}$ one finds $\vec s = (2\,\mathrm{Re}\,a^*b,\;2\,\mathrm{Im}\,a^*b,\;|a|^2-|b|^2)$. A common phase of $a$ and $b$ drops out: nothing depends on it.

**One step.** For a constant field the solution of $\mathrm i\hbar\,\dot\chi = H\chi$ is a rotation by the angle $\alpha = \gamma B\,\Delta t$ about $\vec n = \vec B/B$:

$$\chi(t+\Delta t) = \Big(\cos\frac\alpha2 - \mathrm i\,\sin\frac\alpha2\;\vec n\cdot\vec\sigma\Big)\,\chi(t)$$

The half angle means that a full turn of the arrow changes the sign of $\chi$. For one spin alone this cannot be seen.

**The turning frame.** Seen from a frame that turns with $B_1$, that field stands still. The turning of the frame itself acts like an extra field $-2\pi f/\gamma$ along z. At resonance it cancels the static field exactly. Only $B_1$ is left, and the arrow simply circles around it, from up to down and back. Off resonance a part of the z field remains, the sum of both is tilted, and a circle around a tilted axis does not reach the bottom.

**Why the sign.** The electron is negative, so its magnet points against its spin. That is why the spin circles in the positive sense around $\vec B$, and why "down" is the state of lower energy.

**What is left out.** A real spin also feels its surroundings and slowly loses its direction. That takes from nanoseconds to seconds, depending on the material. Here it is perfectly alone.`,
  },
  notes: [
    'The sphere is a map of directions, not a place. The spin sits in one point, and so does the field.',
    'Lengths of the field arrows grow with the square root of the field, so that weak ones can still be seen. The labels give the values.',
    '20 ns pass per second at speed ×1.',
    '"100 spins" stands for many spins prepared in the same state, each measured once. The one you see is not among them and is not changed.',
    'Near a coordinate axis a dragged arrow snaps to it. Hold Shift to turn it freely.',
  ],
};

export const SPIN_TERMS: Record<string, string> = {
  spin: 'The state of the spin: the direction in which the answer is certain.',
  field: 'The magnetic field. The spin circles around it.',
  drive: 'The turning field. In step with the spin it tips it over.',
  gamma: 'How fast a field turns the spin: 0.176 rad per ns and mT.',
  chance: 'The chance of the answer +, along the white axis.',
};

export const SPIN_PRESET_TEXT: Record<string, string> = {
  resonance: 'A weak field that turns in step with the spin carries it down and up again.',
  precession: 'A tilted spin circles around the field at a constant angle.',
  detuned: 'The same weak field, 3 MHz too fast. It never gets the spin down.',
  sideways: 'The field lies across the spin: up, down, up, down.',
  sterngerlach: 'No field. Measure along one axis, turn the axis, measure again.',
};

export const SPIN_CHALLENGE_HINT: Record<string, string> = {
  flip: 'Get in step first: a spin in 1 mT turns 28.02 million times a second. Then the length: at 0.1 mT it takes π/(γB₁) ≈ 178 ns to go from top to bottom.',
};
