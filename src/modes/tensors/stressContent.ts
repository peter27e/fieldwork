import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written.

export const STRESS_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag the background to turn the view, scroll to zoom.' },
  { id: 'cut', on: ['cut'], title: 'Turn the cut', text: 'Drag the ball marked n. The white arrow is the force that the missing half exerts on each piece of the cut.' },
  { id: 'load', on: ['move'], title: 'Change the load', text: 'Drag the ball at the end of an arrow on a face. The neighbouring faces follow, or the block would start to spin.' },
  { id: 'axes', on: ['axes'], title: 'Turn your axes', text: 'Drag x′, y′ or z′. The nine numbers change; the block and everything in "Checks" stay the same.' },
  { id: 'main', on: ['view'], title: 'Find the main axes', text: 'Press [E]. In these axes the shear numbers are zero: only pulls and pushes are left.' },
  { id: 'reset', on: ['reset'], title: 'Again', text: 'Press [R]: the clock goes back to 0 and whatever turns starts from where it stood. The block stays as you made it.' },
];

export const STRESS_INFO: InfoContent = {
  title: 'Stress',
  badge: 'EXACT',
  badgeDetail: String.raw`The stress is the same everywhere in the block, and you set it. The force on a cut, the main directions and the deformation by Hooke's law then follow by formulas, exact to rounding. Hooke's law itself holds only for small deformations, up to the yield strength.`,
  levels: {
    intuition: String.raw`Pull on a block and cut it in your mind. Each half was holding the other one through the cut. The **stress** tells you with how much force, for every square millimetre and for **every** cut you could make.

That is the point: there is not one force in the block but one for every direction of the cut. Turn the cut and watch the white arrow. Sometimes it pulls straight out, sometimes it slides along the cut. The sliding part is called **shear**.

You need nine numbers to write this down, and which nine depends on the axes you choose. Turn your axes and all of them change. **The block does not notice.** That is what makes the stress a **tensor**: an object that stays itself while its numbers depend on who writes them down.

There are always three special cuts, at right angles to each other, **without any shear**. They belong to the block, not to you.

Things to try:

- Load "Shear". The cut stands at 45° and is only pulled. Turn it by 45°, so that it faces along x or y: now there is only sliding. The pull at 45° is why a twisted piece of chalk breaks along a slanted line.
- "Under water": from all sides the same push. No cut has any shear, and the steel does not even come close to yielding, however hard you press.
- Press E, then look at the nine numbers.`,
    equation: String.raw`**The force on a cut.** With the unit vector $\vec n$ across the cut, the force per area is

$$t_i = \sum_j \sigma_{ij}\,n_j$$

Its part along $\vec n$ is a pull (positive) or a push (negative), the rest is shear. The matrix is symmetric, $\sigma_{ij}=\sigma_{ji}$.

**In other axes.** If the rows of $R$ are the new axes, then

$$\sigma' = R\,\sigma\,R^{\mathsf T}$$

One $R$ for the direction of the cut, one for the direction of the force. That is why it takes two.

**What does not change:** the sum of the diagonal, the determinant, and the three **principal stresses** $\sigma_1\ge\sigma_2\ge\sigma_3$, the eigenvalues.

**Mohr's circles.** Every cut is a point with the normal stress to the right and the shear up. All points lie between the three half circles over $\sigma_1,\sigma_2,\sigma_3$. The largest shear is the radius of the large one, $(\sigma_1-\sigma_3)/2$.

**Will it yield?** Metals give way when the von Mises stress reaches the yield strength:

$$\sigma_v = \sqrt{\tfrac12\big[(\sigma_1-\sigma_2)^2+(\sigma_2-\sigma_3)^2+(\sigma_3-\sigma_1)^2\big]}$$

Only differences count. An equal push from all sides never makes it yield.

**Deformation (Hooke):** $\varepsilon = \frac1E\big[(1+\nu)\,\sigma - \nu\,\mathrm{tr}\,\sigma\cdot 1\big]$. Pulled in one direction, the block gets thinner across it.`,
    derivation: String.raw`**Why a matrix is enough.** Cut a tiny corner off the block with a slanted plane. Its volume shrinks faster than its faces, so the forces on the four faces must cancel. The three faces along the axes have the areas $n_j A$, therefore $\vec t(\vec n)=\sum_j n_j\,\vec t(\vec e_j)$. The force depends linearly on $\vec n$, and three arrows, the columns of $\sigma$, tell everything.

**Why it is symmetric.** A small cube with the edge $a$ feels the torque $(\sigma_{xy}-\sigma_{yx})\,a^3$, but its moment of inertia is proportional to $a^5$. Any difference would spin tiny cubes infinitely fast. So when you drag the arrow on one face, the neighbouring faces have to follow.

**Main directions.** We look for a cut with $\sigma\vec n=\lambda\vec n$: no shear. For a symmetric matrix there are always three such directions at right angles. Here they are found by turning away one off-diagonal element after the other (Jacobi).

**The circle.** For a cut that contains the axis of $\sigma_2$, at the angle $\alpha$ from $\sigma_1$:

$$\sigma_n=\tfrac{\sigma_1+\sigma_3}2+\tfrac{\sigma_1-\sigma_3}2\cos2\alpha,\qquad \tau=\tfrac{\sigma_1-\sigma_3}2\sin2\alpha$$

This is a circle, passed at twice the angle. Turning the cut by 90° leads to the opposite point.

**What is left out.** In a real part the stress differs from place to place, and finding it means solving the equations of elasticity for its shape. Here it is the same everywhere, as in the middle of a long bar.`,
  },
  notes: [
    'The deformation is drawn larger than it is; the factor stands below the block and in "Picture". The arrows and the cut belong to the undeformed block.',
    'The block is 10 cm wide. An arrow of 5 cm stands for the strength of the material. It points away from a face that is pulled and ends on a face that is pushed.',
    'Colours beyond the strength of the material are cut off at the ends of the scale.',
    'If you change the material, the load keeps its share of the strength. So steel carries hundreds of megapascals and rubber less than one.',
    'Rubber does not yield. Its limit here, 0.5 MPa, is where it is stretched by a tenth and Hooke’s law stops fitting.',
    'Near an axis of the block a dragged direction snaps to it. Hold Shift to turn it freely.',
  ],
};

export const STRESS_TERMS: Record<string, string> = {
  force: 'The force per area on the cut, exerted by the half that was taken away.',
  load: 'The stress: nine numbers in your axes, six of them different.',
  cut: 'The direction across the cut.',
  axes: 'Your axes, as the rows of a rotation.',
  normal: 'The part straight out of the cut: pull or push.',
  shear: 'The part along the cut.',
};

export const STRESS_PRESET_TEXT: Record<string, string> = {
  pull: 'A steel bar pulled along x while the cut turns: at 45° the shear is largest.',
  shear: 'The faces are pushed sideways. On a cut at 45° that is a pure pull.',
  pressure: 'The same push from all sides: no shear on any cut, and it never yields.',
  bend: 'As in a shaft that is pulled and twisted. Your axes turn, the numbers run round.',
  general: 'Six different numbers. Where are the three cuts without shear?',
  rubber: 'Half a megapascal is enough to see it stretch almost true to scale.',
};

export const STRESS_CHALLENGE_HINT: Record<string, string> = {
  noshear: 'Turn the cut a little and watch the point in Mohr’s circles: it has to come down to the line. There are three such cuts.',
  squeeze: 'Only the differences between the main stresses make it yield. Push from the other sides as well.',
};
