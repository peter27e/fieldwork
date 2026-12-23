import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const HOLE_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag to look, scroll to zoom. Find the far side of the disk: it shows above the hole and below it.' },
  { id: 'fly', on: ['fly'], title: 'Let go', text: '[F] turns your engine off and you fall. [X] holds you where you are, [O] puts you into orbit. [W] [A] [S] [D] push.' },
  { id: 'view', on: ['view'], title: 'Open the map', text: '[V] changes between your eyes and a map of space, with the paths of everything you throw.' },
  { id: 'drop', on: ['drop'], title: 'Throw something', text: 'Pick "Throw" or "Light" on the left. Press on the map, drag, let go: the arrow is the speed.' },
  { id: 'slider', on: ['slider'], title: 'Move closer', text: 'Drag "Distance" and watch how slowly your clock runs, and how much thrust it takes to stay.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R]: you and all things start once more.' },
];

export const HOLE_INFO: InfoContent = {
  title: 'Black hole',
  badge: 'NUMERICAL',
  badgeDetail: String.raw`General relativity around a black hole that does not turn (Schwarzschild, 1916). Paths of light and of bodies are followed step by step: bodies with an adaptive 5th-order method (Dormand–Prince), the light of every pixel with 10 to 60 steps of 4th order. The edge of the shadow, the clock rates and the colour shifts are exact formulas.`,
  levels: {
    intuition: String.raw`A black hole is a place where so much mass sits in so little space that **not even light gets away**. It has no surface. Its edge, the **horizon**, is only a place from which there is no way back.

**Think of a river.** Space flows into the hole like water towards a waterfall, faster and faster. Light swims at its own fixed speed. At the horizon the water is as fast as light. Whoever is further in is carried down, whatever they do.

**Light bends.** It comes to you on curved ways. So you see the far side of the glowing disk *above* the hole, and its underside below. The black shape is not the hole itself but its shadow, two and a half times as wide.

**One side is brighter.** The gas in the disk circles at up to half the speed of light. Where it comes towards you, its light is bluer and stronger.

**Clocks run slowly near the hole.** Watch the three clocks: the closest one is far behind. To someone sitting beside it nothing seems odd, only that everything outside goes fast.

**A falling clock seems to freeze.** From outside you never see it cross the horizon. Its light takes longer and longer to reach you, and gets red and dark. The clock itself falls straight through.

Things to try:

- Fall in and look back. The sky shrinks above you, but you can see it to the end.
- Find the ring of light just around the shadow. That light has gone round the hole.
- On the map, send light sideways at r = 3.
- Look at the rosette. A planet around our sun does the same, only millions of times weaker.`,
    equation: String.raw`Lengths are given in $GM/c^2$, half the radius of the horizon:

$$r_\text{s} = \frac{2\,G\,M}{c^2}$$

For one mass of the sun that is 2.95 km.

**A clock held in place** runs slower than one far away:

$$\frac{\mathrm d\tau}{\mathrm dt} = \sqrt{1-\frac{r_\text{s}}{r}}$$

**A clock in orbit** also moves, which slows it further:

$$\frac{\mathrm d\tau}{\mathrm dt} = \sqrt{1-\frac{3\,G\,M}{r\,c^2}}$$

At $r = 3\,GM/c^2$ this is 0. Only light can circle there. Orbits are stable from $r = 6\,GM/c^2$ on.

**The path** of a body with angular momentum $L$ per mass, with $u = 1/r$:

$$\frac{\mathrm d^2u}{\mathrm d\varphi^2} + u = \frac{G\,M}{L^2} + \frac{3\,G\,M}{c^2}\,u^2$$

The first term on the right is Newton's. The second one is Einstein's: it turns every ellipse into a rosette. For light only the second one is there.

**Seen from here** light that passes the hole at the distance $b$ (measured far away) is caught if $b < 3\sqrt3\,GM/c^2 \approx 5.20\,GM/c^2$. That is the size of the shadow.`,
    derivation: String.raw`**Falling space.** The scene uses the coordinates of Painlevé and Gullstrand. Their time $T$ is the own time of someone who has fallen from rest far away. In them

$$\mathrm ds^2 = -c^2\,\mathrm dT^2 + \Big(\mathrm d\vec x + \sqrt{\tfrac{2GM}{r}}\;\hat r\,\mathrm dT\Big)^2 .$$

Space is flat at every moment $T$, and flows inwards at $\sqrt{2GM/r}$. Nothing special happens at the horizon, so you can fall through it. Clocks far away also show $T$.

**The picture.** For each pixel three steps:

1. Your own motion through falling space turns the direction and shifts the colour, exactly as in "Near light speed". To hold still you have to swim against the river at $\sqrt{2GM/r}$.
2. The light is followed backwards, $u'' = 3u^2 - u$ in natural units, until it reaches the disk or the stars. Energy $E$ and angular momentum of the light stay the same on the way.
3. The gas in the disk circles with $\Omega = r^{-3/2}$. The frequency changes by $D\cdot\sqrt{1-3/r}\,/\,(E - \Omega L_z)$. A body of temperature $T$ then looks exactly like one of temperature $D\cdot T$.

**Shadow.** The last light that still escapes circles at $r = 3$. From $1/b^2 = u^2 - 2u^3$ at its largest value follows $b = 3\sqrt3$.

**The surface.** On the map, space at one moment of the *far* time is drawn as a surface with the right distances: $z = 2\sqrt{2(r-2)}$ (Flamm, 1916). It shows space only. Things do not fall because they roll down this funnel. Slow bodies fall because *time* runs differently at different heights.

**Checks.** For everything that moves freely, energy and angular momentum must stay the same. Their drift is shown. Pictures and paths are tested against closed formulas and against a second method.`,
  },
  notes: [
    'The hole does not turn and has no charge. Real ones turn, which makes their shadow lopsided.',
    'The disk is very thin and flat. Its temperature follows the standard formula for thin disks, but moved to colours the eye can see. Around a hole of this mass it would shine mostly in the ultraviolet and X-rays.',
    'The streaks in the disk are drawn in. They only show which way and how fast the gas turns. Their delay by the way of the light is left out.',
    'Brightness is drawn compressed. The stars are invented.',
    'Clocks are drawn as dots, larger than they could be, at the first of their pictures. Further, fainter ones on the other side of the hole are left out.',
    'What you put near the hole has no weight of its own.',
    'Near the hole a falling eye gets slow motion, so that the last moments can be watched.',
    'The fall ends at r = 0.02 GM/c². There the theory itself ends.',
  ],
};

export const HOLE_TERMS: Record<string, string> = {
  radius: 'Distance from the centre, as the circumference of a circle around the hole divided by 2π. In units of GM/c².',
  mass: 'Mass of the hole. It only sets the scale: a heavier hole is the same thing, larger and slower.',
  horizon: 'Radius of the horizon. Nothing comes back from inside.',
  rate: 'How fast a clock runs against clocks far away.',
};

export const HOLE_PRESET_TEXT: Record<string, string> = {
  look: 'A disk of hot gas around a black hole. The far side is lifted up by the bending of light.',
  fall: 'Engine off: fall through the horizon and look back at the sky.',
  orbit: 'Once around at r = 10. Half the speed of light is not needed: 35 % is enough.',
  clocks: 'Three clocks held at different heights. Each is seen running at its own rate.',
  drop: 'Two clocks, one held, one let go. The falling one seems to freeze while it goes dark.',
  light: 'Parallel light from the left. Some of it goes around, some never comes out.',
  rosette: 'An orbit that does not close, as Newton’s would. Mercury does this too, much more slowly.',
};

export const HOLE_CHALLENGE_HINT: Record<string, string> = {
  photonOrbit: 'Click the flash on the map and change its distance. Too close and it falls in, too far and it escapes. Look at the read-out: the closer you are, the more turns.',
  clockRate: 'On a circular orbit the rate is √(1 − 3/r). "Circular orbit" gives the right speed for the distance you chose. First find r.',
};
