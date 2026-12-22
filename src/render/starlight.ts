import * as THREE from 'three/webgpu';
import { If, abs, clamp, dot, exp, float, floor, int, log2, max, mix, normalize, pow, sqrt, texture, uint, vec2, vec3 } from 'three/tsl';
import { blackbodyColor, blackbodyXYZ } from '../physics/core/blackbody';
import { hashU32 } from '../gpu/gpgpu';

/**
 * Light of hot bodies and a sky full of stars, for the relativity scenes. What is seen with Doppler factor D looks exactly like a blackbody at D·T, so
 * every colour comes from one table over the temperature.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** The table covers 2⁸ to 2²⁰ K; hotter bodies keep the last colour (it no longer changes). */
const LOG_MIN = 8;
const LOG_MAX = 20;
const ENTRIES = 512;
/** Brightness counts from a blackbody at this temperature. */
export const REFERENCE_KELVIN = 6000;

/** RGB = colour alone (largest part 1), A = log₂ of the luminance over that at REFERENCE_KELVIN. */
export function blackbodyTexture(): THREE.DataTexture {
  const data = new Uint16Array(4 * ENTRIES);
  const reference = blackbodyXYZ(REFERENCE_KELVIN)[1];
  for (let i = 0; i < ENTRIES; i++) {
    const T = 2 ** (LOG_MIN + ((LOG_MAX - LOG_MIN) * i) / (ENTRIES - 1));
    const c = blackbodyColor(T);
    const l = Math.max(-60, Math.log2(blackbodyXYZ(T)[1] / reference));
    [...c, l].forEach((v, k) => (data[4 * i + k] = THREE.DataUtils.toHalfFloat(v)));
  }
  const tex = new THREE.DataTexture(data, ENTRIES, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** vec4: colour of a blackbody at `kelvin` and log₂ of its luminance (0 at REFERENCE_KELVIN). */
export function blackbodyAt(table: THREE.Texture, kelvin: AnyNode): AnyNode {
  const x = log2(max(kelvin, 1)).sub(LOG_MIN).div(LOG_MAX - LOG_MIN).clamp(0, 1);
  return (texture(table, vec2(x.mul(ENTRIES - 1).add(0.5).div(ENTRIES), 0.5)) as AnyNode).level(0);
}

/** Colour times luminance^gamma. `gain`: factor on the luminance. */
export function glowOf(table: THREE.Texture, kelvin: AnyNode, gamma: AnyNode, gain: AnyNode = float(1)): AnyNode {
  const c = blackbodyAt(table, kelvin).toVar();
  return c.rgb.mul(exp(c.a.add(log2(max(gain, 1e-20))).mul(gamma).mul(Math.LN2)));
}

/** Bits `from` … `from + n − 1` of a uint as a number in [0, 1). */
const part = (h: AnyNode, from: number, n: number): AnyNode => float(h.shiftRight(uint(from)).bitAnd(uint(2 ** n - 1))).mul(2 ** -n);

/**
 * One generation of stars: cells of side 1/K on the unit sphere's shell, a star in a part of them. Most cells are left after one hash and nearly all others after
 * the distance, so what is costly (colour, falloff) is done only for the few stars that reach the pixel.
 */
function layer(table: THREE.Texture, dir: AnyNode, shift: AnyNode, gamma: AnyNode, foot: AnyNode, K: number, share: number, size: number, bright: number, seed: number): AnyNode {
  const p = dir.mul(K).toVar();
  const base = floor(p.sub(0.5)).toVar();
  const sum = vec3(0).toVar();
  // Stars are drawn as small discs. Where the picture is coarser than a disc, the disc grows and gets fainter by the same amount.
  const width = clamp(foot, size, 0.16 / K).toVar();
  const reach = width.mul(width).mul(7).toVar(); // e⁻⁷ is below what the screen can show
  // a star reaches less than half a cell, so the eight cells around p hold every star that matters
  for (let k = 0; k < 8; k++) {
    const cell = base.add(vec3(k & 1, (k >> 1) & 1, k >> 2)).toVar();
    const id: AnyNode = uint(int(cell.x).add(512)).add(uint(int(cell.y).add(512)).shiftLeft(uint(10))).add(uint(int(cell.z).add(512)).shiftLeft(uint(20)));
    const h1 = hashU32(id.add(uint(seed))).toVar();
    If(part(h1, 0, 10).lessThan(share), () => {
      const h2 = hashU32(h1).toVar();
      const q = cell.add(vec3(part(h2, 0, 10), part(h2, 10, 10), part(h2, 20, 10))).toVar();
      const rho = sqrt(dot(q, q)).toVar();
      const d = dir.sub(q.div(rho)).toVar();
      const d2 = dot(d, d).toVar();
      If(abs(rho.sub(K)).lessThan(0.5).and(d2.lessThan(reach)), () => {
        const kelvin = mix(float(2800), float(15000), pow(part(h1, 10, 11), 3));
        const power = pow(part(h1, 21, 11), 5).mul(bright).add(bright * 0.03);
        const blob = exp(d2.div(width.mul(width)).negate()).mul(size * size).div(width.mul(width));
        sum.addAssign(glowOf(table, kelvin.mul(shift), gamma).mul(power).mul(blob));
      });
    });
  }
  return sum;
}

/**
 * The sky in direction `dir` (unit vector, frame of the stars), seen with frequency factor `shift`: an invented sky, the same every time. `foot`: size of
 * a pixel on the sky (radians). Brightness goes with luminance^gamma, so faint and bright stars show side by side.
 */
export function starSky(table: THREE.Texture, dir: AnyNode, shift: AnyNode, foot: AnyNode, gamma: AnyNode = float(0.5)): AnyNode {
  const stars = layer(table, dir, shift, gamma, foot, 14, 0.35, 0.0028, 2.6, 11).add(layer(table, dir, shift, gamma, foot, 46, 0.3, 0.0016, 0.9, 77));
  // a band of light like the Milky Way, uneven along its length
  const across = dot(dir, normalize(vec3(0.35, 0.86, -0.37)));
  const wave = dir.x.mul(7).add(dir.z.mul(5)).sin().mul(dir.y.mul(9).sub(dir.x.mul(4)).sin()).mul(0.5).add(0.5);
  const band = exp(across.mul(across).mul(-26)).mul(0.55).add(exp(across.mul(across).mul(-160)).mul(wave).mul(0.6));
  return stars.add(glowOf(table, float(4800).mul(shift), gamma).mul(band).mul(0.03));
}
