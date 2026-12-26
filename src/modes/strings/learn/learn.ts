import type { LearnChapter } from '../../../ui/learnTypes';
import { tensionDemo, tipsDemo, wavesDemo } from './learnDemos';
import circles from './circles.jpg';
import whip from './whip.jpg';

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
  ],
};
