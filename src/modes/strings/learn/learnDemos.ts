import { fmt } from '../../../physics/core/format';
import { norm, scale, type Vec3 } from '../../../physics/core/vec3';
import { centre, closedStrand, lengthOf, position, velocity, type Strand } from '../../../physics/strings/strand';
import { Wave } from '../../../physics/strings/wave';
import { DEMO, type Painter } from '../../../ui/demoKit';
import type { Demo, P2 } from '../../../ui/learnTypes';
import { CUSP_COLOR, LEFT_COLOR, RIGHT_COLOR } from '../colors';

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
