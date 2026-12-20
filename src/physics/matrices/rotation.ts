/** Rotations by axis-angle (Rodrigues) and back. Contract: docs/contracts/milestone2-physics.md. */
import { norm, type Vec3 } from '../core/vec3';
import { identity3, type Mat3, trace3 } from './mat3';

/** Rodrigues: rotation by |w| radians about w/|w| (right-handed); w = 0 gives I. */
export function rotationFromAxisAngle(w: Vec3, out: Mat3 = identity3()): Mat3 {
  const angle = norm(w);
  if (angle === 0) {
    for (let i = 0; i < 9; i++) out[i] = i % 4 === 0 ? 1 : 0;
    return out;
  }
  const x = w[0] / angle;
  const y = w[1] / angle;
  const z = w[2] / angle;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // 1 − cos written as 2·sin²(angle/2): no cancellation for small angles.
  const d = 2 * Math.sin(angle / 2) ** 2;
  out[0] = c + d * x * x;
  out[1] = d * x * y - s * z;
  out[2] = d * x * z + s * y;
  out[3] = d * x * y + s * z;
  out[4] = c + d * y * y;
  out[5] = d * y * z - s * x;
  out[6] = d * x * z - s * y;
  out[7] = d * y * z + s * x;
  out[8] = c + d * z * z;
  return out;
}

/** Inverse of the above for R ∈ SO(3): |w| ∈ [0, π]. At |w| = π the axis sign is not unique; any valid one is returned. */
export function axisAngleFromRotation(R: Mat3, out: Vec3 = [0, 0, 0]): Vec3 {
  // Skew part (R − Rᵀ)/2 = sin(angle)·[u]×, symmetric part gives cos(angle) through the trace.
  const x = (R[7] - R[5]) / 2;
  const y = (R[2] - R[6]) / 2;
  const z = (R[3] - R[1]) / 2;
  const s = Math.hypot(x, y, z);
  const c = (trace3(R) - 1) / 2;
  const angle = Math.atan2(s, c);
  if (c >= -0.5) {
    const f = s === 0 ? 1 : angle / s;
    out[0] = f * x;
    out[1] = f * y;
    out[2] = f * z;
    return out;
  }
  // Near π the skew part loses the axis. Take the column of the largest diagonal entry of
  // (R + Rᵀ)/2 − cos(angle)·I = (1 − cos(angle))·u·uᵀ, then orient it along the skew part.
  const j = R[0] >= R[4] && R[0] >= R[8] ? 0 : R[4] >= R[8] ? 1 : 2;
  const a = (R[j] + R[3 * j]) / 2 - (j === 0 ? c : 0);
  const b = (R[3 + j] + R[3 * j + 1]) / 2 - (j === 1 ? c : 0);
  const d = (R[6 + j] + R[3 * j + 2]) / 2 - (j === 2 ? c : 0);
  const f = (x * a + y * b + z * d < 0 ? -angle : angle) / Math.hypot(a, b, d);
  out[0] = f * a;
  out[1] = f * b;
  out[2] = f * d;
  return out;
}
