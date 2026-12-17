import { describe, expect, it } from 'vitest';
import {
  buildColormap,
  linearSrgbToOklab,
  oklabToLinearSrgb,
  srgbDecode,
  srgbEncode,
  type ColormapKind,
} from '../../src/render/colormaps';
import { EPS, expectNear, mulberry32 } from '../physics/helpers';

type Lab = [number, number, number];

/** Decode an sRGB-encoded colour map into OKLab triples (using the module’s own conversions). */
function toLab(map: Float32Array): Lab[] {
  const out: Lab[] = [];
  for (let i = 0; i < map.length; i += 3) {
    out.push(linearSrgbToOklab(srgbDecode(map[i]), srgbDecode(map[i + 1]), srgbDecode(map[i + 2])));
  }
  return out;
}
const dE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const hueDeg = (a: number, b: number) => (Math.atan2(b, a) * 180) / Math.PI;

/** All steps within ±10 % of their mean (the contract’s evenness criterion). */
function expectEvenSteps(steps: number[], what: string) {
  const mean = steps.reduce((s, x) => s + x, 0) / steps.length;
  for (let i = 0; i < steps.length; i++) {
    expect(Math.abs(steps[i] / mean - 1), `${what}: step ${i} is ${steps[i]}, mean ${mean}`).toBeLessThanOrEqual(0.1);
  }
}

describe('sRGB transfer functions', () => {
  it('match the IEC 61966-2-1 piecewise curve', () => {
    expectNear(srgbEncode(0), 0, 0, 'encode(0)');
    expectNear(srgbEncode(1), 1, 4 * EPS, 'encode(1)');
    expectNear(srgbEncode(0.5), 0.7353569830524495, 4 * EPS, 'encode(0.5)');
    expectNear(srgbEncode(0.18), 0.46135612950044164, 4 * EPS, 'encode(0.18)');
    expectNear(srgbEncode(0.002), 12.92 * 0.002, 4 * EPS, 'linear segment');
    expectNear(srgbDecode(0.5), 0.21404114048223255, 4 * EPS, 'decode(0.5)');
    expectNear(srgbDecode(0.02), 0.02 / 12.92, 4 * EPS, 'linear segment');
  });

  it('round-trip and are monotone', () => {
    const rand = mulberry32(61);
    let prev = -1;
    for (let i = 0; i <= 1000; i++) {
      const x = i / 1000;
      const y = srgbEncode(x);
      expect(y).toBeGreaterThan(prev);
      prev = y;
    }
    for (let i = 0; i < 1000; i++) {
      const x = rand();
      // The standard constants leave a 3e-8 jump at the threshold; stay clear of it.
      if (Math.abs(x - 0.0031308) < 1e-5) continue;
      // pow and its inverse: a few ε relative.
      expectNear(srgbDecode(srgbEncode(x)), x, 8 * EPS * Math.max(x, 1e-3), 'decode∘encode');
    }
  });
});

describe('OKLab', () => {
  it('maps white to (1, 0, 0) and black to (0, 0, 0)', () => {
    const w = linearSrgbToOklab(1, 1, 1);
    // Ottosson’s published matrices have 10 significant digits: white lands within ~4e-8.
    expectNear(w[0], 1, 1e-6, 'L(white)');
    expectNear(w[1], 0, 1e-6, 'a(white)');
    expectNear(w[2], 0, 1e-6, 'b(white)');
    const k = linearSrgbToOklab(0, 0, 0);
    for (const v of k) expectNear(v, 0, 1e-15, 'black');
  });

  it('gives the reference values for the sRGB primaries (Ottosson 2020 / CSS Color 4)', () => {
    const ref: [Lab, Lab][] = [
      [[1, 0, 0], [0.6279553606145516, 0.22486306106597398, 0.1258462985307351]],
      [[0, 1, 0], [0.8664396115356694, -0.23388757418790818, 0.17949847989672985]],
      [[0, 0, 1], [0.4520137183853429, -0.03245698416876397, -0.3115281476783751]],
    ];
    for (const [rgb, lab] of ref) {
      const got = linearSrgbToOklab(...rgb);
      // Tolerance covers the published matrix variants (they differ in the 7th–8th digit).
      for (let i = 0; i < 3; i++) expectNear(got[i], lab[i], 1e-6, `OKLab of ${rgb}`);
    }
  });

  it('greys are neutral with L = (linear grey)^(1/3)', () => {
    for (const x of [0.01, 0.2, 0.5, 0.9]) {
      const g = linearSrgbToOklab(x, x, x);
      expectNear(g[0], Math.cbrt(x), 1e-6, 'L(grey)');
      expectNear(g[1], 0, 1e-6, 'a(grey)');
      expectNear(g[2], 0, 1e-6, 'b(grey)');
    }
  });

  it('round-trips linear sRGB → OKLab → linear sRGB', () => {
    const rand = mulberry32(62);
    for (let i = 0; i < 1000; i++) {
      const c: Lab = [rand(), rand(), rand()];
      const lab = linearSrgbToOklab(...c);
      const back = oklabToLinearSrgb(...lab);
      // With the published 10-digit forward and inverse matrices the round trip is good to
      // ~3e-7 (they are inverses only to their printed precision); exact inverses give ~1e-15.
      for (let j = 0; j < 3; j++) expectNear(back[j], c[j], 1e-6, 'round trip');
    }
  });
});

describe('buildColormap', () => {
  const kinds: ColormapKind[] = ['sequential', 'diverging', 'cyclic'];

  for (const kind of kinds) {
    it(`${kind}: n·3 sRGB floats in [0, 1]; the default n works`, () => {
      for (const n of [16, 256]) {
        const m = buildColormap(kind, n);
        expect(m).toBeInstanceOf(Float32Array);
        expect(m.length).toBe(3 * n);
        for (const v of m) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
      const d = buildColormap(kind);
      expect(d.length % 3).toBe(0);
      expect(d.length).toBeGreaterThanOrEqual(6);
    });
  }

  // Float32 storage perturbs each channel by ≤ 2⁻²⁴ relative, i.e. OKLab by ≲ 1e-6 (the sRGB
  // decode slope is ≤ 2.4 and OKLab’s cube root steepens dark colours). Steps at n = 256 are
  // ~3e-3, so the ±10 % evenness criterion is unaffected by storage.

  it('sequential: OKLab lightness strictly increasing from dark to bright, even steps', () => {
    const lab = toLab(buildColormap('sequential', 256));
    for (let i = 1; i < lab.length; i++) expect(lab[i][0]).toBeGreaterThan(lab[i - 1][0]);
    // "From dark to bright": the map spans a substantial lightness range.
    expect(lab[lab.length - 1][0] - lab[0][0]).toBeGreaterThanOrEqual(0.4);
    expectEvenSteps(lab.slice(1).map((c, i) => dE(c, lab[i])), 'sequential');
  });

  for (const n of [257, 256]) {
    it(`diverging (n = ${n}): dark centre, symmetric lightness, warm vs cool halves, even steps`, () => {
      const lab = toLab(buildColormap('diverging', n));
      const L = lab.map((c) => c[0]);
      for (let i = 0; i < n; i++) expectNear(L[i], L[n - 1 - i], 1e-5, `L(${i}) = L(${n - 1 - i})`);
      const half = Math.floor((n - 1) / 2);
      // Darkest at the centre, lightness falling towards it from both ends.
      for (let i = 1; i <= half; i++) expect(L[i]).toBeLessThan(L[i - 1]);
      for (let i = n - half; i < n; i++) expect(L[i]).toBeGreaterThan(L[i - 1]);
      // Hue of each half (chroma-weighted mean of a, b): one warm (magenta-reds to yellows,
      // −40°…110°), the other cool (greens, blues, violets, 140°…320°).
      const meanHue = (part: Lab[]) => {
        const a = part.reduce((s, c) => s + c[1], 0);
        const b = part.reduce((s, c) => s + c[2], 0);
        const h = hueDeg(a, b);
        return h < -40 ? h + 360 : h;
      };
      const h1 = meanHue(lab.slice(0, half));
      const h2 = meanHue(lab.slice(n - half));
      const warm = (h: number) => h >= -40 && h <= 110;
      const cool = (h: number) => h >= 140 && h <= 320;
      expect((warm(h1) && cool(h2)) || (cool(h1) && warm(h2)), `half hues ${h1}°, ${h2}°`).toBe(true);
      // Evenness within each half (for even n the step across the centre joins the halves and is
      // not part of either).
      const steps = lab.slice(1).map((c, i) => dE(c, lab[i]));
      const firstHalf = steps.slice(0, half);
      const secondHalf = steps.slice(n - 1 - half);
      expectEvenSteps(firstHalf, 'diverging, first half');
      expectEvenSteps(secondHalf, 'diverging, second half');
    });
  }

  it('cyclic: even steps including the wrap-around step from last to first', () => {
    const lab = toLab(buildColormap('cyclic', 256));
    const steps = lab.map((c, i) => dE(c, lab[(i + 1) % lab.length]));
    expectEvenSteps(steps, 'cyclic (with wrap)');
    // Not degenerate: a phase map must actually change colour around the circle.
    const span = Math.max(...lab.map((c) => dE(c, lab[0])));
    expect(span).toBeGreaterThan(0.1);
  });
});
