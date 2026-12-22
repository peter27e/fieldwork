import type { Vec3 } from '../../src/physics/core/vec3';
import type { Constants, FieldSources } from '../../src/physics/vectors/types';

/**
 * Closed-form fields of the contract (docs/contracts/milestone1-physics.md, types.ts) in float64,
 * written independently of the shader code: explicit inside/outside branches and the perpendicular
 * component by projection, d⊥ = d − (d·ŝ)·ŝ. Used as the exact reference for the GPU-only checks;
 * the CPU solvers are the second, independent reference (fields.spec.ts).
 */
export function closedFormFields(src: FieldSources, k: Constants, p: Vec3): { E: Vec3; B: Vec3; phi: number } {
  const E: Vec3 = [0, 0, 0];
  const B: Vec3 = [0, 0, 0];
  let phi = 0;
  for (const c of src.charges) {
    const d: Vec3 = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const r = Math.hypot(...d);
    const a = c.radius;
    // outside: Coulomb q·d/(4π·ε₀·r³), q/(4π·ε₀·r); inside: q·d/(4π·ε₀·a³), q·(3 − r²/a²)/(8π·ε₀·a)
    const f = r >= a ? c.q / (4 * Math.PI * k.eps0 * r ** 3) : c.q / (4 * Math.PI * k.eps0 * a ** 3);
    for (let i = 0; i < 3; i++) E[i]! += f * d[i]!;
    phi += r >= a ? c.q / (4 * Math.PI * k.eps0 * r) : (c.q * (3 - (r * r) / (a * a))) / (8 * Math.PI * k.eps0 * a);
  }
  const mu0 = 1 / (k.eps0 * k.c * k.c);
  for (const w of src.wires) {
    const n = Math.hypot(...w.dir);
    const s: Vec3 = [w.dir[0] / n, w.dir[1] / n, w.dir[2] / n];
    const d: Vec3 = [p[0] - w.point[0], p[1] - w.point[1], p[2] - w.point[2]];
    const along = d[0] * s[0] + d[1] * s[1] + d[2] * s[2];
    const perp: Vec3 = [d[0] - along * s[0], d[1] - along * s[1], d[2] - along * s[2]];
    const rho = Math.hypot(...perp);
    if (rho === 0) continue;
    // |B| = μ₀·I/(2π·ρ) outside, μ₀·I·ρ/(2π·a²) inside; direction ŝ × ρ̂
    const mag = rho >= w.radius ? (mu0 * w.current) / (2 * Math.PI * rho) : (mu0 * w.current * rho) / (2 * Math.PI * w.radius ** 2);
    const dir: Vec3 = [
      (s[1] * perp[2] - s[2] * perp[1]) / rho,
      (s[2] * perp[0] - s[0] * perp[2]) / rho,
      (s[0] * perp[1] - s[1] * perp[0]) / rho,
    ];
    for (let i = 0; i < 3; i++) B[i]! += mag * dir[i]!;
  }
  for (let i = 0; i < 3; i++) {
    E[i]! += src.uniformE[i]!;
    B[i]! += src.uniformB[i]!;
  }
  phi -= src.uniformE[0] * p[0] + src.uniformE[1] * p[1] + src.uniformE[2] * p[2];
  return { E, B, phi };
}
