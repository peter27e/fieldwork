import { fmt } from '../../../physics/core/format';
import { CRITICAL_IMPACT, periapsisAdvance } from '../../../physics/relativity/schwarzschild';
import { AU_M, C_SI, GM_SUN, SUN_LENGTH_M } from '../../../physics/relativity/units';
import { bend } from '../../../physics/relativity/weakField';
import type { LearnChapter } from '../../../ui/learnTypes';
import gallery from './gallery.jpg';
import light from './light.jpg';
import look from './look.jpg';
import ring from './ring.jpg';
import rosette from './rosette.jpg';
import warp from './warp.jpg';
import { gravityClockDemo, lensDemo, lightBendDemo, lightClockDemo, nowDemo, rosetteDemo, starsDemo, twinsDemo } from './learnDemos';

const size = { width: 1120, height: 630 };

const ARCSEC = (180 / Math.PI) * 3600;

/** How far Mercury's closest point to the Sun moves on in 100 years, in seconds of arc. */
function mercury(): number {
  const a = 5.7909e10; // half the long axis, m
  const e = 0.20563;
  const orbits = (100 * 365.25) / 87.969; // a century in periods of 87.969 days
  return periapsisAdvance((a * (1 - e)) / SUN_LENGTH_M, (a * (1 + e)) / SUN_LENGTH_M) * orbits * ARCSEC;
}

/** Bending of starlight that grazes the Sun, seen from the Earth, in seconds of arc. */
function sunBend(): number {
  const radius = 6.957e8; // of the Sun, m
  const sun = { x: [AU_M, radius, 0], v: [0, 0, 0], m: GM_SUN, radius } satisfies Parameters<typeof bend>[2][number];
  return Math.hypot(...bend([0, 0, 0], [1, 0, 0], [sun], C_SI)) * ARCSEC;
}

export const RELATIVITY_CHAPTER: LearnChapter = {
  id: 'relativity',
  title: 'Relativity',
  pages: [
    {
      id: 'light',
      title: 'One speed for everyone',
      text: String.raw`Throw a ball forwards from a moving train, and someone beside the track sees it fly faster: the two speeds add up. **Light does not do this.** Everyone who measures its speed in empty space gets the same value, $c$, about 300 000 km/s, however fast they or the lamp are moving. Many experiments have confirmed it.

Something else then has to give way. Take the simplest clock there could be: a flash of light running to and fro between two mirrors. Each return is one tick.

Now let the clock move past you, sideways. Its light has to keep up with the mirrors, so you see it go a **longer, slanted way**. It moves no faster than before, so each tick takes **longer**. This is not a fault of this one clock. If other clocks on board did not slow down with it, the travellers could tell by comparing them that they are moving.

The slanted way is the long side of a right triangle. With $t$ the time you measure for half a tick, $H$ the distance of the mirrors and $v$ the speed, Pythagoras gives $(c\,t)^2 = H^2 + (v\,t)^2$. Solved for $t$:

$$t = \gamma\,\frac{H}{c},\qquad \gamma = \frac{1}{\sqrt{1-\beta^2}},\qquad \beta := \frac{v}{c}$$

The factor $\gamma$ (gamma) says how much longer a tick takes. At everyday speeds it is so close to 1 that nobody notices.`,
      demo: lightClockDemo,
      picture: { src: warp, alt: 'A street at almost the speed of light: the houses bend around the traveller, blue ahead and orange beside', ...size },
      quiz: [
        {
          question: 'Why does the moving clock tick more slowly?',
          options: [
            { text: 'Its light goes a longer way at the same speed', right: true, why: 'A longer way at the same speed takes more time.' },
            { text: 'Its light is slowed down by the motion', why: 'The speed of light is the same for everyone. The way is what changes.' },
            { text: 'The mirrors are pushed further apart', why: 'Across the motion, lengths stay as they are.' },
          ],
        },
        {
          question: 'You travel along with the clock. What do you notice?',
          options: [
            { text: 'It ticks slowly', why: 'For you it is at rest: the light goes straight up and down.' },
            { text: 'Nothing unusual: it ticks as always', right: true, why: 'For you it is the clocks that stayed behind which move.' },
            { text: 'The light goes a slanted way', why: 'Only someone who sees the mirrors move sees a slanted way.' },
          ],
        },
        {
          question: 'At β = 0.6, γ is 1.25. While 5 ticks happen on your clock, the clock passing by ticks',
          options: [
            { text: '6.25 times', why: 'The moving clock is slower, so it ticks fewer times, not more.' },
            { text: '3 times', why: 'Divide by γ, not by 1/β.' },
            { text: '4 times', right: true, why: '5 / 1.25 = 4.' },
          ],
        },
      ],
      tryIt: { preset: 'warp', label: 'Fly where light is slow' },
    },
    {
      id: 'twins',
      title: 'Your time and mine',
      text: String.raw`Time measured by a clock that travels with you is your **own time**, $\tau$. It depends on the way you take through space and time.

A **spacetime diagram** draws this way: one direction of space across, time upwards. Something at rest is a straight line upwards. Light goes at 45°. Nothing goes flatter than light.

One twin stays at home. The other flies away, turns round and comes back. When they meet, the traveller is **younger**. Along a piece of the way with time $\Delta t$ and distance $\Delta x$, as measured at home,

$$c^2\,\Delta\tau^2 = c^2\,\Delta t^2 - \Delta x^2$$

Note the minus sign. In the diagram the bent line looks longer, but it holds **less** own time. Among all ways from one event to another, the straight one has the most.

"But for the traveller it is the home twin who moves!" The two are not alike. The home twin never changes speed. The traveller does, at the turn, and feels it.

This has been checked, with fast particles that live longer and with very exact clocks carried around in aircraft.`,
      demo: twinsDemo,
      quiz: [
        {
          question: 'Who is older at the reunion?',
          options: [
            { text: 'The traveller', why: 'The bent way holds less own time.' },
            { text: 'The twin at home', right: true, why: 'The straight way through spacetime has the most own time.' },
            { text: 'Neither: each sees the other age more slowly', why: 'While they fly apart at steady speed, each does measure the other as slow. But only one turns round, and at the meeting the clocks can be compared.' },
          ],
        },
        {
          question: 'The traveller flies 3 light years out and 3 back in 10 years of home time, at 0.6 c. The traveller ages',
          options: [
            { text: '8 years', right: true, why: 'Each half: √(5² − 3²) = 4 years.' },
            { text: '4 years', why: 'That is one half of the trip.' },
            { text: '12.5 years', why: 'That multiplies by γ. The traveller’s time is divided by γ.' },
          ],
        },
      ],
      tryIt: { preset: 'twins', label: 'Fly out and back' },
    },
    {
      id: 'now',
      title: 'What "now" means',
      text: String.raw`Two lamps far apart flash. Did they flash **at the same time**? To find out you must allow for the time their light needed to reach you. Do that carefully, and you still get different answers for people who move differently.

Think of a lamp in the middle of a train that flashes. In the train, the light reaches both ends together. Seen from the platform, the rear end runs towards the light and the front end runs away, at the same speed $c$ for both. So the light reaches the rear **first**.

The other frame's time follows from the **Lorentz transformation**:

$$c\,t' = \gamma\,(c\,t - \beta\,x)$$

The place $x$ appears in it: events far ahead of the motion get an earlier time. All events with the same $t'$ lie on a tilted line in the diagram. That line is the moving one's "now".

Cause and effect stay in order. If light or anything slower could get from A to B, then A comes before B for everyone. Only events too far apart for that can swap. They are then at the same moment at the speed

$$\beta = \frac{c\,\Delta t}{\Delta x}$$`,
      demo: nowDemo,
      quiz: [
        {
          question: 'Two flashes happen at the same time at rest, 6 light seconds apart. For someone who flies from A towards B,',
          options: [
            { text: 'B flashes first', right: true, why: 'What lies further ahead happens earlier: t′ = γ (t − β x).' },
            { text: 'A flashes first', why: 'The sign is the other way: the lamp ahead is the early one.' },
            { text: 'they still flash together', why: 'That holds only for those at rest, and for motion at right angles to the line from A to B.' },
          ],
        },
        {
          question: 'Flash A sends a signal that sets off flash B. Can some observer see B happen before A?',
          options: [
            { text: 'Yes, a fast enough one', why: 'No speed below c can swap events that a signal can join.' },
            { text: 'No, never', right: true, why: 'Cause comes before effect for everyone.' },
            { text: 'Only if they fly backwards', why: 'No direction of flight does it.' },
          ],
        },
      ],
      tryIt: { preset: 'flashes', label: 'Open the two flashes' },
    },
    {
      id: 'sight',
      title: 'What you see at high speed',
      text: String.raw`What you **see** is the light that reaches your eye at this moment. At high speed it changes in three ways.

**Directions crowd forwards** (aberration). You run into the light, as a runner runs into rain that falls straight down and gets it in the face. A star at the angle $\theta$ from your motion, measured at rest, is seen at $\theta'$:

$$\cos\theta' = \frac{\cos\theta+\beta}{1+\beta\cos\theta}$$

**Colours shift** (Doppler effect). The frequency is multiplied by

$$D = \gamma\,(1+\beta\cos\theta)$$

A glowing body of temperature $T$ then looks exactly like one of temperature $D\cdot T$: bluer and much brighter ahead, redder and dimmer behind. A star, which is only a point to the eye, also seems to cover less of the sky ahead, and at very high speed much of its light moves beyond violet. So it brightens at first and then fades again.

**Bodies look turned.** A fast cube is measured shorter along its motion, by the factor $1/\gamma$. But light from its far back edge had to start earlier, when the cube was further back, so you also see some of its back. For a small cube passing far off, the two together look exactly like a cube **turned** by an angle $\alpha$ with $\sin\alpha = \beta$. You do not see it squashed. (Terrell and Penrose, 1959.)`,
      demo: starsDemo,
      picture: { src: gallery, alt: 'A ball that still looks round and cubes that look turned, red behind and white ahead', ...size },
      quiz: [
        {
          question: 'You fly at half the speed of light. A star that is exactly sideways for someone at rest appears to you',
          options: [
            { text: 'sideways too', why: 'The motion tilts every direction of sight forwards.' },
            { text: '60° from straight ahead', right: true, why: 'cos θ′ = β = 0.5.' },
            { text: '120° from straight ahead', why: 'Directions crowd forwards, not backwards.' },
          ],
        },
        {
          question: 'Why is the light from ahead bluer?',
          options: [
            { text: 'Because it reaches you faster than c', why: 'It arrives at c, as all light does.' },
            { text: 'Because the stars heat up', why: 'Nothing happens to the stars. It depends on how you move.' },
            { text: 'Because you meet the waves more often', right: true, why: 'More waves per second of your own time: a higher frequency.' },
          ],
        },
        {
          question: 'A ball flies past at 0.9 c. What outline do you see?',
          options: [
            { text: 'Still a circle', right: true, why: 'It looks turned, and a turned ball is round.' },
            { text: 'A flat ellipse', why: 'That is its measured shape. Light from the back makes up for it.' },
            { text: 'A line', why: 'Even at high speed the outline stays round.' },
          ],
        },
      ],
      tryIt: { preset: 'gallery', label: 'Watch balls and cubes pass' },
    },
    {
      id: 'gravity',
      title: 'Gravity slows clocks',
      text: String.raw`Gravity is not covered by the pages so far. Einstein’s theory of it, **general relativity**, says that mass changes space and time around it.

For a black hole that does not turn there is a simple picture. **Space flows inwards**, like a river towards a waterfall. Its speed at the distance $r$ from the centre is

$$v = \sqrt{\frac{2\,G\,M}{r}}$$

To stay at one place you have to move against this stream at the speed $v$. A clock that moves through the space around it runs slow by $1/\gamma$, just as on the first page. So a clock **held** at $r$ runs at

$$\frac{\mathrm d\tau}{\mathrm dt} = \sqrt{1-\frac{v^2}{c^2}} = \sqrt{1-\frac{2\,G\,M}{r\,c^2}}$$

of the rate of a clock far away. Where the stream reaches the speed of light, at $r = 2\,GM/c^2$, is the **horizon**. Nothing can be held there, and nothing gets back out. Distances below are in units of $GM/c^2$; for a black hole with the mass of the Sun that is about 1.48 km.

The river is a way of describing the mathematics, not a substance that could be measured. The clock rates it gives are those of the theory. Weaker, they act on Earth too: a clock upstairs runs a tiny bit faster than one downstairs, and very exact clocks show it.`,
      demo: gravityClockDemo,
      picture: { src: look, alt: 'A black hole with a glowing disk, whose far side shows above and below the dark middle', ...size },
      quiz: [
        {
          question: 'Two clocks, one held close to a black hole and one far away. Which is true?',
          options: [
            { text: 'The close one runs slower', right: true, why: 'Space streams past it faster.' },
            { text: 'The close one runs faster', why: 'Deeper in gravity, clocks run slower.' },
            { text: 'They run alike, only the light in between is delayed', why: 'Bring the close clock back and it really shows less time.' },
          ],
        },
        {
          question: 'You sit beside the slow clock. What do you notice about it?',
          options: [
            { text: 'Its hands crawl', why: 'Your heart and thoughts are slowed just as much.' },
            { text: 'Nothing: it seems normal, and clocks far away seem fast', right: true, why: 'Own time always feels the same. The difference shows only in comparison.' },
            { text: 'It stops', why: 'It would only stop at the horizon, where no clock can be held.' },
          ],
        },
      ],
      tryIt: { preset: 'clocks', label: 'Open three clocks near a black hole' },
    },
    {
      id: 'bending',
      title: 'Light around a black hole',
      text: String.raw`Light has no mass, and still its path bends near a mass. It takes the straightest path there is in a space and time that are curved.

Far from a mass the bending is small. For light that grazes the Sun it is ${fmt(sunBend(), 3)} seconds of arc, about a two-thousandth of a degree. This was first measured during an eclipse in 1919.

Near a black hole it is large. What decides is $b$: how far from the centre the light would pass if it went straight.

- Large $b$: the path bends a little.
- Smaller $b$: the light can turn right round and leave again.
- $b < 3\sqrt3\,GM/c^2 \approx ${fmt(CRITICAL_IMPACT, 3)}\,GM/c^2$: it **falls in**.

Just at that value the light circles at $r = 3\,GM/c^2$, the **photon circle**. The circle is unstable: a tiny bit more or less, and the light flies off or falls.

Follow these paths backwards from your eye and you see why a black hole shows a dark disc, its **shadow**, much wider than the horizon: from all those directions no light of the sky comes.`,
      demo: lightBendDemo,
      picture: { src: light, alt: 'Yellow paths of light on a map that dips into a black hole: some turn away, some go round, some fall in', ...size },
      quiz: [
        {
          question: 'The horizon is at r = 2 (in GM/c²). How large does the shadow appear from far away?',
          options: [
            { text: 'Radius 2, like the horizon', why: 'Light that passes a good way outside the horizon is caught too.' },
            { text: 'Radius about 5.2', right: true, why: 'All light with b below 3√3 ≈ 5.20 falls in.' },
            { text: 'Radius 3, like the photon circle', why: 'The bending on the way there makes it look larger still.' },
          ],
        },
        {
          question: 'Light circles at r = 3. You nudge it very slightly outwards. What happens?',
          options: [
            { text: 'It swings back to the circle', why: 'That would be a stable circle. This one is not.' },
            { text: 'It moves to a slightly larger circle', why: 'Light has only this one circle.' },
            { text: 'It winds further out and escapes', right: true, why: 'Any small error grows with every turn.' },
          ],
        },
      ],
      tryIt: { preset: 'light', label: 'Send light past a black hole' },
    },
    {
      id: 'orbits',
      title: 'Orbits that turn',
      text: String.raw`In Newton’s theory a planet around a single sun goes on one ellipse for ever. In Einstein’s theory the point closest to the centre **moves on** a little with every loop. The path draws a rosette.

For an orbit far out, with half long axis $a$ and eccentricity $e$, each loop turns by about

$$\Delta\varphi \approx \frac{6\pi\,G\,M}{c^2\,a\,(1-e^2)}$$

For **Mercury** this comes to ${fmt(mercury(), 2)} seconds of arc per century. Astronomers had found this much unexplained before Einstein. Explaining it was one of the first successes of the theory.

Close to a black hole the effect is huge. A body can whirl around several times before it swings out again.

There is also a **last stable circle**, at $r = 6\,GM/c^2$. Further in, a circle is still possible but not stable: the smallest push, and the body leaves it. Gas in a disc around a black hole spirals slowly inwards until about there, and then plunges.`,
      demo: rosetteDemo,
      picture: { src: rosette, alt: 'An orbit around a black hole that does not close: each round is turned against the last one', ...size },
      quiz: [
        {
          question: 'Why does Mercury’s ellipse turn more than that of the planets further out?',
          options: [
            { text: 'It is closer to the Sun', right: true, why: 'The effect falls with the size of the orbit. Mercury also makes more loops per century.' },
            { text: 'It is heavier', why: 'The weight of the planet does not enter this effect.' },
            { text: 'It spins slowly', why: 'Its own turning has nothing to do with it.' },
          ],
        },
        {
          question: 'A body circles at r = 5, inside the last stable circle. What happens after a small push?',
          options: [
            { text: 'It keeps circling a little differently', why: 'That is what happens on a stable circle.' },
            { text: 'It leaves the circle: it falls in or swings far out', right: true, why: 'The difference grows instead of dying away.' },
            { text: 'Nothing can circle there at all', why: 'A circle is possible down to r = 3. It is just unstable below 6.' },
          ],
        },
      ],
      tryIt: { preset: 'rosette', label: 'Open a rosette orbit' },
    },
    {
      id: 'masses',
      title: 'Many masses and lenses',
      text: String.raw`With two or more masses it gets hard. The equations of general relativity are **not linear**: the gravity of two black holes together is not the sum of the two solutions for one. Gravity itself carries energy, and that acts as a source too. Close pairs of black holes have to be computed on large computers.

Where gravity is **weak**, adding is very nearly right. "Weak" means that $GM/(r\,c^2)$ is far below 1; at the surface of the Sun it is about 0.000 002. Then the potentials $\Phi$ of all masses are simply added. This is the **weak-field approximation**, used here.

Bent light makes a mass act as a **lens**. A source behind it is seen in two places, one on each side. If it is exactly behind, you see it all around: an **Einstein ring**, of angular radius

$$\theta_\text{E} = \sqrt{\frac{4\,G\,M}{c^2}\cdot\frac{D_\text{S}-D_\text{L}}{D_\text{L}\,D_\text{S}}}$$

$D_\text{L}$ is the distance to the lens, $D_\text{S}$ to the source. Astronomers see such rings and double images of distant galaxies, and use them to weigh what lies in between, matter that gives no light included.`,
      demo: lensDemo,
      picture: { src: ring, alt: 'A yellow star with two blue arcs around it, the picture of a star behind it', ...size },
      quiz: [
        {
          question: 'Why can the solutions for two black holes not simply be added?',
          options: [
            { text: 'Because the equations are not linear', right: true, why: 'The sum of two solutions is in general not a solution.' },
            { text: 'Because the black holes would have to be equally heavy', why: 'Unequal masses do not add either.' },
            { text: 'Because gravity has no potential', why: 'For weak gravity it has one, and there adding works well.' },
          ],
        },
        {
          question: 'A source lies exactly behind a round mass. What do you see?',
          options: [
            { text: 'Nothing: the mass hides it', why: 'Its light goes round the mass on all sides.' },
            { text: 'One image, at the place of the mass', why: 'Light that goes straight at the mass does not get through here.' },
            { text: 'A ring around the mass', right: true, why: 'Every side is alike, so the image is on every side.' },
          ],
        },
        {
          question: 'The lens gets four times as heavy, at the same distances. The ring radius',
          options: [
            { text: 'becomes four times as large', why: 'The mass stands under a square root.' },
            { text: 'doubles', right: true, why: 'θ_E grows with √M.' },
            { text: 'stays the same', why: 'More mass bends the light more.' },
          ],
        },
      ],
      tryIt: { preset: 'ring', label: 'Open many masses' },
    },
  ],
};
