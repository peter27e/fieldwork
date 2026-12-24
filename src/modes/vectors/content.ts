import type { GuideStep, InfoContent } from '../mode';

// String.raw keeps TeX backslashes as written (\vec E stays \vec E).

export const VECTORS_INFO: InfoContent = {
  title: 'Fields and forces',
  badge: 'NUMERICAL',
  badgeDetail: String.raw`The fields themselves are exact: charges and wires are summed in closed form, so $\vec E$ and $\vec B$ at any point carry no discretisation error. What is numerical is everything built on top of them. Test particles are advanced with the relativistic Boris method at a fixed step of about 8.3 ps (64-bit), the GPU beams do the same in 32-bit, and the flux and circulation readouts are adaptive Gauss–Kronrod quadrature with a live error estimate. The energy drift of the particles and the quadrature error of the surface and loop are shown in the diagnostics panel.`,
  levels: {
    intuition: String.raw`A **field** is a rule that assigns an arrow to every point in space: "if you put a unit charge here, this is the push it would feel." The sandbox draws it for you. Solid lines are the electric field $\vec E$, dashed lines are the magnetic field $\vec B$. At every point a line runs along the arrow, and the lines are drawn so that their **density is proportional to the field strength**: a fixed number of lines leaves each nanocoulomb, so crowded lines mean a strong field and sparse lines a weak one.

Lines of the same sign of charge never join. Each line leaves a positive charge, and lines running side by side push apart, because the field at a point can only point one way. That is why two like charges produce a gap between them where the field is weak or exactly zero, while opposite charges link up: lines run from the positive one into the negative one.

A **magnetic field** acts only on moving charges, and it pushes sideways to the motion. So it bends a path into a circle (or a spiral) but never speeds the particle up or slows it down. Only an electric field can change the speed.

**Flux** is a count of field lines passing through a surface, with lines going out counted positive and lines coming in negative. Wrap a closed surface around charges and the count only depends on how much charge is inside, not on the shape of the surface.

**Circulation** is the same kind of idea for going around a loop. Walk a closed loop and add up how much $\vec B$ points along your path. The result only depends on the current threading the loop. Around a straight wire the magnetic field lines are circles: a bigger circle has a weaker field but a longer path, and the two cancel exactly.

Things to try:

- Place two equal charges, then flip one to negative and watch the lines reconnect.
- Fire electrons at different speeds through a uniform $\vec B$: the faster one draws a bigger circle, but both take the same time per lap.
- Put a Gauss surface around one charge, Alt-drag on it to pull it into a strange shape, and watch the flux readout hold still.`,
    equation: String.raw`The electric field of point charges $q_i$ at positions $\vec r_i$ is

$$\vec E(\vec r) = \sum_i \frac{q_i\,(\vec r - \vec r_i)}{4\pi\varepsilon_0\,|\vec r - \vec r_i|^3}$$

Here $\vec r - \vec r_i$ points from charge $i$ to the place you ask about, so the field is radial and falls off as $1/r^2$. $\varepsilon_0 \approx 8.85\cdot 10^{-12}\,\mathrm{F/m}$ sets how strong the electric force is. In the sandbox a charge is a small uniformly charged ball, so outside the ball this is exactly Coulomb, and inside the field grows linearly from zero.

A long straight wire carrying current $I$ produces

$$|\vec B| = \frac{\mu_0 I}{2\pi\rho}$$

where $\rho$ is the distance from the wire axis and $\mu_0 := 1/(\varepsilon_0\,c^2)$. The direction follows the right-hand rule: thumb along the current, fingers curl along $\vec B$.

A particle with charge $q$ and velocity $\vec v$ feels the Lorentz force

$$\frac{\mathrm d\vec p}{\mathrm dt} = q\,(\vec E + \vec v \times \vec B)$$

with $\vec p = \gamma\, m\,\vec v$ the relativistic momentum. The $q\vec E$ term pushes along the field and changes the energy. The $q\,\vec v\times\vec B$ term is perpendicular to $\vec v$, so it does no work.

**Gauss's law** in integral form: the flux through any closed surface $S$ is

$$\oint_S \vec E\cdot \mathrm d\vec A = \frac{Q_\mathrm{enc}}{\varepsilon_0}.$$

**Ampère's law** (static currents): the circulation around any closed loop $C$ is

$$\oint_C \vec B\cdot \mathrm d\vec s = \mu_0\, I_\mathrm{enc}.$$

Both have local forms using the operators $\nabla\cdot$ (divergence: how much the field spreads out of a point), $\nabla\times$ (curl: how much it swirls around a point) and $\nabla$ (gradient: the direction of steepest increase):

$$\nabla\cdot\vec E = \frac{\rho_q}{\varepsilon_0},\qquad \nabla\times\vec B = \mu_0\,\vec J,\qquad \nabla\times\vec E = \vec 0,\qquad \vec E = -\nabla\varphi.$$

The slice heat maps show these. $\nabla\cdot\vec E$ is non-zero only inside the charge balls, where $\rho_q$ is the charge density, and is zero everywhere in empty space. $(\nabla\times\vec B)$ is non-zero only inside the wires, where $\vec J$ is the current density. For static charges $\nabla\times\vec E$ vanishes, which is what lets a potential $\varphi$ exist. The potential map shows $\varphi$, and $|\nabla\varphi|$ shows $|\vec E|$ again.

Units: inside the program $\varepsilon_0 = c = 1$, lengths are in cm, charges in nC, time in units of $1\,\mathrm{cm}/c \approx 33.4$ ps. All displayed SI values are real laboratory values.`,
    derivation: String.raw`**Coulomb from Gauss.** A single point charge $q$ is spherically symmetric, so $\vec E$ can only point radially and can only depend on $r$. Take a sphere of radius $r$ around it. On that sphere $\vec E\cdot\mathrm d\vec A = E_r\,\mathrm dA$ with the same $E_r$ everywhere, so Gauss's law gives $E_r\cdot 4\pi r^2 = q/\varepsilon_0$ and therefore
$$E_r = \frac{q}{4\pi\varepsilon_0\,r^2}.$$

**Wire from Ampère.** A long straight wire is symmetric under rotation about its axis and translation along it, so $\vec B$ must circle the axis with a magnitude depending only on $\rho$. Take a circle of radius $\rho$ around the wire. Then $\oint\vec B\cdot\mathrm d\vec s = B\cdot 2\pi\rho = \mu_0 I$, giving $B = \mu_0 I/(2\pi\rho)$. For a wire of finite radius the same argument holds outside it. Inside, only the current within radius $\rho$ counts, so $B$ grows linearly.

**Flux does not depend on the shape.** Outside the charge balls $\nabla\cdot\vec E = 0$. Take two surfaces $S_1$ and $S_2$ that enclose the same charges and call the region between them $V$. The divergence theorem gives
$$\oint_{S_2}\vec E\cdot\mathrm d\vec A - \oint_{S_1}\vec E\cdot\mathrm d\vec A = \int_V \nabla\cdot\vec E\;\mathrm dV = 0,$$
so the two fluxes are equal. Drag a charge through the surface and $V$ suddenly contains charge, and the flux jumps by $q/\varepsilon_0$.

**Cyclotron motion.** In a uniform $\vec B$ with no $\vec E$, the force $q\vec v\times\vec B$ is perpendicular to $\vec v$, so the speed is constant. The part of the velocity along $\vec B$ is untouched and gives a drift. For the perpendicular part $v_\perp$, the force acts as a centripetal force, $m v_\perp^2/r = |q|\,v_\perp B$, so
$$r = \frac{m\,v_\perp}{|q|\,B},\qquad T = \frac{2\pi r}{v_\perp} = \frac{2\pi\,m}{|q|\,B}.$$
Speed cancels in $T$: fast particles take a bigger circle in the same time. Relativistically $m\to\gamma m$, so $r = \gamma m v_\perp/(|q|B)$ and $T = 2\pi\gamma m/(|q|B)$, and fast particles are slightly slower.

**The Boris step.** For a step $\Delta t$, with $\vec u = \gamma\vec v$ (momentum per mass):

1. Half electric kick: $\vec u^- = \vec u_n + \dfrac{q\Delta t}{2m}\vec E$.
2. Magnetic rotation: rotate $\vec u^-$ about $\vec B$ by the angle $\theta = 2\arctan\!\big(q\Delta t\,|\vec B|/(2m\gamma^-)\big)$ to get $\vec u^+$.
3. Half electric kick: $\vec u_{n+1} = \vec u^+ + \dfrac{q\Delta t}{2m}\vec E$.
4. Drift: $\vec x_{n+1} = \vec x_n + \Delta t\,\vec u_{n+1}/\gamma_{n+1}$.

The rotation is exactly orthogonal, so it leaves $|\vec u|$ unchanged and in a pure magnetic field the speed is conserved to rounding error, not just to order $\Delta t^2$. The scheme is also time-reversible: the kicks are symmetric around the rotation, and running with $-\Delta t$ undoes every sub-step, so the energy error stays bounded in static fields instead of drifting.`,
  },
  notes: [
    'Point charges are uniformly charged balls of small radius. Outside the ball the field is exactly Coulomb; inside it is linear and finite, so there is no singularity and no artificial softening.',
    'Wires have a finite circular cross-section with the current spread uniformly, and are infinitely long. Outside them $|\\vec B| = \\mu_0 I/(2\\pi\\rho)$ exactly; inside it grows linearly with $\\rho$.',
    'Flow tracers (the moving dots) show only the direction of the field. They are an illustration, not particles: they have no mass and do not obey the Lorentz force. Test particles and guns are the real thing.',
    'Single test particles are integrated in 64-bit on the CPU. Beams from guns use 32-bit floats on the GPU, so large beams show slightly more numerical scatter after long runs.',
    'Colours carry meaning. Field-line colour is the logarithm of $|\\vec E|$ or $|\\vec B|$ on a perceptually uniform map. Charges are coloured by sign. Slice heat maps of signed quantities (potential, divergence, curl) use a diverging map centred on zero.',
    'The divergence, curl and gradient heat maps use central finite differences with a step of 0.03 cm, so very sharp features (the edge of a charge ball) are slightly smeared at that scale.',
    'Where a slice for the divergence or the curl cuts a charge or a wire, the cut is outlined and drawn on top of the source, with the value from Gauss’s or Ampère’s law next to it. The curl shown is its upward part: a level wire has none.',
    'The workspace is a cube of ±12 cm. Particles that leave it are removed, so a trap that leaks will lose its particle.',
    'With "Work plane", field lines start only in the horizontal plane through each source and are then followed in all three dimensions. How densely they lie is therefore only an indicator of the strength, not a count. With "3D" they start all around each source.',
  ],
};

export const TERM_NOTES: Record<string, string> = {
  'e-field': 'The electric field: the force per unit charge a small test charge would feel at this point.',
  charges: 'The sum runs over every charge in the scene; each one contributes its own Coulomb field and they add as vectors.',
  distance: 'The vector from the charge to the point you ask about; its length is the distance, and the field falls off as one over its square.',
  eps0: 'The vacuum permittivity: how strongly charges couple to the field. A bigger value means a weaker field for the same charge.',
  'uniform-e': 'A uniform electric field, the same arrow everywhere, such as between the plates of a capacitor.',
  'b-field': 'The magnetic field: it acts only on moving charges and always sideways to their motion.',
  'wire-current': 'The current in the wire; doubling it doubles the magnetic field everywhere around it.',
  rho: 'The distance from the wire axis; the field falls off as one over this distance, not its square.',
  mu0: 'The vacuum permeability: how strongly currents couple to the magnetic field, fixed by 1 over (epsilon-zero times c squared).',
  lorentz: 'The Lorentz force: everything an electric and magnetic field do to a charged particle.',
  'force-e': 'The electric part of the force: it points along the field (or against it for a negative charge) and can change the speed.',
  'force-b': 'The magnetic part of the force: perpendicular to both the velocity and the field, so it turns the particle without doing work.',
  momentum: 'The relativistic momentum; the force is its rate of change, which is how the Boris method steps the motion.',
  flux: 'The electric flux through the surface: field lines going out minus field lines coming in, counted by area.',
  'q-enc': 'The total charge inside the surface; charges outside the surface do not change the flux.',
  circulation: 'The circulation of the magnetic field: the sum of B along the loop, going once around.',
  'i-enc': 'The net current passing through the loop, with the right-hand rule fixing which direction counts as positive.',
};

export const VECTORS_GUIDE: GuideStep[] = [
  { id: 'look', on: ['look'], title: 'Look around', text: 'Drag empty space to turn the view, scroll to zoom. The right button slides it.' },
  { id: 'charge', on: ['charge'], title: 'Place a charge', text: 'Drag +q from the left bar into the scene, or press [1]. The field lines rearrange at once.' },
  { id: 'move', on: ['move'], title: 'Move it', text: 'Drag the charge. Hold [Shift] to move it up and down.' },
  { id: 'strength', on: ['slider', 'number'], title: 'Change its strength', text: 'It is still selected: drag its Charge slider under Controls. Below zero, its field turns around.' },
  { id: 'particle', on: ['particle'], title: 'Launch an electron', text: 'Point at the scene and press [6]. It feels the fields and draws its path. Drag its white handle to aim it.' },
  { id: 'reverse', on: ['reverse'], title: 'Run time backwards', text: 'Press [B]: the electron goes back along its own path. [B] again runs forward, [R] starts over.' },
];

export const CHALLENGE_TEXT: Record<string, { title: string; goal: string; hint: string }> = {
  gate: {
    title: 'Through the gate',
    goal: 'An electron is fired from a fixed launcher. Steer it through the ring-shaped gate using only magnetic fields (wires and uniform B). Charges and uniform E are locked out. You pass when the simulated trajectory passes through the gate.',
    hint: 'A magnetic force never changes the speed, it only turns the path. Which way does the electron need to bend, and where does a wire or uniform field bend it that way?',
  },
  null: {
    title: 'Null point',
    goal: 'A fixed +2 nC charge sits in the scene. Add charges so that the field at the marked target point drops below 1 % of what the fixed charge alone produces there.',
    hint: 'Fields add as vectors. You need a contribution that points the opposite way with nearly the same size; remember that distance matters as one over its square.',
  },
  trap: {
    title: 'Keep it in',
    goal: 'An electron is fired from a fixed launcher. Keep it inside the 4 cm sphere around the trap centre for 500 ns.',
    hint: 'A magnetic field alone can hold it sideways but not along the field. What could push it back from the open ends?',
  },
  'zero-flux': {
    title: 'Zero flux',
    goal: 'Make the electric flux through the Gauss surface zero, within 0.1 % of the total charge in the scene divided by ε₀, while the surface encloses at least two charges. It is judged from the numerically integrated flux.',
    hint: 'Flux counts only the charge inside. Which charges would you put inside so that their total cancels?',
  },
  ampere: {
    title: 'No circulation',
    goal: 'Make the circulation of B around the loop zero while at least two wires pass through it.',
    hint: 'Circulation counts net current with direction. What do two currents need to do to cancel?',
  },
  cyclotron: {
    title: 'Twenty nanoseconds',
    goal: 'Make an electron circle with a period of 20 ns ± 2 % in a uniform magnetic field. It is judged from the simulated orbit.',
    hint: 'The period of a cyclotron orbit does not depend on speed. Which quantity does it depend on?',
  },
};

export const PRESET_TEXT: Record<string, { title: string; description: string }> = {
  dipole: {
    title: 'Dipole',
    description: 'A +2 nC and a −2 nC charge side by side, with equipotentials switched on. Look at how the lines run from the positive to the negative charge and how the equipotential surfaces cross them at right angles.',
  },
  gauss: {
    title: 'Gauss surface',
    description: 'Three charges and a deformable surface around two of them. Drag the surface into odd shapes and watch the flux hold still; move the third charge across it and watch the flux jump.',
  },
  wires: {
    title: 'Two wires and a loop',
    description: 'Two antiparallel wires with an Ampère loop. Look at the circulation as you move and resize the loop so that it encircles one wire, both, or neither.',
  },
  cyclotron: {
    title: 'Cyclotron',
    description: 'A uniform B field and electrons circling in it. Look at how the radius depends on speed while the time for one lap does not.',
  },
  exb: {
    title: 'Crossed E and B',
    description: 'Uniform E and B at right angles. Watch the particles drift sideways, perpendicular to both fields, at the same speed E/B regardless of their charge.',
  },
  trap: {
    title: 'Penning-like trap',
    description: 'A uniform B plus two negative charges on the field axis. B holds the electrons sideways and the charges push them back toward the middle. See how long an electron stays.',
  },
  quadrupole: {
    title: 'Quadrupole',
    description: 'Four alternating charges with a null point in the middle. Look at the field lines avoiding the centre, and how close you can get before the field turns on.',
  },
  empty: {
    title: 'Empty lab',
    description: 'Nothing here yet. Place charges, wires, fields and particles from the palette and build your own.',
  },
};
