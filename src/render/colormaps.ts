/**
 * Perceptual colour maps built in OKLab (Ottosson 2020). Pure maths, no DOM or three.js.
 * Every map is a smooth path in OKLab, gamut-mapped by reducing chroma at fixed lightness, then
 * sampled at equal OKLab arc length, so consecutive steps are even by construction.
 */

type Lab = [number, number, number];

/** Linear sRGB → OKLab. */
export function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → linear sRGB (unclamped). */
export function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Linear → sRGB transfer (IEC 61966-2-1). */
export function srgbEncode(x: number): number {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/** sRGB → linear transfer. */
export function srgbDecode(x: number): number {
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

export type ColormapKind = 'sequential' | 'diverging' | 'cyclic';

const EPS_GAMUT = 1e-9;
const inGamut = (rgb: [number, number, number]) =>
  rgb[0] >= -EPS_GAMUT && rgb[0] <= 1 + EPS_GAMUT &&
  rgb[1] >= -EPS_GAMUT && rgb[1] <= 1 + EPS_GAMUT &&
  rgb[2] >= -EPS_GAMUT && rgb[2] <= 1 + EPS_GAMUT;

/** (L, chroma, hue in radians) → in-gamut OKLab, reducing chroma (bisection) if needed. */
function lch(L: number, C: number, h: number): Lab {
  const ca = Math.cos(h);
  const sa = Math.sin(h);
  if (inGamut(oklabToLinearSrgb(L, C * ca, C * sa))) return [L, C * ca, C * sa];
  let lo = 0;
  let hi = C;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    if (inGamut(oklabToLinearSrgb(L, mid * ca, mid * sa))) lo = mid;
    else hi = mid;
  }
  return [L, lo * ca, lo * sa];
}

const dist = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const DEG = Math.PI / 180;
const FINE = 4096;

/** Cumulative OKLab arc length of path(s) at FINE + 1 equally spaced parameters in [0, 1]. */
function arcTable(path: (s: number) => Lab): Float64Array {
  const cum = new Float64Array(FINE + 1);
  let prev = path(0);
  for (let i = 1; i <= FINE; i++) {
    const p = path(i / FINE);
    cum[i] = cum[i - 1] + dist(prev, p);
    prev = p;
  }
  return cum;
}

/** Parameter s ∈ [0, 1] at which the cumulative arc length reaches `target`. */
function invertArc(cum: Float64Array, target: number): number {
  let lo = 0;
  let hi = FINE;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo];
  const f = span > 0 ? (target - cum[lo]) / span : 0;
  return (lo + f) / FINE;
}

// Sequential: dark violet → red → orange → pale yellow, lightness rising monotonically.
const sequentialPath = (s: number): Lab =>
  lch(0.12 + 0.85 * s, 0.17 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + 0.92 * s)), 0.7), (300 + 150 * s) * DEG);

// Diverging half: s = 0 at the dark centre, 1 at the bright end. The lightness and chroma profiles
// are shared by both halves; only the hue differs (cool: blue → cyan, warm: red → yellow).
const divL = (s: number) => 0.2 + 0.74 * s;
const divC = (s: number) => 0.15 * Math.pow(s, 0.6) * (1 - 0.5 * Math.pow(s, 4));
const coolPath = (s: number): Lab => lch(divL(s), divC(s), (265 - 70 * s) * DEG);
const warmPath = (s: number): Lab => lch(divL(s), divC(s), (20 + 80 * s) * DEG);

// Cyclic: a loop of constant L and chroma around the a–b plane (even in angle ⇒ even in ΔE).
const cyclicPath = (s: number): Lab => lch(0.72, 0.115, 2 * Math.PI * s + 0.6);

function pack(colors: Lab[]): Float32Array {
  const out = new Float32Array(colors.length * 3);
  colors.forEach((c, i) => {
    const rgb = oklabToLinearSrgb(c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) out[3 * i + k] = Math.min(1, Math.max(0, srgbEncode(Math.min(1, Math.max(0, rgb[k])))));
  });
  return out;
}

const cache = new Map<string, Float32Array>();

/**
 * n·3 sRGB-encoded floats in [0, 1] (default n = 256).
 * sequential: lightness strictly increasing; diverging: dark centre, mirrored lightness,
 * cool and warm halves; cyclic: closed loop whose wrap step equals every other step.
 */
export function buildColormap(kind: ColormapKind, n = 256): Float32Array {
  const key = `${kind}:${n}`;
  const hit = cache.get(key);
  if (hit) return hit.slice();
  const colors: Lab[] = [];
  if (kind === 'sequential') {
    const cum = arcTable(sequentialPath);
    for (let i = 0; i < n; i++) colors.push(sequentialPath(invertArc(cum, (cum[FINE] * i) / Math.max(1, n - 1))));
  } else if (kind === 'cyclic') {
    const cum = arcTable(cyclicPath);
    for (let i = 0; i < n; i++) colors.push(cyclicPath(invertArc(cum, (cum[FINE] * i) / n)));
  } else {
    // Both halves share the parameter map taken from the mean arc length of the two halves.
    const c1 = arcTable(coolPath);
    const c2 = arcTable(warmPath);
    const cum = c1.map((v, i) => 0.5 * (v + c2[i]));
    const A = cum[FINE];
    const half = Math.floor((n - 1) / 2);
    const odd = n % 2 === 1;
    const d = odd ? A / half : A / (half + 0.5);
    const left: Lab[] = [];
    const right: Lab[] = [];
    for (let j = 0; j <= half; j++) {
      const s = invertArc(cum, A - j * d);
      left.push(coolPath(s));
      right.push(warmPath(s));
    }
    // Cool side outer → centre, then the warm side centre → outer. The centre is neutral (chroma 0),
    // so for odd n the shared sample is the same colour on both sides.
    for (let j = 0; j <= half; j++) colors.push(left[j]);
    for (let j = odd ? half - 1 : half; j >= 0; j--) colors.push(right[j]);
  }
  const out = pack(colors);
  cache.set(key, out);
  return out.slice();
}
