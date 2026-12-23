import { Loop, cross, dot, float, int, select, sqrt, vec3 } from 'three/tsl';

/**
 * Bending of light by many masses to first order in Φ/c² on the GPU: the float32 twin of `bend` and `shiftAt` in src/physics/relativity/weakField.ts, for one
 * line of sight per pixel. Places are given relative to the eye.
 */

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface LensMasses {
  /** Uniform array of vec4: place relative to the eye, and 2·G·M/c². */
  at: AnyNode;
  /** How many of them count (int). */
  count: AnyNode;
}

function sum(n: AnyNode, { at, count }: LensMasses, name: string, part: (s: AnyNode, d: AnyNode, b2: AnyNode) => AnyNode): AnyNode {
  const out = vec3(0).toVar();
  (Loop as AnyNode)({ start: int(0), end: count, type: 'int', condition: '<', name }, ({ [name]: k }: AnyNode) => {
    const q = at.element(k).toVar();
    const s = dot(q.xyz, n).toVar();
    // the part of `to` across the line; as a double cross product it stays exact for masses close to the line
    const across = cross(n, cross(q.xyz, n)).toVar();
    const b2 = dot(across, across).toVar();
    const d = sqrt(s.mul(s).add(b2)).toVar();
    out.addAssign(select(b2.greaterThan(1e-12), across.mul(part(s, d, b2)).mul(q.w), vec3(0)));
  });
  return out;
}

/** Change of the direction of sight n for light from far away: n + bend is where it came from. */
export const lensBend = (n: AnyNode, masses: LensMasses, name = 'q'): AnyNode =>
  // for a mass behind the eye written without the difference of nearly equal numbers
  sum(n, masses, name, (s, d, b2) => select(s.lessThan(0), float(1).div(d.mul(d.sub(s))), s.div(d).add(1).div(b2)));

/** How far the way back has moved sideways from the straight line at distance D. */
export const lensShift = (n: AnyNode, D: AnyNode, masses: LensMasses, name = 'q'): AnyNode =>
  sum(n, masses, name, (s, d, b2) => {
    const e = s.sub(D).toVar();
    const dD = sqrt(e.mul(e).add(b2)).toVar();
    const rest = d.sub(D.mul(s).div(d)).toVar();
    // (d_D − rest)/b²; where rest may be close to d_D, from d_D² − rest² = D²b²/d²
    return select(rest.greaterThan(0), D.mul(D).div(d.mul(d).mul(dD.add(rest))), dD.sub(rest).div(b2));
  });
