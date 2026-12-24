import type { LearnChapter } from '../../../ui/learnTypes';
import { arrowDemo, cutDemo, flipDemo, inertiaDemo, mapDemo, mohrDemo, topDemo, triangleDemo } from './learnDemos';
import bend from './bend.jpg';
import hill from './hill.jpg';
import planet from './planet.jpg';
import pull from './pull.jpg';
import top from './top.jpg';
import wingnut from './wingnut.jpg';

const size = { width: 1120, height: 630 };

export const TENSORS_CHAPTER: LearnChapter = {
  id: 'tensors',
  title: 'Tensors',
  pages: [
    {
      id: 'arrow',
      title: 'An arrow and its numbers',
      text: String.raw`An arrow drawn on the floor is just there. To tell someone about it on the phone, you need numbers, and for numbers you need **axes**: "3 steps this way, 2 steps that way". The two steps are the axes, the counts are the **components**.

Someone who chose other axes gets other components. The arrow is the same. If your steps get twice as long, the counts are halved: components change **the opposite way** to the axes, exactly so that the arrow stays.

How long is the arrow? With steps of length 1 at a right angle, Pythagoras' rule tells you. With slanted or stretched axes it gives a wrong answer. You also have to know how long the steps are and what angle they make. These three numbers are the **metric**:

$$g_{ij} := \vec e_i\cdot\vec e_j,\qquad \text{length}^2 = g_{11}\,a^1a^1 + 2\,g_{12}\,a^1a^2 + g_{22}\,a^2a^2$$

(The small number above is an index, not a power.) Stretch or slant the axes, and both the $a^i$ and the $g_{ij}$ change. The length does not.

That is the idea of a **tensor**: a thing with components that change with the axes by a fixed rule, so that all of them together always describe the **same thing**. An arrow needs one index. The metric needs two, and is written as a table. So do the stress in a beam and the inertia of a body, which come next.`,
      demo: arrowDemo,
      quiz: [
        {
          question: 'You make both steps three times as long. What happens to the components of the same arrow?',
          options: [
            { text: 'They become three times as large', why: 'Then the arrow would be nine times as long. Longer steps: fewer of them.' },
            { text: 'They become a third', right: true, why: 'Three times the step, a third of the count: the same arrow.' },
            { text: 'They stay as they are', why: 'Then the arrow would have grown with the steps.' },
          ],
        },
        {
          question: 'A table of numbers is a tensor if',
          options: [
            { text: 'its numbers are the same in all axes', why: 'The numbers do change. What they describe does not.' },
            { text: 'it has nine entries', why: 'A timetable can have nine entries as well.' },
            { text: 'its numbers change with the axes by the rule that keeps the thing itself the same', right: true, why: 'That rule is what makes it more than a table.' },
          ],
        },
        {
          question: 'With your axes, g₁₂ is not 0. This means',
          options: [
            { text: 'your axes are not at a right angle', right: true, why: 'g₁₂ = e₁·e₂, and that is 0 only for a right angle.' },
            { text: 'the plane is curved', why: 'Slanted axes on a flat sheet do this too. Curvature shows only in how g changes from place to place, and not even then for certain.' },
            { text: 'the arrow has no length', why: 'Its length follows from g and the components, as always.' },
          ],
        },
      ],
      tryIt: { preset: 'hill', label: 'Turn axes on a hilly ground' },
    },
    {
      id: 'cut',
      title: 'The force on a cut',
      text: String.raw`Pull on a steel bar. Every part of it now pulls on its neighbour. To see that force, **cut** the bar in your mind and ask: what must the removed part have done to the rest, so that the rest stays at rest? Force divided by the area of the cut is the **stress**, in megapascals: 1 MPa is about the weight of 100 g on one square millimetre.

Now cut at a slant. The force on the cut is no longer at a right angle to it. One component of the force **pulls or pushes** across the cut. The other acts **along** it: that is **shear**, which tries to slide the two sides past each other.

At one point there are endlessly many cuts, each with its own force. Do you need endlessly many arrows? No. A small wedge must not start to move, and from that Cauchy found that the force per area $\vec t$ depends on the direction $\vec n$ of the cut in the simplest way possible:

$$\vec t = \sigma\cdot\vec n$$

One table, the **stress tensor** $\sigma$, holds the answer for every cut. Its first column is the force per area on a cut that faces along the first axis, and so on.

The table is **symmetric**: $\sigma_{xy}=\sigma_{yx}$. Otherwise a small cube would start to spin all by itself.`,
      demo: cutDemo,
      picture: { src: pull, alt: 'A pulled steel block, cut open at a slant: the force on the cut, its pull and its shear', ...size },
      quiz: [
        {
          question: 'A bar is only pulled lengthwise. On a cut at a slant you find',
          options: [
            { text: 'pull and shear', right: true, why: 'The force still goes lengthwise, and that is partly along the slanted cut.' },
            { text: 'only pull', why: 'That holds only for the cut straight across.' },
            { text: 'nothing, because nothing slides', why: 'It does not slide because the material holds against the shear. The shear is there.' },
          ],
        },
        {
          question: 'Why is one arrow not enough to describe the stress at a point?',
          options: [
            { text: 'Because forces there change with time', why: 'Even if the load never changes, one arrow is not enough.' },
            { text: 'Because the force depends on which way the cut faces', right: true, why: 'For every direction another arrow: a table that turns directions into arrows.' },
            { text: 'Because steel has many atoms', why: 'The atoms do not matter here. It is about the directions of cuts.' },
          ],
        },
        {
          question: 'You turn your axes. What happens to the force on a certain cut?',
          options: [
            { text: 'It turns with them', why: 'Your axes are only a way to write it down.' },
            { text: 'It gets larger or smaller', why: 'The bar does not know about your axes.' },
            { text: 'Nothing', right: true, why: 'σ, n and t get different components, and describe the same cut and the same force.' },
          ],
        },
      ],
      tryIt: { preset: 'pull', label: 'Cut a steel block open' },
    },
    {
      id: 'mohr',
      title: 'Main directions and Mohr’s circle',
      text: String.raw`Turn your axes and the components of the stress change. For every load there is a special orientation of the axes in which **all shear is gone** and only pulls and pushes are left. These are the **main directions**, always at right angles to each other. In the language of matrices: eigenvectors of $\sigma$, with the **main stresses** (also called principal stresses) $\sigma_1\ge\sigma_2\ge\sigma_3$ as eigenvalues.

Now take a load in one plane, and call its two main stresses there $\sigma_a$ and $\sigma_b$. For a cut that stands upright on this plane and faces at the angle $\vartheta$ from the direction of $\sigma_a$:

$$\sigma_n = \tfrac{\sigma_a+\sigma_b}{2}+\tfrac{\sigma_a-\sigma_b}{2}\cos 2\vartheta,\qquad \tau = \tfrac{\sigma_a-\sigma_b}{2}\sin 2\vartheta$$

Mark each cut as a point, its pull to the right and its shear upwards: the points form **Mohr's circle**. Turn the cut by 45°, and you go a quarter of the way around. So the most shear is always at 45° between two main directions, and it equals the radius. That is why a bar of soft steel, pulled too hard, starts to slip along lines at about 45°. In a twisted rod it is the other way round: the most shear is straight across, and the largest pull is at 45° to the rod. Chalk is weak against pull, so twisted chalk breaks along a screw line.

Some numbers never change, whatever the axes: the sum of the diagonal, the determinant and one more. They are the **invariants**. In a material that is the same in all directions, what happens can only depend on them. Metals do not mind equal pressure from all sides; they give way when the **differences** get too large. One number for it is the **von Mises stress**. When it reaches the yield strength, the metal gives way and stays bent.`,
      demo: mohrDemo,
      picture: { src: bend, alt: 'A pulled and sheared block, cut open, with axes turned away from its edges', ...size },
      quiz: [
        {
          question: 'A diver’s steel knife is under the same pressure from all sides, very deep down. How large is Mohr’s circle?',
          options: [
            { text: 'Very large, as the pressure is', why: 'The pressure moves the circle to the side. Its radius is a difference.' },
            { text: 'A single point', right: true, why: 'All main stresses are equal, so there is no shear on any cut, and the knife does not yield.' },
            { text: 'As large as the yield strength', why: 'The size depends on the differences between the main stresses, and here they are 0.' },
          ],
        },
        {
          question: 'The main stresses are 100 MPa and 0. How large is the shear on the cut half way between the two directions?',
          options: [
            { text: '0', why: 'That holds in the main directions themselves.' },
            { text: '100 MPa', why: 'The radius is half the difference.' },
            { text: '50 MPa', right: true, why: '(100 − 0)/2, at 45°.' },
          ],
        },
        {
          question: 'Which of these does not depend on your axes?',
          options: [
            { text: 'The sum of the pulls on the diagonal', right: true, why: 'It is one of the invariants (mathematicians call it the trace). On the circle: the two points are opposite each other, so their middle stays.' },
            { text: 'The entry σ_xy', why: 'In the main directions it is even 0.' },
            { text: 'The largest entry in the table', why: 'It changes as you turn your axes.' },
          ],
        },
      ],
      tryIt: { preset: 'bend', label: 'Turn axes in a loaded block' },
    },
    {
      id: 'inertia',
      title: 'Hard to turn: which way?',
      text: String.raw`Pushing something heavy is equally hard in every direction. **Turning** it is not. Take a broom: turning it about its own stick is easy, swinging it end over end is not. What counts is how far the mass is from the axis: $I=\sum m\,r^2$, the **moment of inertia**.

And there is a surprise. Turn a lopsided body about a fixed axle. Its **angular momentum** $\vec L=\sum m\,\vec r\times\vec v$ need not point along the axle. A slanted dumbbell shows it: the masses go round in circles, but $\vec L$ is at a right angle to the rod.

So the angular velocity $\vec\omega$ and $\vec L$ are two different arrows. What turns one into the other is a table again, the **inertia tensor**:

$$\vec L = I\cdot\vec\omega,\qquad I=\sum m\,\bigl(r^2\,\mathbb 1-\vec r\,\vec r^{\mathsf T}\bigr)$$

(Here $\vec r$ is the position of a mass, seen from the point that stays in place, and $r$ its length. $\mathbb 1$ is the unit matrix, and $\vec r^{\mathsf T}$ is $\vec r$ written as a row.)

As the slanted dumbbell turns, $\vec L$ goes round with it. To change it takes a **torque**, a twisting force. The bearings have to supply it, and the whole thing shakes. That is why a car wheel gets small weights on its rim: they put the centre of mass on the axle and make $\vec L$ point along it.

$I$ is symmetric too, so **every** body, however odd its shape, has three main axes at right angles through its centre of mass. About them, and about no others, it turns without shaking. (A very symmetric body has more than three.)`,
      demo: inertiaDemo,
      quiz: [
        {
          question: 'About which axis is a long, thin rod easiest to turn?',
          options: [
            { text: 'About its own length', right: true, why: 'Then all the mass is close to the axis.' },
            { text: 'Across it, through the middle', why: 'Then the ends are far from the axis, and r counts squared.' },
            { text: 'Across it, through one end', why: 'That is the hardest of the three.' },
          ],
        },
        {
          question: 'Why does a badly balanced wheel shake?',
          options: [
            { text: 'Because it is too heavy', why: 'A heavy but balanced wheel runs smoothly.' },
            { text: 'Because it turns too slowly', why: 'It shakes more the faster it turns.' },
            { text: 'Because L is not along the axle and has to be turned round all the time', right: true, why: 'This takes a torque that goes round with the wheel, and the bearings feel it. (If the centre of mass is off the axle, a force comes on top.)' },
          ],
        },
        {
          question: 'You set a freely floating body spinning about an axis that is not a main axis. Afterwards',
          options: [
            { text: 'it keeps turning about this axis', why: 'That works only for main axes.' },
            { text: 'its axis of rotation wanders', right: true, why: 'L stays fixed in space, ω is at an angle to it, and the body keeps turning. So ω must keep changing.' },
            { text: 'it stops soon', why: 'Without a torque L and the energy stay.' },
          ],
        },
      ],
      tryIt: { preset: 'dumbbell', label: 'Throw a lopsided dumbbell' },
    },
    {
      id: 'flip',
      title: 'Why the wing nut turns over',
      text: String.raw`In 1985 the cosmonaut Vladimir Dzhanibekov saw a wing nut fly off its bolt in a space station. It floated along, spinning. Then it suddenly turned over by 180°, went on, turned back, and so on. **Nothing had touched it.** You can see the same with a book held shut by a rubber band, or with a phone over a bed: about two of its axes it flies calmly, about the third it always turns over.

Two things stay the same during the flight: the energy and the angular momentum $\vec L$. In space $\vec L$ is a fixed arrow. But the body turns, so **seen from the body** $\vec L$ wanders. Its length stays: it moves on a **sphere**. Its energy stays as well:

$$2\,E = \frac{L_1^2}{I_1}+\frac{L_2^2}{I_2}+\frac{L_3^2}{I_3}$$

So it can only move along the line where the sphere cuts this ellipsoid. Look at these lines. Around the axis with the **largest** and the one with the **smallest** moment of inertia they are small closed loops: whoever starts nearby stays nearby. But at the **middle** axis two lines cross, like paths on a mountain pass. Whoever starts just beside it is led away, right round to the other side: the body turns over.

Euler wrote the equation down in the 18th century. In the axes of the body, with no torque:

$$\dot{\vec L} = \vec L\times\vec\omega$$

(The dot means: how fast it changes.) Nothing about flipping was put into the program. It follows from this one line.`,
      demo: flipDemo,
      picture: { src: wingnut, alt: 'A wing nut of cubes in the middle of turning over, with the winding way of its axis', ...size },
      quiz: [
        {
          question: 'About which axis does a thrown book turn over?',
          options: [
            { text: 'The one with the smallest moment of inertia', why: 'Around this one the lines are small loops: calm.' },
            { text: 'The one with the largest', why: 'Also calm. That is how a frisbee flies.' },
            { text: 'The one with the middle value', right: true, why: 'There the lines of equal energy cross, and any small error grows.' },
          ],
        },
        {
          question: 'What turns the wing nut over?',
          options: [
            { text: 'Nothing from outside. L stays fixed; the body moves around it', right: true, why: 'Energy and L stay the same all the time.' },
            { text: 'The air in the station', why: 'It happens in empty space just the same.' },
            { text: 'What is left of gravity', why: 'It acts on all parts alike and does not turn a floating body.' },
          ],
        },
        {
          question: 'You throw it more exactly about the middle axis. Then',
          options: [
            { text: 'it never turns over', why: 'Only with an error of exactly zero, and that nobody can do.' },
            { text: 'it takes longer before it turns over', right: true, why: 'The error grows by the same factor in every second, so a smaller one needs longer.' },
            { text: 'it turns over at once', why: 'The other way round: a small error needs time to grow.' },
          ],
        },
      ],
      tryIt: { preset: 'wingnut', label: 'Throw a wing nut' },
    },
    {
      id: 'top',
      title: 'Why a top does not fall',
      text: String.raw`Stand a pencil on its tip and it falls over. A top leans just as much and does not fall. Gravity pulls at both.

Gravity acts at the centre of mass, at the lever arm $\vec r$ from the tip. That is a torque, and torque says how fast the **angular momentum** changes (that is what the dot means):

$$\dot{\vec L}=\vec r\times m\,\vec g$$

Now look at the direction. $\vec r$ leans outwards and $\vec g$ points down, so the torque is **level and sideways**, at a right angle to both. The pencil has no $\vec L$ at first. It gets one, sideways, and that means: it tips over. The top already has a long arrow $\vec L$ along its axle. Adding a bit **sideways** does not tip the arrow, it **turns** it. The next moment the torque is sideways again. So the axle goes round in a circle: **precession**.

For a fast top, a turn once round takes a time that follows from the rate

$$\Omega \approx \frac{m\,g\,r}{I_3\,\omega}$$

Here $r$ is the distance from the tip to the centre of mass, $I_3$ the moment of inertia about the axle and $\omega$ the spin. The leaning angle does not appear. And the faster the top spins, the **slower** it goes round. If it spins too slowly, the approximation fails: the top nods deeply and can fall over.

The Earth is a top as well. The Sun and the Moon pull at its thick waist, and its axis goes round once in about 26 000 years. That is why today's Pole Star has not always stood above the North Pole.`,
      demo: topDemo,
      picture: { src: top, alt: 'A leaning top on its stand, with the circle its axle has drawn', ...size },
      quiz: [
        {
          question: 'A top spins twice as fast. Its axle goes round',
          options: [
            { text: 'twice as fast', why: 'A longer L is harder to turn: Ω = m g r/(I₃ ω).' },
            { text: 'just as fast', why: 'ω stands in the formula, below the line.' },
            { text: 'half as fast', right: true, why: 'The same torque turns an arrow twice as long half as fast.' },
          ],
        },
        {
          question: 'Which way does the torque of the weight point on a leaning top?',
          options: [
            { text: 'Downwards', why: 'That is the force. The torque is r × m g, at a right angle to it.' },
            { text: 'Level, at a right angle to the axle', right: true, why: 'So it turns L sideways instead of tipping it down.' },
            { text: 'Along the axle', why: 'Then it would make the top spin faster or slower.' },
          ],
        },
        {
          question: 'On the Moon gravity is one sixth. A fast top there, spinning just as fast as on Earth, goes round',
          options: [
            { text: 'six times as slowly', right: true, why: 'Ω grows with g, and nothing else changes.' },
            { text: 'just as fast, as its mass is the same', why: 'The torque is m g r, and g is smaller.' },
            { text: 'not at all', why: 'There is still weight, so there is still a torque.' },
          ],
        },
      ],
      tryIt: { preset: 'top', label: 'Let go of a top' },
    },
    {
      id: 'map',
      title: 'Lengths on a map that lies',
      text: String.raw`On the best-known world map, Mercator's, Greenland looks as large as Africa. It is one fourteenth of it. No flat map of the Earth has all lengths right. Still a map is useful, if you know **how much it lies**: how many kilometres one degree is, at each place and in each direction.

That is exactly the **metric**, now different from place to place. For the map with the angle east $u$ and the angle north $v$ (both in radians), on a ball of radius $R$:

$$\mathrm ds^2 = R^2\cos^2 v\;\mathrm du^2 + R^2\,\mathrm dv^2$$

One degree north is always the same distance. One degree east shrinks towards the pole.

What is the **shortest way** between two places? Usually not the straight line on the map. Stretch a string over a globe, and you get part of a great circle. On the map it looks bent, towards the pole. Aeroplanes from Europe to California pass over Greenland for this reason. A line that goes straight ahead at every step, never turning left or right, is called a **geodesic**:

$$\ddot u^k+\sum_{i,j}\Gamma^k_{ij}\,\dot u^i\,\dot u^j=0$$

The $\Gamma$ (Christoffel symbols) come from how the metric changes. They tell how the grid itself bends. Take them seriously, but not too seriously: with another map they are different, and at a single place a clever map can make them all zero. What no map can remove comes on the next page.`,
      demo: mapDemo,
      picture: { src: hill, alt: 'Parallel straight paths that meet a hill and cross behind it', ...size },
      quiz: [
        {
          question: 'How long is one degree east at 60° north, compared with the equator?',
          options: [
            { text: 'Just as long', why: 'The circles of latitude get smaller towards the pole.' },
            { text: 'Half as long', right: true, why: 'cos 60° = 0.5.' },
            { text: 'A quarter', why: 'g_uu is a quarter, but the length is its square root.' },
          ],
        },
        {
          question: 'An aeroplane flies the shortest way from Europe to Japan, never turning left or right. On the usual map its track is bent. What bends it?',
          options: [
            { text: 'The wind', why: 'It looks bent without wind too.' },
            { text: 'The rotation of the Earth', why: 'A string stretched over a globe that stands still shows the same line.' },
            { text: 'Only the map', right: true, why: 'Straight ahead on the ball looks bent on this flat map.' },
          ],
        },
        {
          question: 'The metric on your map changes from place to place. Does it follow that the ground is curved?',
          options: [
            { text: 'No. Odd coordinates on a flat sheet do this too', right: true, why: 'Distance and angle from a point (polar coordinates) have a changing metric on a flat sheet.' },
            { text: 'Yes, always', why: 'Polar coordinates on a flat sheet are the counterexample.' },
            { text: 'Yes, if it gets larger', why: 'Larger or smaller only says how the labels are spread.' },
          ],
        },
      ],
      tryIt: { preset: 'dent', label: 'Send paths over hills' },
    },
    {
      id: 'curvature',
      title: 'An arrow comes back turned',
      text: String.raw`How can you tell that the ground is curved **without leaving it**? Take an arrow, hold it level, and walk around a closed loop. Never turn it: carry it on parallel to itself, step by step. On a flat sheet it comes back as it left. On a ball it comes back **turned**.

Try it from the north pole with an arrow that points along your way: down to the equator, a quarter of the way around it, back up. It returns turned by 90°, and you never turned it.

The angle tells how much **curvature** the loop encloses:

$$\alpha=\iint_{\text{inside}}K\,\mathrm dA$$

$K$ is the Gaussian curvature; on a ball it is $1/R^2$. A triangle of straightest lines shows the same thing: its angles add up to $180°+\alpha$. On a saddle $K$ is negative and the sum is **less** than 180°.

Gauss found that $K$ depends on the metric alone, and was so pleased that he named this result the **remarkable theorem** (theorema egregium). So a sheet of paper can be rolled up ($K$ stays 0), but it cannot be wrapped around a ball without creases.

In more dimensions one number is not enough. For every loop direction and every arrow there is an answer, and all of them together are **Riemann's curvature tensor**: 1 independent component on a surface, 6 in space, 20 in spacetime. There, two stones falling side by side towards the Earth come closer to each other like two paths behind a hill. Nothing pulls them together sideways. **Spacetime is curved, and they go straight ahead.**`,
      demo: triangleDemo,
      picture: { src: planet, alt: 'View from the ground of a small planet with hills: paths run over the near horizon', ...size },
      quiz: [
        {
          question: 'A triangle on a ball has three right angles. What part of the ball does it cover?',
          options: [
            { text: 'A quarter', why: 'The excess is 90° = π/2, so the area is π/2·R² out of 4π·R².' },
            { text: 'An eighth', right: true, why: '270° − 180° = π/2, and π/2 out of 4π is one eighth.' },
            { text: 'That triangle does not exist', why: 'It does: take the pole and two points on the equator, a quarter of the way round apart.' },
          ],
        },
        {
          question: 'You roll a flat sheet into a tube. What is its Gaussian curvature?',
          options: [
            { text: 'Zero, as before', right: true, why: 'No length in the sheet has changed, and K depends only on lengths within it. In one direction the sheet is still straight, with the bending 0, and so the product of the two bendings is 0.' },
            { text: '1/R²', why: 'That is a ball, bent in both directions.' },
            { text: 'Negative', why: 'That needs bending up in one direction and down in the other, as on a saddle.' },
          ],
        },
        {
          question: 'Two walkers start side by side, both straight ahead. They come closer to each other. The ground there has',
          options: [
            { text: 'negative curvature', why: 'Then they part.' },
            { text: 'no curvature', why: 'Then their distance stays, or changes evenly.' },
            { text: 'positive curvature', right: true, why: 'Like two ships that both sail north from the equator and meet at the pole.' },
          ],
        },
      ],
      tryIt: { preset: 'sphere', label: 'Carry an arrow round on a sphere' },
    },
  ],
};
