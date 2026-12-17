import type { Vec3 } from '../core/vec3';

const q: Vec3 = [0, 0, 0];
const fp: Vec3 = [0, 0, 0];
const fm: Vec3 = [0, 0, 0];

/** Gradient by central differences, error O(h²) (h²/6·f‴), round-off ~ε·|f|/h. */
export function gradientFD(f: (p: Vec3) => number, p: Vec3, h: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const x = p[0];
  const y = p[1];
  const z = p[2];
  const g0 = (f([x + h, y, z]) - f([x - h, y, z])) / (2 * h);
  const g1 = (f([x, y + h, z]) - f([x, y - h, z])) / (2 * h);
  const g2 = (f([x, y, z + h]) - f([x, y, z - h])) / (2 * h);
  out[0] = g0;
  out[1] = g1;
  out[2] = g2;
  return out;
}

/** ∂Fᵢ/∂xⱼ by central differences into fp/fm (module scratch); returns nothing. */
function partial(F: (p: Vec3, out: Vec3) => Vec3, p: Vec3, axis: number, h: number): void {
  q[0] = p[0];
  q[1] = p[1];
  q[2] = p[2];
  q[axis] = p[axis] + h;
  F(q, fp);
  q[axis] = p[axis] - h;
  F(q, fm);
}

/** Divergence by central differences, error O(h²). */
export function divergenceFD(F: (p: Vec3, out: Vec3) => Vec3, p: Vec3, h: number): number {
  let s = 0;
  for (let a = 0; a < 3; a++) {
    partial(F, p, a, h);
    s += fp[a] - fm[a];
  }
  return s / (2 * h);
}

/** Curl by central differences, error O(h²). */
export function curlFD(F: (p: Vec3, out: Vec3) => Vec3, p: Vec3, h: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const s = 1 / (2 * h);
  partial(F, p, 0, h); // ∂x
  const dFy_dx = (fp[1] - fm[1]) * s;
  const dFz_dx = (fp[2] - fm[2]) * s;
  partial(F, p, 1, h);
  const dFx_dy = (fp[0] - fm[0]) * s;
  const dFz_dy = (fp[2] - fm[2]) * s;
  partial(F, p, 2, h);
  const dFx_dz = (fp[0] - fm[0]) * s;
  const dFy_dz = (fp[1] - fm[1]) * s;
  out[0] = dFz_dy - dFy_dz;
  out[1] = dFx_dz - dFz_dx;
  out[2] = dFy_dx - dFx_dy;
  return out;
}
