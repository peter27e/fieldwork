import { blackbodyColor, blackbodyXYZ } from '../../../physics/core/blackbody';
import { fmt } from '../../../physics/core/format';
import type { Vec3 } from '../../../physics/core/vec3';
import { advanceBody, advanceLight, launch, shootLight } from '../../../physics/relativity/fall';
import { aberrate, boost, doppler, gammaOf, interval, simultaneousFrame, type SpacetimeEvent } from '../../../physics/relativity/lorentz';
import { CRITICAL_IMPACT, closestApproach, deflection, periapsisAdvance, rainSpeed, staticRate } from '../../../physics/relativity/schwarzschild';
import { einsteinAngle, shiftAt, type Mass } from '../../../physics/relativity/weakField';
import { DEMO, type Painter } from '../../../ui/demoKit';
import type { Demo, P2 } from '../../../ui/learnTypes';
import { BODY_COLOR, CLOCK_COLOR, FLASH_COLORS, HOME_COLOR, HORIZON_COLOR, ISCO_COLOR, LIGHT_COLOR, PHOTON_COLOR, PILOT_COLOR, RULE_COLOR } from '../colors';

/**
 * Demos of the Relativity pages. All are flat: one plane of space, or one direction of space and time. Special relativity and the
 * black hole use c = 1 (and G = M = 1), so speeds are parts of the speed of light and lengths are multiples of GM/c².
 */

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const degrees = (rad: number): number => (rad * 180) / Math.PI;
/** Without "−0". */
const num = (x: number, digits = 3): string => fmt(Math.abs(x) < 5e-9 ? 0 : x, digits);

// ---------------------------------------------------------------- 1. light clock

export function lightClockDemo(): Demo {
  const H = 1.7; // distance of the mirrors, demo units; time is the way light goes, in the same units
  const LOW = -0.55;
  const REST = -4;
  const START = -2.4;
  const END = 4.75;
  const PER_SECOND = 1.6;
  let beta = 0.6;
  let s = 0;
  let running = true;
  const gamma = (): number => gammaOf([beta, 0, 0]);
  const end = (): number => Math.min(beta > 0 ? (END - START) / beta : Infinity, 8 * H);
  /** Height of the light above the lower mirror after it has gone `u` up and down. */
  const height = (u: number): number => {
    const k = u % (2 * H);
    return k <= H ? k : 2 * H - k;
  };
  const ticks = (u: number): number => Math.floor(u / (2 * H) + 1e-9);
  const mirrors = (p: Painter, x: number, color: string): void => {
    for (const y of [LOW, LOW + H]) p.line([[x - 0.35, y], [x + 0.35, y]], color, 4);
    p.line([[x - 0.35, LOW], [x - 0.35, LOW + H]], color, 0.5, { dash: [2, 6] });
  };
  return {
    width: 10,
    note: 'Flat picture. Two mirrors with a flash of light running between them: each return is one tick. Both clocks are watched by you, at rest. The speed of light is the same for both.',
    tasks: [
      { id: 'half', text: 'Find the speed at which the moving clock runs **half as fast** as the one at rest.', met: () => Math.abs(gamma() - 2) < 0.05 },
      { id: 'tick', text: 'At half the speed of light or more, watch the moving clock finish **one tick**.', met: () => beta >= 0.5 && ticks(s / gamma()) >= 1 },
    ],
    params: [{ id: 'beta', label: 'Speed', symbol: String.raw`\beta`, unit: 'c', min: 0, max: 0.9, step: 0.01, digits: 2, get: () => beta, set: (v) => { beta = Math.round(v * 100) / 100; s = 0; running = true; } }],
    buttons: [
      { id: 'play', label: () => (running ? 'Pause' : 'Play'), run: () => (running = !running) },
      { id: 'again', label: () => 'Start again', run: () => { s = 0; running = true; } },
    ],
    readout: () => [
      ['γ', num(gamma())],
      ['ticks at rest', String(ticks(s))],
      ['ticks of the moving clock', String(ticks(s / gamma()))],
    ],
    tick(dt) {
      if (!running) return;
      s += dt * PER_SECOND;
      // after the last picture has stood for a moment, from the start again
      if (s > end() + 2) s = 0;
    },
    draw(p) {
      const g = gamma();
      const now = Math.min(s, end());
      mirrors(p, REST, HOME_COLOR);
      p.line([[REST, LOW], [REST, LOW + H]], LIGHT_COLOR, 1, { dash: [3, 5] });
      p.dot([REST, LOW + height(now)], 6, LIGHT_COLOR);
      p.text('at rest', [REST, LOW + H], HOME_COLOR, { dy: -22 });

      // the way of the light of the moving clock: up and down by H while the clock goes βγH to the side
      const at = (u: number): P2 => [START + beta * u, LOW + height(u / g)];
      const corners = (to: number): P2[] => {
        const out: P2[] = [];
        for (let u = 0; u < to; u += g * H) out.push(at(u));
        out.push(at(to));
        return out;
      };
      p.line(corners(end()), DEMO.axis, 1, { dash: [3, 5] });
      p.line(corners(now), LIGHT_COLOR, 2);
      const x = START + beta * now;
      mirrors(p, x, PILOT_COLOR);
      p.dot([x, LOW + height(now / g)], 6, LIGHT_COLOR);
      p.text('moving', [x, LOW + H], PILOT_COLOR, { dy: -22, rim: true });
      // the arrow of its speed; near the right edge there is no room for it
      if (x < 3.4) p.arrow([x + 0.45, LOW + H / 2], [x + 0.45 + beta * 1.2, LOW + H / 2], PILOT_COLOR, 3);

      // the right triangle of the first half tick, below the clock
      const w = beta * g * H;
      const base = -2.2;
      const rise = 1.1;
      if (w > 0.8) {
        const top: P2 = [START + w, base + rise];
        p.line([[START, base], [START + w, base], top], RULE_COLOR, 1.5);
        p.line([[START, base], top], LIGHT_COLOR, 2);
        p.text('v·t: the way of the clock', [START + w / 2, base], RULE_COLOR, { dy: 13, size: 11 });
        p.text('H', [START + w, base + rise / 2], RULE_COLOR, { dx: 10, size: 12 });
        p.text('c·t: the way of the light', [START + w, base + rise / 2], LIGHT_COLOR, { dx: 26, size: 11, align: 'left' });
      }
    },
  };
}

// ---------------------------------------------------------------- 2. the twins

export function twinsDemo(): Demo {
  const T = 10; // years until they meet again
  const U = 0.49; // demo units per year and per light year
  const CX = -0.6;
  let turn = { t: 5, x: 2 };
  const P = (t: number, x: number): P2 => [CX + U * x, -2.45 + U * t];
  const own = (a: SpacetimeEvent, b: SpacetimeEvent): number => Math.sqrt(Math.max(0, -interval(a, b)));
  const START: SpacetimeEvent = [0, 0, 0, 0];
  const END: SpacetimeEvent = [T, 0, 0, 0];
  const mid = (): SpacetimeEvent => [turn.t, turn.x, 0, 0];
  const legs = (): [number, number] => [own(START, mid()), own(mid(), END)];
  const age = (): number => legs()[0] + legs()[1];
  const speeds = (): [number, number] => [turn.x / turn.t, -turn.x / (T - turn.t)];
  return {
    width: 10,
    note: 'One direction of space across, time upwards. Light goes at 45°. Each dot on a line is one year on the clock of whoever travels along it. The traveller changes speed in an instant at the turning point.',
    tasks: [
      { id: 'eight', text: 'Turn around so that the traveller is **8 years** older at the reunion, not 10.', met: () => Math.abs(age() - 8) < 0.08 },
      { id: 'young', text: 'Make the traveller **at most 5 years** older.', met: () => age() <= 5 },
    ],
    handles: [
      {
        id: 'turn',
        label: 'Turning point of the traveller',
        color: PILOT_COLOR,
        get: () => P(turn.t, turn.x),
        set: (q) => {
          const t = clamp(Math.round(((q[1] + 2.45) / U) * 10) / 10, 0.5, T - 0.5);
          const most = 0.98 * Math.min(t, T - t);
          turn = { t, x: clamp(Math.round(((q[0] - CX) / U) * 10) / 10, -most, most) + 0 };
        },
      },
    ],
    readout: () => [
      ['home twin, older by', `${T} years`],
      ['traveller, way out', `${num(legs()[0])} years`],
      ['traveller, way back', `${num(legs()[1])} years`],
      ['traveller, in all', `${num(age())} years`],
      ['speed out, speed back', `${num(Math.abs(speeds()[0]), 2)} c, ${num(Math.abs(speeds()[1]), 2)} c`],
    ],
    draw(p) {
      // where a traveller from here to there can turn around: between the light lines
      p.line([P(0, 0), P(T / 2, T / 2), P(T, 0), P(T / 2, -T / 2)], LIGHT_COLOR, 1, { close: true, dash: [4, 6] });
      p.text('light', P(T * 0.75, T * 0.25), LIGHT_COLOR, { dx: 26, dy: -6, size: 11 });
      p.line([P(0, 0), P(T, 0)], HOME_COLOR, 2.5);
      for (let k = 1; k < T; k++) p.dot(P(k, 0), 3.5, HOME_COLOR);
      p.line([P(0, 0), P(turn.t, turn.x), P(T, 0)], PILOT_COLOR, 2.5);
      const [a, b] = legs();
      for (let k = 1; k <= a + b + 1e-9; k++) {
        const [f, t0, x0, t1, x1] = k <= a ? [k / a, 0, 0, turn.t, turn.x] : [(k - a) / b, turn.t, turn.x, T, 0];
        p.dot(P(t0 + f * (t1 - t0), x0 + f * (x1 - x0)), 3.5, PILOT_COLOR);
      }
      p.dot(P(0, 0), 5, DEMO.text);
      p.dot(P(T, 0), 5, DEMO.text);
      p.text('they part', P(0, 0), DEMO.dim, { dx: 14, align: 'left', size: 11 });
      p.text('they meet again', P(T, 0), DEMO.dim, { dx: 14, align: 'left', size: 11 });
      p.arrow([-4.6, -2.45], [-4.6, -1.45], RULE_COLOR, 2);
      p.arrow([-4.6, -2.45], [-3.6, -2.45], RULE_COLOR, 2);
      p.text('time', [-4.6, -1.45], RULE_COLOR, { dy: -10, size: 11 });
      p.text('space', [-3.6, -2.45], RULE_COLOR, { dx: 24, size: 11 });
    },
  };
}

// ---------------------------------------------------------------- 3. the same moment

export function nowDemo(): Demo {
  const U = 0.62; // demo units per second and per light second
  const A = { t: 3, x: -3 };
  let B = { t: 3, x: 3 };
  let beta = 0;
  const P = (t: number, x: number): P2 => [U * x, -2.5 + U * t];
  const event = (e: { t: number; x: number }): SpacetimeEvent => [e.t, e.x, 0, 0];
  const moving = (e: { t: number; x: number }): number => boost(event(e), [beta, 0, 0])[0];
  const gap = (): number => moving(B) - moving(A);
  const order = (): string => (Math.abs(gap()) < 0.15 ? 'at the same moment' : gap() > 0 ? 'A first, then B' : 'B first, then A');
  return {
    width: 10,
    note: 'One direction of space across, the time of someone at rest upwards. Units: seconds and light seconds, so light goes at 45°. The dashed lines join what is "now" for the moving one.',
    tasks: [
      { id: 'first', text: 'Leave the flashes at the same time at rest, and move so that **B flashes first** for the moving one.', met: () => B.t === A.t && gap() < -0.5 },
      { id: 'same', text: 'Drag flash B so that it happens at least 1 s **after** A. Then find a speed at which both happen **at the same moment**.', met: () => B.t - A.t >= 1 && Math.abs(gap()) < 0.15 },
      { id: 'never', text: 'Put flash B where **no speed at all** can make the two happen at the same moment.', met: () => B.t !== A.t && simultaneousFrame(event(A), event(B)) === null },
    ],
    handles: [
      {
        id: 'b',
        label: 'Flash B',
        color: FLASH_COLORS[1],
        get: () => P(B.t, B.x),
        set: (q) => (B = { t: clamp(Math.round(((q[1] + 2.5) / U) * 4) / 4, 0.5, 8), x: clamp(Math.round((q[0] / U) * 4) / 4, -7, 7) + 0 }),
      },
    ],
    params: [{ id: 'beta', label: 'Speed', symbol: String.raw`\beta`, unit: 'c', min: -0.9, max: 0.9, step: 0.01, digits: 2, get: () => beta, set: (v) => (beta = Math.round(v * 100) / 100 + 0) }],
    readout: () => [
      ['at rest: B after A by', `${num(B.t - A.t)} s`],
      ['moving: B after A by', `${num(gap(), 2)} s`],
      ['for the moving one', order()],
    ],
    draw(p) {
      p.line([[-4.9, -2.5], [4.9, -2.5]], DEMO.axis, 1);
      p.line([[0, -2.5], [0, 2.75]], DEMO.axis, 1);
      p.text('space', [4.9, -2.5], DEMO.dim, { dy: -10, align: 'right', size: 11 });
      p.text('time', [0, 2.75], DEMO.dim, { dx: 24, dy: 4, size: 11 });
      // light from flash A: only what lies inside can have been caused by it
      p.line([P(A.t + 6, A.x - 6), P(A.t, A.x), P(A.t + 6, A.x + 6)], LIGHT_COLOR, 1, { dash: [2, 6] });
      // the moving one's own axes, from the common start
      p.arrow(P(0, 0), P(4.5, 4.5 * beta), PILOT_COLOR, 2.5);
      p.text('time of the moving one', P(0.6, 0.6 * beta), PILOT_COLOR, { dx: 10, size: 11, align: 'left', rim: true });
      for (const [e, color] of [[A, FLASH_COLORS[0]], [B, FLASH_COLORS[1]]] as const) {
        p.line([P(e.t + beta * (-9 - e.x), -9), P(e.t + beta * (9 - e.x), 9)], color, 1.5, { dash: [8, 6] });
      }
      for (const [e, color, name] of [[A, FLASH_COLORS[0], 'A'], [B, FLASH_COLORS[1], 'B']] as const) {
        p.dot(P(e.t, e.x), 7, color);
        p.text(name, P(e.t, e.x), color, { dy: -20, size: 15, rim: true });
      }
    },
  };
}

// ---------------------------------------------------------------- 4. what you see

/** Temperature of every star at rest, kelvin. */
const STAR_K = 5500;
const STARS = 36;

/** Linear sRGB (as the physics gives it) to what a canvas takes. */
const css = (rgb: Vec3): string => {
  const f = (v: number): number => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  return `rgb(${f(rgb[0])}, ${f(rgb[1])}, ${f(rgb[2])})`;
};

export function starsDemo(): Demo {
  const C: P2 = [-1.9, 0];
  const R = 2.15;
  let beta = 0;
  const dir = (i: number): Vec3 => [Math.cos((2 * Math.PI * i) / STARS), Math.sin((2 * Math.PI * i) / STARS), 0];
  const v = (): Vec3 => [beta, 0, 0];
  /** Light of a point-like star against the same star at rest. */
  const bright = (d: number): number => blackbodyXYZ(d * STAR_K)[1] / (d * d) / blackbodyXYZ(STAR_K)[1];
  /** Angle from straight ahead at which the star is seen that is at right angles for someone at rest. */
  const side = (): number => degrees(Math.acos(aberrate([0, 1, 0], v())[0]));
  const ahead = (): number => doppler([1, 0, 0], v());
  const behind = (): number => doppler([-1, 0, 0], v());
  return {
    width: 10,
    note: 'Flat: 36 equal stars in one plane, evenly spread as seen at rest, all as hot as 5500 K. Colours are those of a glowing body at the shifted temperature. Dot size grows with brightness, very strongly compressed. Right: a small cube passing by, far off, drawn by what reaches your eye.',
    tasks: [
      { id: 'sixty', text: 'The star that is exactly **sideways** at rest: bring it to **60°** from straight ahead.', met: () => Math.abs(side() - 60) < 1 },
      { id: 'double', text: 'Double the frequency of the light from **straight ahead**.', met: () => Math.abs(ahead() - 2) < 0.03 },
      { id: 'front', text: 'Get **half of all stars** within 30° of straight ahead.', met: () => side() <= 30 },
    ],
    params: [{ id: 'beta', label: 'Speed', symbol: String.raw`\beta`, unit: 'c', min: 0, max: 0.99, step: 0.01, digits: 2, get: () => beta, set: (x) => (beta = Math.round(x * 100) / 100) }],
    readout: () => [
      ['half the stars are within', `${num(side())}° of ahead`],
      ['frequency ahead', `${num(ahead())} times`],
      ['frequency behind', `${num(behind())} times`],
      ['one star ahead, brightness', `${num(bright(ahead()))} times`],
      ['one star behind, brightness', `${fmt(bright(behind()), 2)} times`],
    ],
    draw(p) {
      p.circle(C, R, DEMO.faint, 1);
      for (let i = 0; i < STARS; i++) {
        const n = dir(i);
        const seen = aberrate(n, v());
        const d = doppler(n, v());
        const at: P2 = [C[0] + R * seen[0], C[1] + R * seen[1]];
        // the eighth root of the brightness keeps the faintest visible and the brightest inside the picture
        p.dot(at, clamp(3.4 * bright(d) ** 0.125, 1.2, 9), css(blackbodyColor(d * STAR_K)));
      }
      for (const n of [[0, 1], [0, -1]] as const) {
        const seen = aberrate([n[0], n[1], 0], v());
        p.line([C, [C[0] + R * seen[0], C[1] + R * seen[1]]], DEMO.axis, 1, { dash: [3, 5] });
      }
      p.dot(C, 6, PILOT_COLOR);
      p.arrow(C, [C[0] + 0.35 + beta, C[1]], PILOT_COLOR, 3);
      p.text('you', C, PILOT_COLOR, { dy: 18, size: 11, rim: true });

      // the passing cube: its back edge β·a and its side a/γ, side by side, as on a turned cube
      const a = 1.5;
      const back = beta * a;
      const front = a / gammaOf(v());
      const x0 = 2.9 - (back + front) / 2;
      const box = (from: number, w: number, fill: string): void => {
        if (w > 0.005) p.line([[from, -0.75], [from + w, -0.75], [from + w, 0.75], [from, 0.75]], DEMO.text, 1.5, { close: true, fill });
      };
      box(x0, back, 'rgba(255, 178, 122, 0.55)');
      box(x0 + back, front, 'rgba(127, 178, 255, 0.45)');
      p.text('the cube as you see it', [2.9, 1.5], DEMO.text, { size: 12 });
      p.arrow([2.4, 1.1], [3.4, 1.1], DEMO.dim, 2);
      p.text(`back: ${num(beta, 2)}`, [2.9, -1.15], BODY_COLOR, { size: 11 });
      p.text(`side: ${num(1 / gammaOf(v()), 2)}`, [2.9, -1.55], HOME_COLOR, { size: 11 });
      p.text(`turned by ${num(degrees(Math.asin(beta)), 2)}°`, [2.9, -2.05], DEMO.dim, { size: 11 });
    },
  };
}

// ---------------------------------------------------------------- 5. clocks near a mass

export function gravityClockDemo(): Demo {
  const CX = -3.8;
  const U = 0.41; // demo units per GM/c²
  const R_FAR = 20;
  let r = 6;
  let far = 0;
  let near = 0;
  const X = (radius: number): number => CX + U * radius;
  const face = (p: Painter, c: P2, t: number, color: string): void => {
    p.circle(c, 0.48, color, 2, { fill: '#0b1016' });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      p.line([[c[0] + 0.4 * Math.sin(a), c[1] + 0.4 * Math.cos(a)], [c[0] + 0.46 * Math.sin(a), c[1] + 0.46 * Math.cos(a)]], DEMO.axis, 1);
    }
    const a = (2 * Math.PI * t) / 6; // once round in six seconds far away
    p.line([c, [c[0] + 0.37 * Math.sin(a), c[1] + 0.37 * Math.cos(a)]], color, 2.5);
  };
  return {
    width: 10,
    note: 'A flat cut through a black hole that does not turn; distances in GM/c². The arrows show how fast space falls in at that place. The held clock stays where you put it, the other one is far away.',
    tasks: [
      { id: 'half', text: 'Find the place where the held clock runs at **half** the rate of the far one.', met: () => Math.abs(staticRate(r) - 0.5) < 0.015 },
      { id: 'river', text: 'Go where space falls in at **half the speed of light**.', met: () => Math.abs(rainSpeed(r) - 0.5) < 0.008 },
    ],
    handles: [{ id: 'clock', label: 'The held clock', color: CLOCK_COLOR, get: () => [X(r), 0], set: (q) => (r = clamp(Math.round(((q[0] - CX) / U) * 50) / 50, 2.04, R_FAR)) }],
    buttons: [{ id: 'zero', label: () => 'Set both clocks to zero', run: () => { far = 0; near = 0; } }],
    readout: () => [
      ['distance r', `${num(r)} GM/c²`],
      ['space falls in at', `${num(rainSpeed(r))} c`],
      ['rate of the held clock', num(staticRate(r))],
      ['far clock', `${far.toFixed(1)} s`],
      ['held clock', `${near.toFixed(1)} s`],
    ],
    tick(dt) {
      far += dt;
      near += dt * staticRate(r);
    },
    draw(p) {
      p.circle([CX, 0], 2 * U, HORIZON_COLOR, 2, { fill: '#000' });
      p.text('horizon', [CX, -2 * U], HORIZON_COLOR, { dy: 16, size: 11 });
      p.line([[X(2), 0], [X(R_FAR), 0]], DEMO.faint, 1);
      for (const at of [3.2, 6.5, 10, 14, 19]) {
        const len = 1.5 * rainSpeed(at);
        p.arrow([X(at) + len / 2, -1.25], [X(at) - len / 2, -1.25], RULE_COLOR, 2.5);
      }
      p.text('space falls in: faster near the hole', [1, -1.25], DEMO.dim, { dy: 22, size: 11 });
      for (let k = 5; k <= R_FAR; k += 5) {
        p.line([[X(k), -2], [X(k), -2.1]], DEMO.axis, 1);
        p.text(`r = ${k}`, [X(k), -2.1], DEMO.dim, { dy: 12, size: 10 });
      }
      p.dot([X(r), 0], 5, CLOCK_COLOR);
      const x = clamp(X(r), -3.4, 2.6);
      p.line([[X(r), 0], [x, 0.85]], DEMO.axis, 1);
      face(p, [x, 1.35], near, CLOCK_COLOR);
      p.text('held', [x, 1.35], CLOCK_COLOR, { dy: -36, size: 11 });
      face(p, [4.25, 1.9], far, DEMO.text);
      p.text('far away', [4.25, 1.9], DEMO.text, { dy: 36, size: 11 });
    },
  };
}

// ---------------------------------------------------------------- 6. light around the hole

/** Path of light that comes from far away on the left, b beside the line through the hole (b in GM/c²). */
export function rayPath(b: number): { points: P2[]; fell: boolean } {
  const FAR = 200;
  const x0: Vec3 = [-Math.sqrt(FAR * FAR - b * b), b, 0];
  // angle to the inward direction for which someone held there sends light with this impact parameter
  const psi = Math.asin((b * staticRate(FAR)) / FAR) - Math.asin(b / FAR);
  const ray = shootLight(x0, [Math.cos(psi), Math.sin(psi), 0]);
  const points: P2[] = [[ray.x[0], ray.x[1]]];
  for (let i = 0; i < 4000; i++) {
    const r = Math.hypot(ray.x[0], ray.x[1]);
    const fate = advanceLight(ray, Math.max(0.12, 0.12 * (r - 8)), 1e-9);
    points.push([ray.x[0], ray.x[1]]);
    const now = Math.hypot(ray.x[0], ray.x[1]);
    if (fate === 'centre' || now <= 2) return { points, fell: true };
    if (now > 45 && now > r) break;
  }
  return { points, fell: false };
}

export function lightBendDemo(): Demo {
  const U = 0.3; // demo units per GM/c²
  const LEFT = -4.6;
  let b = 8;
  let path = rayPath(b);
  const set = (x: number): void => {
    const next = clamp(Math.round(x * 100) / 100, 0.5, 8.8);
    if (next === b) return;
    b = next;
    path = rayPath(b);
  };
  const scaled = (points: P2[]): P2[] => points.map((q) => [q[0] * U, q[1] * U]);
  const bending = (): number => degrees(deflection(b));
  return {
    width: 10,
    note: 'A flat cut through a black hole that does not turn. The light comes from far away on the left. b is how far it would pass from the centre if it went straight, in GM/c².',
    tasks: [
      { id: 'quarter', text: 'Bend the light by a **right angle** (90°).', met: () => Math.abs(bending() - 90) < 5 },
      { id: 'back', text: 'Send it **back where it came from** (180°).', met: () => Math.abs(bending() - 180) < 8 },
      { id: 'fall', text: 'Now let it **fall in**.', met: () => path.fell },
    ],
    handles: [{ id: 'ray', label: 'The ray of light', color: LIGHT_COLOR, get: () => [LEFT, U * b], set: (q) => set(q[1] / U) }],
    params: [{ id: 'b', label: 'Passing distance', symbol: 'b', unit: 'GM/c²', min: 0.5, max: 8.8, step: 0.01, digits: 3, get: () => b, set }],
    readout: () => [
      ['passing distance b', num(b)],
      ['fate', path.fell ? 'falls in' : 'gets away'],
      ['bent by', path.fell ? '–' : `${num(bending())}°`],
      ['nearest to the centre', path.fell ? '–' : `${num(closestApproach(b))} GM/c²`],
    ],
    draw(p) {
      const edge = CRITICAL_IMPACT * U;
      for (const y of [edge, -edge]) p.line([[-5, y], [-1.8, y]], RULE_COLOR, 1, { dash: [4, 6] });
      p.circle([0, 0], 2 * U, HORIZON_COLOR, 2, { fill: '#000' });
      p.circle([0, 0], 3 * U, PHOTON_COLOR, 1, { dash: [3, 4] });
      p.line(scaled(path.points), LIGHT_COLOR, 2.5);
      // the names last, so that the path does not run through them
      p.text('b = 3√3 ≈ 5.20', [-3.3, -edge], RULE_COLOR, { dy: 14, size: 11, rim: true });
      p.text('horizon', [0, -3 * U], HORIZON_COLOR, { dy: 14, size: 11, rim: true });
      p.text('photon circle', [0, -3 * U], PHOTON_COLOR, { dy: 30, size: 11, rim: true });
    },
  };
}

// ---------------------------------------------------------------- 7. orbits that turn

/** A bound orbit between these radii, followed for `loops` swings from near to far and back. */
export function orbitPath(rMin: number, rMax: number, loops: number): { points: P2[]; times: number[]; E: number; L: number } {
  // 1/rMax, 1/rMin and the third root of the path's cubic add up to 1/2; the other two combinations give L and E
  const u1 = 1 / rMax;
  const u2 = 1 / rMin;
  const u3 = 0.5 - u1 - u2;
  const L = 1 / Math.sqrt(u1 * u2 + u1 * u3 + u2 * u3);
  const E = Math.sqrt(1 - 2 * L * L * u1 * u2 * u3);
  const w = L / rMin; // sideways celerity at the nearest point
  const body = launch([rMin, 0, 0], [0, w / Math.sqrt(1 + w * w), 0]);
  const points: P2[] = [[rMin, 0]];
  const times = [0];
  const goal = loops * (2 * Math.PI + periapsisAdvance(rMin, rMax));
  let angle = 0;
  for (let i = 0; i < 20000 && angle < goal; i++) {
    const [x, y] = body.x;
    advanceBody(body, 0.03 * Math.hypot(x, y) ** 1.5, undefined, 1e-9);
    angle += Math.atan2(x * body.x[1] - y * body.x[0], x * body.x[0] + y * body.x[1]);
    points.push([body.x[0], body.x[1]]);
    times.push(body.T);
  }
  return { points, times, E, L };
}

/** The nearest radius an orbit with this farthest one can have: closer, the body falls in. */
const leastNear = (rMax: number): number => 4 / (1 - 2 / rMax);

export function rosetteDemo(): Demo {
  let near = 14;
  let farthest = 24;
  let path = orbitPath(near, farthest, 5);
  let T = 0;
  const again = (): void => {
    path = orbitPath(near, farthest, 5);
    T = 0;
  };
  const turn = (): number => degrees(periapsisAdvance(near, farthest));
  const fit = (): void => {
    const least = Math.ceil(leastNear(farthest) * 10 + 0.5) / 10;
    near = clamp(near, least, farthest);
  };
  return {
    width: 10,
    note: 'A small body around a black hole that does not turn, in the flat plane of its orbit. Distances in GM/c². The picture is scaled to the orbit. Its own weight is left out, and so are the waves it would send.',
    tasks: [
      { id: 'quarter', text: 'Make the orbit turn by **more than 90°** on every loop.', met: () => turn() > 90 },
      { id: 'small', text: 'Make it turn by **less than 30°** on every loop.', met: () => turn() < 30 },
      { id: 'whirl', text: 'Find an orbit that goes round **more than a whole extra time** near the hole.', met: () => turn() > 360 },
    ],
    params: [
      { id: 'near', label: 'Nearest', symbol: String.raw`r_{\min}`, unit: '', min: 4.1, max: 40, step: 0.1, digits: 3, get: () => near, set: (v) => { near = Math.round(v * 10) / 10; if (near > farthest) farthest = near; fit(); again(); } },
      { id: 'far', label: 'Farthest', symbol: String.raw`r_{\max}`, unit: '', min: 7, max: 60, step: 0.1, digits: 3, get: () => farthest, set: (v) => { farthest = Math.round(v * 10) / 10; near = Math.min(near, farthest); fit(); again(); } },
    ],
    readout: () => [
      ['nearest, farthest', `${num(near)}, ${num(farthest)} GM/c²`],
      ['turns per loop by', `${num(turn())}°`],
      ['energy per mass', `${fmt(path.E, 4)} c²`],
    ],
    tick(dt) {
      // five loops in half a minute
      const end = path.times[path.times.length - 1]!;
      T = (T + (dt / 30) * end) % end;
    },
    draw(p) {
      const k = 2.65 / farthest;
      const points = path.points.map((q): P2 => [q[0] * k, q[1] * k]);
      p.circle([0, 0], near * k, DEMO.axis, 1, { dash: [3, 5] });
      p.circle([0, 0], farthest * k, DEMO.axis, 1, { dash: [3, 5] });
      p.circle([0, 0], 6 * k, ISCO_COLOR, 1, { dash: [6, 5] });
      p.circle([0, 0], 2 * k, HORIZON_COLOR, 2, { fill: '#000' });
      p.line(points, BODY_COLOR, 1.4);
      let i = 0;
      while (i < path.times.length - 2 && path.times[i + 1]! < T) i++;
      const f = (T - path.times[i]!) / (path.times[i + 1]! - path.times[i]!);
      const a = points[i]!;
      const b = points[i + 1]!;
      p.dot([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])], 6, '#fff');
      p.text('start', points[0]!, DEMO.text, { dx: 26, size: 11, rim: true });
      p.text('green: r = 6,', [-4.9, 2.4], ISCO_COLOR, { align: 'left', size: 11 });
      p.text('last stable circle', [-4.9, 2.4], ISCO_COLOR, { align: 'left', size: 11, dy: 15 });
      p.text('red: horizon', [-4.9, 2.4], HORIZON_COLOR, { align: 'left', size: 11, dy: 30 });
    },
  };
}

// ---------------------------------------------------------------- 8. a gravitational lens

export function lensDemo(): Demo {
  const DL = 10;
  const DS = 20;
  const MASS = 0.05; // G·M with c = 1: gives a ring of 0.1 rad, small enough for the weak-field formulas
  const lens: Mass[] = [{ x: [DL, 0, 0], v: [0, 0, 0], m: MASS, radius: 0.1 }];
  const ring = einsteinAngle(MASS, 1, DL, DS);
  // side view: eye, lens and source along x; heights drawn much larger than distances
  const EYE = -4.6;
  const KX = 0.3;
  const KY = 0.55;
  const P = (x: number, y: number): P2 => [EYE + KX * x, KY * y];
  // the view from the eye
  const SKY: P2 = [3.25, 0];
  const KA = 7; // demo units per radian
  let y = 2;
  const eye: Vec3 = [0, 0, 0];
  const dir = (angle: number): Vec3 => [Math.cos(angle), Math.sin(angle), 0];
  /** Height at which the light seen at this angle was at the distance of the source. */
  const reaches = (angle: number): number => {
    const n = dir(angle);
    const D = DS / n[0];
    return D * n[1] + shiftAt(eye, n, D, lens, 1)[1];
  };
  /** The angle of sight on one side of the lens at which the light came from the source; it grows with the angle. */
  const image = (side: 1 | -1): number => {
    let lo = side > 0 ? 1e-4 : -0.6;
    let hi = side > 0 ? 0.6 : -1e-4;
    for (let i = 0; i < 60; i++) {
      const mid = 0.5 * (lo + hi);
      if (reaches(mid) < y) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  };
  const lined = (): boolean => Math.abs(y) < 0.05;
  const source = (): number => Math.atan(y / DS);
  const way = (angle: number): P2[] => {
    const n = dir(angle);
    const end = DS / n[0];
    const out: P2[] = [];
    for (let i = 0; i <= 120; i++) {
      const d = (end * i) / 120;
      const s = shiftAt(eye, n, d, lens, 1);
      out.push(P(d * n[0] + s[0], d * n[1] + s[1]));
    }
    return out;
  };
  return {
    width: 10,
    note: 'Flat side view on the left, with heights drawn much larger than distances. On the right: the sky as the eye sees it. Weak gravity, first order; the mass is a point. How bright the pictures are is not shown.',
    tasks: [
      { id: 'ring', text: 'Put the source **exactly behind** the mass.', met: lined },
      { id: 'apart', text: 'Move the source until the **inner picture** is less than half a ring radius from the mass.', met: () => !lined() && Math.abs(image(y > 0 ? -1 : 1)) < ring / 2 },
    ],
    handles: [{ id: 'source', label: 'The source behind the mass', color: BODY_COLOR, get: () => P(DS, y), set: (q) => { const v = clamp(Math.round((q[1] / KY) * 20) / 20, -4.5, 4.5); y = Math.abs(v) < 0.15 ? 0 : v; } }],
    readout: () => [
      ['ring radius', `${fmt(degrees(ring), 3)}°`],
      ['true direction of the source', `${num(degrees(source()), 2)}°`],
      ['you see it at', lined() ? `a ring of ${fmt(degrees(ring), 3)}°` : `${num(degrees(image(1)), 2)}° and ${num(degrees(image(-1)), 2)}°`],
    ],
    draw(p) {
      p.line([P(0, 0), P(DS, 0)], DEMO.faint, 1, { dash: [3, 5] });
      const angles = [image(1), image(-1)];
      for (const a of angles) {
        p.line([P(0, 0), P(1.25 * DL * Math.cos(a), 1.25 * DL * Math.sin(a))], RULE_COLOR, 1, { dash: [4, 5] });
        p.line(way(a), LIGHT_COLOR, 2);
      }
      p.dot(P(0, 0), 8, PILOT_COLOR);
      p.text('eye', P(0, 0), PILOT_COLOR, { dy: 20, size: 11 });
      p.dot(P(DL, 0), 11, '#000');
      p.circle(P(DL, 0), 0.13, DEMO.text, 1.5);
      p.text('mass', P(DL, 0), DEMO.text, { dy: 22, size: 11, rim: true });
      p.dot(P(DS, y), 7, BODY_COLOR);
      p.text('source', P(DS, y), BODY_COLOR, { dy: y < 0 ? 22 : -22, size: 11, rim: true });

      p.line([[1.9, -2.7], [1.9, 2.7]], DEMO.faint, 1);
      p.text('what the eye sees', [SKY[0], 2.45], DEMO.text, { size: 12 });
      p.circle(SKY, ring * KA, RULE_COLOR, 1, { dash: [3, 5] });
      p.dot(SKY, 7, '#000');
      p.circle(SKY, 0.1, DEMO.text, 1.2);
      // where the source would be without the mass
      p.circle([SKY[0], SKY[1] + source() * KA], 0.09, BODY_COLOR, 1.5, { dash: [2, 3] });
      if (lined()) p.circle(SKY, ring * KA, BODY_COLOR, 6);
      else for (const a of angles) p.dot([SKY[0], SKY[1] + a * KA], 7, BODY_COLOR);
      p.text('dashed: no mass', [SKY[0], -2.5], DEMO.dim, { size: 10 });
    },
  };
}
