import type { LearnChapter } from '../../ui/learnTypes';
import { columnsDemo, determinantDemo, eigenvectorsDemo, flowDemo, orderDemo } from './learnDemos';
import flatten from './learn/flatten.jpg';
import noncommuting from './learn/noncommuting.jpg';
import shear from './learn/shear.jpg';
import spiral from './learn/spiral.jpg';
import stretch from './learn/stretch.jpg';

const size = { width: 1120, height: 630 };

export const MATRICES_CHAPTER: LearnChapter = {
  id: 'matrices',
  title: 'Matrices',
  pages: [
    {
      id: 'columns',
      title: 'A matrix moves space',
      text: String.raw`A **matrix** is a block of numbers. It is also an instruction for moving every point of space at once, as if space were a piece of clay.

You do not need to remember where every point goes. Three arrows are enough: $\vec e_1$, $\vec e_2$ and $\vec e_3$, one step along each axis. **The columns of the matrix are where these three arrows land.**

$$A = \begin{pmatrix} 1 & 1 & 0\\ 0 & 1 & 0\\ 0 & 0 & 1\end{pmatrix}$$

Read the second column from top to bottom: 1, 1, 0. So the second arrow, which pointed straight up, now lands one step to the side and one step up. The other two stay where they were. Everything leans over: this is called a **shear**.

Every other point follows its arrows. A point that was 2 steps along $\vec e_1$ and 3 along $\vec e_2$ ends up 2 steps along the new first arrow and 3 along the new second one. That is why straight lines stay straight and the grid stays even.`,
      picture: { src: shear, alt: 'A grid, a cube and a ball leaning to the right', ...size },
      demo: columnsDemo,
      quiz: [
        {
          question: 'Where does the second column of a matrix come from?',
          options: [
            { text: 'It is the place where the second arrow lands', right: true, why: 'Each column is the new place of one arrow.' },
            { text: 'It is the second point of the grid', why: 'The grid has endless points. The columns say where the three arrows go.' },
            { text: 'It is the second row, turned', why: 'Rows and columns are different things here: the arrows are the columns.' },
          ],
        },
        {
          question: 'A matrix has moved space. What can never have happened?',
          options: [
            { text: 'The grid has become slanted', why: 'That is what the shear does.' },
            { text: 'Everything has become bigger', why: 'Longer arrows make everything bigger.' },
            { text: 'A straight line has become curved', right: true, why: 'Every point keeps its number of steps along the arrows, so lines stay straight.' },
          ],
        },
      ],
      tryIt: { preset: 'shear', label: 'Open this shear' },
    },
    {
      id: 'determinant',
      title: 'What happens to volume',
      text: String.raw`Take a cube of volume 1 and let the matrix act on it. The volume it has afterwards is the **determinant**, written $\det A$. Every other shape grows or shrinks by the same factor.

$\det A = 2$: every volume doubles. $\det A = 1$: the shape may change, but the volume does not, as in the shear.

$\det A = 0$: space is squashed flat, as in the picture. Points that were behind each other are now in the same place, so nobody can tell which was which. There is **no way back**.

$\det A < 0$: space is turned inside out, like your right hand becoming a left hand in a mirror. The cube changes its tint when this happens.`,
      picture: { src: flatten, alt: 'Space squashed onto a plane: the ball has become a disc', ...size },
      demo: determinantDemo,
      quiz: [
        {
          question: 'A matrix has det A = 0.5. A ball of volume 4 becomes',
          options: [
            { text: 'a shape of volume 2', right: true, why: 'Every volume is multiplied by det A, whatever its shape.' },
            { text: 'a shape of volume 4.5', why: 'The determinant multiplies. It is not added.' },
            { text: 'a ball of volume 4', why: 'Only det A = 1 or −1 keeps the volume.' },
          ],
        },
        {
          question: 'When can a matrix not be undone?',
          options: [
            { text: 'If det A is negative', why: 'A mirror image can be mirrored back.' },
            { text: 'If det A = 0', right: true, why: 'Different points land on the same place, so nobody knows where they came from.' },
            { text: 'If det A = 1', why: 'Such a matrix even keeps every volume, and it can be undone.' },
          ],
        },
      ],
      tryIt: { preset: 'flatten', label: 'Open this flat space' },
    },
    {
      id: 'eigenvectors',
      title: 'Directions that stay',
      text: String.raw`Most arrows point somewhere else after the matrix has acted. A few special ones stay on their own line. They only get longer, shorter or flip around. These are the **eigenvectors**, drawn as yellow lines:

$$A\cdot\vec v = \lambda\,\vec v$$

The number $\lambda$ (lambda) is the **eigenvalue**. It says how much the arrow is stretched: 2 is twice as long, 0.5 is half as long, −1 is flipped around.

In the picture space is stretched to twice its width, pressed to half its height and left alone in depth. So the three yellow lines are the axes, with $\lambda = 2$, $0.5$ and $1$.

If a matrix turns space, you usually find only one such line, the axis it turns around. A label like $\lambda = 0.87 \pm 0.5\,\mathrm i$ belongs to the turning: no arrow keeps its direction there, and a yellow ring shows the plane in which space turns.`,
      picture: { src: stretch, alt: 'A stretched ball with three yellow lines along the axes', ...size },
      demo: eigenvectorsDemo,
      quiz: [
        {
          question: 'An eigenvector has λ = −1. What happens to it?',
          options: [
            { text: 'It disappears', why: 'That would be λ = 0.' },
            { text: 'It turns by a quarter', why: 'Then it would leave its line and not be an eigenvector.' },
            { text: 'It keeps its length and points the other way', right: true, why: 'The minus sign flips it on its own line.' },
          ],
        },
        {
          question: 'Turn the plane by a quarter turn. How many real directions stay on their line?',
          options: [
            { text: 'None', right: true, why: 'Every arrow in the plane turns with it. In space, the axis would stay.' },
            { text: 'Two, along the axes', why: 'Each axis lands on the other one.' },
            { text: 'All of them', why: 'Only if nothing turns, for example when everything gets twice as big.' },
          ],
        },
      ],
      tryIt: { preset: 'stretch', label: 'Open this stretch' },
    },
    {
      id: 'order',
      title: 'One after the other',
      text: String.raw`You can let one matrix act and then a second one. Together they are again a single matrix, the **product** $A_1\cdot A_2$. Read it from right to left: $A_2$ acts first.

**The order matters.** Put on your socks and then your shoes, or the other way round: the result is not the same. Here space is first stretched and then turned. Turn first and stretch afterwards, and you get a different shape. In the scene, press X to swap them.

It also works the other way: you can take a matrix apart. **Every** matrix, however wild, is the same three moves: rotate, stretch along the axes, rotate again.

$$A = U\cdot\Sigma\cdot V^\mathsf{T}$$

In the scene, press R to watch the three moves. The middle one turns a ball into an ellipsoid, and the numbers $\sigma$ (sigma) are the lengths of its half-axes.`,
      picture: { src: noncommuting, alt: 'Space stretched and then rotated', ...size },
      demo: orderDemo,
      quiz: [
        {
          question: 'In A₁·A₂·x, what acts first?',
          options: [
            { text: 'A₁', why: 'It is written first but stands further away from x.' },
            { text: 'A₂', right: true, why: 'It stands next to x. Read from right to left.' },
            { text: 'Both at once', why: 'They act one after the other, and the order matters.' },
          ],
        },
        {
          question: 'What can every matrix be taken apart into?',
          options: [
            { text: 'Three shears', why: 'Shears keep the volume, so three of them could never make things bigger.' },
            { text: 'A stretch and nothing else', why: 'Then no matrix could turn anything.' },
            { text: 'Rotate, stretch along the axes, rotate', right: true, why: 'This is A = U·Σ·Vᵀ. For a mirror image one stretch is negative.' },
          ],
        },
      ],
      tryIt: { preset: 'noncommuting', label: 'Open these two matrices' },
    },
    {
      id: 'flow',
      title: 'The same numbers as a flow',
      text: String.raw`So far $A\cdot\vec x$ was the place where a point lands. You can also read it as a **speed**: a particle at the point $\vec x$ moves with the velocity $A\cdot\vec x$.

$$\dot{\vec x} = A\cdot\vec x$$

The dot means "how fast it changes". Now space is a river, and thousands of particles drift in it.

The eigenvalues tell you how it ends. If the real part of every $\lambda$ is negative, everything sinks into the middle. If one is positive, almost everything is carried away. An imaginary part $\pm b\,\mathrm i$ makes the particles circle. In the picture both happen, so they spiral inwards.

Many things in nature behave like this close to rest: a swing that comes to a stop, or a cup of tea cooling down.`,
      picture: { src: spiral, alt: 'Thousands of particles spiralling into the middle', ...size },
      demo: flowDemo,
      quiz: [
        {
          question: 'All λ are real and negative. The particles',
          options: [
            { text: 'sink into the middle without circling', right: true, why: 'Negative means inwards, and no imaginary part means no circling.' },
            { text: 'circle for ever', why: 'For that the real part must be zero and the imaginary part must not.' },
            { text: 'fly away', why: 'That happens when a real part is positive.' },
          ],
        },
        {
          question: 'What is A·x in a flow?',
          options: [
            { text: 'The place the particle jumps to', why: 'That is how you read it as a map.' },
            { text: 'The velocity of a particle at x', right: true, why: 'The dot over the x means how fast the place changes.' },
            { text: 'The time it needs to reach the middle', why: 'A·x is an arrow, not a time.' },
          ],
        },
      ],
      tryIt: { preset: 'spiral', label: 'Open this spiral' },
    },
    {
      id: 'scene',
      title: 'What you see in the scene',
      text: 'This is the scene Matrices starts with. The numbers in the picture match the list below it.',
      picture: {
        src: shear,
        alt: 'The starting scene of Matrices with numbered parts',
        ...size,
        markers: [
          { x: 58.7, y: 52, title: 'The three bright arrows', text: 'The columns of A: where the steps along the axes land. Orange is the first, green the second, blue the third. Drag the ball at the tip to change A.' },
          { x: 50, y: 37, title: 'Thin arrows and grey outlines', text: 'Where everything was before the matrix acted.' },
          { x: 81, y: 32, title: 'The coloured grid', text: 'It moves with space. Its lines keep the colour of the arrow they run along.' },
          { x: 66.5, y: 39.7, title: 'The box', text: 'It was a cube of volume 1, so its volume is the size of det A. Yellow means det A is positive, blue-green means it is negative.' },
          { x: 40.2, y: 58.7, title: 'The ellipsoid', text: 'It was a ball. The colour shows how much each direction was stretched: brighter is more.' },
          { x: 80.4, y: 57.8, title: 'Yellow lines', text: 'Eigenvectors: directions that stay on their line. The label is the stretch λ.' },
        ],
      },
      quiz: [
        {
          question: 'The cube in the scene has turned blue-green. That means',
          options: [
            { text: 'it has become bigger', why: 'Its size shows that, not its tint.' },
            { text: 'it is selected', why: 'A selected object gets its own sliders under Controls.' },
            { text: 'space has been turned inside out', right: true, why: 'The tint shows the sign of det A.' },
          ],
        },
        {
          question: 'What do the grey outlines show?',
          options: [
            { text: 'Shapes before the matrix acted', right: true, why: 'Compare them with the coloured ones to see what A does.' },
            { text: 'Errors in the calculation', why: 'Those are shown as "drift" under Checks.' },
            { text: 'The next step', why: 'The scene shows the start and the result, not a preview.' },
          ],
        },
        {
          question: 'A yellow line has the label λ = 2. An arrow on this line',
          options: [
            { text: 'turns by 2 degrees', why: 'λ is a stretch, not an angle.' },
            { text: 'stays on the line and becomes twice as long', right: true, why: 'That is what an eigenvector does.' },
            { text: 'is the second column of A', why: 'The columns are the orange, green and blue arrows.' },
          ],
        },
      ],
      tryIt: { preset: 'shear', label: 'Open Matrices' },
    },
  ],
};
