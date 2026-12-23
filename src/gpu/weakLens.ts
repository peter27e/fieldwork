import { Loop, cross, dot, float, int, max, select, sqrt, vec3, vec4 } from 'three/tsl';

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

/**
 * xyz: change of the direction of sight n for light from far away; n + bend is where it came from.
 * w: how far the light can be bent at all, Σ 2·(2GM/c²)/b. At distance D no way back is further than D·w beside the straight line, since a mass turns the light by at most
 * that angle, however far it has come.
 */
export const lensBend = (n: AnyNode, { at, count }: LensMasses, name = 'q'): AnyNode => {
  const out = vec4(0).toVar();
  (Loop as AnyNode)({ start: int(0), end: count, type: 'int', condition: '<', name }, ({ [name]: k }: AnyNode) => {
    const q = at.element(k).toVar();
    const s = dot(q.xyz, n).toVar();
    // the part across the line; as a double cross product it stays exact for masses close to the line. For a mass on the line it is 0, and so is what is added.
    const across = cross(n, cross(q.xyz, n)).toVar();
    const b2 = max(dot(across, across), 1e-12).toVar();
    const d = sqrt(s.mul(s).add(b2)).toVar();
    // for a mass behind the eye written without the difference of nearly equal numbers
    const part = select(s.lessThan(0), float(1).div(d.mul(d.sub(s))), s.div(d).add(1).div(b2));
    out.addAssign(vec4(across.mul(part), float(2).div(sqrt(b2))).mul(q.w));
  });
  return out;
};

/** How far the way back has moved sideways from the straight line at distance D. */
export const lensShift = (n: AnyNode, D: AnyNode, { at, count }: LensMasses, name = 'q'): AnyNode => {
  const out = vec3(0).toVar();
  (Loop as AnyNode)({ start: int(0), end: count, type: 'int', condition: '<', name }, ({ [name]: k }: AnyNode) => {
    const q = at.element(k).toVar();
    const s = dot(q.xyz, n).toVar();
    const across = cross(n, cross(q.xyz, n)).toVar();
    const b2 = max(dot(across, across), 1e-12).toVar();
    const d = sqrt(s.mul(s).add(b2)).toVar();
    const e = s.sub(D).toVar();
    const dD = sqrt(e.mul(e).add(b2)).toVar();
    const rest = d.sub(D.mul(s).div(d)).toVar();
    // (d_D − rest)/b²; where rest may be close to d_D, from d_D² − rest² = D²b²/d²
    const part = select(rest.greaterThan(0), D.mul(D).div(d.mul(d).mul(dD.add(rest))), dD.sub(rest).div(b2));
    out.addAssign(across.mul(part).mul(q.w));
  });
  return out;
};
