import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const WAVE_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag to turn the view, scroll to zoom. With a tool in hand, drag beside the sheet. The right button slides it.' },
  { id: 'launch', on: ['launch'], title: 'Launch an electron', text: 'Press [2], then drag on the sheet: where you press is where it starts, and the arrow is its speed.' },
  { id: 'paint', on: ['paint'], title: 'Paint a wall', text: 'Press [3] and draw, also while the wave is running. [4] digs a well, [5] erases.' },
  { id: 'measure', on: ['measure'], title: 'Measure', text: 'Press [R], wait about two seconds, then press [X] while the wave is still on the sheet. The electron is found at one place, and the wave shrinks to it.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R]. The same electron starts again from the beginning.' },
  { id: 'repeat', on: ['repeat'], title: 'A hundred runs', text: 'Let the wave pass the slits, then press [N]. Every dot is one electron, found once.' },
];

export const WAVE_INFO: InfoContent = {
  title: 'Wave lab',
  badge: 'NUMERICAL',
  badgeDetail: String.raw`Split-step Fourier method on a grid of $512\times 512$ cells, in 32-bit numbers on the GPU: second order in the time step of 34 as, and without error in space for waves the grid can hold. What is left over is shown live under "Conserved & checks". The same method in 64-bit numbers is tested against closed forms.`,
  levels: {
    intuition: String.raw`This is **one electron**, on a flat sheet 48 nm wide. Quantum mechanics describes it by a wave $\psi$. The wave is not a smeared-out electron. It tells you where you are likely to find it: the higher and brighter the wave, the better your chances.

The wave has a second property that no picture of an electron as a little ball has: a **phase**, shown as the colour. Where two parts of the wave meet with the same colour, they add up. Where they meet with opposite colours, they cancel. That is **interference**, and it makes the stripes behind two slits.

The electron still always arrives in **one** place. Press X to look for it: you find it once, somewhere, and the wave is then concentrated there. Start again with R and you will find it somewhere else. Only many runs together (N) show the pattern, one dot at a time.

A **wall** higher than the electron's energy (orange) would stop a ball for certain. The wave does not end at the wall. It fades inside, and if the wall is thin, a little comes out on the other side: the electron has **tunnelled**.

Things to try:

- Run the double slit, wait until the wave reaches the right edge, and press N a few times. Then erase the wall between the slits, or close one slit, and compare.
- Make the packet in "Free packet" narrower. It falls apart faster: a sharp position means a spread-out speed.
- Load "Tunnelling" and change the thickness of the wall by a single step.
- Paint a ring around a moving packet.`,
    equation: String.raw`**The wave equation** (Schrödinger, 1926)

$$\mathrm i\hbar\,\frac{\partial\psi}{\partial t} = -\frac{\hbar^2}{2m}\nabla^2\psi + V\,\psi$$

with the potential energy $V(\vec r)$: the walls and wells you paint.

**Chances.** The probability of finding the electron in a small area $\mathrm dA$ is $|\psi|^2\,\mathrm dA$, and over the whole sheet it adds up to 1.

**A packet.** At the start $\psi$ is a Gaussian of width $\sigma$ (the standard deviation of $|\psi|^2$ along each axis) times a plane wave $e^{\mathrm i\vec k\cdot\vec r}$. Its mean momentum is $\hbar\vec k$, its wavelength $2\pi/k$, its kinetic energy $\hbar^2k^2/2m$ (plus a little from its width). The momentum is spread by $\hbar/2\sigma$: the smallest spread that Heisenberg's relation $\Delta x\cdot\Delta p\ge\hbar/2$ allows. That makes a free packet widen as

$$\sigma(t) = \sigma\,\sqrt{1 + \Big(\frac{\hbar t}{2m\sigma^2}\Big)^2}.$$

**Tunnelling.** A plane wave of energy $E < V_0$ gets through a wall of thickness $a$ with probability

$$T = \Big[1 + \frac{V_0^2\,\sinh^2(\kappa a)}{4E\,(V_0 - E)}\Big]^{-1},\qquad \kappa = \frac{\sqrt{2m\,(V_0 - E)}}{\hbar}.$$

With a single straight wall on the sheet, the checks panel compares the run with this formula, averaged over the momenta in the packet.

**Two slits.** Slits a distance $d$ apart give stripes on a screen at distance $D$ with spacing about $\lambda D/d$.

**Measuring.** The detector has the resolution $s$. It finds the electron at $\vec r_0$ with the probability that $|\psi|^2$ and its own error give, and the wave afterwards is $\psi(\vec r)\cdot e^{-|\vec r-\vec r_0|^2/4s^2}$, scaled back to total probability 1.`,
    derivation: String.raw`**One step of the solver.** For a short time $\Delta t$ the two parts of the equation are easy one at a time. The potential alone only turns the phase at each place, by $-V\Delta t/\hbar$. The kinetic part alone only turns the phase of each plane wave $e^{\mathrm i\vec k\cdot\vec r}$, by $-\hbar k^2\Delta t/2m$. So

$$\psi(t+\Delta t)\approx e^{-\mathrm iV\Delta t/2\hbar}\;\mathcal F^{-1}\,e^{-\mathrm i\hbar k^2\Delta t/2m}\,\mathcal F\;e^{-\mathrm iV\Delta t/2\hbar}\,\psi(t),$$

where $\mathcal F$ is the Fourier transform. Half of $V$ goes before and half after, which makes the error of a step of order $\Delta t^3$ (Strang splitting). Every factor only turns phases, so the total probability is kept, whatever the step.

**The edge.** The Fourier transform treats the sheet as if it repeated: what leaves on the right would come in on the left. So a layer 6 nm deep along the edge absorbs the wave: there $V$ gets an extra part $-\mathrm i\hbar W$, with $W$ rising smoothly from 0. The probability removed is added up cell by cell and counts as "found at the edge". Slow waves are partly thrown back: about 2 % at 0.09 eV, less than 0.001 % at 0.3 eV.

**Why the detector keeps the momentum.** Multiplying $\psi$ by a real, smooth function changes how large it is, but not how its phase turns from place to place, and that turning is the local momentum. The narrower the detector, the more momenta the new packet contains: the measured electron flies apart faster.

**What a ball could do.** For the tunnel challenge the simulation looks for the lowest pass over your walls, and counts the share of the packet's momenta with enough energy to climb it. Only what gets through on top of that is tunnelling.

**Where the collapse comes from** is not explained by the wave equation. That measuring gives one result with probability $|\psi|^2$ is a rule of its own, tested to great precision. What it means is still discussed.`,
  },
  notes: [
    'Height and brightness are scaled to the largest |ψ|² on the sheet, and the scale follows it. "Largest |ψ|²" in the checks gives the value. Brightness rises with the square root of |ψ|² (adjustable), so weak parts stay visible.',
    'The height of a wall is drawn compressed: a wall of 3 eV has 63 % of the height of an endless one.',
    'Hue is the phase. A constant added to all energies would make all colours turn faster and change nothing else: only differences of phase matter.',
    'One time unit of the solver is 8.64 fs. At speed ×1 one real second shows about 13.5 fs.',
    'A wall is made of whole cells, 0.094 nm each. The wave sees such a wall a little differently from an ideal one: transmission can be off by a few percent.',
    'A wall that changes while the wave is running can give the electron energy, or take some. That is real physics, so the energy check starts anew then.',
    'Repeated runs are drawn from the wave as it is now, instead of playing each run from the start. All of them would give this same wave, so the result is the same.',
    'There is one electron, without spin and without other electrons. It moves in two dimensions only, as in a thin layer.',
  ],
};

/** Shown while a formula term is hovered. */
export const WAVE_TERMS: Record<string, string> = {
  change: 'How the wave changes in time: its phase turns, and with it everything moves.',
  kinetic: 'The curvature of the wave: the kinetic energy. Short waves are fast.',
  wall: 'The potential energy: the walls and wells you paint.',
  psi: 'The wave. Its colour is the phase, its height |ψ|².',
  chance: 'The probability per area of finding the electron.',
  energy: 'Kinetic energy of the middle of the packet. Change it under "Packet".',
  k: 'Wavenumber: how fast the phase turns from place to place. ħ·k is the momentum.',
  T: 'Share that gets through, for a plane wave with the energy of the middle of the packet. "Formula for this packet" in the checks averages over all its energies.',
};

export const WAVE_PRESET_TEXT: Record<string, string> = {
  slits: 'One electron, two openings. The stripes appear only when many runs are collected.',
  tunnel: 'A wall 0.28 nm thick and higher than the energy of the electron. Part of the wave still gets through.',
  bowl: 'A round well that pulls like a spring. The packet circles in it and keeps its shape.',
  corral: 'A ring that the wave cannot leave. It fills up with ripples.',
  crossing: 'The same electron on two ways at once. Where they cross there are stripes.',
  free: 'Nothing in the way. The packet moves and spreads.',
};

export const WAVE_CHALLENGE_HINT: Record<string, string> = {
  tunnel: 'Thin walls let more through: erase part of its thickness or change it under "Wall". An energy just below the top helps, and a long packet has a sharper energy.',
  trap: 'A ring of wall works, and so does a deep well. The packet has to start moving, with at least 0.3 eV. Take your time: press Space to pause and R to go back to the start, draw, then press Space again.',
  fringes: 'Take a small eraser and cut straight through, twice, about 3 nm apart. Let the wave reach the right edge before you press N. Equal slits give the clearest stripes. Only the hits behind the wall count, so the button "1000 runs" is quicker.',
};
