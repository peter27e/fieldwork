import { test, expect } from '@playwright/test';
import { loadHarness, relevantProblems, type HarnessRun } from './harness';
import { U } from './errorModel';
import { MOST, SHEET_ROWS, STATE, sheetFrames, sheetPoints, type SheetFrame } from '../../src/gpu/sheetCases';
import { nodesOf, SHEET } from '../../src/modes/strings/sheetTable';
import type { Swept } from '../../src/modes/strings/worldsheet';
import { cross, dot, norm, sub, type Vec3 } from '../../src/physics/core/vec3';
import { position, type Strand } from '../../src/physics/strings/strand';
import { running, runningSlope } from '../../src/physics/strings/swing';

/**
 * The veil behind the strings (src/modes/strings/worldsheet.ts) in float32 against the strings themselves in float64. All tolerances are first-order rounding
 * bounds of the shader's formulas (u = 2⁻²⁴; a product or sum u, inverseSqrt 4u; see errorModel.ts). For a point with the places u = σ + t and v = σ − t, k whole periods P away:
 *   L(u) = table + mean·(k·P):   the table's rounding, then mean, P and two products, then the sum: u·(|table| + 4·|mean·k·P| + |L|), R(v) alike
 *   at = here + ½·(L − R):       half of both, of the difference, then `here` and the sum: ½(eL + eR + u·|L − R|) + u·(|here| + |at|)
 *   u, v = table + k·P:          u·(|table| + 2·|k·P| + |u|)
 *   age = now − ½(u − v):        ½(eu + ev + u·|u − v|) + u·(|now| + |age|)
 *   height = mix(at.y, lift − age, up): both errors, u·|lift| + u·|lift − age| of the difference, and 3u of either term
 */
const frames = sheetFrames();
let run: HarnessRun;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  run = await loadHarness(page, 'veil');
  await page.close();
});

/** Which strings a picture has to show: those that were there within its time, and of too many the newest. */
const shownIn = (f: SheetFrame): Swept[] => f.swept.filter((s) => s.to > s.now - f.reach && s.from <= s.now).slice(-MOST);

/** Two waves of a string as the picture has them: X = at + ½·[L(u) − R(v)], their slopes, and the places the grid has on them. */
interface Truth {
  place(t: number, sigma: number): Vec3;
  slope(side: 0 | 1, x: number): Vec3;
  nodes: [number[], number[]];
}
function truth({ string }: Swept): Truth {
  if (string.key === STATE) {
    const { v, size } = STATE;
    const seen = ([x, y, h]: Vec3, f: number): Vec3 => [(f * x) / size, (f * h) / size, (-f * y) / size];
    const even = Array.from({ length: SHEET }, (_, i) => (2 * Math.PI * i) / SHEET);
    return {
      place: (t, sigma) => {
        const [a, b] = [running(v, false, 'left', sigma + t), running(v, false, 'right', sigma - t)];
        return seen([a[0] + b[0], a[1] + b[1], a[2] + b[2]], 1);
      },
      slope: (side, x) => seen(runningSlope(v, false, side ? 'right' : 'left', x), side ? -2 : 2),
      nodes: [even, even],
    };
  }
  const s = string.key as Strand;
  return { place: (t, sigma) => position(s, t, sigma), slope: (side, x) => (side ? s.right : s.left).value(x), nodes: [nodesOf(s.left), nodesOf(s.right)] };
}

/** Node j of a wave: its place in the first period, and how many whole periods away it is. */
const node = (nodes: number[], j: number): { u0: number; k: number } => {
  const k = Math.floor(j / SHEET);
  return { u0: nodes[j - k * SHEET]!, k };
};
/** The number of the node nearest to x. */
function nearestNode(nodes: number[], P: number, x: number): number {
  const i = Math.round((x / P) * SHEET);
  const off = (j: number): number => Math.abs(node(nodes, j).u0 + node(nodes, j).k * P - x);
  return [-2, -1, 0, 1, 2].map((d) => i + d).reduce((best, j) => (off(j) < off(best) ? j : best));
}

/** How far back the veil of a string shows it: over its whole length, but no more than one and a half periods of the string's waves. In space the string is back after half a period, and a veil of more than that would lie on itself. */
const longest = (reach: number, period: number, up: number): number => {
  const all = Math.min(reach, 1.5 * period);
  return up * all + (1 - up) * Math.min(all, period / 2);
};

// Playwright's `expect` takes half a millisecond: what is asked of every point is collected in a list
test('every point of the veil lies on its string, and is as old as it says', () => {
  const failures: string[] = [];
  frames.forEach((f, n) => {
    const got = run.result.veil.frames[n]!;
    const shown = shownIn(f);
    expect(got.shown, f.name).toBe(shown.length);
    const truths = shown.map(truth);
    let used = 0;
    let largest = 0;
    /** The node of the left wave that the grid of a string begins with. */
    const first: number[] = [];
    sheetPoints(got.shown, got.deep).forEach(([id, i, next], j) => {
      const o = 12 * j;
      const number = (e: number): number => got.points[o + e]!;
      const [which, n] = [Math.floor(id / SHEET), id % SHEET];
      const s = shown[which]!;
      const real = truths[which]!;
      const { period: P, mean, at: start, open } = s.string;
      const whole = Math.floor(s.now / P) * P;
      const now = s.now - whole;
      const check = (what: string, is: number, should: number, limit: number): void => {
        const error = Math.abs(is - should);
        // the float64 side: a clock of 1e6 periods holds the time to 2⁻⁵³ of it, a few times over
        const room = limit + 8 * 2 ** -53 * (Math.abs(s.now) + P);
        if (!(error <= room)) failures.push(`${f.name}, point ${j}, ${what}: ${is} instead of ${should}, off by ${error.toExponential(2)} > ${room.toExponential(2)}`);
        used = Math.max(used, error / room);
      };

      // each point has the node that belongs to it: one more on the right wave for the next place, one more on the left wave for each place and for each cell. Where the left one begins, the first point says
      first[which] ??= nearestNode(real.nodes[0], P, number(4)) - n - i;
      const [a, b] = [node(real.nodes[0], first[which]! + n + i), node(real.nodes[1], n + next)];
      const [u, v] = [a.u0 + a.k * P, b.u0 + b.k * P];
      const [eu, ev] = [a, b].map(({ u0, k }) => U * (Math.abs(u0) + 2 * Math.abs(k * P) + Math.abs(u0 + k * P))) as [number, number];
      check('place on the left wave', number(4), u, eu);
      check('place on the right wave', number(5), v, ev);
      const [t, sigma] = [(u - v) / 2, (u + v) / 2];
      const age = now - t;
      const eAge = (eu + ev + U * Math.abs(u - v)) / 2 + U * (Math.abs(now) + Math.abs(age));
      check('age', number(3), age, eAge);

      // the same moment on the string's own clock
      const at = real.place(whole + t, sigma);
      const spread = [0, 1, 2].map((c) => {
        const drift = Math.abs(mean[c]! * P);
        // each wave alone is not known here, but it runs at most as far as its place
        const wave = (u0: number, k: number): number => U * (Math.abs(u0) + 4 * drift * Math.abs(k) + Math.abs(u0 + k * P));
        // of a vibration the waves are as large as its parts together, not as its place: their sizes add up to less than 8 here
        const size = s.string.key === STATE ? 8 * 3 * U : wave(a.u0, a.k) + wave(b.u0, b.k);
        return (size + U * 2 * (Math.abs(at[c]!) + Math.abs(start[c]! + mean[c]! * whole))) / 2 + U * (Math.abs(start[c]! + mean[c]! * whole) + Math.abs(at[c]!));
      }) as Vec3;
      const y = at[1] * (1 - f.up) + (f.lift - age) * f.up;
      const eHeight = f.up === 0 ? spread[1] : spread[1] + eAge + U * (Math.abs(f.lift) + Math.abs(f.lift - age)) + 3 * U * (Math.abs(at[1]) + Math.abs(f.lift - age));
      check('x', number(0), at[0], spread[0]);
      check('height', number(1), y, eHeight);
      check('z', number(2), at[2], spread[2]);
      largest = Math.max(largest, eHeight);

      // the way the surface faces the eye: l × r, with the height of both turning into time
      const turned = (d: Vec3): Vec3 => [d[0], d[1] * (1 - f.up) + f.up, d[2]];
      const [l, r] = [turned(real.slope(0, a.u0)), turned(real.slope(1, b.u0))];
      const c = cross(l, r);
      const view = sub(f.eye, [at[0], y, at[2]]);
      const far = norm(view);
      const size = norm(l) * norm(r);
      // both directions 4u, the cross product 3u; the line of sight: the place's error seen from the eye, 4u and 3 of the root and the products, 3u of the last sum
      check('facing', number(6), dot(c, view) / far, U * 11 * size + norm(c) * ((spread[0] + eHeight + spread[2] + U * (norm(f.eye) + far)) / far + 10 * U));
      if (number(7) !== (open ? 0.5 : 1)) failures.push(`${f.name}, point ${j}: weight ${number(7)}`);

      const held = (is: number, end: number, sign: 1 | -1): void => {
        // a string that has always been there, or is there for ever
        if (!Number.isFinite(end)) {
          if (!(is > 1e5)) failures.push(`${f.name}, point ${j}: ${is} until an end that never comes`);
        } else check('time to an end', is, sign * (t + whole - end), eAge + U * (Math.abs(end - whole) + Math.abs(t + whole - end)));
      };
      held(number(8), s.from, 1);
      held(number(9), s.to, -1);
    });
    console.log(`${f.name}: ${got.shown} strings, largest error ${used.toFixed(2)} of its bound, heights to ${largest.toExponential(1)} m`);
  });
  expect(failures.slice(0, 8), `${failures.length} over their bounds`).toEqual([]);
});

test('the grid holds the whole string over the whole time', () => {
  const failures: string[] = [];
  frames.forEach((f, n) => {
    const got = run.result.veil.frames[n]!;
    const shown = shownIn(f);
    const seam: [number, number][] = shown.map(() => [NaN, NaN]);
    sheetPoints(got.shown, got.deep).forEach(([id, i, k], j) => {
      if (j < 1500) return;
      const s = Math.floor(id / SHEET);
      const { period: P } = shown[s]!.string;
      const age = got.points[12 * j + 3]!;
      // the row of cells begins before the oldest moment shown, by less than two and a half cells, and ends after now
      const back = longest(f.reach, P, f.up);
      if (k === 0 && !(i === 0 ? age > back && age < back + (2.5 * P) / SHEET : age < 0)) failures.push(`${f.name}, place ${id}, cell ${i} from the oldest: age ${age}`);
      if (id % SHEET === 0 && i === 0 && k === 0) seam[s]![0] = got.points[12 * j + 5]!;
      if (id % SHEET === SHEET - 1 && k === 1) seam[s]![1] = got.points[12 * j + 5]!;
    });
    // the last place along the string is the first one again, a period later: from the same number of the table, so only the period and the sum are rounded
    seam.forEach(([a, b], s) => {
      const { period: P } = shown[s]!.string;
      expect(Math.abs(b - a - P), `${f.name}, string ${s}`).toBeLessThanOrEqual(U * (P + Math.abs(a + P)));
    });
  });
  expect(failures.slice(0, 8), `${failures.length} ends too early or too late`).toEqual([]);
});

test('shows each string for as long as it was there, and nothing older than the veil is long', () => {
  const { height, reaches, length, ages } = SHEET_ROWS;
  reaches.forEach((reach, n) => {
    const rows = run.result.veil.rows[n]!;
    const tall = (reach + 2) / height;
    const back = longest(reach, length, 1);
    ages.forEach(([first, last], s) => {
      const what = `veil of ${reach} m, string ${s}`;
      const [oldest, newest] = [Math.min(first, back), Math.max(last, 0)];
      let lit = 0;
      /** Light near the present, and at the end where the veil has faded out. */
      let [fresh, faded] = [0, 0];
      rows.forEach((row, y) => {
        // the middle of a row, from one unit above the present downwards
        const age = (y + 0.5) * tall - 1;
        const light = row[s]!;
        if (age < newest - tall || age > oldest + tall) expect(light, `${what}, age ${age}`).toBe(0);
        // at its old end the veil fades out as the square of what is left: below 1 % of it half floats may round to 0
        if (age > newest + tall && age < oldest - tall && age < 0.9 * back) {
          expect(light, `${what}, age ${age}`).toBeGreaterThan(0);
          lit++;
        }
        if (age < 0.25 * back) fresh = Math.max(fresh, light);
        if (age > 0.95 * back) faded = Math.max(faded, light);
      });
      // all rows of that time but one at each end, and one that rounding may take
      expect(lit, what).toBeGreaterThanOrEqual((Math.min(oldest, 0.9 * back) - newest) / tall - 3);
      // no edge at its end: of 5 % of the way (0.25 % of the light), and three times as much where one looks along the surface
      if (first >= back && last <= 0) expect(faded, what).toBeLessThan(0.01 * fresh);
    });
  });
});

test('raises no warning', () => {
  expect(relevantProblems(run)).toEqual([]);
});
