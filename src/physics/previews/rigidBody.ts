import type { Vec3 } from '../core/vec3';

export interface RigidBodyState {
  /** body-frame angular momentum */
  L: Vec3;
  /** w,x,y,z body→space */
  q: [number, number, number, number];
}

/** Flow of H_i = Lᵢ²/(2Iᵢ) for time τ: L turns about body axis i by −φ, q gets ⊗(cos φ/2, sin φ/2·eᵢ). */
function subFlow(s: RigidBodyState, I: Vec3, i: number, tau: number): void {
  const L = s.L;
  const phi = (L[i] / I[i]) * tau;
  if (phi === 0) return;
  const a = (i + 1) % 3;
  const b = (i + 2) % 3;
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  // rotation by θ = −φ: a' = a·cos θ − b·sin θ, b' = a·sin θ + b·cos θ
  const La = L[a];
  const Lb = L[b];
  L[a] = La * c + Lb * sn;
  L[b] = -La * sn + Lb * c;
  // q ← q ⊗ r, r = (cos φ/2, sin φ/2·e_i)
  const rc = Math.cos(0.5 * phi);
  const rs = Math.sin(0.5 * phi);
  const q = s.q;
  const w = q[0];
  const x = q[1];
  const y = q[2];
  const z = q[3];
  if (i === 0) {
    q[0] = w * rc - x * rs;
    q[1] = w * rs + x * rc;
    q[2] = y * rc + z * rs;
    q[3] = z * rc - y * rs;
  } else if (i === 1) {
    q[0] = w * rc - y * rs;
    q[1] = x * rc - z * rs;
    q[2] = w * rs + y * rc;
    q[3] = z * rc + x * rs;
  } else {
    q[0] = w * rc - z * rs;
    q[1] = x * rc + y * rs;
    q[2] = y * rc - x * rs;
    q[3] = w * rs + z * rc;
  }
}

/**
 * Torque-free step by the symmetric splitting e^(dt/2·H₁)·e^(dt/2·H₂)·e^(dt·H₃)·e^(dt/2·H₂)·e^(dt/2·H₁),
 * each factor an exact rotation: second order, reversible (dt < 0 inverts), |L| conserved to
 * round-off, R(q)·L exactly invariant. The quaternion is renormalised each step.
 */
export function rigidBodyStep(s: RigidBodyState, I: Vec3, dt: number): void {
  const h = 0.5 * dt;
  subFlow(s, I, 0, h);
  subFlow(s, I, 1, h);
  subFlow(s, I, 2, dt);
  subFlow(s, I, 1, h);
  subFlow(s, I, 0, h);
  const q = s.q;
  const inv = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
  q[0] *= inv;
  q[1] *= inv;
  q[2] *= inv;
  q[3] *= inv;
}

/** Kinetic energy Σ Lᵢ²/(2Iᵢ). */
export function rigidBodyEnergy(s: RigidBodyState, I: Vec3): number {
  return (s.L[0] * s.L[0]) / (2 * I[0]) + (s.L[1] * s.L[1]) / (2 * I[1]) + (s.L[2] * s.L[2]) / (2 * I[2]);
}

/** Space-frame angular momentum R(q)·L (conserved). */
export function spatialAngularMomentum(s: RigidBodyState, out: Vec3 = [0, 0, 0]): Vec3 {
  const [w, x, y, z] = s.q;
  const [a, b, c] = s.L;
  const r0 = (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - w * z) * b + 2 * (x * z + w * y) * c;
  const r1 = 2 * (x * y + w * z) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - w * x) * c;
  const r2 = 2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b + (1 - 2 * (x * x + y * y)) * c;
  out[0] = r0;
  out[1] = r1;
  out[2] = r2;
  return out;
}

/** Body-frame angular velocity ωᵢ = Lᵢ/Iᵢ. */
export function angularVelocity(s: RigidBodyState, I: Vec3, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = s.L[0] / I[0];
  out[1] = s.L[1] / I[1];
  out[2] = s.L[2] / I[2];
  return out;
}
