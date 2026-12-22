/**
 * Light of a blackbody and its colour (docs/contracts/milestone4-physics.md). A blackbody at T seen with Doppler factor D is exactly
 * one at D·T, in every wavelength and in absolute radiance.
 */
import type { Vec3 } from './vec3';

const H = 6.62607015e-34;
const C = 299792458;
const K = 1.380649e-23;
/** 2hc² in W·m², and hc/k in nm·K. */
const C1 = 2 * H * C * C;
const C2_NM = ((H * C) / K) * 1e9;

/** B_λ(T) in W·sr⁻¹·m⁻²·nm⁻¹. */
export function planck(nm: number, T: number): number {
  if (!(T > 0) || !(nm > 0)) return 0;
  const x = C2_NM / (nm * T);
  if (x > 700) return 0; // e^x overflows near 709; the radiance is below 1e-290 of its peak
  const m = nm * 1e-9;
  return (C1 / m ** 5 / Math.expm1(x)) * 1e-9;
}

/** exp(−½((λ − μ)·a)²) with a different width on either side of μ. */
const lobe = (nm: number, mu: number, below: number, above: number): number => {
  const t = (nm - mu) * (nm < mu ? below : above);
  return Math.exp(-0.5 * t * t);
};

/** CIE 1931 2° observer: multi-lobe fit of Wyman, Sloan, Shirley, "Simple Analytic Approximations to the CIE XYZ Color Matching Functions" (2013). */
export function cie1931(nm: number): Vec3 {
  return [
    0.362 * lobe(nm, 442.0, 0.0624, 0.0374) + 1.056 * lobe(nm, 599.8, 0.0264, 0.0323) - 0.065 * lobe(nm, 501.1, 0.049, 0.0382),
    0.821 * lobe(nm, 568.8, 0.0213, 0.0247) + 0.286 * lobe(nm, 530.9, 0.0613, 0.0322),
    1.217 * lobe(nm, 437.0, 0.0845, 0.0278) + 0.681 * lobe(nm, 459.0, 0.0385, 0.0725),
  ];
}

const FROM = 360;
const TO = 830;
let observer: Vec3[] | null = null;

/** 683 lm/W · ∫ B_λ·(x̄, ȳ, z̄) dλ; trapezoid with 1 nm, far finer than the narrowest lobe (12 nm). */
export function blackbodyXYZ(T: number): Vec3 {
  observer ??= Array.from({ length: TO - FROM + 1 }, (_, i) => cie1931(FROM + i));
  const out: Vec3 = [0, 0, 0];
  for (let i = 0; i < observer.length; i++) {
    const B = planck(FROM + i, T) * (i === 0 || i === observer.length - 1 ? 0.5 : 1);
    for (let k = 0; k < 3; k++) out[k]! += 683 * B * observer[i]![k]!;
  }
  return out;
}

/** Linear sRGB from XYZ (IEC 61966-2-1, white point D65). */
export function xyzToLinearSrgb([X, Y, Z]: Vec3): Vec3 {
  return [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ];
}

/** Colour alone: linear sRGB with the largest part 1; what the screen cannot show (negative parts) is cut to 0. */
export function blackbodyColor(T: number): Vec3 {
  if (!(T > 0)) return [0, 0, 0];
  const rgb = xyzToLinearSrgb(blackbodyXYZ(Math.max(T, 100))); // below 100 K nothing is left of the visible part in 64 bits; the colour stays the deepest red
  const top = Math.max(...rgb);
  return top > 0 ? [Math.max(0, rgb[0] / top), Math.max(0, rgb[1] / top), Math.max(0, rgb[2] / top)] : [1, 0, 0];
}
