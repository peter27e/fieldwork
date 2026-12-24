import { fmt } from '../../../physics/core/format';
import { cross, dot, norm, normalize, scale, type Vec3 } from '../../../physics/core/vec3';
import { angleFrom, carry, enclosedCurvature } from '../../../physics/tensors/geodesic';
import { makeTop, massOf, stepTop, toSpace, type Quat, type TopState } from '../../../physics/tensors/rigidBody';
import { traction, vonMises } from '../../../physics/tensors/stress';
import { Surface } from '../../../physics/tensors/surface';
import { apply, inAxes, principal, type Sym3 } from '../../../physics/tensors/symmetric';
import { DEMO, type Painter } from '../../../ui/demoKit';
import type { Demo, P2 } from '../../../ui/learnTypes';
import { AXIS_COLORS, CARRY_COLOR, L_COLOR, MAIN_COLOR, OBJECT_COLOR, OMEGA_COLOR, PATH_COLOR, SHEAR_COLOR, STUFF_COLOR, TRACE_COLOR } from '../colors';

/** Demos of the Tensors pages. All are flat pictures; what is calculated comes from `src/physics/tensors`, as in the scenes. */

const DEG = 180 / Math.PI;
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
/** Without "−0". */
const num = (x: number, digits = 3): string => fmt(Math.abs(x) < 5e-9 ? 0 : x, digits);
const whole = (x: number): string => String(Math.round(x) || 0).replace('-', '−');
const plus = (a: P2, b: P2, k = 1): P2 => [a[0] + k * b[0], a[1] + k * b[1]];

// ---------------------------------------------------------------- 1. an arrow and its numbers

export function arrowDemo(): Demo {
  const O: P2 = [-1.4, -1.1];
  const A: P2 = [2.4, 1.8]; // length 3
  const e: [P2, P2] = [[1, 0], [0, 1]];
  const det = (): number => e[0][0] * e[1][1] - e[0][1] * e[1][0];
  const parts = (): P2 => [(A[0] * e[1][1] - A[1] * e[1][0]) / det(), (e[0][0] * A[1] - e[0][1] * A[0]) / det()];
  const g = (): [number, number, number] => [e[0][0] ** 2 + e[0][1] ** 2, e[0][0] * e[1][0] + e[0][1] * e[1][1], e[1][0] ** 2 + e[1][1] ** 2];
  const length = (): number => {
    const [a, b] = parts();
    const [E, F, G] = g();
    return Math.sqrt(E * a * a + 2 * F * a * b + G * b * b);
  };
  const naive = (): number => Math.hypot(...parts());
  const handle = (i: 0 | 1, label: string): NonNullable<Demo['handles']>[number] => ({
    id: `e${i + 1}`,
    label,
    color: AXIS_COLORS[i],
    get: () => plus(O, e[i]),
    set: (q) => {
      const old = e[i];
      const v: P2 = [Math.round((q[0] - O[0]) * 20) / 20, Math.round((q[1] - O[1]) * 20) / 20];
      const l = Math.hypot(...v);
      if (l < 0.4) return;
      e[i] = l > 2.2 ? [(v[0] * 2.2) / l, (v[1] * 2.2) / l] : v;
      // two axes on one line cannot describe the plane
      if (Math.abs(det()) < 0.2 * Math.hypot(...e[0]) * Math.hypot(...e[1])) e[i] = old;
    },
  });
  return {
    width: 10,
    note: 'A flat plane. The white arrow stays as it is; only the two axis steps move. At the start, one small square of the grid is one unit wide.',
    tasks: [
      { id: 'one', text: 'Turn your axes so that the arrow needs **only one number**: make the other component 0.', met: () => Math.min(...parts().map(Math.abs)) < 0.03 },
      { id: 'wrong', text: 'Choose axes for which Pythagoras alone, $\\sqrt{(a^1)^2+(a^2)^2}$, gives **more than 6** for this arrow of length 3.', met: () => naive() > 6 },
    ],
    handles: [handle(0, 'Step along the first axis'), handle(1, 'Step along the second axis')],
    readout: () => [
      ['components', `${num(parts()[0])} and ${num(parts()[1])}`],
      ['Pythagoras alone', num(naive())],
      ['metric g₁₁, g₁₂, g₂₂', g().map((x) => num(x)).join(', ')],
      ['length with the metric', num(length())],
    ],
    draw(p) {
      const [hx, hy] = p.half;
      const far = 1.5 * (hx + hy);
      for (const [i, j] of [[0, 1], [1, 0]] as const) {
        const d = e[i];
        const l = Math.hypot(...d);
        for (let k = -24; k <= 24; k++) {
          const at = plus(O, e[j], k);
          p.line([plus(at, d, -far / l), plus(at, d, far / l)], k === 0 ? DEMO.axis : DEMO.faint, k === 0 ? 1.5 : 1);
        }
      }
      const [a, b] = parts();
      const corner = plus(O, e[0], a);
      const tip = plus(O, A);
      p.line([O, corner], AXIS_COLORS[0], 2, { dash: [5, 5] });
      p.line([corner, tip], AXIS_COLORS[1], 2, { dash: [5, 5] });
      p.arrow(O, plus(O, e[0]), AXIS_COLORS[0], 3);
      p.arrow(O, plus(O, e[1]), AXIS_COLORS[1], 3);
      p.arrow(O, tip, OBJECT_COLOR, 4);
      p.text(`${num(a)} steps`, plus(O, e[0], a / 2), AXIS_COLORS[0], { dy: 30, size: 12, rim: true });
      p.text(`${num(b)} steps`, plus(corner, e[1], b / 2), AXIS_COLORS[1], { dx: 44, size: 12, rim: true });
      p.dot(O, 4, DEMO.text);
    },
  };
}

// ---------------------------------------------------------------- 2. the force on a cut

/** Part of a polygon with n·x ≤ 0. */
function behind(poly: P2[], n: P2): P2[] {
  const out: P2[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    const [da, db] = [a[0] * n[0] + a[1] * n[1], b[0] * n[0] + b[1] * n[1]];
    if (da <= 0) out.push(a);
    if (da * db < 0) out.push(plus(a, [b[0] - a[0], b[1] - a[1]], da / (da - db)));
  });
  return out;
}

export function cutDemo(): Demo {
  const S: Sym3 = [100, -20, 0, 0, 0, 45];
  const C: P2 = [0.6, 0];
  const H = 1.35;
  const K = 0.011; // demo units per MPa
  let angle = 5 / DEG;
  const n = (): P2 => [Math.cos(angle), Math.sin(angle)];
  const cut = (): { t: P2; normal: number; tau: number; shear: P2 } => {
    const r = traction(S, [...n(), 0]);
    return { t: [r.t[0], r.t[1]], normal: r.normal, tau: r.tau, shear: [r.shear[0], r.shear[1]] };
  };
  const [s1, , s3] = principal(S).values;
  const most = (s1 - s3) / 2;
  return {
    width: 10,
    note: 'A slice through a block that is loaded only in the plane of the picture. The arrows are forces per area, not forces. The part beyond the cut is taken away; the white arrow is what it did to the rest.',
    tasks: [
      { id: 'clean', text: 'Turn the cut until it is only **pulled or pushed**: no shear along it.', met: () => cut().tau < 0.06 * most },
      { id: 'most', text: 'Find a cut with the **most shear**.', met: () => cut().tau > 0.998 * most },
    ],
    handles: [{ id: 'n', label: 'Direction the cut faces', color: DEMO.text, get: () => plus(C, n(), 2.35), set: (q) => { if (Math.hypot(q[0] - C[0], q[1] - C[1]) > 0.2) angle = Math.atan2(q[1] - C[1], q[0] - C[0]); } }],
    readout: () => [
      ['the cut faces', `${whole(angle * DEG)}°`],
      ['pull (+) or push (−)', `${num(cut().normal)} MPa`],
      ['shear', `${num(cut().tau)} MPa`],
    ],
    draw(p) {
      const square: P2[] = [[-H, -H], [H, -H], [H, H], [-H, H]];
      const at = (q: P2): P2 => plus(C, q);
      p.line(square.map(at), DEMO.axis, 1, { close: true, dash: [3, 5] });
      const { t, normal, shear } = cut();
      p.line(behind(square, n()).map(at), DEMO.axis, 1.5, { close: true, fill: 'rgba(113, 133, 156, 0.35)' });
      for (const f of [[1, 0], [0, 1], [-1, 0], [0, -1]] as P2[]) {
        const m: P2 = [f[0] * H, f[1] * H];
        const load = apply(S, [...f, 0]);
        p.arrow(at(m), at(plus(m, [load[0], load[1]], K)), n()[0] * m[0] + n()[1] * m[1] <= 0 ? DEMO.dim : DEMO.faint, 2);
      }
      const along: P2 = [-n()[1], n()[0]];
      const reach = H / Math.max(Math.abs(along[0]), Math.abs(along[1]));
      p.line([at(plus([0, 0], along, -reach)), at(plus([0, 0], along, reach))], DEMO.text, 2.5);
      p.line([C, plus(C, n(), 2.35)], DEMO.axis, 1, { dash: [2, 5] });
      p.arrow(C, plus(C, n(), normal * K), normal >= 0 ? DEMO.positive : DEMO.negative, 3);
      p.arrow(C, plus(C, shear, K), SHEAR_COLOR, 3);
      p.arrow(C, plus(C, t, K), OBJECT_COLOR, 3.5);
      p.text('force per area on the cut', [-4.8, 2.4], OBJECT_COLOR, { align: 'left', size: 12 });
      p.text(normal >= 0 ? 'its pull' : 'its push', [-4.8, 2.05], normal >= 0 ? DEMO.positive : DEMO.negative, { align: 'left', size: 12 });
      p.text('its shear', [-4.8, 1.7], SHEAR_COLOR, { align: 'left', size: 12 });
    },
  };
}

// ---------------------------------------------------------------- 3. Mohr's circle

export function mohrDemo(): Demo {
  const load = { x: 100, y: -20, s: 45 };
  let angle = 0;
  const C: P2 = [-2.7, 0];
  const O: P2 = [2.15, 0];
  const K = 0.0115;
  const H = 0.85;
  const sigma = (): Sym3 => [load.x, load.y, 0, 0, 0, load.s];
  const R = (): [number, number, number, number, number, number, number, number, number] => [Math.cos(angle), Math.sin(angle), 0, -Math.sin(angle), Math.cos(angle), 0, 0, 0, 1];
  const seen = (): Sym3 => inAxes(sigma(), R());
  const radius = (): number => Math.hypot((load.x - load.y) / 2, load.s);
  const slider = (id: 'x' | 'y' | 's', label: string, symbol: string, most: number): NonNullable<Demo['params']>[number] => ({
    id, label, symbol, unit: 'MPa', min: -most, max: most, step: 5, digits: 3, get: () => load[id], set: (v) => { load[id] = Math.round(v / 5) * 5; },
  });
  return {
    width: 10,
    note: 'Loads only in the plane of the picture. In the diagram shear counts upwards where it pushes the square round clockwise. Turning the square by an angle moves both points by twice that angle.',
    tasks: [
      { id: 'main', text: 'Leave the shear load at **20 MPa or more** and turn the square until none is left on its faces.', met: () => Math.abs(load.s) >= 20 && Math.abs(seen()[5]) < 5 },
      { id: 'point', text: 'Change the load so that the circle shrinks to **a point**, away from zero: then no cut that stands upright on the picture has any shear. (Cuts that lean out of it still do, because nothing pulls towards you.)', met: () => radius() < 1 && Math.abs(load.x) >= 20 },
    ],
    handles: [{ id: 'turn', label: 'Direction of the first axis', color: AXIS_COLORS[0], get: () => plus(C, [Math.cos(angle), Math.sin(angle)], 2.05), set: (q) => { if (Math.hypot(q[0] - C[0], q[1] - C[1]) > 0.2) angle = Math.atan2(q[1] - C[1], q[0] - C[0]); } }],
    params: [slider('x', 'Pull sideways', String.raw`\sigma_{xx}`, 120), slider('y', 'Pull upwards', String.raw`\sigma_{yy}`, 120), slider('s', 'Shear', String.raw`\sigma_{xy}`, 80)],
    readout: () => {
      const s = seen();
      return [
        ['in your axes: pulls', `${num(s[0])} and ${num(s[1])} MPa`],
        ['shear', `${num(s[5])} MPa`],
        ['sum of the pulls', `${num(s[0] + s[1])} MPa`],
        ['von Mises', `${num(vonMises(sigma()))} MPa`],
      ];
    },
    draw(p) {
      const [ux, uy]: P2[] = [[Math.cos(angle), Math.sin(angle)], [-Math.sin(angle), Math.cos(angle)]];
      const at = (a: number, b: number): P2 => plus(plus(C, ux!, a), uy!, b);
      const s = seen();
      p.line([at(-H, -H), at(H, -H), at(H, H), at(-H, H)], DEMO.axis, 1.5, { close: true, fill: 'rgba(113, 133, 156, 0.3)' });
      const k = 0.0095;
      for (const [i, color] of [[0, AXIS_COLORS[0]], [1, AXIS_COLORS[1]]] as const) {
        for (const side of [1, -1]) {
          const m = i === 0 ? at(side * H, 0) : at(0, side * H);
          const pull = i === 0 ? at(side * (H + k * s[0]), 0) : at(0, side * (H + k * s[1]));
          const slide = i === 0 ? at(side * H, side * k * s[5]) : at(side * k * s[5], side * H);
          p.arrow(m, pull, color, 3);
          p.arrow(m, slide, SHEAR_COLOR, 2);
        }
      }
      // the diagram: pull to the right, shear that turns clockwise upwards
      p.line([[O[0] - 2.6, 0], [O[0] + 2.6, 0]], DEMO.axis, 1);
      p.line([[O[0], -2], [O[0], 2]], DEMO.axis, 1);
      p.text('pull', [O[0] + 2.6, 0], DEMO.dim, { dy: -12, size: 11, align: 'right' });
      p.text('shear', [O[0], 2], DEMO.dim, { dy: -10, size: 11 });
      const m = (load.x + load.y) / 2;
      const spot = (a: number, b: number): P2 => [O[0] + K * a, K * b];
      p.circle(spot(m, 0), K * radius(), MAIN_COLOR, 2);
      const X = spot(s[0], -s[5]);
      const Y = spot(s[1], s[5]);
      p.line([X, Y], DEMO.axis, 1, { dash: [3, 4] });
      p.dot(X, 6, AXIS_COLORS[0]);
      p.dot(Y, 6, AXIS_COLORS[1]);
      for (const v of [m + radius(), m - radius()]) p.dot(spot(v, 0), 3, MAIN_COLOR);
      p.text(num(m + radius()), spot(m + radius(), 0), MAIN_COLOR, { dx: 9, dy: 14, size: 11, rim: true, align: 'left' });
      if (radius() > 12) p.text(num(m - radius()), spot(m - radius(), 0), MAIN_COLOR, { dx: -9, dy: 14, size: 11, rim: true, align: 'right' });
    },
  };
}

// ---------------------------------------------------------------- 4. a table of inertia

export function inertiaDemo(): Demo {
  const C: P2 = [-2.2, 0];
  const METRE = 0.1; // metres per demo unit
  const MASS = 5;
  const OMEGA = 2;
  let at: P2 = [2, 0];
  let crossed = false;
  const weights = (): P2[] => [at, [-at[0], -at[1]], ...(crossed ? ([[-at[1], at[0]], [at[1], -at[0]]] as P2[]) : [])];
  const I = (): Sym3 => massOf(weights().map(([x, y]) => ({ at: [x * METRE, y * METRE, 0], edge: 0.05, mass: MASS }))).I;
  const L = (): Vec3 => apply(I(), [0, OMEGA, 0]);
  const lean = (): number => Math.atan2(Math.abs(L()[0]), L()[1]) * DEG;
  const slant = (): number => Math.min(...[0, 90, 180].map((a) => Math.abs((Math.abs(Math.atan2(at[1], at[0])) * DEG) - a)));
  return {
    width: 10,
    note: 'Cubes of 5 kg and 5 cm on light rods, at the moment when the rods lie in the plane of the picture. An axle turns them about the upright line, 2 rad/s. The third direction, towards you, is left out of the table.',
    tasks: [
      { id: 'lean', text: 'Move the weight until $\\vec L$ leans **30° or more** away from $\\vec\\omega$.', met: () => lean() >= 30 },
      { id: 'cross', text: 'Keep the rod slanted by at least 15°, and yet get $\\vec L$ to point **along** $\\vec\\omega$.', met: () => slant() >= 15 && lean() < 0.5 },
    ],
    handles: [{
      id: 'weight', label: 'A weight', color: STUFF_COLOR.steel!, get: () => plus(C, at),
      set: (q) => {
        const v: P2 = [q[0] - C[0], q[1] - C[1]];
        const l = Math.hypot(...v);
        if (l < 0.05) return;
        const r = clamp(l, 0.9, 2.4);
        at = [(v[0] * r) / l, (v[1] * r) / l];
      },
    }],
    buttons: [{ id: 'cross', label: () => (crossed ? 'Take the second rod away' : 'Add a second rod, crosswise'), run: () => (crossed = !crossed) }],
    readout: () => [
      ['|L|', `${num(norm(L()))} kg·m²/s`],
      ['L leans away by', `${num(lean() < 0.05 ? 0 : lean())}°`],
      ['about the axle, I_yy', `${num(I()[1])} kg·m²`],
    ],
    draw(p) {
      p.line([plus(C, [0, -2.6]), plus(C, [0, 2.6])], DEMO.axis, 1, { dash: [4, 5] });
      const w = weights();
      for (let i = 0; i < w.length; i += 2) p.line([plus(C, w[i]!), plus(C, w[i + 1]!)], DEMO.dim, 4);
      for (const q of w) {
        const [x, y] = plus(C, q);
        p.line([[x - 0.25, y - 0.25], [x + 0.25, y - 0.25], [x + 0.25, y + 0.25], [x - 0.25, y + 0.25]], DEMO.text, 1.5, { close: true, fill: STUFF_COLOR.steel! });
      }
      const l = L();
      p.arrow(C, plus(C, [0, 2.2]), OMEGA_COLOR, 3.5);
      p.arrow(C, plus(C, [l[0], l[1]], 1.8), L_COLOR, 3.5);
      p.text('ω', plus(C, [0, 2.2]), OMEGA_COLOR, { dx: 16, size: 15, rim: true });
      p.text('L', plus(C, [l[0], l[1]], 1.8), L_COLOR, { dx: -14, size: 15, rim: true });
      // L = I·ω with its numbers
      const t = I();
      const col = (x: number, a: number, b: number, color: string, digits = 2): void => {
        for (const [v, y] of [[a, 0.3], [b, -0.3]] as const) p.text(v.toFixed(digits).replace(/^-0\.00$/, '0.00').replace('-', '−'), [x, y], color, { size: 13 });
      };
      const bracket = (x: number, side: number): void => p.line([[x + 0.1 * side, 0.65], [x, 0.65], [x, -0.65], [x + 0.1 * side, -0.65]], DEMO.dim, 1.5);
      p.text('L', [1.1, 1.05], L_COLOR, { size: 14 });
      p.text('I', [3.01, 1.05], DEMO.text, { size: 14 });
      p.text('ω', [4.64, 1.05], OMEGA_COLOR, { size: 14 });
      col(1.1, l[0], l[1], L_COLOR);
      p.text('=', [1.8, 0], DEMO.dim, { size: 14 });
      col(2.5, t[0], t[5], DEMO.text);
      col(3.52, t[5], t[1], DEMO.text);
      p.text('·', [4.2, 0], DEMO.dim, { size: 16 });
      col(4.64, 0, OMEGA, OMEGA_COLOR, 0);
      for (const [a, b] of [[0.6, 1.6], [2, 4.02], [4.38, 4.9]] as const) {
        bracket(a, 1);
        bracket(b, -1);
      }
    },
  };
}

// ---------------------------------------------------------------- 5. the wing nut

/** Seen a little from above and from the side; the second value is the depth, larger is nearer. */
function camera(yaw: number, pitch: number): (v: Vec3) => { p: P2; near: number } {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return ([x, y, z]) => {
    const a = cy * x - sy * z;
    const b = sy * x + cy * z;
    return { p: [a, cp * y - sp * b], near: sp * y + cp * b };
  };
}

/** The rotation that takes the unit vector a to straight up. */
function upright(a: Vec3): Quat {
  const up: Vec3 = [0, 1, 0];
  const w = 1 + dot(a, up);
  if (w < 1e-9) return [0, 1, 0, 0];
  const c = cross(a, up);
  const l = Math.hypot(w, ...c);
  return [w / l, c[0] / l, c[1] / l, c[2] / l];
}

export function flipDemo(): Demo {
  const HALF: Vec3 = [0.75, 1.1, 0.24]; // of the book, dm
  const mass = 1;
  const I: Sym3 = [(mass / 3) * (HALF[1] ** 2 + HALF[2] ** 2) * 0.01, (mass / 3) * (HALF[0] ** 2 + HALF[2] ** 2) * 0.01, (mass / 3) * (HALF[0] ** 2 + HALF[1] ** 2) * 0.01, 0, 0, 0];
  const top = makeTop(I);
  // body axes: x middle, y smallest, z largest moment of inertia
  const AXES = { small: 1, middle: 0, large: 2 } as const;
  type Axis = keyof typeof AXES;
  const SPEED = 5;
  const DT = 0.002;
  let axis: Axis = 'large';
  let off = 4;
  let s: TopState;
  let t = 0;
  let rest = 0;
  let side = 1;
  let flips = 0;
  let trail: Vec3[] = [];
  const share = (): number => s.L[AXES[axis]]! / norm(s.L);
  const again = (): void => {
    const w: Vec3 = [0, 0, 0];
    w[AXES[axis]] = SPEED * Math.cos(off / DEG);
    // beside it, half way between the two other axes
    for (const i of [0, 1, 2]) if (i !== AXES[axis]) w[i] = SPEED * Math.sin(off / DEG) * Math.SQRT1_2;
    const L = apply(I, w);
    s = { L, q: upright(normalize(L)) };
    [t, rest, side, flips, trail] = [0, 0, 1, 0, []];
  };
  again();
  const BOOK: P2 = [-2.5, -0.2];
  const BALL: P2 = [2.5, 0];
  const RADIUS = 1.75;
  const look = camera(-0.5, 0.35);
  // the ball: largest upwards, smallest to the right, middle towards the eye
  const ball = (l: Vec3): { p: P2; near: number } => {
    const { p, near } = camera(-0.42, 0.32)([l[1], l[2], l[0]]);
    return { p: plus(BALL, p, RADIUS), near };
  };
  const curve = (p: Painter, pts: Vec3[], color: string, width: number, faint: string): void => {
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [ball(pts[i - 1]!), ball(pts[i]!)];
      p.line([a.p, b.p], a.near + b.near > 0 ? color : faint, width);
    }
  };
  return {
    width: 10,
    note: 'A book of 1 kg, 15 cm by 22 cm by 5 cm, floating without weight. Left: the book in space, with a stick through it along the axis it was thrown about. Right: the arrow L as the book sees it. The two red circles cross at the middle axis. They separate the loops around the long edge from those around the short one.',
    tasks: [
      { id: 'flip', text: 'Throw the book so that it **turns over twice** all by itself.', met: () => flips >= 2 },
      { id: 'calm', text: 'Throw it **10° or more** beside an axis, and it still does not turn over in **8 seconds**.', met: () => off >= 10 && flips === 0 && t >= 8 },
    ],
    params: [{ id: 'off', label: 'Off the axis by', symbol: String.raw`\delta`, unit: '°', min: 1, max: 20, step: 1, digits: 2, get: () => off, set: (v) => { off = Math.round(v); again(); } }],
    buttons: [
      ...(['small', 'middle', 'large'] as const).map((id) => ({
        id, label: () => `${axis === id ? '● ' : ''}About the ${{ small: 'long', middle: 'middle', large: 'short' }[id]} edge`, run: () => { axis = id; again(); },
      })),
      { id: 'again', label: () => 'Throw again', run: again },
    ],
    readout: () => [
      ['turned over', `${flips} times`],
      ['time', `${t.toFixed(1)} s`],
      ['|L|', `${num(norm(s.L) * 1000)} g·m²/s`],
      ['energy', `${num(0.5 * (s.L[0] ** 2 / I[0] + s.L[1] ** 2 / I[1] + s.L[2] ** 2 / I[2]) * 1000)} mJ`],
    ],
    tick(dt) {
      rest += Math.min(dt, 0.1);
      while (rest >= DT) {
        rest -= DT;
        t += DT;
        stepTop(s, top, DT);
        if (share() * side < -0.5) {
          side = -side;
          flips++;
        }
      }
      trail.push(normalize(s.L));
      if (trail.length > 500) trail.shift();
    },
    draw(p) {
      const at = (v: Vec3): { p: P2; near: number } => {
        const r = look(toSpace(s.q, v));
        return { p: plus(BOOK, r.p), near: r.near };
      };
      p.arrow(BOOK, plus(BOOK, look([0, 2.5, 0]).p), L_COLOR, 3);
      const stick: Vec3 = [0, 0, 0];
      stick[AXES[axis]] = HALF[AXES[axis]]! + 0.65;
      const [far, tip] = [at(scale(stick, -1)), at(stick)];
      const drawStick = (front: boolean): void => {
        for (const end of [far, tip]) if (end.near > 0 === front) p.line([BOOK, end.p], TRACE_COLOR, 3);
        if (tip.near > 0 === front) p.dot(tip.p, 6, TRACE_COLOR);
      };
      drawStick(false);
      for (const i of [0, 1, 2]) {
        for (const sign of [1, -1]) {
          const face: Vec3 = [0, 0, 0];
          face[i] = sign;
          if (at(face).near <= 0) continue;
          const [j, k] = [(i + 1) % 3, (i + 2) % 3];
          const pts = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([a, b]) => {
            const c: Vec3 = [0, 0, 0];
            c[i] = sign * HALF[i]!;
            c[j] = a * HALF[j]!;
            c[k] = b * HALF[k]!;
            return at(c).p;
          });
          p.line(pts, DEMO.text, 1.2, { close: true, fill: i === 2 ? (sign > 0 ? '#3f6f8f' : '#8a5a34') : '#d8d2c0' });
        }
      }
      drawStick(true);
      p.text('L', plus(BOOK, look([0, 2.5, 0]).p), L_COLOR, { dx: 14, size: 14, rim: true });

      p.circle(BALL, RADIUS, DEMO.axis, 1.5, { fill: 'rgba(70, 81, 95, 0.12)' });
      // on these two circles the energy is that of a throw exactly about the middle axis
      const k = Math.sqrt((1 / I[1] - 1 / I[0]) / (1 / I[0] - 1 / I[2]));
      for (const sign of [1, -1]) {
        const e = normalize([0, 1, sign * k]);
        curve(p, Array.from({ length: 73 }, (_, i) => { const a = (i * Math.PI) / 36; return [Math.cos(a), e[1] * Math.sin(a), e[2] * Math.sin(a)] as Vec3; }), '#ff5a4d', 1.5, '#5a2a28');
      }
      curve(p, trail, L_COLOR, 2.5, '#6e6238');
      for (const [l, label] of [[[0, 1, 0], 'long edge'], [[1, 0, 0], 'middle edge'], [[0, 0, 1], 'short edge']] as [Vec3, string][]) {
        const q = ball(l);
        p.dot(q.p, 3.5, DEMO.text);
        p.text(label, q.p, DEMO.text, { dy: -13, size: 11, rim: true });
      }
      p.dot(ball(normalize(s.L)).p, 7, L_COLOR);
    },
  };
}

// ---------------------------------------------------------------- 6. the top

export function topDemo(): Demo {
  const [M, RIM, ARM] = [0.5, 0.06, 0.08]; // kg; radius of the wheel and distance to the tip, m
  const I3 = M * RIM * RIM;
  const I1 = 0.5 * I3 + M * ARM * ARM;
  const PULL = M * 9.81 * ARM;
  const top = makeTop([I1, I3, I1, 0, 0, 0], [0, PULL, 0]);
  const START = 100;
  const DT = 0.0005;
  const UNIT = 17; // demo units per metre
  let spin = START;
  let lean = 40;
  let s: TopState;
  let t = 0;
  let rest = 0;
  let lowest = 0;
  let trail: Vec3[] = [];
  const axle = (): Vec3 => toSpace(s.q, [0, 1, 0]);
  const again = (): void => {
    const h = lean / DEG / 2;
    s = { L: [0, I3 * spin, 0], q: [Math.cos(h), 0, 0, -Math.sin(h)] };
    [t, rest, lowest, trail] = [0, 0, lean, []];
  };
  again();
  const round = (w: number): number => PULL / (I3 * w);
  const look = camera(0, 0.3);
  const TIP: P2 = [-2.2, -1.3];
  const EYE: P2 = [2.7, -0.1];
  return {
    width: 10,
    note: 'A wheel with a heavy rim: 0.5 kg, 6 cm in radius, 8 cm above the tip of a light axle. No friction. Left from the side, right from above. The axle is let go at rest, so it also nods a little. It may swing below the tip, as over the edge of a table.',
    tasks: [
      { id: 'slow', text: 'Make the axle go round **at most half as fast** as at the beginning, without falling, for 3 seconds.', met: () => round(spin) <= 0.501 * round(START) && t >= 3 && lowest < 95 && lean >= 10 },
      { id: 'fall', text: 'Let it start leaning by 40° or less and still **fall over**, past the horizontal.', met: () => lean <= 40 && lowest > 95 },
    ],
    params: [
      { id: 'spin', label: 'Speed of the wheel', symbol: String.raw`\omega`, unit: 'rad/s', min: 0, max: 250, step: 5, digits: 3, get: () => spin, set: (v) => { spin = Math.round(v / 5) * 5; again(); } },
      { id: 'lean', label: 'Leaning at the start', symbol: String.raw`\vartheta`, unit: '°', min: 5, max: 90, step: 5, digits: 2, get: () => lean, set: (v) => { lean = Math.round(v); again(); } },
    ],
    buttons: [{ id: 'again', label: () => 'Let go again', run: again }],
    readout: () => [
      ['leaning now', `${whole(Math.acos(clamp(axle()[1], -1, 1)) * DEG)}°`],
      ['once round takes, if fast', spin > 0 ? `${num((2 * Math.PI) / round(spin))} s` : '–'],
      ['time', `${t.toFixed(1)} s`],
    ],
    tick(dt) {
      rest += Math.min(dt, 0.1);
      while (rest >= DT) {
        rest -= DT;
        t += DT;
        stepTop(s, top, DT);
      }
      lowest = Math.max(lowest, Math.acos(clamp(axle()[1], -1, 1)) * DEG);
      trail.push(axle());
      if (trail.length > 400) trail.shift();
    },
    draw(p) {
      const side = (v: Vec3): P2 => plus(TIP, look(v).p, UNIT);
      const above = (v: Vec3): P2 => plus(EYE, [v[0], -v[2]], UNIT * 0.75);
      const a = axle();
      const L = toSpace(s.q, s.L);
      const LONG = 0.17;
      const arrow = scale(L, Math.min(1, 1.4 / (norm(L) / (I3 * START) || 1)) * (0.13 / (I3 * START)));
      const centre = scale(a, ARM);
      const twist: Vec3 = cross(centre, [0, -1, 0]); // direction of r × m·g
      const [e1, e2] = [toSpace(s.q, [1, 0, 0]), toSpace(s.q, [0, 0, 1])];
      const rim = Array.from({ length: 49 }, (_, i): Vec3 => { const w = (i * Math.PI) / 24; return [0, 1, 2].map((c) => centre[c]! + RIM * (Math.cos(w) * e1[c]! + Math.sin(w) * e2[c]!)) as Vec3; });
      // the stand, and above it the picture from the side
      p.line([plus(TIP, [-0.35, -1.2]), TIP, plus(TIP, [0.35, -1.2])], DEMO.axis, 1.5, { close: true, fill: DEMO.faint });
      p.line(trail.map((v) => side(scale(v, LONG))), TRACE_COLOR, 1.5);
      p.line([TIP, side(scale(a, LONG))], DEMO.dim, 4);
      p.line(rim.map(side), DEMO.text, 3, { fill: 'rgba(113, 133, 156, 0.35)' });
      for (const i of [0, 12]) p.line([side(rim[i]!), side(rim[i + 24]!)], DEMO.dim, 1.5);
      p.arrow(side(centre), plus(side(centre), [0, -1.1]), DEMO.dim, 2.5);
      p.text('weight', plus(side(centre), [0, -1.1]), DEMO.dim, { dy: 11, size: 11, rim: true });
      if (spin > 0) {
        p.arrow(TIP, side(arrow), L_COLOR, 3);
        p.text('L', side(arrow), L_COLOR, { dx: 14, size: 14, rim: true });
      }
      p.text('from above', plus(EYE, [0, 2.45]), DEMO.dim, { size: 11 });
      p.circle(EYE, LONG * UNIT * 0.75, DEMO.faint, 1);
      p.line(trail.map((v) => above(scale(v, LONG))), TRACE_COLOR, 1.5);
      p.line([EYE, above(scale(a, LONG))], DEMO.dim, 3);
      p.dot(EYE, 4, DEMO.text);
      const from = above(scale(a, LONG));
      const l = Math.hypot(twist[0], twist[2]);
      if (l > 1e-4) {
        const to = plus(from, [twist[0] / l, -twist[2] / l], 0.9 * Math.sqrt(l / ARM));
        p.arrow(from, to, '#ff8f7a', 2.5);
        p.text('twist of the weight', [EYE[0], -2.55], '#ff8f7a', { size: 11, rim: true });
      }
    },
  };
}

// ---------------------------------------------------------------- 7. the map

const EARTH = 6371; // km

export function mapDemo(): Demo {
  const ball = new Surface({ kind: 'sphere', R: EARTH });
  const K = 0.0262; // demo units per degree
  const MOST = 80;
  const point = ([u, v]: P2): Vec3 => ball.fromCoords(u / DEG, v / DEG);
  const place: Record<'a' | 'b', P2> = { a: [-122, 38], b: [13, 52] };
  const shortest = (): number => norm(ball.between(point(place.a), point(place.b), 0).db);
  /** Metric of the map per degree²: g_uu and g_vv, km². */
  const g = (v: number): [number, number] => {
    const m = ball.metric(0, v / DEG).g;
    return [m[0] / DEG ** 2, m[2] / DEG ** 2];
  };
  const straight = (): number => {
    const [du, dv] = [place.b[0] - place.a[0], place.b[1] - place.a[1]];
    const N = 200;
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const [guu, gvv] = g(place.a[1] + (dv * (i + 0.5)) / N);
      sum += Math.sqrt(guu * du * du + gvv * dv * dv) / N;
    }
    return sum;
  };
  const handle = (id: 'a' | 'b', label: string): NonNullable<Demo['handles']>[number] => ({
    id, label, color: id === 'a' ? AXIS_COLORS[0] : AXIS_COLORS[1], get: () => [place[id][0] * K, place[id][1] * K],
    set: (q) => { place[id] = [clamp(Math.round(q[0] / K), -175, 175), clamp(Math.round(q[1] / K), -MOST, MOST)]; },
  });
  const km = (x: number): string => `${Math.round(x).toLocaleString('en-US')} km`;
  return {
    width: 10,
    note: 'The Earth as a ball of 6371 km in radius, on a map with degrees east across and degrees north upwards. Every oval shows how the map stretches a circle of 1000 km radius on the ground. The map ends at 85° north and south.',
    tasks: [
      { id: 'detour', text: 'Find two places for which the straight line on the map is **at least 1.5 times** as long as the shortest way.', met: () => shortest() > 100 && straight() >= 1.5 * shortest() },
      { id: 'same', text: 'Find two places **at least 5000 km** apart for which both ways are the same.', met: () => shortest() >= 5000 && straight() < 1.0005 * shortest() },
    ],
    handles: [handle('a', 'First place'), handle('b', 'Second place')],
    readout: () => [
      ['shortest way', km(shortest())],
      ['straight on the map', km(straight())],
      ['1° east at the first place', `${num(Math.sqrt(g(place.a[1])[0]))} km`],
      ['1° north', `${num(Math.sqrt(g(place.a[1])[1]))} km`],
    ],
    draw(p) {
      const at = (q: P2): P2 => [q[0] * K, q[1] * K];
      for (let u = -180; u <= 180; u += 30) p.line([at([u, -85]), at([u, 85])], u === 0 ? DEMO.axis : DEMO.faint, 1);
      for (let v = -60; v <= 60; v += 30) p.line([at([-180, v]), at([180, v])], v === 0 ? DEMO.axis : DEMO.faint, 1);
      p.line([at([-180, -85]), at([180, -85]), at([180, 85]), at([-180, 85])], DEMO.axis, 1, { close: true });
      for (const v of [-60, -30, 0, 30, 60]) {
        const [guu, gvv] = g(v);
        for (let u = -150; u <= 150; u += 60) {
          p.line(Array.from({ length: 33 }, (_, i) => { const w = (i * Math.PI) / 16; return at([u + (1000 * Math.cos(w)) / Math.sqrt(guu), v + (1000 * Math.sin(w)) / Math.sqrt(gvv)]); }), '#3c5a70', 1, { fill: 'rgba(70, 120, 150, 0.16)' });
        }
      }
      p.line([at(place.a), at(place.b)], DEMO.text, 1.5, { dash: [5, 5] });
      // the shortest way, broken where it leaves the map on one side and comes back on the other
      let piece: P2[] = [];
      let before: P2 | null = null;
      for (let i = 0; i <= 120; i++) {
        const { b } = ball.between(point(place.a), point(place.b), i / 120);
        const [u, v] = ball.coords(b);
        const q: P2 = [u * DEG, v * DEG];
        if (before && Math.abs(q[0] - before[0]) > 180) {
          p.line(piece, PATH_COLOR, 2.5);
          piece = [];
        }
        if (Math.abs(q[1]) <= 85) piece.push(at(q));
        before = q;
      }
      p.line(piece, PATH_COLOR, 2.5);
      p.text('shortest way', [-4.65, -2.55], PATH_COLOR, { align: 'left', size: 12 });
      p.text('straight on the map', [4.65, -2.55], DEMO.text, { align: 'right', size: 12 });
    },
  };
}

// ---------------------------------------------------------------- 8. an arrow round a triangle

export function triangleDemo(): Demo {
  const R = 2.35;
  const ball = new Surface({ kind: 'sphere', R });
  const C: P2 = [-1.4, 0];
  const NAMES = ['A', 'B', 'C'] as const;
  /** Corners on the front half, seen from the direction z. */
  const front = (x: number, y: number): Vec3 => {
    const k = Math.min(1, (0.995 * R) / (Math.hypot(x, y) || 1));
    return [x * k, y * k, Math.sqrt(R * R - (x * x + y * y) * k * k)];
  };
  const corner: Vec3[] = [front(-1.1, -0.7), front(1.1, -0.6), front(0, 0.9)];
  let way = 35;
  let running = false;
  const start = (): Vec3 => {
    const e = ball.between(corner[0]!, corner[1]!, 0).db;
    return scale(e, 1 / norm(e));
  };
  /** All around: base points and the arrow at each of them. */
  const trip = (): { points: Vec3[]; arrows: Vec3[] } => {
    const points: Vec3[] = [];
    for (let i = 0; i < 3; i++) for (let k = 0; k < 24; k++) points.push(ball.between(corner[i]!, corner[(i + 1) % 3]!, k / 24).b);
    points.push([...corner[0]!]);
    return { points, arrows: carry(ball, points, start()) };
  };
  const turned = (): number => Math.abs(angleFrom(ball.jet(corner[0]!), start(), trip().arrows.at(-1)!)) * DEG;
  const angle = (i: number): number => {
    const [a, b, c] = [corner[i]!, corner[(i + 1) % 3]!, corner[(i + 2) % 3]!];
    return Math.abs(angleFrom(ball.jet(a), ball.between(a, b, 0).db, ball.between(a, c, 0).db)) * DEG;
  };
  const sum = (): number => angle(0) + angle(1) + angle(2);
  const inside = (): number => Math.abs(enclosedCurvature(ball, corner) ?? 0) * DEG;
  const round = (): boolean => way >= 99.9;
  return {
    width: 10,
    note: 'A ball seen from far away. The sides of the triangle are straightest paths on it. The pink arrow starts at A along the first side and is carried round without being turned. It is carried in small steps; the angles of the triangle are worked out on their own.',
    tasks: [
      { id: 'quarter', text: 'Make a triangle that brings the arrow back turned by **90°** (to within 2°), and carry it right round.', met: () => round() && Math.abs(turned() - 90) < 2 },
      { id: 'flat', text: 'Make a triangle whose angles add up to **less than 183°**, almost as on a flat sheet.', met: () => sum() < 183 },
    ],
    handles: NAMES.map((name, i) => ({
      id: name.toLowerCase(), label: `Corner ${name}`, color: OBJECT_COLOR, get: (): P2 => plus(C, [corner[i]![0], corner[i]![1]]),
      set: (q: P2) => {
        const to = front(q[0] - C[0], q[1] - C[1]);
        // two corners in one place make no triangle
        if (corner.every((c, j) => j === i || norm(ball.between(to, c, 0).db) > 0.3)) corner[i] = to;
      },
    })),
    params: [{ id: 'way', label: 'Carried', symbol: 's', unit: '%', min: 0, max: 100, step: 1, digits: 3, get: () => way, set: (v) => { way = v; running = false; } }],
    buttons: [{ id: 'carry', label: () => (running ? 'Pause' : 'Carry it round'), run: () => { running = !running; if (running && round()) way = 0; } }],
    readout: () => [
      ['angles together', `${num(sum(), 4)}°`],
      ['more than 180° by', `${num(sum() - 180)}°`],
      ['curvature inside', `${num(inside())}°`],
      ['arrow turned', !round() ? 'not back yet' : inside() <= 180 ? `${num(turned())}°` : `${num(360 - turned())}°, which looks like ${num(turned())}° the other way`],
    ],
    tick(dt) {
      if (!running) return;
      way = Math.min(100, way + dt * 22);
      if (round()) running = false;
    },
    draw(p) {
      const at = (v: Vec3): P2 => plus(C, [v[0], v[1]]);
      p.circle(C, R, DEMO.axis, 1.5, { fill: 'rgba(192, 120, 60, 0.12)' });
      // a net on the ball, tilted a little, only its front half
      const net = camera(0.35, 0.45);
      const front = (pts: Vec3[]): void => {
        for (let i = 1; i < pts.length; i++) {
          const [a, b] = [net(pts[i - 1]!), net(pts[i]!)];
          if (a.near + b.near > 0) p.line([plus(C, a.p), plus(C, b.p)], DEMO.faint, 1);
        }
      };
      const circle = (f: (w: number) => [number, number]): Vec3[] => Array.from({ length: 49 }, (_, i) => ball.fromCoords(...f((i * Math.PI) / 24)));
      for (let v = -60; v <= 60; v += 30) front(circle((w) => [w, v / DEG]));
      for (let u = 0; u < 180; u += 30) front(Array.from({ length: 49 }, (_, i) => { const w = (i * Math.PI) / 24; return [R * Math.cos(w) * Math.cos(u / DEG), R * Math.sin(w), R * Math.cos(w) * Math.sin(u / DEG)] as Vec3; }));

      const { points, arrows } = trip();
      p.line(points.map(at), OBJECT_COLOR, 2, { fill: 'rgba(255, 143, 208, 0.10)' });
      const last = Math.round((way / 100) * (points.length - 1));
      for (let i = 0; i <= last; i += 6) p.arrow(at(points[i]!), plus(at(points[i]!), [arrows[i]![0], arrows[i]![1]], 0.55), '#7d4a68', 1.5);
      p.arrow(at(points[0]!), plus(at(points[0]!), [arrows[0]![0], arrows[0]![1]], 0.8), DEMO.dim, 2);
      p.arrow(at(points[last]!), plus(at(points[last]!), [arrows[last]![0], arrows[last]![1]], 0.8), CARRY_COLOR, 3.5);
      const middle = corner.reduce<P2>((m, c) => plus(m, [c[0], c[1]], 1 / 3), [0, 0]);
      corner.forEach((c, i) => {
        const d: P2 = [c[0] - middle[0], c[1] - middle[1]];
        const l = Math.hypot(...d) || 1;
        p.text(NAMES[i]!, at(c), DEMO.text, { dx: (26 * d[0]) / l, dy: (-26 * d[1]) / l, size: 13, rim: true });
        p.text(`${NAMES[i]}  ${num(angle(i))}°`, [2.4, 1.2 - 0.42 * i], DEMO.text, { align: 'left', size: 13 });
      });
      p.line([[2.4, 0.08], [4.4, 0.08]], DEMO.axis, 1);
      p.text(`${num(sum(), 4)}°`, [2.4, -0.2], MAIN_COLOR, { align: 'left', size: 14, dx: 23 });
    },
  };
}
