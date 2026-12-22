/** Someone with an engine, c = 1: exact steps of constant proper acceleration (docs/contracts/milestone4-physics.md). */
import { dot, normSq, type Vec3 } from '../core/vec3';

export interface Pilot {
  /** Position in the stars' frame, celerity γβ, time at home, own time. */
  x: Vec3;
  u: Vec3;
  t: number;
  tau: number;
}

/** sinh(s)/s, also at s = 0. */
const sinhc = (s: number): number => (s < 1e-4 ? 1 + (s * s) / 6 : Math.sinh(s) / s); // the next term, s⁴/120, is below 1e-18

export function thrustStep(p: Pilot, a: Vec3, dtau: number): void {
  const { x, u } = p;
  const s = Math.sqrt(normSq(a)) * Math.abs(dtau);
  // In the frame at the start: Δt′ = Δτ·sinhc(s), Δx′ = a·Δτ²/2·sinhc(s/2)², new celerity w = a·Δτ·sinhc(s), new γ = cosh s.
  const f = sinhc(s);
  const h = sinhc(0.5 * s);
  const dt = dtau * f;
  const k = 0.5 * dtau * dtau * h * h;
  const w = dtau * f;
  const cosh = Math.cosh(s);
  const gamma = Math.sqrt(1 + normSq(u));
  const au = dot(a, u);
  // The boost back: x = x′ + (u·x′/(γ+1) + t′)·u, t = γt′ + u·x′.
  const dx = (k * au) / (gamma + 1) + dt;
  const du = (w * au) / (gamma + 1) + cosh;
  p.t += gamma * dt + k * au;
  for (let i = 0; i < 3; i++) {
    x[i]! += k * a[i]! + dx * u[i]!;
    u[i] = w * a[i]! + du * u[i]!;
  }
  p.tau += dtau;
}
