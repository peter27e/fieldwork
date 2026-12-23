import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const FLIGHT_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag to look, also straight back. Scroll to zoom.' },
  { id: 'brake', on: ['fly'], title: 'Take the controls', text: 'Hold [W] [A] [S] [D] to push, [E] and [Q] for up and down. [X] brakes to rest: watch the world straighten out.' },
  { id: 'view', on: ['view'], title: 'Seen or measured', text: 'Press [V]. "Seen" is what your eyes get, with the light still on its way. "Measured" is where things really are for you at this moment.' },
  { id: 'move', on: ['move'], title: 'Drag your speed', text: 'In the diagram, drag the ring at the end of the red arrow. Your axes of time and space tilt together.' },
  { id: 'slider', on: ['slider'], title: 'Change the speed of light', text: 'Open "What if?" and drag c. At the real value nothing warps at this speed.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R] to fly from the start.' },
];

export const FLIGHT_INFO: InfoContent = {
  title: 'Near light speed',
  badge: 'EXACT',
  badgeDetail: String.raw`Special relativity without approximation. Every step of the engine and every corner of every body follow closed formulas. Between the corners the picture is drawn with straight lines, on a mesh fine enough that you should not notice.`,
  levels: {
    intuition: String.raw`Nothing overtakes light, and everybody measures the same speed for it, however fast they move. Here light is slowed down to **20 m/s**, so you can feel what follows from that.

**The world warps.** At high speed the view ahead stretches away and crowds together in front of you. Things you have already passed swing back into view. Two reasons: the light needs time to reach you, and you run into it like into rain. Rain that falls straight down hits a runner in the face.

**Colours shift.** Light from ahead is squeezed and gets bluer and much brighter. Light from behind gets redder and dimmer.

**Your clock runs differently.** The faster you go, the more time passes at home for every second of yours. Come back, and you are really younger than those who stayed.

**"Now" is not the same for everyone.** Two flashes at the same moment for you happen one after the other for someone who flies past.

**Turned, not squashed.** A fast body *is* shorter along its motion. Yet you do not *see* it squashed. You see it turned, because light from its back had to start earlier. A ball still looks round.

Things to try:

- In the warp run, look straight back at full speed. Then look to the side.
- Press V and compare "seen" with "measured".
- Watch the passing train. Is it really as long as it looks while it comes towards you?
- Raise the thrust as far as you like. You never reach c.`,
    equation: String.raw`With your speed $v$ and $\beta := v/c$:

$$\gamma = \frac{1}{\sqrt{1-\beta^2}}$$

**Time and length.** While your clock goes on by $\Delta\tau$, the home clock goes on by $\gamma\,\Delta\tau$. A body at rest at home is measured shorter by the factor $1/\gamma$ along your motion.

**Another frame** is reached by the Lorentz transformation:

$$c\,t' = \gamma\,(c\,t - \beta\,x),\qquad x' = \gamma\,(x - \beta\,c\,t)$$

**What you see.** A source at the angle $\theta$ from your motion (measured at home) is seen at the angle $\theta'$ and with its frequency changed by $D$:

$$\cos\theta' = \frac{\cos\theta+\beta}{1+\beta\cos\theta},\qquad D = \gamma\,(1+\beta\cos\theta)$$

A glowing body of temperature $T$ looks exactly like one of temperature $D\cdot T$. Its total radiance grows with $D^4$.

**The engine.** A thrust that feels like the constant $a$ to you gives, from rest,

$$v = c\,\tanh\frac{a\,\tau}{c}$$

The hyperbolic tangent never reaches 1.`,
    derivation: String.raw`**Where a point is seen.** Put yourself at the origin at the time 0. Light that arrives now from a point at rest at $\vec x$ started at $c\,t = -|\vec x|$. That event, transformed to your frame, is

$$\vec x' = \vec x + \Big(\frac{\gamma^2}{\gamma+1}\,\vec\beta\cdot\vec x + \gamma\,|\vec x|\Big)\,\vec\beta .$$

This single line holds light travel time, contraction and aberration together. Every corner of the picture is moved by it. Its distance is $|\vec x'| = D\,|\vec x|$: in front of you everything seems further away.

**Measured** means at one moment of *your* time, $t'=0$. That gives $x'_\parallel = x_\parallel/\gamma$.

**Why a passing cube looks turned.** While light from its far edge is still on its way to the front, the cube moves on. So you see its back, as if it were turned by an angle $\alpha$ with $\sin\alpha = \beta$. The contraction gives exactly the foreshortening of that turn (Terrell and Penrose, 1959). It holds for bodies that look small.

**The younger twin.** Between two events the straight way through spacetime takes the *longest* own time. Your own time is $\int\!\sqrt{1-\beta^2}\,\mathrm dt$, so every detour costs some of it. The twin at home flew straight. You did not.

**The steps.** For a constant thrust the solution is a hyperbola in spacetime. Each step uses it as it is, so its size adds no error. The two checks add up the same quantities in another way, and their limits are the error of that sum.`,
  },
  notes: [
    'Light is slowed to 20 m/s. With the real c none of this could be seen at such speeds.',
    'The bodies glow like hot metal. Each has a dimmer, so that all look equally bright when you are at rest. Different sides glow unequally to show the shape.',
    'Brightness is drawn compressed: at 0.95 c the light from ahead is thousands of times stronger than the screen could show.',
    'The course fades out where its light has come more than about 200 m. The stars are invented.',
    '"Warp strength" changes only the picture. At 1 it is the real physics; the badge applies to that. Clocks, speeds and challenges always use the real physics.',
    'Ground, bodies and gates have no weight and cannot be hit.',
  ],
};

export const FLIGHT_TERMS: Record<string, string> = {
  beta: 'Your speed over the speed of light.',
  gamma: 'How much faster the clock at home runs, seen over a longer flight.',
  own: 'Your own time.',
  home: 'Time at home.',
  shift: 'Received frequency over sent frequency.',
  angle: 'Direction of the light, measured from your motion.',
  thrust: 'What the engine makes you feel.',
};

export const FLIGHT_PRESET_TEXT: Record<string, string> = {
  warp: 'From rest to 95 % of light speed through a city. The world warps around you.',
  drift: 'Balls and cubes in empty space, at 0.6 c. Steer freely.',
  gallery: 'Look sideways at cubes and balls while you pass them at 0.85 c.',
  train: 'You stand still. A train passes at 0.8 c: long while it comes, short when it leaves.',
  twins: 'Fly out and back, and compare your clock with the one at home.',
  flashes: 'Two lamps flash at the same moment. Not for everyone.',
};

export const FLIGHT_CHALLENGE_HINT: Record<string, string> = {
  twin: 'Time at home runs ahead only while you are fast. Hold W until half way (50 m), then S: you turn round just behind the gate. Half way back, hold W again to stop at home, or press X. The line below counts the metres.',
  sameMoment: 'In the diagram, everything at the same moment for you lies on a line parallel to your red "now" axis. Tilt it until one line passes through both flashes. That works at β = c·Δt/Δx.',
};
