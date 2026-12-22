import { fmt, fmtSI } from '../../physics/core/format';
import type { Vec3 } from '../../physics/core/vec3';
import { traceFieldLine } from '../../physics/vectors/fieldLines';
import { electricField, magneticField } from '../../physics/vectors/fields';
import { electricFlux, enclosedCharge } from '../../physics/vectors/gauss';
import { OUR_UNIVERSE, type ClosedSurface, type FieldSources, type PointCharge } from '../../physics/vectors/types';
import { fromSI, PARTICLES, toSI } from '../../physics/vectors/units';
import { DEMO } from '../../ui/demoKit';
import type { Demo, P2 } from '../../ui/learnTypes';

/** Demos of the Vectors pages. All are flat cuts (z = 0) through the 3D fields of `src/physics/vectors/`. */

const k = OUR_UNIVERSE;
const RADIUS = 0.25;
const ball = (x: number, y: number, q: number): PointCharge => ({ pos: [x, y, 0], q, radius: RADIUS });
const sources = (charges: PointCharge[], extra: Partial<FieldSources> = {}): FieldSources => ({ charges, wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0], ...extra });
const E = (src: FieldSources, p: P2): Vec3 => electricField(src, k, [p[0], p[1], 0]);
const clamp = (x: number, m: number): number => Math.min(m, Math.max(-m, x));
const inBox = (p: P2, x: number, y: number): P2 => [clamp(p[0], x), clamp(p[1], y)];
/** Angle between a vector and a direction, in degrees. */
const offBy = (v: Vec3, d: P2): number => (Math.acos(Math.min(1, Math.max(-1, (v[0] * d[0] + v[1] * d[1]) / (Math.hypot(v[0], v[1]) || 1)))) * 180) / Math.PI;
/** You drag by hand: directions count within 8°. */
const BY_HAND = 8;

/**
 * Points between two neighbouring points of a field line. The tracer takes long steps where the field is even;
 * a cubic Hermite curve with the true field directions at both ends fills them in, so the line is drawn round.
 */
function between(src: FieldSources, a: P2, b: P2): P2[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.floor(len / 0.15);
  if (n < 1) return [];
  const tangent = (p: P2): P2 => {
    const e = E(src, p);
    const s = (Math.sign(e[0] * (b[0] - a[0]) + e[1] * (b[1] - a[1])) * len) / Math.hypot(e[0], e[1]);
    return [e[0] * s, e[1] * s];
  };
  const [ta, tb] = [tangent(a), tangent(b)];
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / (n + 1);
    const at = (k: 0 | 1): number =>
      (1 + 2 * t) * (1 - t) ** 2 * a[k] + t * (1 - t) ** 2 * ta[k] + t * t * (3 - 2 * t) * b[k] + t * t * (t - 1) * tb[k];
    return [at(0), at(1)];
  });
}

/** Field lines in the plane, `n` from every positive charge and `n` into every negative one. */
function planeLines(src: FieldSources, n: number, bounds: number): P2[][] {
  const out: P2[][] = [];
  for (const c of src.charges) {
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * 2 * Math.PI;
      const start: Vec3 = [c.pos[0] + 1.05 * RADIUS * Math.cos(a), c.pos[1] + 1.05 * RADIUS * Math.sin(a), 0];
      const l = traceFieldLine(src, k, start, { field: 'E', direction: c.q > 0 ? 1 : -1, maxLength: 60, tol: 1e-4, bounds });
      // a line from + to − was drawn already when its − end is reached
      if (c.q < 0 && l.end === 'source') continue;
      const pts: P2[] = [];
      for (let j = 0; j < l.count; j++) {
        const q: P2 = [l.points[3 * j]!, l.points[3 * j + 1]!];
        if (j) pts.push(...between(src, pts[pts.length - 1]!, q));
        pts.push(q);
      }
      out.push(pts);
    }
  }
  return out;
}

export function fieldDemo(): Demo {
  const src = sources([ball(-2, 0, 2), ball(2, 0, -2)]);
  const lines = planeLines(src, 16, 9);
  let at: P2 = [0, 2];
  let sign = 1;
  const force = (): Vec3 => E(src, at).map((x) => x * sign) as Vec3;
  const pushedLeft = (): boolean => offBy(force(), [-1, 0]) < BY_HAND;
  return {
    width: 12,
    note: 'A flat cut through the field of +2 nC and −2 nC, 4 cm apart. The arrow shows the true direction of the push; long arrows are shortened to fit.',
    tasks: [
      { id: 'left', text: 'Find a place where the positive test charge is pushed **straight to the left**.', met: () => sign > 0 && pushedLeft() },
      { id: 'negative', text: 'Make the test charge **negative**. Where is it pushed straight to the left now?', met: () => sign < 0 && pushedLeft() },
    ],
    handles: [{ id: 'test', label: 'Test charge', color: '#ffffff', get: () => at, set: (p) => (at = inBox(p, 5.6, 3)) }],
    buttons: [{ id: 'sign', label: () => (sign > 0 ? 'Make it negative' : 'Make it positive'), run: () => (sign = -sign) }],
    readout: () => [
      ['Test charge', sign > 0 ? 'positive' : 'negative'],
      ['Field here', fmtSI(toSI.efield(Math.hypot(...E(src, at))), 'V/m')],
    ],
    draw(p) {
      for (const l of lines) p.line(l, DEMO.line, 1.2);
      p.charge([-2, 0], 1, '+2 nC');
      p.charge([2, 0], -1, '−2 nC');
      const f = force();
      const len = Math.hypot(f[0], f[1]);
      // compressed length: proportional for weak pushes, never longer than 2.2 cm
      const l = (2.2 * len) / (len + 0.03);
      p.arrow(at, [at[0] + (f[0] / len) * l, at[1] + (f[1] / len) * l], '#ffc773', 4);
      p.dot(at, 11, sign > 0 ? DEMO.positive : DEMO.negative);
      p.text(sign > 0 ? '+' : '−', at, '#000', { size: 16, dy: 1 });
    },
  };
}

export function chargesDemo(): Demo {
  const first = ball(-3, 0, 1);
  const other = ball(3, 0, 1);
  let two = false;
  let at: P2 = [-1, 0];
  const src = (): FieldSources => sources(two ? [first, other] : [first]);
  const size = (): number => Math.hypot(...E(src(), at));
  const at2cm = Math.hypot(...E(sources([first]), [-1, 0]));
  const ratio = (): number => size() / at2cm;
  return {
    width: 14,
    note: 'Both charges are +1 nC. The rings are 1 cm apart. Arrow lengths are compared with the field at 2 cm; very long ones are cut off.',
    tasks: [
      { id: 'quarter', text: 'Start 2 cm from the charge. Move until the field is only **a quarter** as strong.', met: () => !two && ratio() > 0.24 && ratio() < 0.26 },
      { id: 'four', text: 'Now find where it is **four times** as strong as at 2 cm.', met: () => !two && ratio() > 3.6 && ratio() < 4.4 },
      // within 5 % of the field at 2 cm: about 0.08 cm around the exact spot
      { id: 'zero', text: 'Add the second charge and find the spot where the two fields **cancel**.', met: () => two && ratio() < 0.05 },
    ],
    handles: [{ id: 'probe', label: 'Probe', color: '#ffffff', get: () => at, set: (p) => (at = inBox(p, 6.6, 3.6)) }],
    buttons: [{ id: 'second', label: () => (two ? 'Remove the second charge' : 'Add a second charge'), run: () => (two = !two) }],
    readout: () => [
      ['Distance to the left charge', `${fmt(Math.hypot(at[0] + 3, at[1]), 3)} cm`],
      ['Field', fmtSI(toSI.efield(size()), 'V/m')],
      ['Compared with 2 cm', `${fmt(ratio(), 3)} times`],
    ],
    draw(p) {
      for (let r = 1; r <= 10; r++) p.circle([-3, 0], r, r === 2 ? DEMO.axis : DEMO.faint, r === 2 ? 1.5 : 1);
      const arrow = (s: FieldSources, color: string, width: number): void => {
        const e = E(s, at);
        const len = Math.hypot(e[0], e[1]);
        const l = Math.min(4, 1.2 * (len / at2cm));
        if (l > 0.02) p.arrow(at, [at[0] + (e[0] / len) * l, at[1] + (e[1] / len) * l], color, width);
      };
      if (two) {
        arrow(sources([first]), '#8a7440', 2);
        arrow(sources([other]), '#8a7440', 2);
      }
      arrow(src(), '#ffc773', 4);
      p.charge([-3, 0], 1, '+1 nC');
      if (two) p.charge([3, 0], 1, '+1 nC');
      p.dot(at, 5, '#fff');
    },
  };
}

export function magnetismDemo(): Demo {
  const amps = 5;
  let sense = 1;
  let at: P2 = [1.5, 2];
  const src = (): FieldSources => sources([], { wires: [{ point: [0, 0, 0], dir: [0, 0, 1], current: sense * fromSI.current(amps), radius: 0.1 }] });
  const B = (): Vec3 => magneticField(src(), k, [at[0], at[1], 0]);
  const pointsDown = (): boolean => offBy(B(), [0, -1]) < BY_HAND;
  return {
    width: 12,
    note: 'You look along the wire: a dot means the current of 5 A comes towards you, a cross means it goes away. The Earth\'s own field is left out.',
    tasks: [
      { id: 'down', text: 'The current comes **towards you**. Hold the compass where its red end points **straight down**.', met: () => sense > 0 && pointsDown() },
      { id: 'right', text: 'Make it point straight down on the **right** side of the wire.', met: () => at[0] > 0 && pointsDown() },
    ],
    handles: [{
      id: 'compass', label: 'Compass', color: '#ffffff', reach: 0.68, get: () => at,
      set: (p) => {
        const q = inBox(p, 5.4, 2.8);
        const r = Math.hypot(q[0], q[1]);
        if (r > 0) at = r < 0.7 ? [(q[0] / r) * 0.7, (q[1] / r) * 0.7] : q; // the compass does not fit inside the wire
      },
    }],
    buttons: [{ id: 'reverse', label: () => 'Reverse the current', run: () => (sense = -sense) }],
    readout: () => [
      ['Current', sense > 0 ? '5 A towards you' : '5 A away from you'],
      ['Distance', `${fmt(Math.hypot(at[0], at[1]), 3)} cm`],
      ['Field here', fmtSI(toSI.bfield(Math.hypot(...B())), 'T')],
    ],
    draw(p) {
      for (const r of [1, 1.5, 2.25, 3.4, 5.1]) {
        p.circle([0, 0], r, DEMO.line, 1.2, { dash: [7, 6] });
        const a = Math.PI / 4;
        const tip: P2 = [r * Math.cos(a), r * Math.sin(a)];
        p.arrow([tip[0] + 0.5 * sense * Math.sin(a), tip[1] - 0.5 * sense * Math.cos(a)], tip, DEMO.line, 3);
      }
      p.circle([0, 0], 0.32, '#d8c9a8', 2, { fill: '#3a3428' });
      if (sense > 0) p.dot([0, 0], 5, '#fff');
      else for (const s of [1, -1]) p.line([[-0.17, -0.17 * s], [0.17, 0.17 * s]], '#fff', 2.5);
      const b = B();
      const n = Math.hypot(b[0], b[1]);
      const u: P2 = [(b[0] / n) * 0.52, (b[1] / n) * 0.52];
      p.circle(at, 0.62, '#8c96a3', 1.5, { fill: '#0c1118' });
      p.line([at, [at[0] - u[0], at[1] - u[1]]], '#e6ebf0', 5);
      p.arrow(at, [at[0] + u[0], at[1] + u[1]], '#ff6b5e', 5);
    },
  };
}

export function motionDemo(): Demo {
  const el = PARTICLES.electron;
  const START = { field: 1, speed: 3 };
  let field = START.field; // mT
  let speed = START.speed; // 10⁶ m/s, of the slow electron
  /** The laps shown take the real time 1 : 60 000 000 slower. */
  const NS_PER_S = 1e9 / 6e7;
  let phase = 0;
  const b = (): number => fromSI.bfield(field * 1e-3);
  /** Angular speed |q|·B/m; the relativistic factor is below 1.0003 for these speeds and left out. */
  const omega = (): number => (Math.abs(el.q) * b()) / el.m;
  const radius = (factor: number): number => (factor * speed * 1e6) / 299_792_458 / omega();
  const lapNs = (): number => toSI.time((2 * Math.PI) / omega()) * 1e9;
  const BOTTOM = -4;
  return {
    width: 16,
    note: 'Two electrons in a uniform magnetic field that points towards you, drawn at true scale and 60 million times slower. The outer one is twice as fast.',
    tasks: [
      { id: 'half', text: 'Make both circles **half as big**, without touching the speed.', met: () => speed === START.speed && Math.abs(field / START.field - 2) < 0.06 },
      { id: 'lap', text: 'Make one lap take about **12 ns**. Which slider does it?', met: () => Math.abs(lapNs() - 12) < 0.5 },
    ],
    params: [
      { id: 'field', label: 'Magnetic field', symbol: 'B', unit: 'mT', min: 1, max: 4, step: 0.05, digits: 3, get: () => field, set: (v) => (field = v) },
      { id: 'speed', label: 'Speed (slow one)', symbol: 'v', unit: '10⁶ m/s', min: 1, max: 3.5, step: 0.1, digits: 2, get: () => speed, set: (v) => (speed = v) },
    ],
    readout: () => [
      ['Slow one', `radius ${fmt(radius(1), 3)} cm, lap ${fmt(lapNs(), 3)} ns`],
      ['Fast one', `radius ${fmt(radius(2), 3)} cm, lap ${fmt(lapNs(), 3)} ns`],
    ],
    tick(dt) {
      phase = (phase + (2 * Math.PI * dt * NS_PER_S) / lapNs()) % (2 * Math.PI);
    },
    draw(p) {
      const [hx, hy] = p.half;
      for (let x = -7; x <= hx; x += 2) for (let y = -4; y <= hy; y += 2) if (x > -4 || y < 3) p.dot([x, y], 1.5, '#5a3440'); // not under the legend
      for (const [f, color] of [[1, DEMO.negative], [2, '#e6f7ff']] as const) {
        const r = radius(f);
        const c: P2 = [0, BOTTOM + r];
        p.circle(c, r, f === 1 ? '#2f6f86' : '#4b7383', 1.5);
        const at: P2 = [r * Math.sin(phase), c[1] - r * Math.cos(phase)];
        // equal pushes to the side, always towards the middle of the circle
        p.arrow(at, [at[0] + (c[0] - at[0]) * Math.min(1, 1.1 / r), at[1] + (c[1] - at[1]) * Math.min(1, 1.1 / r)], '#73e5ff', 2.5);
        p.arrow(at, [at[0] + 0.55 * f * Math.cos(phase), at[1] + 0.55 * f * Math.sin(phase)], '#ffffff', 2.5);
        p.dot(at, 7, color);
      }
      p.arrow([-7.4, 3.9], [-6.7, 3.9], '#ffffff', 2.5);
      p.text('velocity', [-6.5, 3.9], DEMO.dim, { align: 'left' });
      p.arrow([-7.4, 3.3], [-6.7, 3.3], '#73e5ff', 2.5);
      p.text('push', [-6.5, 3.3], DEMO.dim, { align: 'left' });
    },
  };
}

export function fluxDemo(): Demo {
  const src = sources([ball(-3, 0.5, 2), ball(0.3, -0.8, -3), ball(3, 1, 1)]);
  const lines = planeLines(src, 8, 9);
  let at: P2 = [-1.5, -2.2];
  let radius = 1.2;
  let flux = 0;
  let error = 0;
  const surface = (): ClosedSurface => ({ center: [at[0], at[1], 0], radius, axes: [1, 1, 1], bumps: [] });
  const measure = (): void => {
    const f = electricFlux(surface(), src, k, 1e-4);
    flux = f.flux;
    error = f.errorEstimate;
  };
  measure();
  /** In these units ε₀ = 1, so the flux is the enclosed charge in nC. 0.05 nC is far above its error of 10⁻⁴. */
  const shows = (q: number): boolean => Math.abs(flux - q) < 0.05 + error;
  const inside = (): number => src.charges.filter((c) => Math.hypot(c.pos[0] - at[0], c.pos[1] - at[1]) < radius - RADIUS).length;
  return {
    width: 14,
    note: 'The circle is a closed ball seen from above. Its flux is measured by adding up the field over the whole ball, without looking at the charges.',
    tasks: [
      { id: 'minus3', text: 'Place the ball so that the flux shows **−3 nC**.', met: () => shows(-3) && inside() > 0 },
      { id: 'none', text: 'Find a flux of **zero** although there are charges inside.', met: () => shows(0) && inside() > 0 },
    ],
    handles: [{ id: 'bag', label: 'Middle of the ball', color: '#ffffff', get: () => at, set: (p) => { at = inBox(p, 6.5, 3.6); measure(); } }],
    params: [{ id: 'radius', label: 'Radius of the ball', symbol: 'R', unit: 'cm', min: 0.6, max: 4, step: 0.05, digits: 3, get: () => radius, set: (v) => { radius = v; measure(); } }],
    readout: () => [
      ['Flux through the ball', fmtSI(Math.abs(flux) < 5e-4 ? 0 : toSI.efield(flux) * 1e-4, 'V·m')],
      ['As a charge (times ε₀)', `${fmt(Math.abs(flux) < 5e-4 ? 0 : flux, 3)} nC`],
      ['Charge inside', enclosedCharge(surface(), src).cut ? 'a charge is on the edge' : `${fmt(enclosedCharge(surface(), src).charge, 3)} nC`],
    ],
    draw(p) {
      for (const l of lines) p.line(l, DEMO.line, 1.2);
      // the rim: orange where the field comes out, blue where it goes in
      const n = 120;
      for (let i = 0; i < n; i++) {
        const [a, c] = [(i / n) * 2 * Math.PI, ((i + 1.15) / n) * 2 * Math.PI];
        const at0: P2 = [at[0] + radius * Math.cos(a), at[1] + radius * Math.sin(a)];
        const e = E(src, at0);
        p.line([at0, [at[0] + radius * Math.cos(c), at[1] + radius * Math.sin(c)]], e[0] * Math.cos(a) + e[1] * Math.sin(a) > 0 ? '#ffb057' : '#4cc3ea', 4);
      }
      p.circle(at, radius, 'transparent', 1, { fill: 'rgba(200, 220, 240, 0.07)' });
      for (const c of src.charges) p.charge([c.pos[0], c.pos[1]], c.q, `${c.q > 0 ? '+' : '−'}${Math.abs(c.q)} nC`);
    },
  };
}
