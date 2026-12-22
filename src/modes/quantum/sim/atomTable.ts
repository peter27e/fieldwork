import { radial, sphericalHarmonic, type Quantum } from '../../../physics/quantum/hydrogen';

export const TABLE_R = 512;
/** Odd, so that one row lies exactly on the equator, where the scale below has a kink. */
export const TABLE_POLE = 257;

/**
 * Angle from the z axis of row j. The rows are even steps in v = z/(|z| + ρ), ρ the distance from the axis: the shader gets v without an
 * arccosine, and near the poles it is as smooth as θ itself.
 */
export function tableTheta(j: number): number {
  const v = (2 * j) / (TABLE_POLE - 1) - 1;
  return Math.atan2(1 - Math.abs(v), v);
}

export interface AtomTable {
  /** Four numbers per texel: f of each state, divided by `scale`. Texel (i, j) holds r = radius·(i/(TABLE_R−1))² and the direction `tableTheta(j)`. */
  data: Float32Array;
  /** Largest |f| of each state, so the numbers in the table lie in [−1, 1]. */
  scale: [number, number, number, number];
  radius: number;
}

/**
 * The real factor f(r, θ) of up to four orbitals (ψ = f·e^(imφ)) as one picture of numbers, for the shader. The square root scale in r puts
 * a third of the texels into the innermost ninth, where the wave has its cusp.
 */
export function atomTable(states: readonly Quantum[], radius: number): AtomTable {
  const data = new Float32Array(4 * TABLE_R * TABLE_POLE);
  const scale: AtomTable['scale'] = [1, 1, 1, 1];
  states.forEach((q, k) => {
    let top = 0;
    const R = Array.from({ length: TABLE_R }, (_, i) => radial(q.n, q.l, radius * (i / (TABLE_R - 1)) ** 2));
    const A = Array.from({ length: TABLE_POLE }, (_, j) => {
      const theta = tableTheta(j);
      return sphericalHarmonic(q.l, q.m, [Math.sin(theta), 0, Math.cos(theta)])[0];
    });
    for (let j = 0; j < TABLE_POLE; j++) {
      for (let i = 0; i < TABLE_R; i++) {
        const f = R[i]! * A[j]!;
        data[4 * (j * TABLE_R + i) + k] = f;
        top = Math.max(top, Math.abs(f));
      }
    }
    scale[k] = top;
    for (let i = k; i < data.length; i += 4) data[i]! /= top;
  });
  return { data, scale, radius };
}
