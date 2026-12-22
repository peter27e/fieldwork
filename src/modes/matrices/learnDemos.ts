import { fmt } from '../../physics/core/format';
import { flow2, type Mat2 } from '../../physics/previews/linear2d';
import { DEMO, type Painter } from '../../ui/demoKit';
import type { Demo, DemoHandle, P2 } from '../../ui/learnTypes';
import { BASIS_COLORS, EIGEN_COLOR, TARGET_COLOR } from './colors';

/** Demos of the Matrices pages, in the plane: 2 × 2 matrices, row by row [a, b, c, d]. */

const mul = (m: Mat2, p: P2): P2 => [m[0] * p[0] + m[1] * p[1], m[2] * p[0] + m[3] * p[1]];
const times = (m: Mat2, n: Mat2): Mat2 => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3]];
const det = (m: Mat2): number => m[0] * m[3] - m[1] * m[2];
const near = (m: Mat2, n: Mat2, tol: number): boolean => m.every((x, i) => Math.abs(x - n[i]!) < tol);
const clamp = (x: number, m: number): number => Math.min(m, Math.max(-m, x));
/** Arrow tips snap to tenths; the added 0 turns −0 into 0. */
const snap = (p: P2, x: number, y: number): P2 => [clamp(Math.round(p[0] * 10) / 10, x) + 0, clamp(Math.round(p[1] * 10) / 10, y) + 0];
const num = (x: number): string => fmt(Math.abs(x) < 5e-3 ? 0 : x, Math.abs(x) >= 1 ? 3 : 2);
const rows = (m: Mat2): [string, string][] => [['A, first row', `${num(m[0])}   ${num(m[1])}`], ['A, second row', `${num(m[2])}   ${num(m[3])}`]];

/** The letter F: it shows turns and mirror images, which a square would hide. */
const F: P2[] = [[0, 0], [0.3, 0], [0.3, 0.6], [0.8, 0.6], [0.8, 0.9], [0.3, 0.9], [0.3, 1.3], [1, 1.3], [1, 1.6], [0, 1.6]];
const shape = (p: Painter, m: Mat2, color: string, width: number, opts: { fill?: string; dash?: number[] } = {}): void => p.line(F.map((q) => mul(m, q)), color, width, { close: true, ...opts });

function grid(p: Painter, m: Mat2 | null): void {
  const n = 12;
  for (let i = -n; i <= n; i++) {
    const at = (q: P2): P2 => (m ? mul(m, q) : q);
    p.line([at([-n, i]), at([n, i])], m ? 'rgba(255, 138, 76, 0.4)' : DEMO.faint, 1);
    p.line([at([i, -n]), at([i, n])], m ? 'rgba(58, 214, 164, 0.4)' : DEMO.faint, 1);
  }
}

/** Two arrows to drag: the columns of A. */
function columns(first: P2, second: P2) {
  const a: [P2, P2] = [first, second];
  const m = (): Mat2 => [a[0][0], a[1][0], a[0][1], a[1][1]];
  const handles: DemoHandle[] = [0, 1].map((j) => ({
    id: `a${j + 1}`,
    label: `Tip of the ${j ? 'green second' : 'orange first'} arrow`,
    color: BASIS_COLORS[j]!,
    get: () => a[j]!,
    set: (p) => (a[j] = snap(p, 4.4, 2.5)),
  }));
  const arrows = (p: Painter): void => a.forEach((q, j) => p.arrow([0, 0], q, BASIS_COLORS[j]!, 4));
  return { a, m, handles, arrows };
}

export function columnsDemo(): Demo {
  const c = columns([1, 0], [0, 1]);
  return {
    width: 10,
    note: 'The same idea in the plane, with a 2 × 2 matrix. The tips snap to tenths. The grey grid is space before the matrix acts.',
    tasks: [
      { id: 'build', text: String.raw`Build $A = \begin{pmatrix} 2 & 1\\ 0 & 1\end{pmatrix}$. Remember: each **column** is one arrow.`, met: () => near(c.m(), [2, 1, 0, 1], 0.05) },
      { id: 'turn', text: 'Turn everything by a **quarter turn to the left**, without changing its size.', met: () => near(c.m(), [0, -1, 1, 0], 0.05) },
    ],
    handles: c.handles,
    readout: () => rows(c.m()),
    draw(p) {
      grid(p, null);
      grid(p, c.m());
      shape(p, c.m(), DEMO.text, 1.5, { fill: 'rgba(200, 215, 230, 0.16)' });
      c.arrows(p);
    },
  };
}

export function determinantDemo(): Demo {
  const c = columns([1, 0], [0.5, 1]);
  const d = (): number => det(c.m());
  return {
    width: 10,
    note: 'In the plane the determinant is an area: that of the tile between the two arrows, which was a square of area 1.',
    tasks: [
      { id: 'three', text: 'Make the area **three times** as big.', met: () => Math.abs(d() - 3) < 0.1 },
      { id: 'flat', text: 'Squash the plane **flat onto a line**, with both arrows still at least 0.5 long.', // the tips snap to tenths, so det A is a multiple of 0.01: below 0.005 means exactly 0 (0.01 is a sliver, not flat)
      met: () => Math.abs(d()) < 0.005 && c.a.every((q) => Math.hypot(q[0], q[1]) >= 0.5) },
      { id: 'mirror', text: String.raw`Turn it **inside out** at the old size: $\det A = -1$.`, met: () => Math.abs(d() + 1) < 0.1 },
    ],
    handles: c.handles,
    readout: () => [...rows(c.m()), ['det A', num(d())]],
    draw(p) {
      grid(p, null);
      const [x, y] = c.a;
      const plus = d() >= 0;
      p.line([[0, 0], x, [x[0] + y[0], x[1] + y[1]], y], plus ? '#d9b04a' : '#46b3c4', 1.5, { close: true, fill: plus ? 'rgba(217, 176, 74, 0.32)' : 'rgba(70, 179, 196, 0.32)' });
      shape(p, c.m(), DEMO.text, 1.5);
      c.arrows(p);
    },
  };
}

export function eigenvectorsDemo(): Demo {
  const A: Mat2 = [1.5, 0.5, 0.5, 1.5];
  const R = 1.2;
  let deg = 0;
  const found = new Set<string>();
  const v = (): P2 => [R * Math.cos((deg * Math.PI) / 180), R * Math.sin((deg * Math.PI) / 180)];
  /** Signed angle from v to A·v in degrees. */
  const turned = (): number => {
    const [p, q] = [v(), mul(A, v())];
    return (Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]) * 180) / Math.PI;
  };
  const stretch = (): number => Math.hypot(...mul(A, v())) / R;
  /** The angle snaps to whole degrees. v δ off the line with λ = 1 is turned by about δ, off the line with λ = 2 by about δ/2, so 1.1° accepts 1° and 2° respectively. */
  const onLine = (): boolean => Math.abs(turned()) < 1.1;
  return {
    width: 10,
    note: 'The matrix stays the same: rows (1.5  0.5) and (0.5  1.5). You only turn the white arrow v; the yellow one is where the matrix sends it.',
    tasks: [
      { id: 'double', text: String.raw`Find a direction in which $A\cdot\vec v$ stays on the same line and is **twice as long**.`, met: () => onLine() && Math.abs(stretch() - 2) < 0.02 },
      { id: 'same', text: String.raw`Find the other one, where $A\cdot\vec v$ is **exactly** $\vec v$.`, met: () => onLine() && Math.abs(stretch() - 1) < 0.02 },
    ],
    handles: [{ id: 'v', label: 'Tip of the arrow v', color: '#ffffff', get: v, set: (p) => { if (Math.hypot(...p) > 0.05) deg = Math.round((Math.atan2(p[1], p[0]) * 180) / Math.PI); } }],
    readout: () => [
      ['A·v is turned by', `${fmt(Math.abs(turned()) < 0.05 ? 0 : turned(), 2)}°`],
      ['and is', `${fmt(stretch(), 3)} times as long`],
    ],
    solved: (id) => void found.add(id),
    draw(p) {
      grid(p, null);
      p.circle([0, 0], R, DEMO.axis, 1);
      const [hx] = p.half;
      if (found.has('double')) p.line([[-hx, -hx], [hx, hx]], EIGEN_COLOR, 1.2);
      if (found.has('same')) p.line([[-hx, hx], [hx, -hx]], EIGEN_COLOR, 1.2);
      const w = mul(A, v());
      p.arrow([0, 0], w, EIGEN_COLOR, 5);
      p.arrow([0, 0], v(), '#ffffff', 3);
      p.text('A·v', w, EIGEN_COLOR, { dx: 22 * Math.sign(w[0] || 1), dy: -12 });
    },
  };
}

export function orderDemo(): Demo {
  const TURN: Mat2 = [0, -1, 1, 0];
  const STRETCH: Mat2 = [2, 0, 0, 1];
  const TARGETS = { first: times(STRETCH, TURN), second: times(TURN, STRETCH) };
  const SECONDS = 0.6;
  let m: Mat2 = [1, 0, 0, 1];
  let moving: { kind: 'turn' | 'stretch'; t: number } | null = null;
  let moves: string[] = [];
  let next: keyof typeof TARGETS = 'first';
  let firstDone = false;
  /** The part `t` of a move: the angle or the stretch grows, so the shape never tears. */
  const part = (kind: 'turn' | 'stretch', t: number): Mat2 => {
    const a = (t * Math.PI) / 2;
    return kind === 'turn' ? [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)] : [1 + t, 0, 0, 1];
  };
  const act = (kind: 'turn' | 'stretch') => () => {
    if (moving || moves.length >= 2) return;
    moving = { kind, t: 0 };
    moves.push(kind === 'turn' ? 'turn' : 'stretch');
  };
  const hit = (id: keyof typeof TARGETS): boolean => next === id && !moving && moves.length === 2 && near(m, TARGETS[id], 1e-9);
  return {
    width: 10,
    note: 'Stretch: twice as wide, same height. Turn: a quarter turn to the left. Two moves per try, then start over.',
    tasks: [
      { id: 'first', text: 'Bring the F onto the **green outline** with one stretch and one turn.', met: () => hit('first') },
      { id: 'second', text: 'Start over: there is a **new outline** for the same two moves.', met: () => hit('second') },
    ],
    buttons: [
      { id: 'stretch', label: () => 'Stretch', run: act('stretch') },
      { id: 'turn', label: () => 'Turn', run: act('turn') },
      {
        id: 'reset',
        label: () => 'Start over',
        run: () => {
          m = [1, 0, 0, 1];
          moving = null;
          moves = [];
          if (firstDone) next = 'second';
        },
      },
    ],
    solved: (id) => {
      if (id === 'first') firstDone = true;
    },
    readout: () => [['Your moves', moves.join(', then ') || 'none yet'], ...rows(m)],
    tick(dt) {
      if (!moving) return;
      moving.t = Math.min(1, moving.t + dt / SECONDS);
      if (moving.t < 1) return;
      m = times(moving.kind === 'turn' ? TURN : STRETCH, m);
      moving = null;
    },
    draw(p) {
      grid(p, null);
      shape(p, TARGETS[next], TARGET_COLOR, 2, { dash: [7, 5] });
      shape(p, moving ? times(part(moving.kind, moving.t * moving.t * (3 - 2 * moving.t)), m) : m, DEMO.text, 2, { fill: 'rgba(200, 215, 230, 0.25)' });
    },
  };
}

export function flowDemo(): Demo {
  let a = 0.3;
  let b = 0;
  const HALF: P2 = [5, 2.9];
  const LIFE = 7;
  let seed = 5;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const fresh = (age: number) => ({ at: [(2 * rnd() - 1) * HALF[0], (2 * rnd() - 1) * HALF[1]] as P2, age, trail: [] as P2[] });
  const dots = Array.from({ length: 260 }, () => fresh(rnd() * LIFE));
  const A = (): Mat2 => [a, -b, b, a];
  const turning = (): boolean => Math.abs(b) >= 0.5;
  return {
    width: 10,
    note: 'A flow in the plane. Particles start at random places, follow the flow exactly, and are replaced when they are old or leave.',
    tasks: [
      { id: 'spiral', text: 'Make everything **spiral into** the middle.', met: () => a <= -0.1 && turning() },
      { id: 'circle', text: 'Let the particles **circle for ever**, without coming closer.', met: () => a === 0 && turning() },
      { id: 'straight', text: 'Pull them **straight in**, without any turning.', met: () => a <= -0.1 && b === 0 },
    ],
    params: [
      { id: 'a', label: 'Real part of λ', symbol: 'a', unit: '', min: -1, max: 1, step: 0.1, digits: 2, get: () => a, set: (v) => (a = Math.round(v * 10) / 10 + 0) },
      { id: 'b', label: 'Imaginary part of λ', symbol: 'b', unit: '', min: -3, max: 3, step: 0.1, digits: 2, get: () => b, set: (v) => (b = Math.round(v * 10) / 10 + 0) },
    ],
    readout: () => [['λ', b === 0 ? num(a) : `${num(a)} ± ${num(Math.abs(b))}·i`], ...rows(A())],
    tick(dt) {
      const m = A();
      dots.forEach((d, i) => {
        d.trail.push(d.at);
        if (d.trail.length > 9) d.trail.shift();
        d.at = flow2(m, d.at, dt);
        d.age += dt;
        if (d.age > LIFE || Math.abs(d.at[0]) > 1.3 * HALF[0] || Math.abs(d.at[1]) > 1.5 * HALF[1]) dots[i] = fresh(0);
      });
    },
    draw(p) {
      p.line([[-HALF[0], 0], [HALF[0], 0]], DEMO.faint, 1);
      p.line([[0, -HALF[1]], [0, HALF[1]]], DEMO.faint, 1);
      for (const d of dots) {
        if (d.trail.length > 1) p.line([...d.trail, d.at], 'rgba(255, 170, 110, 0.45)', 1.2);
        p.dot(d.at, 2, '#ffd9b0');
      }
    },
  };
}
