import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const MASSES_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Move around', text: 'Drag to turn, scroll to come closer. You are the eye: what lies behind a star changes as you move.' },
  { id: 'drop', on: ['drop'], title: 'Put a star there', text: 'Pick [S], a star, and press on the plane. Drag before you let go to give it a speed.' },
  { id: 'planet', on: ['launch'], title: 'Add a planet', text: 'Pick [P] and press: it starts on a circle. [C] is a ship with a clock.' },
  { id: 'view', on: ['view'], title: 'Send light through', text: '[L] turns on parallel light from the left. Watch the stars bend it.' },
  { id: 'slider', on: ['slider'], title: 'Change light itself', text: 'Under "What if?" move the speed of light to its true value. Everything that bends goes away.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R]: everything starts once more from where you put it.' },
];

export const MASSES_INFO: InfoContent = {
  title: 'Many masses',
  badge: 'APPROXIMATION',
  badgeDetail: String.raw`Good while gravity is weak ($|\Phi| \ll c^2$) and everything moves slowly ($v \ll c$). Light and clocks: first order in $\Phi/c^2$. Motion: Newton's gravity, in fixed steps of 4th order. What is left out is about as large as the square of the "Strength of gravity" in the read-out.`,
  levels: {
    intuition: String.raw`A black hole alone in space has an exact formula. **Two of them do not.**

In Newton's world you add the pulls of all masses. In Einstein's world you cannot simply add. **Gravity itself has energy, and energy makes gravity.** So the field of two stars is a little more than the sum of both. To find it exactly takes a supercomputer.

**But when gravity is weak, the extra part is tiny.** Then adding is a very good approximation. This scene does just that. It is how light near the sun, the clocks in GPS satellites and most gravitational lenses in the sky are calculated.

**Every mass is a lens.** Light that passes a star is bent towards it. A star right behind another one is then seen on both sides at once. If the two are exactly in line, it becomes a **ring**.

**Clocks run slower** near a mass, and slower when they move. Compare the ships in "Clocks in orbit".

**Light is slowed down here**, to 250 km/s. With the real speed of light all of this is there too, but about a million times weaker. No screen could show it.

Things to try:

- Move around until one star is behind another.
- Add a heavy star and watch the sky around it. The grid on the sky helps.
- Set the speed of light to its true value.
- Let two stars fall together.`,
    equation: String.raw`All masses together give one potential:

$$\Phi(\vec x) := -\sum_i \frac{G\,M_i}{|\vec x-\vec x_i|}$$

**A clock** with the speed $v$ runs at

$$\frac{\mathrm d\tau}{\mathrm dt} \approx \sqrt{1+\frac{2\,\Phi}{c^2}-\frac{v^2}{c^2}}$$

**Light** that passes a mass at the distance $b$ is bent by

$$\alpha = \frac{4\,G\,M}{c^2\,b}$$

That is twice what Newton's gravity would give for something as fast as light. At the edge of the sun it is 1.75″. It was measured in 1919 during an eclipse.

**The ring** around a lens at the distance $D_\text{L}$, for a source at $D_\text{S}$ behind it:

$$\theta_\text{E} = \sqrt{\frac{4\,G\,M}{c^2}\cdot\frac{D_\text{S}-D_\text{L}}{D_\text{L}\,D_\text{S}}}$$

**Motion** follows Newton:

$$\ddot{\vec x} = -\nabla\Phi$$`,
    derivation: String.raw`**The metric.** For weak fields and slow masses Einstein's equations become linear. Then solutions may be added, and

$$\mathrm ds^2 = -\Big(1+\frac{2\Phi}{c^2}\Big)c^2\,\mathrm dt^2 + \Big(1-\frac{2\Phi}{c^2}\Big)\,\mathrm d\vec x^2 .$$

**Light** has $\mathrm ds = 0$. So it moves as if space had the index of refraction $n = 1 - 2\Phi/c^2$. One half of the bending comes from time, the other from space.

**The picture.** For every pixel the bending by all masses is added up along the straight line of sight:

$$\Delta\hat n = \sum_i \frac{2\,G\,M_i}{c^2\,b_i}\Big(1+\frac{s_i}{d_i}\Big)\,\hat e_i$$

Here $d_i$ is the distance to mass $i$, $s_i$ its part along the line, $b_i$ the distance from the line. For a mass far away, $s_i \approx d_i$, this is the formula with 4.

**Why not add black holes?** Einstein's full equations contain products of the metric with itself. The sum of two solutions leaves these products over, so it is not a solution. In this scene the left-over is of the order $(\Phi/c^2)^2$.

**Why Newton for the motion?** For slow bodies the metric gives $\ddot{\vec x} = -\nabla\Phi$. The next corrections are about $v^2/c^2$. They need terms that this metric does not have. It would turn the orbit of Mercury by 4/3 of the true value. "An orbit that turns" in the scene "Black hole" shows the right one.

**Merging.** Two bodies that touch become one. Mass and momentum stay the same. The energy that goes missing would heat them up, and the energy check starts anew.

**Checks.** Energy, momentum and angular momentum must stay the same. The method (Forest and Ruth, 1990) keeps momentum exactly. Its error in energy comes back again and again to zero and does not grow.`,
  },
  notes: [
    'Stars are drawn far too large: in reality the sun is 0.0047 AU in radius. With the slowed light a star that small would be a black hole.',
    'You see everything where it is now. The time that light needs to reach you is left out.',
    'Paths, arrows, light rays and the plane are drawn where they are, not where bent light would show them.',
    'A star’s colour is shifted by its motion and by gravity. Its brightness is drawn compressed.',
    'Planets are lit by the star that is brightest for them. Shadows on each other are left out.',
    'A ship attracts nothing. Planets do, but very little.',
    'A body further away than 200 AU is no longer followed.',
  ],
};

export const MASSES_TERMS: Record<string, string> = {
  mass: 'Mass of the star that bends the light.',
  light: 'Speed of light, slowed down in this scene.',
  lens: 'Your distance to the star in front.',
  source: 'Your distance to the star behind it.',
  angle: 'Radius of the ring as you see it. The full moon has 0.25°.',
};

export const MASSES_PRESET_TEXT: Record<string, string> = {
  ring: 'A blue star moves along behind another one. It splits in two and closes to a ring.',
  pair: 'Two stars circle each other, and a planet circles both.',
  clocks: 'Two ships and a planet around a star, each with a clock.',
  beam: 'Parallel light from the left passes a star with two smaller ones around it.',
  eight: 'Three equal stars chase each other along one path. Found in 1993.',
  crowd: 'Five stars attract each other. Some merge, others are thrown out.',
};

export const MASSES_CHALLENGE_HINT: Record<string, string> = {
  ring: 'You, the orange star and the blue one must be in line. First find the blue star, then turn the view until the orange star is right in front of it. Watch the angle in the read-out.',
};
