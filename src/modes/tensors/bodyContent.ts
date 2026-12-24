import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const BODY_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag the background to turn the view, scroll to zoom.' },
  { id: 'watch', on: ['reading'], title: 'Watch it turn over', text: 'The yellow arrow L stands still. The blue one, the rotation ω, does not have to: both are the same only about a main axis.' },
  { id: 'throw', on: ['launch', 'slider'], title: 'Throw it your way', text: 'Drag the tip of the blue arrow, or choose an axis under "Throw". [R] throws it again.' },
  { id: 'build', on: ['build'], title: 'Change the body', text: 'Take the tool [A] and click a face to add a cube, [D] takes one away. The numbers of the inertia tensor follow.' },
  { id: 'poke', on: ['poke'], title: 'Poke it', text: 'With [K] a click gives the body a push there, also while it turns. L jumps, and then stays again. How strong it is, you choose under "What acts on it".' },
  { id: 'hold', on: ['drop'], title: 'Hold it at a point', text: 'With [N] you choose a point that stays in place. Now the weight pulls: a pendulum, or a top if it spins fast enough.' },
];

export const BODY_INFO: InfoContent = {
  title: 'Inertia of a body',
  badge: 'NUMERICAL',
  badgeDetail: String.raw`The masses and moments of inertia of the cubes are exact. The motion is computed in steps of 1 ms with a method of fourth order that turns the body and never stretches it. Angular momentum in space is kept to rounding, energy to about $10^{-11}$; "Conserved & checks" shows both.`,
  levels: {
    intuition: String.raw`How hard is it to set something spinning? For a wheel one number would do. For any other body it depends on the direction, and worse: push it about one direction and it may answer about **another**.

So the inertia is not a number but nine numbers in a square, a **tensor**. It takes the rotation ω and gives the angular momentum L. **They do not have to point the same way.**

L stays where it is as long as nothing twists the body. ω has to move around it so that everything fits. That is why a thrown body tumbles.

Three directions are special, always at right angles: about these **main axes** L and ω are parallel, and the body turns calmly. About the one with the largest and the one with the smallest moment of inertia that is stable. **About the middle one it is not**: the smallest error grows, and the body turns over, again and again.

Things to try:

- Throw a book (a real one, with a rubber band around it). Flat like a frisbee it is calm; about the middle axis it turns over every time. "Book, about the middle axis" shows the turning over, "Book, the calm way" the calm throw.
- Put a cube of lead on one end and see where the main axes go.
- Load "Spinning top" and slow it down until it falls.`,
    equation: String.raw`**Angular momentum and rotation**

$$\vec L = I\,\vec\omega,\qquad I_{ij}=\sum_{\text{masses}} m\,\big(r^2\,\delta_{ij}-r_i\,r_j\big)$$

On the diagonal stand the moments of inertia about your axes. The other numbers say how much a rotation about one axis makes angular momentum about another.

**In other axes:** $I' = R\,I\,R^{\mathsf T}$, exactly as for the stress. In the main axes only $I_1\ge I_2\ge I_3$ are left on the diagonal.

**The free body (Euler):** in the axes of the body

$$\dot{\vec L} = \vec L\times\vec\omega$$

In space L stands still; seen from the body it wanders. Its length and the energy $T=\tfrac12\,\vec\omega\cdot\vec L$ do not change, so its tip runs along the line where a sphere and an ellipsoid meet. The small picture shows these lines.

**Held at a point:** the weight twists the body with the torque $\vec r\times m\vec g$, and $\dot{\vec L}=\vec r\times m\vec g$. A fast top does not fall, its L is pushed sideways and it circles with about

$$\Omega \approx \frac{m\,g\,r}{I\,\omega}$$

The slower it spins, the faster it circles.`,
    derivation: String.raw`**Why the middle axis is unstable.** Turn about main axis 2 with a small error in the other two. Euler's equations give

$$\ddot\omega_1 = \frac{(I_1-I_2)(I_2-I_3)}{I_1 I_3}\,\omega_2^2\;\omega_1$$

Both brackets are positive, so the error grows like $e^{\lambda t}$ with $\lambda=\omega_2\sqrt{(I_1-I_2)(I_2-I_3)/(I_1I_3)}$. About axis 1 or 3 one of the brackets changes its sign and the error only swings.

**Why it stops halfway and returns.** L cannot leave its line of equal energy. The line through the neighbourhood of one end of axis 2 leads to the neighbourhood of the other end and back. The body spends most of its time near the ends and flips quickly in between.

**No force does this.** Nothing in the program knows about the flip. It is $\dot{\vec L}=\vec L\times\vec\omega$, step by step.

**The method.** The energy $\tfrac12\sum L_i^2/I_i$ is split into its three parts. For each part alone the motion is a plain rotation about one axis, which is known exactly. Five symmetric rounds of these rotations (Suzuki) make a step whose error is of fourth order. Every part keeps the length of L and turns body and L together, so L in space is kept to rounding.

**Moving the point.** About a point at the distance $\vec d$ from the centre of mass, $I_{ij}$ grows by $m\,(d^2\delta_{ij}-d_id_j)$ (Steiner). That is used when the body is held.

**What is left out.** Air, friction at the pivot and the flexing of a real body. A real body that flexes loses energy but not angular momentum, and ends up turning about its largest moment of inertia. The first American satellite did so.`,
  },
  notes: [
    'A cube is 10 cm wide. A floating body is shown about its centre of mass; its fall is left out, as in a space station.',
    'The arrows grow with the cube root of their size, so that slow and fast spins can both be read: eight times as fast is twice as long.',
    'The motor pushes about the vertical and switches itself off at 50 rad/s.',
    'A cube that is added or taken away while the body turns leaves the angular momentum as it is. Then the energy changes.',
    'The ellipsoid has the same mass and the same inertia tensor as the body: any body turns like some ellipsoid.',
    'The stand under a held body is only drawn. The body can swing through it.',
  ],
};

export const BODY_TERMS: Record<string, string> = {
  L: 'Angular momentum. In space it changes only if something twists the body.',
  I: 'The inertia tensor in your axes, about the point that stays in place.',
  omega: 'The rotation: its direction is the axis, its length the speed in rad/s.',
  torque: 'What twists the body: the weight with its lever, or the motor.',
  energy: 'The energy of the rotation.',
};

export const BODY_PRESET_TEXT: Record<string, string> = {
  wingnut: 'Thrown about the middle axis: it turns over every few seconds, though nothing pushes it.',
  book: 'The classic try with a real book: about its middle axis it turns over every time.',
  stable: 'The same book about its largest moment of inertia, a little beside the axis: it only wobbles.',
  top: 'Held at its lower end and spinning fast: it does not fall, it circles.',
  gyroscope: 'The axle lies level and is held at one end. It should fall down, but moves sideways.',
  pendulum: 'No spin at all: the same equation makes a pendulum.',
  dumbbell: 'Nothing here is symmetric. The main axes lie askew and so does the motion.',
};

export const BODY_CHALLENGE_HINT: Record<string, string> = {
  flip: 'It needs three different moments of inertia. A bar has two that are equal. Then throw it about the axis in the middle.',
  alike: 'The bar is lazy about two directions and nimble about its own. Add mass far out in the other two directions, evenly on both sides. Lead has the most mass.',
};
