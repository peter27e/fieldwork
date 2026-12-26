import * as THREE from 'three/webgpu';
import { If, abs, atan, clamp, dot, exp, float, floor, inverseSqrt, log2, max, mix, normalize, pow, select, tan, texture, uint, vec2, vec3 } from 'three/tsl';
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

/** Stars keep this part of a cell's side away from its edges. */
const MARGIN = 0.26;

/**
 * One generation of stars: M × M cells on each of the six faces of a cube around the eye, a star in a part of them. A star never reaches over the edge of its cell, so a pixel
 * has to look into one cell only. Most cells are left after one hash and nearly all others after the distance: what is costly (colour, falloff) is done for few pixels.
 * `at`: |largest part of dir|, and the other two over it. `grid`: their angles, −1 to 1 over a face, which makes the cells nearly equal in size.
 */
function layer(table: THREE.Texture, at: { major: AnyNode; rest: AnyNode; grid: AnyNode; face: AnyNode }, shift: AnyNode, gamma: AnyNode, foot: AnyNode, M: number, share: number, size: number, bright: number, seed: number): AnyNode {
  const sum = vec3(0).toVar();
  // Stars are drawn as small discs. Where the picture is coarser than a disc, the disc grows as far as its cell allows, and gets fainter by the same amount.
  // A cell is π/2M wide, across the middle of a cube's edge 0.7 of that; e⁻⁷ is below what the screen can show.
  const most = (0.707 * MARGIN * Math.PI) / 2 / M / Math.sqrt(7);
  const width = clamp(foot, size, most).toVar();
  const cell: AnyNode = clamp(floor(at.grid.add(1).mul(M / 2)), 0, M - 1).toVar();
  const id: AnyNode = uint(cell.x.add(cell.y.mul(M)).add(at.face.mul(M * M)));
  const h1 = hashU32(id.add(uint(seed << 20))).toVar();
  If(part(h1, 0, 10).lessThan(share), () => {
    const h2 = hashU32(h1).toVar();
    const inner = vec2(part(h2, 0, 16), part(h2, 16, 16)).mul(1 - 2 * MARGIN).add(MARGIN);
    const star: AnyNode = (tan as AnyNode)(cell.add(inner).mul(2 / M).sub(1).mul(Math.PI / 4)).toVar();
    const d = vec3(1, star).mul(inverseSqrt(dot(star, star).add(1))).sub(vec3(1, at.rest).mul(at.major)).toVar();
    const d2 = dot(d, d).toVar();
    If(d2.lessThan(width.mul(width).mul(7)), () => {
      const kelvin = mix(float(2800), float(15000), pow(part(h1, 10, 11), 3));
      const power = pow(part(h1, 21, 11), 5).mul(bright).add(bright * 0.03);
      const spread = max(width, foot);
      const blob = exp(d2.div(width.mul(width)).negate()).mul(size * size).div(spread.mul(spread));
      sum.addAssign(glowOf(table, kelvin.mul(shift), gamma).mul(power).mul(blob));
    });
  });
  return sum;
}

/**
 * The sky in direction `dir` (unit vector, frame of the stars), seen with frequency factor `shift`: an invented sky, the same every time. `foot`: size of
 * a pixel on the sky (radians). Brightness goes with luminance^gamma, so faint and bright stars show side by side. `fine`: below 1, stars are smaller by this factor and brighter by its inverse.
 */
export function starSky(table: THREE.Texture, dir: AnyNode, shift: AnyNode, foot: AnyNode, gamma: AnyNode = float(0.5), fine = 1): AnyNode {
  const size: AnyNode = abs(dir).toVar();
  const x = size.x.greaterThanEqual(size.y).and(size.x.greaterThanEqual(size.z)).toVar();
  const y = size.y.greaterThanEqual(size.z).toVar();
  const main = select(x, dir.x, select(y, dir.y, dir.z)).toVar();
  const rest = select(x, dir.yz, select(y, dir.zx, dir.xy)).div(main).toVar();
  const at = {
    major: abs(main), rest, grid: (atan as AnyNode)(rest).mul(4 / Math.PI).toVar(),
    face: select(x, float(0), select(y, float(2), float(4))).add(select(main.lessThan(0), float(1), float(0))).toVar(),
  };
  const stars = layer(table, at, shift, gamma, foot, 20, 0.35, 0.0028 * fine, 2.6 / fine, 11).add(layer(table, at, shift, gamma, foot, 52, 0.48, 0.0016 * fine, 0.9 / fine, 77));
  // a band of light like the Milky Way, uneven along its length
  const across = dot(dir, normalize(vec3(0.35, 0.86, -0.37)));
  const wave = dir.x.mul(7).add(dir.z.mul(5)).sin().mul(dir.y.mul(9).sub(dir.x.mul(4)).sin()).mul(0.5).add(0.5);
  const band = exp(across.mul(across).mul(-26)).mul(0.55).add(exp(across.mul(across).mul(-160)).mul(wave).mul(0.6));
  return stars.add(glowOf(table, float(4800).mul(shift), gamma).mul(band).mul(0.03));
}
