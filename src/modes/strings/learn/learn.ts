import type { LearnChapter } from '../../../ui/learnTypes';
import { dimensionsDemo, notesDemo, rolledDemo, shapeDemo, tensionDemo, tipsDemo, wavesDemo } from './learnDemos';
import circles from './circles.jpg';
import propeller from './propeller.jpg';
import spiral from './spiral.jpg';
import whip from './whip.jpg';
import whole from './whole.jpg';

const size = { width: 1120, height: 630 };

export const STRINGS_CHAPTER: LearnChapter = {
  id: 'strings',
  title: 'Strings',
  pages: [
    {
      id: 'tension',
      title: 'Nothing but tension',
      text: String.raw`Physics describes electrons, quarks and the particles of light as points without any size. **String theory** tries something else: all of them are tiny strings, and they look like points because the strings are so short. One and the same string can vibrate in many ways, and every way of vibrating looks from afar like a particle of its own. One of them would even be the particle of gravity.

**Is that true?** Nobody knows. No experiment has confirmed any of it so far. String theory is a mathematical framework, and as far as anyone can tell it does not contradict itself. Whether nature uses it is open. What you see here is what follows **if** such strings exist.

What is a string made of? Of nothing else: it has no atoms and no parts. All it has is a **tension** $T_0$. That makes it different from a rubber band. When you pull a rubber band long, the same rubber covers more distance and pulls harder and harder. When you pull a string long, there is simply **more string**, just like the rest. It always pulls equally hard, and every metre holds the same energy:

$$E = T_0\,L$$

Energy is mass, $E=mc^2$. So a long string is heavy and a short one is light, and nothing else in it has any weight. A string that moves changes its length all the time while its energy stays the same. So what counts as $L$ here is the length it would have at rest.`,
      demo: tensionDemo,
      quiz: [
        {
          question: 'You pull a string to twice its length. How hard does it pull back?',
          options: [
            { text: 'Twice as hard', why: 'A rubber band would pull harder. In a string, no part is stretched more than before: there is more of it.' },
            { text: 'Exactly as hard as before', right: true, why: 'Its tension is the same everywhere and always.' },
            { text: 'Half as hard, because it gets thinner', why: 'It has no thickness that could shrink, and nothing in it that would have to cover more distance.' },
          ],
        },
        {
          question: 'What gives a string its mass?',
          options: [
            { text: 'The atoms in it', why: 'It has none. It is not made of anything smaller.' },
            { text: 'The energy of its tension', right: true, why: 'E = T₀·L, and energy is mass. That is all there is.' },
            { text: 'The particles that sit on it', why: 'There are none on it. The other way round: the whole string would be the particle.' },
          ],
        },
        {
          question: 'What do experiments say about string theory?',
          options: [
            { text: 'They have confirmed it', why: 'No. The strings would be far too small for every machine we can build.' },
            { text: 'They have ruled it out', why: 'Not that either. Its predictions concern things that nobody can measure so far.' },
            { text: 'Nothing for certain so far', right: true, why: 'It is a mathematical framework that waits for a test.' },
          ],
        },
      ],
      tryIt: { preset: 'whip', label: 'See one that nobody holds' },
      picture: { src: whip, alt: 'An open string with free ends, glowing in front of stars, and the surface it has swept', ...size },
    },
    {
      id: 'waves',
      title: 'Two waves make every motion',
      text: String.raw`Let go of a string, and it moves. It has to: nothing holds against its tension, and nothing slows it down. How it moves looks wild. It is made of only two things.

**Two waves** run along the string, one to the left and one to the right, both at the speed of light. Each carries a direction with it, an arrow of length 1. The arrows do not change on their way.

At every spot of the string, an arrow $\vec l$ of the one wave meets an arrow $\vec r$ of the other. The spot moves with the **mean** of the two (in units of the speed of light):

$$\vec v = \tfrac12\,(\vec l+\vec r)$$

The mean of two arrows of length 1 is never longer than 1. So no spot is ever faster than light, and no rule has to forbid it.

The difference says how the string lies there:

$$\vec X' = \tfrac12\,(\vec l-\vec r)$$

Both together are the whole theory of the moving string. Where the arrows point against each other, the spot stands still and the string is as long as at rest. The more they agree, the faster the spot, and the more the string is **drawn together** there. Energy explains it: a fast metre of string holds more energy than a metre at rest. So the same energy is a shorter piece.

In the scene, all arrows $\vec l$ together are the blue curve on the ball, and all arrows $\vec r$ the pink one. Two curves on a ball: that is a string, and you can draw them.`,
      demo: wavesDemo,
      quiz: [
        {
          question: 'The two arrows at a spot make a right angle. How fast is it?',
          options: [
            { text: 'Half the speed of light', why: 'The mean of two arrows of length 1 at a right angle is longer than ½.' },
            { text: 'About 0.71 c', right: true, why: '½·√(1² + 1²) = 0.707.' },
            { text: 'As fast as light', why: 'Only if both point the same way.' },
          ],
        },
        {
          question: 'Why does a string never go faster than light?',
          options: [
            { text: 'Because of friction', why: 'There is none. It moves like this for ever.' },
            { text: 'Because its velocity is the mean of two arrows of length 1', right: true, why: 'A mean of two is never longer than the longer one.' },
            { text: 'Because it is too heavy', why: 'Weight has nothing to do with it: a light string follows the same rule.' },
          ],
        },
      ],
      tryIt: { preset: 'circles', label: 'Two circles on the ball' },
    },
    {
      id: 'tips',
      title: 'Tips at the speed of light',
      text: String.raw`When both arrows agree at a spot, it moves at the speed of light, and the string has no length there: it turns back on itself in a sharp tip. This is a **cusp**.

In a **flat world** all arrows lie on a circle, and two waves that go round it differently often have to meet somewhere, at every moment. So a flat string keeps its tips for ever. They run around with it, always at the speed of light. Try it out below.

In **space** the arrows lie on a ball. Two curves on a ball cross only in single points. For a cusp, both waves have to be at such a point, **at the same spot of the string at the same moment**. That happens once in every period and is over at once: the star that flashes in the scene.

Can a string avoid it? Two curves that never cross are easy to draw. But for a string at rest, both have to be **balanced around the middle of the ball**, and a curve that is balanced cannot stay on one side. Two such curves nearly always cross. It takes something like the seam of a tennis ball to get around it.

This matters to astronomers. There could be **cosmic strings**, threads left over from the early universe, longer than a galaxy. They follow the same equation. Their cusps would send out bursts of gravitational waves, and detectors look for them. None has been found so far.`,
      demo: tipsDemo,
      quiz: [
        {
          question: 'On the ball, the two curves cross in four points. What does the string do?',
          options: [
            { text: 'It has four tips all the time', why: 'So it would be in a flat world. In space both waves are at a crossing only for a moment.' },
            { text: 'It has four cusps in every period, each for a moment', right: true, why: 'One for each crossing.' },
            { text: 'It breaks in four places', why: 'Nothing happens to it there. It is only very fast and very sharp for a moment.' },
          ],
        },
        {
          question: 'An open string has free ends. How fast are they?',
          options: [
            { text: 'They stand still', why: 'Then something would have to hold them.' },
            { text: 'Always as fast as light', right: true, why: 'The end throws the wave back, so both arrows are the same there, at every moment.' },
            { text: 'It depends on the length of the string', why: 'The length only decides how long a turn takes.' },
          ],
        },
        {
          question: 'Why is the seam of a tennis ball a good curve for a string without cusps?',
          options: [
            { text: 'It is short', why: 'It is rather long, and the length does not matter.' },
            { text: 'It is balanced around the middle, and there is room for a second one like it that never meets it', right: true, why: 'Try the preset "Without cusps".' },
            { text: 'It is a circle', why: 'It is not, and two balanced circles always cross: each of them cuts the ball into two halves.' },
          ],
        },
      ],
      tryIt: { preset: 'smooth', label: 'A string without cusps' },
      picture: { src: circles, alt: 'A string in the moment of two cusps: each is a star, with the string stretched between them', ...size },
    },
    {
      id: 'notes',
      title: 'One string, many particles',
      text: String.raw`A guitar string can sound many notes, and so can the strings of string theory. The lowest way to vibrate is called overtone 1 here. Overtone 2 swings twice as fast, overtone 3 three times as fast, and so on.

**Only whole portions.** Quantum theory hands out vibration in portions, the quanta. One quantum of overtone $n$ costs $n$ steps of energy. All steps together are the **level** $N$ of the string. Energy is mass, so the level says how heavy the string is. For an open one:

$$\alpha' M^2=N-1$$

where $\alpha'$ stands for the tension. So the masses are the rungs of a ladder. From afar nobody sees a string that vibrates. One sees a **particle** with this mass.

**Many on one rung.** Level 2 can be made in two ways: overtone 2 once, or overtone 1 twice. These are two different particles with the same mass. That is so if the string swings in one direction only. It has 24 to choose from, and then level 2 holds 324 particles, and level 3 already 3200.

**Spin.** A vibration can also turn instead of swinging to and fro. Every quantum that turns gives the particle one unit of spin.

**Light and gravity.** One quantum of the lowest overtone has no mass and spin 1. That is how a particle of light has to be. A closed string has two waves, so its lowest vibration has no mass and spin 2, and that is how a particle of gravity has to be. Nobody had put gravity into the theory. It was simply there.

**And the rungs above?** If strings are as short as is often assumed, a particle on the next rung weighs as much as a very fine grain of sand. That is far out of reach for every collider. So all particles we know would have to belong to the rung without mass, and what little mass they have would have to come from somewhere else.`,
      demo: notesDemo,
      quiz: [
        {
          question: 'A string holds overtone 2 twice and overtone 1 once. Which level is that?',
          options: [
            { text: 'Level 3, because it has three quanta', why: 'Not every quantum counts the same: overtone 2 costs two steps.' },
            { text: 'Level 5', right: true, why: '2 + 2 + 1 = 5.' },
            { text: 'Level 2, the highest overtone in it', why: 'All quanta count, not only the highest.' },
          ],
        },
        {
          question: 'What is the difference between two kinds of particles, if this theory is right?',
          options: [
            { text: 'How the string vibrates', right: true, why: 'There is only one kind of string. Everything else is how it moves.' },
            { text: 'What the string is made of', why: 'It is made of nothing, only of its tension. That is the same everywhere.' },
            { text: 'How thick the string is', why: 'It has no thickness.' },
          ],
        },
        {
          question: 'Why did a theory of closed strings catch the eye of physicists?',
          options: [
            { text: 'Its strings had been seen in an experiment', why: 'Nobody has ever seen one.' },
            { text: 'It is easier than all other theories', why: 'It is one of the hardest there are, and much of it is not understood yet.' },
            { text: 'It contains a particle that behaves like that of gravity', right: true, why: 'No mass and spin 2. Quantum theory and gravity had not gone together before.' },
          ],
        },
      ],
      tryIt: { preset: 'propeller', label: 'Build particles yourself' },
      picture: { src: propeller, alt: 'A closed string in the shape of a triangle with sharp points that turns like a propeller, with its past below it', ...size },
    },
    {
      id: 'dimensions',
      title: 'Why 26 dimensions?',
      text: String.raw`In quantum theory nothing ever keeps completely still. Every overtone holds half a quantum even at rest, so overtone $n$ holds $\tfrac n2$ steps. And a string has infinitely many overtones. For every direction in which it can swing, that makes

$$\tfrac12\,(1+2+3+4+\dots)$$

and this grows without end. Is the theory finished before it begins?

**Look closer.** Fade the very high overtones out gently, and the sum becomes finite. It then consists of two parts:

$$\sum_{n\ge1} n\,e^{-n/m}\approx m^2-\frac1{12}$$

The first part is the area under a curve, and it depends on where you fade out. It is an energy that every piece of the string holds, so it counts as part of the tension. The second part is always the same. **It is what is left**, and nobody can get rid of it: $-\tfrac1{24}$ for every direction, with the $\tfrac12$ from above.

**Now count.** If space and time together have $D$ dimensions, a string can swing in $D-2$ of them. With one quantum of the lowest overtone it has

$$\alpha' M^2=1-\frac{D-2}{24}$$

**This has to be zero.** The quantum can swing in $D-2$ directions, so there are $D-2$ kinds of this particle. A particle with mass can stand still. Then all $D-1$ directions of space are alike for it, and it would need $D-1$ kinds. One is missing. Only something that is always as fast as light gets by with one less, as light itself does: in our four dimensions it swings in two directions, across its path.

So the mass has to be zero, and that is only so for $D=26$. No theory before it had said how many dimensions there must be.

**But we see four.** If the theory is right, the others have to be hidden. Superstrings, which also describe matter, need only 10.`,
      demo: dimensionsDemo,
      quiz: [
        {
          question: 'Is 1 + 2 + 3 + 4 + … really −1/12?',
          options: [
            { text: 'Yes, you only have to add long enough', why: 'It gets larger with every step and never comes back.' },
            { text: 'No. −1/12 is what is left when the part that grows is taken off', right: true, why: 'That part belongs to the tension. What is left does not depend on how you fade out.' },
            { text: 'No, the sum is 0', why: 'It grows without end.' },
          ],
        },
        {
          question: 'What goes wrong in this theory with 10 dimensions?',
          options: [
            { text: 'The string does not have enough room', why: 'Room is not the problem: three directions of space are plenty for a string.' },
            { text: 'The string would be faster than light', why: 'It never is, in no number of dimensions.' },
            { text: 'Its lowest vibration would have mass, but one direction too few for that', right: true, why: 'One quantum brings D − 2 kinds, and a particle with mass needs D − 1.' },
          ],
        },
        {
          question: 'Why can light swing in only two directions, although space has three?',
          options: [
            { text: 'Because it is always as fast as light', right: true, why: 'It can never stand still, so the direction it flies in stays a special one.' },
            { text: 'Because the third direction is hidden', why: 'It is not hidden: it is the one the light flies in.' },
            { text: 'Because the third costs too much energy', why: 'It is not a question of energy. There is no such swing.' },
          ],
        },
      ],
      tryIt: { preset: 'tooFew', label: 'Ten dimensions, and what is wrong with them' },
    },
    {
      id: 'rolled',
      title: 'Rolled-up directions',
      text: String.raw`Where could more directions of space hide? A garden hose looks like a line from far away. An ant on it knows better: it can also walk **round** it. A direction of space could be rolled up like this, at every point of space, to a circle too small for anyone to have noticed.

Let $R$ be the radius of the circle, measured in lengths of a string.

**Waves.** Every particle is a wave as well, and a wave has to fit onto the circle: after one round it has to be back where it began. So there is a whole number $n$ of waves on it. They cost

$$\frac nR$$

The smaller the circle, the more a wave costs. Round a tiny circle it costs so much that nobody could ever make one. That is why nobody would have noticed.

**Turns.** A string can do one more thing: be wound round the circle, $w$ times, like a rubber band round a finger. It is as long as the way round, and length costs energy:

$$w\,R$$

The smaller the circle, the **less** that costs.

**Now both together.** On a circle with $R=3$, two waves cost $\tfrac23$ and one turn costs $3$. On a circle with $R=\tfrac13$, one wave costs $3$ and two turns cost $\tfrac23$. These are the same two numbers! It always works like this: for every string on the one circle there is one on the other with exactly the same mass, waves and turns changed over.

So nobody could find out by any measurement which of the two circles is there. $R$ and $\tfrac1R$ are **the same world**, described in two ways. A circle that gets smaller than a string is as good as one that gets larger again. It is as if there were a smallest length. This is called **T-duality**, and only strings have it: points cannot be wound round anything.`,
      demo: rolledDemo,
      quiz: [
        {
          question: 'A hidden circle shrinks to half its size. What happens to the cost of a wave round it?',
          options: [
            { text: 'It becomes half as large', why: 'That is what happens to a turn of the string.' },
            { text: 'It stays as it was', why: 'The wave has to fit onto a shorter way now, so it gets shorter itself.' },
            { text: 'It doubles', right: true, why: 'n/R: half the radius, twice the cost.' },
          ],
        },
        {
          question: 'What can a string do on a hidden circle that a point cannot?',
          options: [
            { text: 'Be wound round it', right: true, why: 'And that costs less, the smaller the circle is.' },
            { text: 'Run round it', why: 'Points can do that, too.' },
            { text: 'Stand still on it', why: 'Points can do that, too: with n = 0.' },
          ],
        },
        {
          question: 'Someone claims to live in a world with R = 4, someone else in one with R = ¼. Who is right?',
          options: [
            { text: 'The first, because hidden circles cannot be so small', why: 'They can. But then they look just like a large one.' },
            { text: 'Both: it is the same world', right: true, why: 'What the one calls waves is what the other calls turns. Every measurement gives the same.' },
            { text: 'One could find out with a precise scale', why: 'No: the masses of all particles are exactly the same.' },
          ],
        },
      ],
      tryIt: { preset: 'spiral', label: 'Watch both circles at once' },
      picture: { src: spiral, alt: 'Two tubes of glass, a wide one and a narrow one, with the same string on each: wound twice on the one, once on the other', ...size },
    },
    {
      id: 'shape',
      title: 'The hidden shape',
      text: String.raw`Superstrings need nine directions of space. We see three, so six would have to be rolled up. They need not be six separate circles. All six together can form one curved **shape**, and there would be one at every point of space. Only certain shapes come into question. They are called **Calabi–Yau spaces**.

**Why the shape matters.** The body of a violin decides how the violin sounds. In the same way, the hidden shape would decide how strings can vibrate: which particles there are, which forces, and how strong they are. Our whole physics would be the sound of this shape.

**How do you look at six dimensions?** Not at all. But you can look at a **shadow**. A cube throws a flat shadow, at times a square, at times a hexagon. One direction gets lost in it, and corners that are far apart may fall on the same spot. A shape with four dimensions throws a shadow with three in just the same way. That is what you see in the scene: a slice of a Calabi–Yau space that lies in four dimensions. In its shadow it seems to pass through itself, but the parts are apart, in the direction that has got lost. The colour shows how far.

**Which shape is it?** That is one of the greatest problems of string theory. Lists contain almost half a billion ways to build such a space, and nobody has found a rule that picks one. So the theory cannot yet say why our world is the way it is. Whether there are hidden dimensions at all, nobody knows either. Experiments look for them, and have found none so far.`,
      demo: shapeDemo,
      quiz: [
        {
          question: 'In the scene the shape seems to pass through itself. Does it?',
          options: [
            { text: 'Yes, it has to, or there would not be enough room', why: 'There is room enough in four dimensions.' },
            { text: 'No, the parts are apart in the direction that the shadow leaves out', right: true, why: 'As with the wires of a cube: in its shadow they cross, on the cube they do not.' },
            { text: 'Only where it is orange', why: 'Orange and blue only show how far a part is out in the fourth direction.' },
          ],
        },
        {
          question: 'What would the hidden shape decide?',
          options: [
            { text: 'Which particles and forces there are', right: true, why: 'Because it decides how strings can vibrate.' },
            { text: 'How large the universe is', why: 'The shape sits at every point of it, however many there are.' },
            { text: 'Nothing, since nobody can see it', why: 'One would not see the shape, but its effects would be everything around us.' },
          ],
        },
        {
          question: 'Why can string theory not say which particles there must be?',
          options: [
            { text: 'Because it has been disproved', why: 'It has not, and it has not been confirmed either.' },
            { text: 'Because it does not contain any particles', why: 'It contains very many: every vibration is one.' },
            { text: 'Because there are very many possible shapes and no rule that picks one', right: true, why: 'Every shape gives a different world.' },
          ],
        },
      ],
      tryIt: { preset: 'whole', label: 'Turn it through the fourth direction' },
      picture: { src: whole, alt: 'A body of 25 curved sheets with holes in it, orange and blue, floating in front of stars', ...size },
    },
  ],
};
