import type { Vec3 } from '../core/vec3';
import { mu0, type Constants, type FieldSources } from './types';

const FOUR_PI = 4 * Math.PI;

/**
 * Electric field of the uniformly charged balls (exact Coulomb outside, linear inside) plus the
 * uniform field. Closed form, no truncation error; round-off only.
 */
export function electricField(src: FieldSources, k: Constants, p: Vec3, out: Vec3 = [0, 0, 0]): Vec3 {
  const px = p[0];
  const py = p[1];
  const pz = p[2];
  let ex = src.uniformE[0];
  let ey = src.uniformE[1];
  let ez = src.uniformE[2];
  const pref = 1 / (FOUR_PI * k.eps0);
  const cs = src.charges;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    const dx = px - c.pos[0];
    const dy = py - c.pos[1];
    const dz = pz - c.pos[2];
    const r2 = dx * dx + dy * dy + dz * dz;
    const a = c.radius;
    let f: number;
    if (r2 < a * a) f = (c.q * pref) / (a * a * a);
    else {
      const r = Math.sqrt(r2);
      f = (c.q * pref) / (r2 * r);
    }
    ex += f * dx;
    ey += f * dy;
    ez += f * dz;
  }
  out[0] = ex;
  out[1] = ey;
  out[2] = ez;
  return out;
}

/** Electric potential: Coulomb outside, q·(3 − r²/a²)/(8π·ε₀·a) inside, plus −E·p for the uniform field. */
export function electricPotential(src: FieldSources, k: Constants, p: Vec3): number {
  let phi = -(src.uniformE[0] * p[0] + src.uniformE[1] * p[1] + src.uniformE[2] * p[2]);
  const pref = 1 / (FOUR_PI * k.eps0);
  const cs = src.charges;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    const dx = p[0] - c.pos[0];
    const dy = p[1] - c.pos[1];
    const dz = p[2] - c.pos[2];
    const r2 = dx * dx + dy * dy + dz * dz;
    const a = c.radius;
    if (r2 < a * a) phi += (c.q * pref * (3 - r2 / (a * a))) / (2 * a);
    else phi += (c.q * pref) / Math.sqrt(r2);
  }
  return phi;
}

/**
 * Magnetic field of the straight wires of finite cross-section (μ₀·I/(2π·ρ) outside, linear
 * inside, direction dir × ρ̂) plus the uniform field. Closed form.
 */
export function magneticField(src: FieldSources, k: Constants, p: Vec3, out: Vec3 = [0, 0, 0]): Vec3 {
  const px = p[0];
  const py = p[1];
  const pz = p[2];
  let bx = src.uniformB[0];
  let by = src.uniformB[1];
  let bz = src.uniformB[2];
  const pref = mu0(k) / (2 * Math.PI);
  const ws = src.wires;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    const dx = px - w.point[0];
    const dy = py - w.point[1];
    const dz = pz - w.point[2];
    const ux = w.dir[0];
    const uy = w.dir[1];
    const uz = w.dir[2];
    const along = dx * ux + dy * uy + dz * uz;
    const rx = dx - along * ux;
    const ry = dy - along * uy;
    const rz = dz - along * uz;
    const rho2 = rx * rx + ry * ry + rz * rz;
    const a = w.radius;
    const f = rho2 < a * a ? (pref * w.current) / (a * a) : (pref * w.current) / rho2;
    bx += f * (uy * rz - uz * ry);
    by += f * (uz * rx - ux * rz);
    bz += f * (ux * ry - uy * rx);
  }
  out[0] = bx;
  out[1] = by;
  out[2] = bz;
  return out;
}

/** Charge density: Σ 3q/(4π·a³) over the balls containing p. */
export function chargeDensity(src: FieldSources, p: Vec3): number {
  let rho = 0;
  const cs = src.charges;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    const dx = p[0] - c.pos[0];
    const dy = p[1] - c.pos[1];
    const dz = p[2] - c.pos[2];
    const a = c.radius;
    if (dx * dx + dy * dy + dz * dz < a * a) rho += (3 * c.q) / (FOUR_PI * a * a * a);
  }
  return rho;
}

/** Current density: I/(π·a²)·dir inside each wire's cross-section. */
export function currentDensity(src: FieldSources, p: Vec3, out: Vec3 = [0, 0, 0]): Vec3 {
  let jx = 0;
  let jy = 0;
  let jz = 0;
  const ws = src.wires;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    const dx = p[0] - w.point[0];
    const dy = p[1] - w.point[1];
    const dz = p[2] - w.point[2];
    const along = dx * w.dir[0] + dy * w.dir[1] + dz * w.dir[2];
    const rx = dx - along * w.dir[0];
    const ry = dy - along * w.dir[1];
    const rz = dz - along * w.dir[2];
    const a = w.radius;
    if (rx * rx + ry * ry + rz * rz < a * a) {
      const j = w.current / (Math.PI * a * a);
      jx += j * w.dir[0];
      jy += j * w.dir[1];
      jz += j * w.dir[2];
    }
  }
  out[0] = jx;
  out[1] = jy;
  out[2] = jz;
  return out;
}
