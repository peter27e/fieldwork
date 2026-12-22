import type { LearnChapter } from '../../ui/learnTypes';
import { chargesDemo, fieldDemo, fluxDemo, magnetismDemo, motionDemo } from './learnDemos';
import cyclotron from './learn/cyclotron.jpg';
import dipole from './learn/dipole.jpg';
import gauss from './learn/gauss.jpg';
import quadrupole from './learn/quadrupole.jpg';
import wires from './learn/wires.jpg';

const size = { width: 1120, height: 630 };

export const VECTORS_CHAPTER: LearnChapter = {
  id: 'vectors',
  title: 'Vectors',
  pages: [
    {
      id: 'field',
      title: 'Arrows everywhere',
      text: String.raw`A **vector** is an arrow: it has a length and a direction. "5 metres" is a number. "5 metres to the north" is a vector.

A **field** gives every point in space its own arrow. Wind is a good example: at every place the air moves with some speed in some direction.

The **electric field** $\vec E$ works the same way. Its arrow tells you which way a positive charge would be pushed at that point, and how hard:

$$\vec F = q\cdot\vec E$$

Here $q$ is the charge you put there and $\vec F$ is the force on it. A negative charge is pushed the opposite way.

The small arrows in the picture show the field on the floor. The curves are **field lines**: start anywhere and keep walking in the direction of the arrows. They are easier to read than thousands of arrows.`,
      picture: { src: quadrupole, alt: 'Four charges with field lines between them and small arrows on the floor', ...size },
      demo: fieldDemo,
      quiz: [
        {
          question: 'A negative charge sits where the field points up. Which way is it pushed?',
          options: [
            { text: 'Up', why: 'That is the push on a positive charge.' },
            { text: 'Down', right: true, why: 'A negative charge is pushed against the field.' },
            { text: 'Not at all', why: 'Every charge feels an electric field, also a negative one.' },
          ],
        },
        {
          question: 'What does a field line show you?',
          options: [
            { text: 'The path a thrown charge would fly along', why: 'A charge has momentum and usually leaves the line. The line only shows the push at each point.' },
            { text: 'Where the charges have been', why: 'Lines show the field as it is now, not a history.' },
            { text: 'The direction of the field at every point on it', right: true, why: 'The line always runs along the arrows.' },
          ],
        },
      ],
      tryIt: { preset: 'quadrupole', label: 'Open these four charges' },
    },
    {
      id: 'charges',
      title: 'Charges make the electric field',
      text: String.raw`Around a single charge the field points straight out if the charge is positive, and straight in if it is negative. Its strength at the distance $r$ is

$$|\vec E| = \frac{|q|}{4\pi\,\varepsilon_0\,r^2}$$

The important part is $r^2$ under the line: **twice the distance, a quarter of the field**. The number $\varepsilon_0$ is a constant of nature that sets how strong electricity is.

With several charges, each makes its own field and the arrows are simply **added**. That is why lines run from a positive charge into a negative one, and why there can be spots where everything cancels and the field is zero.

Field lines start on positive charges and end on negative ones. In the 3D view, crowded lines mean a strong field.`,
      picture: { src: dipole, alt: 'A positive and a negative charge joined by field lines', ...size },
      demo: chargesDemo,
      quiz: [
        {
          question: 'You go three times as far from a charge. The field becomes',
          options: [
            { text: 'a ninth', right: true, why: '3 times 3 is 9, and it stands under the line.' },
            { text: 'a third', why: 'That would be 1/r. For a charge it is 1/r².' },
            { text: 'a sixth', why: 'The distance is multiplied by itself: 3 · 3, not 3 + 3.' },
          ],
        },
        {
          question: 'Two equal positive charges. Where can the field be zero?',
          options: [
            { text: 'Nowhere', why: 'Each field alone is never zero, but two arrows can cancel.' },
            { text: 'Exactly in the middle between them', right: true, why: 'There both push equally hard in opposite directions.' },
            { text: 'Beside the pair, on the outside', why: 'Out there both fields point away from the pair, so they add up.' },
          ],
        },
      ],
      tryIt: { preset: 'dipole', label: 'Open these two charges' },
    },
    {
      id: 'magnetism',
      title: 'Currents make the magnetic field',
      text: String.raw`A magnetic field $\vec B$ comes from charges that **move**, for example the current in a wire. Its lines do not start or end anywhere: around a straight wire they are closed circles. They are drawn dashed, so you can tell them from electric lines.

$$|\vec B| = \frac{\mu_0\,I}{2\pi\,\rho}$$

$I$ is the current and $\rho$ is the distance from the wire. Twice the distance gives half the field.

For the direction, use your right hand: point the thumb along the current, and your fingers curl the way $\vec B$ goes. The two wires in the picture carry opposite currents, so their circles turn in opposite directions.`,
      picture: { src: wires, alt: 'Two vertical wires with dashed circles around them and a measuring loop', ...size },
      demo: magnetismDemo,
      quiz: [
        {
          question: 'Where do the magnetic field lines of a wire end?',
          options: [
            { text: 'On the wire', why: 'They run around the wire and never touch it.' },
            { text: 'At the nearest charge', why: 'Electric lines end on charges. Magnetic ones do not.' },
            { text: 'Nowhere, they are closed circles', right: true, why: 'Magnetic lines have no beginning and no end.' },
          ],
        },
        {
          question: 'You turn the current around. What happens to its magnetic field?',
          options: [
            { text: 'It gets weaker', why: 'The strength depends only on how big the current is.' },
            { text: 'It points the other way everywhere', right: true, why: 'The thumb points the other way, so the fingers curl the other way.' },
            { text: 'Nothing', why: 'The direction of the field follows the direction of the current.' },
          ],
        },
      ],
      tryIt: { preset: 'wires', label: 'Open these two wires' },
    },
    {
      id: 'motion',
      title: 'How particles move',
      text: String.raw`Both fields push on a charged particle. Together this is the **Lorentz force**:

$$\vec F = q\cdot(\vec E + \vec v\times\vec B)$$

The electric part $q\cdot\vec E$ pushes along the field and can make the particle faster or slower.

The magnetic part is stranger. The cross product $\vec v\times\vec B$ is at right angles to the velocity $\vec v$ and to $\vec B$. So a magnetic field only pushes **sideways**: it bends the path but never changes the speed. A particle at rest does not feel it at all.

If you are always pushed sideways equally hard, you go in a circle. In the picture, three electrons of different speeds circle around the dashed magnetic lines. The faster ones make bigger circles, yet all need almost exactly the same time for one lap.`,
      picture: { src: cyclotron, alt: 'Three electrons on circles of different size in a vertical magnetic field', ...size },
      demo: motionDemo,
      quiz: [
        {
          question: 'An electron flies through a purely magnetic field. What stays the same?',
          options: [
            { text: 'Its speed', right: true, why: 'The push is always sideways, so it can turn the electron but not speed it up.' },
            { text: 'Its direction', why: 'The push bends the path, unless it flies exactly along the field.' },
            { text: 'Nothing', why: 'The push never acts along the motion, so one thing does stay.' },
          ],
        },
        {
          question: 'A particle is at rest in a magnetic field. It',
          options: [
            { text: 'starts to circle', why: 'Without velocity there is no magnetic push that could start a circle.' },
            { text: 'is pulled along the field lines', why: 'A magnetic field never pushes along its own lines.' },
            { text: 'stays at rest', right: true, why: 'v is zero, so v×B is zero as well.' },
          ],
        },
      ],
      tryIt: { preset: 'cyclotron', label: 'Open these circling electrons' },
    },
    {
      id: 'flux',
      title: 'Counting what is inside',
      text: String.raw`Put a closed bag around some charges and count the field lines through its skin: out counts plus, in counts minus. This count is called the **flux**. **Gauss's law** says it depends only on the total charge inside:

$$\oint_S \vec E\cdot\mathrm d\vec A = \frac{Q_\text{inside}}{\varepsilon_0}$$

The curly S with a circle means "add up over the whole closed surface". Bend the bag into any shape, and the result stays the same. Charges outside do not count: every line they send in also comes out again.

In the picture, orange means the field comes out and blue means it goes in. Inside are +2 nC and −1 nC, so the total is that of +1 nC.

There is a twin law for magnetism, **Ampère's law**. Walk once around a closed loop and add up how much $\vec B$ points along your way: the result depends only on the current passing through the loop.`,
      picture: { src: gauss, alt: 'A closed surface around two charges, coloured orange and blue, with a third charge outside', ...size },
      demo: fluxDemo,
      quiz: [
        {
          question: 'A closed surface contains +3 nC and −3 nC. The flux through it is',
          options: [
            { text: 'that of 6 nC', why: 'Signs count: lines going in are subtracted.' },
            { text: 'zero', right: true, why: 'The charges inside add up to nothing, so as many lines go in as come out.' },
            { text: 'impossible to say without the shape', why: 'That is the surprise in Gauss\'s law: the shape does not matter.' },
          ],
        },
        {
          question: 'You push another charge around outside the surface. The flux',
          options: [
            { text: 'stays the same', right: true, why: 'Each of its lines that enters the surface leaves it again.' },
            { text: 'grows when the charge comes closer', why: 'The field on the surface changes, but the changes cancel in the sum.' },
            { text: 'changes its sign', why: 'Only the charge inside decides the flux.' },
          ],
        },
      ],
      tryIt: { preset: 'gauss', label: 'Open this surface' },
    },
    {
      id: 'scene',
      title: 'What you see in the scene',
      text: 'This is the scene Vectors starts with. The numbers in the picture match the list below it.',
      picture: {
        src: dipole,
        alt: 'The starting scene of Vectors with numbered parts',
        ...size,
        markers: [
          { x: 44, y: 46, title: 'Positive charge', text: 'A small ball, warm in colour. The label is its charge in nanocoulombs (nC).' },
          { x: 56.7, y: 54.4, title: 'Negative charge', text: 'The same in a cold colour. Field lines end here.' },
          { x: 76.8, y: 61.2, title: 'Electric field lines', text: 'Solid lines, brighter where the field is stronger. Magnetic lines are dashed.' },
          { x: 60, y: 82.5, title: 'Equipotential surfaces', text: 'See-through shells. Moving a charge along a shell costs no energy, like walking at one height on a hill.' },
          { x: 23.7, y: 46, title: 'Particle gun', text: 'Shoots a beam of thousands of particles. The colour of the beam shows their speed.' },
          { x: 71.5, y: 35, title: 'Drifting dots', text: 'They only show which way the field points. They are a drawing aid, not real particles.' },
          { x: 85.4, y: 86, title: 'The box and the floor', text: 'The box is 24 cm wide. The grid marks the plane on which you place and move things.' },
        ],
      },
      quiz: [
        {
          question: 'In the scene you see dashed lines. They are',
          options: [
            { text: 'the paths of particles', why: 'Particles draw solid trails behind them.' },
            { text: 'weak electric lines', why: 'Weak electric lines are solid and dark.' },
            { text: 'magnetic field lines', right: true, why: 'Dashed means magnetic, solid means electric.' },
          ],
        },
        {
          question: 'A field line gets brighter towards a charge. That means',
          options: [
            { text: 'the field is stronger there', right: true, why: 'Brightness shows strength. The legend gives the numbers.' },
            { text: 'the charge is positive', why: 'Lines are bright near both signs. The balls tell you the sign.' },
            { text: 'particles are faster there', why: 'That is the colour of a beam, not of a field line.' },
          ],
        },
        {
          question: 'What are the small drifting dots?',
          options: [
            { text: 'Electrons', why: 'Electrons are bent by the fields and leave trails. The dots simply follow the arrows.' },
            { text: 'A drawing aid that shows the direction of the field', right: true, why: 'They have no mass and no charge.' },
            { text: 'Dust in the box', why: 'The box is empty apart from what you place in it.' },
          ],
        },
      ],
      tryIt: { preset: 'dipole', label: 'Open Vectors' },
    },
  ],
};
