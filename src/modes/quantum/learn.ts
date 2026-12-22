import type { LearnChapter } from '../../ui/learnTypes';
import { atomDemo, interferenceDemo, measureDemo, packetDemo, spinDemo, tunnelDemo, waveDemo } from './learnDemos';
import bowl from './learn/bowl.jpg';
import clover from './learn/clover.jpg';
import crossing from './learn/crossing.jpg';
import free from './learn/free.jpg';
import resonance from './learn/resonance.jpg';
import slitsDots from './learn/slits-dots.jpg';
import tunnel from './learn/tunnel.jpg';

const size = { width: 1120, height: 630 };

export const QUANTUM_CHAPTER: LearnChapter = {
  id: 'quantum',
  title: 'Quantum',
  pages: [
    {
      id: 'wave',
      title: 'A wave that gives chances',
      text: String.raw`A thrown ball has a place. An electron is described differently: by a **wave function** $\psi$ (psi). It has a value at every point of space, and it changes in time by a fixed rule, the Schrödinger equation.

What does $\psi$ tell you? Its size, squared, says how **likely** you are to find the electron there:

$$\text{chance to find it in a small piece of space} = |\psi|^2\cdot\text{size of the piece}$$

The electron is **not** smeared out like a cloud of paint. Every time a detector finds it, it finds the whole electron, with its whole charge, at one place. $|\psi|^2$ shows up only when you do the same experiment many times. The chances of all places add up to 1.

What $\psi$ really **is**, beyond giving these chances, is still argued about. The chances themselves have passed every test.`,
      demo: waveDemo,
      picture: { src: bowl, alt: 'A narrow coloured wave packet inside a round blue well on a flat sheet', ...size },
      quiz: [
        {
          question: 'The wave is twice as high in |ψ|² at place P as at place Q. What does that mean?',
          options: [
            { text: 'Two thirds of the electron are at P', why: 'A detector never finds a part of an electron.' },
            { text: 'The electron moves twice as fast at P', why: '|ψ|² is about where it is found, not about speed.' },
            { text: 'A small detector at P finds it twice as often as one at Q', right: true, why: 'That is what |ψ|² gives: a chance per piece of space.' },
          ],
        },
        {
          question: 'You prepare the same wave again and measure once. What do you see?',
          options: [
            { text: 'One dot at one place', right: true, why: 'The curve appears only as many dots pile up.' },
            { text: 'The whole curve, faintly', why: 'One electron gives one finding, not a faint picture.' },
            { text: 'Always the highest point of the curve', why: 'It is the most likely place, but other places happen too.' },
          ],
        },
      ],
      tryIt: { preset: 'bowl', label: 'Open a wave in a bowl' },
    },
    {
      id: 'phase',
      title: 'Phase and interference',
      text: String.raw`At each point $\psi$ is a **complex number**. Think of it as a small clock hand. Its length gives $|\psi|$. The direction it points in is the **phase**, shown here and in the scene as colour.

You cannot measure the phase at one point. But phases decide what happens when two parts of a wave meet. The parts **add as arrows** first, and only then is the result squared:

$$|\psi_1+\psi_2|^2 \neq |\psi_1|^2+|\psi_2|^2$$

Where the two hands point the same way, you get up to **twice** the sum of the two chances. Where they point in opposite directions and are equally long, they cancel: the electron is never found there. This is **interference**, the reason for the stripes behind a double slit.

It is not two electrons bumping into each other. One electron is enough, and the stripes build up dot by dot.`,
      demo: interferenceDemo,
      picture: { src: crossing, alt: 'Two parts of one wave crossing, with stripes where they overlap', ...size },
      quiz: [
        {
          question: 'Two parts of a wave have equal size and opposite phase at a point. What is found there?',
          options: [
            { text: 'Twice as much as from one part', why: 'That happens when the phases are equal.' },
            { text: 'Nothing, the chance is zero', right: true, why: 'The two arrows add up to zero.' },
            { text: 'Negative probability', why: 'A square of a size is never negative.' },
          ],
        },
        {
          question: 'Electrons pass a double slit one at a time. What happens?',
          options: [
            { text: 'No stripes, since there is no second electron to meet', why: 'The two parts of one wave are enough.' },
            { text: 'Each electron leaves a faint striped picture', why: 'Each leaves one dot.' },
            { text: 'Single dots, and after many of them stripes', right: true, why: 'Each dot is drawn from a |ψ|² that has stripes.' },
          ],
        },
      ],
      tryIt: { preset: 'crossing', label: 'Open two crossing waves' },
    },
    {
      id: 'packet',
      title: 'Narrow here, wide there',
      text: String.raw`A moving electron is often a **wave packet**: a short train of waves. Short waves mean fast motion, long waves mean slow motion. More exactly, the wavelength gives the momentum, $p = h/\lambda$.

But a short packet is not made of just one wavelength. To be narrow in place, it has to mix many wavelengths, so many momenta. To have a sharp momentum, it has to be long. The widths obey

$$\Delta x\cdot\Delta p \geq \frac{\hbar}{2}$$

Here $\hbar$ is Planck's constant divided by $2\pi$. This is the **uncertainty relation**. It is not about clumsy instruments. No wave exists that is sharp in both, just as no sound can be a very short click and one pure note.

The mix has a result: the fast parts run ahead and the slow parts fall behind, so a free packet **spreads out**. The narrower it starts, the faster it spreads.`,
      demo: packetDemo,
      picture: { src: free, alt: 'A wave packet that has spread out on its way, with nothing in front of it', ...size },
      quiz: [
        {
          question: 'You squeeze a packet to half its width. Its spread of momentum',
          options: [
            { text: 'doubles', right: true, why: 'For this bell-shaped packet the product of the widths stays at ħ/2.' },
            { text: 'halves', why: 'Then both would get sharp together, which no wave can do.' },
            { text: 'stays the same', why: 'A narrower packet needs a wider mix of wavelengths.' },
          ],
        },
        {
          question: 'Why is there an uncertainty relation?',
          options: [
            { text: 'Because measuring always gives the electron a kick', why: 'It holds for the wave itself, before anyone measures.' },
            { text: 'Because our detectors are not yet good enough', why: 'No better detector can remove it.' },
            { text: 'Because a short wave has to contain many wavelengths', right: true, why: 'Place and momentum are two views of the same wave.' },
          ],
        },
      ],
      tryIt: { preset: 'free', label: 'Open a packet and watch it spread' },
    },
    {
      id: 'walls',
      title: 'Through the wall',
      text: String.raw`Put a wall in the way: a region where the electron would need extra energy $V_0$. A ball with energy $E < V_0$ simply bounces back. It cannot get over.

A wave does not stop dead at the wall. Inside, it fades quickly, but it does not drop to zero at once. If the wall is **thin**, something is left at the far side and travels on. This is **tunnelling**. The thicker or higher the wall, the less gets through, and it falls off very fast.

The opposite surprise happens too: a wall **lower** than the energy can throw part of the wave back.

The electron does not split in two, and it does not borrow energy. The wave splits. A detector then finds the whole electron on one side or on the other. The two numbers are the chances.`,
      demo: tunnelDemo,
      picture: { src: tunnel, alt: 'A wave at a thin orange wall: one part thrown back and one part beyond it', ...size },
      quiz: [
        {
          question: '30 % of a wave got through a wall. You put a detector behind it. What happens with one electron?',
          options: [
            { text: 'It finds 30 % of an electron', why: 'The charge of an electron is never found in parts.' },
            { text: 'In 3 of 10 tries it finds a whole electron, otherwise none', right: true, why: 'The share of the wave is a chance.' },
            { text: 'It finds the electron only if it was fast enough', why: 'Even a wall that no part of the packet could climb over lets some through, if it is thin.' },
          ],
        },
        {
          question: 'A high, thick wall lets only a little through. You make it twice as thick. The share that gets through',
          options: [
            { text: 'falls to much less than half', right: true, why: 'The wave fades by a factor for each bit of thickness, so the factors multiply.' },
            { text: 'falls to exactly half', why: 'It fades faster than that, roughly like an exponential.' },
            { text: 'stays the same', why: 'The longer the way through the wall, the more the wave fades.' },
          ],
        },
      ],
      tryIt: { preset: 'tunnel', label: 'Open a thin wall' },
    },
    {
      id: 'measure',
      title: 'What measuring does',
      text: String.raw`A measurement gives one result, drawn by chance from $|\psi|^2$. Afterwards the wave is different: it is **narrow around the place found**. This jump is called the **collapse**. Measure again at once and you find the electron close by.

A narrow wave has a wide spread of momentum, so it soon spreads out again.

"Measuring" needs no person and no eye. It means that something else, a screen or an atom, ends up carrying a record of where the electron was. And it does not just uncover where the electron was all along: the rules do not say that it had a place before.

Whether the collapse is a real event or only our bookkeeping is a question of **interpretation**. Some readings (many worlds, for example) have no collapse at all, yet predict the same results here.`,
      demo: measureDemo,
      picture: { src: slitsDots, alt: 'The wave behind and in front of two slits, with 1000 dots where single electrons were found', ...size },
      quiz: [
        {
          question: 'What counts as a measurement?',
          options: [
            { text: 'Only when a person looks at the result', why: 'A detector with nobody near it does it too.' },
            { text: 'Any time the electron moves', why: 'Free motion follows the Schrödinger equation and keeps both parts of a wave able to interfere.' },
            { text: 'Anything that keeps a record of where the electron was', right: true, why: 'A screen, a counter or even another particle can hold that record.' },
          ],
        },
        {
          question: 'Right after finding the electron, you measure again. Where is it?',
          options: [
            { text: 'Close to the same place', right: true, why: 'The wave is now narrow there.' },
            { text: 'Anywhere the old wave was', why: 'The old wave is gone: it collapsed.' },
            { text: 'Exactly the same point, without any error', why: 'No detector is perfectly sharp, so the wave keeps a small width.' },
          ],
        },
      ],
      tryIt: { preset: 'slits', label: 'Open the double slit' },
    },
    {
      id: 'atoms',
      title: 'Atoms are standing waves',
      text: String.raw`In an atom the electron is held by the nucleus. Its wave has to fit around it, like the wave on a guitar string has to fit between the ends. Only certain shapes fit, and each has its own energy. In hydrogen:

$$E_n = -\frac{13.6\ \text{eV}}{n^2}$$

The shapes have names like 1s, 2s and 2p. In one of them alone, only the colour turns round: $|\psi|^2$ **never changes**. The electron does not circle like a planet.

Add two shapes with **different** energies and their colours turn at different speeds. Now they help each other here, then there, and the cloud swings at the frequency $(E_2-E_1)/h$. For 1s and 2p that is exactly the frequency of the ultraviolet light hydrogen gives off when it drops from 2p to 1s.`,
      demo: atomDemo,
      picture: { src: clover, alt: 'A cloud of four lobes around a nucleus, neighbouring lobes in opposite colours', ...size },
      quiz: [
        {
          question: 'An atom is in the 1s state alone. How does |ψ|² change with time?',
          options: [
            { text: 'A bright spot runs around the nucleus', why: 'That is the picture of a planet, not of this wave.' },
            { text: 'It does not change at all', right: true, why: 'Only the phase turns, and |ψ|² does not see it.' },
            { text: 'It grows and shrinks', why: 'For that you need a mix of two energies.' },
          ],
        },
        {
          question: 'A mix of 2s and 2p stands still. Why?',
          options: [
            { text: 'Both have the same energy in this model', right: true, why: 'Their phases turn together, so the pattern stays.' },
            { text: 'Because they cancel each other', why: 'Then there would be no electron.' },
            { text: 'Because no mix ever moves', why: '1s with 2p swings to and fro.' },
          ],
        },
      ],
      tryIt: { preset: 'beat', label: 'Open a beating atom' },
    },
    {
      id: 'spin',
      title: 'Spin',
      text: String.raw`An electron behaves like a tiny magnet. This property is called **spin**. It is **not** a little ball turning: as far as we know the electron has no size, and no turning ball would behave like this.

Pick any axis and measure the spin along it. There are only **two** answers, "with the axis" or "against it", never something in between.

For every state of one spin there is one direction where the answer is certain. That is the arrow you see. Measure along an axis at the angle $\theta$ to it, and the chance of "with" is

$$\cos^2\frac{\theta}{2}$$

Afterwards the arrow points along the answer you got. The old direction is lost.

In a magnetic field the arrow circles around the field, about 28 million times a second in a field of 1 mT. A weak field that turns in step with it can tip it over completely.`,
      demo: spinDemo,
      picture: { src: resonance, alt: 'An arrow in a sphere whose tip has wound its way down in a spiral, with the arrows of two magnetic fields', ...size },
      quiz: [
        {
          question: 'A spin points up. You measure along a sideways axis (θ = 90°). What do you get?',
          options: [
            { text: 'Zero, because it has no sideways part', why: 'A spin measurement never gives zero: there are only two answers.' },
            { text: 'One of the two answers, each half the time', right: true, why: 'cos² of 45° is one half.' },
            { text: 'Always "with the axis"', why: 'It is certain only along the arrow itself or against it.' },
          ],
        },
        {
          question: 'Spin up is measured sideways and then up and down again. The second answer is',
          options: [
            { text: 'still certainly "up"', why: 'The sideways measurement replaced the old direction.' },
            { text: 'certainly "down"', why: 'Nothing makes it prefer down.' },
            { text: '"up" or "down" by chance, half each', right: true, why: 'After the first measurement the arrow points sideways.' },
          ],
        },
      ],
      tryIt: { preset: 'sterngerlach', label: 'Open the spin measurements' },
    },
    {
      id: 'scene',
      title: 'What you see in the wave lab',
      text: 'This is the double slit, the scene Quantum starts with, after the wave has met the wall and 1000 runs have been collected. The numbers in the picture match the list below it.',
      picture: {
        src: slitsDots,
        alt: 'The double slit scene with numbered parts',
        ...size,
        markers: [
          { x: 62.5, y: 63.5, title: 'The wall', text: 'Orange means higher than the electron’s energy: a ball could not pass. You can paint your own with the Wall tool.' },
          { x: 48.7, y: 33, title: 'The two slits', text: 'The only openings. The wave goes through both at once.' },
          { x: 21, y: 46, title: 'The part thrown back', text: 'Height and brightness show |ψ|²: the higher, the more likely the electron is found there.' },
          { x: 64, y: 31, title: 'The part that got through', text: 'It fans out. In the dark lines between the fans, the two openings cancel each other.' },
          { x: 45, y: 88, title: 'The colours', text: 'The phase of ψ. Neighbouring stripes of one colour are one wavelength apart.' },
          { x: 31, y: 70, title: 'The dots', text: 'Each is one run of the experiment: one electron, found once. Together they copy |ψ|².' },
          { x: 80.4, y: 41.7, title: 'The inner line', text: 'Beyond it the sheet absorbs the wave, so that nothing comes back from the border.' },
        ],
      },
      quiz: [
        {
          question: 'One part of the scene is low and dark, another high and bright. Where will more dots fall?',
          options: [
            { text: 'On the high, bright part', right: true, why: 'Height and brightness show |ψ|², the chance per area.' },
            { text: 'On the dark part, since the electron is not there yet', why: 'A small |ψ|² means a small chance.' },
            { text: 'Evenly on both', why: 'The dots are drawn from |ψ|².' },
          ],
        },
        {
          question: 'What does one dot stand for?',
          options: [
            { text: 'A piece of one electron', why: 'An electron is only ever found whole.' },
            { text: 'One whole electron, found in one run', right: true, why: 'Only many runs together show the pattern.' },
            { text: 'A place where the wall was hit', why: 'The dots lie where the detector found the electron.' },
          ],
        },
      ],
      tryIt: { preset: 'slits', label: 'Open the double slit' },
    },
  ],
};
