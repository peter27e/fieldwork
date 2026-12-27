import { fmt } from '../../../physics/core/format';
import { norm, scale, type Vec3 } from '../../../physics/core/vec3';
import { openMass2 } from '../../../physics/strings/spectrum';
import { centre, closedStrand, lengthOf, position, velocity, type Strand } from '../../../physics/strings/strand';
import { levelsOf, running, type Vibration } from '../../../physics/strings/swing';
import { Wave } from '../../../physics/strings/wave';
import { DEMO, type Painter } from '../../../ui/demoKit';
import type { Demo, P2 } from '../../../ui/learnTypes';
import { CUSP_COLOR, HIDDEN_COLORS, LEFT_COLOR, MASSLESS_COLOR, PUSH_COLOR, RIGHT_COLOR, STATE_COLOR, WINDING_COLOR } from '../colors';

/** Demos of the Strings pages. All are flat pictures; the moving string is calculated by `src/physics/strings`, as in the scene. */

const STRING_COLOR = '#ffb36b';
const BAND_COLOR = '#8fe3ff';
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const at = (o: P2, x: number, y: number, k = 1): P2 => [o[0] + k * x, o[1] + k * y];

// ---------------------------------------------------------------- 1. nothing but tension

/** N, for the string; N per metre, for the band; m, the band at rest. */
const [TENSION, STIFF, REST] = [2, 2, 1];
const LONGEST = 5;

export function tensionDemo(): Demo {
  const K = 1.5; // demo units per metre
  const LEFT = -3.6;
  const [UP, DOWN] = [1.2, -0.75];
  let length = 1.4;
  const band = (): [force: number, energy: number] => [STIFF * (length - REST), (STIFF * (length - REST) ** 2) / 2];
  const energy = (): number => TENSION * length;
  return {
    width: 10,
    note: 'Two things pulled long by the same distance. The string is held at both ends and at rest; a free one could not stay like this. Coils and thickness only show what is stretched.',
    tasks: [
      { id: 'pull', text: 'Pull until both **pull back equally hard**.', met: () => Math.abs(band()[0] - TENSION) < 0.08 },
      { id: 'energy', text: 'Pull until both **hold the same energy**.', met: () => Math.abs(band()[1] - energy()) < 0.15 },
    ],
    handles: [{ id: 'end', label: 'The free ends', color: DEMO.text, get: () => [LEFT + K * length, 0.22], set: (p) => { length = clamp((p[0] - LEFT) / K, REST, LONGEST); } }],
    readout: () => [
      ['length', `${fmt(length, 3)} m`],
      ['string', `pulls with ${fmt(TENSION, 3)} N, holds ${fmt(energy(), 3)} J`],
      ['rubber band', `pulls with ${fmt(band()[0], 3)} N, holds ${fmt(band()[1], 3)} J`],
    ],
    draw(p) {
      const end = LEFT + K * length;
      p.line([[LEFT, 2.1], [LEFT, -1.6]], DEMO.axis, 3);
      p.line([[end, 1.6], [end, -1.2]], DEMO.axis, 1.5, { dash: [4, 4] });
      p.line([[LEFT, UP], [end, UP]], STRING_COLOR, 4);
      // the same stuff over a longer way: the band gets thinner and its coils wider apart
      const coils = 14;
      const wave = Array.from({ length: 8 * coils + 1 }, (_, i): P2 => [LEFT + (K * length * i) / (8 * coils), DOWN + 0.17 * Math.sin((i * Math.PI) / 4)]);
      p.line(wave, BAND_COLOR, 4 / Math.sqrt(length));
      p.arrow([end, UP], [end - 0.45 * TENSION, UP], STRING_COLOR, 3);
      if (band()[0] > 0.02) p.arrow([end, DOWN], [end - 0.45 * band()[0], DOWN], BAND_COLOR, 3);
      p.text('string', [LEFT, UP], STRING_COLOR, { dx: 32, dy: -20, rim: true });
      p.text('rubber band', [LEFT, DOWN], BAND_COLOR, { dx: 50, dy: -28, rim: true });
      // what each holds, as an area
      const bar = (y: number, joule: number, color: string): void => p.line([[LEFT, y], [LEFT + 0.5 * joule, y]], color, 7);
      bar(-1.85, energy(), STRING_COLOR);
      bar(-2.2, band()[1], BAND_COLOR);
      p.text('energy', [LEFT, -2.02], DEMO.dim, { dx: -34, size: 12 });
    },
  };
}

// ---------------------------------------------------------------- 2. two waves

export function wavesDemo(): Demo {
  const O: P2 = [-2.1, 0];
  const R = 2.2;
  const angle = { left: 2.3, right: 0.5 };
  const dir = (a: number): P2 => [Math.cos(a), Math.sin(a)];
  const half = (sign: 1 | -1): P2 => {
    const [l, r] = [dir(angle.left), dir(angle.right)];
    return [(l[0] + sign * r[0]) / 2, (l[1] + sign * r[1]) / 2];
  };
  const speed = (): number => Math.hypot(...half(1));
  const handle = (id: 'left' | 'right', label: string, color: string): NonNullable<Demo['handles']>[number] => ({
    id, label, color, get: () => at(O, ...dir(angle[id]), R),
    set: (p) => { if (Math.hypot(p[0] - O[0], p[1] - O[1]) > 0.05) angle[id] = Math.atan2(p[1] - O[1], p[0] - O[0]); },
  });
  return {
    width: 10,
    note: 'One spot of a string in a flat world, in one moment. The rim of the circle is the speed of light; in space it is a ball. Right: the piece of string around the spot. It always holds the same energy.',
    tasks: [
      { id: 'still', text: 'Set the two directions so that the spot **stands still**.', met: () => speed() < 0.03 },
      { id: 'light', text: 'Set them so that it moves **at the speed of light**.', met: () => speed() > 0.999 },
    ],
    handles: [handle('left', 'Direction of the wave running left', LEFT_COLOR), handle('right', 'Direction of the wave running right', RIGHT_COLOR)],
    readout: () => [
      ['speed', `${fmt(speed() < 5e-4 ? 0 : speed(), 3)} c`],
      ['length of the piece', `${fmt(Math.hypot(...half(-1)) < 5e-4 ? 0 : 100 * Math.hypot(...half(-1)), 3)} % of that at rest`],
    ],
    draw(p) {
      p.circle(O, R, DEMO.axis, 1.5);
      const [L, Q, v] = [at(O, ...dir(angle.left), R), at(O, ...dir(angle.right), R), at(O, ...half(1), R)];
      p.line([L, Q], DEMO.dim, 1.5, { dash: [5, 5] });
      p.arrow(O, L, LEFT_COLOR, 2.5);
      p.arrow(O, Q, RIGHT_COLOR, 2.5);
      if (speed() > 0.02) p.arrow(O, v, STRING_COLOR, 4);
      p.dot(v, 5, CUSP_COLOR);
      // beyond the tip, so that it covers neither the arrow nor the line between the two directions
      const u: P2 = speed() > 0.02 ? [half(1)[0] / speed(), half(1)[1] / speed()] : [0, -1];
      p.text('velocity', at(v, ...u, 0.3 + 0.55 * Math.abs(u[0])), STRING_COLOR, { rim: true });
      // the piece of string itself: along X′ = ½(l − r), so it is the shorter the faster it is
      const c: P2 = [2.9, 0];
      const t = half(-1);
      p.line([at(c, ...t, -1.5), at(c, ...t, 1.5)], STRING_COLOR, 5);
      p.dot(c, 5, CUSP_COLOR);
      if (speed() > 0.02) p.arrow(c, at(c, ...half(1), 1.3), DEMO.text, 2.5);
      p.text('the string there', [2.9, -2.35], DEMO.dim, { size: 12 });
    },
  };
}

// ---------------------------------------------------------------- 3. tips

/** Once round a flat circle, or n times (backwards if negative), beginning at the angle a. */
function round(n: number, period: number, a = 0): Wave {
  const dir = (x: number): Vec3 => [Math.cos(x), Math.sin(x), 0];
  const parts = 12 * Math.abs(n);
  return new Wave(Array.from({ length: parts }, (_, i) => ({ from: dir(a + (2 * Math.PI * n * i) / parts), to: dir(a + (2 * Math.PI * n * (i + 1)) / parts), length: period / parts })));
}

export function tipsDemo(): Demo {
  const O: P2 = [-1.7, 0];
  const C: P2 = [3.3, 0];
  const R = 1.35;
  const PERIOD = 14;
  const POINTS = 720;
  let n = -1;
  let time = 0;
  /** With its centre in the middle of the picture. */
  const made = (): Strand => {
    const s = closedStrand(round(1, PERIOD), round(n, PERIOD, Math.PI));
    return { ...s, at: scale(centre(s, 0), -1) };
  };
  let string = made();
  const spots = Array.from({ length: POINTS }, (_, i) => (i * lengthOf(string)) / POINTS);
  let known: { string: Strand; time: number; at: number[] } | null = null;
  /** Places where the two directions agree: the angle between them passes through 0 there. */
  const tips = (): number[] => {
    if (known?.string === string && known.time === time) return known.at;
    const side = (s: number): number => {
      const [l, r] = [string.left.value(s + time), string.right.value(s - time)];
      return Math.atan2(r[0] * l[1] - r[1] * l[0], l[0] * r[0] + l[1] * r[1]);
    };
    const out: number[] = [];
    let before = side(spots[POINTS - 1]!);
    for (const s of spots) {
      const now = side(s);
      // through ±π the angle only changes its sign, that is no tip
      if (now >= 0 !== before >= 0 && Math.abs(now - before) < 1) out.push(s);
      before = now;
    }
    known = { string, time, at: out };
    return out;
  };
  const flat = (o: P2, x: Vec3, k = 1): P2 => at(o, x[0], x[1], k);
  return {
    width: 10,
    note: 'Closed strings in a flat world, slowed down as in the scene. The first wave goes round the circle once. Right: the velocities of all spots; the rim is the speed of light.',
    tasks: [
      { id: 'four', text: 'Make a string with **four tips**. There are two ways.', met: () => tips().length === 4 },
      { id: 'ring', text: 'Make one **without any tip**.', met: () => n === 1 },
    ],
    params: [{
      id: 'round', label: 'Second wave goes round', symbol: 'n', unit: 'times', min: -5, max: 5, step: 1, digits: 1, get: () => n,
      set: (v) => {
        const next = Math.round(v) || (n > 0 ? -1 : 1); // a wave that does not go round would not be balanced
        if (next === n) return;
        n = next;
        string = made();
      },
    }],
    readout: () => {
      const k = tips();
      return [
        ['tips', String(k.length)],
        ['fastest spot', `${fmt(Math.max(...spots.map((s) => norm(velocity(string, time, s)))), 3)} c`],
      ];
    },
    tick: (dt) => { time = (time + 2 * dt) % PERIOD; },
    draw(p: Painter) {
      const loop = (f: (s: number) => P2): P2[] => [...spots, spots[0]!].map(f);
      p.line(loop((s) => flat(O, position(string, time, s))), STRING_COLOR, 3);
      p.circle(C, R, DEMO.axis, 1.5);
      p.line(loop((s) => flat(C, velocity(string, time, s), R)), DEMO.dim, 1.5);
      for (const s of tips()) {
        p.dot(flat(O, position(string, time, s)), 6, CUSP_COLOR);
        p.dot(flat(C, velocity(string, time, s), R), 5, CUSP_COLOR);
      }
      p.text('velocities', [C[0], -R], DEMO.dim, { dy: 18, size: 12 });
    },
  };
}

// ---------------------------------------------------------------- 4. one string, many particles

const TOP_LEVEL = 5;

/** All ways to write a level as a sum of overtones, the largest first in each. */
const sums = (level: number, most = level): number[][] =>
  level === 0 ? [[]] : Array.from({ length: Math.min(level, most) }, (_, i) => i + 1).flatMap((n) => sums(level - n, n).map((rest) => [n, ...rest]));
const named = (quanta: readonly number[]): string => quanta.join(' + ');

export function notesDemo(): Demo {
  const MIDDLE = 0.55;
  const SWING = 0.27; // demo units per √α′
  const [LEFT, LONG] = [-4.55, 3.9];
  const PERIOD = 3; // s, of the lowest overtone
  const RUNGS = Array.from({ length: TOP_LEVEL + 1 }, (_, N) => sums(N));
  const rung = (N: number): number => -2.05 + 0.82 * N;
  let quanta: number[] = []; // the overtone of each, the largest first
  let time = 0;
  const found = new Set([named(quanta)]);
  const vibrations = (): Vibration[] => [...new Set(quanta)].map((n) => ({ side: 'left', n, turn: 0, count: quanta.filter((x) => x === n).length }));
  const level = (): number => levelsOf(vibrations())[0];
  const foundOn = (N: number): number => RUNGS[N]!.filter((way) => found.has(named(way))).length;
  const add = (n: number): void => {
    if (level() + n > TOP_LEVEL) return;
    quanta = [...quanta, n].sort((a, b) => b - a);
    found.add(named(quanta));
  };
  const all = (N: number) => (): boolean => foundOn(N) === RUNGS[N]!.length;
  return {
    width: 10,
    note: 'An open string that can swing in one direction only; with all 24 there are far more particles on every rung. Its shape is an illustration, the ladder is exact. Mass² in units of 1/α′, as in the scene.',
    tasks: [
      { id: 'three', text: 'Rung 3 holds **three** different particles. Find them.', met: all(3) },
      { id: 'four', text: 'Find **all** particles on rung 4.', met: all(4) },
    ],
    buttons: [
      ...[['1st', 1], ['2nd', 2], ['3rd', 3], ['4th', 4], ['5th', 5]].map(([name, n]) => ({ id: `add${n}`, label: () => `+ ${name}`, run: () => add(n as number) })),
      { id: 'silence', label: () => 'Silence', run: () => (quanta = []) },
    ],
    readout: () => {
      const N = level();
      return [
        ['level', String(N)],
        ['mass²', `${openMass2(N)}${N === 0 ? ': a tachyon' : N === 1 ? ': no mass, like light' : ''}`.replace('-', '−')],
        ['particles found here', `${foundOn(N)} of ${RUNGS[N]!.length}`],
      ];
    },
    tick: (dt) => (time += (2 * Math.PI * dt) / PERIOD),
    draw(p) {
      const v = vibrations();
      const shape = Array.from({ length: 121 }, (_, i): P2 => {
        const s = (i * Math.PI) / 120;
        return [LEFT + (LONG * i) / 120, MIDDLE + SWING * (running(v, true, 'left', time + s)[2] + running(v, true, 'right', s - time)[2])];
      });
      p.line([[LEFT, MIDDLE], [LEFT + LONG, MIDDLE]], DEMO.axis, 1, { dash: [3, 6] });
      p.line(shape, STRING_COLOR, 4);
      p.text(quanta.length ? named(quanta) : 'silence', [LEFT + LONG / 2, -1.75], STRING_COLOR, { size: 17 });
      p.text('overtones in it', [LEFT + LONG / 2, -2.2], DEMO.dim, { size: 12 });
      RUNGS.forEach((ways, N) => {
        const y = rung(N);
        const still = openMass2(N) === 0;
        p.line([[0.75, y], [4.5, y]], still ? MASSLESS_COLOR : DEMO.axis, 1.5, still ? { dash: [6, 5] } : {});
        p.text(String(N), [0.4, y], N === level() ? DEMO.text : DEMO.dim);
        if (still) p.text('no mass', [4.5, y], MASSLESS_COLOR, { size: 12, dy: -14, align: 'right' });
        ways.forEach((way, i) => {
          const at: P2 = [1.1 + 0.48 * i, y];
          if (found.has(named(way))) p.dot(at, 5, STRING_COLOR);
          else p.circle(at, 0.07, DEMO.dim, 1.5, { fill: '#0b1016' });
          if (named(way) === named(quanta)) p.circle(at, 0.16, STATE_COLOR, 2);
        });
      });
      p.text('rung', [0.4, rung(TOP_LEVEL)], DEMO.dim, { size: 12, dy: -24 });
    },
  };
}

// ---------------------------------------------------------------- 5. why 26 dimensions

export function dimensionsDemo(): Demo {
  /** What every sum comes down to once the area is taken off. */
  const REST = -1 / 12;
  const [LEFT, WIDE] = [-4.4, 8.8];
  const [GROUND, HIGH] = [0.35, 1.75];
  let m = 1; // overtones far above this one are faded out
  let D = 10;
  const share = (x: number): number => x * Math.exp(-x / m);
  // past 40·m a share is less than 10⁻¹⁴ of the whole
  const total = (): number => { let sum = 0; for (let n = 40 * m; n >= 1; n--) sum += share(n); return sum; };
  const left = (): number => total() - m ** 2;
  const DIMENSIONS = Array.from({ length: 27 }, (_, i) => i + 4);
  const place = (d: number): P2 => [LEFT + 0.5 + ((d - 4) / 26) * (WIDE - 1), -2.05 + 1.25 * openMass2(1, d)];
  return {
    width: 10,
    note: 'Top: what each overtone adds to 1 + 2 + 3 + …, the highest ones faded out. Bars and curve cover almost the same area. Bottom: an open string with one quantum of its lowest overtone, mass² in units of 1/α′.',
    tasks: [
      { id: 'rest', text: String.raw`Let more overtones take part, until what is left is within 1 % of $-\frac1{12}$.`, met: () => Math.abs(left() / REST - 1) < 0.01 },
      { id: 'massless', text: 'Find the number of dimensions in which one vibration has **no mass**.', met: () => openMass2(1, D) === 0 },
    ],
    params: [
      { id: 'overtones', label: 'Overtones up to about', symbol: 'm', unit: '', min: 1, max: 20, step: 1, digits: 1, get: () => m, set: (v) => (m = Math.round(v)) },
      { id: 'dimensions', label: 'Dimensions', symbol: 'D', unit: '', min: 4, max: 30, step: 1, digits: 1, get: () => D, set: (v) => (D = Math.round(v)), hint: 'Of space and time together.' },
    ],
    readout: () => [
      ['sum of all overtones', total().toFixed(4)],
      ['area under the curve', String(m ** 2)],
      ['what is left', left().toFixed(4).replace('-', '−')],
      ['one vibration', `mass² = ${fmt(openMass2(1, D), 3)}`],
    ],
    draw(p) {
      // the axis grows with the number of overtones, so that the curve always looks the same and the bars get finer
      const most = Math.max(7, Math.ceil(6.5 * m));
      const spot = (x: number, y: number): P2 => [LEFT + (WIDE * x) / (most + 0.5), GROUND + (HIGH * Math.E * y) / m];
      for (let n = 1; n <= most; n++) p.line([spot(n - 0.5, 0), spot(n - 0.5, share(n)), spot(n + 0.5, share(n)), spot(n + 0.5, 0)], '#7a5a3a', m > 6 ? 0.5 : 1, { fill: 'rgba(255, 179, 107, 0.4)' });
      p.line(Array.from({ length: 161 }, (_, i) => spot(((most + 0.5) * i) / 160, share(((most + 0.5) * i) / 160))), BAND_COLOR, 2);
      p.line([[LEFT, GROUND], [LEFT + WIDE, GROUND]], DEMO.axis, 1.5);
      p.text('bars: the sum', [LEFT + WIDE, GROUND + 1.6], STRING_COLOR, { size: 12, align: 'right' });
      p.text('curve: the area taken off', [LEFT + WIDE, GROUND + 1.25], BAND_COLOR, { size: 12, align: 'right' });
      p.text('overtone', [LEFT + WIDE, GROUND], DEMO.dim, { size: 12, dy: 13, align: 'right' });

      const zero = place(26)[1];
      p.line([[LEFT, zero], [LEFT + WIDE, zero]], MASSLESS_COLOR, 1.5, { dash: [6, 5] });
      p.text('no mass', [LEFT, zero], MASSLESS_COLOR, { size: 12, dy: 13, align: 'left' });
      p.line([place(4), place(30)], DEMO.axis, 1.5);
      for (const d of DIMENSIONS) p.dot(place(d), 3, DEMO.dim);
      p.dot(place(D), 7, STATE_COLOR);
      p.text(`${D} dimensions`, place(D), DEMO.text, { dy: -18, rim: true });
    },
  };
}

// ---------------------------------------------------------------- 6. rolled up

export function rolledDemo(): Demo {
  const C: P2 = [-2.2, 0];
  const K = 0.45; // demo units per √α′
  const [FROM, PER, MOST] = [1.05, 0.42, 8.5]; // the bars: where they begin, units per energy, where they are cut off
  /** What the goals ask for. As the cost of wave and turns only a wide circle can have them, the other way round only a narrow one. */
  const [SMALL, LARGE] = [0.5, 4];
  let R = 1.5;
  let n = 1;
  let w = 1;
  let time = 0;
  const wave = (): number => n / R;
  const turns = (): number => w * R;
  const like = (x: number, y: number): boolean => Math.abs(x - y) < 0.03 * y;
  return {
    width: 10,
    note: 'One direction of space, rolled up to a circle; everything in lengths and energies of a string. The circle is to scale. Turns lie on each other and are drawn apart, so that one can count them. Vibrations come on top.',
    tasks: [
      { id: 'wide', text: 'On a circle with $R>1$: let the wave cost **½** and the turns cost **4**.', met: () => like(wave(), SMALL) && like(turns(), LARGE) },
      { id: 'narrow', text: 'On a circle with $R<1$: the same two costs, **the other way round**.', met: () => like(wave(), LARGE) && like(turns(), SMALL) },
    ],
    params: [
      { id: 'radius', label: 'Radius', symbol: 'R', unit: '√α′', min: 0.2, max: 5, scale: 'log', get: () => R, set: (v) => (R = v) },
      { id: 'waves', label: 'Waves round it', symbol: 'n', unit: '', min: 0, max: 4, step: 1, digits: 1, get: () => n, set: (v) => (n = Math.round(v)) },
      { id: 'turns', label: 'Turns of the string', symbol: 'w', unit: '', min: 0, max: 4, step: 1, digits: 1, get: () => w, set: (v) => (w = Math.round(v)) },
    ],
    readout: () => [
      ['waves round it', `cost ${fmt(wave(), 3)}`],
      ['turns round it', `cost ${fmt(turns(), 3)}`],
      ['partner', `a circle of ${fmt(1 / R, 3)}, with n and w changed over`],
    ],
    tick: (dt) => (time += dt),
    draw(p) {
      const r = K * R;
      p.circle(C, r, DEMO.dim, 2);
      const round = (radius: (a: number) => number, times: number): P2[] =>
        Array.from({ length: 180 * times + 1 }, (_, i) => { const a = (i * Math.PI) / 90; return at(C, Math.cos(a), Math.sin(a), radius(a)); });
      if (n > 0) p.line(round((a) => r + Math.min(0.1, 0.35 * r) * Math.cos(n * a - 2.5 * time), 1), PUSH_COLOR, 2);
      // one closed line that comes back to its beginning after w turns
      if (w > 0) p.line(round((a) => r + 0.17 + 0.045 * (w - 1) * (1 - Math.cos(a / w)), w), WINDING_COLOR, 2.5);
      p.text(`R = ${fmt(R, 3)}`, [C[0], -2.62], DEMO.dim, { size: 12, rim: true });

      const bar = (y: number, cost: number, color: string, name: string): void => {
        const cut = cost > MOST;
        const end = FROM + PER * Math.min(cost, MOST);
        if (cut) p.arrow([FROM, y], [end, y], color, 9);
        else if (cost > 0) p.line([[FROM, y], [end, y]], color, 14);
        p.text(name, [FROM - 0.15, y], color, { align: 'right' });
      };
      for (const [cost, name] of [[SMALL, '½'], [LARGE, '4']] as const) {
        const x = FROM + PER * cost;
        p.line([[x, 1.55], [x, -0.75]], DEMO.dim, 1.5, { dash: [4, 4] });
        p.text(name, [x, -1], DEMO.text);
      }
      bar(0.9, wave(), PUSH_COLOR, 'n/R');
      bar(-0.35, turns(), WINDING_COLOR, 'w·R');
      p.text('what it costs', [FROM, -1.55], DEMO.dim, { size: 12, align: 'left' });
    },
  };
}

// ---------------------------------------------------------------- 7. shadows

export function shapeDemo(): Demo {
  const HALF = 1.3; // half an edge
  /** Where the fourth direction comes into the picture, so that it covers no other edge. */
  const S: P2 = [Math.cos((50 * Math.PI) / 180), Math.sin((50 * Math.PI) / 180)];
  let four = false;
  const angle = { turn: 30, tilt: 20, fourth: 35 };
  /** The shadow of one edge in each direction: the cube is turned, tilted, and at last turned out of the fourth direction. */
  const edges = (): P2[] => {
    const [a, b, c] = [angle.turn, angle.tilt, four ? angle.fourth : 0].map((x) => (x * Math.PI) / 180) as [number, number, number];
    const cube: P2[] = [[Math.cos(a), Math.sin(a) * Math.sin(b)], [0, Math.cos(b)], [Math.sin(a), -Math.cos(a) * Math.sin(b)]];
    const seen = cube.map((e) => at(e, ...S, (Math.cos(c) - 1) * (e[0] * S[0] + e[1] * S[1])));
    return four ? [...seen, [Math.sin(c) * S[0], Math.sin(c) * S[1]]] : seen;
  };
  /** Their squares add up to 2: if one of three is seen as a point, the other two are seen in full, at a right angle. */
  const long = (): number[] => edges().map((e) => Math.hypot(...e));
  const near = (x: number, y: number): boolean => Math.abs(x - y) < 0.01;
  const slider = (id: keyof typeof angle, label: string, symbol: string, max: number, hint: string): NonNullable<Demo['params']>[number] => ({
    id, label, symbol, unit: '°', min: 0, max, step: 1, digits: 2, get: () => angle[id], hint,
    set: (v) => {
      angle[id] = v;
      if (id === 'fourth') four = true;
    },
  });
  return {
    width: 10,
    note: 'The shadow of a wire cube, in light that falls straight onto the screen. All its edges are equally long. Orange and blue: out in the fourth direction, one way and the other, as in the scene.',
    tasks: [
      { id: 'square', text: 'Turn the cube until its shadow is a **square**.', met: () => !four && near(Math.min(...long()), 0) },
      { id: 'hexagon', text: 'Turn it until the shadow is a **regular hexagon**.', met: () => !four && long().every((e) => near(e, Math.sqrt(2 / 3))) },
      { id: 'fourth', text: 'Give it a **fourth dimension**, and turn it until it looks like an ordinary cube.', met: () => four && Math.sin((angle.fourth * Math.PI) / 180) < 0.01 },
    ],
    params: [
      slider('turn', 'Turn', 'a', 90, 'Round the upright axis.'),
      slider('tilt', 'Tilt', 'b', 90, 'Towards you.'),
      slider('fourth', 'Out of the fourth direction', 'c', 60, 'Only a cube with four dimensions can do this.'),
    ],
    buttons: [{ id: 'more', label: () => (four ? 'Back to three dimensions' : 'Give it a fourth dimension'), run: () => (four = !four) }],
    readout: () => [
      ['corners', String(four ? 16 : 8)],
      ['edges in the shadow', long().map((e) => `${Math.round(100 * e)} %`).join(', ')],
    ],
    draw(p) {
      const e = edges();
      const signs = Array.from({ length: 2 ** e.length }, (_, i) => e.map((_, k) => ((i >> k) & 1 ? 1 : -1)));
      const corner = (s: readonly number[]): P2 => [HALF * s.reduce((sum, x, k) => sum + x * e[k]![0], 0), HALF * s.reduce((sum, x, k) => sum + x * e[k]![1], 0)];
      const side = (s: readonly number[]): string => (four ? HIDDEN_COLORS[s[3]! > 0 ? 0 : 1] : DEMO.text);
      // the edges that lead through the fourth direction first, so that the two cubes lie on top of them
      for (let k = e.length - 1; k >= 0; k--) {
        for (const s of signs) {
          if (s[k]! > 0) continue;
          const other = s.map((x, i) => (i === k ? 1 : x));
          p.line([corner(s), corner(other)], k === 3 ? DEMO.dim : side(s), k === 3 ? 1.5 : 2.5);
        }
      }
      for (const s of signs) p.dot(corner(s), 5, side(s));
    },
  };
}
